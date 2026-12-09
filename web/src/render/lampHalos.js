// The glow of the street lamps in the night air: a soft disc of light round
// each lantern, faint on a clear night, wide and bright in the rain or the
// mist (the drops and the haze scatter the light back to the eye). One
// instanced draw for every lamp in the city, billboards turned to the
// camera and pulled a little towards it so they do not cut into the post.

import * as THREE from 'three';
import { WEATHER } from '../systems/weather.js';
import { reliefAt } from '../world/relief.js';

const GLASS_Y = 5.8; // centre of the lantern glass (world/bellecour.js)

const vert = `uniform float uSize; varying vec2 vP;
  void main(){
    vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float d = length(c.xyz);
    c.xyz -= c.xyz / d * min(uSize * 0.7, d * 0.5);
    c.xy += position.xy * uSize;
    vP = position.xy;
    gl_Position = projectionMatrix * c;
  }`;
const frag = `uniform vec3 uColor; uniform float uK; varying vec2 vP;
  void main(){
    float r2 = dot(vP, vP);
    if (r2 >= 1.0) discard;
    float a = (exp(-r2 * 9.0) * 0.6 + exp(-r2 * 3.0) * 0.4) * (1.0 - r2);
    gl_FragColor = vec4(uColor * (a * uK), 1.0);
  }`;

export class LampHalos {
  constructor(game) {
    this.game = game;
    this.mesh = null;
    this.uniforms = {
      uColor: { value: new THREE.Color(0xffb46a) },
      uK: { value: 0 },
      uSize: { value: 2 },
    };
  }

  build() {
    const lamps = this.game.world.lamps;
    if (!lamps || !lamps.length) return;
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, lamps.length);
    const m = new THREE.Matrix4();
    // (raised with the city on the slopes: relief.js)
    lamps.forEach((l, i) => {
      m.makeTranslation(l.x, (l.y ?? GLASS_Y) + reliefAt(l.x, l.z), l.z);
      if (l.out) { l.haloY = m.elements[13]; m.elements[13] = -1e4; } // (shot out: lampShots.js)
      mesh.setMatrixAt(i, m);
    });
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.userData.noBatch = true;
    mesh.visible = false;
    this.game.scene.add(mesh);
    this.mesh = mesh;
    this.count = lamps.length;
  }

  update() {
    const g = this.game;
    if (!this.mesh || this.count !== g.world.lamps.length) {
      if (this.mesh) { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh = null; }
      this.build();
      if (!this.mesh) return;
    }
    // (fog: the thickest glow of all, wide balls of light round each lantern)
    const night = g.sky.night, wet = Math.max(WEATHER.rain, 0.6 * (g.sky.overcast || 0) * WEATHER.wet, 1.25 * WEATHER.fog);
    const on = night > 0.04 && !g.interior;
    this.mesh.visible = on;
    if (!on) return;
    // Light scattered back by the drops and the haze: more air, more glow.
    this.uniforms.uK.value = night * (0.22 + 0.9 * wet);
    this.uniforms.uSize.value = 1.6 + 2.2 * wet;
  }
}
