// Wheeled suitcases: travellers on their way to Perrache or Part-Dieu pull a
// trolley case behind them on its two wheels, tilted on its handle, and
// stand it upright when they stop. The rumble of the little wheels on the
// slabs. The player can snatch one from behind (E): the owner shouts
// thief, the bold ones go for him; he pulls it away himself, and E opens
// it (clothes, some cash, now and then something worth more or a gun).

import * as THREE from 'three';
import { dist, rand } from '../util.js';
import { rageBrain } from './roadRage.js';

export const CASE_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05 });
const SHELLS = [0x1b1d22, 0x2c4a7a, 0x8c1f2a, 0x5f6670, 0xb8a27a, 0x2f5d4f, 0xd8d2c6];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function part(geo, hex, x, y, z, sx, sy, sz, rx = 0, rz = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(_m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, 0, rz)), _s.set(sx, sy, sz)));
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Case space: the wheels' axle at the origin on the ground, the long axis
// up +y to the grip (1.0 m), the wheels at the back (−z), the face +z.
const GEOS = new Map();
export function caseGeo(si = 0) {
  if (GEOS.has(si)) return GEOS.get(si);
  const S = SHELLS[si], T = 0x151515, A = 0x8a8f96;
  const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
  const P = [];
  // The shell, its ribs and the zip line round the middle.
  P.push(part(box, S, 0, 0.33, 0.11, 0.38, 0.56, 0.22));
  for (const x of [-0.11, 0, 0.11]) P.push(part(box, S, x, 0.33, 0.226, 0.03, 0.5, 0.012));
  P.push(part(box, 0x2a2a2a, 0, 0.33, 0.11, 0.39, 0.57, 0.012));
  // Wheels in their housings at the back bottom corners, feet at the front.
  for (const sx of [-1, 1]) {
    P.push(part(box, T, sx * 0.165, 0.045, 0.005, 0.06, 0.07, 0.06));
    P.push(part(cyl, T, sx * 0.165, 0.03, -0.005, 0.03, 0.03, 0.03, 0, Math.PI / 2));
    P.push(part(box, T, sx * 0.15, 0.04, 0.2, 0.04, 0.03, 0.03));
  }
  // The telescopic handle out of the top, the grip across.
  for (const sx of [-1, 1]) P.push(part(cyl, A, sx * 0.1, 0.8, 0.03, 0.009, 0.42, 0.009));
  P.push(part(box, T, 0, 1.0, 0.03, 0.24, 0.035, 0.035));
  // The carry handle on the top, a luggage tag.
  P.push(part(box, T, 0, 0.62, 0.11, 0.12, 0.02, 0.03));
  P.push(part(box, 0xd8b04a, 0.08, 0.57, 0.23, 0.04, 0.06, 0.004));
  const n = P.reduce((a, p) => a + p.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const p of P) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3); o += p.attributes.position.count; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  GEOS.set(si, geo);
  return geo;
}

const MAX = 4;
const SIDE = 0.24, BACK = 0.2, GRIP = 0.84; // the pulling hand, from the hips (spatial left)

export class Suitcases {
  constructor(game) {
    this.game = game;
    this.list = []; // { mesh, holder, owner, k, lying, opened, rumbleT }
    this.spawnT = 3;
  }

  reset() {
    for (const S of this.list.slice()) this.remove(S);
    const pl = this.game.player;
    if (pl) { pl.caseHeld = null; pl.h.pullCase = false; }
    this.spawnT = 3;
  }

  pickOwner() {
    const g = this.game, pl = g.player, c = [];
    for (const p of g.peds.list) {
      if (p.suitcase || p.pram || p.dog || p.cop || p.jogger || p.persistent || p.brain || p.managed || p.inVehicle || p.dead || p.rag || p.fly || p.state !== 'wander') continue;
      if (p.couple || p.cup || p.outfit.shopping || (p.h.carry && p.h.carry.length) || (p.outfit.role && p.outfit.role !== 'player')) continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d > 30 && d < 75) c.push(p);
    }
    return c.length ? rand.pick(c) : null;
  }

  add(o) {
    const g = this.game;
    const mesh = new THREE.Mesh(caseGeo(rand.int(0, SHELLS.length - 1)), CASE_MAT);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.noBatch = true; mesh.userData.noChunk = true;
    const S = { mesh, holder: o, owner: o, k: 0, lying: false, opened: false, rumbleT: 0 };
    o.suitcase = S; o.h.pullCase = true;
    o.walkSpeed = rand.range(1.15, 1.4);
    g.scene.add(mesh);
    this.list.push(S);
    this.pose(S, 0.016);
    return S;
  }

  remove(S) {
    const i = this.list.indexOf(S);
    if (i >= 0) this.list.splice(i, 1);
    S.mesh.removeFromParent();
    this.drop(S);
  }

  // Let go: it falls on its back where it was.
  drop(S) {
    const H = S.holder;
    if (H) { if (H.suitcase === S) H.suitcase = null; if (H.caseHeld === S) H.caseHeld = null; H.h.pullCase = false; }
    S.holder = null;
    if (!S.lying) {
      S.lying = true;
      const m = S.mesh, p = m.position, h = m.userData.h || 0;
      // (on its back: wheels' side down, the face up, the handle toward the holder)
      p.set(p.x + Math.sin(h) * 0.3, 0.02, p.z + Math.cos(h) * 0.3);
      m.quaternion.setFromAxisAngle(_up, h + Math.PI).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -Math.PI / 2));
    }
  }

  // A traveller's case within reach behind or beside the player.
  candidate() {
    const pl = this.game.player;
    let best = null, bd = 1.3;
    for (const S of this.list) {
      const o = S.holder;
      if (!o || o === pl || S.lying || o.dead || o.rag) continue;
      const d = dist(S.mesh.position.x, S.mesh.position.z, pl.x, pl.z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  snatch(o) {
    const g = this.game, pl = g.player, S = o.suitcase;
    if (!S) return;
    o.suitcase = null; o.h.pullCase = false;
    S.holder = pl; pl.caseHeld = S; pl.h.pullCase = true;
    g.audio.noiseBurst(0.12, 900, 0.15, 1);
    if (g.speech) g.speech.say(o, 'caseThief', { force: true, cd: 1 });
    g.police.crime(2, pl.x, pl.z, 'theft');
    if (g.stats) g.stats.casesSnatched = (g.stats.casesSnatched || 0) + 1;
    if (o.releaseActivity) o.releaseActivity();
    if (o.bold && !(o.outfit && o.outfit.female) && rand() < 0.45) { o.brain = rageBrain; o.rageT = 0; o.rageCd = 0.8; }
    else { o.state = 'watch'; o.faceP = pl; o.timer = rand.range(2.5, 4); o.speed = 0; }
    if (!this.told) { this.told = true; g.hud.toast('Valise arrachée : E pour l’ouvrir'); }
  }

  // The player opens the one he holds (or it goes with him into a car).
  open(S, inCar = false) {
    const g = this.game, pl = g.player;
    if (!S || S.opened) return;
    S.opened = true;
    this.drop(S);
    if (inCar) this.remove(S);
    const r = rand();
    let msg;
    if (r < 0.42) msg = 'Des vêtements, une trousse de toilette… rien à revendre.';
    else if (r < 0.8) { const m = rand.int(20, 180); g.addMoney(m); msg = `De l’argent liquide dans une poche : ${m} €`; }
    else if (r < 0.93) { const m = rand.int(180, 420); g.addMoney(m); msg = `Un ordinateur portable, revendu ${m} €`; }
    else { pl.giveWeapon('pistol', 12); msg = 'Un pistolet caché sous les chemises !'; }
    g.hud.toast((inCar ? 'Vous fouillez la valise : ' : 'Valise ouverte : ') + msg);
    g.audio.noiseBurst(0.2, 500, 0.12, 0.8);
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if ((this.spawnT -= dt) <= 0) {
      this.spawnT = rand.range(7, 14);
      const h = g.sky.time;
      if (this.list.length < MAX && h > 6.5 && h < 22.5 && rand() < 0.5) { const o = this.pickOwner(); if (o) this.add(o); }
    }
    let near = null, nd = 12;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const S = this.list[i], H = S.holder;
      const p = S.mesh.position;
      const dp = Math.abs(p.x - pl.x) + Math.abs(p.z - pl.z);
      if (dp > 160 || (H && H.removed) || (!H && dp > 60)) { this.remove(S); continue; }
      S.mesh.visible = !g.interior;
      if (H && H !== pl && (H.dead || H.rag || H.fly || H.inVehicle || H.state === 'flee' && rand() < dt * 0.3)) { this.drop(S); continue; }
      if (H === pl && (pl.dead || pl.rag || pl.swim || pl.shotT > 0 || pl.punchT > 0 || g.interior)) { this.drop(S); continue; }
      if (H === pl && pl.vehicle) { this.open(S, true); continue; }
      if (H) {
        this.pose(S, dt);
        const sp = H === pl ? pl.speed : (H.vs ?? H.speed ?? 0);
        if (sp > 0.6 && dp < nd) { nd = dp; near = S; }
      }
    }
    // The wheels rumbling on the slabs (the nearest one rolling).
    if (near && (near.rumbleT -= dt) <= 0) { near.rumbleT = rand.range(0.22, 0.34); g.audio.noiseBurst(0.12, rand.range(220, 300), 0.05 * (1 - nd / 12), 1.2); }
  }

  // Tilted on its wheels behind the hand while walking; upright at the
  // side when they stop.
  pose(S, dt) {
    const H = S.holder, m = S.mesh;
    const hd = H.vh ?? H.heading, sp = H === this.game.player ? H.speed : (H.vs ?? H.speed ?? 0);
    S.k += ((sp > 0.25 ? 1 : 0) - S.k) * Math.min(1, dt * 4);
    const fx = Math.sin(hd), fz = Math.cos(hd), lx = fz, lz = -fx; // (spatial left: +x facing +z)
    const gx = H.x + lx * SIDE - fx * BACK, gz = H.z + lz * SIDE - fz * BACK;
    // Wheels: under the grip when upright (a step aside), 0.57 m behind when pulled.
    const back = 0.05 + 0.52 * S.k;
    const wx = gx - fx * back + lx * 0.04 * (1 - S.k), wz = gz - fz * back + lz * 0.04 * (1 - S.k);
    const gy = GRIP + (1 - S.k) * 0.12;
    _d.set(gx - wx, gy - 0.03, gz - wz).normalize();
    m.position.set(wx, (H.h && H.h.root ? H.h.root.position.y : 0) + 0.03, wz);
    m.quaternion.setFromUnitVectors(_up, _d);
    // (turned about its long axis so its face looks the way they walk)
    _q.setFromAxisAngle(_up, hd);
    m.quaternion.multiply(_q);
    m.userData.h = hd;
  }
}
