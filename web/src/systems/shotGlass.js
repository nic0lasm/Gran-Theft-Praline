// Shop windows that break: a bullet stars a big pane with a web of cracks
// (a second one, or any hit on a small pane, brings it down in a shower of
// shards on the pavement); a blast takes out every pane round it. The pane
// leaves the merged glass mesh (its six vertices folded to a point) and the
// shop behind is open to the street; it is put back once the player is far.
// A car or a motorbike driven into the front takes out the panes it struck
// (a nudge at walking pace only stars one), the shards thrown into the shop.

import * as THREE from 'three';
import { frameOf } from '../world/frontKit.js';
import { rand, dist, clamp } from '../util.js';

const CELL = 16;
const CAP = 90;
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
const _fwd = new THREE.Vector3(0, 0, 1);

function crackTexture() {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.translate(S / 2, S / 2);
  x.strokeStyle = 'rgba(255,255,255,0.9)';
  x.lineCap = 'round';
  // Rays out from the impact, then rings joining them.
  const rays = [];
  const n = 11 + Math.floor(Math.random() * 5);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.4, len = S * (0.3 + Math.random() * 0.2);
    const pts = [[0, 0]];
    let r = 0, aa = a;
    while (r < len) { r += 10 + Math.random() * 18; aa += (Math.random() - 0.5) * 0.25; pts.push([Math.cos(aa) * Math.min(r, len), Math.sin(aa) * Math.min(r, len)]); }
    rays.push(pts);
    x.lineWidth = 1.6;
    x.beginPath(); x.moveTo(0, 0);
    for (const [px, py] of pts) x.lineTo(px, py);
    x.stroke();
  }
  x.lineWidth = 1.1;
  for (const ring of [0.25, 0.45, 0.7]) {
    x.beginPath();
    rays.forEach((pts, i) => {
      const p = pts[Math.min(pts.length - 1, Math.floor(pts.length * ring))];
      if (i === 0) x.moveTo(p[0], p[1]); else x.lineTo(p[0] + (Math.random() - 0.5) * 6, p[1] + (Math.random() - 0.5) * 6);
    });
    x.closePath(); x.stroke();
  }
  // The pulverised star at the centre.
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 14);
  g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.beginPath(); x.arc(0, 0, 14, 0, Math.PI * 2); x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class ShotGlass {
  constructor(game) {
    this.game = game;
    this.cells = null;
    this.broken = [];
    this.n = 0;
    this.checkT = 0;
  }

  index() {
    const sg = this.game.world.shopGlass;
    this.cells = new Map();
    if (!sg) return;
    this.mesh = sg.mesh;
    for (const f of sg.fronts) {
      if (!f.panes || !f.paneVi) continue;
      const F = frameOf(f);
      f.panes.forEach(([a, b, v0, v1], i) => {
        const c = F.P((a + b) / 2, 0, f.dGlass);
        const pn = { f, F, a, b, v0, v1, vi: f.paneVi[i], x: c[0], z: c[2], hits: 0, broken: false, cracks: [] };
        const k = Math.floor(c[0] / CELL) + ',' + Math.floor(c[2] / CELL);
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(pn);
      });
    }
  }

  near(x, z, r) {
    if (!this.cells) this.index();
    const out = [];
    const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const L = this.cells.get(i + ',' + j);
      if (L) for (const pn of L) out.push(pn);
    }
    return out;
  }

  // A bullet stopped at `point` (a wall cell): was it a shop window?
  // True when glass took it (no stone chip or hole is drawn then).
  shot(point, dir, from) {
    if (this.game.interior) return false;
    for (const pn of this.near(point.x, point.z, 3)) {
      const f = pn.f, dx = point.x - f.x, dz = point.z - f.z;
      const u = dx * f.nz - dz * f.nx, d = dx * f.nx + dz * f.nz;
      if (u < pn.a || u > pn.b || point.y < pn.v0 || point.y > pn.v1 || d < f.dGlass - 0.5 || d > 0.45) continue;
      if (pn.broken) return true;
      pn.hits++;
      const area = (pn.b - pn.a) * (pn.v1 - pn.v0);
      if (pn.hits >= 2 || area < 1.3 || rand() < 0.2) this.shatter(pn, from, u, point.y);
      else this.crack(pn, u, point.y);
      return true;
    }
    return false;
  }

  // Something thrown (systems/carryThrow.js), its leading point at
  // `point`, R its size, E its energy (J): a pane there cracks, or comes
  // down if the blow is hard enough (or a second one). True when glass
  // took it.
  thrown(point, from, E, R) {
    if (this.game.interior) return false;
    for (const pn of this.near(point.x, point.z, 3)) {
      if (pn.broken) continue;
      const f = pn.f, dx = point.x - f.x, dz = point.z - f.z;
      const u = dx * f.nz - dz * f.nx, d = dx * f.nx + dz * f.nz;
      if (u < pn.a - R * 0.5 || u > pn.b + R * 0.5 || point.y < pn.v0 - R * 0.5 || point.y > pn.v1 + R * 0.5 || d < f.dGlass - 0.5 || d > 0.45) continue;
      const uu = clamp(u, pn.a + 0.1, pn.b - 0.1), yy = clamp(point.y, pn.v0 + 0.1, pn.v1 - 0.1);
      pn.hits++;
      const area = (pn.b - pn.a) * (pn.v1 - pn.v0);
      if (E > 90 || pn.hits >= 2 || area < 1.3) this.shatter(pn, from, uu, yy);
      else this.crack(pn, uu, yy);
      return true;
    }
    return false;
  }

  // A vehicle against a wall (k: how fast it closed on it, m/s): the panes
  // of a shop front across its nose (or its side) give way; a slow nudge
  // only stars the glass.
  ram(v, k) {
    const g = this.game;
    if (g.interior || k < 1.2 || v.isBoat) return;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const L = v.halfL, W = v.halfW, top = (v.y || 0) + (v.def.hgt || 1.4);
    const from = v === g.player.vehicle ? 'player' : null;
    let n = 0;
    for (const pn of this.near(v.x, v.z, L + 3)) {
      if (pn.broken) continue;
      const f = pn.f, dx = v.x - f.x, dz = v.z - f.z;
      const u = dx * f.nz - dz * f.nx, d = dx * f.nx + dz * f.nz;
      // How far the vehicle reaches towards the front and along it.
      const nf = Math.abs(fx * f.nx + fz * f.nz), tf = Math.abs(fx * f.nz - fz * f.nx);
      const reachN = L * nf + W * tf, reachU = L * tf + W * nf;
      if (d < f.dGlass - 0.5 || d - reachN > f.dGlass + 1.6) continue;
      if (u + reachU < pn.a + 0.1 || u - reachU > pn.b - 0.1) continue;
      if (pn.v0 > top - 0.15 || pn.v1 < 0.35) continue;
      const uu = clamp(u, pn.a + 0.2, pn.b - 0.2), yy = clamp(0.8, pn.v0 + 0.2, pn.v1 - 0.2);
      if (k >= 2.4) { this.shatter(pn, from, uu, yy, v); n++; } else if (!pn.cracks.length) this.crack(pn, uu, yy);
    }
    if (n && from === 'player' && g.peds && g.peds.spectate) g.peds.spectate(v.x, v.z, 30, 2, 5);
  }

  crack(pn, u, y) {
    const g = this.game;
    if (!this.decals) {
      const mat = new THREE.MeshBasicMaterial({ map: crackTexture(), transparent: true, depthWrite: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true });
      this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, CAP);
      this.decals.count = 0; this.decals.frustumCulled = false; this.decals.renderOrder = 4;
      this.decals.userData.noLod = true; this.decals.userData.noBatch = true;
      g.scene.add(this.decals);
    }
    const D = this.decals, i = this.n % CAP;
    this.n++;
    D.count = Math.min(CAP, this.n);
    const f = pn.f, p = pn.F.P(u, y, f.dGlass + 0.012);
    _p.set(p[0], p[1], p[2]);
    _q.setFromUnitVectors(_fwd, _s.set(f.nx, 0, f.nz));
    _q2.setFromAxisAngle(_fwd, rand() * 6.28);
    _q.multiply(_q2);
    const sc = rand.range(0.9, 1.4);
    _m.compose(_p, _q, _s.set(sc, sc, 1));
    D.setMatrixAt(i, _m);
    D.instanceMatrix.needsUpdate = true;
    pn.cracks.push(i);
    g.audio.tone && g.audio.tone(2400, 0.08, 0.05, 'triangle', 0, -1200);
  }

  shatter(pn, from, u, y, by = null) {
    const g = this.game, f = pn.f, M = this.mesh;
    pn.broken = true;
    // Out of the glass mesh.
    const pos = M.geometry.attributes.position;
    pn.orig = new Float32Array(18);
    for (let k = 0; k < 6; k++) {
      pn.orig[k * 3] = pos.getX(pn.vi + k); pn.orig[k * 3 + 1] = pos.getY(pn.vi + k); pn.orig[k * 3 + 2] = pos.getZ(pn.vi + k);
    }
    for (let k = 1; k < 6; k++) pos.setXYZ(pn.vi + k, pn.orig[0], pn.orig[1], pn.orig[2]);
    pos.needsUpdate = true;
    this.broken.push(pn);
    this.decor(pn, false);
    // Its cracks go with it.
    if (this.decals) {
      _m.makeScale(0, 0, 0);
      for (const i of pn.cracks) this.decals.setMatrixAt(i, _m);
      this.decals.instanceMatrix.needsUpdate = true;
    }
    pn.cracks = [];
    // Shards: most fall at the foot of the window, some fly out.
    const E = g.effects;
    if (!E.frag) E.initDebris();
    const w = pn.b - pn.a, h = pn.v1 - pn.v0, n = Math.min(70, Math.round(18 + w * h * 9));
    // (rammed: most of it goes in with the car, the rest on its bonnet)
    const nk = by ? -0.9 : 0.5, bvx = by ? by.vx * 0.35 : 0, bvz = by ? by.vz * 0.35 : 0;
    for (let k = 0; k < n; k++) {
      const uu = pn.a + rand() * w, vv = pn.v0 + rand() * h, p = pn.F.P(uu, vv, f.dGlass + 0.05);
      const own = by && rand() < 0.3;
      E.piece(E.glassFrag, p[0], p[1], p[2], f.nx * (own ? 0.3 : nk), f.nz * (own ? 0.3 : nk), own ? 0 : bvx, own ? 0 : bvz, 2, null, rand.range(0.03, 0.11), 0.008);
    }
    const d = dist(pn.x, pn.z, g.player.x, g.player.z);
    if (d < 60) g.audio.glass();
    if (from === 'player') g.police.crime(1, pn.x, pn.z, 'vandalism');
    else if (g.peds && g.peds.witness) g.peds.witness(1, pn.x, pn.z);
    g.events.emit('shopGlassBroken', pn);
  }

  // The Christmas snow and greetings painted on a pane (windowDecor.js):
  // gone with it (folded to a point), back with it.
  decor(pn, on) {
    const D = this.game.world.windowDecor, f = pn.f;
    if (!D || !D.mesh.geometry || !f.decorVi || !f.panes) return;
    const r = f.decorVi[f.panes.findIndex((p) => p[0] === pn.a && p[1] === pn.b)];
    if (!r || !r.length) return;
    const pos = D.mesh.geometry.attributes.position;
    if (!on) {
      pn.decor = [];
      for (let j = 0; j < r.length; j += 2) {
        const a = new Float32Array((r[j + 1] - r[j]) * 3);
        for (let k = r[j]; k < r[j + 1]; k++) { a[(k - r[j]) * 3] = pos.getX(k); a[(k - r[j]) * 3 + 1] = pos.getY(k); a[(k - r[j]) * 3 + 2] = pos.getZ(k); }
        pn.decor.push(a);
        for (let k = r[j] + 1; k < r[j + 1]; k++) pos.setXYZ(k, a[0], a[1], a[2]);
      }
    } else if (pn.decor) {
      for (let j = 0; j < r.length; j += 2) {
        const a = pn.decor[j / 2];
        for (let k = r[j]; k < r[j + 1]; k++) pos.setXYZ(k, a[(k - r[j]) * 3], a[(k - r[j]) * 3 + 1], a[(k - r[j]) * 3 + 2]);
      }
      pn.decor = null;
    }
    pos.needsUpdate = true;
  }

  // A blast: every pane within reach comes down.
  blast(x, z, r, from) {
    for (const pn of this.near(x, z, r)) {
      if (pn.broken) continue;
      const dd = dist(pn.x, pn.z, x, z);
      if (dd < r * (0.6 + rand() * 0.4)) this.shatter(pn, from, (pn.a + pn.b) / 2, (pn.v0 + pn.v1) / 2);
    }
  }

  // Panes put back once the player is far away.
  update(dt) {
    if ((this.checkT -= dt) > 0 || !this.broken.length) return;
    this.checkT = 2;
    const pl = this.game.player;
    const pos = this.mesh.geometry.attributes.position;
    let any = false;
    for (let i = this.broken.length - 1; i >= 0; i--) {
      const pn = this.broken[i];
      if (dist(pn.x, pn.z, pl.x, pl.z) < 160) continue;
      for (let k = 0; k < 6; k++) pos.setXYZ(pn.vi + k, pn.orig[k * 3], pn.orig[k * 3 + 1], pn.orig[k * 3 + 2]);
      this.decor(pn, true);
      pn.broken = false; pn.hits = 0; pn.orig = null;
      this.broken.splice(i, 1);
      any = true;
    }
    if (any) pos.needsUpdate = true;
  }
}
