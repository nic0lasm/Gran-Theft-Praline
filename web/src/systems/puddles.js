// The water lying on the street after rain, as the tyres and the feet meet
// it. The ground shader draws the puddles (world/groundDetail.js: a noise
// field over the road and the pavements, deeper along the gutter, more of
// them the wetter the street); this reads the same field to know how much
// water there is under each wheel and each foot.
//
// - Depth: a film over all the wet ground, from a few tenths of a
//   millimetre on a damp street to a couple in a downpour; in a puddle it
//   deepens from its edge to ~2.5 cm at its lowest (the gutter pools along
//   the kerb are the deepest). The run-off of a broken hydrant
//   (geyser.js) lies the same way.
// - Hydroplaning (Horne, NASA 1963): a tyre is lifted off the road by the
//   water wedge it cannot squeeze out fast enough. Full lift at
//   Vp = 6.36·√p km/h (p the inflation pressure in kPa: ~96 km/h for a
//   car at 2.3 bar, far more for a lorry or a bus); before that the share
//   of the contact patch afloat grows as (v/Vp)², once the water is deeper
//   than the tread drains (~1 mm, all of it past 5 mm). What floats has no
//   grip: in a deep puddle at 50 km/h a car keeps three quarters of its
//   grip, at 90 a fifth (the steering goes light, the brakes lock), and it
//   bites again where the water ends. Per wheel, in the engine's tyre
//   callbacks (carDynamics.js), and on the planar model and the
//   two-wheelers (vehicle.js: a bike leaned over in a puddle loses its
//   front and goes down).
// - Drag: the tyre ploughs the water out of its way and gives it its
//   momentum, F = ṁ·0.7v = 0.7ρ·w·h·v² (~900 N a tyre at 72 km/h in
//   15 mm; a rear tyre, in the channel the front one has just cleared, a
//   third of that): a car with one side in a gutter pool is pulled towards
//   it and slowed.
// - Splash: that water, ρ·w·h·v kg a second a tyre, is thrown out
//   sideways and forwards as a bow wave (half to nine tenths of the car's
//   speed, 15 to 55° up), and up off the tread behind. Drops fly and fall
//   back with the air's drag; a sheet reaches a few metres at 50 km/h, and
//   whoever stands in its way is soaked (peds.js splashes()).
// - Feet: someone running through a puddle kicks up a little water.

import * as THREE from 'three';
import { makeRng, clamp } from '../util.js';
import { GROUND_FX } from '../world/groundDetail.js';
import { WEATHER } from './weather.js';
import { reliefAt } from '../world/relief.js';
import { WATER_VERT, WATER_FRAG } from './fireHose.js';

const rnd = makeRng(0x9d1e57);
const RHO = 1000, GRAV = 9.81;
const DEEP = 0.025; // m: the lowest of a puddle
const TREAD = 0.001; // m of water the tread drains (worn tyres: 3-4 mm grooves)
const FULL = 0.005; // m: past this the whole contact patch can float
const NEAR = 80; // m from the camera: splashes drawn
const CAP = 3600; // drops
const KG = 0.07; // kg of water a drop stands for
// The water a tyre ploughs leaves at ~0.7 of the car's speed (the bow
// wave, splash()): the momentum it carries off, ṁ·0.7v, is the drag.
const SHED = 0.7;
const REAR = 0.35;
const _size = new THREE.Vector2(), _d = new THREE.Vector3();

// Inflation pressures (kPa) and tyre widths (m).
function tyreOf(d) {
  if (d.bus || d.garbage || d.armored) return { p: 800, w: 0.3 };
  if (d.van) return { p: 420, w: 0.22 };
  if (d.cycle) return { p: d.scoot ? 250 : 400, w: d.skate ? 0.05 : 0.035 };
  if (d.bike) return { p: d.moto ? 270 : 220, w: d.moto ? 0.16 : 0.12 };
  if (d.profile === 'coupe') return { p: 250, w: 0.245 };
  return { p: 230, w: 0.205 };
}
// Full hydroplaning speed (m/s). A narrow, rounded bike tyre cuts the water
// better than a car's flat one.
const vpOf = (t, bike) => (6.36 * Math.sqrt(t.p) / 3.6) * (bike ? 1.15 : 1);

// The ground shader's hash and value noise (groundDetail.js, gdPHash /
// gdPNoise): integer arithmetic, the same bits on the GPU and here.
function phash(ix, iz) {
  let h = (Math.imul(ix + 32768, 1597334677) ^ Math.imul(iz + 32768, 3812015801)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; h = Math.imul(h, 3266489917) >>> 0; h ^= h >>> 16;
  return (h >>> 8) / 16777216;
}
function pnoise(px, pz) {
  const ix = Math.floor(px), iz = Math.floor(pz);
  let fx = px - ix, fz = pz - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = phash(ix, iz), b = phash(ix + 1, iz), c = phash(ix, iz + 1), d = phash(ix + 1, iz + 1);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

export class Puddles {
  constructor(game) {
    this.game = game;
    this.tex = null; // the ground's cell types and distances (groundDetail.js)
    this.pts = null;
    this.ri = 0;
    this.alive = 0;
    this.on = false;
    this.stats = { wheels: 0, deep: 0, drops: 0, lift: 0, drag: 0, feet: 0 };
    this.test = null;
    this.sheets = new Map(); // vehicle → { side: ±1 sides throwing water, kg, reach, t }
  }

  bind() {
    const w = this.game.world, det = w && w.groundMaterial && w.groundMaterial.userData.detail;
    if (!det || !det.tType.value.image || !det.tDist.value.image) return false;
    const g = w.grid;
    this.tex = { types: det.tType.value.image.data, dist: det.tDist.value.image.data, minX: g.minX, minZ: g.minZ, w: g.w, h: g.h, ref: det.tDist.value };
    return true;
  }

  // The ground's kind at (x, z) as the shader sees it (0 road, 1 pavement,
  // 2 gravel, 3 grass), -1 off the map or where no street is drawn.
  kind(x, z) {
    if (!this.tex && !this.bind()) return -1;
    const T = this.tex, ix = Math.floor(x - T.minX), iz = Math.floor(z - T.minZ);
    if (ix < 0 || iz < 0 || ix >= T.w || iz >= T.h) return -1;
    const i = (iz * T.w + ix) * 4;
    if (T.types[i + 2] > 127) return -1;
    return Math.round(T.types[i] / 60);
  }

  // Metres to the kerb line (< 0 on the road), filtered as on the GPU.
  kerb(x, z) {
    const T = this.tex;
    const fx = Math.min(T.w - 1.001, Math.max(0, x - T.minX - 0.5)), fz = Math.min(T.h - 1.001, Math.max(0, z - T.minZ - 0.5));
    const ix = Math.floor(fx), iz = Math.floor(fz), ax = fx - ix, az = fz - iz;
    const b = (i, j) => T.dist[((iz + j) * T.w + ix + i) * 4 + 1];
    const v = (b(0, 0) * (1 - ax) + b(1, 0) * ax) * (1 - az) + (b(0, 1) * (1 - ax) + b(1, 1) * ax) * az;
    return (v / 255 - 0.5) * 16;
  }

  // Metres of a puddle's water at (x, z), frozen or not (no film, no
  // hydrant's run-off).
  pudDepth(x, z) {
    if (!this.tex && !this.bind()) return 0;
    if (this.tex.ref !== this.game.world.groundMaterial.userData.detail.tDist.value && !this.bind()) return 0;
    const k = this.kind(x, z);
    // (under a cover the ground is only as wet as the rain made it there:
    // systems/shelter.js)
    const sh = this.game.shelter;
    const wet = WEATHER.wet * (sh && sh.on ? sh.wetAt(x, z) : 1);
    if (k < 0 || k > 2.5 || wet <= 0.3) return 0;
    // (gdPud in groundDetail.js; the scans' grain at the edges left out)
    const dy = this.kerb(x, z);
    let n = pnoise(x * 0.13, z * 0.13) * 0.6 + pnoise(x * 0.41 + 11, z * 0.41 + 11) * 0.3;
    if (dy <= 0) n += 0.22 * smooth(0.9, 0.1, Math.abs(dy + 0.3));
    const th = 0.74 - 0.12 * wet, fill = smooth(0.3, 0.75, wet);
    return n > th ? DEEP * Math.pow(clamp((n - th) / 0.14, 0, 1), 0.7) * fill : 0;
  }

  // Metres of liquid water standing on the ground at (x, z) (what has
  // frozen is ice: frost.js).
  depth(x, z) {
    if (!this.tex && !this.bind()) return 0;
    if (this.tex.ref !== this.game.world.groundMaterial.userData.detail.tDist.value && !this.bind()) return 0;
    // (laid by a test: rectangles of water { x0, x1, z0, z1, h })
    if (this.test) for (const r of this.test) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r.h;
    const k = this.kind(x, z);
    if (k < 0 || k > 2.5) return 0;
    const sh = this.game.shelter;
    const wet = WEATHER.wet * (sh && sh.on ? sh.wetAt(x, z) : 1), fr = this.game.frost, ice = fr && fr.on ? fr.siteAt(x, z) : null;
    let d = this.pudDepth(x, z) * (ice ? 1 - ice.pud : 1);
    // A film over all the wet street, thicker while it pours.
    d = Math.max(d, wet * (0.0003 + 0.0016 * WEATHER.rain) * (ice ? 1 - ice.film : 1));
    // The run-off of a broken hydrant (GROUND_FX.uSpill, as the shader).
    const S = GROUND_FX.uSpill.value;
    for (let i = 0; i < 4; i++) {
      const s = S[i];
      if (s.z <= 0) continue;
      let sd = Math.hypot(x - s.x, z - s.y);
      if (sd > s.z * 2.6) continue;
      const dy = this.kerb(x, z);
      const gut = smooth(1.1, 0, Math.abs(dy + 0.3)) * (dy <= 0.4 ? 1 : 0);
      sd *= 1 + (0.42 - 1) * gut;
      const sr = s.z * (0.78 + 0.4 * pnoise(x * 0.55 + i * 7.3, z * 0.55 + i * 7.3));
      const sk = smooth(sr, sr * 0.72, sd) * s.w * (k > 2.5 ? 0.6 : 1);
      if (sk <= 0) continue;
      const sn = pnoise(x * 0.9 + 3, z * 0.9 + 3) * 0.6 + smooth(sr * 0.5, 0, sd) * 0.6 + gut * 0.25;
      d = Math.max(d, sk * (0.002 + DEEP * 0.8 * smooth(0.42, 0.62, sn)));
    }
    return d;
  }

  // Each frame, before the physics step: the water under every wheel near
  // the player (v.pud: depth and the grip left, per wheel), the drops.
  update(dt) {
    const g = this.game;
    const spill = GROUND_FX.uSpill.value.some((s) => s.z > 0);
    const was = this.on;
    this.on = (WEATHER.wet > 0.3 || spill || !!this.test) && !g.interior;
    if (!this.on) {
      if (was) for (const v of g.vehicles) v.pud = null;
      this.sheets.clear();
    } else {
      this.wheels(dt);
      // Feet in the water near the camera.
      const pl = g.player, cam = g.camera.position;
      if (!pl.vehicle && !pl.dead) this.foot(pl.x, pl.z, Math.hypot(pl.vx || 0, pl.vz || 0), dt);
      for (const p of g.peds.list) {
        if (p.dead || p.inVehicle || p.fly || p.rag || !(p.speed > 2.2)) continue;
        if (Math.abs(p.x - cam.x) > 30 || Math.abs(p.z - cam.z) > 30) continue;
        this.foot(p.x, p.z, p.speed, dt);
      }
    }
    if (this.alive || (this.pts && this.pts.visible)) this.drops(dt);
  }

  wheels(dt) {
    const g = this.game, pl = g.player, cam = g.camera.position;
    const st = this.stats;
    st.wheels = st.deep = 0; st.lift = 0; st.drag = 0;
    for (const [v, s] of this.sheets) if (g.time - s.t > 0.4) this.sheets.delete(v);
    for (const v of g.vehicles) {
      if (v.isBoat || v.removed || v.plunge || v.def.tram) continue;
      const near = Math.abs(v.x - pl.x) < 90 && Math.abs(v.z - pl.z) < 90;
      if (!near || (v.speed < 0.5 && !v.pud)) { if (v.pud) v.pud = null; continue; }
      const d = v.def, bike = !!d.bike;
      const P = v.pud || (v.pud = { d: new Float32Array(4), k: new Float32Array(4).fill(1), n: 0, tyre: tyreOf(d), any: false, F: 0 });
      const T = P.tyre, vp = vpOf(T, bike);
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
      const n = bike ? 2 : Math.min(4, (v.wheels || []).length);
      P.n = n;
      P.rear = 0;
      let any = false, minK = 1;
      const spd = v.speed;
      const draw = Math.hypot(v.x - cam.x, v.z - cam.z) < NEAR;
      for (let i = 0; i < n; i++) {
        let lx, lz;
        if (bike) { lx = 0; lz = (i === 0 ? 1 : -1) * v.halfL * 0.62; }
        else { const h = v.wheels[i].parent.position; lx = h.x; lz = h.z; }
        const wx = v.x + fx * lz + sx * lx, wz = v.z + fz * lz + sz * lx;
        if (lz < 0) P.rear |= 1 << i;
        const h = (v.y || 0) > 0.5 && !d.bike ? 0 : this.depth(wx, wz);
        P.d[i] = h;
        st.wheels++;
        // The share of the contact patch afloat: the water the tread can't
        // drain, at the speed it has to be squeezed out.
        const dE = clamp((h - TREAD) / (FULL - TREAD), 0, 1);
        const L = dE * Math.min(1, (spd / vp) * (spd / vp));
        P.k[i] = 1 - 0.92 * L;
        if (L > st.lift) st.lift = L;
        if (P.k[i] < minK) minK = P.k[i];
        if (h > 0.0025) {
          any = true; st.deep++;
          if (draw && spd > 1.5) this.splash(v, i, wx, wz, h, T.w, fx, fz, lx, dt, L, bike);
        }
      }
      P.any = any || minK < 0.999;
      v.aquaK = bike ? Math.min(P.k[0], P.k[1]) : 1;
      if (!P.any && spd < 0.5) v.pud = null;
    }
  }

  // Water drag on one tyre (N, against the way it rolls).
  drag(v, i, spd) {
    const P = v.pud;
    if (!P) return 0;
    const h = P.d[i];
    if (h < 0.0015) return 0;
    const L = 1 - (1 - P.k[i]) / 0.92;
    // (a rear tyre runs in the channel the front one has just cleared: the
    // water has barely flowed back, a third of the depth)
    const F = SHED * RHO * P.tyre.w * h * spd * spd * (1 - 0.5 * L) * (P.rear >> i & 1 ? REAR : 1);
    this.stats.drag = Math.max(this.stats.drag, F);
    return F;
  }

  // The water a tyre throws out of a puddle this frame.
  splash(v, i, wx, wz, h, tw, fx, fz, lx, dt, lift, bike) {
    const spd = v.speed;
    const kg = RHO * tw * h * spd * dt * (1 - 0.4 * lift) * (v.pud.rear >> i & 1 ? REAR : 1);
    const side = bike ? (rnd() < 0.5 ? 1 : -1) : Math.sign(lx) || 1;
    const rx = fz * side, rz = -fx * side;
    v.splashAcc = (v.splashAcc || 0) + kg / KG;
    if (!this.pts) this.init();
    const y0 = 0.05;
    let m = 0;
    for (; v.splashAcc >= 1 && m < 70; v.splashAcc--, m++) {
      const r = rnd();
      let vx, vy, vz;
      if (r < 0.7) {
        // The bow wave: out and forward from the front of the tyre.
        const u = spd * (0.45 + 0.45 * rnd()), up = (15 + 40 * rnd()) * Math.PI / 180, out = (25 + 45 * rnd()) * Math.PI / 180;
        const hz = u * Math.cos(up), co = Math.cos(out), si = Math.sin(out);
        vx = (fx * co + rx * si) * hz; vz = (fz * co + rz * si) * hz;
        vy = u * Math.sin(up);
        // (carried along with the car, less than its own speed)
        vx += v.vx * 0.15; vz += v.vz * 0.15;
      } else {
        // Off the tread: up and back, a rooster tail.
        const u = spd * (0.25 + 0.3 * rnd());
        vx = v.vx * 0.55 - fx * u * 0.3 + rx * (rnd() - 0.3) * 1.5;
        vz = v.vz * 0.55 - fz * u * 0.3 + rz * (rnd() - 0.3) * 1.5;
        vy = u * (0.5 + 0.5 * rnd());
      }
      this.emit(wx + rx * tw * 0.6, y0, wz + rz * tw * 0.6, vx, vy, vz, 0.6 + 0.9 * rnd(), 0.025 + 0.035 * rnd());
    }
    this.stats.drops += m;
    // (the sheet, for those standing beside it: peds.js)
    if (!bike && spd > 3 && h > 0.004) {
      const s = this.sheets.get(v) || { side: 0, kg: 0, reach: 0, t: 0 };
      s.side |= side > 0 ? 1 : 2;
      s.kg += kg;
      // How far the bow wave carries: ballistic at 45° at three quarters of
      // the car's speed, cut by the drops' drag.
      const u = spd * 0.7;
      s.reach = Math.max(s.reach, Math.min(7, 0.55 * u * u / GRAV));
      s.t = this.game.time;
      this.sheets.set(v, s);
    }
  }

  // Someone running through a puddle (x, z) at speed sp: a little water off
  // each footfall.
  foot(x, z, sp, dt) {
    if (!this.on || sp < 2.2) return;
    const h = this.depth(x, z);
    if (h < 0.003) return;
    this.stats.feet++;
    if (rnd() > dt * sp * 2.4) return;
    if (!this.pts) this.init();
    for (let j = 0; j < 4; j++) {
      const a = rnd() * Math.PI * 2, u = 0.6 + 1.2 * rnd() + sp * 0.12;
      this.emit(x, 0.04, z, Math.cos(a) * u * 0.6, 0.8 + 1.4 * rnd(), Math.sin(a) * u * 0.6, 0.35 + 0.3 * rnd(), 0.03 + 0.03 * rnd());
    }
  }

  init() {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(CAP * 3);
    this.vel = new Float32Array(CAP * 3);
    this.life = new Float32Array(CAP);
    this.max = new Float32Array(CAP);
    this.alpha = new Float32Array(CAP);
    this.size = new Float32Array(CAP);
    this.base = new Float32Array(CAP); // the ground under each drop when thrown
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aS', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 900 }, uCol: { value: new THREE.Color(0.8, 0.84, 0.88) } },
      vertexShader: WATER_VERT, fragmentShader: WATER_FRAG,
      transparent: true, depthWrite: false, fog: false,
    });
    const p = new THREE.Points(geo, mat);
    p.frustumCulled = false;
    p.renderOrder = 4;
    p.userData.noBatch = true; p.userData.noAO = true; p.userData.noOcclude = true;
    p.onBeforeRender = (r, s, cam) => {
      const t = r.getRenderTarget();
      const h = t ? t.height : r.getDrawingBufferSize(_size).y;
      mat.uniforms.uScale.value = h / (2 * Math.tan(((cam.fov || 50) * Math.PI) / 360));
    };
    p.visible = false;
    this.mat = mat;
    this.pts = p;
    this.game.scene.add(p);
  }

  emit(x, y, z, vx, vy, vz, life, size) {
    const i = this.ri; this.ri = (this.ri + 1) % CAP;
    const j = i * 3;
    const b = reliefAt(x, z);
    this.base[i] = b;
    this.pos[j] = x; this.pos[j + 1] = y + b; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    if (this.life[i] <= 0) this.alive++;
    this.life[i] = this.max[i] = life;
    this.size[i] = size;
  }

  // The drops: thrown, slowed by the air (quadratic drag on a few-mm drop,
  // ~0.08 per metre), falling, gone where they land.
  drops(dt) {
    const g = this.game;
    if (!this.pts) return;
    const P = this.pos, V = this.vel, Lf = this.life, A = this.alpha, S = this.size;
    let alive = 0;
    for (let i = 0; i < CAP; i++) {
      if (Lf[i] <= 0) continue;
      Lf[i] -= dt;
      const j = i * 3;
      if (Lf[i] <= 0) { A[i] = 0; continue; }
      const vx = V[j], vy = V[j + 1], vz = V[j + 2];
      const sp = Math.sqrt(vx * vx + vy * vy + vz * vz), k = Math.max(0, 1 - 0.08 * sp * dt);
      V[j] = vx * k; V[j + 1] = vy * k - GRAV * dt; V[j + 2] = vz * k;
      P[j] += V[j] * dt; P[j + 1] += V[j + 1] * dt; P[j + 2] += V[j + 2] * dt;
      if (P[j + 1] < this.base[i] + 0.02 && V[j + 1] < 0) { Lf[i] = 0; A[i] = 0; continue; }
      const t = Lf[i] / this.max[i];
      A[i] = 0.5 * Math.min(1, t * 3);
      S[i] += dt * 0.05;
      alive++;
    }
    this.alive = alive;
    const geo = this.pts.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aA.needsUpdate = true;
    geo.attributes.aS.needsUpdate = true;
    this.pts.visible = alive > 0 && !g.interior;
    // Lit like the street (as plumes.js: a grey card in the shade is 0.16 ×
    // the sky light, plus the sun on it), water a little brighter than a
    // grey card (it catches the sky), at night a floor of the lamps.
    const sky = g.sky, sun = sky.sun, hemi = sky.hemi;
    const shade = 0.16 * (hemi ? hemi.intensity : 0.75);
    let lit = 0;
    if (sun && sun.intensity > 0) { _d.copy(sun.position).sub(sun.target.position); const l = _d.length(); lit = 0.12 * sun.intensity * Math.sqrt(Math.max(0, l > 0 ? _d.y / l : 0)); }
    const k = 1.15, night = sky.night || 0;
    this.mat.uniforms.uCol.value.setRGB(k * Math.max(shade, 0.035 * night) + k * lit * (sun ? sun.color.r : 1), k * Math.max(shade * 1.03, 0.036 * night) + k * lit * (sun ? sun.color.g : 1), k * Math.max(shade * 1.08, 0.04 * night) + k * lit * (sun ? sun.color.b : 1));
  }

  reset() {
    this.sheets.clear();
    if (this.life) { this.life.fill(0); this.alpha.fill(0); this.alive = 0; }
    for (const v of this.game.vehicles) v.pud = null;
  }
}
