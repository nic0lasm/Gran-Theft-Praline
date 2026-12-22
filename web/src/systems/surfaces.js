// What the tyres roll on. The engine's ground is one slab with one
// friction (physics.js, carDynamics.weather): a car held on Bellecour's red
// gravel or on a soaked lawn as on dry asphalt, braked as short, and left no
// trace; it threw up grey rubber smoke from the gravel and drew black
// rubber on the grass.
//
// Now the ground's own kinds (the cells the ground shader paints,
// world/groundDetail.js: carriageway asphalt; pavements in asphalt, granite
// slabs or exposed-aggregate concrete; the setts of Vieux Lyon's lanes;
// Bellecour's red gravel; the lawns) are read under every wheel near the
// player, and each holds a tyre as that material does:
//
// - Grip: the peak friction of a car tyre, dry / wet (road surveys and
//   tyre tests: asphalt 0.9 / 0.65, polished granite slabs 0.78 / 0.45,
//   aggregate concrete 0.85 / 0.62, worn granite setts 0.75 / 0.45, loose
//   gravel over a compacted bed 0.6 / 0.55 — the stones roll under the
//   tread, water changes little —, a lawn 0.5 / 0.28: wet grass on soil is
//   nearly ice). Per wheel, as a share of what the asphalt gives at the
//   same wetness (the game's wet model stays as it was), in the engine's
//   tyre callbacks (carDynamics.js) and on the planar model and the
//   two-wheelers (vehicle.js: a bike leaned over on gravel or wet grass
//   loses its front and goes down).
// - Rolling resistance: the tread sinks and ploughs. Crr 0.012 on asphalt
//   (what the game's coasting already holds), 0.02 on setts, 0.04 on loose
//   gravel, 0.06 on a dry lawn, 0.1 on a soaked one: the difference pulls
//   back at each wheel (carDynamics drive(); vehicle.js for the others).
//   A car coasting on wet grass loses ~0.9 m/s² more than on the road.
// - Setts shake the body (random vertical pushes at the wheels growing
//   with the speed, a tremor in the view).
// - Traces: every tyre rolling on gravel presses a rut (the stones pushed
//   aside into two little ridges, the bed under them darker and smoother),
//   deeper where the wheel spins or slides and under a heavy van; on a dry
//   lawn the blades it flattens catch the sky; a wet lawn tears into mud
//   where a wheel spins. They stay (a ring of 4,000 pieces, the oldest
//   fading), drawn as a multiplier of the ground under them (2 × dst × src
//   blending: shadows, wetness and the photographed grain stay theirs).
// - Thrown: a wheel spinning or sliding on gravel throws chips back off the
//   tread and, when the gravel is dry, a red dust that hangs in the air
//   (plumes.js, carried by the wind); a fast car raises a trail of it just
//   rolling. On a wet lawn, clods of earth and torn turf. Never rubber smoke
//   nor black marks there (game.js).
// - Sound: no tyre squeal on gravel or grass (it crackles instead: the
//   stones under the tread, recorded gravel steps fired as grains at the
//   pace of the wheel), less on setts.

import * as THREE from 'three';
import { makeRng, clamp } from '../util.js';
import { WEATHER } from './weather.js';
import { reliefAt, reliefUniforms, RELIEF_GLSL } from '../world/relief.js';

const rnd = makeRng(0x5f3a91);
const GRAV = 9.81;

export const SURF = { ASPHALT: 0, SLAB: 1, CONCRETE: 2, SETTS: 3, GRAVEL: 4, GRASS: 5 };
export const SURF_NAMES = ['asphalt', 'slab', 'concrete', 'setts', 'gravel', 'grass'];
// Peak friction of a car tyre, dry and wet.
const MU = [[0.9, 0.648], [0.78, 0.45], [0.85, 0.62], [0.75, 0.45], [0.6, 0.55], [0.5, 0.28]];
// Rolling resistance coefficient, dry and wet.
const CRR = [[0.012, 0.012], [0.012, 0.012], [0.013, 0.013], [0.02, 0.02], [0.04, 0.042], [0.06, 0.1]];
// How much of the asphalt's squeal a sliding tyre makes there.
const SQUEAL = [1, 0.85, 1, 0.55, 0, 0.05];
const NEAR = 90; // m from the player: wheels looked at
const RUTS = 4000; // pieces of rut
const GRIT = 900; // chips and clods in the air
const _size = new THREE.Vector2(), _d = new THREE.Vector3();

// The rut pieces: a quad from (x0, z0) to (x1, z1), w wide, drawn as a
// multiplier of what lies under it (src = m / 2 with DstColor·src + dst·SrcColor).
const RUT_VERT = /* glsl */ `
attribute vec4 iSeg; attribute vec4 iDat;
varying vec2 vUv; varying vec4 vDat; varying float vFade; varying float vAlong;
uniform float uHead; uniform float uCap; uniform vec3 uCam;
${RELIEF_GLSL}
void main() {
  vec2 a = iSeg.xy, b = iSeg.zw, d = b - a;
  float L = max(length(d), 1e-4);
  vec2 f = d / L, s = vec2(-f.y, f.x);
  float w = iDat.x;
  // (each end reaches a little past its point: the pieces overlap, no gaps)
  float ext = min(0.5 * w, 0.12);
  vec2 p = a + f * (position.y * (L + 2.0 * ext) - ext) + s * position.x * w * 1.9;
  vec3 wp = vec3(p.x, reliefY(p) + 0.018, p.y);
  vUv = vec2(position.x * 1.9, position.y);
  vAlong = position.y * L;
  vDat = iDat;
  // (the oldest tenth of the ring fades away; far ones fade into the ground)
  float age = mod(uHead - float(gl_InstanceID) + uCap, uCap);
  vFade = smoothstep(uCap, uCap * 0.88, age) * (1.0 - smoothstep(70.0, 95.0, distance(wp, uCam)));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const RUT_FRAG = /* glsl */ `
varying vec2 vUv; varying vec4 vDat; varying float vFade; varying float vAlong;
uniform float uWet;
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float u = abs(vUv.x), k = vDat.y * vFade, type = vDat.z;
  if (k < 0.004 || u > 0.95) discard;
  // across: the tyre's band (|u| < 0.5), the ridges pushed out beside it
  float band = 1.0 - smoothstep(0.42, 0.55, u);
  float ridge = smoothstep(0.45, 0.6, u) * (1.0 - smoothstep(0.72, 0.95, u));
  // (the tread's blocks, every 3-4 cm along, faint, gone when too fine to see)
  float along = vAlong + vDat.w;
  float fw = fwidth(along);
  float tread = (step(0.5, fract(along / 0.034 + h1(floor(vUv.x * 4.0)) * 0.5)) - 0.5) * (1.0 - smoothstep(0.01, 0.03, fw));
  vec3 m = vec3(1.0);
  if (type < 0.5) {
    // gravel: the bed pressed smooth and darker, the stones heaped beside it lighter
    vec3 bed = mix(vec3(0.8, 0.78, 0.77), vec3(0.7, 0.68, 0.67), uWet) * (1.0 + 0.08 * tread);
    m = mix(vec3(1.0), bed, band) * mix(vec3(1.0), vec3(1.16, 1.12, 1.08), ridge);
  } else if (type < 1.5) {
    // a dry lawn: the blades laid flat catch the sky
    m = mix(vec3(1.0), vec3(1.2, 1.17, 1.02), band * (0.8 + 0.2 * tread));
  } else {
    // a wet lawn torn up: brown earth in the band, clods thrown beside it
    m = mix(vec3(1.0), vec3(1.95, 0.8, 1.6) * (0.85 + 0.15 * tread), band) * mix(vec3(1.0), vec3(1.5, 0.9, 1.3), ridge * 0.7);
  }
  m = mix(vec3(1.0), m, clamp(k, 0.0, 1.0));
  gl_FragColor = vec4(m * 0.5, 1.0);
}`;

// Chips and clods: lit like a grey card in the street (as puddles.js).
const GRIT_VERT = /* glsl */ `
attribute vec3 aC; attribute float aS;
uniform float uScale;
varying vec3 vC; varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = aS * uScale / max(-mv.z, 0.5);
  vC = aC; vA = clamp(px * 0.6, 0.0, 1.0) * step(0.0001, aS);
  gl_PointSize = clamp(px, 1.5, 40.0);
}`;
const GRIT_FRAG = /* glsl */ `
uniform vec3 uLit;
varying vec3 vC; varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  if (dot(d, d) > 0.25 || vA < 0.02) discard;
  gl_FragColor = vec4(uLit * vC * (0.8 + 0.4 * (0.5 - d.y)), vA);
}`;

export class Surfaces {
  constructor(game) {
    this.game = game;
    this.tex = null;
    this.ruts = null;
    this.grit = null;
    this.gAlive = 0;
    this.gi = 0;
    this.on = true;
    this.test = null;
    this.squeal = 1; // the player's tyres: how much of the squeal there
    this.crunchT = 0;
    this.stats = { wheels: 0, loose: 0, ruts: 0, chips: 0, dust: 0, setts: 0, ice: 0 };
    this._ice = { mu: 1, black: 0, plate: 0, rime: 0, t: 0 };
  }

  bind() {
    const w = this.game.world, det = w && w.groundMaterial && w.groundMaterial.userData.detail;
    if (!det || !det.tType.value.image || !det.tDist.value.image) return false;
    const g = w.grid;
    this.tex = { types: det.tType.value.image.data, dist: det.tDist.value.image.data, minX: g.minX, minZ: g.minZ, w: g.w, h: g.h, ref: det.tType.value };
    return true;
  }

  // The material under (x, z) (SURF), -1 off the drawn ground.
  at(x, z) {
    // (laid by a test: rectangles of a surface { x0, x1, z0, z1, s })
    if (this.test) for (const r of this.test) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r.s;
    if (!this.tex && !this.bind()) return -1;
    const T = this.tex;
    if (T.ref !== this.game.world.groundMaterial.userData.detail.tType.value && !this.bind()) return -1;
    const ix = Math.floor(x - T.minX), iz = Math.floor(z - T.minZ);
    if (ix < 0 || iz < 0 || ix >= T.w || iz >= T.h) return -1;
    const i = (iz * T.w + ix) * 4, ty = T.types;
    if (ty[i + 2] > 127) return -1;
    let k = Math.round(ty[i] / 60);
    if (k === 0) return SURF.ASPHALT;
    if (k >= 2) {
      // (the gravel's smoothed edge, as the shader draws it: blue = metres
      // inside the gravel, ±8)
      const pe = (T.dist[i + 2] / 255 - 0.5) * 16;
      if (Math.abs(pe) < 1) k = pe > 0 ? 2 : k === 2 ? 3 : k;
      return k === 2 ? SURF.GRAVEL : SURF.GRASS;
    }
    // Paving: Vieux Lyon's setts (alpha 128), a bridge's aggregate concrete
    // (green 128), asphalt (green 255, or a pavement under ~5 m from wall to
    // kerb: gdAsph), granite slabs otherwise.
    if (ty[i + 3] < 191) return SURF.SETTS;
    const gG = ty[i + 1];
    if (gG > 76 && gG < 191) return SURF.CONCRETE;
    if (gG >= 191) return SURF.ASPHALT;
    const wall = T.dist[i] / 255 * 9 - 1, kerb = (T.dist[i + 1] / 255 - 0.5) * 16;
    if (kerb > -0.3 && wall + kerb < 5.2) return SURF.ASPHALT;
    return SURF.SLAB;
  }

  // Grip of surface s against the asphalt's, at the street's wetness.
  gripK(s, wet = WEATHER.wet) {
    if (s <= 0) return 1;
    const m = MU[s], a = MU[0];
    return (m[0] + (m[1] - m[0]) * wet) / (a[0] + (a[1] - a[0]) * wet);
  }
  // Rolling resistance over the asphalt's.
  crrX(s, wet = WEATHER.wet) {
    if (s <= 0) return 0;
    const c = CRR[s];
    return c[0] + (c[1] - c[0]) * wet - CRR[0][0];
  }

  update(dt) {
    const g = this.game;
    const st = this.stats;
    st.wheels = st.loose = st.setts = 0;
    if (g.interior || !this.on) {
      this.squeal = 1;
      if (this.ruts) this.ruts.visible = false;
      if (this.grit) this.grit.visible = false;
      return;
    }
    const pl = g.player, cam = g.camera.position, wet = WEATHER.wet, fr = g.frost || { on: false };
    const sn = g.snow && g.snow.on ? g.snow : null;
    let pSq = 1, crunch = 0, rough = 0, iceCrack = 0;
    st.ice = 0;
    for (const v of g.vehicles) {
      if (v.isBoat || v.removed || v.plunge || v.def.tram || v.dead) { if (v.surf) v.surf = null; continue; }
      const near = Math.abs(v.x - pl.x) < NEAR && Math.abs(v.z - pl.z) < NEAR;
      if (!near || (v.speed < 0.3 && !v.surf && !(v.dyn && v.dyn.wheels))) { if (v.surf) v.surf = null; continue; }
      const d = v.def, bike = !!d.bike;
      const S = v.surf || (v.surf = { sn: new Uint8Array(4), snowy: false, s: new Int8Array(4), k: new Float32Array(4).fill(1), crr: new Float32Array(4), n: 0, any: false, loose: 0, setts: 0, last: new Float32Array(8).fill(NaN), dist: new Float32Array(4), acc: new Float32Array(4), mean: 1 });
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
      const n = bike ? 2 : Math.min(4, (v.wheels || []).length);
      S.n = n;
      const air = (v.y || 0) > 0.5 && !bike;
      const draw = Math.hypot(v.x - cam.x, v.z - cam.z) < 80;
      const vF = v.vx * fx + v.vz * fz, vS = v.vx * sx + v.vz * sz;
      const R = v.dyn && v.dyn.wheels;
      let any = false, loose = 0, setts = 0, ksum = 0, snowy = false;
      for (let i = 0; i < n; i++) {
        let lx, lz;
        if (bike) { lx = 0; lz = (i === 0 ? 1 : -1) * v.halfL * 0.62; }
        else { const h = v.wheels[i].parent.position; lx = h.x; lz = h.z; }
        const wx = v.x + fx * lz + sx * lx, wz = v.z + fz * lz + sz * lx;
        const o = R ? R[i] : null;
        const s = air || (o && !o.contact) ? -1 : this.at(wx, wz);
        S.s[i] = s;
        S.sn[i] = 0;
        S.k[i] = s > 0 ? this.gripK(s, wet) : 1;
        S.crr[i] = s > 0 ? this.crrX(s, wet) : 0;
        if (fr.on && s >= 0) {
          // Ice or hoarfrost under the tyre (frost.js): what it leaves of
          // the ground's own grip.
          const m = MU[s], mu0 = m[0] + (m[1] - m[0]) * wet;
          const ice = fr.at(wx, wz, mu0, s === SURF.GRASS ? 3 : s === SURF.GRAVEL ? 2 : 0, this._ice);
          if (ice.mu < mu0 - 1e-3) {
            // (the player's: salted lanes and winter tyres. A December
            // morning is felt, it does not take the car from him.)
            S.k[i] *= v === pl.vehicle && fr.mild ? Math.max(0.86, ice.mu / mu0) : ice.mu / mu0;
            any = true; st.ice++;
            if (v === pl.vehicle) {
              pSq = Math.min(pSq, 1 - 0.8 * Math.max(ice.plate, ice.black));
              if (ice.plate > 0.5 && v.speed > 2) iceCrack = Math.max(iceCrack, Math.min(1, v.speed / 12));
            }
          }
          if (ice.cover > 0.2 && sn) {
            // Snow (snow.js): the tyre ploughs through the loose snow, and
            // near the camera presses its track in it.
            S.crr[i] += sn.crr(ice.snow);
            any = true;
            if (ice.cover > 0.5) { S.sn[i] = 1; snowy = true; if (v === pl.vehicle) pSq = Math.min(pSq, 0.08 + 0.5 * ice.slush); }
            if (draw) {
              const rubS = o ? Math.max(Math.abs(o.av * v.wheelR - vF), Math.abs(vS)) : Math.abs(vS);
              const tw = bike ? (d.cycle ? 0.04 : d.moto ? 0.15 : 0.12) : d.bus || d.garbage ? 0.3 : d.van ? 0.22 : 0.2;
              sn.wheel(v, i, wx, wz, tw, rubS, ice);
            }
          } else if (v.snLast) v.snLast[i * 2] = NaN;
        }
        ksum += S.k[i];
        st.wheels++;
        if (s > 0) any = true;
        if (s === SURF.SETTS) { setts++; st.setts++; }
        if (v === pl.vehicle && s > 0) pSq = Math.min(pSq, SQUEAL[s]);
        const soft = s === SURF.GRAVEL || s === SURF.GRASS;
        if (!soft) { S.last[i * 2] = NaN; continue; }
        loose++; st.loose++;
        // How fast the tread rubs the ground: spinning or locked (Jolt
        // wheels), sliding sideways.
        let rub = 0;
        if (o) rub = Math.max(Math.abs(o.av * v.wheelR - vF), Math.abs(vS) * (i >= 2 || bike ? 1 : 0.6));
        else rub = Math.max(Math.abs(vS), v.handbrakeOn && v.speed > 2 && lz < 0 ? v.speed : 0);
        if (v === pl.vehicle) {
          if (s === SURF.GRAVEL) crunch = Math.max(crunch, Math.min(1, (v.speed + rub * 0.7) / 9) * (bike && d.cycle ? 0.5 : 1));
        }
        if (!draw) { S.last[i * 2] = NaN; continue; }
        this.trace(v, S, i, s, wx, wz, rub, bike, wet);
        if (rub > 1.2 || (s === SURF.GRAVEL && v.speed > 6)) this.throwUp(v, S, i, s, wx, wz, rub, fx, fz, sx, sz, lx, o, bike, wet, dt);
      }
      S.any = any;
      S.snowy = snowy;
      S.loose = loose;
      S.setts = setts;
      S.mean = n ? ksum / n : 1;
      if (v === pl.vehicle && setts) rough = Math.min(1, v.speed / 10) * setts / n;
      if (!any && v.speed < 0.3 && !(v.dyn && v.dyn.wheels)) v.surf = null;
    }
    this.squeal = pl.vehicle ? pSq : 1;
    // The player's own wheels on gravel: the crackle; on setts: a tremor.
    if (crunch > 0.02 && g.audio && g.audio.play) {
      this.crunchT -= dt * (6 + 26 * crunch);
      if (this.crunchT <= 0) {
        this.crunchT = 0.5 + rnd() * 0.6;
        g.audio.play('step-gravel', { vol: 0.08 + 0.22 * crunch, bus: 'own', rate: 1.25 + 0.4 * rnd(), vary: 0.1, rev: 0, offset: rnd() * 0.3, dur: 0.12 });
      }
    }
    // A frozen puddle cracking under the player's tyres.
    if (iceCrack > 0 && g.audio && g.audio.play && g.time - (this.crackAt || -9) > 0.35 + rnd() * 0.5) {
      this.crackAt = g.time;
      g.audio.play('glass', { vol: 0.05 + 0.1 * iceCrack, bus: 'own', rate: 1.7 + 0.5 * rnd(), vary: 0.1, rev: 0, dur: 0.09 });
    }
    if (rough > 0.05 && g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.06 * rough);
    if (this.gAlive || (this.grit && this.grit.visible)) this.chips(dt);
    if (this.ruts) {
      this.ruts.visible = this.rutN > 0;
      const u = this.ruts.material.uniforms;
      u.uWet.value = wet;
      u.uCam.value.copy(cam);
    }
  }

  // A piece of rut from where the wheel was to where it is.
  trace(v, S, i, s, wx, wz, rub, bike, wet) {
    const lx = S.last[i * 2], lz = S.last[i * 2 + 1];
    if (Number.isNaN(lx)) { S.last[i * 2] = wx; S.last[i * 2 + 1] = wz; return; }
    const L = Math.hypot(wx - lx, wz - lz);
    if (L < 0.3) return;
    if (L > 3) { S.last[i * 2] = wx; S.last[i * 2 + 1] = wz; return; }
    const d = v.def;
    const heavy = d.bus || d.garbage || d.armored ? 1.45 : d.van ? 1.2 : d.cycle ? 0.4 : bike ? 0.7 : 1;
    const w = bike ? (d.cycle ? (d.skate ? 0.05 : 0.04) : d.moto ? 0.15 : 0.12) : d.bus || d.garbage ? 0.3 : d.van ? 0.22 : 0.2;
    const slip = clamp((rub - 0.8) / 5, 0, 1);
    let type = 0, k;
    if (s === SURF.GRAVEL) k = (0.42 + 0.15 * wet) * heavy + 0.55 * slip;
    else if (wet > 0.45 || slip > 0.35) { type = 2; k = (0.25 + 0.4 * wet) * heavy + 0.75 * slip; }
    else { type = 1; k = 0.45 * heavy; }
    this.lay(lx, lz, wx, wz, w, Math.min(1.25, k), type, S.dist[i]);
    S.dist[i] = (S.dist[i] + L) % 100;
    S.last[i * 2] = wx; S.last[i * 2 + 1] = wz;
  }

  lay(x0, z0, x1, z1, w, k, type, along) {
    if (!this.ruts) this.initRuts();
    const R = this.ruts, i = this.ri;
    R.seg[i * 4] = x0; R.seg[i * 4 + 1] = z0; R.seg[i * 4 + 2] = x1; R.seg[i * 4 + 3] = z1;
    R.dat[i * 4] = w; R.dat[i * 4 + 1] = k; R.dat[i * 4 + 2] = type; R.dat[i * 4 + 3] = along;
    // (only the piece written goes to the GPU)
    R.iSeg.addUpdateRange(i * 4, 4); R.iSeg.needsUpdate = true;
    R.iDat.addUpdateRange(i * 4, 4); R.iDat.needsUpdate = true;
    this.ri = (i + 1) % RUTS;
    this.rutN = Math.min(RUTS, this.rutN + 1);
    R.geometry.instanceCount = this.rutN;
    R.material.uniforms.uHead.value = this.ri - 1 < 0 ? RUTS - 1 : this.ri - 1;
    this.stats.ruts++;
  }

  initRuts() {
    const base = new THREE.PlaneGeometry(1, 1, 1, 1);
    // (x across -0.5..0.5, y along 0..1)
    const pos = base.attributes.position;
    for (let j = 0; j < pos.count; j++) pos.setY(j, pos.getY(j) + 0.5);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', pos);
    const seg = new Float32Array(RUTS * 4), dat = new Float32Array(RUTS * 4);
    const iSeg = new THREE.InstancedBufferAttribute(seg, 4).setUsage(THREE.DynamicDrawUsage);
    const iDat = new THREE.InstancedBufferAttribute(dat, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iSeg', iSeg); geo.setAttribute('iDat', iDat);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...reliefUniforms, uHead: { value: 0 }, uCap: { value: RUTS }, uWet: { value: 0 }, uCam: { value: new THREE.Vector3() } },
      vertexShader: RUT_VERT, fragmentShader: RUT_FRAG,
      transparent: true, depthWrite: false, fog: false, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 1;
    m.userData.noBatch = true; m.userData.noAO = true; m.userData.noOcclude = true; m.userData.shared = true;
    m.castShadow = false; m.receiveShadow = false;
    m.name = 'ruts';
    m.visible = false;
    this.ruts = m;
    m.seg = seg; m.dat = dat; m.iSeg = iSeg; m.iDat = iDat;
    this.ri = 0; this.rutN = 0;
    this.game.scene.add(m);
  }

  // Chips, dust, clods off a wheel that spins, slides, or runs fast on
  // dry gravel.
  throwUp(v, S, i, s, wx, wz, rub, fx, fz, sx, sz, lx, o, bike, wet, dt) {
    const g = this.game, d = v.def;
    const gravel = s === SURF.GRAVEL;
    const slip = clamp((rub - 1.2) / 6, 0, 1);
    // The tread's own speed backwards (a spinning wheel throws behind it).
    const spin = o ? o.av * v.wheelR : v.forwardSpeed || 0;
    const back = clamp(spin - (v.vx * fx + v.vz * fz), -12, 12);
    const side = Math.sign(lx) || (rnd() < 0.5 ? 1 : -1);
    // Chips (gravel) or clods (a wet lawn): only when the tread rubs.
    if (slip > 0 && (gravel || wet > 0.35)) {
      S.acc[i] += dt * 60 * slip * (bike ? 0.4 : 1);
      if (!this.grit) this.initGrit();
      for (let m = 0; S.acc[i] >= 1 && m < 12; S.acc[i]--, m++) {
        const u = 0.3 + 0.7 * rnd();
        const vx = v.vx * 0.4 - fx * back * 0.55 * u + sx * side * (0.3 + 1.6 * rnd()) + (rnd() - 0.5) * 1.2;
        const vz = v.vz * 0.4 - fz * back * 0.55 * u + sz * side * (0.3 + 1.6 * rnd()) + (rnd() - 0.5) * 1.2;
        const vy = 0.8 + 3.2 * rnd() * (0.4 + 0.6 * slip);
        let r, gg, b, size;
        if (gravel) {
          // the red and grey stones of the square
          const t = rnd();
          r = 0.46 + 0.2 * t; gg = 0.24 + 0.22 * t; b = 0.16 + 0.22 * t; size = 0.018 + 0.022 * rnd();
        } else if (rnd() < 0.7) { r = 0.22; gg = 0.15; b = 0.09; size = 0.02 + 0.03 * rnd(); }
        else { r = 0.12; gg = 0.2; b = 0.06; size = 0.025 + 0.03 * rnd(); }
        this.emit(wx - fx * 0.15 * Math.sign(back || 1), 0.06, wz - fz * 0.15 * Math.sign(back || 1), vx, vy, vz, r, gg, b, size);
        this.stats.chips++;
      }
    }
    // Dust off dry gravel: the tread rubbing, or just a fast wheel.
    if (gravel && wet < 0.3 && g.effects && g.effects.plumes) {
      const dry = 1 - wet / 0.3;
      const rate = (slip * 14 + Math.max(0, v.speed - 6) * 0.45) * dry * (bike && d.cycle ? 0.2 : 1) * (i >= 2 || bike ? 1 : 0.45);
      v.dustAcc = (v.dustAcc || 0) + rate * dt;
      for (let m = 0; v.dustAcc >= 1 && m < 4; v.dustAcc--, m++) {
        g.effects.plumes.emit(wx + (rnd() - 0.5) * 0.4, 0.25 + (v.y || 0), wz + (rnd() - 0.5) * 0.4, {
          vx: v.vx * 0.35 - fx * back * 0.2 + sx * side * 0.6, vy: 0.2 + 0.5 * rnd(), vz: v.vz * 0.35 - fz * back * 0.2 + sz * side * 0.6,
          life: 3 + 2.6 * rnd(), s0: 0.5 + 0.4 * rnd(), s1: 3 + 2.6 * rnd() * (0.5 + 0.5 * slip),
          a0: (0.28 + 0.3 * rnd()) * (0.35 + 0.65 * Math.max(slip, Math.min(1, v.speed / 14))) * dry,
          r: 0.8, g: 0.62, b: 0.52, b0: 0.05, tau: 1, kh: 1.4, fp: 1.4,
        });
        this.stats.dust++;
      }
    }
  }

  initGrit() {
    const geo = new THREE.BufferGeometry();
    this.gPos = new Float32Array(GRIT * 3);
    this.gVel = new Float32Array(GRIT * 3);
    this.gCol = new Float32Array(GRIT * 3);
    this.gSize = new Float32Array(GRIT);
    this.gSz0 = new Float32Array(GRIT);
    this.gLife = new Float32Array(GRIT);
    this.gBase = new Float32Array(GRIT);
    geo.setAttribute('position', new THREE.BufferAttribute(this.gPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aC', new THREE.BufferAttribute(this.gCol, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aS', new THREE.BufferAttribute(this.gSize, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 900 }, uLit: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: GRIT_VERT, fragmentShader: GRIT_FRAG,
      transparent: true, depthWrite: false, fog: false,
    });
    const p = new THREE.Points(geo, mat);
    p.frustumCulled = false;
    p.renderOrder = 4;
    p.userData.noBatch = true; p.userData.noAO = true; p.userData.noOcclude = true;
    p.onBeforeRender = (r, sc, cam) => {
      const t = r.getRenderTarget();
      const h = t ? t.height : r.getDrawingBufferSize(_size).y;
      mat.uniforms.uScale.value = h / (2 * Math.tan(((cam.fov || 50) * Math.PI) / 360));
    };
    p.visible = false;
    p.name = 'grit';
    this.gMat = mat;
    this.grit = p;
    this.game.scene.add(p);
  }

  emit(x, y, z, vx, vy, vz, r, g, b, size) {
    const i = this.gi; this.gi = (this.gi + 1) % GRIT;
    const j = i * 3, base = reliefAt(x, z);
    this.gBase[i] = base;
    this.gPos[j] = x; this.gPos[j + 1] = y + base; this.gPos[j + 2] = z;
    this.gVel[j] = vx; this.gVel[j + 1] = vy; this.gVel[j + 2] = vz;
    this.gCol[j] = r; this.gCol[j + 1] = g; this.gCol[j + 2] = b;
    this.gSize[i] = this.gSz0[i] = size;
    if (this.gLife[i] <= 0) this.gAlive++;
    this.gLife[i] = 2.5;
  }

  // The stones in flight: ballistic (too heavy for the air to matter
  // much), one bounce, then they lie with the others.
  chips(dt) {
    const g = this.game, P = this.gPos, V = this.gVel, Lf = this.gLife, S = this.gSize;
    let alive = 0;
    for (let i = 0; i < GRIT; i++) {
      if (Lf[i] <= 0) continue;
      Lf[i] -= dt;
      const j = i * 3;
      if (Lf[i] <= 0) { S[i] = 0; continue; }
      const k = Math.max(0, 1 - 0.02 * dt * Math.hypot(V[j], V[j + 1], V[j + 2]));
      V[j] *= k; V[j + 2] *= k; V[j + 1] = V[j + 1] * k - GRAV * dt;
      P[j] += V[j] * dt; P[j + 1] += V[j + 1] * dt; P[j + 2] += V[j + 2] * dt;
      const floor = this.gBase[i] + 0.01;
      if (P[j + 1] < floor) {
        P[j + 1] = floor;
        if (V[j + 1] < -1.2) { V[j + 1] *= -0.3; V[j] *= 0.5; V[j + 2] *= 0.5; }
        else { Lf[i] = 0; S[i] = 0; continue; }
      }
      alive++;
    }
    this.gAlive = alive;
    const geo = this.grit.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aS.needsUpdate = true;
    geo.attributes.aC.needsUpdate = true;
    this.grit.visible = alive > 0 && !g.interior;
    // (lit as the puddles' drops: a grey card in the street)
    const sky = g.sky, sun = sky.sun, hemi = sky.hemi;
    const shade = 0.16 * (hemi ? hemi.intensity : 0.75);
    let lit = 0;
    if (sun && sun.intensity > 0) { _d.copy(sun.position).sub(sun.target.position); const l = _d.length(); lit = 0.12 * sun.intensity * Math.sqrt(Math.max(0, l > 0 ? _d.y / l : 0)); }
    const night = sky.night || 0, c = sun ? sun.color : null;
    this.gMat.uniforms.uLit.value.setRGB(Math.max(shade, 0.035 * night) + lit * (c ? c.r : 1), Math.max(shade, 0.035 * night) + lit * (c ? c.g : 1), Math.max(shade, 0.035 * night) + lit * (c ? c.b : 1));
  }

  reset() {
    if (this.gLife) { this.gLife.fill(0); this.gSize.fill(0); this.gAlive = 0; }
    if (this.ruts) { this.rutN = 0; this.ri = 0; this.ruts.geometry.instanceCount = 0; this.ruts.visible = false; }
    for (const v of this.game.vehicles) v.surf = null;
    this.squeal = 1;
  }
}
