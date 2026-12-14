// Eye adaptation, as a camera's metering or GTA's: the brightness of the
// HDR frame is measured on the GPU (log average, weighted towards the
// centre and the street below it), and the exposure follows it over a
// second or two. A street in the shade opens up instead of sinking into
// blue-black, a sunlit square or an overcast sky closes down a little. The
// adaptation is partial (a fraction of the gap to a reference level), so
// the night stays a night and a shaded street stays darker than the sun.
// Nothing is read back to the CPU: the grade samples the 1x1 result.

import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { HDR_SAFE_GLSL } from './hdrGuard.js';

const GW = 32, GH = 18; // metering grid

const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// Each cell of the grid: 16 bilinear taps of the frame, log luminance (the
// sun disc and the sky are capped so they do not decide alone).
const meterFrag = `uniform sampler2D tDiffuse; uniform vec2 uStep; varying vec2 vUv;
  ${HDR_SAFE_GLSL}
  void main(){
    float s = 0.0;
    for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
      vec3 c = hdrSafe(texture2D(tDiffuse, vUv + (vec2(float(i), float(j)) - 1.5) * uStep).rgb);
      s += log(clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4, 4.0));
    }
    gl_FragColor = vec4(s / 16.0, 0.0, 0.0, 1.0);
  }`;

// One pixel: weighted mean of the grid, the exposure it calls for (in log
// units), and the step towards it from last frame's. Opening up (into the
// dark) is slower than closing down (into the light), as the eye.
const adaptFrag = `uniform sampler2D tGrid; uniform sampler2D tPrev; uniform float uRef; uniform float uK;
  uniform vec2 uRange; uniform float uDt; varying vec2 vUv;
  void main(){
    float s = 0.0, w = 0.0;
    for (int y = 0; y < ${GH}; y++) for (int x = 0; x < ${GW}; x++) {
      vec2 uv = (vec2(float(x), float(y)) + 0.5) / vec2(${GW}.0, ${GH}.0);
      vec2 d = (uv - vec2(0.5, 0.42)) * vec2(1.0, 1.4);
      float k = 1.0 / (1.0 + 7.0 * dot(d, d));
      s += texture2D(tGrid, uv).r * k; w += k;
    }
    float L = s / w;
    if (!(L > -20.0 && L < 20.0)) L = uRef;
    float target = clamp(uK * (uRef - L), uRange.x, uRange.y);
    float prev = texture2D(tPrev, vec2(0.5)).r;
    // (never stuck on a NaN: a black frame for good)
    if (!(prev > -4.0 && prev < 4.0)) prev = 0.0;
    float rate = 1.0 - exp(-uDt * (target > prev ? 0.8 : 1.8));
    gl_FragColor = vec4(mix(prev, target, rate), L, target, 1.0);
  }`;

export class ExposurePass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    const opt = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.grid = new THREE.WebGLRenderTarget(GW, GH, opt);
    const one = { ...opt, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.rt = [new THREE.WebGLRenderTarget(1, 1, one), new THREE.WebGLRenderTarget(1, 1, one)];
    this.cur = 0;
    this.meter = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uStep: { value: new THREE.Vector2(1 / GW / 4, 1 / GH / 4) } },
      vertexShader: vert, fragmentShader: meterFrag, depthTest: false, depthWrite: false,
    }));
    this.adapt = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: {
        tGrid: { value: this.grid.texture }, tPrev: { value: null },
        uRef: { value: -1.6 }, uK: { value: 0.6 }, uRange: { value: new THREE.Vector2(-0.5, 0.9) }, uDt: { value: 0 },
      },
      vertexShader: vert, fragmentShader: adaptFrag, depthTest: false, depthWrite: false,
    }));
    this.dt = 0;
    this.snap = 0; // frames to jump straight to the target (cuts, tests)
  }

  get texture() { return this.rt[this.cur].texture; }

  render(renderer, writeBuffer, readBuffer) {
    const prevRT = renderer.getRenderTarget();
    this.meter.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.grid);
    this.meter.render(renderer);
    const prev = this.rt[this.cur], next = this.rt[1 - this.cur];
    const u = this.adapt.material.uniforms;
    u.tPrev.value = prev.texture;
    u.uDt.value = this.snap > 0 ? 100 : Math.min(this.dt, 0.1);
    if (this.snap > 0) this.snap--;
    renderer.setRenderTarget(next);
    this.adapt.render(renderer);
    this.cur = 1 - this.cur;
    if (this.out) this.out.value = next.texture;
    renderer.setRenderTarget(prevRT);
  }

  // For tests: [exposure (log), metered log luminance, target (log)].
  read(renderer) {
    const b = new Uint16Array(4);
    renderer.readRenderTargetPixels(this.rt[this.cur], 0, 0, 1, 1, b);
    return Array.from(b.slice(0, 3), (v) => +THREE.DataUtils.fromHalfFloat(v).toFixed(3));
  }

  dispose() {
    this.grid.dispose(); this.rt[0].dispose(); this.rt[1].dispose();
    this.meter.dispose(); this.adapt.dispose();
  }
}
