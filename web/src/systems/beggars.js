// People sleeping rough: here and there someone sits on a flattened
// cardboard box against a shop wall, a paper cup in front and a sign
// propped against it, and asks the passers-by for a coin; now and then
// one gives. E: give 2 €. Aim at them and they get up and run (the cup
// left behind); shots near, the same.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';

export const CARD_MAT = new THREE.MeshStandardMaterial({ color: 0x9c7a52, roughness: 0.95 });
export const CUP_MAT = new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.7 });
const CARD_GEO = new THREE.BoxGeometry(0.85, 0.025, 1.3);
const CUP_GEO = new THREE.CylinderGeometry(0.045, 0.034, 0.11, 10);
const SIGN_GEO = new THREE.PlaneGeometry(0.42, 0.3);
const BAG_GEO = (() => { const g = new THREE.CapsuleGeometry(0.16, 0.38, 3, 8); g.rotateZ(Math.PI / 2); return g; })();
export const BAG_MAT = new THREE.MeshStandardMaterial({ color: 0x2c3a4a, roughness: 0.9 });

// The signs: felt pen on cardboard (one texture, a few lines on it).
const LINES = [['J’AI FAIM', 'MERCI'], ['POUR MANGER', 'SVP MERCI'], ['SANS ABRI', 'BONNE JOURNÉE'], ['UN PEU D’AIDE', 'DIEU VOUS BÉNISSE']];
let SIGNS = null;
export function signMaterials() {
  if (SIGNS) return SIGNS;
  SIGNS = LINES.map((l) => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 184;
    const x = c.getContext('2d');
    x.fillStyle = '#b18c5e'; x.fillRect(0, 0, 256, 184);
    x.fillStyle = 'rgba(80,55,30,0.25)';
    for (let i = 0; i < 9; i++) x.fillRect(0, 10 + i * 20, 256, 2);
    x.fillStyle = '#1b1b1b'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = 'bold 34px "Comic Sans MS", "Marker Felt", cursive';
    x.save(); x.translate(128, 66); x.rotate(-0.04); x.fillText(l[0], 0, 0); x.restore();
    x.font = 'bold 26px "Comic Sans MS", "Marker Felt", cursive';
    x.save(); x.translate(128, 128); x.rotate(0.03); x.fillText(l[1], 0, 0); x.restore();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, side: THREE.DoubleSide });
  });
  return SIGNS;
}

function beggarBrain(p, dt) {
  const g = p.game, B = p.beg, pl = g.player;
  if (p.state === 'hands' || B.scared) {
    if (!B.fled) {
      B.fled = true;
      p.brain = null; p.persistent = false;
      p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = 10;
      if (B.cash > 3) { g.pickups.dropCash(B.cx, B.cz, B.cash); B.cash = 0; }
      if (g.speech) g.speech.say(p, 'aimed', { cd: 2, force: true });
    }
    return;
  }
  p.speed = 0;
  p.x = B.x; p.z = B.z;
  if (B.thankT > 0 && (B.thankT -= dt) <= 0 && g.speech) { g.speech.say(p, 'beggarThanks', { cd: 4 }); B.askT = 1.2; }
  p.heading = p.vh = dampAngle(p.heading, B.h + (B.askT > 0 ? B.turn : 0), 5, dt);
  p.anim = 'sitGround';
  if (B.askT > 0) B.askT -= dt;
  const k = p.h.askK || 0;
  p.h.askK = k + ((B.askT > 0 ? 1 : 0) - k) * Math.min(1, dt * 4);
}

export class Beggars {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.cd = rand.range(10, 30);
    this.scanT = 0;
  }

  // A spot: pavement against a building wall, out of sight.
  findSpot() {
    const g = this.game, pl = g.player, grid = g.grid;
    for (let k = 0; k < 60; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(25, 70);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      const t = grid.type(x, z);
      if (t !== T.OPEN && t !== T.PLAZA) continue;
      const db = grid.distB(x, z);
      if (db > 1.0 || db < 0.35) continue;
      let wall = null;
      for (let i = 0; i < 16; i++) {
        const b = (i / 16) * Math.PI * 2;
        if (grid.type(x + Math.sin(b) * (db + 0.5), z + Math.cos(b) * (db + 0.5)) === T.BUILD) { wall = b; break; }
      }
      if (wall === null) continue;
      let h = wall + Math.PI;
      // (sat 0.45 m off the wall: the visible one, which often stands
      // out from the grid's, found with rays)
      let sx = x + Math.sin(wall) * (db - 0.45), sz = z + Math.cos(wall) * (db - 0.45);
      // (room in front: pavement, not the road nor a wall)
      const f1 = grid.type(sx + Math.sin(h) * 1.3, sz + Math.cos(h) * 1.3), ft = grid.type(sx + Math.sin(h) * 2.2, sz + Math.cos(h) * 2.2);
      if ((f1 !== T.OPEN && f1 !== T.PLAZA) || ft === T.BUILD || ft === T.WATER || grid.blocked(sx, sz)) continue;
      if (g.traffic.inView({ x: sx, z: sz }, r)) continue;
      if (nearAny(g.world.benches, sx, sz, 2.5) || nearAny(g.peds.doorsNear(pl.x, pl.z), sx, sz, 1.6) || nearAny(g.buskers && g.buskers.list, sx, sz, 12)) continue;
      // (against the wall as it stands, which is often out from the
      // grid's: the slice's wall foot lines)
      const w = g.world.wallAt ? g.world.wallAt(sx, sz, 1.6) : null;
      if (w) {
        if (Math.cos(w.ry - h) < 0.7) continue;
        h = w.ry; sx = w.x + Math.sin(h) * 0.45; sz = w.z + Math.cos(h) * 0.45;
        const f2 = grid.type(sx + Math.sin(h) * 1.3, sz + Math.cos(h) * 1.3);
        if ((f2 !== T.OPEN && f2 !== T.PLAZA) || grid.blocked(sx, sz)) continue;
      }
      // (clear of the downpipes and the building doors)
      if (nearAny(g.world.downpipes, sx, sz, 0.95) || nearAny(g.world.entranceDoors, sx, sz, 1.5)) continue;
      return { x: sx, z: sz, h, cx: sx + Math.sin(h) * 0.75, cz: sz + Math.cos(h) * 0.75 };
    }
    return null;
  }

  spawn() {
    const g = this.game, s = this.findSpot();
    if (!s) return false;
    const o = { ...randomOutfit(), handbag: null, shopping: null };
    // (layers, dull colours, a beanie now and then)
    o.jacket = rand.pick([0x2f3a2c, 0x3b3226, 0x2a2d33, 0x4a3b2e]); o.legs = 'pants'; o.sleeves = 'long'; o.bottom = rand.pick([0x2b3340, 0x3a3a36, 0x45392c, 0x262a30]);
    if (rand() < 0.5) o.hat = rand.pick([0x2a2a2a, 0x5a2020, 0x3a4a5a]);
    o.matchLook = true;
    const p = new Ped(g, s.x, s.z, { outfit: o, persistent: true, name: 'Sans-abri' });
    p.heading = p.vh = s.h; p.brain = beggarBrain;
    const grp = new THREE.Group();
    const card = new THREE.Mesh(CARD_GEO, CARD_MAT);
    card.position.set(0, 0.013, 0.2); card.receiveShadow = true;
    const cup = new THREE.Mesh(CUP_GEO, CUP_MAT);
    cup.position.set(0.12, 0.055, 0.75);
    const sign = new THREE.Mesh(SIGN_GEO, rand.pick(signMaterials()));
    sign.position.set(-0.22, 0.17, 0.62); sign.rotation.x = -0.45;
    const bag = new THREE.Mesh(BAG_GEO, BAG_MAT);
    bag.position.set(rand() < 0.5 ? 0.62 : -0.62, 0.16, -0.05); bag.rotation.y = Math.PI / 2 + rand.range(-0.3, 0.3);
    grp.add(card, cup, sign, bag);
    grp.position.set(s.x, 0, s.z); grp.rotation.y = s.h;
    g.scene.add(grp);
    p.beg = { ...s, props: grp, cash: rand.int(2, 9), askT: 0, thankT: 0, turn: 0, scared: false, fled: false, youT: 0 };
    g.peds.list.push(p);
    this.list.push(p);
    return true;
  }

  remove(p) {
    p.beg.props.removeFromParent();
    if (!p.removed) { p.remove(); const i = this.game.peds.list.indexOf(p); if (i >= 0) this.game.peds.list.splice(i, 1); }
  }

  reset() { for (const p of this.list) this.remove(p); this.list = []; }

  update(dt) {
    const g = this.game, pl = g.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i], B = p.beg;
      const d = dist(B.x, B.z, pl.x, pl.z);
      if (p.removed || d > 170 || (B.fled && dist(p.x, p.z, pl.x, pl.z) > 90)) { this.remove(p); this.list.splice(i, 1); continue; }
      if (!B.fled && (p.dead || p.rag || p.fly || p.brain !== beggarBrain)) { B.scared = true; beggarBrain(p, dt); }
      else if (!B.fled && g.weapons.lastShotT !== undefined && g.time - g.weapons.lastShotT < 0.3 && d < 45) B.scared = true;
    }
    if ((this.cd -= dt) <= 0) {
      this.cd = rand.range(40, 80);
      const h = g.sky.time;
      let live = 0;
      for (const p of this.list) if (!p.beg.fled) live++;
      if (live < 1 && !g.interior && g.police.wanted === 0 && !(h > 2 && h < 6.5)) { if (!this.spawn()) this.cd = rand.range(6, 12); }
    }
    if ((this.scanT -= dt) <= 0) { this.scanT = 0.5; this.scan(); }
    // Giving: E by the cup.
    let near = null;
    for (const p of this.list) if (!p.beg.fled && !p.dead && dist(p.beg.cx, p.beg.cz, pl.x, pl.z) < 1.7) { near = p; break; }
    if (near && !pl.vehicle && !pl.dead) {
      if (!g.hud.helpLocked) g.hud.help('E : donner 2 €');
      if (g.input.take('KeyE') && g.money >= 2) {
        g.addMoney(-2); near.beg.cash += 2; near.beg.askT = 1.2; near.beg.turn = 0;
        if (g.audio.ctx) g.audio.tone(2400, 0.05, 0.04, 'triangle'); // (a coin in the cup)
        if (g.speech) g.speech.say(near, 'beggarThanks', { force: true });
        g.stats.tips = (g.stats.tips || 0) + 2;
      }
    }
  }

  // Passers-by asked, now and then one gives; the player asked too.
  scan() {
    const g = this.game, pl = g.player;
    for (const p of this.list) {
      const B = p.beg;
      if (B.fled || p.dead) continue;
      if (B.askT > 0) continue;
      const dp = dist(B.x, B.z, pl.x, pl.z);
      if (dp < 3.2 && !pl.vehicle && g.time > B.youT) {
        B.youT = g.time + 40; B.askT = 2.2; B.turn = 0;
        if (g.speech) g.speech.say(p, 'beggarAsk', { force: true });
        continue;
      }
      if (dp > 40) continue;
      for (const q of g.peds.list) {
        if (q === p || q.dead || q.cop || q.inVehicle || q.persistent || q.brain || q.managed || q.state !== 'wander') continue;
        const d = dist(q.x, q.z, B.x, B.z);
        if (d > 3.2 || (q.begT || 0) > g.time) continue;
        q.begT = g.time + 120;
        if (rand() < 0.45) continue;
        B.askT = 1.8;
        // (turned a little toward them)
        B.turn = Math.max(-0.6, Math.min(0.6, Math.atan2(q.x - B.x, q.z - B.z) - B.h));
        if (g.speech && dp < 25) g.speech.say(p, 'beggarAsk', { cd: 6 });
        if (rand() < 0.14) {
          // A coin: stops, bends to the cup.
          q.releaseActivity && q.releaseActivity();
          q.state = 'watch'; q.faceP = p; q.timer = rand.range(2, 3.5); q.speed = 0;
          B.cash += rand.int(1, 2);
          if (dp < 20) B.thankT = 1.5;
        }
        break;
      }
    }
  }

  // Shots near: they run.
  scare(x, z) { for (const p of this.list) if (dist(p.x, p.z, x, z) < 40) p.beg.scared = true; }
}

function nearAny(list, x, z, r) {
  if (!list) return false;
  for (const o of list) if (Math.abs(o.x - x) < r && Math.abs(o.z - z) < r) return true;
  return false;
}
