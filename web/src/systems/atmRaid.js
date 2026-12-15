// The city's cash machines as the gangs of France work them: the bank
// branches' own machines (world.atms, the real banks of OpenStreetMap,
// 64 of them on the playable map) and three ways in.
//  - The gas attack (« l’attaque au gaz », a wave in France since 2013,
//    a Rhône-Alpes series broken up by the gendarmerie in 2020): Marcel
//    sells the kit at the Arsenal, an oxygen bottle and an acetylene one
//    and a remote igniter. Held E at the machine pumps the mixture into
//    the cash slot (people about may see it and call); then away from it,
//    E fires it. The front goes up: glass, sparks, a black star on the
//    stone, notes in the air, the safe open, its cassettes (10, 20 and
//    50 € notes, as French machines give them) on the pavement. Sometimes
//    the safe holds. Many machines are fitted with ink: a cassette forced
//    is a cassette stained (Sami washes those notes for a fifth of them).
//    The cassettes go into the holdall of the bank jobs (bankJob.js): his
//    once the police have lost him; the bank's remote watch calls them
//    within the half minute, and the machine stays out of order, blackened,
//    until the bank mends it two days later.
//  - The skimmer: Karim sells them, a false card mouth with a pinhole
//    camera. Fitted unseen (a passer-by, a policeman, a camera of the CSU),
//    every customer of that machine leaves a copy of his card in it, the
//    street's own people (peds.js 'atm') and, while he is away, the
//    quarter's (more by day). The bank may find it, and a cash-in-transit
//    round finds it for sure. Taken back, the cards are his to sell to
//    Karim, or to empty one after the other at any machine: the ceiling of
//    each (300 to 1,000 €), some already stopped and swallowed; the
//    machine's own camera keeps his face if it is bare, and too many in a
//    row at one machine set off the bank's fraud watch.
//
// Interaction: prompt() / use() from the player's E (player.js), and
// updatePlayer() while he works at a machine.

import * as THREE from 'three';
import { CALM } from './peds.js';
import { photoGroundAt } from '../world/photoGround.js';
import { dist, clamp, dampAngle, makeRng, formatMoney } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xa7a7d0);

const KIT_PRICE = 900, KIT_MAX = 2;
const SKIM_PRICE = 450, SKIM_MAX = 3;
const CARD_BUY = 60; // (what Karim gives for a card)
const INJECT_T = 3.6; // seconds of gas into the slot
const GAS_LIFE = 45; // (before the mixture leaks away)
const FIRE_FROM = 8; // metres: the igniter's « safe » distance
const BLAST_R = 5.5;
const FIX_MIN = 2 * 1440; // game minutes before the bank mends a blown machine
const FIT_T = 3.0, PULL_T = 2.0, CARD_T = 3.2, GRAB_T = 0.9;
const CARD_LIFE = 1440; // (game minutes: then the card's owner has had it stopped)
const SKIM_CAP = 30;
const NOTES = [10, 20, 20, 50]; // (the cassettes: two of twenties)
const NOTE_COL = { 10: 0xc0504a, 20: 0x4f7fc0, 50: 0xe0893a };
const INK = 0x3b2f86;

const _v = new THREE.Vector3();

// Game minutes since the epoch of the calendar (as stocks.js counts them).
const dayOf = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const keyOf = (a) => `${Math.round(a.x)},${Math.round(a.z)}`;

// A black star on the stone, round the machine.
function scorchTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(8,7,6,0.95)'); gr.addColorStop(0.35, 'rgba(18,15,12,0.8)'); gr.addColorStop(0.7, 'rgba(30,26,22,0.35)'); gr.addColorStop(1, 'rgba(30,26,22,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  // (soot thrown out in rays)
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = 30 + rnd() * 32;
    x.strokeStyle = `rgba(10,9,8,${0.25 + rnd() * 0.3})`; x.lineWidth = 2 + rnd() * 5;
    x.beginPath(); x.moveTo(64, 64); x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class AtmRaid {
  constructor(game) {
    this.game = game;
    this.kits = 0; // gas kits on him
    this.skimKits = 0; // skimmers not yet fitted
    this.cards = []; // cloned cards: the game minute each was read
    this.skims = new Map(); // key → { cards, t0, face, last }
    this.blown = new Map(); // key → game minute it is mended
    this.told = false;
    this.stats = { blown: 0, held: 0, take: 0, fitted: 0, found: 0, cards: 0, cashed: 0, swallowed: 0 };
    this.active = null; // what he is doing at a machine
    this.gas = null; // { a, t } the mixture in a machine, waiting for the spark
    this.loose = []; // cassettes on the pavement
    this.wrecks = new Map(); // key → the blown front's meshes
    this.skimMeshes = new Map();
    this.tickT = 0;
    this.abs = -1;
    this.tellT = 0;
    this.runAt = null; this.runN = 0; // (cards in a row at one machine)
  }

  // ---- Save ----------------------------------------------------------------------
  store() {
    return {
      kits: this.kits, skimKits: this.skimKits, cards: this.cards.slice(0, 60), told: this.told, stats: this.stats,
      skims: [...this.skims].map(([k, s]) => [k, s.cards, s.t0, s.face ? 1 : 0]),
      blown: [...this.blown],
    };
  }

  load(d) {
    this.clearMeshes();
    this.kits = d ? d.kits || 0 : 0;
    this.skimKits = d ? d.skimKits || 0 : 0;
    this.cards = d && Array.isArray(d.cards) ? d.cards.filter((t) => typeof t === 'number') : [];
    this.told = !!(d && d.told);
    this.stats = { ...this.stats, ...(d && d.stats ? d.stats : {}) };
    this.skims = new Map(d && Array.isArray(d.skims) ? d.skims.map(([k, cards, t0, face]) => [k, { cards: cards || 0, t0: t0 || 0, face: !!face, last: -1 }]) : []);
    this.blown = new Map(d && Array.isArray(d.blown) ? d.blown : []);
    this.abs = -1;
    this.atms = null; // (matched against the world's machines on the next update)
  }

  // Busted, killed: what he was doing stops; the police keep the cards.
  reset() {
    const g = this.game;
    this.stop();
    this.gas = null;
    this.bottles(null, false);
    for (const c of this.loose) c.mesh.removeFromParent();
    this.loose.length = 0;
    if (this.cards.length && g.hud) g.hud.toast(`La police a saisi vos ${this.cards.length} cartes clonées.`);
    this.cards.length = 0;
    this.runAt = null; this.runN = 0;
  }

  clearMeshes() {
    for (const m of this.wrecks.values()) m.removeFromParent();
    for (const m of this.skimMeshes.values()) m.removeFromParent();
    this.wrecks.clear(); this.skimMeshes.clear();
  }

  nowAbs() { const sky = this.game.sky; return dayOf(sky.date) * 1440 + Math.floor(sky.time * 60); }

  // The world's machines, with what the save says of them.
  ensure() {
    if (this.atms) return this.atms;
    const g = this.game;
    this.atms = g.world.atms || [];
    for (const a of this.atms) {
      a.key = a.key || keyOf(a); // (before an own machine steps its place out)
      // (on a photographed ground floor the game's shopfront gives way to the
      // picture, its machine with it: this one stays, he has to find it)
      if (!a.own) a.wd = 0.48; // (from where one stands to the machine's face)
      if (!a.own && (photoGroundAt(a.x, a.z) || photoGroundAt(a.x - a.nx * 0.4, a.z - a.nz * 0.4))) this.machine(a);
      a.out = this.blown.has(a.key);
      if (a.own) a.own.visible = !a.out;
      if (a.out) this.wreck(a, false);
      if (this.skims.has(a.key)) this.showSkim(a, true);
    }
    // (blown or skimmed machines the save knows and this world does not: dropped)
    const keys = new Set(this.atms.map((a) => a.key));
    for (const k of [...this.blown.keys()]) if (!keys.has(k)) this.blown.delete(k);
    for (const k of [...this.skims.keys()]) if (!keys.has(k)) this.skims.delete(k);
    return this.atms;
  }

  // A cash machine of its own, over a photographed front.
  machine(a) {
    const g = this.game;
    if (!this.machMat) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 128;
      const x = c.getContext('2d');
      const gr = x.createLinearGradient(0, 0, 64, 0);
      gr.addColorStop(0, '#9da2a6'); gr.addColorStop(0.5, '#c4c8cb'); gr.addColorStop(1, '#8e9397');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 128);
      x.fillStyle = '#1f3550'; x.fillRect(0, 0, 64, 16);
      x.fillStyle = '#fff'; x.font = 'bold 8px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('RETRAIT 24H/24', 32, 8.5);
      x.fillStyle = '#2a2e31'; x.fillRect(8, 22, 48, 34);
      const sc = x.createLinearGradient(0, 24, 0, 54); sc.addColorStop(0, '#3d7bd1'); sc.addColorStop(1, '#1c4c9a');
      x.fillStyle = sc; x.fillRect(10, 24, 44, 30);
      x.fillStyle = '#1b1d1f'; x.fillRect(42, 62, 14, 4); x.fillStyle = '#3cff6a'; x.fillRect(42, 62, 14, 1.2);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { x.fillStyle = '#5c6165'; x.fillRect(10 + j * 7, 64 + i * 6, 5.5, 4.5); }
      x.fillStyle = '#1b1d1f'; x.fillRect(12, 96, 40, 5);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      this.machMat = [new THREE.MeshStandardMaterial({ color: 0x8e9396, roughness: 0.4, metalness: 0.6 }), new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, metalness: 0.3 })];
      this.machGeo = new THREE.BoxGeometry(0.72, 1.3, 0.1);
      this.machFace = new THREE.PlaneGeometry(0.6, 1.2);
    }
    const m = new THREE.Group();
    const box = new THREE.Mesh(this.machGeo, this.machMat[0]);
    box.position.set(0, 1.45, 0.05);
    const f = new THREE.Mesh(this.machFace, this.machMat[1]);
    f.position.set(0, 1.32, 0.102);
    m.add(box, f);
    // (proud of the photographed block, whose ground floor stands up to a
    // quarter of a metre in front of the game's glass: the place to stand
    // steps out with it)
    if (!a.shifted) { a.shifted = true; a.x += a.nx * 0.12; a.z += a.nz * 0.12; }
    a.wd = 0.28;
    m.position.set(a.x - a.nx * (a.wd + 0.1), 0, a.z - a.nz * (a.wd + 0.1));
    m.rotation.y = Math.atan2(a.nx, a.nz);
    m.traverse((o) => { o.userData.noBatch = true; });
    g.scene.add(m);
    a.own = m;
  }

  // The machine's frame: its face on the wall, up its middle.
  face(a, y = 1.2, out = 0) {
    const w = a.wd || 0.48;
    return _v.set(a.x - a.nx * (w - out), y, a.z - a.nz * (w - out));
  }

  // ---- Prompts (player.js) --------------------------------------------------------
  near(pl) {
    const g = this.game;
    if (pl.vehicle || pl.dead || g.interior || pl.swim || pl.rag || pl.sky) return null;
    let best = null, bd = 1.25;
    for (const a of this.ensure()) {
      if (Math.abs(a.x - pl.x) > 2 || Math.abs(a.z - pl.z) > 2) continue;
      const d = dist(a.x, a.z, pl.x, pl.z);
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  busyBy(a) {
    const u = a.user;
    return u && u !== this.me && !u.removed && !u.dead && (u.state === 'toAtm' || u.state === 'atm') && dist(u.x, u.z, a.x, a.z) < 1.2;
  }

  // What E would do here (null: nothing).
  prompt(pl) {
    const g = this.game;
    if (this.gas && !this.active) {
      const d = dist(pl.x, pl.z, this.gas.a.x, this.gas.a.z);
      if (!pl.vehicle && !pl.dead && !g.interior) return { what: 'fire', text: d < FIRE_FROM ? `E : mise à feu (vous êtes à ${Math.round(d)} m : reculez !)` : `E : mise à feu (${Math.round(d)} m)` };
    }
    const c = this.looseNear(pl);
    if (c) return { what: 'grab', c, text: c.ink ? `E : prendre la cassette de ${c.note} € (maculée d’encre)` : `E : prendre la cassette de ${c.note} €` };
    const a = this.near(pl);
    if (!a) return null;
    if (a.out) return null;
    if (this.busyBy(a)) return null;
    const S = this.skims.get(a.key);
    if (S) return { what: 'pull', a, text: `E : récupérer le skimmer (${S.cards} carte${S.cards > 1 ? 's' : ''} copiée${S.cards > 1 ? 's' : ''})` };
    const live = this.liveCards();
    if (this.gas) return live ? { what: 'cash', a, text: `E : retirer avec les cartes clonées (${live})` } : null;
    const opts = [];
    if (this.kits > 0) opts.push({ what: 'gas', a, text: `E : attaque au gaz (kit ${this.kits}/${KIT_MAX})` });
    if (this.skimKits > 0) opts.push({ what: 'fit', a, text: `E : poser un skimmer (${this.skimKits} en poche)` });
    if (live) opts.push({ what: 'cash', a, text: `E : retirer avec les cartes clonées (${live})` });
    if (!opts.length) return null;
    // (one E: the gas when he holds a gun, the quiet ways otherwise)
    const armed = pl.weapon && pl.weapon !== 'fists';
    // (bare-handed: the cards first, then a skimmer; a gun in hand: the gas)
    const quiet = opts.find((o) => o.what === 'cash') || opts.find((o) => o.what === 'fit');
    const gas = opts.find((o) => o.what === 'gas');
    const pickO = (armed && gas) || quiet || gas;
    const hint = pickO === gas && quiet ? ` · mains nues : ${quiet.what === 'cash' ? 'les cartes' : 'un skimmer'}` : pickO !== gas && gas ? ' · arme en main : le gaz' : '';
    return { ...pickO, text: pickO.text + hint };
  }

  use() {
    const g = this.game, pl = g.player;
    const P = this.prompt(pl);
    if (!P) return false;
    if (P.what === 'fire') { this.fire(); return true; }
    if (P.what === 'grab') { this.start('grab', null, P.c); return true; }
    this.start(P.what, P.a);
    return true;
  }

  liveCards() { const now = this.nowAbs(); return this.cards.filter((t) => now - t < CARD_LIFE).length; }

  // ---- At the machine -----------------------------------------------------------
  start(what, a, c = null) {
    const g = this.game, pl = g.player;
    this.me = this.me || { state: 'atm', removed: false, dead: false, x: 0, z: 0 };
    this.active = { what, a, c, t: 0, seenT: 0.4, n: 0, filmed: false };
    pl.speed = 0; pl.vx = pl.vz = 0;
    if (a) {
      // (the passers-by queue elsewhere while he is at it)
      this.me.x = a.x; this.me.z = a.z;
      a.user = this.me;
    }
    if (what === 'gas') { g.hud.toast('Le tuyau dans la bouche à billets, les deux bouteilles ouvertes…'); this.bottles(a, true); }
    if (what === 'cash') { this.cardT = 0; }
  }

  stop() {
    const A = this.active;
    if (!A) return;
    if (A.what === 'gas' && !this.gas) this.bottles(null, false);
    if (A.a && A.a.user === this.me) A.a.user = null;
    this.active = null;
    const g = this.game;
    if (g.hud) g.hud.progress(null);
  }

  // Each frame while he is at it (player.updateOnFoot); false: let go.
  updatePlayer(dt) {
    const g = this.game, pl = g.player, input = g.input, A = this.active;
    const ax = input.axis();
    const quit = pl.dead || pl.rag || pl.vehicle || g.interior || input.aiming() || Math.abs(ax.x) + Math.abs(ax.y) > 0.5 || (A.t > 0.25 && input.hit('KeyE'));
    if (quit) { this.stop(); return false; }
    A.t += dt;
    pl.speed = 0; pl.vx = pl.vz = 0;
    if (A.what === 'grab') {
      const c = A.c;
      pl.heading = dampAngle(pl.heading, Math.atan2(c.x - pl.x, c.z - pl.z), 10, dt);
      pl.h.animate(dt, 0, 'crouch');
      g.hud.progress('Ramasser la cassette', A.t / GRAB_T);
      if (A.t >= GRAB_T) { this.stop(); this.grab(c); }
      return true;
    }
    const a = A.a;
    // Glued to the machine, facing it.
    const k = Math.min(1, dt * 8);
    pl.x += (a.x - pl.x) * k; pl.z += (a.z - pl.z) * k;
    pl.heading = dampAngle(pl.heading, Math.atan2(-a.nx, -a.nz), 10, dt);
    if (pl.h.gun) pl.h.gun.visible = false;
    if (A.what === 'gas') {
      pl.h.animate(dt, 0, 'atm');
      g.hud.progress('Injection du mélange oxygène-acétylène', A.t / INJECT_T);
      if (rnd() < dt * 12) { const p = this.face(a, 1.0, 0.08); g.effects.puff(p.x, p.y, p.z, a.nx * 0.3, 0.15, a.nz * 0.3, 0.05, 0.35, 0.9, 0.12); }
      if (rnd() < dt * 2.5) g.audio.noiseBurst(0.5, 4200, 0.05, 0.5, 'highpass');
      if (this.seen(dt, 0.12, 11, 'gas')) return false;
      if (A.t >= INJECT_T) { this.stop(); this.injected(a); }
      return true;
    }
    if (A.what === 'fit' || A.what === 'pull') {
      pl.h.animate(dt, 0, 'atm');
      const T = A.what === 'fit' ? FIT_T : PULL_T;
      g.hud.progress(A.what === 'fit' ? 'Poser le faux lecteur et la caméra' : 'Démonter le skimmer', A.t / T);
      if (this.seen(dt, 0.06, 8, 'skim')) return false;
      if (A.t >= T) { this.stop(); if (A.what === 'fit') this.fitted(a); else this.pulled(a); }
      return true;
    }
    if (A.what === 'cash') {
      pl.h.animate(dt, 0, 'atm');
      // (a hooded man working through a pile of cards: people notice)
      if (pl.h.maskOn && this.seen(dt, 0.05, 10, 'cash')) return false;
      if (!pl.h.maskOn) A.filmed = true;
      this.cardT = (this.cardT || 0) + dt;
      const live = this.liveCards();
      g.hud.progress(`Carte clonée ${A.n + 1} · ${live} en poche`, this.cardT / CARD_T);
      if (this.cardT >= CARD_T) {
        this.cardT = 0;
        this.withdraw(a, A);
        if (!this.active) return false;
        if (!this.liveCards()) { this.stop(); this.endCash(A); return false; }
      }
      return true;
    }
    this.stop();
    return false;
  }

  // Someone sees what he is doing (per second chance for each who looks).
  // Seen, he may carry on: the witness is already calling.
  seen(dt, p, range, kind) {
    const g = this.game, pl = g.player, A = this.active;
    if (A.spotted || (A.seenT -= dt) > 0) return false;
    A.seenT = 0.5;
    for (const o of g.peds.list) {
      if (o.dead || o.inVehicle || o.rag || o.fly || o.ally || o.removed || !CALM.has(o.state)) continue;
      const dx = pl.x - o.x, dz = pl.z - o.z;
      if (Math.abs(dx) > range || Math.abs(dz) > range) continue;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.3) continue;
      if ((Math.sin(o.heading) * dx + Math.cos(o.heading) * dz) / d < 0.4) continue;
      const night = g.sky.night ? 0.6 : 1;
      if (rnd() > (o.cop ? 0.6 : p) * night) continue;
      if (!g.grid.lineOfSight(o.x, o.z, pl.x, pl.z)) continue;
      A.spotted = true;
      this.caught(o, kind);
      return false;
    }
    // (the city's cameras on the street: the CSU may see it too, once)
    if (!A.cctv && g.cctv && (kind !== 'cash' || pl.h.maskOn)) { A.cctv = true; g.cctv.crime(kind === 'gas' ? 2 : 1, pl.x, pl.z, kind === 'gas' ? 'vandalism' : 'theft', false); }
    return false;
  }

  caught(o, kind) {
    const g = this.game, pl = g.player;
    const lines = kind === 'gas' ? ['Hé ! Qu’est-ce que vous faites au distributeur ?!', 'Il trafique le distributeur ! Ça sent le gaz !', 'Appelez la police ! Il va le faire sauter !']
      : kind === 'cash' ? ['C’est louche, ça… Toutes ces cartes !', 'Il vide des comptes, celui-là !']
      : ['Il bricole le distributeur, là !', 'Hé, vous ! Qu’est-ce que vous mettez sur la fente ?'];
    if (g.speech) g.speech.say(o, rnd.pick(lines), { force: true });
    if (o.cop) { g.police.setWanted(Math.max(g.police.wanted, kind === 'gas' ? 2 : 1), pl.x, pl.z); g.police.lastCrime = 'theft'; }
    else g.police.crime(kind === 'gas' ? 2 : 1, pl.x, pl.z, kind === 'gas' ? 'vandalism' : 'theft');
    g.hud.toast(kind === 'gas' ? 'Repéré ! Un témoin appelle la police : finissez vite ou filez.' : 'Repéré ! Un témoin appelle la police.');
  }

  // ---- The gas attack -----------------------------------------------------------
  // The two bottles at the foot of the machine, a hose up to the slot:
  // oxygen (white shoulder) and acetylene (maroon), as the gas trade paints them.
  bottles(a, on) {
    const g = this.game;
    if (this.kitMesh) { this.kitMesh.removeFromParent(); this.kitMesh = null; }
    if (!on) return;
    if (!this.botGeo) {
      this.botGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.62, 12);
      this.shGeo = new THREE.SphereGeometry(0.09, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      this.botMat = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.5, metalness: 0.4 });
      this.oxMat = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.5 });
      this.acMat = new THREE.MeshStandardMaterial({ color: 0x6e1f22, roughness: 0.5 });
      this.hoseMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
    }
    const grp = new THREE.Group();
    [[-0.12, this.oxMat], [0.12, this.acMat]].forEach(([x, top]) => {
      const b = new THREE.Mesh(this.botGeo, this.botMat); b.position.set(x, 0.31, 0); b.castShadow = true;
      const s = new THREE.Mesh(this.shGeo, top); s.position.set(x, 0.62, 0);
      grp.add(b, s);
    });
    const ze = (a.wd || 0.48) - 0.07; // (the slot, from the bottles' line)
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.66, 0), new THREE.Vector3(0.05, 0.95, ze * 0.25), new THREE.Vector3(0.3, 1.05, ze * 0.78), new THREE.Vector3(0.5, 1.0, ze)]);
    grp.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.012, 5), this.hoseMat));
    const tx = -a.nz, tz = a.nx;
    grp.position.set(a.x - a.nx * 0.05 - tx * 0.5, 0, a.z - a.nz * 0.05 - tz * 0.5);
    grp.rotation.y = Math.atan2(a.nx, a.nz) + Math.PI;
    grp.traverse((o) => { o.userData.noBatch = true; });
    g.scene.add(grp);
    this.kitMesh = grp;
  }

  injected(a) {
    const g = this.game;
    this.kits--;
    this.gas = { a, t: 0 };
    g.hud.toast(`Le distributeur est plein de gaz. Éloignez-vous d’au moins ${FIRE_FROM} m, puis E pour la mise à feu (${GAS_LIFE} s avant que ça fuie).`);
    g.audio.beep();
  }

  fire() {
    const g = this.game, G = this.gas, a = G.a;
    this.gas = null;
    this.bottles(null, false);
    g.audio.tone(2200, 0.06, 0.05, 'square');
    this.blowMachine(a, 'gas');
  }

  // The front blown off (gas, or a block of plastic: systems/charges.js;
  // a solid charge is stronger, the safe holds less often, more notes burn).
  blowMachine(a, kind = 'gas') {
    const g = this.game;
    const solid = kind === 'c4';
    if (this.gas && this.gas.a === a) { this.gas = null; this.bottles(null, false); }
    const where = g.police.where(a.x, a.z);
    const p = this.face(a, 1.1, 0.3).clone();
    g.combat.blast(p, { radius: solid ? BLAST_R * 1.25 : BLAST_R, dmg: solid ? 190 : 140, from: 'player' });
    g.audio.noiseBurst(0.9, 300, 0.5, 0.7);
    this.stats.blown++;
    g.stats.atmBlown = (g.stats.atmBlown || 0) + 1;
    a.out = true;
    if (a.user) a.user = null;
    this.blown.set(a.key, this.nowAbs() + FIX_MIN);
    if (this.skims.has(a.key)) { this.skims.delete(a.key); this.showSkim(a, false); }
    this.wreck(a, true);
    // Notes in the air.
    const fx = a.nx, fz = a.nz;
    if (g.effects.initDebris && !g.effects.frag) g.effects.initDebris();
    for (let i = 0; i < 26; i++) {
      const n = NOTES[i % 4];
      const col = new THREE.Color(NOTE_COL[n]);
      g.effects.piece(g.effects.frag, p.x, p.y, p.z, fx * 1.6, fz * 1.6, fx * 2, fz * 2, 4, col, 0.13, 0.004);
    }
    // The safe: open, or it held.
    const held = rnd() < (solid ? 0.05 : 0.12);
    if (held) {
      this.stats.held++;
      g.hud.toast('Le coffre a tenu ! La façade est en miettes, mais pas un billet.');
    } else {
      const ink = rnd() < 0.55; // (this one fitted with ink)
      const n = rnd() < 0.3 ? 3 : 4;
      for (let i = 0; i < n; i++) this.drop(a, NOTES[i], ink && rnd() < 0.7, i, n, solid);
      g.hud.toast(ink ? 'Le coffre est ouvert… mais la machine était équipée d’encre : des cassettes sont maculées.' : 'Le coffre est ouvert : les cassettes sont sur le trottoir. Vite !');
    }
    // The noise was the city's, the machine's own alarm rings: the police
    // are called at once, and the bank's remote watch tells them what it is.
    g.police.crime(3, a.x, a.z, 'robbery');
    if (g.police.wanted < 2) g.police.report(2, a.x, a.z);
    g.police.lastCrime = 'robbery';
    this.watchCall = { t: rnd.range(14, 24), x: a.x, z: a.z, where };
    if (g.partner && g.partner.say) g.partner.say('joJewelOut', false, 10);
  }

  // A cassette on the pavement in front of the machine.
  drop(a, note, ink, i, n, solid = false) {
    const g = this.game;
    if (!this.cassGeo) {
      this.cassGeo = new THREE.BoxGeometry(0.3, 0.16, 0.42);
      this.cassMat = new THREE.MeshStandardMaterial({ color: 0x7d8288, roughness: 0.45, metalness: 0.65 });
      this.inkMat = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.6, metalness: 0.2 });
      this.bandGeo = new THREE.BoxGeometry(0.31, 0.05, 0.12);
    }
    const m = new THREE.Group();
    const body = new THREE.Mesh(this.cassGeo, ink ? this.inkMat : this.cassMat);
    body.position.y = 0.08; body.castShadow = true;
    const band = new THREE.Mesh(this.bandGeo, new THREE.MeshStandardMaterial({ color: NOTE_COL[note], roughness: 0.6 }));
    band.position.set(0, 0.13, 0.12);
    m.add(body, band);
    const side = (i - (n - 1) / 2) * 0.75 + rnd.range(-0.2, 0.2);
    const out = rnd.range(1.2, 2.6);
    const x = a.x + a.nx * out - a.nz * side, z = a.z + a.nz * out + a.nx * side;
    m.position.set(x, 0, z);
    m.rotation.set(0, rnd() * 6.28, rnd() < 0.3 ? Math.PI / 2 : 0);
    if (m.rotation.z) m.position.y = 0.07;
    m.traverse((o) => { o.userData.noBatch = true; });
    g.scene.add(m);
    // (what is in it: a cassette of 2,000 notes is the ceiling; a machine is never full)
    // (a solid charge burns a share of the notes)
    const value = Math.round(note * rnd.range(250, 650) * (solid ? rnd.range(0.7, 0.9) : 1) / 10) * 10;
    this.loose.push({ mesh: m, x, z, note, ink, value, t: g.time });
  }

  looseNear(pl) {
    if (!this.loose.length || pl.vehicle || pl.dead) return null;
    let best = null, bd = 1.5;
    for (const c of this.loose) { const d = dist(c.x, c.z, pl.x, pl.z); if (d < bd) { bd = d; best = c; } }
    return best;
  }

  grab(c) {
    const g = this.game;
    const i = this.loose.indexOf(c);
    if (i < 0) return;
    this.loose.splice(i, 1);
    c.mesh.removeFromParent();
    const amount = c.ink ? Math.round(c.value * 0.2 / 10) * 10 : c.value;
    if (g.bankJob) g.bankJob.add(amount, false, { door: { label: 'le distributeur' } }, true);
    this.stats.take += amount;
    g.stats.atmTake = (g.stats.atmTake || 0) + amount;
    if (c.ink) g.hud.toast(`Cassette de ${c.note} € maculée : ${formatMoney(c.value)} de billets violets. Sami les lavera pour un cinquième (${formatMoney(amount)}).`);
  }

  // The blown front: soot, the cavity of the safe, its door on the ground.
  wreck(a, fresh) {
    const g = this.game;
    if (this.wrecks.has(a.key)) return;
    if (!this.wreckMats) {
      this.wreckMats = {
        soot: new THREE.MeshBasicMaterial({ map: scorchTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
        hole: new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.9 }),
        steel: new THREE.MeshStandardMaterial({ color: 0x5f6468, roughness: 0.55, metalness: 0.7 }),
        burnt: new THREE.MeshStandardMaterial({ color: 0x2b2826, roughness: 0.8, metalness: 0.4 }),
      };
    }
    const M = this.wreckMats, grp = new THREE.Group();
    const yaw = Math.atan2(a.nx, a.nz);
    const w = (a.wd || 0.48) + 0.07;
    grp.position.set(a.x - a.nx * w, 0, a.z - a.nz * w);
    grp.rotation.y = yaw;
    const soot = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.8), M.soot);
    soot.position.set(0, 1.35, 0.17); soot.renderOrder = 2;
    const hole = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.95, 0.05), M.hole);
    hole.position.set(0, 1.25, 0.12);
    // (the torn edges of the front)
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.12), M.burnt);
    lip.position.set(0, 1.74, 0.16); lip.rotation.z = 0.12;
    const lip2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.1), M.burnt);
    lip2.position.set(-0.34, 1.2, 0.17); lip2.rotation.z = -0.08;
    // The safe door, thrown out and lying on the pavement.
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.85), M.steel);
    door.position.set(0.7, 0.03, 1.6); door.rotation.set(0.05, 0.6, 0.12); door.castShadow = true;
    grp.add(soot, hole, lip, lip2, door);
    grp.traverse((o) => { o.userData.noBatch = true; });
    g.scene.add(grp);
    this.wrecks.set(a.key, grp);
    if (a.own) a.own.visible = false;
    if (fresh) this.smokeT = { a, t: 70 };
  }

  mend(a) {
    const m = this.wrecks.get(a.key);
    if (m) { m.removeFromParent(); this.wrecks.delete(a.key); }
    this.blown.delete(a.key);
    a.out = false;
    if (a.own) a.own.visible = true;
  }

  // ---- The skimmer ---------------------------------------------------------------
  fitted(a) {
    const g = this.game, pl = g.player;
    this.skimKits--;
    this.skims.set(a.key, { cards: 0, t0: this.nowAbs(), face: !pl.h.maskOn, last: this.nowAbs() });
    this.showSkim(a, true);
    this.stats.fitted++;
    g.audio.click();
    g.hud.toast('Skimmer posé : chaque client de ce distributeur vous laisse une copie de sa carte. Revenez la chercher (E).');
  }

  pulled(a) {
    const g = this.game, S = this.skims.get(a.key);
    if (!S) return;
    this.skims.delete(a.key);
    this.showSkim(a, false);
    this.skimKits = Math.min(SKIM_MAX, this.skimKits + 1);
    const now = this.nowAbs();
    // (each card read at its own time: spread from the fitting to now)
    for (let i = 0; i < S.cards; i++) this.cards.push(Math.round(S.t0 + (now - S.t0) * ((i + 1) / (S.cards + 1))));
    this.stats.cards += S.cards;
    g.audio.click();
    g.hud.toast(S.cards ? `${S.cards} carte${S.cards > 1 ? 's' : ''} copiée${S.cards > 1 ? 's' : ''}. Videz-les à un distributeur (E) ou revendez-les à Karim. Faites vite : les titulaires font opposition.` : 'Personne n’a retiré d’argent ici. Le skimmer est de nouveau dans votre poche.');
  }

  showSkim(a, on) {
    const g = this.game;
    const old = this.skimMeshes.get(a.key);
    if (old) { old.removeFromParent(); this.skimMeshes.delete(a.key); }
    if (!on) return;
    if (!this.skimGeo) {
      this.skimGeo = new THREE.BoxGeometry(0.12, 0.07, 0.06);
      this.skimMat = new THREE.MeshStandardMaterial({ color: 0x8c9195, roughness: 0.4, metalness: 0.6 });
    }
    const m = new THREE.Mesh(this.skimGeo, this.skimMat);
    const w = (a.wd || 0.48) - 0.03;
    m.position.set(a.x - a.nx * w, 1.34, a.z - a.nz * w);
    m.rotation.y = Math.atan2(a.nx, a.nz);
    // (over the card mouth, right of the keypad)
    m.position.x += a.nz * 0.16; m.position.z -= a.nx * 0.16;
    m.userData.noBatch = true;
    g.scene.add(m);
    this.skimMeshes.set(a.key, m);
  }

  // A customer of a skimmed machine (peds.js, the end of 'atm').
  skimmed(a) {
    const S = a && a.key ? this.skims.get(a.key) : null;
    if (!S || S.cards >= SKIM_CAP) return;
    S.cards++;
  }

  found(a, how) {
    const g = this.game, S = this.skims.get(a.key);
    if (!S) return;
    this.skims.delete(a.key);
    this.showSkim(a, false);
    this.stats.found++;
    const where = g.police.where(a.x, a.z);
    const msg = how === 'transit' ? `Les convoyeurs ont trouvé ton skimmer, ${where}, en rechargeant la machine. ${S.cards} cartes perdues.`
      : `La banque a repéré ton faux lecteur, ${where}. Il est sous scellés, ${S.cards} cartes avec.`;
    g.phone.text('Karim (CSU)', msg + (S.face ? ' Et sur la vidéo de la pose, on te voit bien. T’es fiché.' : ' Heureusement t’avais la cagoule sur la vidéo.'));
    if (S.face && g.cctv) g.cctv.faceT = Math.max(g.cctv.faceT, g.time + 600);
  }

  // ---- The cloned cards ----------------------------------------------------------
  withdraw(a, A) {
    const g = this.game, pl = g.player, now = this.nowAbs();
    // (the freshest first: the old ones are the ones stopped)
    let i = -1, best = -Infinity;
    for (let k = 0; k < this.cards.length; k++) if (now - this.cards[k] < CARD_LIFE && this.cards[k] > best) { best = this.cards[k]; i = k; }
    if (i < 0) return;
    this.cards.splice(i, 1);
    A.n++;
    if (this.runAt !== a.key) { this.runAt = a.key; this.runN = 0; }
    this.runN++;
    const age = (now - best) / CARD_LIFE;
    if (rnd() < 0.12 + age * 0.35) {
      this.stats.swallowed++;
      g.audio.tone(330, 0.3, 0.06, 'square');
      g.hud.toast('« Carte retenue. Veuillez contacter votre agence. » Celle-là était déjà en opposition.');
    } else {
      // (the card's ceiling, what the owner has left of it this week)
      const ceil = rnd.pick([300, 300, 500, 500, 500, 800, 1000]);
      const amount = Math.max(40, Math.round(ceil * rnd.range(0.45, 1) / 20) * 20);
      g.addMoney(amount);
      this.stats.cashed += amount;
      g.stats.cardCash = (g.stats.cardCash || 0) + amount;
      g.audio.cash();
      g.hud.toast(`Code bon : ${formatMoney(amount)} en billets de 20 et de 50.`);
    }
    // Too many cards in a row at one machine: the bank's fraud watch.
    if (this.runN >= 5 && rnd() < 0.3 + (this.runN - 5) * 0.12) {
      this.stop();
      this.runN = 0;
      g.hud.toast('Le distributeur se bloque : la surveillance anti-fraude de la banque a vu passer trop de cartes. Partez !');
      g.police.report(1, a.x, a.z);
      g.police.lastCrime = 'theft';
      this.endCash(A);
    }
    void pl;
  }

  endCash(A) {
    const g = this.game;
    // The machine's own camera: a bare face is on the pictures the bank hands over.
    if (A.filmed && A.n > 0 && g.cctv) {
      this.filmT = 30;
    }
  }

  // ---- Shops, phone ----------------------------------------------------------------
  // Marcel's counter at the Arsenal (pickups.openShop 'armurerie').
  arsenalRows(items, buy) {
    if (this.kits >= KIT_MAX) items.push({ label: `Kit d’attaque au gaz (${this.kits}/${KIT_MAX}, plus de place)`, tag: 'Plein', action: () => false });
    else items.push({ label: `Kit d’attaque au gaz : oxygène, acétylène, allumeur à distance (${this.kits}/${KIT_MAX})`, price: KIT_PRICE, action: buy(KIT_PRICE, () => {
      this.kits++;
      if (!this.kitTold) { this.kitTold = true; this.game.hud.toast('Marcel : « Le tuyau dans la bouche à billets, tu remplis, tu t’éloignes, et boum. Pas de clope à côté. »'); }
    }) });
  }

  // Karim's line (cctv.phoneCall).
  karimRows(phone) {
    const g = this.game;
    const live = this.liveCards();
    phone.row('Kit de skimmer', `Faux lecteur et caméra trou d’épingle · ${this.skimKits}/${SKIM_MAX} en poche${this.skims.size ? ` · ${this.skims.size} posé${this.skims.size > 1 ? 's' : ''}` : ''}`, formatMoney(SKIM_PRICE), () => this.buySkimmer());
    if (live) phone.row(`Revendre mes cartes clonées (${live})`, `${CARD_BUY} € la carte, sans risque`, formatMoney(live * CARD_BUY), () => this.sellCards());
  }

  buySkimmer() {
    const g = this.game;
    const no = (t) => { g.audio.fail(); g.hud.toast(`Karim : « ${t} »`); };
    if (this.skimKits >= SKIM_MAX) return no('T’en as déjà trois sur toi. Pose-les d’abord.');
    if (g.money < SKIM_PRICE) return no('Reviens avec du liquide.');
    g.addMoney(-SKIM_PRICE);
    this.skimKits++;
    g.audio.pass();
    g.hud.toast('Karim : « Je te le laisse au coin de la rue, dans un sac de la Fnac. Pose-le là où il y a du passage, et pas sous mes caméras. »');
    g.phone.close();
  }

  sellCards() {
    const g = this.game, now = this.nowAbs();
    const live = this.cards.filter((t) => now - t < CARD_LIFE).length;
    if (!live) return;
    this.cards = this.cards.filter((t) => now - t >= CARD_LIFE);
    const cash = live * CARD_BUY;
    g.addMoney(cash);
    g.audio.cash();
    g.hud.toast(`Karim : « ${live} cartes, ${formatMoney(cash)}. Mon gars les revend sur son forum avant l’opposition. »`);
    g.phone.close();
  }

  tell() {
    const g = this.game;
    this.told = true;
    g.phone.text('Karim (CSU)', 'Les distributeurs, j’en vois des dizaines sur mes écrans toute la nuit. Deux écoles. Les discrets posent un skimmer, un faux lecteur avec une caméra, et ramassent les cartes : j’en vends, 450 balles. Les bourrins font sauter la machine au gaz : Marcel a les bouteilles à l’Arsenal. Ça rapporte, mais la banque appelle les flics dans la demi-minute, et méfie-toi de l’encre dans les cassettes.');
  }

  // ---- Each frame -------------------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player;
    const A = this.ensure();
    if (!A.length) return;
    // Karim's word, once the story is under way and he is a contact.
    if (!this.told && g.cctv && g.cctv.told && g.missions.index >= 2) {
      this.tellT += dt;
      if (this.tellT > 200) this.tell();
    }
    // The gas waiting for the spark.
    if (this.gas) {
      const G = this.gas;
      G.t += dt;
      if (rnd() < dt * 3) { const p = this.face(G.a, 1.0, 0.1); g.effects.puff(p.x, p.y, p.z, G.a.nx * 0.2, 0.1, G.a.nz * 0.2, 0.05, 0.4, 1.0, 0.08); }
      if (G.t > GAS_LIFE) { this.gas = null; this.bottles(null, false); g.hud.toast('Le gaz s’est dissipé : la charge est perdue.'); }
      else if (pl.dead) { this.gas = null; this.bottles(null, false); }
    }
    // The bank's remote watch: the police are on their way.
    if (this.watchCall && (this.watchCall.t -= dt) <= 0) {
      const W = this.watchCall;
      this.watchCall = null;
      if (g.police.wanted < 3) g.police.report(3, W.x, W.z);
      g.police.radio(`Télésurveillance bancaire : attaque à l’explosif d’un distributeur, ${W.where}. Individus en fuite.`, 0);
    }
    // The blown front smoulders.
    if (this.smokeT) {
      const S = this.smokeT;
      S.t -= dt;
      if (S.t <= 0) this.smokeT = null;
      else if (rnd() < dt * (1.5 + S.t / 20) && dist(S.a.x, S.a.z, pl.x, pl.z) < 160) g.effects.smoke(this.face(S.a, 1.3, 0.35).clone(), 0.18, 0.7);
    }
    // Cassettes nobody took: gone with the police after a while.
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const c = this.loose[i];
      if (g.time - c.t > 240 || dist(c.x, c.z, pl.x, pl.z) > 260) { c.mesh.removeFromParent(); this.loose.splice(i, 1); }
    }
    // The bank hands the pictures of his bare face to the police.
    if (this.filmT > 0 && (this.filmT -= dt) <= 0 && g.cctv) {
      if (!g.cctv.filed) g.hud.toast('La banque a transmis les images de la caméra du distributeur : votre visage est fiché.');
      g.cctv.faceT = Math.max(g.cctv.faceT, g.time + 600);
    }
    // Once a second: game time for the machines.
    if ((this.tickT -= dt) > 0) return;
    this.tickT = 1;
    const now = this.nowAbs();
    if (this.abs < 0 || now < this.abs || now - this.abs > 1440 * 4) this.abs = now;
    const mins = now - this.abs;
    if (mins <= 0) return;
    this.abs = now;
    const hour = g.sky.time;
    const rate = hour >= 8 && hour < 20 ? 2.2 : hour >= 20 && hour < 23 ? 1 : 0.2; // customers an hour, away from him
    for (const a of A) {
      if (a.out && this.blown.get(a.key) <= now) this.mend(a);
      const S = this.skims.get(a.key);
      if (!S) continue;
      // (where the street's people are drawn, they are the customers)
      if (dist(a.x, a.z, pl.x, pl.z) > 110) for (let m = 0; m < Math.min(mins, 600); m++) if (rnd() < rate / 60 && S.cards < SKIM_CAP) S.cards++;
      // The bank's checks.
      if (rnd() < 1 - Math.pow(1 - 0.035, mins / 60)) this.found(a, 'bank');
    }
  }

  drawMinimap(dot) {
    if (!this.kits && !this.skimKits && !this.skims.size && !this.liveCards() && !this.loose.length) return;
    const pl = this.game.player, px = pl.vehicle ? pl.vehicle.x : pl.x, pz = pl.vehicle ? pl.vehicle.z : pl.z;
    for (const a of this.ensure()) {
      if (Math.abs(a.x - px) > 300 || Math.abs(a.z - pz) > 300) continue;
      const S = this.skims.has(a.key);
      dot(a.x, a.z, S ? 3.2 : 2.4, a.out ? '#6d6d6d' : S ? '#b35cff' : '#2fbf71', '#141414');
    }
    for (const c of this.loose) dot(c.x, c.z, 2.2, '#f2b81a', '#141414');
  }
}

export { KIT_PRICE, SKIM_PRICE, CARD_BUY };
