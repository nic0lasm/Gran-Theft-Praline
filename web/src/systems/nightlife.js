// Lyon by night: the city's real night clubs (OpenStreetMap, their fronts in
// realShops.js, their doors in interiors.placeClubs) open at their real
// hours (osmShops.json "h", else Thursday to Saturday, 23 h to 5 h). While
// one is open, near the player: a bouncer at the door, a queue behind a
// red rope, smokers on the pavement, the bass through the walls; people
// let in one by one, some turned away; at closing time the crowd spills
// out on to the street. At the door the bouncer looks the player over
// (police after him, a balaclava, a gun in hand, covered in blood, too
// drunk, short of the entry fee). Inside (clubDefs.js): the beat of what
// the club plays drives the lights, the dancers and the dance mini-game.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { parseHours, isOpen } from '../world/openingHours.js';
import { STATIONS, onAir, musicUrl } from './radio.js';
import { Track } from '../audio/stream.js';
import { rand, dist, dampAngle, clamp, hashString } from '../util.js';
import { rageBrain } from './roadRage.js';
import { FLOOR } from './clubDefs.js';

const DEFAULT_HOURS = 'Th-Sa 23:00-05:00';
const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
// What each club plays (the stations of radio.js): électro by default.
const STATION_OF = [[/queen|vertige|fiesta|salsa/i, 'fourviere'], [/pub|tropicale|raspoutine/i, 'gones']];
const NEAR = 110, FAR = 150;

// The rope, its posts and the carpet: three meshes per club, made at load.
let KIT_MATS = null;
function kitMats() {
  return KIT_MATS || (KIT_MATS = {
    post: new THREE.MeshStandardMaterial({ color: 0xd9d4c4, metalness: 0.9, roughness: 0.22 }),
    rope: new THREE.MeshStandardMaterial({ color: 0x7a0b12, roughness: 0.75 }),
    carpet: new THREE.MeshStandardMaterial({ color: 0x5c0a12, roughness: 0.95 }),
    neon: new THREE.MeshStandardMaterial({ color: 0x330018, emissive: 0xff2a9a, emissiveIntensity: 2.4, roughness: 0.4 }),
  });
}

function bouncerBrain(p, dt) {
  const g = p.game, c = p.clubOf, pl = g.player;
  if (!c) return;
  if (p.hurtBy || p.state === 'flee') {
    // Hit: he hits back.
    p.brain = rageBrain; p.rageT = 0; p.rageCd = 0.9; p.persistent = false; c.bouncer = null;
    return;
  }
  if (p.state === 'hands') { p.speed = 0; p.anim = 'hands'; p.heading = p.vh = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 6, dt); return; }
  const d = dist(p.x, p.z, c.post.x, c.post.z);
  if (d > 0.2) {
    const a = Math.atan2(c.post.x - p.x, c.post.z - p.z);
    p.heading = dampAngle(p.heading, a, 8, dt); p.speed = 1.2; p.anim = 'walk';
    const k = Math.min(1, 1.2 * dt / d);
    p.x += (c.post.x - p.x) * k; p.z += (c.post.z - p.z) * k; p.moved = true;
    return;
  }
  p.speed = 0;
  const dp = dist(p.x, p.z, pl.x, pl.z);
  const look = dp < 6 && !pl.vehicle ? Math.atan2(pl.x - p.x, pl.z - p.z) : c.faceStreet;
  p.heading = p.vh = dampAngle(p.heading, look, 3, dt);
  if (c.sayT > 0) { c.sayT -= dt; p.anim = 'talk'; } else p.anim = c.waveT > 0 ? 'hail' : 'idle';
  if (c.waveT > 0) c.waveT -= dt;
}

function queueBrain(q, dt) {
  const g = q.game, Q = q.cq, c = Q && Q.club;
  if (!c || q.hurtBy || q.state === 'flee' || q.state === 'hands') { g.nightlife.release(q); return; }
  let tx, tz, last = false;
  if (Q.go === 'in') { tx = c.doorIn.x; tz = c.doorIn.z; last = true; }
  else if (Q.go === 'smoke') { tx = Q.spot.x; tz = Q.spot.z; }
  else {
    const i = c.q.indexOf(q);
    if (i < 0) { g.nightlife.release(q); return; }
    const s = c.slots[Math.min(i, c.slots.length - 1)];
    tx = s.x; tz = s.z;
  }
  const d = dist(q.x, q.z, tx, tz);
  if (d > 0.22) {
    q.speed = d > 6 ? 1.5 : 1.15; q.anim = 'walk';
    const want = Math.atan2(tx - q.x, tz - q.z);
    if (d < 4 && g.grid.clearPath(q.x, q.z, tx, tz, 0.25)) {
      q.heading = dampAngle(q.heading, want, 8, dt);
      const k = Math.min(1, q.speed * dt / d);
      q.x += (tx - q.x) * k; q.z += (tz - q.z) * k; q.moved = true;
    } else {
      q.heading = dampAngle(q.heading, q.steerFree(want, true, 1.2), 8, dt);
      if (!q.move(dt, true)) q.heading = q.steerFree(q.heading + 1, true);
    }
    // (stuck on the way, out of sight: there at once)
    Q.stuckT = d >= (Q.lastD ?? 1e9) - 0.002 ? (Q.stuckT || 0) + dt : 0;
    Q.lastD = d;
    if (Q.stuckT > 6 && !g.nightlife.seen(q.x, q.z) && !g.nightlife.seen(tx, tz)) { q.x = tx; q.z = tz; Q.stuckT = 0; }
    if (last && d < 0.7) g.nightlife.inside(q);
    return;
  }
  if (last) { g.nightlife.inside(q); return; }
  q.speed = 0;
  q.heading = dampAngle(q.heading, Q.go === 'smoke' ? Q.spot.h : Math.atan2(c.doorIn.x - q.x, c.doorIn.z - q.z) + (Q.turn || 0), 4, dt);
  if ((Q.poseT -= dt) <= 0) {
    Q.poseT = rand.range(5, 12);
    Q.pose = Q.go === 'smoke' ? 'smoke' : rand.pick(['idle', 'idle', 'talk', 'phone', 'talk']);
    Q.turn = Q.pose === 'talk' ? rand.pick([-1.4, 1.4, 2.6]) : rand.range(-0.3, 0.3);
  }
  q.anim = Q.pose;
}

export class Nightlife {
  constructor(game) {
    this.game = game;
    this.clubs = [];
    this.openT = 0;
    this.beat = 0; this.bpm = 124; this.drop = 0; this.hype = 0;
    this.track = null; this.station = null; this.doorK = 0;
  }

  // ---- The clubs (interiors.placeClubs, at load) ---------------------------
  setup(shops) {
    const g = this.game, grid = g.grid, M = kitMats();
    for (const shop of shops) {
      const c = shop.club, h = hashString(c.name);
      c.shop = shop;
      c.week = parseHours(c.hours) || parseHours(DEFAULT_HOURS);
      c.station = (STATION_OF.find(([re]) => re.test(c.name)) || [null, 'canut'])[1];
      c.price = [10, 15, 20][h % 3];
      c.q = []; c.smokers = []; c.bouncer = null; c.active = false; c.open = false;
      c.letT = 4; c.arriveT = 6; c.sayT = 0; c.waveT = 0;
      c.faceStreet = Math.atan2(c.nx, c.nz);
      const P = (u, d) => ({ x: c.wx + c.tx * u + c.nx * d, z: c.wz + c.tz * u + c.nz * d });
      const free = (o) => !grid.blocked(o.x, o.z) && !grid.isRoad(o.x, o.z) && grid.reachable(o.x, o.z);
      // The queue along the wall on one side of the door, the bouncer on the other.
      let best = null;
      for (const sg of [-1, 1]) {
        const slots = [];
        for (let i = 0; i < 8; i++) {
          const o = P(sg * (1.15 + i * 0.72), 0.8);
          if (!free(o)) break;
          slots.push(o);
        }
        if (!best || slots.length > best.slots.length) best = { sg, slots };
      }
      c.sg = best.sg; c.slots = best.slots;
      c.post = P(-c.sg * 0.95, 0.75);
      if (!free(c.post)) c.post = P(-c.sg * 0.95, 1.4);
      c.doorIn = P(0, 0.35);
      c.smokeSpots = [P(-c.sg * 2.4, 1.1), P(-c.sg * 3.1, 0.9)].filter(free).map((o) => ({ ...o, h: c.faceStreet + rand.range(-1.2, 1.2) }));
      // The kit: chrome posts and a red rope along the queue, a carpet at the door.
      const posts = [], ropes = [], carpet = [];
      const n = c.slots.length;
      if (n) {
        const u0 = c.sg * 0.85, u1 = c.sg * (1.15 + (n - 1) * 0.72 + 0.4);
        const k = Math.max(1, Math.round(Math.abs(u1 - u0) / 1.5));
        let prev = null;
        for (let i = 0; i <= k; i++) {
          const o = P(u0 + (u1 - u0) * i / k, 1.45);
          const y0 = 0;
          const post = new THREE.CylinderGeometry(0.028, 0.028, 0.92, 8); post.translate(o.x, y0 + 0.46, o.z); posts.push(post);
          const base = new THREE.CylinderGeometry(0.15, 0.17, 0.04, 14); base.translate(o.x, y0 + 0.02, o.z); posts.push(base);
          const top = new THREE.SphereGeometry(0.045, 10, 6); top.translate(o.x, y0 + 0.94, o.z); posts.push(top);
          if (prev) {
            const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(prev.x, 0.86, prev.z), new THREE.Vector3((prev.x + o.x) / 2, 0.62, (prev.z + o.z) / 2), new THREE.Vector3(o.x, 0.86, o.z));
            ropes.push(new THREE.TubeGeometry(curve, 10, 0.022, 6));
          }
          prev = o;
        }
      }
      const cw = new THREE.PlaneGeometry(1.3, 1.9);
      cw.rotateX(-Math.PI / 2); cw.rotateY(Math.atan2(c.nx, c.nz));
      const cp = P(0, 0.95); cw.translate(cp.x, 0.025, cp.z); carpet.push(cw);
      // A pink neon tube over the door (above the fascia).
      const neon = [];
      for (const [w, y] of [[2.0, 4.3], [1.4, 4.43]]) {
        const tube = new THREE.CylinderGeometry(0.03, 0.03, w, 8);
        tube.rotateZ(Math.PI / 2); tube.rotateY(Math.atan2(c.nx, c.nz));
        const np = P(0, 0.14); tube.translate(np.x, y, np.z); neon.push(tube);
      }
      const group = new THREE.Group();
      group.name = 'club-' + c.name;
      for (const [list, mat, cast] of [[posts, M.post, true], [ropes, M.rope, true], [carpet, M.carpet, false], [neon, M.neon, false]]) {
        if (!list.length) continue;
        const geo = mergeGeometries(list.map((q) => q.index ? q.toNonIndexed() : q));
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = cast; m.receiveShadow = true;
        group.add(m);
      }
      group.visible = false;
      g.scene.add(group);
      c.kit = group;
      this.clubs.push(c);
    }
  }

  // ---- Hours ----------------------------------------------------------------
  // The day the night began (a night past midnight belongs to the evening before).
  nightKey() {
    const s = this.game.sky;
    return Math.floor(s.date.getTime() / 864e5) - (s.time < 12 ? 1 : 0);
  }

  nextOpen(c) {
    const s = this.game.sky, now = s.time, wd = s.weekday;
    for (let k = 0; k < 8; k++) {
      const d = (wd + k) % 7;
      for (const [a] of c.week[d]) {
        if (k === 0 && a <= now) continue;
        const hh = Math.floor(a), mm = Math.round((a - hh) * 60);
        const at = `${hh} h${mm ? String(mm).padStart(2, '0') : ''}`;
        return k === 0 ? `ce soir à ${at}` : k === 1 ? `demain à ${at}` : `${DAY_NAMES[d]} à ${at}`;
      }
    }
    return 'bientôt';
  }

  doorHelp(shop) {
    const c = shop.club;
    if (!c.open) return `${c.name} — fermé, ouvre ${this.nextOpen(c)}`;
    const paid = c.stamp === this.nightKey();
    return `E : entrer — ${c.name}${paid ? '' : ` (${this.fee(c)} €)`}`;
  }

  fee(c) {
    const P = this.game.partner;
    return c.price * (P && P.active && P.st === 'with' && dist(P.p.x, P.p.z, this.game.player.x, this.game.player.z) < 14 ? 2 : 1);
  }

  // ---- The door ---------------------------------------------------------------
  // The bouncer's say (interiors.enter): true lets him in.
  admit(shop) {
    const g = this.game, pl = g.player, c = shop.club, hud = g.hud;
    const no = (kind, msg) => {
      if (c.bouncer) { g.speech.say(c.bouncer, kind, { force: true }); c.sayT = 1.6; }
      else hud.toast(msg);
      g.audio.fail();
      return false;
    };
    if (!c.open) { hud.toast(`${c.name} : fermé. Ouvre ${this.nextOpen(c)}.`); return false; }
    if (c.stamp === this.nightKey()) { if (c.bouncer) { g.speech.say(c.bouncer, 'clubBack', { cd: 20 }); c.sayT = 1; } return true; }
    const b = c.bouncer;
    if (b && !b.dead && !b.removed && b.brain === bouncerBrain) {
      if (g.police.wanted > 0) return no('clubNoCops', 'Pas ce soir.');
      if (pl.h.maskOn) return no('clubNoMask', 'La cagoule, non.');
      // (tenue correcte exigée: no tracksuit, no fatigues, systems/wardrobe.js)
      if (g.wardrobe && g.wardrobe.sloppy()) return no('clubNoDress', 'Tenue correcte exigée.');
      if (pl.weapon !== 'fists' && pl.h.gun.visible) return no('clubNoGun', 'Pas d’arme.');
      if ((pl.stains && pl.stains.amount > 0.6) || pl.health < 35) return no('clubNoBlood', 'Pas dans cet état.');
      if ((g.cam.drunk || 0) > 70) return no('clubNoDrunk', 'Trop bu.');
    }
    const fee = this.fee(c);
    if (g.money < fee) return no('clubNoMoney', `L’entrée, c’est ${fee} €.`);
    g.addMoney(-fee); g.audio.cash();
    c.stamp = this.nightKey();
    if (b && !b.dead && !b.removed) { g.speech.say(b, 'clubOk', { force: true }); c.sayT = 1.2; }
    hud.toast(`${c.name} : entrée ${fee} €, un tampon sur le poignet.`);
    g.stats.clubs = (g.stats.clubs || 0) + 1;
    this.doorK = 1;
    return true;
  }

  // ---- People at the door -----------------------------------------------------
  seen(x, z) {
    const g = this.game, cam = g.camera.position, dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz);
    if (d < 6) return true;
    if (d > 140) return false;
    return -(dx * Math.sin(g.cam.yaw) + dz * Math.cos(g.cam.yaw)) > 0.25 * d && g.grid.lineOfSight(cam.x, cam.z, x, z);
  }

  outfit() {
    // Dressed for a night out: dark or bright, no shopping, no umbrella.
    const o = { ...randomOutfit(), shopping: null, bag: null, cup: null };
    if (rand() < 0.5) o.jacket = rand.pick([0x111111, 0x1b1b1b, 0x2a1a2e, 0x3b0d1a, null]);
    return o;
  }

  addQueuer(c, at, go = null) {
    const g = this.game;
    const q = new Ped(g, at.x, at.z, { outfit: this.outfit(), persistent: true });
    q.heading = q.vh = Math.atan2(c.doorIn.x - at.x, c.doorIn.z - at.z);
    q.brain = queueBrain;
    q.cq = { club: c, go, pose: 'idle', poseT: rand.range(0, 4), turn: 0, spot: null };
    g.peds.list.push(q);
    return q;
  }

  activate(c, d) {
    const g = this.game;
    c.active = true;
    c.kit.visible = true;
    const o = { ...randomOutfit(), top: 0x111111, jacket: 0x0b0b0b, bottom: 0x141414, legs: 'pants', hat: null, bag: null, shopping: null, female: false, hairStyle: 'bald', beard: rand() < 0.6, matchLook: true };
    const b = new Ped(g, c.post.x, c.post.z, { outfit: o, persistent: true, name: 'Le videur' });
    b.heading = b.vh = c.faceStreet; b.brain = bouncerBrain; b.clubOf = c; b.health = 140; b.bold = true;
    g.peds.list.push(b);
    c.bouncer = b;
    // A queue already there (he arrives from far off), busier at the weekend.
    const wkd = g.sky.weekday >= 4;
    const n = Math.min(c.slots.length, rand.int(wkd ? 3 : 1, wkd ? 8 : 4));
    for (let i = 0; i < n; i++) c.q.push(this.addQueuer(c, c.slots[i]));
    for (const s of c.smokeSpots) if (rand() < 0.6) { const q = this.addQueuer(c, s, 'smoke'); q.cq.spot = s; c.smokers.push(q); }
    void d;
  }

  removePed(q) {
    if (!q || q.removed) return;
    if (q.dead) return; // (the body stays where it fell)
    q.remove();
    const L = this.game.peds.list, i = L.indexOf(q);
    if (i >= 0) L.splice(i, 1);
  }

  deactivate(c) {
    c.active = false;
    c.kit.visible = false;
    if (c.bouncer && c.bouncer.brain === bouncerBrain) this.removePed(c.bouncer);
    c.bouncer = null;
    for (const q of [...c.q, ...c.smokers]) if (q.brain === queueBrain) this.removePed(q);
    c.q = []; c.smokers = [];
  }

  // A queuer off the queue: an ordinary walker again.
  release(q) {
    const c = q.cq && q.cq.club;
    if (c) { let i = c.q.indexOf(q); if (i >= 0) c.q.splice(i, 1); i = c.smokers.indexOf(q); if (i >= 0) c.smokers.splice(i, 1); }
    q.cq = null;
    if (q.brain === queueBrain) q.brain = null;
    q.persistent = false;
    if (!q.dead && !q.rag && q.state !== 'flee' && q.state !== 'hands') { q.state = 'wander'; q.timer = rand.range(2, 5); }
  }

  // In through the door.
  inside(q) {
    const c = q.cq.club;
    this.release(q);
    this.removePed(q);
    this.doorK = Math.max(this.doorK, c && dist(c.wx, c.wz, this.game.player.x, this.game.player.z) < 25 ? 0.8 : 0);
  }

  // Closing time: the crowd comes out, some unsteady; the queue goes home.
  closing(c) {
    const g = this.game, pl = g.player;
    if (!c.active) return;
    for (const q of [...c.q, ...c.smokers]) this.release(q);
    if (c.bouncer && c.bouncer.brain === bouncerBrain) { c.bouncer.brain = null; c.bouncer.persistent = false; c.bouncer.state = 'wander'; }
    c.bouncer = null;
    c.kit.visible = false;
    c.active = false;
    if (dist(c.wx, c.wz, pl.x, pl.z) > 90) return;
    const n = rand.int(5, 9);
    for (let i = 0; i < n; i++) {
      const u = rand.range(-1.5, 1.5), dd = rand.range(0.6, 2.4);
      const x = c.wx + c.tx * u + c.nx * dd, z = c.wz + c.tz * u + c.nz * dd;
      if (g.grid.blocked(x, z)) continue;
      const p = new Ped(g, x, z, { outfit: this.outfit() });
      p.heading = p.vh = c.faceStreet + rand.range(-1.4, 1.4);
      p.state = 'wander'; p.timer = rand.range(3, 8);
      if (rand() < 0.45) { p.drunk = { k: rand.range(0.55, 1), stumbleT: rand.range(5, 14), singT: rand.range(2, 9) }; p.walkSpeed = rand.range(0.75, 1.05); p.h.drunkK = p.drunk.k; p.h.drunkPh = rand() * 6.28; }
      g.peds.list.push(p);
      if (i === 0 && g.speech) g.speech.say(p, 'clubOut', { force: true });
    }
  }

  // The door's life while it is open: in one by one, some turned away,
  // new arrivals walking up, the odd smoker.
  tend(c, dt) {
    const g = this.game;
    c.q = c.q.filter((q) => !q.removed && q.cq && q.cq.club === c);
    c.smokers = c.smokers.filter((q) => !q.removed && q.cq && q.cq.club === c);
    const b = c.bouncer;
    if (b && (b.removed || b.dead || b.brain !== bouncerBrain)) c.bouncer = null;
    if ((c.letT -= dt) <= 0) {
      c.letT = rand.range(6, 14);
      const q = c.q[0];
      if (q && c.bouncer && dist(q.x, q.z, c.slots[0].x, c.slots[0].z) < 0.6) {
        if (rand() < 0.86) { q.cq.go = 'in'; c.q.shift(); c.waveT = 1.2; }
        else {
          // Turned away.
          g.speech.say(c.bouncer, 'clubRefuse', { cd: 3 }); c.sayT = 1.6;
          this.release(q);
          q.heading = q.vh = c.faceStreet + c.sg * 1.2;
          setTimeout(() => { if (!q.removed && !q.dead) g.speech.say(q, 'clubMoan', { cd: 3 }); }, 1600);
        }
      }
    }
    if ((c.arriveT -= dt) <= 0) {
      c.arriveT = rand.range(7, 18) * (g.sky.weekday >= 4 ? 0.7 : 1.3);
      if (c.q.length < c.slots.length) {
        // From up the street, out of sight.
        for (let k = 0; k < 8; k++) {
          const a = rand() * Math.PI * 2, r = rand.range(28, 55);
          const L = g.grid.landing(c.wx + Math.sin(a) * r, c.wz + Math.cos(a) * r, 8);
          if (!L || !g.grid.reachable(L.x, L.z) || g.grid.isRoad(L.x, L.z) || this.seen(L.x, L.z)) continue;
          c.q.push(this.addQueuer(c, L));
          break;
        }
      }
    }
    // A smoker goes back in, another comes out.
    if (c.smokeSpots.length && rand() < dt * 0.02) {
      const q = c.smokers[0];
      if (q && rand() < 0.5) { q.cq.go = 'in'; c.smokers.shift(); }
      else if (c.smokers.length < c.smokeSpots.length) {
        const s = c.smokeSpots.find((sp) => !c.smokers.some((o) => o.cq.spot === sp));
        if (s) { const q2 = this.addQueuer(c, c.doorIn, 'smoke'); q2.cq.spot = s; c.smokers.push(q2); }
      }
    }
  }

  // ---- Inside ----------------------------------------------------------------
  onFloor(lx, lz) { return lx > FLOOR.x0 && lx < FLOOR.x1 && lz > FLOOR.z0 && lz < FLOOR.z1; }

  // The dance mini-game: E on the beat, as the cursor reaches the zone; the
  // floor warms up with each one caught.
  dance(s) {
    const g = this.game;
    if (s.action || s.meter) return;
    this.hype = 0; this.moves = 0; this.best = 0; this.miss = 0; this.idle = 0;
    if (!g.stats.danced) g.hud.toast('Dansez : E sur le temps, quand le curseur entre dans la zone. La piste se chauffe à chaque pas réussi. F : quitter la piste.');
    g.stats.danced = (g.stats.danced || 0) + 1;
    this.step(s);
  }

  step(s) {
    const g = this.game, pl = g.player;
    const bps = this.bpm / 60, speed = bps / 2.4;
    // (the zone is the second beat from now: on the music)
    const frac = this.beat - Math.floor(this.beat), k = (2 - frac) / 2.4;
    pl.h.danceStyle = [0, 2, 3, 1][Math.floor(this.moves / 4) % 4];
    s.doMeter(`Danse · ${this.hype ? `série de ${this.hype}` : 'sur le temps'}`, speed, [k - 0.075, k + 0.075], (res) => {
      if (!s.current || !s.current.def.club) return;
      this.moves++;
      this.idle = res === 'tard' ? this.idle + 1 : 0; // (nobody at the keys)
      if (res === 'parfait') {
        this.hype++; this.best = Math.max(this.best, this.hype);
        if (this.hype === 4) g.hud.toast('La piste vous a remarqué.');
        if (this.hype === 8) this.cheer(s, 'La piste s’ouvre autour de vous : on vous regarde danser.');
        if (this.hype === 12) { g.hud.toast('Le DJ pointe vers vous et monte le son. Un fêtard vous tape dans le dos.'); this.dropBoost = 16; }
      } else {
        this.miss++;
        if (this.hype >= 4) g.hud.toast(res === 'tôt' ? 'Trop tôt : vous perdez le fil.' : 'À contretemps.');
        this.hype = Math.max(0, this.hype - 3);
      }
      if (this.moves < 16 && this.idle < 4) { this.step(s); return; }
      this.endDance(s);
    }, { anim: 'dance', quit: () => this.endDance(s) });
  }

  // Off the floor: the sixteen steps done, F, or no key for a while.
  endDance(s) {
    const g = this.game, pl = g.player;
    g.stats.danceBest = Math.max(g.stats.danceBest || 0, this.best);
    const msg = this.best >= 12 ? `Quelle danse ! Série de ${this.best} : la piste applaudit.` : this.best >= 6 ? `Pas mal du tout : série de ${this.best}.` : `Vous sortez de la piste, un peu essoufflé (série de ${this.best}).`;
    g.hud.toast(msg);
    if (this.best >= 12) { g.audio.pass(); pl.health = Math.min(pl.maxHealth || 100, pl.health + 10); }
    if (g.partner && g.partner.indoor === s.current) g.partner.say(this.best >= 8 ? 'joDanceGood' : 'joDanceBad', true, 10);
    this.hype = 0;
  }

  // The room cheers (a round of drinks, a great dance).
  cheer(s, msg) {
    const g = this.game;
    g.hud.toast(msg);
    g.audio.pass();
    for (const n of s.npcs) if (n.state === 'dance' && rand() < 0.6) { n.ped.h.danceStyle = 1; }
    const n = s.npcs.find((m) => m.state === 'dance' && !m.ped.dead);
    if (n) g.speech.say(n.ped, 'clubCheer', { force: true });
  }

  // ---- The music ---------------------------------------------------------------
  // What the club plays, from its station's programme (radio.js): the beat
  // for the room, the bass through the walls outside, the full sound inside.
  music(dt, c, vol, lp, pan) {
    const g = this.game, a = g.audio;
    if (c) {
      const st = STATIONS.find((x) => x.id === c.station) || STATIONS[0];
      const now = performance.now() / 1000;
      const { track, offset } = onAir(st, now);
      this.bpm = track.bpm || 120;
      this.beat = offset * this.bpm / 60;
      // (the big moments: a long stretch every 48 beats, or the DJ's push)
      const sec = Math.floor(this.beat / 32) % 3;
      this.dropBoost = Math.max(0, (this.dropBoost || 0) - dt);
      const want = sec === 1 || this.dropBoost > 0 ? 1 : 0;
      this.drop += (want - this.drop) * Math.min(1, dt * 2);
    }
    if (!a.ctx) return;
    if (!this.out && c) {
      const ctx = a.ctx;
      this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 300; this.lp.Q.value = 0.8;
      this.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      this.out = ctx.createGain(); this.out.gain.value = 0;
      if (this.pan) this.lp.connect(this.pan).connect(this.out); else this.lp.connect(this.out);
      this.out.connect(a.musicBus || a.main);
      this.track = new Track(a, this.lp);
    }
    if (!this.out) return;
    const t = a.ctx.currentTime;
    if (!c) {
      this.out.gain.setTargetAtTime(0, t, 0.5);
      if (this.station && (this.quietT = (this.quietT || 0) + dt) > 3) { this.track.stop(0.4); this.station = null; }
      return;
    }
    this.quietT = 0;
    if (this.station !== c.station) {
      this.station = c.station;
      const st = STATIONS.find((x) => x.id === c.station) || STATIONS[0];
      const play = () => {
        if (this.station !== st.id) return;
        const { track, offset } = onAir(st, performance.now() / 1000);
        const url = musicUrl(track.file);
        if (url) this.track.play(url, offset, 1.2, play);
      };
      play();
    }
    this.out.gain.setTargetAtTime(vol, t, 0.25);
    this.lp.frequency.setTargetAtTime(lp, t, 0.15);
    if (this.pan) this.pan.pan.setTargetAtTime(pan, t, 0.2);
  }

  // ---- Each frame --------------------------------------------------------------
  update(dt) {
    const g = this.game;
    if (!this.clubs.length || g.state !== 'play') { this.music(dt, null); return; }
    const pl = g.player, sky = g.sky;
    if ((this.openT -= dt) <= 0) {
      this.openT = 1;
      for (const c of this.clubs) {
        const o = isOpen(c.week, sky.weekday, sky.time);
        if (o !== c.open) { if (!o) this.closing(c); c.open = o; }
      }
    }
    this.doorK = Math.max(0, this.doorK - dt * 0.8);
    const I = g.interior;
    if (I) {
      // Inside a club: the full sound. Elsewhere indoors: nothing of it.
      if (I.club) this.music(dt, I.club, 0.62, 15000, 0);
      else this.music(dt, null);
      return;
    }
    let near = null, nd = 75;
    for (const c of this.clubs) {
      const d = dist(pl.x, pl.z, c.wx, c.wz);
      if (c.open && d < NEAR && !c.active) this.activate(c, d);
      else if (c.active && (!c.open || d > FAR)) this.deactivate(c);
      if (c.active) this.tend(c, dt);
      if (c.open && d < nd) { nd = d; near = c; }
    }
    if (near) {
      // The bass through the walls (more when the door opens).
      const P = g.audio.ctx ? g.audio.place(near.wx, near.wz, 4, 75) : null;
      const k = P ? P.g : clamp(1 - nd / 75, 0, 1);
      this.music(dt, near, 0.5 * k * (pl.vehicle ? 0.5 : 1), 240 + 2200 * this.doorK, P ? P.pan : 0);
    } else this.music(dt, null);
  }

  reset() {
    for (const c of this.clubs) if (c.active) this.deactivate(c);
    this.hype = 0;
  }
}
