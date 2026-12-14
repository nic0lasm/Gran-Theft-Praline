// Motion blur, as a camera's shutter would give it: each pixel is smeared
// along the way the street moved on screen since the last frame (from the
// depth and last frame's camera), for an exposure of 1/120 s whatever the
// frame rate. Fast driving streaks the walls and the road; a quick turn of
// the camera blurs the whole view. The player, and the car being driven,
// ride with the camera: everything nearer than `near` stays sharp and is
// not smeared onto the background.

import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { HDR_SAFE_GLSL } from './hdrGuard.js';

const TAPS = 10;
const EXPOSURE = 1 / 120; // seconds the shutter stays open

const shader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uPrevVP: { value: new THREE.Matrix4() },
    uScale: { value: 0 },
    uNear: { value: 5 },
    uMax: { value: 0.03 }, // longest smear, in screen widths
    uAspect: { value: 1.7 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tDepth;
    uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCamPos; uniform mat4 uPrevVP;
    uniform float uScale; uniform float uNear; uniform float uMax; uniform float uAspect;
    varying vec2 vUv;
    ${HDR_SAFE_GLSL}
    vec3 worldAt(vec2 uv, float z) {
      vec4 vp = uInvProj * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
      return (uCamWorld * vec4(vp.xyz / vp.w, 1.0)).xyz;
    }
    float far(vec2 uv) { // 1 where the scene is beyond the riders, 0 on them
      vec3 w = worldAt(uv, texture2D(tDepth, uv).r);
      return smoothstep(uNear, uNear * 1.6, distance(w, uCamPos));
    }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      c.rgb = hdrSafe(c.rgb); // (hdrGuard.js: one hot pixel smeared would spread)
      float z = texture2D(tDepth, vUv).r;
      vec3 wp = worldAt(vUv, min(z, 0.9999));
      float k = smoothstep(uNear, uNear * 1.6, distance(wp, uCamPos));
      vec4 pc = uPrevVP * vec4(wp, 1.0);
      vec2 puv = pc.w > 0.0 ? pc.xy / pc.w * 0.5 + 0.5 : vUv;
      vec2 v = (vUv - puv) * uScale * k;
      vec2 vs = v * vec2(uAspect, 1.0);
      float l = length(vs);
      if (l * 1000.0 < 0.6) { gl_FragColor = c; return; }
      if (l > uMax) v *= uMax / l;
      // Along the smear, centred on the pixel; riders do not bleed in.
      float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 s = c.rgb; float w = 1.0;
      for (int i = 0; i < ${TAPS}; i++) {
        vec2 uv = vUv + v * ((float(i) + j) / ${TAPS}.0 - 0.5);
        float f = far(uv);
        s += hdrSafe(texture2D(tDiffuse, uv).rgb) * f; w += f;
      }
      gl_FragColor = vec4(s / w, c.a);
    }`,
};

const _vp = new THREE.Matrix4(), _p = new THREE.Vector3();

export class MotionBlurPass extends Pass {
  constructor(depthOf) {
    super();
    this.depthOf = depthOf;
    this.material = new THREE.ShaderMaterial({ ...shader, uniforms: THREE.UniformsUtils.clone(shader.uniforms), depthTest: false, depthWrite: false });
    this.uniforms = this.material.uniforms;
    this.quad = new FullScreenQuad(this.material);
    this.prev = new THREE.Matrix4();
    this.prevPos = new THREE.Vector3();
    this.hasPrev = false;
    this.strength = 1; // 0 turns it off
  }

  // This frame's camera; dt the frame time; near: what rides with the camera.
  set(camera, dt, near) {
    const u = this.uniforms;
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(camera.matrixWorld);
    _p.setFromMatrixPosition(camera.matrixWorld);
    u.uCamPos.value.copy(_p);
    u.uPrevVP.value.copy(this.prev);
    u.uNear.value = near;
    u.uAspect.value = camera.aspect;
    // A cut (teleport, entering a car, a cutscene) is not a motion.
    const jump = !this.hasPrev || _p.distanceTo(this.prevPos) > Math.max(6, 60 * dt);
    u.uScale.value = jump || dt <= 0 ? 0 : this.strength * Math.min(1, EXPOSURE / dt);
    _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.prev.copy(_vp);
    this.prevPos.copy(_p);
    this.hasPrev = true;
    this.enabled = u.uScale.value > 0;
  }

  reset() { this.hasPrev = false; }

  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tDepth.value = this.depthOf();
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.material.dispose(); this.quad.dispose(); }
}
