// Aerial perspective, from the depth of the frame: the air between the eye
// and a wall dims it and adds its own light. The haze thins with height
// (Fourvière stands out of it a little), and towards the sun it glows warm
// (forward scattering), so the far end of a street against the light turns
// pale gold while the other way stays blue. Replaces the linear fog when the
// post chain runs; the light that is added is the sky's at the horizon, so
// distant walls melt into it.

import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const AtmosphereShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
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
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tDepth;
    uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCamPos;
    uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHaze;
    uniform float uBeta; uniform float uH; uniform float uStart; uniform float uMie;
    varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float z = texture2D(tDepth, vUv).r;
      if (z >= 1.0) { gl_FragColor = c; return; } // the sky has its own haze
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
      gl_FragColor = vec4(c.rgb * T + L * (1.0 - T), c.a);
    }`,
};

export class AtmospherePass extends Pass {
  constructor(depthOf) {
    super();
    this.depthOf = depthOf; // () => the depth texture of this frame's scene
    this.material = new THREE.ShaderMaterial({ ...AtmosphereShader, uniforms: THREE.UniformsUtils.clone(AtmosphereShader.uniforms), depthTest: false, depthWrite: false });
    this.uniforms = this.material.uniforms;
    this.quad = new FullScreenQuad(this.material);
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
  }

  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tDepth.value = this.depthOf();
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.material.dispose(); this.quad.dispose(); }
}
