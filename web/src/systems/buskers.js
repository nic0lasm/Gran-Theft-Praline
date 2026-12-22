// Street musicians: now and then, on a pavement or a square near the
// player, someone plays the guitar with its case open in front. The music
// carries a little way (plucked strings, chords going round), passers-by
// stop to listen and drop a coin, the player can give (E) or take the case
// at gunpoint. A busker who hears shots runs off and leaves the case.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';
import { WEATHER } from './weather.js';

// Am, F, C, G: string pitches (Hz) of each chord, low to high.
const CHORDS = [
  [110, 164.8, 220, 261.6, 329.6],
  [87.3, 130.8, 174.6, 220, 261.6],
  [130.8, 164.8, 196, 261.6, 329.6],
  [98, 123.5, 146.8, 196, 246.9],
];
const PATTERN = [0, 2, 3, 4, 0, 3, 4, 2];
const CASE_GEO = (() => {
  const g = new THREE.BoxGeometry(0.42, 0.06, 1.0);
  g.translate(0, 0.03, 0);
  return g;
})();
const CASE_MAT = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.7 });
const LINING_MAT = new THREE.MeshStandardMaterial({ color: 0x6a1820, roughness: 0.95 });

function buskBrain(p, dt) {
  const g = p.game, B = p.busk, pl = g.player;
  // Threatened or frightened: the guitar stops, the case stays.
  if (p.state === 'hands' || B.scared) {
    if (!B.fled) {
      B.fled = true; B.playing = false;
      p.brain = null; p.persistent = false;
      p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = 10;
      if (B.cash > 0) { g.pickups.dropCash(B.cx, B.cz, B.cash); B.cash = 0; }
      if (g.speech) g.speech.say(p, 'aimed', { cd: 2, force: true });
    }
    return;
  }
  p.speed = 0;
  p.heading = dampAngle(p.heading, B.h, 6, dt);
  p.x = B.x; p.z = B.z;
  p.anim = 'guitar';
}

export class Buskers {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.cd = 8;
    this.beat = 0; this.step = 0;
  }

  // A spot: pavement or square, back to a wall, room in front.
  findSpot() {
    const g = this.game, pl = g.player, grid = g.grid;
    for (let k = 0; k < 60; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(28, 70);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      const t = grid.type(x, z);
      if (t !== T.OPEN && t !== T.PLAZA) continue;
      const db = grid.distB(x, z);
      if (db > 2.2 || db < 0.7) continue;
      // facing away from the nearest wall
      let best = null;
      for (let i = 0; i < 16; i++) {
        const b = (i / 16) * Math.PI * 2;
        if (grid.type(x + Math.sin(b) * (db + 0.6), z + Math.cos(b) * (db + 0.6)) === T.BUILD) { best = b; break; }
      }
      if (best === null) continue;
      const h = best + Math.PI, cx = x + Math.sin(h) * 1.1, cz = z + Math.cos(h) * 1.1;
      const ct = grid.type(cx, cz), ft = grid.type(x + Math.sin(h) * 3, z + Math.cos(h) * 3);
      if ((ct !== T.OPEN && ct !== T.PLAZA) || ft === T.BUILD || ft === T.WATER) continue;
      if (nearAny(g.world.benches, x, z, 3.2) || nearAny(g.world.trees, x, z, 1.4) || nearAny(g.world.lamps, x, z, 1.1)) continue;
      return { x, z, h, cx, cz };
    }
    return null;
  }

  spawn() {
    const g = this.game, s = this.findSpot();
    if (!s) return;
    const o = { ...randomOutfit(), handbag: null, shopping: null, bag: null };
    const p = new Ped(g, s.x, s.z, { outfit: o, persistent: true, name: 'Musicien' });
    p.heading = s.h; p.brain = buskBrain;
    p.h.addCarry('guitar', rand.pick([0xa8682a, 0x6a3a1a, 0x2a1a12, 0xc08040]));
    // The open case in front, its red lining, a few coins.
    const grp = new THREE.Group();
    const shell = new THREE.Mesh(CASE_GEO, CASE_MAT), lin = new THREE.Mesh(CASE_GEO, LINING_MAT);
    lin.scale.set(0.86, 0.4, 0.9); lin.position.y = 0.04;
    shell.receiveShadow = true;
    grp.add(shell, lin);
    grp.position.set(s.cx, 0, s.cz); grp.rotation.y = s.h + Math.PI / 2;
    g.scene.add(grp);
    p.busk = { ...s, case: grp, cash: rand.int(6, 40), playing: true, scared: false, fled: false };
    g.peds.list.push(p);
    this.list.push(p);
  }

  remove(p) {
    this.game.scene.remove(p.busk.case);
    if (!p.removed) { p.remove(); const i = this.game.peds.list.indexOf(p); if (i >= 0) this.game.peds.list.splice(i, 1); }
  }

  reset() { for (const p of this.list) this.remove(p); this.list = []; }

  // Shots near: every busker within 40 m stops and runs.
  scare(x, z) { for (const p of this.list) if (dist(p.x, p.z, x, z) < 40) p.busk.scared = true; }

  update(dt) {
    const g = this.game, pl = g.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i], B = p.busk;
      const far = Math.abs(B.x - pl.x) + Math.abs(B.z - pl.z) > 200;
      if (p.removed || far || (B.fled && Math.abs(p.x - pl.x) + Math.abs(p.z - pl.z) > 90) || (p.dead && far)) {
        this.remove(p); this.list.splice(i, 1);
      } else if (p.dead || (p.rag && !B.fled)) { B.scared = true; buskBrain(p, dt); }
    }
    if ((this.cd -= dt) <= 0) {
      this.cd = rand.range(20, 40);
      let live = 0;
      for (const p of this.list) if (!p.busk.fled) live++;
      if (!live && !g.interior && WEATHER_OK(g) && g.police.wanted === 0) this.spawn();
    }
    // The music of the nearest one playing.
    let best = null, bd = 32;
    for (const p of this.list) { if (!p.busk.playing || p.dead) continue; const d = dist(p.x, p.z, pl.x, pl.z); if (d < bd) { bd = d; best = p; } }
    if (best && !g.interior) this.play(best, bd, dt);
    if (best) this.crowd(best, dt);
    // Giving: E at the case.
    let near = null;
    for (const p of this.list) if (p.busk.playing && !p.dead && dist(p.busk.cx, p.busk.cz, pl.x, pl.z) < 1.6) { near = p; break; }
    if (near && !pl.vehicle && !pl.dead) {
      if (!g.hud.helpLocked) g.hud.help('E : donner 5 € au musicien');
      if (g.input.take('KeyE') && g.money >= 5) {
        g.addMoney(-5); near.busk.cash += 5;
        if (g.speech) g.speech.say(near, 'buskThanks', { force: true });
        g.stats.tips = (g.stats.tips || 0) + 5;
      }
    }
  }

  // Strums: a chord every bar, picked over four beats.
  play(p, d, dt) {
    const g = this.game, pl = g.player, A = g.audio;
    if (!A.ctx || !A.pluck) return;
    this.beat -= dt;
    if (this.beat > 0) return;
    this.beat += 0.36;
    if (this.beat < -0.2) this.beat = 0.36;
    const ch = CHORDS[Math.floor(this.step / 8) % 4], k = this.step % 8;
    this.step++;
    const vol = 0.22 * Math.max(0, 1 - d / 32) ** 1.5;
    if (vol < 0.004) return;
    const yaw = g.cam ? g.cam.yaw : 0, dx = p.x - pl.x, dz = p.z - pl.z;
    const pan = d > 1 ? (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d * 0.7 : 0;
    if (k === 0 || k === 4) {
      // a strum down the strings
      for (let i = 0; i < ch.length; i++) A.pluck(ch[i], vol * (i ? 0.8 : 1), i * 0.012, pan);
    } else {
      A.pluck(ch[PATTERN[k]] * (k === 6 ? 2 : 1), vol * 0.75, 0, pan);
    }
  }

  // Passers-by stop to listen now and then, and some drop a coin.
  crowd(p, dt) {
    const g = this.game;
    if ((this.crowdT = (this.crowdT || 0) - dt) > 0) return;
    this.crowdT = 1;
    for (const q of g.peds.list) {
      if (q === p || q.dead || q.cop || q.inVehicle || q.persistent || q.brain || q.managed || q.state !== 'wander') continue;
      const d = dist(q.x, q.z, p.x, p.z);
      if (d > 9 || d < 2 || (q.buskT || 0) > g.time) continue;
      q.buskT = g.time + 90;
      if (rand() < 0.65) continue;
      q.releaseActivity();
      q.state = 'watch'; q.faceP = p; q.timer = rand.range(5, 14); q.speed = 0;
      if (rand() < 0.4) p.busk.cash += rand.int(1, 3);
    }
  }
}

function nearAny(list, x, z, r) {
  if (!list) return false;
  for (const o of list) if (Math.abs(o.x - x) < r && Math.abs(o.z - z) < r) return true;
  return false;
}

function WEATHER_OK(g) { return WEATHER.rain < 0.2 && g.sky.time > 9 && g.sky.time < 22; }
