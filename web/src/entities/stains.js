// What the hero's clothes and skin carry: blood (his own where he is hit,
// a cut on the forehead after a bad crash, the other man's on his fists,
// sleeves and shoes after a fight), and water (rain, the river). Blood
// starts bright and glossy, dries dark brown in a minute or two, runs a
// little downwards; rain wets the clothes (darker, less rough) and slowly
// washes it, a swim takes it all off, and the clothes dry in a few
// minutes. Passers-by notice a man covered in blood (peds.bloodLook).
//
// Only the hero's avatar (Male_Adult_08, worn by nobody else) gets the
// shader patch: its materials are patched when its template is built, so
// the program is compiled with the others at the title screen. Stains are
// kept in the avatar's bind space (vertex position before skinning), so
// they stay where they landed whatever the pose.

import * as THREE from 'three';
import { rand } from '../util.js';
import { CLOTH_U, CLOTH_PARS, CLOTH_FRAG, HAIR_PARS, HAIR_FRAG } from './clothes.js';

const N = 16;
export const STAIN_U = {
  uSt: { value: Array.from({ length: N }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uSa: { value: new Float32Array(N) }, // strength 0..1
  uSg: { value: new Float32Array(N) }, // age 0 fresh .. 1 dried
  uWet: { value: 0 },
  uNs: { value: 1 / 3.5 }, // noise frequency (bind units: centimetres)
};

const PARS = /* glsl */`
varying vec3 vBind;
uniform vec4 uSt[${N}];
uniform float uSa[${N}];
uniform float uSg[${N}];
uniform float uWet;
uniform float uNs;
float stHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float stNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(stHash(i), stHash(i + vec3(1, 0, 0)), f.x), mix(stHash(i + vec3(0, 1, 0)), stHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(stHash(i + vec3(0, 0, 1)), stHash(i + vec3(1, 0, 1)), f.x), mix(stHash(i + vec3(0, 1, 1)), stHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

const FRAG = /* glsl */`
float stB = 0.0, stAge = 0.0;
{
  float n = stNoise(vBind * uNs) * 0.62 + stNoise(vBind * uNs * 2.9) * 0.38;
  for (int i = 0; i < ${N}; i++) {
    if (uSa[i] <= 0.0) continue;
    vec3 dv = vBind - uSt[i].xyz;
    if (dv.y < 0.0) dv.y *= 0.5; // runs down
    float d = length(dv) / uSt[i].w;
    float core = 1.0 - smoothstep(0.5, 0.58, d + (n - 0.5) * 0.8);
    // (droplets flung round it)
    float dots = d < 1.7 ? smoothstep(0.7, 0.76, stNoise(vBind * uNs * 3.6 + float(i) * 7.31) * 0.6 + stNoise(vBind * uNs * 8.3 + float(i) * 3.7) * 0.4) * (1.0 - smoothstep(0.8, 1.7, d)) : 0.0;
    float m = max(core, dots) * uSa[i];
    if (m > stB) { stB = m; stAge = uSg[i]; }
  }
  vec3 blood = mix(vec3(0.3, 0.014, 0.01), vec3(0.085, 0.022, 0.016), stAge);
  diffuseColor.rgb *= 1.0 - 0.3 * uWet;
  // (soaked into the cloth: its weave still shows through a little)
  diffuseColor.rgb = mix(diffuseColor.rgb, blood * (0.75 + 0.5 * dot(diffuseColor.rgb, vec3(0.33))), stB);
}
`;

const ROUGH = /* glsl */`
roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.5, uWet);
roughnessFactor = mix(roughnessFactor, 0.3, stB * (1.0 - stAge) * 0.85);
`;

export function stainMaterial(m) {
  // (the body's texture: its garments can take other colours, clothes.js)
  const cloth = !!m.map && /body/.test(m.name || '');
  // (the hair cards: cut under a hat)
  const hair = !cloth && (m.alphaTest > 0 || /opacity/.test(m.name || ''));
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, STAIN_U);
    if (cloth || hair) Object.assign(s.uniforms, CLOTH_U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_SKINNING\nvBind = (bindMatrix * vec4(position, 1.0)).xyz;\n#else\nvBind = position;\n#endif');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS + (cloth ? CLOTH_PARS : hair ? HAIR_PARS : ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (cloth ? CLOTH_FRAG : hair ? HAIR_FRAG : '') + FRAG)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + ROUGH);
  };
  m.customProgramCacheKey = () => (cloth ? 'heroStain1c' : hair ? 'heroStain1h' : 'heroStain1');
  m.needsUpdate = true;
}

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _e = new THREE.Vector3();

export class Stains {
  constructor(player) {
    this.pl = player;
    this.list = []; // { x, y, z, r, a, age }
    this.wet = 0;
    this.lookT = 0;
  }

  get avatar() { const a = this.pl.h.avatar; return a && a.tpl.name === 'Male_Adult_08' ? a : null; }

  // How much blood shows (for the passers-by): about 1 for a few big stains.
  get amount() { let s = 0; for (const t of this.list) s += t.a * t.r * 12; return s; }

  // A point on the body (world space), on the nearest of the given bones
  // (all of them when none), into bind space.
  toBind(P, r, only) {
    const a = this.avatar;
    if (!a) return null;
    const bones = a.bones, sk = a.skeleton;
    let bi = -1, bd = Infinity;
    const list = only || bones.keys();
    for (const i of list) {
      if (i < 0) continue;
      _e.setFromMatrixPosition(bones[i].matrixWorld);
      const d = _e.distanceToSquared(P);
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi < 0) return null;
    const si = sk.bones.indexOf(bones[bi]);
    if (si < 0) return null;
    // bind = boneInverse⁻¹ · boneWorld⁻¹ · P (bind matrices are identity)
    _m.copy(bones[bi].matrixWorld).invert().premultiply(_m2.copy(sk.boneInverses[si]).invert());
    _q.copy(P).applyMatrix4(_m);
    _p.copy(P).add(_e.set(r, 0, 0)).applyMatrix4(_m);
    const rb = _p.distanceTo(_q);
    // (noise grain about 3 cm, whatever the avatar's units)
    STAIN_U.uNs.value = r / (rb * 0.03);
    return { x: _q.x, y: _q.y, z: _q.z, r: rb };
  }

  add(P, r, a, only) {
    const b = this.toBind(P, r, only);
    if (!b) return;
    // Onto an old stain: it grows and freshens.
    for (const t of this.list) {
      const d = Math.hypot(t.x - b.x, t.y - b.y, t.z - b.z);
      if (d < Math.max(t.r, b.r) * 0.6) {
        t.a = Math.min(1, t.a + a * 0.6);
        t.r = Math.min(Math.max(t.r, b.r) * 1.15, b.r * 2.2);
        t.age = Math.min(t.age, 0.2);
        this.upload();
        return;
      }
    }
    if (this.list.length >= N) {
      // (the faintest goes)
      let wi = 0;
      for (let i = 1; i < this.list.length; i++) if (this.list[i].a * this.list[i].r < this.list[wi].a * this.list[wi].r) wi = i;
      this.list.splice(wi, 1);
    }
    this.list.push({ x: b.x, y: b.y, z: b.z, r: b.r, a, age: 0 });
    this.upload();
  }

  boneIdx(names) {
    const a = this.avatar;
    if (!a) return [];
    const map = a.boneIndex || (a.boneIndex = new Map(a.bones.map((b, i) => [b.name, i])));
    return names.map((n) => map.get(n) ?? -1);
  }

  // His own blood: where he was hit (a world point), or on the forehead.
  wound(P, amount) {
    if (!this.avatar) return;
    const r = Math.min(0.14, 0.05 + amount * 0.0025);
    this.add(P, r, Math.min(1, 0.55 + amount * 0.02));
  }

  headCut() {
    const a = this.avatar;
    if (!a) return;
    const [hi] = this.boneIdx(['Bip01_Head']);
    if (hi < 0) return;
    // (forehead: up and forward of the head bone, as the body faces)
    const h = this.pl, fx = Math.sin(h.heading), fz = Math.cos(h.heading);
    _p.setFromMatrixPosition(a.bones[hi].matrixWorld);
    const P = new THREE.Vector3(_p.x + fx * 0.1 + rand.range(-0.03, 0.03), _p.y + 0.13, _p.z + fz * 0.1);
    this.add(P, 0.04, 0.9, [hi]);
  }

  // Someone else's: on the fists and forearms after blows, the shins and
  // shoes after a stamp, a fine spray on the front after a close shot.
  spatter(where, k = 1) {
    const a = this.avatar;
    if (!a) return;
    const sets = {
      hands: ['Bip01_R_Hand', 'Bip01_R_Forearm', 'Bip01_L_Hand'],
      feet: ['Bip01_R_Foot', 'Bip01_R_Calf', 'Bip01_L_Foot'],
      front: ['Bip01_Spine2', 'Bip01_Spine1', 'Bip01_R_Forearm', 'Bip01_L_Forearm', 'Bip01_Head'],
    }[where];
    const idx = this.boneIdx(sets).filter((i) => i >= 0);
    if (!idx.length) return;
    const h = this.pl, fx = Math.sin(h.heading), fz = Math.cos(h.heading);
    const n = where === 'front' ? 2 + Math.floor(rand() * 2) : 1;
    for (let j = 0; j < n; j++) {
      const bi = idx[Math.floor(rand() * Math.min(idx.length, where === 'front' ? idx.length : 2))];
      _p.setFromMatrixPosition(a.bones[bi].matrixWorld);
      // (a little out to the front, where it is splashed)
      const out = where === 'front' ? 0.12 : 0.04;
      const P = new THREE.Vector3(_p.x + fx * out + rand.range(-0.04, 0.04), _p.y + rand.range(-0.05, 0.05), _p.z + fz * out + rand.range(-0.04, 0.04));
      this.add(P, (where === 'front' ? 0.035 : 0.045) * (0.8 + 0.4 * rand()) * k, Math.min(1, 0.5 + 0.3 * k), [bi]);
    }
  }

  clear() { this.list.length = 0; this.wet = 0; this.upload(); STAIN_U.uWet.value = 0; }

  upload() {
    const U = STAIN_U;
    for (let i = 0; i < N; i++) {
      const t = this.list[i];
      if (t) { U.uSt.value[i].set(t.x, t.y, t.z, t.r); U.uSa.value[i] = t.a; U.uSg.value[i] = t.age; } else U.uSa.value[i] = 0;
    }
  }

  update(dt) {
    const pl = this.pl, g = pl.game;
    const inWater = !!(pl.swim || pl.dive);
    const rain = g.interior || (pl.vehicle && !pl.vehicle.def.bike && !pl.vehicle.isBoat) ? 0 : (g.weather ? g.weather.rain : 0);
    // Wet: soaked by a swim, by the rain little by little; dries slowly.
    if (inWater) this.wet = 1;
    else if (rain > 0.15) this.wet = Math.min(1, this.wet + dt * rain * 0.03);
    else this.wet = Math.max(0, this.wet - dt / (g.interior ? 120 : 200));
    STAIN_U.uWet.value = this.wet;
    if (!this.list.length) return;
    // Dries in a minute or two; the rain washes it, a swim takes it off.
    const wash = inWater ? 0.6 : rain > 0.15 ? rain * 0.005 : 0;
    let changed = false;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const t = this.list[i];
      if (t.age < 1) { t.age = Math.min(1, t.age + dt / 90); changed = true; }
      if (wash) { t.a -= wash * dt; changed = true; if (t.a <= 0.02) this.list.splice(i, 1); }
    }
    if (changed) this.upload();
  }
}
