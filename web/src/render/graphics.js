// Rendering pipeline: image-based lighting captured from the live sky,
// multisampled HDR render, ambient occlusion (ultra), bloom (lamps, neon
// signs, the big wheel), and a light colour grade with a vignette.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { GROUND_FX } from '../world/groundDetail.js';
import { WEATHER } from '../systems/weather.js';
import { WATER_FX } from '../world/water.js';
import { WATER_Y } from '../world/riverScene.js';

const QUALITY_KEY = 'gran-theft-praline-quality-v2';
const LEVELS = ['ultra', 'haute', 'basse'];

// Ground-truth ambient occlusion at half resolution. Leaf cards, glass and
// anything marked noAO stay out of the depth/normal pass (as solid quads
// they would cast square halos).
class CityAOPass extends GTAOPass {
  _overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      if (!o.visible) return;
      const m = o.material;
      const skip = o.isPoints || o.isLine || o.isLine2 || o.isSprite || o.userData.noAO ||
        (m && !Array.isArray(m) && (m.alphaTest > 0 || m.transparent));
      if (skip) { o.visible = false; cache.push(o); }
    });
  }

  setSize(w, h) { super.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); }
}

const _v2 = new THREE.Vector2(), _cp = new THREE.Vector3(), _look = new THREE.Vector3(), _rot = new THREE.Matrix4();
const _plane = new THREE.Plane(), _up = new THREE.Vector3(0, 1, 0), _clip = new THREE.Vector4(), _q4 = new THREE.Vector4();

// Colour grade in linear HDR, before tone mapping: saturation, a gentle
// S-curve, warm highlights over cool shadows (split toning), a touch of
// lateral chromatic aberration towards the corners, the vignette and a fine
// animated film grain, as a camera would.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    vignette: { value: 0.28 },
    saturation: { value: 1.12 },
    contrast: { value: 1.06 },
    warm: { value: 0.02 },
    grain: { value: 0.035 },
    aberration: { value: 0.0016 },
    uTime: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vignette; uniform float saturation; uniform float contrast; uniform float warm;
    uniform float grain; uniform float aberration; uniform float uTime; varying vec2 vUv;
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
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.18) * contrast + 0.18;
      // Split toning: cool shadows, warm highlights.
      float hl = smoothstep(0.05, 0.9, l);
      col *= mix(vec3(0.97, 0.995, 1.04), vec3(1.0 + warm * 2.0, 1.0, 1.0 - warm * 2.2), hl);
      col *= 1.0 - vignette * r2 * 2.2;
      // Film grain, stronger in the darks (as on a sensor).
      float n = hash(vUv * vec2(1931.0, 1097.0) + fract(uTime * 7.31)) - 0.5;
      col *= 1.0 + n * grain * (1.4 - min(l, 1.0));
      gl_FragColor = vec4(max(col, 0.0), c.a);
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
    this.software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu);
    renderer.shadowMap.type = THREE.PCFShadowMap; // (PCFSoft is gone from three: switching later recompiles nothing)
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
    this.waterInView = false;
    let q = 'ultra';
    try { q = localStorage.getItem(QUALITY_KEY) || 'ultra'; } catch (e) { /* private mode */ }
    this.setQuality(q);
  }

  setQuality(q) {
    this.quality = LEVELS.includes(q) ? q : 'haute';
    try { localStorage.setItem(QUALITY_KEY, this.quality); } catch (e) { /* private mode */ }
    const r = this.renderer;
    const high = this.quality !== 'basse';
    r.setPixelRatio(Math.min(devicePixelRatio, high ? 1.75 : 1));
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
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    if (high) this.buildComposer();
  }

  buildComposer() {
    const r = this.renderer;
    const w = innerWidth, h = innerHeight;
    const target = new THREE.WebGLRenderTarget(w * r.getPixelRatio(), h * r.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(r, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = null;
    if (this.quality === 'ultra') {
      const pr = r.getPixelRatio();
      const ao = new CityAOPass(this.scene, this.camera, Math.ceil(w * pr / 2), Math.ceil(h * pr / 2));
      ao.output = GTAOPass.OUTPUT.Default;
      ao.blendIntensity = 1;
      ao.updateGtaoMaterial({ radius: 2.5, distanceExponent: 1.5, thickness: 5, scale: 2.2, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
      composer.addPass(ao);
      this.ao = ao;
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.35, 0.5, 0.92);
    composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    composer.addPass(this.grade);
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  resize() {
    const r = this.renderer;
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
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
  }

  // Planar reflection about a horizontal plane (the wet street at y = 0, the
  // rivers below it), after three's Reflector: mirrored camera with an
  // oblique near plane so nothing below the plane shows up, rendered at a
  // fraction of the resolution (mipmaps blur the wet street).
  renderMirror(rt, planeY, texMat, div, hidden) {
    const r = this.renderer, cam = this.camera, rc = this.reflCam;
    const db = r.getDrawingBufferSize(_v2);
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
    for (const o of hidden) { o.userData.wasVisible = o.visible; o.visible = false; }
    const prevRT = r.getRenderTarget(), prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(rt);
    r.state.buffers.depth.setMask(true);
    r.clear();
    r.render(this.scene, rc);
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
  renderWaterReflection() {
    if (!this.waterRT) this.waterRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.renderMirror(this.waterRT, WATER_Y + 0.02, WATER_FX.uWReflMat.value, this.quality === 'ultra' ? 2 : 2.6, this.waterHidden);
    WATER_FX.tWRefl.value = this.waterRT.texture;
  }

  render(dt, night = 0, interior = false) {
    this.updateEnvironment(dt);
    const refl = this.quality !== 'basse' && !interior && WEATHER.wet > 0.02;
    const wrefl = this.quality !== 'basse' && !interior && this.waterInView;
    GROUND_FX.uReflOn.value = 0;
    WATER_FX.uWReflOn.value = 0;
    if (wrefl) this.renderWaterReflection();
    WATER_FX.uWReflOn.value = wrefl ? 1 : 0;
    if (refl) this.renderReflection();
    GROUND_FX.uReflOn.value = refl ? 1 : 0;
    this.scene.environmentIntensity = interior === 'dark' ? 0.025 : interior ? 0.2 : 0.25 + (1 - night) * 0.55;
    if (this.composer) {
      this.bloom.strength = interior ? 0.12 : 0.3 + night * 0.55;
      this.bloom.threshold = interior ? 0.98 : night > 0.5 ? 0.75 : 0.92;
      this.grade.uniforms.warm.value = (0.015 + night * 0.02) * (1 - this.sky.overcast * 0.6);
      this.grade.uniforms.saturation.value = 1.12 - this.sky.overcast * 0.2;
      this.grade.uniforms.uTime.value = (this.grade.uniforms.uTime.value + dt) % 100;
      this.grade.uniforms.grain.value = interior ? 0.03 : 0.03 + night * 0.03;
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
