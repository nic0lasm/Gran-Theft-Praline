// Aerial perspective, from the depth of the frame: the air between the eye
// and a wall dims it and adds its own light. The haze thins with height
// (Fourvière stands out of it a little), and towards the sun it glows warm
// (forward scattering), so the far end of a street against the light turns
// pale gold while the other way stays blue. Replaces the linear fog when the
// post chain runs; the light that is added is the sky's at the horizon, so
// distant walls melt into it.
// Facing the sun, its light streams between the plane trees and the roofs:
// the open sky around the sun, blurred towards it at half resolution, gives
// the shafts (and the dark wedges behind each branch and chimney).

import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { HDR_SAFE_GLSL } from './hdrGuard.js';

const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const AtmosphereShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    tRays: { value: null },
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color() },
    uHaze: { value: new THREE.Color() },
    uBeta: { value: 0.0006 }, // extinction per metre at street level
    uH: { value: 320 }, // height over which the haze thins by e
    uStart: { value: 30 }, // clear air around the eye
    uMie: { value: 0.3 },
    uShaft: { value: 0 },
  },
  vertexShader: vert,
  fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform sampler2D tRays;
    uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCamPos;
    uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHaze;
    uniform float uBeta; uniform float uH; uniform float uStart; uniform float uMie; uniform float uShaft;
    varying vec2 vUv;
    ${HDR_SAFE_GLSL}
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      c.rgb = hdrSafe(c.rgb); // (hdrGuard.js)
      vec3 rays = uShaft > 0.0 ? uSunCol * (texture2D(tRays, vUv).r * uShaft) : vec3(0.0);
      float z = texture2D(tDepth, vUv).r;
      if (z >= 1.0) { gl_FragColor = vec4(c.rgb + rays * 0.5, c.a); return; } // the sky has its own haze
      vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
      vec3 wp = (uCamWorld * vec4(vp.xyz / vp.w, 1.0)).xyz;
      vec3 rd = wp - uCamPos;
      float d = length(rd);
      rd /= d;
      float dd = max(d - uStart, 0.0);
      // Optical depth through air whose density falls as exp(-y / H).
      float y0 = max(uCamPos.y + uStart * rd.y, 0.0);
      float a = dd * rd.y / uH;
      float od = uBeta * dd * exp(-y0 / uH) * (abs(a) > 1e-3 ? (1.0 - exp(-a)) / a : 1.0 - 0.5 * a);
      float T = exp(-od);
      // Henyey-Greenstein forward lobe towards the sun.
      float mu = dot(rd, uSunDir), g = 0.7;
      float ph = (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
      vec3 L = uHaze + uSunCol * ph * uMie;
      // The shafts light the air in front of a surface, more the farther it is.
      gl_FragColor = vec4(c.rgb * T + L * (1.0 - T) + rays * smoothstep(2.0, 40.0, d), c.a);
    }`,
};

// Open sky near the sun (depth at the far plane), weighted by how close.
const maskFrag = `uniform sampler2D tDepth; uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uSunDir;
  varying vec2 vUv;
  void main(){
    float z = texture2D(tDepth, vUv).r;
    vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec3 rd = normalize((uCamWorld * vec4(vp.xyz / vp.w, 0.0)).xyz);
    float mu = max(dot(rd, uSunDir), 0.0);
    float m = z >= 1.0 ? pow(mu, 10.0) + 0.6 * pow(mu, 400.0) : 0.0;
    gl_FragColor = vec4(m, 0.0, 0.0, 1.0);
  }`;

// Radial blur of the mask towards the sun's place on screen.
const N_RAYS = 40;
const raysFrag = `uniform sampler2D tMask; uniform vec2 uSun; uniform vec2 uRes; varying vec2 vUv;
  void main(){
    vec2 dt = (uSun - vUv) * (0.92 / ${N_RAYS}.0);
    float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 uv = vUv + dt * j;
    float s = 0.0, w = 1.0;
    for (int i = 0; i < ${N_RAYS}; i++) {
      s += texture2D(tMask, uv).r * w;
      w *= 0.965;
      uv += dt;
    }
    gl_FragColor = vec4(s / ${N_RAYS}.0, 0.0, 0.0, 1.0);
  }`;

const _sp = new THREE.Vector3(), _fw = new THREE.Vector3();

export class AtmospherePass extends Pass {
  constructor(depthOf) {
    super();
    this.depthOf = depthOf; // () => the depth texture of this frame's scene
    this.material = new THREE.ShaderMaterial({ ...AtmosphereShader, uniforms: THREE.UniformsUtils.clone(AtmosphereShader.uniforms), depthTest: false, depthWrite: false });
    this.uniforms = this.material.uniforms;
    this.quad = new FullScreenQuad(this.material);
    const u = this.uniforms;
    // Shafts: the mask and the blur share the main pass's camera uniforms.
    this.maskMat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: null }, uInvProj: u.uInvProj, uCamWorld: u.uCamWorld, uSunDir: u.uSunDir },
      vertexShader: vert, fragmentShader: maskFrag, depthTest: false, depthWrite: false,
    });
    this.raysMat = new THREE.ShaderMaterial({
      uniforms: { tMask: { value: null }, uSun: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() } },
      vertexShader: vert, fragmentShader: raysFrag, depthTest: false, depthWrite: false,
    });
    this.maskQuad = new FullScreenQuad(this.maskMat);
    this.raysQuad = new FullScreenQuad(this.raysMat);
    const opt = { type: THREE.HalfFloatType, depthBuffer: false };
    this.maskRT = new THREE.WebGLRenderTarget(2, 2, opt);
    this.raysRT = new THREE.WebGLRenderTarget(2, 2, opt);
    this.raysMat.uniforms.tMask.value = this.maskRT.texture;
    u.tRays.value = this.raysRT.texture;
    this.shafts = 1.1; // strength (0 turns them off)
  }

  setSize(w, h) {
    const hw = Math.max(1, Math.ceil(w / 2)), hh = Math.max(1, Math.ceil(h / 2));
    this.maskRT.setSize(hw, hh);
    this.raysRT.setSize(hw, hh);
    this.raysMat.uniforms.uRes.value.set(hw, hh);
  }

  // Camera and air of this frame (sky.js computes the haze).
  set(camera, sky) {
    const u = this.uniforms;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    u.uSunDir.value.copy(sky.uniforms.sunDir.value);
    u.uSunCol.value.copy(sky.uniforms.sunColor.value);
    u.uHaze.value.copy(sky.uniforms.horizon.value);
    u.uBeta.value = sky.hazeBeta ?? 0.0006;
    // The shafts only when the sun is ahead, fading as it leaves the frame.
    let k = 0;
    if (this.shafts > 0 && u.uSunDir.value.y > -0.02) {
      camera.getWorldDirection(_fw);
      const ahead = _fw.dot(u.uSunDir.value);
      if (ahead > 0.05) {
        _sp.copy(u.uSunDir.value).multiplyScalar(1000).add(u.uCamPos.value).project(camera);
        const off = Math.max(Math.abs(_sp.x), Math.abs(_sp.y));
        k = this.shafts * THREE.MathUtils.smoothstep(ahead, 0.05, 0.4) * (1 - THREE.MathUtils.smoothstep(off, 1.0, 1.8));
        this.raysMat.uniforms.uSun.value.set(_sp.x * 0.5 + 0.5, _sp.y * 0.5 + 0.5);
      }
    }
    u.uShaft.value = k;
  }

  render(renderer, writeBuffer, readBuffer) {
    const depth = this.depthOf();
    if (this.uniforms.uShaft.value > 0) {
      this.maskMat.uniforms.tDepth.value = depth;
      renderer.setRenderTarget(this.maskRT);
      this.maskQuad.render(renderer);
      renderer.setRenderTarget(this.raysRT);
      this.raysQuad.render(renderer);
    }
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tDepth.value = depth;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.material.dispose(); this.quad.dispose();
    this.maskMat.dispose(); this.raysMat.dispose(); this.maskQuad.dispose(); this.raysQuad.dispose();
    this.maskRT.dispose(); this.raysRT.dispose();
  }
}
