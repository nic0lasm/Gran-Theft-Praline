// Car meets and urban rodeos (« le rasso »), as in GTA 6's car meets: on
// the nights of Lyon, from 22 h to 3 h 30, a crowd gathers on a big open
// ground of the city with its prepared cars: place Bellecour's gravel, the
// paved berges du Rhône below the universities, the lawns of the quai
// Victor-Augagneur (one place a night, Sami says which by text and on the
// phone). Cars parked in two arcs round a ring, nose in, neon under the sills, boots
// open on the sound systems; their owners by them, the crowd round the
// ring, phones up. One after the other a driver takes his car into the
// ring: donuts in his smoke, a burnout on the spot, figures of eight, a
// motorbike wheeling round on its back wheel; the crowd shouts, hoots,
// films.
//
// The player's turn: into the ring at the wheel, and whatever he does in
// it is scored the way the crowd sees it: a drift (the car's slip angle
// times its speed), a burnout, a donut, a wheelie, chained into a combo
// (×1 to ×5) that a blow breaks. A show banks its points as respect (his
// standing at the meets). The horn in the ring enters the contest of
// Nordine, the organiser: 100 € in, a minute, the three best scores of the
// night to beat, the pot to the winner.
//
// The noise and the crowd draw the police: the longer it lasts, the more
// the ring smokes, the sooner the BAC comes, sirens on. A lookout shouts,
// the crowd runs, the cars leave every way; caught at the wheel in the
// ring, the player is wanted (« Rodéo urbain »). Shots or a crime nearby
// scatter it too. The meet is over for the night.
//
// Meet people are Peds with meetBrain (persistent); meet cars are mission
// cars (traffic leaves them), the one in the ring moved by this file
// (v.parkMove: traffic, carDynamics and plunge leave it alone, as for the
// cars parking, systems/parking.js).

import * as THREE from 'three';
import { Ped } from './peds.js';
import { Driver } from './traffic.js';
import { Vehicle, fitsAt } from '../entities/vehicle.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T } from '../world/grid.js';
import { makeRng, dist, dampAngle, clamp, wrapAngle, formatMoney } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0x5a7c0e);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const fmtRep = (r) => r.toFixed(1).replace('.', ',');

// The grounds: open, flat, a disc of 26 m clear of walls, trees and posts
// (found by a scan of the town's grid) and off the stunt ramps' lines
// (stunts.js), in the game's frame.
export const MEET_SPOTS = [
  { id: 'bellecour', nm: 'place Bellecour', x: -276, z: 506 }, // (west of the heli pad, heli.js)
  { id: 'universites', nm: 'les berges du Rhône, au pied des universités', x: 265, z: 855 },
  { id: 'augagneur', nm: 'les berges du Rhône, quai Victor-Augagneur', x: 472, z: 175 },
];
const OPEN_H = 22, CLOSE_H = 3.5; // the hours of a meet
const BUILD_R = 240, DROP_R = 330; // built within, taken down beyond (m)
const ARENA = 14.5; // the ring kept clear for the show
const RING = 19.5; // where the cars park round it, in two arcs
const GAP = 4.7; // between two cars side by side
const CROWD_R = 16.5; // where the crowd stands
const ENTRY = 100, POT_BONUS = 400;
const CONTEST_T = 60;
const COMBO_T = 2.5, CHAIN_GAP = 1.4;
const NEON = [0x2bd9ff, 0xff2bd0, 0x7a3cff, 0x34ff6a, 0xff3b2b, 0xffffff];
const PAINTS = [0xd8ff2a, 0xff6a00, 0x141416, 0x1b1b1f, 0xf2f2f0, 0x6b23c8, 0x1844d8, 0xc0121e, 0x15a37a, 0x9aa1a8, 0xffc21a, 0x2a2d33];
const CREW = ['Yanis', 'Kevin', 'Lina', 'Bilal', 'Mehdi', 'Sofiane', 'Jess', 'Rayan', 'Inès', 'Théo', 'Samy', 'Nolan'];
const SKINS = [0xe0ac87, 0xc88664, 0x8d5a3b, 0xf1c9a5, 0x6b4430, 0xd8a080];

// ---- Look -------------------------------------------------------------------
// A soft round glow for the neons under the cars, and the old rubber of
// past nights burnt into the ground of the ring.
let GLOW = null, RUBBER = null;
function glowTex() {
  if (GLOW) return GLOW;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  GLOW = new THREE.CanvasTexture(c);
  return GLOW;
}
function rubberTex() {
  if (RUBBER) return RUBBER;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d'), r = makeRng(0x7b1e);
  x.lineCap = 'round';
  // donuts: pairs of dark circles a car's track apart, some overlapping
  for (let k = 0; k < 26; k++) {
    const cx = 256 + (r() - 0.5) * 300, cy = 256 + (r() - 0.5) * 300, rad = 30 + r() * 50, a0 = r() * 6.3, a1 = a0 + 2 + r() * 5;
    for (const off of [0, 11]) {
      x.strokeStyle = `rgba(14,14,14,${0.16 + r() * 0.22})`; x.lineWidth = 5 + r() * 4;
      x.beginPath(); x.arc(cx, cy, rad + off, a0, a1); x.stroke();
    }
  }
  // drift arcs across
  for (let k = 0; k < 12; k++) {
    const sx = r() * 512, sy = r() * 512, ex = r() * 512, ey = r() * 512;
    x.strokeStyle = `rgba(14,14,14,${0.1 + r() * 0.16})`; x.lineWidth = 6;
    x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(256 + (r() - 0.5) * 200, 256 + (r() - 0.5) * 200, ex, ey); x.stroke();
  }
  // faded towards the edge
  x.globalCompositeOperation = 'destination-in';
  const gr = x.createRadialGradient(256, 256, 120, 256, 256, 256);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 512, 512);
  RUBBER = new THREE.CanvasTexture(c);
  RUBBER.colorSpace = THREE.SRGBColorSpace;
  return RUBBER;
}

// The neon under a car: a bright strip shape and its soft pool round it.
function neonUnder(v, color) {
  const grp = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, map: glowTex(), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(v.def.wid + 2.2, v.def.len + 2.0).rotateX(-Math.PI / 2), mat);
  pool.position.y = 0.025; pool.renderOrder = 2;
  const tube = new THREE.Mesh(new THREE.BoxGeometry(v.def.wid * 0.86, 0.02, v.def.len * 0.8), new THREE.MeshBasicMaterial({ color }));
  tube.position.y = 0.16;
  grp.add(pool, tube);
  grp.userData.noBatch = true;
  return grp;
}

// ---- The meet's people ------------------------------------------------------------
// At their post facing the ring (or their car), as the meet's mood says:
// talking, smoking, filming the ring when it smokes; out of the way of a
// car coming at them.
function meetBrain(p, dt) {
  const m = p.meet, M = m.M, g = p.game;
  p.speed = 0;
  // A car on them: a jump aside.
  const pv = g.player.vehicle;
  for (const v of [pv, M.show && M.show.c.v]) {
    if (!v || v.dead || v.removed) continue;
    const dx = p.x - v.x, dz = p.z - v.z, d = Math.hypot(dx, dz);
    if (d > 6 || v.speed < 4) continue;
    if (dx * v.vx + dz * v.vz <= 0) continue;
    if (!p.shove) { const k = 3.2 / Math.max(0.5, d); p.shove = { x: dx * k, z: dz * k }; }
    if (g.speech && rnd() < 0.4) g.speech.say(p, 'meetDodge', { cd: 4 });
  }
  // Back to the post if pushed off it.
  const dp = dist(p.x, p.z, m.x, m.z);
  if (dp > 0.7 && !p.shove) {
    const want = Math.atan2(m.x - p.x, m.z - p.z);
    p.heading = dampAngle(p.heading, want, 7, dt);
    p.speed = 1.2; p.anim = 'walk';
    if (!p.move(dt, true)) { p.x = m.x; p.z = m.z; }
    return;
  }
  // Where to look: the car in the ring, else the ring or the own car.
  const sh = M.show && M.show.c.v, act = M.playerIn ? pv : sh && M.show.ph !== 'back' ? sh : null;
  const fx = act ? act.x : m.fx, fz = act ? act.z : m.fz;
  p.heading = dampAngle(p.heading, Math.atan2(fx - p.x, fz - p.z), 4, dt);
  const hot = act && M.hype > 22;
  p.anim = hot ? (m.film ? 'photo' : 'talk') : m.anim;
  if (hot && rnd() < dt * 0.05 * (M.hype / 40) && g.speech) g.speech.say(p, 'meetCheer', { cd: 6, gap: 0.4 });
}

export class CarMeet {
  constructor(game) {
    this.game = game;
    this.M = null;
    this.rep = 0; this.best = 0; this.wins = 0; this.told = ''; this.doneNight = '';
    this.scanT = 0;
    this.el = null;
  }

  // ---- Save ------------------------------------------------------------------
  load(d) {
    this.reset();
    this.rep = (d && d.rep) || 0;
    this.best = (d && d.best) || 0;
    this.wins = (d && d.wins) || 0;
    this.told = (d && d.told) || '';
    this.doneNight = (d && d.done) || '';
  }

  store() { return { rep: Math.round(this.rep * 100) / 100, best: this.best, wins: this.wins, told: this.told, done: this.doneNight }; }

  newGame() { this.load(null); }

  reset() {
    if (this.M) this.takeDown(true);
    this.M = null;
    this.hideScore();
  }

  // ---- The night ---------------------------------------------------------------
  // The evening a night belongs to (after midnight: the day before).
  nightOf() {
    const s = this.game.sky, d = new Date(s.date);
    if (s.time < 12) d.setDate(d.getDate() - 1);
    return d;
  }

  nightKey() { const d = this.nightOf(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }

  open() { const h = this.game.sky.time; return h >= OPEN_H || h < CLOSE_H; }

  spot() {
    const d = this.nightOf(), n = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
    const s = MEET_SPOTS[((n % 3) + 3) % 3];
    // (the evenings of the Fête des Lumières the Presqu'île is closed to
    // cars: world/fetePerimeter.js)
    if (s.id === 'bellecour' && d.getMonth() === 11 && d.getDate() >= 5 && d.getDate() <= 8) return MEET_SPOTS[1];
    return s;
  }

  // Friday and Saturday nights: more cars, more people.
  big() { const wd = (this.nightOf().getDay() + 6) % 7; return wd === 4 || wd === 5; }

  level() { return Math.floor(this.rep); }

  update(dt) {
    const g = this.game, pl = g.player;
    if (g.interior) { if (this.M) this.hideScore(); return; }
    // Sami's text, once a night, from 21 h.
    const h = g.sky.time;
    if ((h >= 21 || h < CLOSE_H) && this.told !== this.nightKey() && !pl.dead && g.police.wanted === 0 && !(g.missions && g.missions.active) && !(g.custody && g.custody.C)) {
      this.told = this.nightKey();
      const s = this.spot();
      g.phone.text('Sami, Garage Gerland', `Rasso ce soir à partir de 22 h, ${s.nm}. Ramène une belle caisse, il y aura du monde${this.big() ? ' (c’est le week-end : tout Lyon sera là)' : ''}. Fais pas le fou avant que Nordine donne le top.`,
        { label: 'Itinéraire vers le rasso', act: () => this.route() });
    }
    const M = this.M;
    if (!M) {
      if ((this.scanT -= dt) > 0) return;
      this.scanT = 1;
      if (!this.open() || this.doneNight === this.nightKey()) return;
      const s = this.spot();
      if (dist(pl.x, pl.z, s.x, s.z) < BUILD_R) this.build(s);
      return;
    }
    M.T += dt;
    const d = dist(pl.x, pl.z, M.s.x, M.s.z);
    if (d > DROP_R) { this.takeDown(false); return; }
    if (M.q.length) { M.q.shift()(); return; } // (built a car or two people a frame)
    // Closing time: they leave on their own.
    if (!this.open() && !M.leaving) this.leaveAll(false);
    this.updatePlayer(dt);
    if (M.show) this.stepShow(M.show, dt);
    else if (!M.leaving && !M.playerIn && (M.nextShow -= dt) <= 0) this.startShow();
    this.updateCars(dt);
    // The mood: the crowd's hype dies away, the heat for the police rises.
    M.hype = Math.max(0, M.hype - dt * 3.5);
    if (!M.leaving) {
      M.heat += dt * (0.3 + M.hype * 0.012);
      if (M.heat >= 100) this.raid();
    }
    if (M.raid) this.stepRaid(M.raid, dt);
    // The organiser greets him, once.
    if (!M.greeted && M.boss && !M.boss.dead && dist(pl.x, pl.z, M.boss.x, M.boss.z) < 11 && !M.leaving) {
      M.greeted = true;
      g.hud.toast(`Nordine : « Bienvenue au rasso${this.level() ? `, ${['', 'le nouveau', 'frérot', 'le boss', 'la légende'][Math.min(4, this.level())]}` : ''}. Si t’as une caisse, entre dans le cercle et envoie. Klaxonne dedans pour le concours : ${formatMoney(ENTRY)} l’entrée. »`);
    }
    // Hoots and shouts when it smokes.
    if (M.hype > 45 && rnd() < dt * 0.5) {
      const c = pick(M.cars);
      if (c && !c.v.removed && !c.v.dead && c !== (M.show && M.show.c)) g.audio.horn(c.v.x, c.v.z);
    }
    if (M.hype > 30 && rnd() < dt * 0.6) {
      const p = pick(M.people);
      if (p && !p.dead && !p.removed && p.meet) g.audio.vocal(rnd() < 0.5 ? 'hey' : 'laugh', !!p.outfit.female, p.x, p.z, 0.7, p);
    }
  }

  // ---- Building and taking down ----------------------------------------------
  build(s) {
    const g = this.game;
    const M = this.M = {
      s, T: 0, q: [], cars: [], people: [], raidCars: [], show: null, nextShow: 6, hype: 0, heat: 0,
      raid: null, leaving: false, playerIn: false, greeted: false, boss: null, deco: [], ses: null, contest: null,
      scores: this.nightScores(),
    };
    // The ring's old rubber.
    const rub = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2.3, ARENA * 2.3).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: rubberTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    rub.position.set(s.x, 0.02, s.z); rub.rotation.y = rnd() * 6.28; rub.renderOrder = 1; rub.userData.noBatch = true;
    g.scene.add(rub); M.deco.push(rub);
    // Two arcs of cars side by side, facing each other across the ring;
    // the crowd on the open sides between them.
    const n = this.big() ? 16 : 13, da = GAP / RING;
    const a0 = rnd() * Math.PI * 2;
    M.arcs = [];
    for (let k = 0; k < 2; k++) {
      const m = k ? n - (n >> 1) : n >> 1, mid = a0 + k * Math.PI;
      M.arcs.push({ a: mid, half: (m * da) / 2 + 0.2 });
      for (let i = 0; i < m; i++) {
        const a = mid + (i - (m - 1) / 2) * da, idx = k * (n >> 1) + i;
        M.q.push(() => this.addCar(M, a, idx));
      }
    }
    const crowd = this.big() ? 26 : 18;
    for (let i = 0; i < crowd; i += 2) M.q.push(() => { this.addFan(M); this.addFan(M); });
    M.q.push(() => { if (g.speech && M.boss) g.speech.say(M.boss, 'meetOpen', { cd: 3 }); });
  }

  // A prepared car parked nose in at the edge (a third backed in, boot open
  // on the sound system), its owner standing by it.
  addCar(M, a, i) {
    const g = this.game, s = M.s, grid = g.grid;
    const moto = i % 5 === 3;
    const type = moto ? 'moto' : pick(['sportive', 'sportive', 'sportive', 'berline', 'citadine', 'citadine']);
    let x = 0, z = 0, hd = 0, ok = false;
    const back = !moto && rnd() < 0.33;
    for (let k = 0; k < 8 && !ok; k++) {
      const r = RING + (k % 4) * 0.9 - 0.6, aa = a + (k >> 2) * 0.05;
      x = s.x + Math.sin(aa) * r; z = s.z + Math.cos(aa) * r;
      hd = Math.atan2(s.x - x, s.z - z) + (back ? Math.PI : 0);
      ok = fitsAt(type, x, z, hd, grid) && !g.vehicles.some((o) => Math.abs(o.x - x) < 4.5 && Math.abs(o.z - z) < 4.5);
    }
    if (!ok) return;
    const v = new Vehicle(type, x, z, hd, pick(PAINTS));
    v.mission = true; v.meet = true; v.parked = true;
    // (headlights left on, into the ring, on most of them)
    v.lightsOn = !moto && rnd() < 0.75;
    // (lowered and quicker: the cars of a meet)
    v.tune = { top: 1.06, acc: 1.12, brake: 1.05 };
    g.addVehicle(v);
    let neon = null;
    if (!moto && rnd() < 0.6) { neon = neonUnder(v, pick(NEON)); v.mesh.add(neon); }
    const c = { v, a, slot: { x, z, h: hd }, neon, back, owner: null, done: false, name: CREW[i % CREW.length] };
    if (back) { const b = v.boot; if (b) { b.hold = b.max; b.holdT = 1e9; v.doorBusy = true; } }
    else if (!moto && rnd() < 0.3) { const hb = v.hood; if (hb) { hb.hold = hb.max; hb.holdT = 1e9; v.doorBusy = true; } }
    M.cars.push(c);
    // The owner by the driver's door, a step out.
    const rx = Math.cos(hd), rz = -Math.sin(hd);
    const ox = x + rx * (v.halfW + 0.9), oz = z + rz * (v.halfW + 0.9);
    const p = this.person(M, grid.blocked(ox, oz) ? x - rx * (v.halfW + 0.9) : ox, grid.blocked(ox, oz) ? z - rz * (v.halfW + 0.9) : oz, s.x, s.z);
    p.name = c.name;
    c.owner = p;
    // The organiser: the first car's owner, his music out of the open boot.
    if (!M.boss) {
      M.boss = p; p.speaker = 'Nordine'; p.name = 'Nordine'; c.name = 'Nordine';
      p.meet.anim = 'talk';
      M.bossCar = c;
    }
  }

  addFan(M) {
    const g = this.game, s = M.s, grid = g.grid;
    for (let k = 0; k < 16; k++) {
      // (mostly on the open sides, between the two arcs of cars)
      const side = rnd() < 0.8, A = M.arcs[rnd() < 0.5 ? 0 : 1];
      const a = side ? A.a + Math.PI / 2 * (rnd() < 0.5 ? 1 : -1) + (rnd() - 0.5) * 1.3 : A.a + (rnd() - 0.5) * A.half * 2;
      const r = side ? CROWD_R + rnd() * 4 : RING + 3.4 + rnd() * 1.5;
      const x = s.x + Math.sin(a) * r, z = s.z + Math.cos(a) * r;
      if (grid.blocked(x, z)) continue;
      if (M.cars.some((c) => Math.abs(c.v.x - x) < 3.2 && Math.abs(c.v.z - z) < 3.2)) continue;
      if (M.people.some((p) => Math.abs(p.x - x) < 0.8 && Math.abs(p.z - z) < 0.8)) continue;
      this.person(M, x, z, s.x, s.z);
      return;
    }
  }

  person(M, x, z, fx, fz) {
    const g = this.game;
    const outfit = randomOutfit();
    outfit.skin = pick(SKINS);
    // (the meet's look: hoods, caps, dark tracksuits, a few bright jackets)
    if (rnd() < 0.55) { outfit.top = pick([0x15161a, 0x1d2230, 0x2a2a2e, 0xe8e8e8, 0x8a1c1c]); outfit.bottom = pick([0x111114, 0x20232a, 0x2b2b30]); outfit.legs = 'pants'; }
    if (rnd() < 0.35) outfit.hood = true;
    const p = new Ped(g, x, z, { persistent: true, outfit, name: 'Au rasso' });
    p.brain = meetBrain;
    p.heading = Math.atan2(fx - x, fz - z);
    p.meet = { M, x, z, fx, fz, anim: pick(['idle', 'idle', 'talk', 'smoke', 'phone']), film: rnd() < 0.55 };
    p.anim = p.meet.anim;
    p.pockets = { cash: rnd.int(10, 90), wpn: null, rounds: 0, armor: 0, stock: 0, tickets: 0, heal: 0, knife: false, things: ['un téléphone', 'des clés de voiture'] };
    g.peds.list.push(p);
    M.people.push(p);
    return p;
  }

  // Gone at once (far away, a new game): every car and person of the meet,
  // but the car he is in or left.
  takeDown(all) {
    const g = this.game, M = this.M, pl = g.player;
    if (!M) return;
    this.endSession(true);
    if (g.streetRadio && g.streetRadio.meetCar) g.streetRadio.stop();
    for (const p of M.people) this.dropPed(p);
    for (const c of M.cars) this.dropCar(c.v, all);
    for (const r of M.raidCars) { this.dropPed(r.p); this.dropCar(r.v, all); }
    for (const o of M.deco) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); }
    this.M = null;
    this.hideScore();
    g.hud.timer(null);
    void pl;
  }

  dropPed(p) {
    const g = this.game;
    if (!p || p.removed) return;
    // (one that has run off as a plain passer-by stays to the crowd's care)
    if (!p.meet && !p.inVehicle) return;
    if (p.inVehicle && p.inVehicle === g.player.vehicle) return;
    p.remove();
    const i = g.peds.list.indexOf(p);
    if (i >= 0) g.peds.list.splice(i, 1);
  }

  dropCar(v, all) {
    const g = this.game, pl = g.player;
    if (!v || v.removed) return;
    if (!all && (v === pl.vehicle || v === pl.lastVehicle)) { v.mission = false; v.meet = false; v.parkMove = false; return; }
    if (v.driver && v.driver !== 'player') this.dropPed(v.driver);
    if (v === pl.vehicle) return;
    g.removeVehicle(v);
  }

  // ---- The drivers' shows ----------------------------------------------------------
  startShow() {
    const g = this.game, M = this.M;
    const free = M.cars.filter((c) => !c.done && !c.v.dead && !c.v.removed && c.v !== g.player.vehicle && c.v !== g.player.lastVehicle && c.owner && !c.owner.dead && !c.owner.removed && c.owner.meet && dist(c.owner.x, c.owner.z, c.v.x, c.v.z) < 4);
    if (!free.length) { M.nextShow = 20; return; }
    const c = pick(free);
    const v = c.v, p = c.owner;
    c.done = rnd() < 0.5; // (some go twice)
    // In: the door, the seat, the engine.
    p.brain = null; p.meet = null;
    p.inVehicle = v; v.driver = p; p.sync();
    v.parked = false;
    const b = v.boot, hd = v.hood;
    if (b && b.holdT > 1e8) { b.holdT = 0.1; }
    if (hd && hd.holdT > 1e8) { hd.holdT = 0.1; }
    if (g.audio.door) g.audio.door(v.x, v.z);
    const dyn = g.bodies && g.bodies.dyn;
    if (v.dyn && dyn) dyn.demote(v);
    v.parkMove = true; v.ai = null;
    const kind = v.def.moto ? 'wheelie' : pick(['donuts', 'donuts', 'burnout', 'eight']);
    M.show = { c, p, kind, ph: 'out', T: 0, th: 0, dir: rnd() < 0.5 ? 1 : -1, smokeAcc: 0, x0: v.x, z0: v.z, h0: v.heading };
    if (g.speech) g.speech.say(p, 'meetGo', { cd: 2 });
  }

  // The car moved by hand along its figure, the smoke out of its tyres.
  stepShow(S, dt) {
    const g = this.game, M = this.M, c = S.c, v = c.v, s = M.s, pl = g.player;
    S.T += dt;
    if (v.removed || v.dead || v.driver !== S.p || S.p.dead || v === pl.vehicle) { this.endShow(S, true); return; }
    const ox = v.x, oz = v.z;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let spin = 0; // (how hard the rear tyres burn: 0..1)
    if (S.ph === 'out' || S.ph === 'back') {
      // Off the slot to the ring's middle, or home again: a slow curve.
      const tx = S.ph === 'out' ? s.x + (S.kind === 'burnout' ? Math.sin(c.a) * 5 : 0) : c.slot.x;
      const tz = S.ph === 'out' ? s.z + (S.kind === 'burnout' ? Math.cos(c.a) * 5 : 0) : c.slot.z;
      const d = dist(v.x, v.z, tx, tz);
      if (S.ph === 'back' && d < 0.4) {
        v.heading = dampAngle(v.heading, c.slot.h, 4, dt);
        if (Math.abs(wrapAngle(v.heading - c.slot.h)) < 0.05) { this.endShow(S, false); return; }
      } else {
        const want = S.ph === 'back' && d < 3 ? c.slot.h + (c.back ? 0 : 0) : Math.atan2(tx - v.x, tz - v.z) + (S.ph === 'back' && !c.back ? Math.PI : 0);
        // (home nose in: he backs up the last metres; a backed-in car reverses in)
        const rev = S.ph === 'back' && (c.back ? d < 3.5 : true);
        const h = rev ? Math.atan2(v.x - tx, v.z - tz) : Math.atan2(tx - v.x, tz - v.z);
        v.heading = dampAngle(v.heading, d < 3 && S.ph === 'back' ? c.slot.h : h, 2.2, dt);
        const sp = Math.min(4.5, d * 0.9 + 0.6) * (rev ? -1 : 1);
        v.x += Math.sin(v.heading) * sp * dt; v.z += Math.cos(v.heading) * sp * dt;
        void want;
        if (S.ph === 'out' && d < (S.kind === 'burnout' ? 0.8 : 2.5)) {
          S.ph = 'act'; S.T = 0;
          S.cx = v.x; S.cz = v.z;
          S.th = Math.atan2(v.x - s.x, v.z - s.z);
          if (S.kind === 'burnout') S.face = Math.atan2(s.x + Math.sin(c.a) * CROWD_R - v.x, s.z + Math.cos(c.a) * CROWD_R - v.z) + Math.PI;
          this.rev(v, 1);
        }
      }
    } else if (S.ph === 'act') {
      const dir = S.dir;
      if (S.kind === 'donuts') {
        // Round a point, the nose in, the tail out in the smoke.
        const w = Math.min(2.6, 0.6 + S.T * 1.2) * dir;
        S.th += w * dt;
        const r = 2.1;
        v.x = s.x + Math.sin(S.th) * r; v.z = s.z + Math.cos(S.th) * r;
        v.heading = S.th + dir * (Math.PI / 2 + 0.95);
        spin = 1;
        if (S.T > 7.5) { S.ph = 'back'; S.T = 0; }
      } else if (S.kind === 'eight') {
        // Figures of eight round two points 5 m apart, sliding.
        const u = S.T * 1.15 * dir;
        const lx = Math.sin(u) * 6.5, lz = Math.sin(u) * Math.cos(u) * 4.2;
        const ax = Math.cos(S.th), az = -Math.sin(S.th);
        const nx = s.x + lx * ax + lz * Math.sin(S.th), nz = s.z + lx * az + lz * Math.cos(S.th);
        const mh = Math.atan2(nx - v.x, nz - v.z);
        if (Math.hypot(nx - v.x, nz - v.z) > 1e-3) {
          const turn = wrapAngle(mh - (S.mh ?? mh));
          S.mh = mh;
          v.heading = dampAngle(v.heading, mh + clamp(turn * 25, -0.9, 0.9), 6, dt);
        }
        v.x = nx; v.z = nz;
        spin = 0.8;
        if (S.T > 11) { S.ph = 'back'; S.T = 0; }
      } else if (S.kind === 'burnout') {
        // On the spot, facing the crowd's side, the back wheels in smoke,
        // the tail swinging a little; then he lets it go.
        v.heading = dampAngle(v.heading, S.face + Math.sin(S.T * 2.1) * 0.25, 3, dt);
        spin = 1;
        v.bump = Math.max(v.bump || 0, 0.04);
        if (S.T > 5) {
          S.ph = 'launch'; S.T = 0;
          this.rev(v, 1.2);
        }
      } else if (S.kind === 'wheelie') {
        // Round the ring on the back wheel.
        const w = 0.55 * dir;
        S.th += w * dt;
        const r = 7.5;
        v.x = s.x + Math.sin(S.th) * r; v.z = s.z + Math.cos(S.th) * r;
        v.heading = S.th + dir * Math.PI / 2;
        v.wA = (v.wA || 0) + (0.42 + 0.05 * Math.sin(S.T * 4) - (v.wA || 0)) * Math.min(1, dt * 4);
        v.aiWheelie = true;
        if (S.T > 13) { S.ph = 'back'; S.T = 0; }
      }
      // The crowd's mood.
      M.hype = Math.min(100, M.hype + dt * 9);
      if (rnd() < dt * 0.35 && g.speech) { const q = pick(M.people); if (q && q.meet) g.speech.say(q, 'meetCheer', { cd: 4 }); }
      if (S.T > 1.5 && !S.filmed && g.viral) S.filmed = true;
    } else if (S.ph === 'launch') {
      // Out of the smoke, a few metres, brake, and home.
      const sp = Math.max(0, 9 - S.T * 6);
      v.x += Math.sin(v.heading) * sp * dt; v.z += Math.cos(v.heading) * sp * dt;
      spin = S.T < 0.5 ? 1 : 0;
      if (S.T > 1.6) { S.ph = 'back'; S.T = 0; }
    }
    if (S.ph !== 'act' && v.wA > 0) { v.wA = Math.max(0, v.wA - dt * 1.4); v.aiWheelie = v.wA > 0; }
    // Speeds from the moves (the wheels, the lean, the tyre marks follow them).
    const id = 1 / Math.max(dt, 1e-3);
    v.vx = (v.x - ox) * id; v.vz = (v.z - oz) * id;
    if (g.grid.blocked(v.x, v.z)) { v.x = ox; v.z = oz; v.vx = v.vz = 0; }
    v.sync();
    // The smoke: thick from the rear wheels while they burn.
    if (spin > 0 && !v.def.bike) {
      const sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
      const bz = -v.halfL * 0.62;
      S.smokeAcc += dt * 34 * spin;
      for (; S.smokeAcc >= 1; S.smokeAcc--) {
        const side = rnd() < 0.5 ? 1 : -1;
        g.effects.tyreCloud(v.x + fx * bz + sx * side * v.halfW * 0.8 + (rnd() - 0.5) * 0.4, 0.35, v.z + fz * bz + sz * side * v.halfW * 0.8 + (rnd() - 0.5) * 0.4,
          v.vx * 0.3 - fx * 2.5, v.vz * 0.3 - fz * 2.5, 1);
      }
      // (the back wheels spinning in it)
      for (let i = 2; i < 4; i++) if (v.wheels[i]) v.wheels[i].rotation.x += 45 * dt;
      if ((S.skidT = (S.skidT || 0) - dt) <= 0) {
        S.skidT = 0.9;
        const dp = dist(v.x, v.z, pl.x, pl.z);
        if (dp < 70) g.audio.play('skid', { x: v.x, z: v.z, vol: 0.6, ref: 8, max: 120, vary: 0.08 });
        this.rev(v, 0.8);
      }
    }
  }

  endShow(S, broke) {
    const g = this.game, M = this.M, c = S.c, v = c.v, p = S.p;
    M.show = null;
    M.nextShow = 8 + rnd() * 9;
    v.parkMove = false; v.wA = 0; v.aiWheelie = false; v.vx = v.vz = 0;
    if (broke) return;
    v.parked = true;
    // Out, back to his place by it.
    if (v.driver === p) v.driver = null;
    p.inVehicle = null;
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    let x = v.x + rx * (v.halfW + 0.9), z = v.z + rz * (v.halfW + 0.9);
    if (g.grid.blocked(x, z)) { x = v.x - rx * (v.halfW + 0.9); z = v.z - rz * (v.halfW + 0.9); }
    p.x = x; p.z = z; p.sync();
    p.brain = meetBrain;
    p.meet = { M, x, z, fx: M.s.x, fz: M.s.z, anim: 'talk', film: false };
    if (g.audio.door) g.audio.door(v.x, v.z);
    if (g.speech) g.speech.say(p, 'meetDone', { cd: 3 });
  }

  rev(v, k) {
    const g = this.game, pl = g.player, dp = dist(v.x, v.z, pl.x, pl.z);
    if (!g.audio || dp > 60) return;
    if (g.audio.play('engine-high', { x: v.x, z: v.z, vol: 0.5 * k, ref: 8, max: 120, rate: 0.9 + rnd() * 0.3 })) return;
    const vol = 0.06 * k * (1 - dp / 60);
    g.audio.tone(95, 0.55, vol, 'sawtooth', 0, 240);
  }

  // Music out of the organiser's open boot; the meet cars kept still.
  updateCars(dt) {
    const g = this.game, M = this.M, pl = g.player;
    const bc = M.bossCar;
    if (bc && !M.leaving && g.streetRadio && !g.streetRadio.car && !bc.v.removed && !bc.v.dead && dist(pl.x, pl.z, bc.v.x, bc.v.z) < 40) g.streetRadio.playAt(bc.v, M.boss);
    // A meet car taken by him: its owner shouts and calls it in.
    for (const c of M.cars) {
      if (c.stolen || c.v !== pl.vehicle) continue;
      c.stolen = true;
      const o = c.owner;
      if (o && !o.dead && !o.removed && o.meet) {
        if (g.speech) g.speech.say(o, 'meetThief', { force: true });
        o.brain = null; o.meet = null; o.persistent = false;
        o.state = 'flee'; o.threat = { x: pl.x, z: pl.z }; o.timer = 8;
        g.police.report(1, c.v.x, c.v.z);
      }
    }
    void dt;
  }

  // ---- His show -------------------------------------------------------------------
  updatePlayer(dt) {
    const g = this.game, M = this.M, pl = g.player, v = pl.vehicle, s = M.s;
    const inRing = !!v && !v.isBoat && !v.isHeli && !v.def.cycle && !v.def.bus && !v.dead && dist(v.x, v.z, s.x, s.z) < ARENA + 3;
    M.playerIn = inRing;
    const C = M.contest;
    if (inRing && !C && !M.leaving && !M.show) g.hud.help(`Rasso : dérapages, burnouts, donuts${v.def.moto ? ', roue arrière' : ''} · H : concours de Nordine (${formatMoney(ENTRY)})`);
    if (C) { this.stepContest(C, dt, inRing); }
    // Scoring.
    if (!inRing) {
      if (M.ses && (M.ses.outT += dt) > (C ? 0.8 : 3)) this.endSession(false);
      return;
    }
    if (M.show && M.show.ph !== 'back') { // (his turn waits: the ring is taken)
      if (!M.waitSaid && g.speech && M.boss) { M.waitSaid = true; g.speech.say(M.boss, 'meetWait', { force: true }); }
      return;
    }
    const S = M.ses || (M.ses = { total: 0, chain: 0, chainT: 0, gap: 0, combo: 1, outT: 0, still: 0, hp: v.health, kind: '', T: 0 });
    S.outT = 0; S.T += dt;
    if (C && C.ph !== 'run') { S.hp = v.health; return; }
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const sp = Math.hypot(v.vx, v.vz), vF = v.vx * fx + v.vz * fz, vS = v.vx * Math.cos(v.heading) - v.vz * Math.sin(v.heading);
    const slip = Math.atan2(Math.abs(vS), Math.max(0.01, vF));
    const yaw = S.lastH === undefined ? 0 : Math.abs(wrapAngle(v.heading - S.lastH)) / Math.max(dt, 1e-3);
    S.lastH = v.heading;
    let rate = 0, kind = '';
    if (sp > 4.5 && vF > 0.5 && slip > 0.2 && slip < 1.45) {
      rate += sp * (slip * 57.3) * 0.35; kind = 'Dérapage';
      if (yaw > 1.4 && dist(v.x, v.z, s.x, s.z) < ARENA) { rate *= 1.35; kind = 'Donut'; }
    }
    // (a burnout on the spot pleases a few seconds; after that the crowd
    // wants to see the car move)
    const burn = !!(v.dyn && v.dyn.burn);
    S.burnT = burn && !kind ? (S.burnT || 0) + dt : 0;
    if (burn) { rate += 60 * clamp(1.6 - S.burnT / 4, 0.1, 1); kind = kind || 'Burnout'; }
    if (v.def.bike && (v.wA || 0) > 0.15 && sp > 2) { rate += 40 + sp * 3; kind = 'Roue arrière'; }
    // A blow (a car, a post, a person): the chain is lost.
    if (v.health < S.hp - 12) {
      if (S.chain > 400) {
        g.hud.toast(`Chaîne cassée : ${Math.round(S.chain).toLocaleString('fr-FR')} points perdus`);
        if (g.speech) { const q = pick(M.people); if (q && q.meet) g.speech.say(q, 'meetBoo', { cd: 3 }); }
        g.audio.fail && g.audio.fail();
      }
      S.chain = 0; S.chainT = 0; S.combo = 1;
    }
    S.hp = v.health;
    if (rate > 0) {
      S.gap = 0; S.chainT += dt;
      S.combo = Math.min(S.burnT > 0 ? Math.max(2, S.combo) : 5, 1 + Math.floor(S.chainT / COMBO_T));
      S.chain += rate * dt * S.combo;
      S.kind = kind;
      M.hype = Math.min(100, M.hype + rate * dt * 0.05);
      if (!S.filmed && S.chain > 1500 && g.viral) S.filmed = g.viral.filmed('meet', v.x, v.z) || true;
    } else if (S.chain > 0 && (S.gap += dt) > CHAIN_GAP) {
      this.bank(S);
    }
    this.showScore(S, C);
    // Still too long out of a contest: his show is over.
    S.still = sp < 1 && !(v.dyn && v.dyn.burn) ? S.still + dt : 0;
    if (!C && S.still > 6 && S.total + S.chain > 0) this.endSession(false);
  }

  bank(S) {
    const g = this.game, M = this.M;
    if (S.chain <= 0) return;
    S.total += S.chain;
    if (S.chain > 2500 && g.speech) { const q = pick(M.people); if (q && q.meet) g.speech.say(q, 'meetCheer', { cd: 2 }); }
    S.chain = 0; S.chainT = 0; S.combo = 1; S.gap = 0;
  }

  // The show ends: its points to his respect (and his record).
  endSession(quiet) {
    const g = this.game, M = this.M;
    if (!M || !M.ses) return;
    const S = M.ses;
    M.ses = null;
    this.bank(S);
    this.hideScore();
    if (quiet || S.total < 300 || M.contest) return;
    const pts = Math.round(S.total), lv0 = this.level();
    this.rep += pts / 15000;
    const rec = pts > this.best;
    if (rec) this.best = pts;
    g.hud.toast(`Show terminé : ${pts.toLocaleString('fr-FR')} points${rec ? ' (record)' : ''} · respect au rasso ${fmtRep(this.rep)}`);
    if (this.level() > lv0) g.hud.big('Respect', `Le rasso te connaît : niveau ${this.level()}`, 2.6);
    if (g.speech && M.boss && !M.boss.dead && M.boss.meet) g.speech.say(M.boss, pts > 8000 ? 'meetGood' : 'meetMeh', { force: true });
  }

  // ---- Nordine's contest -----------------------------------------------------------
  // The best three of the night, his to beat (harder as his respect grows).
  nightScores() {
    const r = makeRng(Math.floor(this.nightOf().getTime() / 86400000) ^ 0x3c1);
    const lv = Math.min(6, this.level());
    const names = ['Yanis', 'Lina', 'Bilal', 'Kevin', 'Inès', 'Sofiane'];
    const out = [];
    for (let i = 0; i < 3; i++) out.push({ n: names[Math.floor(r() * names.length)], pts: Math.round((7000 + lv * 2600) * (1.25 - i * 0.18) * (0.85 + r() * 0.3) / 100) * 100 });
    out.sort((a, b) => b.pts - a.pts);
    return out;
  }

  // The horn in the ring: into the contest.
  horn() {
    const g = this.game, M = this.M, pl = g.player;
    if (!M || M.contest || M.leaving || !M.playerIn) return false;
    if (M.show) { if (g.speech && M.boss) g.speech.say(M.boss, 'meetWait', { force: true }); return true; }
    if (g.money < ENTRY) { g.hud.toast(`Nordine : « L’entrée c’est ${formatMoney(ENTRY)}, frère. Reviens avec. »`); return true; }
    g.addMoney(-ENTRY);
    const sc = M.scores;
    M.contest = { ph: 'count', T: 0, n: 0, pot: ENTRY * (sc.length + 1) + POT_BONUS };
    this.endSession(true);
    M.ses = { total: 0, chain: 0, chainT: 0, gap: 0, combo: 1, outT: 0, still: 0, hp: pl.vehicle.health, kind: '', T: 0 };
    g.hud.toast(`Concours : une minute dans le cercle. À battre : ${sc.map((o) => `${o.n} ${o.pts.toLocaleString('fr-FR')}`).join(' · ')}. Le pot : ${formatMoney(M.contest.pot)}.`);
    if (g.speech && M.boss) g.speech.say(M.boss, 'meetContest', { force: true });
    return true;
  }

  stepContest(C, dt, inRing) {
    const g = this.game, M = this.M;
    C.T += dt;
    if (C.ph === 'count') {
      const n = 3 - Math.floor(C.T);
      if (n !== C.n && n > 0) { C.n = n; g.hud.big(String(n), 'Concours de drift', 0.9); g.audio.tone(660, 0.15, 0.08, 'square'); }
      if (C.T >= 3) { C.ph = 'run'; C.T = 0; g.hud.big('Envoie !', '', 1); g.audio.tone(990, 0.35, 0.09, 'square'); M.hype = Math.max(M.hype, 40); }
      return;
    }
    g.hud.timer(Math.max(0, CONTEST_T - C.T));
    const out = !inRing || !g.player.vehicle;
    C.outT = out ? (C.outT || 0) + dt : 0;
    if (C.T >= CONTEST_T || C.outT > 4 || M.leaving) this.endContest(C, C.outT > 4 || (M.leaving && C.T < CONTEST_T));
  }

  endContest(C, quit) {
    const g = this.game, M = this.M;
    g.hud.timer(null);
    const S = M.ses;
    if (S) this.bank(S);
    const pts = Math.round(S ? S.total : 0);
    M.ses = null; M.contest = null;
    this.hideScore();
    if (quit) { g.hud.toast('Concours abandonné : la mise reste à Nordine.'); return; }
    const sc = M.scores, place = sc.filter((o) => o.pts > pts).length + 1;
    this.rep += pts / 12000 + (place === 1 ? 1 : 0);
    if (pts > this.best) this.best = pts;
    sc.push({ n: 'Toi', pts }); sc.sort((a, b) => b.pts - a.pts); sc.length = Math.min(sc.length, 3);
    if (place === 1) {
      this.wins++;
      g.addMoney(C.pot);
      g.audio.pass && g.audio.pass();
      g.hud.big('Concours gagné', `${pts.toLocaleString('fr-FR')} points · +${formatMoney(C.pot)}`, 3.2);
      if (g.speech && M.boss) g.speech.say(M.boss, 'meetWin', { force: true });
      M.hype = 100;
    } else {
      if (place === 2) g.addMoney(ENTRY);
      g.audio.fail && g.audio.fail();
      g.hud.big(`${place}e place`, `${pts.toLocaleString('fr-FR')} points${place === 2 ? ' · mise remboursée' : ''}`, 3);
      if (g.speech && M.boss) g.speech.say(M.boss, 'meetLose', { force: true });
    }
    // (the more it smokes, the sooner the police)
    M.heat += 25;
  }

  // The score in the corner of the screen, GTA style.
  showScore(S, C) {
    if (!this.el) {
      const el = document.createElement('div');
      el.id = 'meet-score';
      el.style.cssText = 'position:absolute;left:50%;top:15%;transform:translateX(-50%);text-align:center;color:#fff;font-weight:800;font-style:italic;letter-spacing:.04em;text-shadow:0 2px 6px rgba(0,0,0,.75);pointer-events:none;display:none;z-index:5';
      el.innerHTML = '<div class="k" style="font-size:15px;opacity:.9;text-transform:uppercase"></div><div class="v" style="font-size:34px;line-height:1.05"></div><div class="t" style="font-size:14px;opacity:.85"></div>';
      this.game.hud.el.root.appendChild(el);
      this.el = el; this.elK = el.querySelector('.k'); this.elV = el.querySelector('.v'); this.elT = el.querySelector('.t');
    }
    const chain = Math.round(S.chain), total = Math.round(S.total);
    this.el.style.display = chain || total || C ? 'block' : 'none';
    const k = chain ? `${S.kind} ×${S.combo}` : C ? 'Concours' : 'Show';
    if (this.elK.textContent !== k) this.elK.textContent = k;
    const vv = chain ? `+${chain.toLocaleString('fr-FR')}` : total.toLocaleString('fr-FR');
    if (this.elV.textContent !== vv) this.elV.textContent = vv;
    this.elV.style.color = S.combo >= 4 ? '#ffd23a' : S.combo >= 2 ? '#7fe0ff' : '#fff';
    const tt = chain ? `Total ${total.toLocaleString('fr-FR')}` : C && this.M ? `À battre : ${this.M.scores[0].pts.toLocaleString('fr-FR')}` : '';
    if (this.elT.textContent !== tt) this.elT.textContent = tt;
  }

  hideScore() { if (this.el && this.el.style.display !== 'none') this.el.style.display = 'none'; }

  // ---- The police -----------------------------------------------------------------
  raid() {
    const g = this.game, M = this.M;
    if (M.raid || M.leaving) return;
    M.raid = { T: 0, n: 0, shout: false, seen: false };
    // Two BAC cars, sirens on, from the roads round about (one a frame).
    for (let i = 0; i < 2; i++) M.q.push(() => this.raidCar(M));
  }

  raidCar(M) {
    const g = this.game, grid = g.grid, s = M.s;
    for (let k = 0; k < 160; k++) {
      const a = rnd() * Math.PI * 2, r = 70 + rnd() * 90;
      const x = s.x + Math.sin(a) * r, z = s.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 2 || !grid.reachable(x, z)) continue;
      const h = Math.atan2(s.x - x, s.z - z);
      if (!fitsAt('police', x, z, h, grid) || g.vehicles.some((o) => Math.abs(o.x - x) < 8 && Math.abs(o.z - z) < 8)) continue;
      const v = new Vehicle('police', x, z, h);
      v.mission = true; v.siren = true; v.isPolice = true; v.meetRaid = true;
      g.addVehicle(v);
      const p = new Ped(g, x, z, { cop: true, persistent: true });
      p.inVehicle = v; v.driver = p; p.sync();
      g.peds.list.push(p);
      v.ai = new Driver(v, { mode: 'follow', cruise: 17 });
      v.ai.target = { x: s.x + (rnd() - 0.5) * 6, z: s.z + (rnd() - 0.5) * 6 };
      v.ai.rush = true;
      M.raidCars.push({ v, p, there: false });
      return;
    }
  }

  stepRaid(R, dt) {
    const g = this.game, M = this.M, s = M.s, pl = g.player;
    R.T += dt;
    let near = Infinity;
    for (const r of M.raidCars) {
      const v = r.v;
      if (v.removed || v.dead || v.driver !== r.p || r.p.dead) continue;
      const d = dist(v.x, v.z, s.x, s.z);
      near = Math.min(near, d);
      if (!r.there && d < ARENA + 6) { r.there = true; v.ai.mode = 'stop'; }
      if (r.there) { v.vx *= 0.85; v.vz *= 0.85; }
      v.ai.drive(dt, g);
    }
    // The sirens heard: the lookout shouts, everyone goes.
    if (!R.shout && (near < 95 || R.T > 6)) {
      R.shout = true;
      const q = M.boss && !M.boss.dead && M.boss.meet ? M.boss : M.people.find((p) => p.meet && !p.dead);
      if (q && g.speech) g.speech.say(q, 'meetCops', { force: true });
      g.hud.toast('La BAC descend sur le rasso : tout le monde se tire !');
      if (M.contest) this.endContest(M.contest, true);
      this.leaveAll(true);
    }
    // Caught at the wheel in the ring, or showing off in front of them.
    if (!R.seen && near < 45) {
      const v = pl.vehicle;
      if (v && !v.isBoat && dist(v.x, v.z, s.x, s.z) < ARENA + 12 && ((M.ses && M.ses.T > 0) || v.speed > 7)) {
        R.seen = true;
        g.police.lastCrime = 'rodeo';
        if (g.police.wanted < 2) g.police.setWanted(2, v.x, v.z);
        if (g.custody) g.custody.note('rodeo');
        g.hud.toast('Rodéo urbain : la BAC t’a vu au volant dans le cercle.');
      }
    }
    // Once all have gone: the meet is done for the night.
    if (R.T > 40 && M.people.every((p) => !p.meet)) this.doneNight = this.nightKey();
  }

  // Everyone off: the crowd runs (from the police) or walks off (closing
  // time), the drivers to their cars and away.
  leaveAll(run) {
    const g = this.game, M = this.M, s = M.s;
    if (M.leaving) return;
    M.leaving = run ? 'run' : 'close';
    this.doneNight = this.nightKey();
    if (M.show) this.endShow(M.show, true), M.show = null;
    if (g.streetRadio && g.streetRadio.meetCar) g.streetRadio.stop();
    if (M.contest) this.endContest(M.contest, true);
    this.endSession(false);
    for (const p of M.people) {
      if (p.dead || p.removed || !p.meet) continue;
      const own = M.cars.find((c) => c.owner === p && !c.v.dead && !c.v.removed && c.v !== g.player.vehicle);
      if (own && dist(p.x, p.z, own.v.x, own.v.z) < 5) { M.q.push(() => this.driveOff(own, run)); continue; }
      p.brain = null; p.meet = null; p.persistent = false;
      if (run) { p.state = 'flee'; p.threat = { x: s.x, z: s.z }; p.timer = 9 + rnd() * 5; }
      else { p.state = 'wander'; p.timer = 3 + rnd() * 4; }
    }
    // A car in the ring: home and away.
    for (const c of M.cars) if (c.v.driver && c.v.driver !== 'player' && c.v.parkMove) M.q.push(() => this.driveOff(c, run));
  }

  driveOff(c, run) {
    const g = this.game, v = c.v, p = c.owner || v.driver, s = this.M.s, grid = g.grid;
    if (!p || p.dead || p.removed || v.removed || v.dead || v === g.player.vehicle) return;
    p.brain = null; p.meet = null;
    p.inVehicle = v; v.driver = p; p.sync();
    v.parked = false; v.parkMove = false; v.wA = 0; v.lightsOn = false;
    for (const d of v.doors) if (d.holdT > 1e8) d.holdT = 0.1;
    // Out of the ring, away from the middle, to a road some way off.
    let to = null;
    const a0 = Math.atan2(v.x - s.x, v.z - s.z);
    for (let k = 0; k < 40 && !to; k++) {
      const a = a0 + (rnd() - 0.5) * (1 + k * 0.08), r = 120 + rnd() * 60;
      const x = s.x + Math.sin(a) * r, z = s.z + Math.cos(a) * r;
      if (grid.type(x, z) === T.ROAD && grid.distE(x, z) > 2 && grid.reachable(x, z)) to = { x, z };
    }
    v.ai = new Driver(v, { mode: to ? 'follow' : 'cruise', cruise: run ? 16 + rnd() * 6 : 9 });
    if (to) v.ai.target = to;
    v.ai.rush = run;
    v.mission = false; v.meet = false;
    if (g.audio.door) g.audio.door(v.x, v.z);
    if (run) this.rev(v, 1);
  }

  // ---- Out in the world ---------------------------------------------------------------
  // A crime nearby (police.crime): shots, a body, the meet scatters.
  scare(x, z) {
    const M = this.M;
    if (!M || M.leaving || dist(M.s.x, M.s.z, x, z) > 60) return;
    const g = this.game;
    const q = M.people.find((p) => p.meet && !p.dead);
    if (q && g.speech) g.speech.say(q, 'meetScatter', { force: true });
    this.leaveAll(true);
  }

  route() {
    const g = this.game, s = this.spot();
    g.phone.route({ x: s.x, z: s.z }, `Rasso, ${s.nm}`);
  }

  // Sami's line on the phone (the garage).
  phoneRows(phone, say) {
    const s = this.spot(), lv = this.level();
    if (this.open() && this.doneNight !== this.nightKey()) say(`Ce soir le rasso c’est ${s.nm}. Jusqu’à trois heures et demie, si les keufs s’en mêlent pas.`);
    phone.row('Le rasso de ce soir', `${s.nm[0].toUpperCase() + s.nm.slice(1)} · 22 h – 3 h 30${this.rep >= 0.1 ? ` · respect ${fmtRep(this.rep)}` : ''}${this.best ? ` · record ${this.best.toLocaleString('fr-FR')}` : ''}`, '➤', () => { phone.close(); this.route(); });
  }

  drawMinimap(dot) {
    if (!this.open() || this.doneNight === this.nightKey()) return;
    const s = this.spot(), pl = this.game.player;
    if (Math.abs(s.x - pl.x) > 400 || Math.abs(s.z - pl.z) > 400) return;
    dot(s.x, s.z, 4.2, '#ff3bd4', '#140014');
  }
}
