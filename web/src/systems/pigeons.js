// Pigeons: flocks pecking on the squares and wide pavements. They walk
// about, take off in a flutter when someone runs at them or a car comes
// close, circle and land on another spot. Three instanced meshes in all.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from '../world/grid.js';
import { clamp, dist, makeRng, rand } from '../util.js';
import { WEATHER } from './weather.js';

const PER_FLOCK = 11, FLOCKS = 12, N = PER_FLOCK * FLOCKS;
// Bread crumbs thrown by passers-by feeding the birds.
const CRUMBS = 64, FEED_PERIOD = 2.6, FEED_THROW = 2.08;

function coloured(geo, hex, m) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(m);
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const M = (x, y, z, sx = 1, sy = 1, sz = 1, rx = 0) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));

function bodyGeo() {
  const sph = new THREE.SphereGeometry(1, 10, 8);
  return mergeGeometries([
    coloured(sph.clone(), 0x8c919b, M(0, 0.12, 0, 0.085, 0.08, 0.15)),
    coloured(sph.clone(), 0x5d7468, M(0, 0.19, 0.09, 0.055, 0.06, 0.06)), // iridescent neck
    coloured(sph.clone(), 0x7d838e, M(0, 0.24, 0.13, 0.042, 0.042, 0.048)),
    coloured(new THREE.ConeGeometry(0.012, 0.035, 5), 0x2a2a2a, M(0, 0.235, 0.18, 1, 1, 1, Math.PI / 2)),
    coloured(new THREE.BoxGeometry(0.09, 0.015, 0.11), 0x50545c, M(0, 0.13, -0.17, 1, 1, 1, 0.25)),
    coloured(new THREE.BoxGeometry(0.012, 0.07, 0.012), 0xb0544a, M(0.03, 0.035, 0.01)),
    coloured(new THREE.BoxGeometry(0.012, 0.07, 0.012), 0xb0544a, M(-0.03, 0.035, 0.01)),
    coloured(sph.clone(), 0x6e737c, M(0.07, 0.14, -0.02, 0.025, 0.05, 0.12)), // folded wings
    coloured(sph.clone(), 0x6e737c, M(-0.07, 0.14, -0.02, 0.025, 0.05, 0.12)),
  ]);
}
function wingGeo() {
  // Extends along +x from the shoulder; mirrored for the other side.
  const w = new THREE.BoxGeometry(0.22, 0.012, 0.11);
  w.translate(0.11, 0, 0);
  const tip = new THREE.BoxGeometry(0.06, 0.01, 0.07);
  tip.translate(0.24, 0, -0.02);
  return mergeGeometries([coloured(w, 0x7a808a, new THREE.Matrix4()), coloured(tip, 0x3a3d44, new THREE.Matrix4())]);
}

const _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export class PigeonSystem {
  constructor(game) {
    this.game = game;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.body = new THREE.InstancedMesh(bodyGeo(), mat, N);
    const wg = wingGeo();
    this.wingL = new THREE.InstancedMesh(wg, mat, N);
    const wr = wg.clone(); wr.scale(-1, 1, 1);
    // Mirroring flips the winding: swap two indices per triangle.
    const pos = wr.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      for (const a of [wr.attributes.position, wr.attributes.normal, wr.attributes.color]) {
        const k = a.itemSize;
        for (let j = 0; j < k; j++) { const t = a.array[(i + 1) * k + j]; a.array[(i + 1) * k + j] = a.array[(i + 2) * k + j]; a.array[(i + 2) * k + j] = t; }
      }
    }
    this.wingR = new THREE.InstancedMesh(wr, mat, N);
    for (const m of [this.body, this.wingL, this.wingR]) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      game.scene.add(m);
    }
    this.body.castShadow = true; this.wingL.castShadow = this.wingR.castShadow = false;
    // Crumbs share the birds' material (same shader, nothing new to compile).
    this.crumbMesh = new THREE.InstancedMesh(coloured(new THREE.BoxGeometry(0.03, 0.014, 0.022), 0xe3cf9e, new THREE.Matrix4()), mat, CRUMBS);
    this.crumbMesh.frustumCulled = false;
    this.crumbMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.crumbMesh.count = 0;
    game.scene.add(this.crumbMesh);
    this.crumbs = [];
    for (let i = 0; i < CRUMBS; i++) this.crumbs.push({ on: false, air: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, life: 0 });
    this.crumbNext = 0;
    this.feeders = [];
    this.feedCheck = 6;
    this.sites = this.pickSites();
    this.flocks = [];
    const rng = makeRng(5150);
    for (let f = 0; f < FLOCKS; f++) {
      const site = this.sites[f % this.sites.length];
      const birds = [];
      for (let i = 0; i < PER_FLOCK; i++) {
        const a = rng() * Math.PI * 2, r = rng() * 2.2;
        birds.push({ x: site.x + Math.cos(a) * r, y: 0, z: site.z + Math.sin(a) * r, vx: 0, vy: 0, vz: 0,
          h: rng() * Math.PI * 2, mode: 'ground', t: rng() * 5, flap: 0, tx: 0, tz: 0, ph: rng() * 6 });
      }
      this.flocks.push({ site, birds, mode: 'ground', t: 0 });
      // A few shades: rock doves, darker and paler birds.
      birds.forEach((b, i) => this.body.setColorAt(f * PER_FLOCK + i, new THREE.Color().setScalar(0.75 + rng() * 0.45)));
    }
    this.body.instanceColor.needsUpdate = true;
  }

  // Open gravel and paving: Bellecour and the wide pavements.
  pickSites() {
    const g = this.game.grid, rng = makeRng(77);
    const out = [];
    for (let tries = 0; tries < 4000 && out.length < 24; tries++) {
      const x = g.minX + rng() * g.w, z = g.minZ + rng() * g.h;
      const t = g.type(x, z);
      if (t !== T.PLAZA && !(t === T.OPEN && g.distB(x, z) > 3)) continue;
      let ok = true;
      for (let k = 0; k < 8 && ok; k++) {
        const a = (k / 8) * Math.PI * 2;
        const tt = g.type(x + Math.cos(a) * 3, z + Math.sin(a) * 3);
        if (tt !== T.PLAZA && tt !== T.OPEN) ok = false;
      }
      if (ok && out.every((s) => dist(s.x, s.z, x, z) > 25)) out.push({ x, z });
    }
    if (!out.length) out.push({ x: this.game.spawnPoint.x, z: this.game.spawnPoint.z });
    return out;
  }

  threatNear(x, z, f) {
    const g = this.game, pl = g.player;
    const dp = dist(x, z, pl.x, pl.z);
    if (pl.vehicle ? (dp < 9 && pl.vehicle.speed > 1) : (dp < 2.2 || (dp < 4.5 && pl.speed > 3))) return pl;
    for (const v of g.vehicles) if (v.speed > 4 && dist(x, z, v.x, v.z) < 6) return v;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || (f && p === f.feeder)) continue;
      const d = dist(x, z, p.x, p.z);
      // Birds being fed just step aside for people walking by.
      if (d < (f && f.feeder ? 0.5 : 1.2) || (d < 3 && p.speed > 3)) return p;
    }
    return null;
  }

  // A bang or a horn: every flock within r takes off.
  scare(x, z, r) {
    for (const f of this.flocks) {
      if (f.mode === 'ground' && dist(f.site.x, f.site.z, x, z) < r) this.takeOff(f, { x, z });
    }
  }

  update(dt) {
    const g = this.game;
    const show = !g.interior;
    this.body.visible = this.wingL.visible = this.wingR.visible = this.crumbMesh.visible = show;
    if (!show) return;
    this.updateFeeders(dt);
    this.updateCrumbs(dt);
    const pl = g.player;
    this.scareCd = (this.scareCd || 0) - dt;
    this.flocks.forEach((f, fi) => {
      const far = dist(f.site.x, f.site.z, pl.x, pl.z) > 110;
      f.t -= dt;
      if (f.mode === 'ground' && !far) {
        const th = this.threatNear(f.site.x, f.site.z, f);
        if (th) this.takeOff(f, th);
      } else if (f.mode === 'fly' && f.t <= 0) {
        f.mode = 'land';
      }
      f.birds.forEach((b, i) => this.updateBird(f, b, dt, far));
      // Landed: back to pecking.
      if (f.mode === 'land' && f.birds.every((b) => b.mode === 'ground')) f.mode = 'ground';
      f.birds.forEach((b, i) => this.write(fi * PER_FLOCK + i, b));
    });
    this.body.instanceMatrix.needsUpdate = this.wingL.instanceMatrix.needsUpdate = this.wingR.instanceMatrix.needsUpdate = true;
  }

  takeOff(f, th) {
    f.mode = 'fly';
    f.t = rand.range(3, 6);
    // Land somewhere else nearby.
    // A flock being fed comes back to the same spot once the fright is over.
    const fed = f.feeder && !f.feeder.dead;
    const cand = fed ? null : this.sites.filter((s) => s !== f.site && dist(s.x, s.z, f.site.x, f.site.z) < 90);
    const next = fed ? f.site : cand.length ? rand.pick(cand) : f.site;
    if (fed && th === this.game.player && this.game.speech) this.game.speech.say(f.feeder, 'pigeonScared', { cd: 8 });
    for (const b of f.birds) {
      const ax = b.x - th.x, az = b.z - th.z, l = Math.hypot(ax, az) || 1;
      b.mode = 'up';
      b.vx = (ax / l) * rand.range(2.5, 4.5) + rand.range(-1, 1);
      b.vz = (az / l) * rand.range(2.5, 4.5) + rand.range(-1, 1);
      b.vy = rand.range(3, 5);
      b.t = rand.range(0.8, 1.6);
      const a = rand() * Math.PI * 2, r = rand() * (fed ? 1.4 : 2.2);
      b.tx = next.x + Math.cos(a) * r; b.tz = next.z + Math.sin(a) * r;
      b.crumb = -1;
    }
    f.site = next;
    if (this.scareCd <= 0 && dist(f.birds[0].x, f.birds[0].z, this.game.player.x, this.game.player.z) < 40) {
      this.scareCd = 1;
      const a = this.game.audio;
      a.noiseBurst(0.7, 1800, 0.12, 0.6, 'bandpass');
      a.noiseBurst(0.5, 3200, 0.06, 0.8, 'bandpass');
    }
  }

  updateBird(f, b, dt, far) {
    b.t -= dt;
    if (b.mode === 'ground') {
      if (far) return;
      if (f.feeder) { this.spread(f, b); if (this.chaseCrumb(f, b, dt)) return; }
      // Short walks between pecks.
      if (b.t <= 0) {
        b.t = rand.range(0.6, 2.5);
        b.walk = rand() < 0.55;
        b.h += rand.range(-1.2, 1.2);
        const dx = b.x - f.site.x, dz = b.z - f.site.z;
        if (Math.hypot(dx, dz) > (f.feeder ? 1.6 : 2.6)) b.h = Math.atan2(-dx, -dz) + rand.range(-0.4, 0.4);
      }
      if (b.walk) { b.x += Math.sin(b.h) * 0.35 * dt; b.z += Math.cos(b.h) * 0.35 * dt; }
      b.flap = Math.max(0, b.flap - dt * 4);
      b.y = 0;
      return;
    }
    const tx = b.tx, tz = b.tz;
    const dx = tx - b.x, dz = tz - b.z, d = Math.hypot(dx, dz);
    if (b.mode === 'up') {
      b.vy -= 2 * dt;
      if (b.t <= 0) b.mode = 'cruise';
    } else if (b.mode === 'cruise') {
      // Circle at roof height, then head for the landing spot.
      const want = f.mode === 'land' ? (d > 14 ? 1.25 : 0.6) : 1;
      const sp = 7.5;
      const ux = d > 0.01 ? dx / d : 0, uz = d > 0.01 ? dz / d : 0;
      const swirl = f.mode === 'land' ? 0 : 0.8;
      b.vx += ((ux - uz * swirl) * sp * want - b.vx) * Math.min(1, dt * 1.5);
      b.vz += ((uz + ux * swirl) * sp * want - b.vz) * Math.min(1, dt * 1.5);
      const alt = f.mode === 'land' ? clamp(d * 0.35, 0, 9) : 9 + Math.sin(b.ph + this.game.time) * 2;
      b.vy += ((alt - b.y) * 1.2 - b.vy) * Math.min(1, dt * 2);
      if (f.mode === 'land' && d < 1.2 && b.y < 0.8) b.mode = 'flare';
    } else if (b.mode === 'flare') {
      b.vx *= Math.exp(-6 * dt); b.vz *= Math.exp(-6 * dt);
      b.vy = Math.min(b.vy, -0.6);
      if (b.y <= 0.01) { b.mode = 'ground'; b.y = 0; b.vx = b.vz = b.vy = 0; b.t = rand.range(0.5, 2); }
    }
    b.x += b.vx * dt; b.y = Math.max(0, b.y + b.vy * dt); b.z += b.vz * dt;
    if (Math.hypot(b.vx, b.vz) > 0.3) b.h = Math.atan2(b.vx, b.vz);
    b.flap = 1;
    b.ph += dt * (b.mode === 'cruise' && b.vy < 0.2 && Math.sin(this.game.time * 0.7 + b.ph * 0.1) > 0.4 ? 3 : 22);
  }

  write(i, b) {
    // Pecking: the body tips forward now and then.
    const peck = b.mode === 'ground' && !b.walk ? Math.max(0, Math.sin(b.t * 9 + b.ph)) * 0.5 : 0;
    const pitch = b.mode === 'ground' ? peck : -clamp(b.vy * 0.08, -0.5, 0.5);
    _e.set(pitch, b.h, 0, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_p.set(b.x, b.y, b.z), _q, _s.set(1, 1, 1));
    this.body.setMatrixAt(i, _m);
    const a = b.flap > 0.01 ? Math.sin(b.ph) * 0.9 * b.flap : 0;
    const vis = b.flap > 0.01 ? 1 : 0.0001;
    _w.compose(_p.set(0.05, 0.15, 0), _q.setFromEuler(_e.set(0, 0, a, 'XYZ')), _s.set(vis, vis, vis));
    this.wingL.setMatrixAt(i, _w.premultiply(_m));
    _w.compose(_p.set(-0.05, 0.15, 0), _q.setFromEuler(_e.set(0, 0, -a, 'XYZ')), _s.set(vis, vis, vis));
    this.wingR.setMatrixAt(i, _w.premultiply(_m));
  }

  // Ground bird of a flock being fed: run for the nearest crumb, a little
  // flutter when it is far, peck it up. False when there is none about.
  chaseCrumb(f, b, dt) {
    const cs = this.crumbs;
    let c = b.crumb >= 0 ? cs[b.crumb] : null;
    if (!c || !c.on || c.air) {
      c = null; b.crumb = -1;
      if (b.t > 0 && !b.hunting) return false;
      let best = 3.2;
      for (let i = 0; i < CRUMBS; i++) {
        const k = cs[i];
        if (!k.on || k.air) continue;
        const d = Math.abs(k.x - b.x) + Math.abs(k.z - b.z);
        if (d < best) { best = d; b.crumb = i; }
      }
      if (b.crumb < 0) { b.hunting = false; return false; }
      c = cs[b.crumb];
      b.hunting = true;
      b.hop = best > 1.3 && rand() < 0.45 ? rand.range(0.25, 0.4) : 0;
    }
    const dx = c.x - b.x, dz = c.z - b.z, d = Math.hypot(dx, dz);
    if (d < 0.07) {
      c.on = false; b.crumb = -1; b.walk = false; b.hunting = true;
      b.t = rand.range(0.25, 0.7);
      return true;
    }
    if (b.t > 0 && !b.walk) return true; // still swallowing
    b.h = Math.atan2(dx, dz);
    b.walk = true;
    let sp = 0.95;
    if (b.hop > 0) { b.hop -= dt; sp = 2.4; b.flap = 0.8; b.ph += dt * 24; b.y = Math.sin(Math.max(0, b.hop) * 10) * 0.06; }
    else { b.flap = Math.max(0, b.flap - dt * 4); b.y = 0; }
    const st = Math.min(d, sp * dt);
    b.x += (dx / d) * st; b.z += (dz / d) * st;
    return true;
  }

  // Elbowing in round the bread: no two birds on the same spot.
  spread(f, b) {
    const bs = f.birds;
    for (let i = 0; i < bs.length; i++) {
      const o = bs[i];
      if (o === b || o.mode !== 'ground') continue;
      const ox = b.x - o.x, oz = b.z - o.z, od = ox * ox + oz * oz;
      if (od < 0.0784 && od > 1e-6) { const l = Math.sqrt(od), k = (0.28 - l) * 0.25 / l; b.x += ox * k; b.z += oz * k; o.x -= ox * k; o.z -= oz * k; }
    }
  }

  // Now and then a passer-by on a bench or out on a square throws bread:
  // the nearest flock comes and fights for it.
  updateFeeders(dt) {
    const g = this.game;
    this.feedCheck -= dt;
    if (this.feedCheck <= 0) {
      this.feedCheck = rand.range(4, 8);
      if (this.feeders.length < 2 && WEATHER.rain < 0.25 && g.sky && g.sky.time > 7.5 && g.sky.time < 19.5 && g.police.wanted === 0) this.recruit();
    }
    for (let i = this.feeders.length - 1; i >= 0; i--) {
      const fd = this.feeders[i], p = fd.p;
      const ok = !p.removed && !p.dead && !p.inVehicle && !p.fly && !p.rag && (fd.sit ? p.state === 'sit' : p.state === 'feed') && fd.f.feeder === p;
      if (!ok) { this.endFeed(i); continue; }
      const prev = fd.c;
      fd.c += dt;
      if (fd.c >= FEED_PERIOD) fd.c -= FEED_PERIOD;
      p.h.feedC = fd.c;
      if (prev < FEED_THROW && fd.c >= FEED_THROW && fd.n-- > 0) this.throwCrumbs(fd);
      if (fd.n <= 0 && fd.c < prev) { // bag empty: stand up / walk on
        if (fd.sit) p.timer = Math.min(p.timer, rand.range(2, 8)); else p.timer = 0;
      }
    }
  }

  recruit() {
    const g = this.game, pl = g.player, grid = g.grid;
    let pick = null, n = 0;
    for (const p of g.peds.list) {
      if (p.dead || p.removed || p.inVehicle || p.cop || p.persistent || p.brain || p.leader || p.hostage || p.feeding || p.jogger) continue;
      if (p.followers && p.followers.length) continue;
      const sit = p.state === 'sit' && p.bench && !p.bench.slots;
      if (!sit && !(p.state === 'wander' && p.speed < 2)) continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d < 7 || d > 55) continue;
      if (p.h.umbrella && p.h.umbrella.visible) continue;
      const h = sit ? p.seatH : p.heading;
      const sx = p.x + Math.sin(h) * 1.7, sz = p.z + Math.cos(h) * 1.7;
      const t = grid.type(sx, sz);
      if (t !== T.PLAZA && t !== T.OPEN) continue;
      if (!sit && (grid.type(p.x, p.z) !== T.PLAZA && grid.distB(p.x, p.z) < 2.5)) continue;
      // Reservoir sampling: any one of them, no array.
      n++;
      if (rand() * n < 1) pick = { p, sit, sx, sz };
    }
    if (!pick || rand() > 0.5) return;
    let f = null, best = 120;
    for (const k of this.flocks) {
      if (k.feeder) continue;
      const d = dist(k.site.x, k.site.z, pick.sx, pick.sz);
      if (d < best) { best = d; f = k; }
    }
    if (!f) return;
    const p = pick.p;
    p.feeding = f; f.feeder = p;
    if (pick.sit) p.timer = Math.max(p.timer, rand.range(35, 70));
    else { p.state = 'feed'; p.timer = rand.range(30, 55); p.speed = 0; }
    this.feeders.push({ p, f, sit: pick.sit, c: rand.range(0, 1.5), n: Math.round(rand.range(9, 18)) });
    this.callFlock(f, pick.sx, pick.sz);
    if (g.speech) g.speech.say(p, 'pigeonFeed', { cd: 10 });
  }

  // The flock flies (or walks, when it is already there) to the feeder.
  callFlock(f, x, z) {
    const near = f.mode === 'ground' && dist(f.site.x, f.site.z, x, z) < 4;
    f.site = { x, z };
    if (near) return;
    if (f.mode === 'ground') { f.mode = 'fly'; f.t = rand.range(1.2, 2.4); }
    for (const b of f.birds) {
      const a = rand() * Math.PI * 2, r = rand() * 1.4;
      b.tx = x + Math.cos(a) * r; b.tz = z + Math.sin(a) * r;
      b.crumb = -1;
      if (b.mode === 'ground') {
        b.mode = 'up';
        b.vx = rand.range(-1.5, 1.5); b.vz = rand.range(-1.5, 1.5); b.vy = rand.range(3, 4.5);
        b.t = rand.range(0.5, 1);
      }
    }
  }

  endFeed(i) {
    const fd = this.feeders[i], p = fd.p;
    if (fd.f.feeder === p) fd.f.feeder = null;
    if (p.feeding === fd.f) p.feeding = null;
    if (p.h) p.h.feedC = 0;
    if (p.state === 'feed' && !p.dead && !p.removed) { p.state = 'wander'; p.timer = rand.range(3, 7); }
    this.feeders.splice(i, 1);
  }

  throwCrumbs(fd) {
    const p = fd.p, h = fd.sit ? p.seatH : p.heading;
    const fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx; // rx, rz: the right side
    const hx = p.x + fx * 0.35 + rx * 0.2, hz = p.z + fz * 0.35 + rz * 0.2, hy = fd.sit ? 0.85 : 1.15;
    const k = 3 + ((rand() * 4) | 0);
    for (let j = 0; j < k; j++) {
      const c = this.crumbs[this.crumbNext];
      this.crumbNext = (this.crumbNext + 1) % CRUMBS;
      const T = rand.range(0.4, 0.6);
      const tx = p.x + fx * rand.range(1.1, 2.6) + rx * rand.range(-0.9, 0.9), tz = p.z + fz * rand.range(1.1, 2.6) + rz * rand.range(-0.9, 0.9);
      c.on = true; c.air = true; c.x = hx; c.y = hy; c.z = hz;
      c.vx = (tx - hx) / T; c.vz = (tz - hz) / T; c.vy = -hy / T + 4.9 * T;
      c.r = rand() * 6.28; c.life = rand.range(20, 30);
    }
    // The flock perks up at once.
    for (const b of fd.f.birds) if (b.mode === 'ground') { b.hunting = true; b.t = Math.min(b.t, rand.range(0.4, 0.9)); }
  }

  updateCrumbs(dt) {
    let n = 0;
    for (let i = 0; i < CRUMBS; i++) {
      const c = this.crumbs[i];
      if (!c.on) continue;
      c.life -= dt;
      if (c.life <= 0) { c.on = false; continue; }
      if (c.air) {
        c.vy -= 9.8 * dt;
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
        c.r += dt * 9;
        if (c.y <= 0.006) { c.y = 0.006; c.air = false; }
      }
      _e.set(0, c.r, 0, 'XYZ');
      _m.compose(_p.set(c.x, c.y, c.z), _q.setFromEuler(_e), _s.set(1, 1, 1));
      this.crumbMesh.setMatrixAt(n++, _m);
    }
    this.crumbMesh.count = n;
    if (n) this.crumbMesh.instanceMatrix.needsUpdate = true;
  }
}
