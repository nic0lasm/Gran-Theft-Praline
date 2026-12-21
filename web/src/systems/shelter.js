// Shelter from the rain and the snow: what the sky reaches.
//
// The rain fell everywhere round the camera alike: through the awnings and
// the bus shelters, through the parked cars, under the eaves, through a man
// standing in a doorway; the street was as wet under a café's awning as in
// the middle of the road, the snow as deep under a parked van. Here the
// rain and the snow come down from the sky and stop on what is over them:
//
//   - A map of what covers the ground round the camera (SHELTER_N² texels of
//     half a metre, world/shelterFx.js): the buildings to their roofs (the
//     grid's footprints, roofTops.js), a little more round them (the eaves
//     and the cornices over the pavement), the awnings let out (as far as
//     they are, systems/hanging.js), the bus shelters standing, the parasols
//     open, the tree crowns (a crown in leaf stops half the rain, a bare one
//     little, an evergreen most), the parked cars and those standing still.
//     The vehicles going by are too quick for it: the nearest are handed to
//     the shaders as boxes.
//   - A drop or a flake falls down the slant the wind gives it (it came
//     from up the wind: so many metres sideways for each metre of fall), and
//     is gone where something stood over its way down (world/shelterFx.js
//     shOver: the drops, the splashes and the flakes are not drawn there).
//     Behind a building, down the wind, a band of the pavement is in its
//     rain shadow.
//   - The ground (each texel, a band of rows a frame) keeps how wet it is
//     for how wet the open street is, and how much snow lies there for how
//     much lies in the open: where the rain reaches it gets wet as fast as
//     the street, where it does not it stays as it was (and dries slowly,
//     ~15 min); the snow piles where it falls. So the patch under a car
//     parked before the shower stays dry, and shows when the car leaves,
//     until the rain wets it too; a car leaving after a snowfall leaves a
//     bare black rectangle in the white. Once the street is dry, everything
//     goes back to what the sky reaches (for the next shower).
//   - Hoarfrost grows where the ground sees the night sky: under a cover
//     (an awning, a car, a crown) much less of it (in the ground's shader).
//   - The physics read the same ground: the puddles under the tyres and the
//     feet (puddles.js), the snow's depth and grip (snow.js).

import { T } from '../world/grid.js';
import { reliefAt } from '../world/relief.js';
import { evergreen } from '../world/trees.js';
import { VEHICLE_TYPES } from '../entities/vehicle.js';
import { SHELTER, SHELTER_N as N, SHELTER_RES as RES, SHELTER_CARS, SHELTER_SLANT } from '../world/shelterFx.js';
import { GROUND_FX } from '../world/groundDetail.js';
import { WEATHER } from './weather.js';
import * as THREE from 'three';

const SPAN = N * RES;
const SNAP = 16; // (the window moves by whole steps of this)
const ROWS = 20; // rows of the ground worked out each frame
// (what the sky reaches is looked again every this many passes: the
// covers come and go slower than the ground takes to show it)
const E_EVERY = 3;
const UNK = 255; // (a building height not looked up yet)
const TOP = 254; // highest cover kept, tenths of a metre
const RAIN_V = 10.25; // mean fall speed of the drops (weather.js: 8.5-12 m/s)
const FLAKE_V = 1.05; // of the flakes (snow.js)
// A puddle's ground under a cover dries in about this long (s).
const DRY = 900;

export class Shelter {
  constructor(game) {
    this.game = game;
    this.on = false;
    this.x0 = 0; this.z0 = 0; this.placed = false;
    const n = N * N;
    this.bOwn = new Uint8Array(n).fill(UNK); // building height (dm) over each texel, lazily
    this.bDil = new Uint8Array(n).fill(UNK); // the same with the eaves round them
    this.cov = new Uint8Array(n); // other covers: height (dm)
    this.covD = new Uint8Array(n); // their opacity (0-255)
    this.L = new Float32Array(n).fill(-1); // wet for the street's wet
    this.S = new Float32Array(n).fill(-1); // snow for the open snow
    this.E = new Float32Array(n).fill(1); // what the sky reaches now (0-1)
    this.data = new Uint8Array(n * 4);
    const tex = this.tex = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    this.row = 0; this.pass = 0;
    this.rowT = new Float64Array(Math.ceil(N / ROWS)).fill(-1);
    this.time = 0;
    this.slant = { x: 0, z: 0 }; // (mean, what the ground has had)
    this.sNow = { x: 0, z: 0 };
    this.snowD = 0; this.snowRate = 0;
    this.moving = []; // vehicles handed to the shaders
    this.treeCells = null;
    this.stats = { covers: 0, cars: 0, ms: 0 };
    // (off for comparisons)
    this.enabled = true;
  }

  reset() {
    this.L.fill(-1); this.S.fill(-1);
    this.rowT.fill(-1);
    this.row = 0; this.pass = 0;
  }

  // Is there anything for the sky to do here: rain or snow falling, a wet
  // street, snow lying, hoarfrost?
  wanted() {
    const g = this.game;
    if (!this.enabled || g.interior || !g.world || !g.grid) return false;
    const sn = g.snow, fr = GROUND_FX.uFrost.value, fs = GROUND_FX.uFrostS.value;
    return WEATHER.rain > 0.01 || WEATHER.wet > 0.02 || (sn && (sn.on || sn.fall * sn.fs > 0.01)) || fr.z + fr.w + fs.z + fs.w > 0;
  }

  update(dt) {
    const g = this.game;
    this.time += dt;
    const on = this.wanted();
    if (!on) {
      if (this.on) { this.on = false; SHELTER.uShBox.value.w = 0; this.reset(); }
      return;
    }
    const t0 = performance.now();
    if (!this.on) {
      this.on = true;
      this.reset();
      SHELTER.tShelter.value = this.tex;
    }
    const cam = g.camera.position;
    this.place(cam.x, cam.z);
    this.precip(dt);
    if (this.row === 0) { this.covers(); this.sNow.x = this.slant.x; this.sNow.z = this.slant.z; }
    const r0 = this.row, r1 = Math.min(N, r0 + ROWS);
    this.rows(r0, r1);
    this.row = r1 >= N ? 0 : r1;
    if (this.row === 0) this.pass++;
    if (this.row === 0) this.tex.needsUpdate = true;
    this.cars(cam);
    SHELTER.uShBox.value.set(this.x0, this.z0, 1 / RES, 1);
    this.stats.ms = performance.now() - t0;
  }

  // The window round (x, z), moved by whole SNAP steps: what is known is
  // kept, shifted with it.
  place(x, z) {
    const nx0 = Math.floor((x - SPAN / 2) / SNAP) * SNAP, nz0 = Math.floor((z - SPAN / 2) / SNAP) * SNAP;
    if (this.placed && nx0 === this.x0 && nz0 === this.z0) return;
    const dx = Math.round((nx0 - this.x0) / RES), dz = Math.round((nz0 - this.z0) / RES);
    const keep = this.placed && Math.abs(dx) < N && Math.abs(dz) < N;
    this.x0 = nx0; this.z0 = nz0; this.placed = true;
    const shift = (a, blank, stride = 1) => {
      if (!keep) { a.fill(blank); return; }
      const b = a.slice();
      a.fill(blank);
      for (let j = 0; j < N; j++) {
        const sj = j + dz;
        if (sj < 0 || sj >= N) continue;
        const i0 = Math.max(0, -dx), i1 = Math.min(N, N - dx);
        if (i1 <= i0) continue;
        a.set(b.subarray((sj * N + i0 + dx) * stride, (sj * N + i1 + dx) * stride), (j * N + i0) * stride);
      }
    };
    shift(this.bOwn, UNK); shift(this.bDil, UNK);
    shift(this.L, -1); shift(this.S, -1); shift(this.E, 1);
    shift(this.cov, 0); shift(this.covD, 0);
    shift(this.data, 0, 4);
    this.tex.needsUpdate = true;
  }

  // Building height over texel (i, j) (tenths of a metre above the ground).
  own(i, j) {
    if (i < 0 || j < 0 || i >= N || j >= N) return 0;
    const k = j * N + i;
    let h = this.bOwn[k];
    if (h !== UNK) return h;
    const g = this.game, x = this.x0 + (i + 0.5) * RES, z = this.z0 + (j + 0.5) * RES;
    h = 0;
    if (g.grid.type(x, z) === T.BUILD) {
      const rt = g.world.roofTops;
      const top = rt ? rt.top(x, z) : 18;
      // (on the slopes the roofs stand at their real height)
      let y = top - reliefAt(x, z);
      if (!(y > 3)) y = Math.max(3, top);
      h = Math.min(TOP, Math.round(y * 10));
    }
    this.bOwn[k] = h;
    return h;
  }

  // With the eaves and cornices: half a metre out from the walls.
  bld(i, j) {
    if (i < 0 || j < 0 || i >= N || j >= N) return 0;
    const k = j * N + i;
    let h = this.bDil[k];
    if (h !== UNK) return h;
    h = this.own(i, j);
    if (!h) h = Math.max(this.own(i - 1, j), this.own(i + 1, j), this.own(i, j - 1), this.own(i, j + 1));
    this.bDil[k] = h;
    return h;
  }

  // What is falling and down which slant (smoothed: the ground has had the
  // mean of the gusts), and how fast the snow piles up.
  precip(dt) {
    const g = this.game, sn = g.snow, W = g.weather;
    const snowing = sn ? sn.fall * sn.fs : 0;
    let sx = 0, sz = 0;
    if (snowing > WEATHER.rain && g.wind && g.wind.on) {
      const cam = g.camera.position, w = g.wind.at(cam.x, Math.max(2, cam.y), cam.z);
      sx = (w.x * 0.8) / FLAKE_V; sz = (w.z * 0.8) / FLAKE_V;
    } else if (W && W.rainMesh) {
      const u = W.rainMesh.material.uniforms.uWind.value;
      sx = u.x / RAIN_V; sz = u.y / RAIN_V;
    }
    const l = Math.hypot(sx, sz);
    if (l > SHELTER_SLANT) { sx *= SHELTER_SLANT / l; sz *= SHELTER_SLANT / l; }
    const k = 1 - Math.exp(-dt / 8);
    this.slant.x += (sx - this.slant.x) * k; this.slant.z += (sz - this.slant.z) * k;
    // (relative growth of the open snow: what a bare patch catches up by)
    const D = GROUND_FX.uSnow.value.x;
    if (dt > 0) {
      const r = D > 0.05 ? Math.max(0, (D - this.snowD) / dt / D) : 0;
      this.snowRate += (r - this.snowRate) * Math.min(1, dt * 0.5);
    }
    this.snowD = D;
  }

  // The covers other than the buildings, drawn afresh at each pass.
  covers() {
    const g = this.game, W = g.world;
    this.cov.fill(0); this.covD.fill(0);
    let n = 0;
    const x0 = this.x0, z0 = this.z0, x1 = x0 + SPAN, z1 = z0 + SPAN;
    const inW = (x, z, r) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r;
    // Awnings, as far out as they are.
    const aw = W.awnings && W.awnings.list;
    if (aw) for (const f of aw) {
      if (!inW(f.x, f.z, 12) || f.closed || !(f.awnExt > 0)) continue;
      const G = f.awnGeo, e = f.awnExt, um = (G.u0 + G.u1) / 2, dm = G.d0 + (G.out * e) / 2;
      this.rect(f.x + f.nz * um + f.nx * dm, f.z - f.nx * um + f.nz * dm, f.nx, f.nz, (G.out * e) / 2, (G.u1 - G.u0) / 2, G.yTop, 1);
      n++;
    }
    // Bus shelters still standing (a stop's pole alone has no roof).
    const F = W.furniture;
    if (F && F.shelters) for (const s of F.shelters) {
      if (!s.seat || s.seat.knocked || !inW(s.x, s.z, 3)) continue;
      const fx = Math.sin(s.ry), fz = Math.cos(s.ry);
      this.rect(s.x - 0.05 * fx, s.z - 0.05 * fz, fx, fz, 0.75, 2.05, 2.48, 1);
      n++;
    }
    // Parasols open: the street's round ones, the terraces' square ones.
    if (F && F.knockables) for (const it of F.knockables) {
      if (it.kind !== 'parasol' || it.down || !inW(it.x, it.z, 2)) continue;
      this.disc(it.x, it.z, 1.35, 2.58, 0.95);
      n++;
    }
    const TR = W.terraces && W.terraces.terraces;
    if (TR) for (const t of TR) {
      if (t.state !== 1) continue;
      for (const o of t.parasols) {
        if (o.down || !inW(o.x, o.z, 2)) continue;
        this.rect(o.x, o.z, Math.sin(o.ry), Math.cos(o.ry), 1.3, 1.3, 2.45, 0.95);
        n++;
      }
    }
    // Tree crowns.
    this.trees((t) => {
      const k = t.height > 0 ? Math.min(2, Math.max(t.shrub ? 0.12 : 0.35, t.height / 12)) : 1;
      const top = t.height > 0 ? t.height : 12;
      const r = t.crown > 0 ? t.crown / 2 : 4.4 * k;
      const ev = t.ever ??= evergreen(t.species);
      const dens = ev ? 0.75 : W.treesBare ? 0.12 : 0.55;
      this.disc(t.x, t.z, r * 0.92, top, dens);
      n++;
    });
    // Parked cars (the still copies) and the vehicles standing still.
    const P = g.parkedCars;
    if (P && P.d && P.d.n) {
      const D = P.d, kinds = P.kinds || [];
      P.near(x0 + SPAN / 2, z0 + SPAN / 2, SPAN * 0.72, (i) => {
        if (P.state[i] !== 0) return;
        const def = VEHICLE_TYPES[kinds[D.K[i]]] || VEHICLE_TYPES.berline;
        this.rect(D.X[i], D.Z[i], Math.sin(D.H[i]), Math.cos(D.H[i]), def.len / 2 - 0.1, def.wid / 2 - 0.05, def.hgt, 1);
        n++;
      });
    }
    for (const v of g.vehicles) {
      if (!this.solid(v) || v.speed > 0.5 || !inW(v.x, v.z, 7)) continue;
      const d = v.def;
      this.rect(v.x, v.z, Math.sin(v.heading), Math.cos(v.heading), d.len / 2 - 0.1, d.wid / 2 - 0.05, d.hgt, 1);
      n++;
    }
    this.stats.covers = n;
  }

  // A vehicle that keeps the rain off what is under it.
  solid(v) {
    const d = v.def;
    return !v.removed && !v.isBoat && d && !d.bike && !d.heli && !(v.y < -0.8);
  }

  trees(fn) {
    const W = this.game.world, list = W.trees || [];
    if (!this.treeCells || this.treeCells.n !== list.length) {
      const m = new Map();
      for (const t of list) {
        const k = Math.floor(t.x / 32) * 65536 + Math.floor(t.z / 32);
        const c = m.get(k); if (c) c.push(t); else m.set(k, [t]);
      }
      this.treeCells = { n: list.length, m };
    }
    const m = this.treeCells.m;
    for (let a = Math.floor((this.x0 - 12) / 32); a <= Math.floor((this.x0 + SPAN + 12) / 32); a++) {
      for (let b = Math.floor((this.z0 - 12) / 32); b <= Math.floor((this.z0 + SPAN + 12) / 32); b++) {
        const c = m.get(a * 65536 + b);
        if (c) for (const t of c) if (!t.down) fn(t);
      }
    }
  }

  // A cover over a rectangle (middle, forward axis, half length along it,
  // half width across), its top y m above the ground, opacity 0-1.
  rect(cx, cz, fx, fz, hl, hw, y, d) {
    const r = Math.abs(fx) * hl + Math.abs(fz) * hw, s = Math.abs(fz) * hl + Math.abs(fx) * hw;
    const i0 = Math.max(0, Math.floor((cx - r - this.x0) / RES - 0.5)), i1 = Math.min(N - 1, Math.floor((cx + r - this.x0) / RES + 0.5));
    const j0 = Math.max(0, Math.floor((cz - s - this.z0) / RES - 0.5)), j1 = Math.min(N - 1, Math.floor((cz + s - this.z0) / RES + 0.5));
    if (i1 < i0 || j1 < j0) return;
    const h = Math.min(TOP, Math.round(y * 10)), dd = Math.round(d * 255);
    for (let j = j0; j <= j1; j++) {
      const z = this.z0 + (j + 0.5) * RES - cz;
      for (let i = i0; i <= i1; i++) {
        const x = this.x0 + (i + 0.5) * RES - cx;
        // (the share of the texel under it: soft edges, not stairs)
        const a = Math.min(1, (hl - Math.abs(x * fx + z * fz)) / RES + 0.5), b = Math.min(1, (hw - Math.abs(x * fz - z * fx)) / RES + 0.5);
        if (a <= 0 || b <= 0) continue;
        const k = j * N + i, o = Math.round(dd * a * b);
        if (h > this.cov[k]) this.cov[k] = h;
        if (o > this.covD[k]) this.covD[k] = o;
      }
    }
  }

  disc(cx, cz, rad, y, d) {
    const i0 = Math.max(0, Math.floor((cx - rad - this.x0) / RES - 0.5)), i1 = Math.min(N - 1, Math.floor((cx + rad - this.x0) / RES + 0.5));
    const j0 = Math.max(0, Math.floor((cz - rad - this.z0) / RES - 0.5)), j1 = Math.min(N - 1, Math.floor((cz + rad - this.z0) / RES + 0.5));
    if (i1 < i0 || j1 < j0) return;
    const h = Math.min(TOP, Math.round(y * 10)), dd = Math.round(d * 255);
    for (let j = j0; j <= j1; j++) {
      const z = this.z0 + (j + 0.5) * RES - cz;
      for (let i = i0; i <= i1; i++) {
        const x = this.x0 + (i + 0.5) * RES - cx;
        const a = Math.min(1, (rad - Math.sqrt(x * x + z * z)) / RES + 0.5);
        if (a <= 0) continue;
        const k = j * N + i, o = Math.round(dd * a);
        if (h > this.cov[k]) this.cov[k] = h;
        if (o > this.covD[k]) this.covD[k] = o;
      }
    }
  }

  // Height (dm) and opacity (0-255) of the cover over texel (i, j).
  top(i, j) {
    const b = this.bld(i, j), k = j * N + i, c = this.cov[k];
    return b >= c ? b : c;
  }

  // What the sky reaches at texel (i, j) along slant (sx, sz): 1 - the
  // opacity of the most opaque cover over the way up (as shOver).
  exposure(i, j, sx, sz) {
    let o = 0;
    const b = this.bld(i, j), k = j * N + i;
    if (b > 0) return 0;
    if (this.cov[k] > 0) o = this.covD[k];
    const ls = Math.hypot(sx, sz);
    if (ls > 0.02 && o < 255) {
      const dt = (RES * 1.2) / ls, ux = (-sx * dt) / RES, uz = (-sz * dt) / RES;
      let t = dt, fi = i + 0.5 + ux, fj = j + 0.5 + uz;
      for (let s = 0; s < 16 && t < 25.5 && o < 255; s++, t += dt, fi += ux, fj += uz) {
        const a = Math.floor(fi), c = Math.floor(fj);
        if (a < 0 || c < 0 || a >= N || c >= N) break;
        const h = t * 10, q = c * N + a;
        if (this.bld(a, c) > h) { o = 255; break; }
        if (this.cov[q] > h && this.covD[q] > o) o = this.covD[q];
      }
    }
    return 1 - o / 255;
  }

  // Rows r0..r1 of the ground: what the sky reaches, the wet and the snow
  // kept, the texture's bytes.
  rows(r0, r1) {
    const ci = Math.floor(r0 / ROWS), last = this.rowT[ci];
    const dt = last < 0 ? 0 : Math.min(5, this.time - last);
    this.rowT[ci] = this.time;
    const sx = this.sNow.x, sz = this.sNow.z;
    const rain = WEATHER.rain, wet = WEATHER.wet, sn = this.game.snow;
    const raining = rain > 0.05, dry = wet < 0.02;
    const snowing = sn ? sn.fall * sn.fs > 0.05 : false;
    const lying = GROUND_FX.uSnow.value.x + GROUND_FX.uSnow.value.y + GROUND_FX.uSnow.value.z > 0.02;
    const kw = raining ? 1 - Math.exp(-dt * (0.03 + 0.08 * rain)) : 0;
    const kev = dry ? 0 : dt / DRY;
    const kd = dry ? 1 : 0; // (dry everywhere: nothing to remember)
    const ks = snowing ? 1 - Math.exp(-dt * this.snowRate) : 0;
    const kn = !lying ? 1 : 0;
    const L = this.L, S = this.S, E = this.E, data = this.data, look = this.pass % E_EVERY === 0;
    for (let j = r0; j < r1; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        let l = L[k], s = S[k], e = E[k];
        if (look || l < 0 || s < 0) E[k] = e = this.exposure(i, j, sx, sz);
        if (l < 0) l = e; else {
          l += e * (1 - l) * kw;
          l -= (1 - e) * l * kev;
          l += (e - l) * kd;
        }
        if (s < 0) s = e; else {
          s += (e - s) * ks;
          s += (e - s) * kn;
        }
        L[k] = l; S[k] = s;
        const b = this.bld(i, j), c = this.cov[k];
        const o = k * 4;
        data[o] = b >= c ? b : c;
        data[o + 1] = b > 0 ? 255 : this.covD[k];
        data[o + 2] = (l * 255 + 0.5) | 0;
        data[o + 3] = (s * 255 + 0.5) | 0;
      }
    }
  }

  // The moving vehicles nearest the camera, as boxes for the shaders.
  cars(cam) {
    const g = this.game, list = this.moving;
    list.length = 0;
    for (const v of g.vehicles) {
      if (!this.solid(v) || v.speed <= 0.5) continue;
      const d2 = (v.x - cam.x) ** 2 + (v.z - cam.z) ** 2;
      if (d2 < 30 * 30) list.push([d2, v]);
    }
    list.sort((a, b) => a[0] - b[0]);
    const U = SHELTER.uShCar.value;
    for (let i = 0; i < SHELTER_CARS; i++) {
      const v = list[i] && list[i][1];
      if (!v) { U[i * 2 + 1].set(0, 0, 0, 0); continue; }
      const d = v.def;
      U[i * 2].set(v.x, v.z, Math.sin(v.heading), Math.cos(v.heading));
      U[i * 2 + 1].set(d.len / 2, d.wid / 2, d.hgt, 0);
    }
    this.stats.cars = Math.min(SHELTER_CARS, list.length);
  }

  // ---- what the game asks --------------------------------------------------

  idx(x, z) {
    if (!this.on) return -1;
    const i = Math.floor((x - this.x0) / RES), j = Math.floor((z - this.z0) / RES);
    return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
  }

  // How wet the ground at (x, z) is for how wet the open street is (0-1).
  wetAt(x, z) {
    const k = this.idx(x, z);
    return k < 0 || this.L[k] < 0 ? 1 : this.L[k];
  }

  // How much snow lies at (x, z) for what lies in the open (0-1).
  snowAt(x, z) {
    const k = this.idx(x, z);
    return k < 0 || this.S[k] < 0 ? 1 : this.S[k];
  }

  // Is (x, y above the ground, z) under a cover for what falls along the
  // slant (sx, sz)? As the shaders' shOver (tests, the CPU side).
  over(x, z, y, sx = this.slant.x, sz = this.slant.z) {
    if (!this.on) return 0;
    const l = Math.hypot(sx, sz);
    if (l > SHELTER_SLANT) { sx *= SHELTER_SLANT / l; sz *= SHELTER_SLANT / l; }
    const at = (px, pz) => {
      const i = Math.floor((px - this.x0) / RES), j = Math.floor((pz - this.z0) / RES);
      if (i < 0 || j < 0 || i >= N || j >= N) return [0, 0];
      const k = j * N + i, b = this.bld(i, j), c = this.cov[k];
      return [(b >= c ? b : c) / 10, b > 0 ? 1 : this.covD[k] / 255];
    };
    let [h, d] = at(x, z);
    let o = h > y ? d : 0;
    const ls = Math.hypot(sx, sz);
    if (ls > 0.02) {
      const dt = (RES * 1.2) / ls;
      for (let t = dt, s = 0; s < 16 && y + t <= 25.5 && o < 0.99; s++, t += dt) {
        [h, d] = at(x - sx * t, z - sz * t);
        if (h > y + t) o = Math.max(o, d);
      }
    }
    return o;
  }
}
