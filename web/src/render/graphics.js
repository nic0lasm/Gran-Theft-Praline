// Rendering pipeline: image-based lighting captured from the live sky,
// multisampled HDR render, ambient occlusion (ultra), eye adaptation
// (exposure.js), bloom (lamps, neon signs, the big wheel), and a light
// colour grade with a vignette.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { ExposurePass } from './exposure.js';
import { AtmospherePass } from './atmosphere.js';
import { MotionBlurPass } from './motionBlur.js';
import { HDR_SAFE_GLSL, guardBloom } from './hdrGuard.js';
import { lightSkip } from './lightSkip.js';
import { installUniformSkip, uniformSkip } from './uniformSkip.js';
import { GROUND_FX } from '../world/groundDetail.js';
import { WEATHER } from '../systems/weather.js';
import { WATER_FX } from '../world/water.js';
import { WATER_Y } from '../world/riverScene.js';
import { reliefAt } from '../world/relief.js';
import { Batcher, looks } from './batcher.js';
import { installShadowDepth } from './shadowDepth.js';
import { lodFrame, lodWork, lodPending, LOD } from './batchLod.js';
import { Chunker, installSupers, chunkSupers, groupCull, chunkBins, binOcclusion } from './chunker.js';
import { uploadNow } from './release.js';
import { batchCells, batchSort, groupDraws, installGroupDraws, skipEmptyBatches } from './batchCull.js';
import { installOcclusion, occlusionFrame, occlusion, occlusionProbe, binFrustum, cellBoxes } from './occlusion.js';
import { cellTest, threeIn } from './cellTest.js';
import { mirrorCull, setMirrorMask } from './mirrorCull.js';
import { installShadowCull, shadowCullFrame, shadowCull, shadowCache, outMemo } from './shadowCull.js';
import { avatarFrame } from '../entities/avatar.js';
import { installEmptyBranches, emptyBranchesFrame, emptyBranchesEnd, emptyBranches, touchHooks } from './emptyBranches.js';
import { sceneMatrices, matrixStill, stillTouched } from './matrices.js';
import { installNoCasters, noCastersFrame, noCastersEnd, noCasters } from './noCasters.js';

const QUALITY_KEY = 'gran-theft-praline-quality-v3';
const LEVELS = ['ultra', 'haute', 'basse'];
const MODES = ['auto', ...LEVELS];
// Automatic mode: the frame rate it holds, by lowering the resolution first
// (down to MIN_SCALE of the native one), then the quality level.
// Frames each face of the city reflection probe is spread over.
const PROBE_SLICES = 2; // (2: the same peak a frame as 3, a quarter less work a refresh: each slice walks the whole scene)
// Material order of a sorted draw list item (what the renderer sorts
// opaque draws by first).
function drawKey(it) { return (it.groupOrder * 4096 + it.renderOrder) * 1e7 + it.material.id; }
// Keep, in a sorted draw list, the draws of probe slice k: the opaque runs
// between this face's cuts (taken from its first slice), and the
// transparent draws in the last slice, after every opaque one, as in a
// single full draw.
function probeSlice(list, k, cuts, slices = PROBE_SLICES) {
  const op = list.opaque;
  if (k === 0) {
    cuts.length = 0;
    // (a transmissive draw reads every opaque one: such a face in one go)
    cuts.whole = list.transmissive.length > 0;
    if (cuts.whole) return;
    for (let j = 1; j < slices; j++) cuts.push(op.length ? drawKey(op[Math.floor(op.length * j / slices)]) : Infinity);
  } else if (cuts.whole) { op.length = list.transmissive.length = list.transparent.length = 0; return; }
  const lo = k === 0 ? -Infinity : cuts[k - 1], hi = k === slices - 1 ? Infinity : cuts[k];
  let n = 0;
  for (let i = 0; i < op.length; i++) { const key = drawKey(op[i]); if (key >= lo && key < hi) op[n++] = op[i]; }
  op.length = n;
  if (k < slices - 1) { list.transmissive.length = 0; list.transparent.length = 0; }
}
// Frames the river mirror is drawn over (see renderWaterReflection).
const WATER_SLICES = 2;
// (slow: under 55 images a second on average, or more than one frame in ten
// missing the screen's refresh, a jerk you feel even at a good average)
const SLOW_FRAME = 1 / 55, FAST_FRAME = 1 / 58, LATE_FRAME = 1 / 45, LATE_SHARE = 0.1, MIN_SCALE = 0.6;
// What automatic mode settled on, by GPU, so the next visit starts there
// instead of climbing down from the top again (each level change rebuilds
// the post passes and compiles their shaders: a hitch).
const AUTO_KEY = 'gran-theft-praline-auto-v2'; // (v2: the lower pixel budget of 12 Dec; v1's scales were cut from 2.2 Mpx)
// Pixels drawn per frame (millions) on integrated graphics: past this the
// pixel ratio of a sharp screen (Retina, 4K laptops) is lowered. A 13" Mac
// at 1.75× draws 4.3 Mpx a frame; 1.5 Mpx is about 1.1× there (2.2 Mpx was
// still too much for a MacBook Air M4: smooth once lowered by hand). The
// picture is then brought up to the screen's own pixels by a sharpening
// pass (SharpenShader), not stretched by the browser.
const MODEST_MPX = 1.5;
// The canvas itself (the last pass only): up to 2× the CSS pixels.
const OUT_MAX = 2;

// Upscaling to the canvas with contrast-adaptive sharpening (after AMD's
// CAS): the four neighbours one source texel away pull the centre apart
// where the local contrast leaves room, never past their own range. The
// input is the finished picture (sRGB, 0-1).
const SharpenShader = {
  name: 'SharpenShader',
  uniforms: { tDiffuse: { value: null }, texel: { value: new THREE.Vector2(1, 1) }, sharp: { value: 0.6 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 texel;
    uniform float sharp;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
      vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
      vec3 e = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
      vec3 w = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
      vec3 mn = min(c, min(min(n, s), min(e, w)));
      vec3 mx = max(c, max(max(n, s), max(e, w)));
      vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
      vec3 k = -amp * mix(0.125, 0.2, sharp);
      gl_FragColor = vec4(clamp((c + (n + s + e + w) * k) / (1.0 + 4.0 * k), 0.0, 1.0), 1.0);
    }`,
};
class SharpenPass extends ShaderPass {
  constructor() { super(SharpenShader); }
  render(renderer, writeBuffer, readBuffer, dt, mask) {
    this.uniforms.texel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    super.render(renderer, writeBuffer, readBuffer, dt, mask);
  }
}
// GPU classes from the renderer string (WEBGL_debug_renderer_info). Chrome
// on a Mac names the chip ("ANGLE Metal Renderer: Apple M4"), Safari says
// "Apple GPU". The base M chips are integrated graphics of a laptop's
// class; Pro, Max and Ultra carry two to eight times their GPU cores.
export function gpuClass(gpu) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) return 'software';
  const m = /apple m(\d+)\s*(pro|max|ultra)?/i.exec(gpu);
  if (m) return m[2] && /max|ultra/i.test(m[2]) ? 'high' : 'modest';
  if (/apple gpu/i.test(gpu)) return 'modest';
  if (/intel|mali|adreno|powervr|uhd|iris/i.test(gpu) && !/arc/i.test(gpu)) return 'modest';
  return 'high';
}

// Ground-truth ambient occlusion at half resolution, computed from the depth
// the main pass already wrote (normals rebuilt from it): no second drawing
// of the whole city just for AO.
class CityAOPass extends GTAOPass {

  setSize(w, h) { super.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); }
}

// The scene pass, remembering which of the composer's two targets (each
// with its own depth texture) holds this frame's depth.
class ScenePass extends RenderPass {
  render(renderer, writeBuffer, readBuffer) {
    this.depth = readBuffer.depthTexture;
    // (cleared by three as it starts on the scene, not before: the sun's map
    // is drawn in between, and a target cleared, left and taken up again is
    // written out and read back whole on a Mac)
    renderer.setRenderTarget(readBuffer);
    const auto = renderer.autoClear;
    renderer.autoClear = true;
    try { renderer.render(this.scene, this.camera); } finally { renderer.autoClear = auto; }
  }
}

// Where the passes draw. The scene has a target of its own, four samples a
// pixel and the depth; the passes after it, each one quad over the screen,
// go back and forth between two plain ones. (EffectComposer gives all of
// them the first one's samples and depth: on a graphics card without memory
// of its own each pass then wrote and read back 70 MB for the same
// picture.)
class SceneComposer extends EffectComposer {
  constructor(renderer, w, h, pr) {
    super(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
    this.readBuffer = this.sceneTarget;
    // (w, h: the size in points. It would take the target's pixels for
    // them, then multiply by the ratio again: until the first resize the
    // picture was drawn at the square of the ratio, over the pixel budget)
    this._pixelRatio = pr;
    this.setSize(w, h);
  }

  setSize(w, h) {
    super.setSize(w, h);
    this.sceneTarget.setSize(w * this._pixelRatio, h * this._pixelRatio);
  }

  swapBuffers() {
    const drawn = this.writeBuffer;
    this.writeBuffer = drawn === this.renderTarget1 ? this.renderTarget2 : this.renderTarget1;
    this.readBuffer = drawn;
  }

  render(dt) {
    this.readBuffer = this.sceneTarget;
    this.writeBuffer = this.renderTarget1;
    super.render(dt);
    this.readBuffer = this.sceneTarget; // (what the materials are compiled for, warmup.js)
  }

  dispose() { super.dispose(); this.sceneTarget.depthTexture.dispose(); this.sceneTarget.dispose(); }
}

// Eye adaptation reference levels (mean log luminance of the metered frame).
const EXPO_REF = { day: -1.6, night: -3.05, room: -2.45 };

const _v2 = new THREE.Vector2(), _cp = new THREE.Vector3(), _look = new THREE.Vector3(), _rot = new THREE.Matrix4();
const _plane = new THREE.Plane(), _up = new THREE.Vector3(0, 1, 0), _clip = new THREE.Vector4(), _q4 = new THREE.Vector4();
const _mv = new THREE.Matrix4(), _tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _pv = new THREE.Vector4(), _box = new THREE.Vector4();

// Where some meshes (the rivers) can show on screen: the box, in normalised
// device coordinates, of their triangles cut at the camera's near plane
// (null when none is in front of the camera). What hides them is not taken
// into account.
function screenBox(meshes, cam, out) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const near = cam.near, pm = cam.projectionMatrix;
  const add = (v) => {
    _pv.set(v.x, v.y, v.z, 1).applyMatrix4(pm);
    const x = _pv.x / _pv.w, y = _pv.y / _pv.w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  for (const m of meshes) {
    if (!m.visible) continue;
    _mv.multiplyMatrices(cam.matrixWorldInverse, m.matrixWorld);
    const pos = m.geometry.attributes.position, idx = m.geometry.index;
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      let behind = 0;
      for (let k = 0; k < 3; k++) {
        _tri[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(_mv);
        if (_tri[k].z > -near) behind++;
      }
      if (behind === 3) continue;
      if (behind === 0) { add(_tri[0]); add(_tri[1]); add(_tri[2]); continue; }
      // (cut at the near plane: the corners in front, and where the edges cross it)
      for (let k = 0; k < 3; k++) {
        const a = _tri[k], b = _tri[(k + 1) % 3];
        const ia = a.z <= -near, ib = b.z <= -near;
        if (ia) add(a);
        if (ia !== ib) add(_cp.copy(a).lerp(b, (-near - a.z) / (b.z - a.z)));
      }
    }
  }
  return x0 > x1 ? null : out.set(x0, y0, x1, y1);
}

// Colour grade in linear HDR, before tone mapping: saturation, a gentle
// S-curve, warm highlights over cool shadows (split toning), a touch of
// lateral chromatic aberration towards the corners, the vignette and a fine
// animated film grain, as a camera would.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    tExpo: { value: null },
    uExpoOn: { value: 0 },
    vignette: { value: 0.28 },
    saturation: { value: 1.12 },
    contrast: { value: 1.06 },
    warm: { value: 0.02 },
    grain: { value: 0.035 },
    aberration: { value: 0.0016 },
    uTime: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tExpo; uniform float uExpoOn; uniform float vignette; uniform float saturation; uniform float contrast; uniform float warm;
    uniform float grain; uniform float aberration; uniform float uTime; varying vec2 vUv;
    ${HDR_SAFE_GLSL}
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      // Lateral chromatic aberration grows with the distance from the centre.
      vec2 off = d * aberration * r2 * 4.0;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.b = texture2D(tDiffuse, vUv - off).b;
      // (a hot pixel left in the frame: white, not NaN, see hdrGuard.js)
      col = hdrSafe(col);
      // Eye adaptation (exposure.js), in log units.
      col *= exp(texture2D(tExpo, vec2(0.5)).r * uExpoOn);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      // Contrast as a power curve about mid grey: a straight line about it
      // pushed the deep shade below zero, so its red was clipped to black
      // and shaded streets came out navy blue.
      col = 0.18 * pow(max(col, 0.0) / 0.18, vec3(contrast));
      // Split toning: cool shadows, warm highlights.
      float hl = smoothstep(0.05, 0.9, l);
      col *= mix(vec3(0.97, 0.995, 1.04), vec3(1.0 + warm * 2.0, 1.0, 1.0 - warm * 2.2), hl);
      col *= 1.0 - vignette * r2 * 2.2;
      // Film grain, stronger in the darks (as on a sensor).
      float n = hash(vUv * vec2(1931.0, 1097.0) + fract(uTime * 7.31)) - 0.5;
      col *= 1.0 + n * grain * (1.4 - min(l, 1.0));
      // (opaque: the winter twigs' alpha to coverage leaves their alpha in
      // the frame, and the browser would see through them: a pale lace in
      // every screenshot and in the phone's photos)
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export class Graphics {
  constructor(renderer, scene, camera, sky) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.sky = sky;
    // No GPU (software WebGL): rendering a frame takes seconds, so the menu
    // keeps the main thread free and redraws its backdrop rarely.
    let gpu = '';
    try {
      const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    } catch (e) { /* unavailable */ }
    this.gpu = gpu;
    const cls = gpuClass(gpu);
    this.software = cls === 'software';
    // Integrated graphics start one level lower in automatic mode, and draw
    // at most MODEST_MPX of pixels a frame.
    this.modest = cls === 'modest';
    renderer.shadowMap.type = THREE.PCFShadowMap; // (PCFSoft is gone from three: switching later recompiles nothing)
    installShadowDepth(renderer);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    // A scene holding a copy of the sky dome (same uniforms) for the probe.
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(sky.dome.geometry, sky.dome.material);
    this.envScene.add(this.envDome);
    this.envRT = null;
    this.envT = 0;
    this.lastEnvHour = -10;
    this.lastEnvOc = 0;
    // Mirror camera for the wet street (ultra/haute).
    this.reflCam = new THREE.PerspectiveCamera();
    this.reflRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.reflRT.texture.generateMipmaps = true;
    this.reflRT.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.reflHidden = [];
    this.waterHidden = [];
    this.probeHidden = [];
    this.probeSlices = PROBE_SLICES;
    this.probeActors = () => [];
    this.waterInView = false;
    // People and car parts drawn in batches (see batcher.js). The scene's
    // matrices are updated once per frame here rather than by every
    // render call (mirrors, main pass).
    this.batcher = new Batcher(scene);
    if (/[?&]sanslots\b/.test(location.search)) looks.on = false; // (one batch per plain material, as before: comparisons)
    if (/[?&]sansgroupes\b/.test(location.search)) groupDraws.on = false; // (one draw per instance: comparisons)
    this.batcher.enabled = !this.software || /[?&]warm\b/.test(location.search); // the title screen stays light without a GPU (?warm: as with one)
    // What spans the whole Presqu'île in one mesh is drawn in cells the
    // cameras can leave out (see chunker.js).
    this.chunker = new Chunker(scene);
    this.chunker.uploader = (geo) => uploadNow(renderer, THREE, geo);
    // (the far city hidden behind the blocks, in the main view)
    installOcclusion(renderer);
    // (and the shadow casters whose shadow cannot fall in view)
    installShadowCull(renderer);
    // (and the chunker's groups of cells drawn as one, over both)
    installSupers(renderer);
    // (the lights sent once per render to each shader, uniformSkip.js)
    installUniformSkip(renderer);
    // (and the branches with nothing to draw, left out of every view)
    installEmptyBranches(renderer, scene);
    this.emptyBranches = emptyBranches; // (off for comparisons)
    // (trees left out of the frame's matrices walked again once something
    // is added to them or taken from them: matrices.js)
    touchHooks.push(stillTouched);
    this.matrixStill = matrixStill; // (off for comparisons)
    installNoCasters(renderer, scene);
    this.noCasters = noCasters; // (the same)
    this.uniformSkip = uniformSkip; // (off for comparisons)
    this.chunkSupers = chunkSupers; // (off for comparisons)
    this.groupCull = groupCull; // (the same)
    this.chunkBins = chunkBins; // (the same)
    this.binOcclusion = binOcclusion; // (the same)
    this.mirrorCull = mirrorCull; // (the same)
    this.lightSkip = lightSkip; // (the same: set(false), then every material compiled again)
    this.shadowCull = shadowCull;
    this.shadowCache = shadowCache;
    this.outMemo = outMemo; // (casters out of the sun's map kept out while nothing changed, shadowCull.js: off for comparisons)
    this.batchCells = batchCells; // (the batches' squares, batchCull.js: off for comparisons)
    skipEmptyBatches(this.renderer);
    installGroupDraws(this.renderer);
    this.groupDraws = groupDraws; // (instances of one geometry drawn together, batchCull.js: off for comparisons)
    this.batchSort = batchSort; // (the instances' order from the last frame's, batchCull.js: off for comparisons)
    this.occlusion = occlusion;
    this.cellTest = Object.assign(cellTest, { threeIn, cellBoxes }); // (the cells' tests on flat arrays: counts, and hooks for proofs)
    this.binFrustum = binFrustum; // (off for comparisons)
    this.occlusionProbe = occlusionProbe;
    this.lodPending = lodPending;
    scene.matrixWorldAutoUpdate = false;
    // The renderer's counters add up over the whole frame (every pass).
    renderer.info.autoReset = false;
    this.expoOn = 1; // eye adaptation (haute, ultra)
    this.scale = 1; // resolution factor in automatic mode
    this.slowT = 0; this.fastT = 0; this.sampleT = 0; this.sampleN = 0; this.adaptCd = 0; this.retries = 0;
    let q = 'auto';
    try { q = localStorage.getItem(QUALITY_KEY) || 'auto'; } catch (e) { /* private mode */ }
    this.setQuality(q);
  }

  // Mode: 'auto' (adapts to the machine) or a fixed level.
  setQuality(q) {
    this.mode = MODES.includes(q) ? q : 'auto';
    try { localStorage.setItem(QUALITY_KEY, this.mode); } catch (e) { /* private mode */ }
    this.scale = 1;
    this.retries = 0;
    this.top = this.software ? 'basse' : this.modest ? 'haute' : 'ultra'; // where automatic mode starts
    if (this.mode === 'auto') {
      // (where it settled last time on this GPU: one try above, later)
      const last = this.software ? null : this.learned();
      if (last) { this.scale = last.scale; this.retries = last.level !== this.top || last.scale < 1 ? 1 : 0; this.applyLevel(last.level); } else this.applyLevel(this.top);
    } else this.applyLevel(this.mode);
  }

  learned() {
    try {
      const v = JSON.parse(localStorage.getItem(AUTO_KEY) || 'null');
      if (!v || v.gpu !== this.gpu || !LEVELS.includes(v.level)) return null;
      // (never above where this GPU starts)
      if (LEVELS.indexOf(v.level) < LEVELS.indexOf(this.top)) return null;
      return { level: v.level, scale: Math.min(1, Math.max(MIN_SCALE, +v.scale || 1)) };
    } catch (e) { return null; }
  }

  remember() {
    try { localStorage.setItem(AUTO_KEY, JSON.stringify({ gpu: this.gpu, level: this.quality, scale: this.scale })); } catch (e) { /* private mode */ }
  }

  // The canvas's pixel ratio: the screen's (up to OUT_MAX) where the post
  // passes run, the picture brought up to it by the sharpening pass; the
  // drawing's own otherwise.
  outRatio(pr) {
    return this.quality !== 'basse' ? Math.max(pr, Math.min(devicePixelRatio, OUT_MAX)) : pr;
  }

  // Both ratios applied (the drawing's: the composer's targets).
  applyRatios() {
    const r = this.renderer, pr = this.pixelRatio(), out = this.outRatio(pr);
    this.renderPR = pr;
    if (out !== r.getPixelRatio()) r.setPixelRatio(out);
    if (this.composer) this.composer.setPixelRatio(pr);
    if (this.sharpen) this.sharpen.enabled = out > pr * 1.02;
  }

  // The drawing's size in pixels (not the canvas's).
  renderSize(v) { const pr = this.renderPR || this.renderer.getPixelRatio(); return v.set(Math.floor(innerWidth * pr), Math.floor(innerHeight * pr)); }

  // The drawing's pixel ratio.
  pixelRatio() {
    let cap = this.quality === 'basse' ? 1 : 1.75;
    // (integrated graphics: a pixel budget, never under the screen's 1×)
    if (this.modest) cap = Math.min(cap, Math.max(1, Math.sqrt(MODEST_MPX * 1e6 / Math.max(1, innerWidth * innerHeight))));
    return Math.max(0.5, Math.min(devicePixelRatio, cap) * this.scale);
  }

  applyLevel(level) {
    this.quality = level;
    const r = this.renderer;
    const high = this.quality !== 'basse';
    this.renderPR = this.pixelRatio();
    r.setPixelRatio(this.outRatio(this.renderPR));
    const size = high ? 4096 : 2048;
    const sun = this.sky.sun;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = high ? -95 : -70;
    sc.right = sc.top = high ? 95 : 70;
    sc.updateProjectionMatrix();
    if (this.composer) { this.composer.dispose(); this.expo.dispose(); this.atmos.dispose(); this.blur.dispose(); this.composer = null; this.atmos = null; this.blur = null; }
    if (high) this.buildComposer();
    if (high && this.plainRT) { this.plainRT.dispose(); this.plainRT = null; }
    this.applyRatios();
  }

  buildComposer() {
    const r = this.renderer;
    const w = innerWidth, h = innerHeight;
    const pr = this.renderPR;
    const composer = new SceneComposer(r, w, h, pr);
    const { depthTexture } = composer.sceneTarget;
    const scenePass = new ScenePass(this.scene, this.camera);
    composer.addPass(scenePass);
    this.ao = null;
    if (this.quality === 'ultra') {
      const ao = new CityAOPass(this.scene, this.camera, Math.ceil(w * pr / 2), Math.ceil(h * pr / 2), { depthTexture });
      ao.output = GTAOPass.OUTPUT.Default;
      ao.blendIntensity = 1;
      ao.updateGtaoMaterial({ radius: 2.5, distanceExponent: 1.5, thickness: 5, scale: 2.2, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
      composer.addPass(ao);
      this.ao = ao;
    }
    // The air, after the occlusion (it lights the distance, not the corners).
    this.atmos = new AtmospherePass(() => scenePass.depth);
    composer.addPass(this.atmos);
    // The shutter: speed and quick turns smear the street (not the riders).
    this.blur = new MotionBlurPass(() => scenePass.depth);
    composer.addPass(this.blur);
    // Metered on the lit frame, before the bloom adds its haloes.
    this.expo = new ExposurePass();
    composer.addPass(this.expo);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.35, 0.5, 0.92);
    guardBloom(this.bloom); // (one pixel past the half floats blurred over the screen: a black frame)
    composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.expo.out = this.grade.uniforms.tExpo;
    composer.addPass(this.grade);
    composer.addPass(new OutputPass());
    // (last: up to the canvas's pixels, when the drawing has fewer)
    this.sharpen = new SharpenPass();
    composer.addPass(this.sharpen);
    this.composer = composer;
  }

  // The low level, without post passes: the scene in a target with four
  // samples a pixel, then copied to the canvas. The canvas has no samples
  // of its own (game.js): the other levels only lay a finished picture on
  // it, and paid 150 MB of samples and depth a frame for that on a dense
  // screen. (isXRRenderTarget: three then draws in it as on the canvas,
  // tone mapping and screen colours in the materials; RGBA8: the samples and
  // the picture they make in one format, not the sRGB one)
  drawPlain() {
    const r = this.renderer, gl = r.getContext(), c = r.domElement;
    if (!this.plainRT) {
      this.plainRT = new THREE.WebGLRenderTarget(c.width, c.height, { samples: 4, colorSpace: r.outputColorSpace, internalFormat: 'RGBA8' });
      this.plainRT.isXRRenderTarget = true;
    } else if (this.plainRT.width !== c.width || this.plainRT.height !== c.height) this.plainRT.setSize(c.width, c.height);
    r.setRenderTarget(this.plainRT);
    r.render(this.scene, this.camera);
    r.setRenderTarget(null);
    r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, r.properties.get(this.plainRT).__webglFramebuffer);
    gl.blitFramebuffer(0, 0, c.width, c.height, 0, 0, c.width, c.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return gl;
  }

  // Automatic mode, once per frame with the real frame time: too slow for a
  // while, lower the resolution then the level; fast again, raise it back.
  // cpu: the main thread's own time for that frame (update and render
  // calls): when it fills the frame, the processor is what holds the frame
  // rate back and a lower resolution would only blur the picture.
  adapt(dt, cpu = 0) {
    if (this.mode !== 'auto' || this.software || dt > 0.25 || document.hidden) return;
    this.adaptCd -= dt;
    this.sampleT += dt; this.sampleN++; this.sampleC = (this.sampleC || 0) + cpu;
    if (dt > LATE_FRAME) this.sampleL = (this.sampleL || 0) + 1;
    if (this.sampleT < 1.5) return;
    const avg = this.sampleT / this.sampleN, cpuShare = this.sampleC / this.sampleT, late = (this.sampleL || 0) / this.sampleN;
    this.sampleT = 0; this.sampleN = 0; this.sampleC = 0; this.sampleL = 0;
    if (avg > SLOW_FRAME || late > LATE_SHARE) { this.slowT += 1.5; this.fastT = 0; } else if (avg < FAST_FRAME) { this.fastT += 1.5; this.slowT = 0; } else { this.slowT = 0; this.fastT = 0; }
    if (this.adaptCd > 0) return;
    if (this.slowT >= 3) {
      this.slowT = 0; this.adaptCd = 3;
      const cpuBound = cpuShare > 0.85;
      if (this.scale > MIN_SCALE + 0.01 && !cpuBound) {
        // Straight to the resolution that should hold the frame rate (the
        // drawing time goes with the pixels, the square of the scale),
        // rather than a tenth at a time: each change reallocates the targets.
        const want = Math.floor(this.scale * Math.sqrt(FAST_FRAME / avg) * 20) / 20;
        this.setScale(Math.max(MIN_SCALE, Math.min(this.scale - 0.1, want)));
      } else if (this.quality !== 'basse') { this.scale = cpuBound ? this.scale : 0.9; this.applyLevel(this.quality === 'ultra' ? 'haute' : 'basse'); }
      this.remember();
    } else if (this.fastT >= 8 && this.scale < 1) {
      this.fastT = 0; this.adaptCd = 4;
      this.setScale(this.scale + 0.1);
      this.remember();
    } else if (this.fastT >= 30 && this.quality !== this.top && this.retries < 2) {
      // Smooth for half a minute at full resolution: try the level above
      // again (twice at most, so it does not keep going back and forth).
      this.fastT = 0; this.adaptCd = 6; this.retries++;
      this.scale = 0.8;
      this.applyLevel(this.quality === 'basse' ? 'haute' : 'ultra');
    }
  }

  setScale(s) {
    this.scale = Math.min(1, Math.max(MIN_SCALE, Math.round(s * 10) / 10));
    this.applyRatios();
    this.resize();
  }

  resize() {
    const r = this.renderer;
    // (the pixel budget depends on the window's size)
    this.applyRatios();
    r.setSize(innerWidth, innerHeight);
    if (this.composer) this.composer.setSize(innerWidth, innerHeight);
  }

  // Re-capture the sky into the environment map when the light changed.
  updateEnvironment(dt, force = false) {
    this.envT -= dt;
    const hour = this.sky.time;
    const dh = Math.abs(hour - this.lastEnvHour);
    const doc = Math.abs(this.sky.overcast - this.lastEnvOc);
    if (!force && (this.envT > 0 || this.sky.flash > 0.02 || (Math.min(dh, 24 - dh) < 0.15 && doc < 0.04))) return;
    this.envT = 2;
    this.lastEnvHour = hour;
    this.lastEnvOc = this.sky.overcast;
    this.envDome.position.set(0, 0, 0);
    this.sky.uniforms.envLight.value = 1;
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
    this.sky.uniforms.envLight.value = 0;
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    if (!this.probeEnv) this.scene.environment = rt.texture;
  }

  // City reflection probe (ultra, outdoors): the streets round the camera
  // captured into a small cube map, one face per frame, then prefiltered
  // for the paint, the glass and the wet street. Cars and shop windows
  // reflect the facades and the street, not only the sky, and the light
  // bounced off sunlit walls reaches the shade. Refreshed after the camera
  // moved a few metres, and every few seconds for the time of day.
  // A face is drawn over PROBE_SLICES frames (its sorted draw list cut in
  // runs of materials, in the same order as one full draw, so the face is
  // the same), and the prefilter takes a frame of its own: a refresh adds a
  // small even load to some twenty frames instead of a heavy one to six.
  updateProbe(dt, on) {
    if (!on) {
      this.probeFace = -1; this.probeSlice = 0;
      if (this.probeEnv) { this.probeEnv.dispose(); this.probeEnv = null; if (this.envRT) this.scene.environment = this.envRT.texture; }
      return;
    }
    if (!this.probeRT) {
      this.probeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
      this.probeCam = new THREE.CubeCamera(0.3, 260, this.probeRT); // beyond, the fog and the sky
      this.probeFace = -1;
      this.probePos = new THREE.Vector3(1e9, 0, 0);
      this.probeT = 0;
      this.probeSlice = 0;
      this.probeCuts = [];
    }
    const r = this.renderer, pc = this.probeCam;
    this.probeT -= dt;
    if (this.probeFace < 0) {
      const cp = _cp.setFromMatrixPosition(this.camera.matrixWorld);
      // (seen from high up, a helicopter, a parachute: the street the probe
      // sees lies far below and changes little, so it is taken again
      // further on, not every 18 m at 80 m/s, a refresh every frame)
      const reach = 18 + 2 * Math.max(0, cp.y - reliefAt(cp.x, cp.z) - 15);
      if (this.probeEnv && this.probeT > 0 && Math.hypot(cp.x - this.probePos.x, cp.z - this.probePos.z) < reach) return;
      if (pc.coordinateSystem !== r.coordinateSystem) { pc.coordinateSystem = r.coordinateSystem; pc.updateCoordinateSystem(); }
      pc.position.set(cp.x, Math.min(Math.max(cp.y, 1.6), 8), cp.z);
      pc.updateMatrixWorld(true);
      this.probePos.copy(pc.position);
      this.probeFace = 0;
      this.probeSlice = 0;
    }
    if (this.probeFace === 6) {
      this.probeFace = -1;
      this.probeT = 4;
      this.probeEnv = this.pmrem.fromCubemap(this.probeRT.texture, this.probeEnv);
      this.scene.environment = this.probeEnv.texture;
      return;
    }
    const hidden = this.probeHidden.concat(this.probeActors());
    for (const b of this.batcher.batches.values()) hidden.push(b.mesh);
    for (const o of hidden) { o.userData.wasVisible = o.visible; o.visible = false; }
    const prevRT = r.getRenderTarget(), prevShadow = r.shadowMap.autoUpdate, prevClear = r.autoClear;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.probeRT, this.probeFace);
    this.sky.uniforms.envLight.value = 1;
    // (the list the renderer fills for this scene: cut right after its sort)
    const list = r.renderLists.get(this.scene, 0), sort = list.sort, k = this.probeSlice;
    list.sort = (a, b) => { sort(a, b); probeSlice(list, k, this.probeCuts, this.probeSlices); };
    r.autoClear = k === 0 && prevClear; // later slices draw over the first
    r.render(this.scene, pc.children[this.probeFace]);
    list.sort = sort;
    r.autoClear = prevClear;
    this.sky.uniforms.envLight.value = 0;
    r.setRenderTarget(prevRT);
    r.shadowMap.autoUpdate = prevShadow;
    for (const o of hidden) o.visible = o.userData.wasVisible;
    if (++this.probeSlice < this.probeSlices) return;
    this.probeSlice = 0;
    this.probeFace++; // the prefilter at 6, next frame
  }

  // Planar reflection about a horizontal plane (the wet street at y = 0, the
  // rivers below it), after three's Reflector: mirrored camera with an
  // oblique near plane so nothing below the plane shows up, rendered at a
  // fraction of the resolution (mipmaps blur the wet street).
  renderMirror(rt, planeY, texMat, div, hidden) {
    this.mirrorPose(this.reflCam, rt, planeY, texMat, div);
    occlusion.mirrors.add(this.reflCam);
    this.mirrorDraw(this.reflCam, rt, hidden, -1);
  }

  // The mirrored camera for the plane at planeY (and the matrix that maps
  // a point of the plane into the mirror's image).
  mirrorPose(rc, rt, planeY, texMat, div) {
    const r = this.renderer, cam = this.camera;
    const db = this.renderSize(_v2);
    const w = Math.max(64, Math.round(db.x / div)), h = Math.max(64, Math.round(db.y / div));
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    cam.updateMatrixWorld();
    const cp = _cp.setFromMatrixPosition(cam.matrixWorld);
    _rot.extractRotation(cam.matrixWorld);
    const look = _look.set(0, 0, -1).applyMatrix4(_rot).add(cp);
    rc.position.set(cp.x, 2 * planeY - cp.y, cp.z);
    rc.up.set(0, 1, 0).applyMatrix4(_rot);
    rc.up.y = -rc.up.y;
    rc.lookAt(look.x, 2 * planeY - look.y, look.z);
    rc.far = cam.far;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(cam.projectionMatrix);
    rc.projectionMatrix.elements[8] *= -1;
    rc.projectionMatrix.elements[12] *= -1;
    texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    texMat.multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
    // Oblique clip plane.
    _plane.set(_up, -planeY).applyMatrix4(rc.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = rc.projectionMatrix.elements;
    _q4.set((Math.sign(_clip.x) + pm[8]) / pm[0], (Math.sign(_clip.y) + pm[9]) / pm[5], -1, (1 + pm[10]) / pm[14]);
    _clip.multiplyScalar(2 / _clip.dot(_q4));
    pm[2] = _clip.x; pm[6] = _clip.y; pm[10] = _clip.z + 1 - 0.003; pm[14] = _clip.w;
  }

  // Draws the scene into the mirror: whole (k < 0), or slice k of its
  // sorted draw list (slice 0 clears, the next ones draw over it).
  mirrorDraw(rc, rt, hidden, k, cuts) {
    const r = this.renderer;
    for (const o of hidden) { o.userData.wasVisible = o.visible; o.visible = false; }
    const prevRT = r.getRenderTarget(), prevShadow = r.shadowMap.autoUpdate, prevClear = r.autoClear;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(rt);
    let list = null, sort = null;
    if (k > 0) r.autoClear = false;
    else {
      r.state.buffers.depth.setMask(true);
      r.clear();
    }
    if (k >= 0) {
      list = r.renderLists.get(this.scene, 0);
      sort = list.sort;
      list.sort = (a, b) => { sort(a, b); probeSlice(list, k, cuts, WATER_SLICES); };
    }
    r.render(this.scene, rc);
    if (list) list.sort = sort;
    r.autoClear = prevClear;
    r.setRenderTarget(prevRT);
    r.shadowMap.autoUpdate = prevShadow;
    for (const o of hidden) o.visible = o.userData.wasVisible;
  }

  renderReflection() {
    this.renderMirror(this.reflRT, 0, GROUND_FX.uReflMat.value, 3, this.reflHidden);
    GROUND_FX.tRefl.value = this.reflRT.texture;
  }

  // The river mirror: sharper (half resolution, no blur), only while a
  // river is in sight (the river system says so each frame).
  // The mirror is drawn over WATER_SLICES frames into a second target, from
  // one pose, then shown with the matrix of that pose (the image stays true
  // to the water it lies on, one frame late). After a jump or a quick turn
  // of the camera, or when the river comes back into sight, it is drawn
  // whole at once.
  renderWaterReflection() {
    const w = this.water || (this.water = {
      rt: [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType })),
      mat: [new THREE.Matrix4(), new THREE.Matrix4()],
      pos: [new THREE.Vector3(), new THREE.Vector3()], dir: [new THREE.Vector3(), new THREE.Vector3()],
      cam: new THREE.PerspectiveCamera(), back: 0, slice: 0, ready: false, cuts: [],
    });
    // (Near a river but with none in sight, no mirror: its triangles, cut
    // at the near plane, all lie off the same side of the screen.)
    if (this.waterMeshes) {
      this.camera.updateMatrixWorld();
      const b = screenBox(this.waterMeshes, this.camera, _box);
      if (!b || b.x > 1 || b.z < -1 || b.y > 1 || b.w < -1) { w.ready = false; w.slice = 0; return false; }
    }
    const b = w.back, f = 1 - b, rt = w.rt[b];
    if (w.slice === 0) {
      this.mirrorPose(w.cam, rt, WATER_Y + 0.02, w.mat[b], this.quality === 'ultra' ? 2 : 2.6);
      occlusion.mirrors.add(w.cam);
      // (where the water reads this image: nothing else drawn, mirrorCull.js)
      setMirrorMask(w.cam, this.waterMeshes);
      const cp = w.pos[b].setFromMatrixPosition(this.camera.matrixWorld);
      const dir = w.dir[b].set(0, 0, -1).transformDirection(this.camera.matrixWorld);
      // (the step allowed grows with the height over the water: what a
      // step of 0.6 m moves in the image from the quays, 10 m above it,
      // a step ten times longer moves from 100 m up; from the helicopter,
      // at 80 m/s, the mirror is no longer drawn whole every frame)
      const tol = 0.6 * (this.waterHigh === false ? 1 : Math.max(1, (cp.y - WATER_Y) / 10)); // (waterHigh false: as before, comparisons)
      const whole = !w.ready || this.waterWhole || cp.distanceToSquared(w.pos[f]) > tol * tol || dir.dot(w.dir[f]) < 0.9975;
      this.mirrorDraw(w.cam, rt, this.waterHidden, whole ? -1 : 0, w.cuts);
      if (!whole) { w.slice = 1; return true; }
    } else {
      this.mirrorDraw(w.cam, rt, this.waterHidden, w.slice, w.cuts);
      if (++w.slice < WATER_SLICES) return true;
      w.slice = 0;
    }
    // (the finished image goes up)
    w.back = f;
    w.ready = true;
    WATER_FX.tWRefl.value = rt.texture;
    WATER_FX.uWReflMat.value.copy(w.mat[b]);
    return true;
  }

  // The avatars posed as for a frame, with nothing drawn (tests and probes of the poses).
  poses() { avatarFrame(this.camera, this.quality); }

  render(dt, night = 0, interior = false) {
    this.renderer.info.reset();
    avatarFrame(this.camera, this.quality);
    sceneMatrices(this.scene);
    this.camera.updateMatrixWorld(); // (the post passes read it before the renderer does)
    this.chunker.sync(this.camera);
    occlusionFrame(this.camera);
    shadowCullFrame(this.camera, this.sky.sun);
    // (far cars and people drawn simplified, under half a pixel of error)
    if (this.lodOn !== false) { lodFrame(this.camera, this.renderSize(_v2).y); lodWork(); } else LOD.k = 0;
    this.batcher.sync();
    emptyBranchesFrame();
    noCastersFrame();
    try {
      this.drawViews(dt, night, interior);
    } finally {
      emptyBranchesEnd();
      noCastersEnd();
    }
  }

  // The frame's views (probe, mirrors, main view and its post passes), while
  // the branches with nothing to draw are listed (emptyBranches.js).
  drawViews(dt, night, interior) {
    this.updateEnvironment(dt);
    const refl = this.quality !== 'basse' && !interior && WEATHER.wet > 0.02;
    const wrefl = this.quality !== 'basse' && !interior && this.waterInView;
    GROUND_FX.uReflOn.value = 0;
    WATER_FX.uWReflOn.value = 0;
    // (By night the city is lit by its lamps, not by bounce: the sky probe stays.)
    this.updateProbe(dt, this.quality === 'ultra' && !interior && !this.software && night < 0.6);
    const wdrawn = wrefl && this.renderWaterReflection();
    WATER_FX.uWReflOn.value = wdrawn ? 1 : 0;
    if (refl) this.renderReflection();
    GROUND_FX.uReflOn.value = refl ? 1 : 0;
    // Outdoors the sky's share of the light matches a clear day (the sun
    // carries the rest); under cloud the sky takes over.
    this.scene.environmentIntensity = interior === 'dark' ? 0.025 : interior ? 0.2 : 0.25 + (1 - night) * (0.3 + 0.35 * this.sky.overcast);
    if (this.composer) {
      this.bloom.strength = interior ? 0.12 : 0.3 + night * 0.55;
      // (At night the lamp glass glows far above any wall it lights: only
      // the light sources and the brightest signs spread a halo.)
      this.bloom.threshold = interior ? 0.98 : night > 0.5 ? 1.4 : 0.92;
      this.grade.uniforms.warm.value = (0.015 + night * 0.02) * (1 - this.sky.overcast * 0.6);
      this.grade.uniforms.saturation.value = 1.02 - this.sky.overcast * 0.16;
      this.grade.uniforms.uTime.value = (this.grade.uniforms.uTime.value + dt) % 100;
      this.grade.uniforms.grain.value = interior ? 0.03 : 0.03 + night * 0.03;
      // Eye adaptation: the reference level is what a sunlit street, a
      // lamp-lit night or a lit room meter at, so those keep their look.
      const eu = this.expo.adapt.material.uniforms;
      eu.uRef.value = interior ? EXPO_REF.room : EXPO_REF.day + (EXPO_REF.night - EXPO_REF.day) * night;
      // (A depot with its power cut stays dark: the eye opens only a little.)
      eu.uRange.value.set(-0.5, interior === 'dark' ? 0.4 : 1.1 - 0.75 * night);
      this.expo.dt = dt;
      this.grade.uniforms.uExpoOn.value = this.expoOn;
      // Outdoors the haze is the post pass's: the linear fog steps aside
      // for the main view (the mirrors above keep it).
      const fog = this.scene.fog, fn = fog && fog.near, ff = fog && fog.far;
      this.atmos.enabled = !interior && this.atmosOn !== 0;
      if (this.atmos.enabled) {
        this.atmos.set(this.camera, this.sky);
        if (fog) { fog.near = 1e7; fog.far = 2e7; }
      }
      if (interior || this.blurOn === 0) { this.blur.enabled = false; this.blur.reset(); } else { this.blur.strength = 0.7 * (this.blurK ?? 1); this.blur.set(this.camera, dt, this.blurNear || 5); }
      this.composer.render(dt);
      if (fog) { fog.near = fn; fog.far = ff; }
    } else {
      const gl = this.drawPlain();
      // (its alpha back to opaque, see GradeShader)
      gl.colorMask(false, false, false, true);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.renderer.state.buffers.color.reset();
    }
  }
}
