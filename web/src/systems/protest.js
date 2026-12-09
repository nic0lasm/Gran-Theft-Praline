// Demonstrations ("manifs"): now and then, by day, a march comes down a
// street near the player: a banner across the front row, rows of people
// behind it chanting, fists up, a drum and whistles, police officers
// walking alongside. Cars stop and wait (and hoot). A shot, a blast, or a
// car driven into it scatters the crowd; at the end of its route it breaks
// up and everyone goes their own way.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { dist, rand, clamp, dampAngle } from '../util.js';
import { WEATHER } from './weather.js';

const COLS = 5, ROWS = 5, N = COLS * ROWS, SPACE = 1.05, ROW = 1.25, PACE = 0.95;
const SLOGANS = ['TOUCHE PAS À MA PRALINE', 'LYON N’EST PAS À VENDRE', 'DES SOUS POUR NOS HÔPITAUX', 'SAUVONS LE PETIT COMMERCE', 'DU TRAM POUR TOUS LES QUARTIERS'];

// The banner: one canvas redrawn for each march, one material (warmed at
// the title screen, render/warmup.js).
let BANNER = null;
function bannerCanvas() {
  if (BANNER) return BANNER;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  BANNER = { c, tex, mat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, side: THREE.DoubleSide }) };
  drawBanner(SLOGANS[0], '#c62828');
  return BANNER;
}
function drawBanner(text, bg) {
  const B = BANNER, x = B.c.getContext('2d');
  x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, 1024, 256);
  x.fillStyle = bg; x.fillRect(0, 0, 1024, 26); x.fillRect(0, 230, 1024, 26);
  x.fillStyle = '#141414';
  let size = 96;
  x.font = `bold ${size}px Arial, sans-serif`;
  while (x.measureText(text).width > 960 && size > 40) { size -= 4; x.font = `bold ${size}px Arial, sans-serif`; }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 512, 132);
  B.tex.needsUpdate = true;
}
export function bannerMaterial() { return bannerCanvas().mat; }
const BANNER_GEO = new THREE.PlaneGeometry(3.6, 0.9);
const POLE_GEO = new THREE.CylinderGeometry(0.02, 0.02, 2.1, 6);
export const POLE_MAT = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.8 });

// Where along the route (s metres from its start): point and direction.
function along(M, s, out) {
  const n = M.px.length;
  const i = clamp(Math.floor(s), 0, n - 2), f = clamp(s - i, 0, 1);
  out.x = M.px[i] + (M.px[i + 1] - M.px[i]) * f;
  out.z = M.pz[i] + (M.pz[i + 1] - M.pz[i]) * f;
  const dx = M.px[i + 1] - M.px[i], dz = M.pz[i + 1] - M.pz[i], l = Math.hypot(dx, dz) || 1;
  out.tx = dx / l; out.tz = dz / l;
  return out;
}
const _a = { x: 0, z: 0, tx: 0, tz: 1 };

// A marcher (or an officer beside the march): keeps to its place in the
// rows, chanting, now and then a fist in the air.
function marchBrain(p, dt) {
  const g = p.game, M = g.protest.m;
  if (!M || p.march !== M) { p.brain = null; return; }
  const slot = p.slot;
  const s = M.head - slot.row * ROW - slot.back;
  along(M, s, _a);
  const tx = _a.x + _a.tz * slot.lat, tz = _a.z - _a.tx * slot.lat;
  const d = dist(p.x, p.z, tx, tz);
  const H = Math.atan2(_a.tx, _a.tz);
  if (d > 0.35) {
    p.speed = Math.min(2.2, PACE + d * 0.7);
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(tx - p.x, tz - p.z), true, 1.2), 7, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  } else {
    p.speed = M.moving ? PACE : 0;
    p.heading = dampAngle(p.heading, H, 4, dt);
    if (M.moving) p.move(dt, true);
  }
  // (a fist up on the chant, the officers walk on)
  if (p.cop) p.anim = p.speed > 0.2 ? 'walk' : 'idle';
  else if (slot.pole) p.anim = 'carry'; // (holding a pole of the banner)
  else p.anim = slot.fistT > 0 ? 'fist' : p.speed > 0.2 ? 'walk' : 'idle';
  if (slot.fistT > 0) slot.fistT -= dt;
  slot.lag = d;
}

export class Protest {
  constructor(game) {
    this.game = game;
    this.m = null;
    this.cd = rand.range(150, 300);
  }

  reset() {
    if (this.m) this.dispose(this.m, true);
    this.m = null;
    this.cd = rand.range(150, 300);
  }

  update(dt) {
    const g = this.game;
    if (this.m) { this.tick(this.m, dt); return; }
    if ((this.cd -= dt) > 0) return;
    this.cd = rand.range(40, 80);
    const h = g.sky.time;
    if (g.interior || g.police.wanted > 0 || h < 10 || h > 18.5 || WEATHER.rain > 0.2 || (g.missions && g.missions.active)) return;
    if (this.start()) this.cd = rand.range(420, 780);
  }

  // A route: from a road 45-80 m away, about 160-220 m on, out of sight
  // where it starts.
  start() {
    const g = this.game, pl = g.player, grid = g.grid;
    for (let k = 0; k < 30; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(45, 80);
      const x0 = pl.x + Math.sin(a) * r, z0 = pl.z + Math.cos(a) * r;
      if (grid.type(x0, z0) !== T.ROAD || grid.distE(x0, z0) < 2.5) continue;
      if (g.traffic.inView({ x: x0, z: z0 }, r)) continue;
      // (heading past the player, more or less)
      const b = Math.atan2(pl.x - x0, pl.z - z0) + rand.range(-0.6, 0.6), L = rand.range(160, 220);
      const x1 = x0 + Math.sin(b) * L, z1 = z0 + Math.cos(b) * L;
      const e = grid.findNearest(x1, z1, (t) => t === T.ROAD, 25);
      if (!e) continue;
      const path = grid.findPath(x0, z0, e.x, e.z, 30000, 2.4);
      if (!path || path.length < 2) continue;
      const M = this.route(path);
      if (!M || M.len < 110) continue;
      this.begin(M);
      return true;
    }
    return false;
  }

  // The path resampled every metre.
  route(path) {
    const xs = [], zs = [];
    let px = path[0].x, pz = path[0].z;
    xs.push(px); zs.push(pz);
    for (let i = 1; i < path.length; i++) {
      const qx = path[i].x, qz = path[i].z, l = dist(px, pz, qx, qz);
      let t = 1;
      while (t <= l) { xs.push(px + (qx - px) * (t / l)); zs.push(pz + (qz - pz) * (t / l)); t += 1; }
      const lx = xs[xs.length - 1], lz = zs[zs.length - 1];
      px = lx; pz = lz;
      if (dist(px, pz, qx, qz) > 0.01) { /* (the remainder carries on to the next leg) */ }
    }
    // (smoothed: the grid path turns in steps)
    const n = xs.length, px2 = new Float32Array(n), pz2 = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let sx = 0, sz = 0, c = 0;
      for (let j = Math.max(0, i - 4); j <= Math.min(n - 1, i + 4); j++) { sx += xs[j]; sz += zs[j]; c++; }
      px2[i] = sx / c; pz2[i] = sz / c;
    }
    return { px: px2, pz: pz2, len: n - 1 };
  }

  begin(M) {
    const g = this.game;
    bannerCanvas();
    drawBanner(rand.pick(SLOGANS), rand.pick(['#c62828', '#1565c0', '#2e7d32', '#6a1b9a']));
    M.head = ROWS * ROW + 1;
    M.peds = []; M.cops = []; M.spawned = 0; M.t = 0; M.beat = 0; M.step = 0; M.chantT = 2; M.moving = false; M.over = false;
    M.slots = [];
    for (let i = 0; i < N; i++) M.slots.push({ row: Math.floor(i / COLS), lat: i < COLS ? ((i % COLS) - (COLS - 1) / 2) * 0.9 : ((i % COLS) - (COLS - 1) / 2) * SPACE + rand.range(-0.15, 0.15), fistT: 0, lag: 0, pole: i === 0 || i === COLS - 1, back: i > 0 && i < COLS - 1 ? 0.45 : 0 });
    // (officers walking at the sides, front and back)
    for (const [row, lat] of [[0, 3.3], [0, -3.3], [ROWS - 1, 3.3], [ROWS - 1, -3.3]]) M.slots.push({ row, lat, fistT: 0, lag: 0, back: 0, cop: true });
    // The banner and its poles.
    const grp = new THREE.Group();
    const ban = new THREE.Mesh(BANNER_GEO, bannerCanvas().mat);
    ban.position.y = 1.55;
    const p1 = new THREE.Mesh(POLE_GEO, POLE_MAT), p2 = new THREE.Mesh(POLE_GEO, POLE_MAT);
    p1.position.set(-1.8, 1.05, 0); p2.position.set(1.8, 1.05, 0);
    grp.add(ban, p1, p2);
    grp.visible = false;
    g.scene.add(grp);
    M.banner = grp;
    this.m = M;
  }

  // A few people a frame (building a crowd at once makes a hitch).
  spawnSome(M) {
    const g = this.game;
    for (let k = 0; k < 3 && M.spawned < M.slots.length; k++) {
      const slot = M.slots[M.spawned++];
      along(M, M.head - slot.row * ROW - slot.back, _a);
      const x = _a.x + _a.tz * slot.lat, z = _a.z - _a.tx * slot.lat;
      const p = slot.cop ? new Ped(g, x, z, { cop: true, persistent: true }) : new Ped(g, x, z, { outfit: randomOutfit(), persistent: true });
      p.heading = p.vh = Math.atan2(_a.tx, _a.tz);
      slot.hp0 = p.health;
      if (slot.cop) { p.h.gun.visible = false; p.h.setSlung(null, true); }
      p.slot = slot; p.march = M; p.brain = marchBrain; p.state = 'wander';
      g.peds.list.push(p);
      (slot.cop ? M.cops : M.peds).push(p);
    }
  }

  tick(M, dt) {
    const g = this.game, pl = g.player;
    M.t += dt;
    if (M.spawned < M.slots.length) { this.spawnSome(M); return; }
    if (!M.told) {
      M.told = true;
      M.banner.visible = true;
      if (dist(M.px[0], M.pz[0], pl.x, pl.z) < 110) g.hud.toast('Manifestation : un cortège bloque la circulation.');
    }
    along(M, M.head, _a);
    const hx = _a.x, hz = _a.z, htx = _a.tx, htz = _a.tz;
    const dp = dist(hx, hz, pl.x, pl.z);
    if (dp > 180) { this.dispose(M, true); return; }
    // Trouble: shots near it, a blast, one of them run over or shot.
    const shot = g.weapons.lastShotT !== undefined && g.time - g.weapons.lastShotT < 0.5 && dp < 70;
    let hurt = false;
    for (const p of M.peds) if (p.dead || p.rag || p.fly || p.removed || p.brain !== marchBrain || p.health < p.slot.hp0) { hurt = true; break; }
    if (shot || hurt) { this.scatter(M); return; }
    // The march moves on at walking pace, waiting for its stragglers.
    let lag = 0;
    for (const p of M.peds) lag += p.slot.lag;
    lag /= M.peds.length || 1;
    // (not for ever: someone stuck behind a car is left to catch up)
    M.waitT = lag < 2.2 ? 0 : (M.waitT || 0) + dt;
    M.moving = lag < 2.2 || M.waitT > 5;
    if (M.moving) M.head += PACE * dt;
    if (M.head >= M.len - 1) { this.breakUp(M); return; }
    // The banner between the two ends of the front row.
    const a = M.peds[0], b = M.peds[COLS - 1];
    if (a && b) {
      M.banner.position.set((a.x + b.x) / 2 + htx * 0.5, 0, (a.z + b.z) / 2 + htz * 0.5);
      M.banner.rotation.y = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
    }
    // Sound: a drum, whistles, the chant.
    if (dp < 90) {
      const k = 1 - dp / 90;
      M.beat -= dt;
      if (M.beat <= 0) {
        M.beat = 0.42;
        const s = M.step++ % 8;
        if (s === 0 || s === 2 || s === 4 || s === 5) g.audio.tone(72, 0.16, 0.12 * k, 'sine', 0, -20);
        if (s === 6 && rand() < 0.35) g.audio.tone(2900, 0.28, 0.03 * k, 'square', 0, 120);
        // (a murmur from the rows)
        const q = M.peds[Math.floor(rand() * M.peds.length)];
        if (q && g.audio.babble) g.audio.babble(!!(q.outfit && q.outfit.female), 0.9 * k);
      }
      if ((M.chantT -= dt) <= 0) {
        M.chantT = rand.range(3.5, 6);
        const q = M.peds[Math.floor(rand() * Math.min(M.peds.length, COLS * 2))];
        if (q && g.speech) g.speech.say(q, 'protestChant', { force: true });
        // (fists go up along the rows)
        for (const p of M.peds) if (rand() < 0.45) p.slot.fistT = rand.range(1.2, 2.4);
      }
    }
  }

  // Shots or blood: everyone runs, the officers stay.
  scatter(M) {
    const g = this.game, pl = g.player;
    for (const p of M.peds) {
      if (p.removed) continue;
      p.brain = null; p.march = null; p.persistent = false;
      if (!p.dead && !p.rag) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(6, 12); }
    }
    for (const c of M.cops) {
      if (c.removed) continue;
      c.brain = null; c.march = null; c.persistent = false;
      if (c.dead) continue;
      c.h.gun.visible = true;
      if (g.police.wanted > 0) { c.state = 'chase'; if (g.police.cops.indexOf(c) < 0) g.police.cops.push(c); }
      else c.state = 'wander';
    }
    if (dist(M.banner.position.x, M.banner.position.z, pl.x, pl.z) < 80) {
      g.hud.toast('La manifestation se disperse dans la panique.');
      const q = M.peds[Math.floor(rand() * M.peds.length)];
      if (q && !q.dead && !q.removed && g.speech) g.speech.say(q, 'protestScatter', { force: true });
    }
    this.dispose(M, false);
  }

  // The end of the route: the crowd breaks up and walks away.
  breakUp(M) {
    for (const p of [...M.peds, ...M.cops]) {
      if (p.removed) continue;
      p.brain = null; p.march = null; p.persistent = false;
      if (!p.dead) { p.state = 'wander'; p.timer = rand.range(2, 6); }
    }
    this.dispose(M, false);
  }

  dispose(M, removePeds) {
    const g = this.game;
    if (M.banner) { M.banner.removeFromParent(); M.banner = null; }
    if (removePeds) for (const p of [...(M.peds || []), ...(M.cops || [])]) if (!p.removed) p.remove();
    this.m = null;
  }
}
