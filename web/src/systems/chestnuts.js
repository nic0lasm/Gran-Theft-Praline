// Hot chestnuts: from October to February, in the afternoon and the
// evening, a seller sets up a cart on a wide pavement or a square, the
// drum's embers glowing, smoke going up. Passers-by queue and buy a cone;
// so can the player (E, 3 €: something hot, a little health back). A
// seller with a gun pointed at him, or shots near, runs off; the cart
// stays.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { WEATHER } from './weather.js';
import { dist, rand, dampAngle } from '../util.js';

// The cart: painted wooden body on two big wheels, a steel drum with
// its embers showing through the grate, the roasting pan and a chimney.
export const CART_MATS = {
  body: new THREE.MeshStandardMaterial({ color: 0x7c2418, roughness: 0.6 }),
  trim: new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.5, metalness: 0.3 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.6 }),
  wheel: new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.8 }),
  nut: new THREE.MeshStandardMaterial({ color: 0x84461f, roughness: 0.45 }),
  paper: new THREE.MeshStandardMaterial({ color: 0xe9e1cf, roughness: 0.9 }),
  // (embers: only the emissive strength moves, so no shader change)
  ember: new THREE.MeshStandardMaterial({ color: 0x401004, emissive: 0xff7414, emissiveIntensity: 2.2, roughness: 1 }),
};
let SIGN = null;
export function cartSign() {
  if (SIGN) return SIGN;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const x = c.getContext('2d');
  x.fillStyle = '#efe4c8'; x.fillRect(0, 0, 512, 160);
  x.strokeStyle = '#7c2418'; x.lineWidth = 8; x.strokeRect(8, 8, 496, 144);
  x.fillStyle = '#7c2418'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 50px Georgia, "Times New Roman", serif';
  x.fillText('MARRONS CHAUDS', 256, 72);
  x.font = 'italic 30px Georgia, serif';
  x.fillText('le cornet 3 €', 256, 124);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  SIGN = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
  return SIGN;
}
let GEO = null;
function geos() {
  if (GEO) return GEO;
  const wheel = new THREE.CylinderGeometry(0.32, 0.32, 0.05, 18); wheel.rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.06, 0.06, 0.1, 8); hub.rotateZ(Math.PI / 2);
  const axle = new THREE.CylinderGeometry(0.02, 0.02, 1.16, 6); axle.rotateZ(Math.PI / 2);
  const handle = new THREE.CylinderGeometry(0.018, 0.018, 0.55, 6); handle.rotateX(Math.PI / 2);
  GEO = {
    body: new THREE.BoxGeometry(0.95, 0.5, 0.6), rim: new THREE.BoxGeometry(1.0, 0.04, 0.65),
    wheel, hub, axle, handle,
    leg: new THREE.CylinderGeometry(0.02, 0.02, 0.38, 6),
    drum: new THREE.CylinderGeometry(0.22, 0.24, 0.3, 16), grate: new THREE.BoxGeometry(0.2, 0.07, 0.02),
    ring: new THREE.TorusGeometry(0.25, 0.02, 6, 20).rotateX(Math.PI / 2),
    pan: new THREE.CylinderGeometry(0.3, 0.26, 0.05, 18), nuts: new THREE.SphereGeometry(0.27, 14, 6, 0, Math.PI * 2, 0, 0.5),
    pipe: new THREE.CylinderGeometry(0.035, 0.035, 0.75, 8), sign: new THREE.PlaneGeometry(0.8, 0.25),
    cone: new THREE.ConeGeometry(0.045, 0.15, 8).rotateX(Math.PI),
  };
  return GEO;
}
export function buildCart() {
  const G = geos(), M = CART_MATS, g = new THREE.Group();
  const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
  add(G.body, M.body, 0, 0.62, 0); add(G.rim, M.trim, 0, 0.885, 0); add(G.rim, M.trim, 0, 0.37, 0);
  for (const s of [-1, 1]) { add(G.wheel, M.wheel, s * 0.55, 0.32, 0); add(G.hub, M.trim, s * 0.58, 0.32, 0); }
  add(G.axle, M.steel, 0, 0.32, 0);
  // (a leg at the front, the handles at the back where the seller stands)
  add(G.leg, M.steel, 0, 0.19, 0.24);
  for (const s of [-1, 1]) add(G.handle, M.steel, s * 0.32, 0.72, -0.5);
  add(G.drum, M.steel, 0.05, 1.06, 0); add(G.grate, M.ember, 0.05, 1.0, 0.232); add(G.ring, M.ember, 0.05, 1.215, 0);
  add(G.pan, M.steel, 0.05, 1.245, 0); add(G.nuts, M.nut, 0.05, 1.225, 0).scale.y = 0.4;
  add(G.pipe, M.steel, -0.33, 1.25, -0.18);
  const sign = new THREE.Mesh(G.sign, cartSign()); sign.position.set(0, 0.62, 0.302); g.add(sign);
  for (let i = 0; i < 5; i++) add(G.cone, M.paper, 0.36 + (i % 2) * 0.07, 0.97, -0.17 + i * 0.07);
  return g;
}

function sellerBrain(p, dt) {
  const g = p.game, S = p.sell, pl = g.player;
  if (p.state === 'hands' || S.scared) {
    if (!S.fled) {
      S.fled = true;
      p.brain = null; p.persistent = false;
      p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = 10;
      if (g.speech) g.speech.say(p, 'aimed', { cd: 2, force: true });
    }
    return;
  }
  p.speed = 0; p.x = S.vx; p.z = S.vz;
  p.heading = p.vh = dampAngle(p.heading, S.h, 5, dt);
  if (S.giveT > 0) { S.giveT -= dt; p.anim = 'shake'; } else if (S.callT > 0) { S.callT -= dt; p.anim = 'hail'; } else p.anim = S.serving ? 'talk' : 'work';
}

// Customers: walk to their place in the queue, wait, buy, go.
function buyerBrain(q, dt) {
  const g = q.game, C = g.chestnuts, S = C.seller && C.seller.sell, b = q.buy;
  if (!S || S.fled || !b) { C.release(q); return; }
  b.t += dt;
  const i = C.queue.indexOf(q);
  if (i < 0 || b.t > 60) { C.release(q); return; }
  const tx = S.fx + Math.sin(S.h) * i * 0.8, tz = S.fz + Math.cos(S.h) * i * 0.8;
  const d = dist(q.x, q.z, tx, tz);
  if (d > 0.25 && !b.paid) {
    q.speed = 1.35; q.anim = 'walk';
    const want = Math.atan2(tx - q.x, tz - q.z);
    if (d < 2.5 && g.grid.clearPath(q.x, q.z, tx, tz, 0.3)) {
      q.heading = dampAngle(q.heading, want, 8, dt);
      const k = Math.min(1, 1.35 * dt / d);
      q.x += (tx - q.x) * k; q.z += (tz - q.z) * k; q.moved = true;
    } else {
      q.heading = dampAngle(q.heading, q.steerFree(want, true, 1.2), 8, dt);
      if (!q.move(dt, true)) q.heading = q.steerFree(q.heading + 1, true);
    }
    return;
  }
  q.speed = 0;
  q.heading = dampAngle(q.heading, S.h + Math.PI, 6, dt);
  q.anim = 'idle';
  if (i === 0 && !b.paid) {
    if (!S.serving) { S.serving = q; b.serveT = rand.range(3, 5); if (g.speech) C.near(S, 22) && g.speech.say(C.seller, 'chestnutServe', { cd: 5 }); }
    if (S.serving === q && (b.serveT -= dt) <= 0) {
      b.paid = true; S.serving = null; S.giveT = 0.9; b.goT = 0.9;
      C.sold++;
    }
  }
  if (b.paid) {
    q.anim = 'shake';
    if ((b.goT -= dt) <= 0) C.release(q, true);
  }
}

export class Chestnuts {
  constructor(game) {
    this.game = game;
    this.seller = null; this.cart = null;
    this.queue = [];
    this.cd = rand.range(15, 40);
    this.scanT = 0; this.smokeT = 0; this.callT = 6; this.crackT = 1;
    this.sold = 0;
  }

  season() {
    const g = this.game, d = g.sky.date, m = d ? d.getMonth() : 11, h = g.sky.time;
    return (m >= 9 || m <= 1) && h > 11 && h < 21.5 && WEATHER.rain < 0.5;
  }

  // A spot: a wide pavement or a square, the seller between the wall and
  // the cart, room for a queue in front.
  findSpot() {
    const g = this.game, pl = g.player, grid = g.grid;
    for (let k = 0; k < 50; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(30, 75);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      const t = grid.type(x, z);
      if (t !== T.OPEN && t !== T.PLAZA) continue;
      const db = grid.distB(x, z);
      if (db > 4 || db < 1.6) continue;
      let wall = null;
      for (let i = 0; i < 16; i++) {
        const b = (i / 16) * Math.PI * 2;
        if (grid.type(x + Math.sin(b) * (db + 0.5), z + Math.cos(b) * (db + 0.5)) === T.BUILD) { wall = b; break; }
      }
      if (wall === null) continue;
      const h = wall + Math.PI, sx = Math.sin(h), sz = Math.cos(h);
      let ok = !grid.blocked(x, z) && !grid.blocked(x - sx * 0.8, z - sz * 0.8);
      for (let j = 1; ok && j <= 4; j++) { const q = grid.type(x + sx * j, z + sz * j); if (q !== T.OPEN && q !== T.PLAZA) ok = false; }
      if (!ok || g.traffic.inView({ x, z }, r)) continue;
      const W = g.world;
      if (nearAny(W.benches, x, z, 3) || nearAny(W.trees, x, z, 1.6) || nearAny(W.lamps, x, z, 1.4) || nearAny(g.peds.doorsNear(pl.x, pl.z), x, z, 3) || nearAny(W.entranceDoors, x, z, 2.5) || nearAny(W.downpipes, x, z, 1.2) ||
        nearAny(g.buskers && g.buskers.list, x, z, 15) || nearAny(g.beggars && g.beggars.list, x, z, 10)) continue;
      return { x, z, h, vx: x - sx * 0.8, vz: z - sz * 0.8, fx: x + sx * 0.95, fz: z + sz * 0.95 };
    }
    return null;
  }

  spawn() {
    const g = this.game, s = this.findSpot();
    if (!s) return false;
    const o = { ...randomOutfit(), handbag: null, shopping: null, bag: null };
    o.hat = rand.pick([0x2a2a2a, 0x5a2020, 0x3a4a5a, 0x4a3a28]); o.sleeves = 'long'; o.legs = 'pants';
    o.jacket = rand.pick([0x2b2b2b, 0x3a3226, 0x26303c]); o.matchLook = true;
    const p = new Ped(g, s.vx, s.vz, { outfit: o, persistent: true, name: 'Marchand de marrons' });
    p.heading = p.vh = s.h; p.brain = sellerBrain;
    p.sell = { ...s, scared: false, fled: false, serving: null, giveT: 0, callT: 0 };
    const cart = buildCart();
    cart.position.set(s.x, 0, s.z); cart.rotation.y = s.h;
    g.scene.add(cart);
    g.peds.list.push(p);
    this.seller = p; this.cart = cart;
    return true;
  }

  near(S, r) { const pl = this.game.player; return Math.abs(S.x - pl.x) + Math.abs(S.z - pl.z) < r; }

  release(q, bought) {
    const i = this.queue.indexOf(q);
    if (i >= 0) this.queue.splice(i, 1);
    if (this.seller && this.seller.sell.serving === q) this.seller.sell.serving = null;
    if (q.brain === buyerBrain) {
      q.brain = null; q.buy = null;
      if (!q.dead && !q.rag && q.state !== 'flee') { q.state = 'wander'; if (bought) q.heading += rand.range(1.8, 2.6); }
    }
  }

  remove() {
    for (const q of this.queue.slice()) this.release(q);
    if (this.cart) { this.cart.removeFromParent(); this.cart = null; }
    const p = this.seller;
    if (p && !p.removed) { p.remove(); const i = this.game.peds.list.indexOf(p); if (i >= 0) this.game.peds.list.splice(i, 1); }
    this.seller = null;
  }

  reset() { this.remove(); this.cd = rand.range(15, 40); }

  scare(x, z) {
    const p = this.seller;
    if (!p || dist(p.sell.x, p.sell.z, x, z) > 40) return;
    p.sell.scared = true;
    for (const q of this.queue.slice()) { this.release(q); if (!q.dead) { q.state = 'flee'; q.threat = { x, z }; q.timer = rand.range(5, 9); } }
  }

  update(dt) {
    const g = this.game, pl = g.player, p = this.seller;
    if (!p) {
      if ((this.cd -= dt) <= 0) {
        this.cd = rand.range(50, 100);
        if (!g.interior && g.police.wanted === 0 && this.season() && !this.spawn()) this.cd = rand.range(8, 15);
      }
      return;
    }
    const S = p.sell, d = dist(S.x, S.z, pl.x, pl.z);
    // Gone past 170 m (or the evening is over and nobody is looking).
    if (d > 170 || (S.fled && dist(p.x, p.z, pl.x, pl.z) > 90 && d > 60) || p.removed || (!this.season() && d > 60)) { this.remove(); this.cd = rand.range(60, 140); return; }
    if (!S.fled && (p.dead || p.rag || p.fly || p.brain !== sellerBrain)) { this.scare(p.x, p.z); sellerBrain(p, dt); }
    else if (!S.fled && g.time - (g.weapons.lastShotT ?? -99) < 0.3 && d < 45) this.scare(pl.x, pl.z);
    // The queue: who left it, who joins.
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if (q.removed || q.dead || q.brain !== buyerBrain) { this.queue.splice(i, 1); if (S.serving === q) S.serving = null; }
    }
    if (!S.fled && (this.scanT -= dt) <= 0) { this.scanT = 1; this.recruit(S); }
    if (d > 70 || g.interior) return;
    // Embers breathing, smoke, a crackle, the cry.
    const fl = 1.9 + Math.sin(g.time * 7.3) * 0.25 + Math.sin(g.time * 2.1) * 0.35;
    CART_MATS.ember.emissiveIntensity = S.fled ? Math.max(0.6, CART_MATS.ember.emissiveIntensity - dt * 0.05) : fl;
    if ((this.smokeT -= dt) <= 0) {
      this.smokeT = rand.range(0.5, 0.9);
      const a = S.h, cx = S.x - Math.sin(a) * 0.18 - Math.cos(a) * 0.33, cz = S.z - Math.cos(a) * 0.18 + Math.sin(a) * 0.33;
      const wa = g.weather ? g.weather.windA || 0 : 0;
      g.effects.tyreCloud(cx, 1.65, cz, Math.cos(wa) * 0.35, Math.sin(wa) * 0.35, 0.12);
    }
    if (d < 12 && g.audio.ctx && (this.crackT -= dt) <= 0) { this.crackT = rand.range(0.25, 1.4); g.audio.noiseBurst(0.03, rand.range(2500, 4500), 0.05 * (1 - d / 12), 1.5, 'bandpass'); }
    if (!S.fled && d < 30 && (this.callT -= dt) <= 0) {
      this.callT = rand.range(9, 16);
      if (!S.serving && g.speech) { g.speech.say(p, 'chestnutCall', { cd: 8 }); S.callT = 1.2; }
    }
    // The player buys: E at the front of the cart.
    if (!S.fled && !p.dead && !pl.vehicle && !pl.dead && dist(S.fx, S.fz, pl.x, pl.z) < 1.5) {
      if (!g.hud.helpLocked) g.hud.help(pl.health >= 100 ? 'E : acheter des marrons chauds (3 €)' : 'E : acheter des marrons chauds (3 €, +15 santé)');
      if (g.input.hit('KeyE')) {
        if (g.money < 3) g.hud.toast('Pas assez d’argent.');
        else {
          g.addMoney(-3); S.giveT = 0.9;
          pl.health = Math.min(100, pl.health + 15);
          g.hud.toast('Un cornet de marrons chauds, brûlants. (+15 santé)');
          if (g.speech) g.speech.say(p, 'chestnutSell', { force: true });
          g.stats.chestnuts = (g.stats.chestnuts || 0) + 1;
        }
      }
    }
  }

  // Passers-by within 14 m join the queue now and then (3 at most).
  recruit(S) {
    const g = this.game;
    if (this.queue.length >= 3 || S.serving && this.queue.length >= 2) return;
    for (const q of g.peds.list) {
      if (q.dead || q.cop || q.inVehicle || q.persistent || q.brain || q.managed || q.state !== 'wander' || q.jogger) continue;
      if ((q.nutT || 0) > g.time) continue;
      const d = Math.abs(q.x - S.fx) + Math.abs(q.z - S.fz);
      if (d > 17) continue;
      q.nutT = g.time + 150;
      if (rand() > 0.3) continue;
      q.releaseActivity && q.releaseActivity();
      q.brain = buyerBrain; q.buy = { t: 0, paid: false, serveT: 0, goT: 0 };
      this.queue.push(q);
      return;
    }
  }
}

function nearAny(list, x, z, r) {
  if (!list) return false;
  for (const o of list) if (Math.abs(o.x - x) < r && Math.abs(o.z - z) < r) return true;
  return false;
}
