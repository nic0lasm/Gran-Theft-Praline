// The T1 tram on the Rhône's left bank (world/tramLine.js for the line,
// entities/tramModel.js for the trams): Citadis 302 sets run down rue
// Servient and the cours de la Liberté in both directions from first
// light to past midnight, a few minutes apart (in play: about a minute
// and a half), stopping at Liberté and Guillotière - Gabriel Péri, doors
// open twenty seconds, the chime, the doors close, off they go.
//
// - They slow for the curves, brake for whatever is on the rails (cars,
//   people, the player) and ring their bell; people on the track step
//   aside. What they hit is pushed aside: 40 tonnes do not stop for a car
//   (dents, damage), people are thrown. The driver brakes hard and has
//   a word.
// - Cars wait at the crossings while a tram comes (traffic.js asks
//   stopLine()); the trams are obstacles for the traffic like a bus.
// - The player boards at an open door (F), rides standing by it (Jo with
//   him if she follows), gets off at the next station (F); a tram leaving
//   the zone lets him off at its edge. A ticket from the machine on the
//   platform (E, 2,10 €) is validated on boarding, good for the ride; the
//   TCL inspectors get on now and then: no ticket, a fine of 60 €.
// - Seated passengers while one is near (seat holders standing in for a
//   vehicle seat, Ped.inVehicle), some getting off at the stations.

import * as THREE from 'three';
import { tramTracks, trackAt } from '../world/tramLine.js';
import { buildTram, setDestination, TRAM_MODS, TRAM_LEN, DOORS, TRAM_W, DOOR_Y0, LIGHT_MAT, GLASS_MAT, BODY_MAT } from '../entities/tramModel.js';
import { Ped, CALM } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { ZONE } from '../world/zone.js';
import { clamp, makeRng, wrapAngle } from '../util.js';

// (its own draws: the shared seeded one stays as it was for the rest of the town)
const rand = makeRng(0x7a3e15);

const VMAX = 13.5; // m/s (~49 km/h in the street)
const ACC = 1.1, BRAKE = 1.25, EMERG = 2.8;
const TICKET = 2.1, FINE = 60;
const NEAR = 700; // trams run while the player is within this of the line
const SEAT_Y = 0.52;

function inZone(x, z, m = 0) { return x >= ZONE.minX - m && x <= ZONE.maxX + m && z >= ZONE.minZ - m && z <= ZONE.maxZ + m; }

// A module as the rest of the game sees it: a box that moves (peds.fast,
// traffic, the physics engine's kinematic shapes).
class TramMod {
  constructor(d, i) {
    this.kind = d.kind; this.len = d.len; this.rev = !!d.rev; this.i = i;
    this.type = 'tram-' + d.kind;
    this.halfL = d.len / 2; this.halfW = TRAM_W / 2;
    this.radius = Math.hypot(this.halfL, this.halfW);
    this.def = { tram: true, van: true, hgt: 3.3, len: d.len, wid: TRAM_W, name: 'Tramway' };
    this.x = 0; this.z = 0; this.y = 0; this.heading = 0; this.vx = 0; this.vz = 0; this.speed = 0;
    this.removed = false; this.isBoat = false;
  }
  contains(x, z, r = 0) {
    const c = Math.cos(-this.heading), s = Math.sin(-this.heading), lx = x - this.x, lz = z - this.z;
    const px = lx * c + lz * s, pz = -lx * s + lz * c;
    return Math.abs(px) <= this.halfW + r && Math.abs(pz) <= this.halfL + r;
  }
  // World point of a local one (x across to the right of the module's
  // front, z along to its front).
  toWorld(lx, lz, out) {
    const h = this.heading + (this.rev ? Math.PI : 0), c = Math.cos(h), s = Math.sin(h);
    out.x = this.x + lx * c + lz * s; out.z = this.z - lx * s + lz * c;
    return out;
  }
}

// A seat standing in for a car's (Ped.inVehicle): the body sits in the
// module, carried with it.
class Seat {
  constructor(mod, lx, lz, face, stand = false) {
    this.mod = mod; this.lx = lx; this.lz = lz; this.face = face; this.stand = stand;
    this.def = { tram: true }; this.isBoat = false; this.isHeli = false; this.dead = false;
    this.x = mod.x; this.z = mod.z;
  }
  seat(h, idx, dt = 0) {
    const r = h.root, o = this.mod.obj;
    if (r.parent !== o) o.add(r);
    r.visible = true;
    r.position.set(this.lx, this.stand ? 0 : SEAT_Y - 0.5 * r.scale.y, this.lz);
    r.rotation.set(0, this.face > 0 ? 0 : Math.PI, 0);
    h.steer = 0; h.latG = 0; h.lonG = 0;
    if (this.stand) { h.passenger = false; h.animate(dt, 0, 'idle'); return; }
    h.passenger = true;
    if (h.carry && h.carry.length && !h.carryHidden) h.hideCarry(true);
    h.animate(dt, 0, 'drive');
  }
}

export class Tram {
  constructor(game) {
    this.game = game;
    this.tracks = tramTracks();
    this.trams = [];
    this.mods = []; // every module on the line (collisions, traffic, physics)
    this.nextT = this.tracks.map((_, i) => 4 + i * 35);
    this.tickets = 0; // TCL tickets bought, not yet validated
    this.rider = null; // the player's ride: { t, door, side }
    this.joIn = false;
    this.seq = 0;
    this._a = {}; this._b = {}; this._p = {};
    this.voice = null;
  }

  // Service: from five in the morning to half past midnight, a tram every
  // minute and a half by day in play (the real headway, 4 to 8 minutes,
  // would be seconds at the game's pace), less often late.
  headway(h) {
    if (h >= 0.5 && h < 5) return 0;
    if (h >= 6.5 && h < 20.5) return 80;
    if (h >= 5 && h < 6.5 || h >= 20.5 && h < 23) return 120;
    return 170;
  }

  hasTicket() { return this.tickets > 0; }

  // ---- Running ---------------------------------------------------------
  spawn(ti, s0 = TRAM_LEN + 0.5) {
    const g = this.game, tr = this.tracks[ti];
    // (room there: the start of the track, or the place it is put down)
    for (const t of this.trams) if (t.tr === tr && Math.abs(t.s - s0) < TRAM_LEN + 30) return false;
    const dest = tr.to[this.seq++ % tr.to.length];
    const parts = buildTram(dest);
    const mods = TRAM_MODS.map((d, i) => { const m = new TramMod(d, i); m.obj = parts.mods[i].obj; return m; });
    const t = {
      id: ++this.seq, tr, ti, s: s0, v: VMAX * 0.7, dest, mods, doors: parts.doors,
      state: 'run', dwellT: 0, doorK: 0, doorSide: 1, next: 0, holdT: 0, bellCd: 0, crashT: 0,
      seats: [], riders: [], wantPax: rand.int(2, 6), paxT: 0, inZoneOnce: false,
    };
    // The first station still ahead.
    t.next = tr.stops.findIndex((st) => st.s + TRAM_LEN / 2 > t.s + 5);
    if (t.next < 0) t.next = tr.stops.length;
    for (const m of mods) g.scene.add(m.obj);
    g.scene.add(t.doors);
    this.trams.push(t);
    this.mods.push(...mods);
    this.place(t);
    return true;
  }

  // Coming near the line: a tram already on each track, out of his sight.
  seed() {
    const pl = this.game.player, p = {};
    for (let ti = 0; ti < this.tracks.length; ti++) {
      const tr = this.tracks[ti];
      for (let k = 0; k < 12; k++) {
        const s = TRAM_LEN + 20 + rand() * (tr.len - TRAM_LEN - 80);
        trackAt(tr, s - TRAM_LEN / 2, p);
        if (Math.hypot(p.x - pl.x, p.z - pl.z) < 150) continue;
        if (this.spawn(ti, s)) break;
      }
    }
  }

  despawn(t) {
    const g = this.game;
    if (this.rider && this.rider.t === t) this.alight(true);
    for (const s of t.seats) if (s.p) this.dropPax(t, s);
    for (const r of t.riders) this.dropRider(r);
    t.riders.length = 0;
    for (const m of t.mods) { m.removed = true; m.obj.removeFromParent(); }
    t.doors.removeFromParent();
    t.doors.dispose();
    this.mods = this.mods.filter((m) => !m.removed);
    this.trams.splice(this.trams.indexOf(t), 1);
  }

  // Modules along the track from the nose back, each from the points at
  // its two ends (the hung ones follow the chord between their neighbours).
  place(t, doors = true) {
    const a = this._a, b = this._b;
    let off = 0;
    const sp = t.v;
    for (const m of t.mods) {
      trackAt(t.tr, t.s - off, a);
      trackAt(t.tr, t.s - off - m.len, b);
      off += m.len;
      m.x = (a.x + b.x) / 2; m.z = (a.z + b.z) / 2;
      m.heading = Math.atan2(a.x - b.x, a.z - b.z);
      m.vx = Math.sin(m.heading) * sp; m.vz = Math.cos(m.heading) * sp; m.speed = sp;
      const o = m.obj;
      o.position.set(m.x, 0, m.z);
      o.rotation.set(0, m.heading + (m.rev ? Math.PI : 0), 0);
      o.updateMatrix();
    }
    if (doors) this.placeDoors(t);
  }

  // The leaves: closed flush, at the stations plugged out and slid apart on
  // the platform's side.
  placeDoors(t) {
    const D = t.doors, M = this._m || (this._m = new THREE.Matrix4()), L = this._l || (this._l = new THREE.Matrix4());
    let n = 0;
    const kk = clamp(t.doorK, 0, 1), out = Math.min(1, kk * 4) * 0.06, slide = clamp((kk - 0.2) / 0.8, 0, 1) * 0.64;
    for (const m of t.mods) {
      for (const dz of DOORS[m.kind]) {
        for (const side of [1, -1]) {
          // (the platform's side, in the module's own frame: turned modules see it mirrored)
          const open = side === (m.rev ? -t.doorSide : t.doorSide);
          for (const lr of [1, -1]) {
            L.makeRotationY(side * Math.PI / 2);
            L.setPosition(side * (1.205 + (open ? out : 0)), DOOR_Y0, dz + lr * (0.33 + (open ? slide : 0)));
            M.multiplyMatrices(m.obj.matrix, L);
            D.setMatrixAt(n++, M);
          }
        }
      }
    }
    D.count = n;
    D.instanceMatrix.needsUpdate = true;
  }

  // What is on the rails ahead within `look` metres of the nose: the
  // nearest distance (along the track), and who.
  ahead(t, look, near = true) {
    const g = this.game, tr = t.tr, pl = g.player;
    const s0 = Math.max(0, Math.floor(t.s)), s1 = Math.min(tr.len, Math.ceil(t.s + look));
    if (s1 <= s0) return { d: Infinity, o: null };
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let s = s0; s <= s1; s += 2) { const x = tr.X[s], z = tr.Z[s]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    x0 -= 3; x1 += 3; z0 -= 3; z1 += 3;
    let best = Infinity, who = null;
    const test = (o, x, z, r) => {
      if (x < x0 || x > x1 || z < z0 || z > z1) return;
      let bd = Infinity, bs = 0;
      for (let s = s0; s <= s1; s++) { const dx = tr.X[s] - x, dz = tr.Z[s] - z, d = dx * dx + dz * dz; if (d < bd) { bd = d; bs = s; } }
      if (Math.sqrt(bd) > TRAM_W / 2 + r + 0.15) return;
      const d = bs - t.s;
      if (d < best && d > -1) { best = d; who = o; }
    };
    // (far from him there is no one about: only the tram ahead counts)
    if (near) for (const v of g.vehicles) {
      if (v.removed || v.isBoat || v.isHeli || v.x < x0 || v.x > x1 || v.z < z0 || v.z > z1) continue;
      // A car left parked over the rails' edge, out of the player's sight:
      // moved to the kerb (the city's parking map knows nothing of trams).
      if (!v.driver && !v.ai && !v.playerOwned && !v.mission && !v.dyn && v !== pl.vehicle && Math.hypot(v.x - pl.x, v.z - pl.z) > 30) {
        let bd = Infinity, bs = s0;
        for (let s = s0; s <= s1; s++) { const d = (tr.X[s] - v.x) ** 2 + (tr.Z[s] - v.z) ** 2; if (d < bd) { bd = d; bs = s; } }
        const need = TRAM_W / 2 + v.halfW + 0.35, d = Math.sqrt(bd);
        if (d < need) {
          const ux = d > 0.01 ? (v.x - tr.X[bs]) / d : Math.cos(tr.H[bs]), uz = d > 0.01 ? (v.z - tr.Z[bs]) / d : -Math.sin(tr.H[bs]);
          v.x = tr.X[bs] + ux * need; v.z = tr.Z[bs] + uz * need;
          if (v.rest && v.rest.on) { g.gfx.batcher.wake(v.mesh); v.rest.on = false; }
          if (v.sync) v.sync();
        }
        continue;
      }
      test(v, v.x, v.z, v.halfW * 0.9);
    }
    // (a body on the rails holds it a while, then it goes round... over it)
    if (near) for (const p of g.peds.list) if (!p.removed && !p.inVehicle && !(p.dead && t.bodyT > 8)) test(p, p.x, p.z, 0.3);
    if (!pl.vehicle && !(this.rider) && !pl.dead) test(pl, pl.x, pl.z, 0.3);
    for (const u of this.trams) if (u !== t && u.tr === tr && u.s > t.s) { const d = u.s - TRAM_LEN - t.s; if (d < best) { best = d; who = u; } }
    return { d: best, o: who };
  }

  // A speed the track allows over the next metres (curves).
  curveLimit(t) {
    const tr = t.tr;
    let lim = VMAX;
    for (let d = 0; d < 60; d += 3) {
      const s = Math.min(tr.len, Math.round(t.s + d));
      // (the hindmost module too: the whole tram through a curve)
      const c = Math.max(tr.C[s], tr.C[Math.max(0, Math.round(t.s - TRAM_LEN))]);
      const v = c > 0.004 ? Math.max(3.2, Math.sqrt(0.9 / c)) : VMAX;
      lim = Math.min(lim, Math.sqrt(v * v + 2 * BRAKE * d));
    }
    return lim;
  }

  move(t, dt) {
    const g = this.game, tr = t.tr, pl = g.player;
    t.bellCd -= dt;
    if (t.state === 'dwell') {
      t.v = 0;
      t.dwellT -= dt;
      t.doorK = Math.min(1, t.doorK + dt / 1.6);
      if (t.dwellT < 3.2 && !t.chimed) { t.chimed = true; this.chime(t); }
      if (t.dwellT < 2) t.doorK = Math.max(0, (t.dwellT - 0.4) / 1.6);
      // (held: someone in the door, the player boarding)
      if (t.dwellT <= 0) {
        if (this.doorBlocked(t)) { t.dwellT = 1.5; t.doorK = 0.5; }
        else { t.state = 'run'; t.doorK = 0; t.next++; }
      }
      return;
    }
    // Speed wanted: the line, the curves, the next station, what is ahead.
    let target = this.curveLimit(t);
    const st = tr.stops[t.next];
    if (st) {
      const stopAt = st.s + TRAM_LEN / 2, d = stopAt - t.s;
      if (d < 0.4 && t.v < 0.5) {
        t.state = 'dwell'; t.v = 0; t.chimed = false;
        t.dwellT = inZone(tr.X[st.s], tr.Z[st.s], 20) ? rand.range(16, 22) : 12;
        t.doorSide = st.side;
        this.atStation(t, st);
        return;
      }
      target = Math.min(target, Math.sqrt(2 * BRAKE * Math.max(0, d - 0.3)) + 0.3);
    }
    const look = Math.min(60, t.v * t.v / (2 * BRAKE) + 14);
    const m2 = t.mods[2], A = this.ahead(t, look, this.rider || Math.abs(m2.x - pl.x) < 320 && Math.abs(m2.z - pl.z) < 320);
    t.bodyT = A.o && A.o.dead && t.v < 0.5 ? (t.bodyT || 0) + dt : A.o && A.o.dead ? t.bodyT : 0;
    if (A.d < Infinity) {
      const room = A.d - 2.5;
      target = Math.min(target, room <= 0 ? 0 : Math.sqrt(2 * (room < 10 ? EMERG : BRAKE * 1.3) * room));
      if (A.d < 35 && t.bellCd <= 0 && (t.v > 1 || A.d < 8)) { t.bellCd = rand.range(2.2, 3.5); this.bell(t); }
      // People on the rails step aside.
      if (A.o && A.o.h && A.o !== pl && A.d < 26 && CALM.has(A.o.state) && !A.o.persistent && !A.o.sitting) this.stepAside(A.o, t);
      if (A.o === pl && A.d < 12 && t.v < 0.5) {
        t.holdT += dt;
        if (t.holdT > 4) { t.holdT = -6; g.hud.toast(rand.pick(['Le conducteur : « Dégagez les voies ! »', 'Le conducteur : « Vous voulez finir sous le tram ? »', 'Le conducteur : « Poussez-vous, on n’a pas toute la journée ! »'])); }
      }
    }
    // Held by the same thing too long: a person is moved off after a few
    // seconds, a car out of his sight after twenty.
    if (A.o && A.d < 6 && t.v < 0.3 && !A.o.mods) {
      if (A.o === t.blockO) t.blockT += dt; else { t.blockO = A.o; t.blockT = 0; }
      // (he rides this one: whatever holds it is pulled aside all the same)
      const o = A.o, far = Math.hypot(o.x - pl.x, o.z - pl.z) > 25 || (this.rider && this.rider.t === t);
      if (o !== pl && o !== pl.vehicle && (o.h ? t.blockT > 4 : t.blockT > (o.ai ? 9 : 20) && far && !o.playerOwned && !o.mission)) { this.clear(t, o); t.blockT = 0; }
    } else t.blockO = null;
    if (t.crashT > 0) { t.crashT -= dt; target = 0; }
    if (target < t.v) t.v = Math.max(target, t.v - (target < t.v - 1.5 ? EMERG : BRAKE) * dt);
    else t.v = Math.min(target, t.v + ACC * dt);
    t.s += t.v * dt;
  }

  // Someone on the rails: a few quick steps off them.
  stepAside(p, t) {
    if (p.state === 'dodge') return;
    // (always out on this track's own side: the other track is the other way)
    const i = t.tr.nearestS(p.x, p.z);
    const h = t.tr.H[i], side = t.tr.outSide(i), rx = Math.cos(h), rz = -Math.sin(h);
    if (p.releaseActivity) p.releaseActivity();
    p.state = 'dodge'; p.timer = 1.4;
    p.heading = Math.atan2(rx * side, rz * side);
  }

  // A door with someone in it (the player boarding or getting off).
  doorBlocked(t) {
    const pl = this.game.player;
    if (this.rider && this.rider.t === t && this.rider.moving) return true;
    if (pl.vehicle || this.rider) return false;
    const p = this._p;
    for (const m of t.mods) for (const dz of DOORS[m.kind]) {
      m.toWorld((m.rev ? -t.doorSide : t.doorSide) * 1.25, dz, p);
      if (Math.hypot(p.x - pl.x, p.z - pl.z) < 0.6) return true;
    }
    return false;
  }

  // ---- Collisions --------------------------------------------------------
  collide(t, dt) {
    const g = this.game, pl = g.player, p = this._p;
    for (const m of t.mods) {
      // Cars: pushed out of the module's box (it does not give way), a
      // knock that dents and hurts, and the tram brakes hard.
      for (const v of g.vehicles) {
        if (v.removed || v.isBoat || v.isHeli || v.towBy) continue;
        if (Math.abs(v.x - m.x) > m.radius + v.radius || Math.abs(v.z - m.z) > m.radius + v.radius) continue;
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), r = v.halfW * 1.02, off = Math.max(0, v.halfL - r);
        for (const k of [1, -1]) {
          const cx = v.x + fx * off * k, cz = v.z + fz * off * k;
          // (closest point of the module's box to the circle's centre)
          const c = Math.cos(m.heading), s = Math.sin(m.heading), lx = cx - m.x, lz = cz - m.z;
          const ax = lx * c - lz * s, az = lx * s + lz * c;
          const qx = clamp(ax, -m.halfW, m.halfW), qz = clamp(az, -m.halfL, m.halfL);
          let nx = ax - qx, nz = az - qz, d = Math.hypot(nx, nz);
          let pen;
          if (d < 1e-4) {
            // (centre inside: out by the nearer side)
            const ox = m.halfW - Math.abs(ax), oz = m.halfL - Math.abs(az);
            if (ox < oz) { nx = Math.sign(ax) || 1; nz = 0; pen = ox + r; } else { nx = 0; nz = Math.sign(az) || 1; pen = oz + r; }
          } else {
            if (d >= r) continue;
            nx /= d; nz /= d; pen = r - d;
          }
          // (back to the world)
          const wx = nx * c + nz * s, wz = -nx * s + nz * c;
          v.x += wx * pen; v.z += wz * pen;
          const rv = (v.vx - m.vx) * wx + (v.vz - m.vz) * wz;
          if (rv < 0) {
            v.vx -= 1.25 * rv * wx; v.vz -= 1.25 * rv * wz;
            const kk = -rv;
            v.spin = clamp((v.spin || 0) + (Math.random() - 0.5) * kk * 0.25, -4, 4);
            v.bump = Math.min(1.2, kk * 0.08);
            if (kk > 1.5 && !(t.hitT > g.time - 0.4 && t.hitV === v)) {
              t.hitT = g.time; t.hitV = v;
              const hx = cx - wx * r, hz = cz - wz * r;
              if (kk > 3 && v.dent) v.dent(hx, hz, Math.min(9, kk * 1.2));
              if (kk > 4 && v.damage && !v.dead) v.damage((kk - 4) * 22);
              g.audio.crash(Math.min(1, kk / 10), hx, hz);
              if (v === pl.vehicle) { g.cam.shake = Math.min(0.6, kk * 0.05); if (pl.hurt && kk > 9) pl.hurt((kk - 9) * 1.5); }
              if (t.v > 1.2 || kk > 3) this.crash(t, kk);
            }
          }
        }
      }
      // The player on foot: pushed off; struck by one on the move.
      if (!pl.vehicle && !pl.dead && !pl.rag && !pl.sky && !(this.rider) && m.contains(pl.x, pl.z, 0.35)) {
        const c = Math.cos(-m.heading), s = Math.sin(-m.heading), lx = pl.x - m.x, lz = pl.z - m.z;
        let px = lx * c + lz * s, pz = -lx * s + lz * c;
        const ox = m.halfW + 0.35 - Math.abs(px), oz = m.halfL + 0.35 - Math.abs(pz);
        if (ox < oz) px += Math.sign(px || 1) * ox; else pz += Math.sign(pz || 1) * oz;
        pl.x = m.x + px * c - pz * s; pl.z = m.z + px * s + pz * c;
        if (m.speed > 3 && !(pl.carHitT > 0)) {
          pl.carHitT = 0.8;
          pl.knockDown({ x: 0, y: 0, z: 0 }, 0, { vx: m.vx * 1.1, vz: m.vz * 1.1 });
          pl.hurt(m.speed * 3.2);
          g.audio.punch(pl.x, pl.z);
          this.crash(t, m.speed);
        }
      }
      // People standing against a stopped one: pushed off it (the moving
      // one throws them: peds.js, through fastList()).
      if (m.speed < 3.5) {
        for (const q of g.peds.list) {
          if (q.removed || q.inVehicle || q.fly || q.rag) continue;
          if (Math.abs(q.x - m.x) > m.radius + 1 || Math.abs(q.z - m.z) > m.radius + 1) continue;
          if (!m.contains(q.x, q.z, 0.3)) continue;
          const c = Math.cos(-m.heading), s = Math.sin(-m.heading), lx = q.x - m.x, lz = q.z - m.z;
          let px = lx * c + lz * s, pz = -lx * s + lz * c;
          const ox = m.halfW + 0.3 - Math.abs(px), oz = m.halfL + 0.3 - Math.abs(pz);
          if (ox < oz) px += Math.sign(px || 1) * ox; else pz += Math.sign(pz || 1) * oz;
          q.x = m.x + px * c - pz * s; q.z = m.z + px * s + pz * c;
        }
      }
    }
    void p; void dt;
  }

  // Something struck: the brakes, the bell, the driver's word.
  crash(t, k) {
    const g = this.game;
    if (t.crashT > 0) return;
    t.crashT = k > 6 ? 14 : 6;
    t.v = Math.max(0, t.v - 3);
    this.bell(t);
    const d = Math.hypot(t.mods[0].x - g.player.x, t.mods[0].z - g.player.z);
    if (d < 45) g.hud.toast(rand.pick(['Le conducteur : « Mais ça va pas, non ?! »', 'Le conducteur : « Vous avez vu la taille du tram ?! »', 'Le conducteur : « Bravo. Je fais un constat, maintenant. »']));
  }

  // Modules fast enough to knock someone down (added to peds.fast).
  fastList(out) {
    // (people live within ~150 m of him: a tram beyond is no one's business)
    const pl = this.game.player;
    for (const m of this.mods) if (m.speed >= 3.5 && !m.removed && Math.abs(m.x - pl.x) < 200 && Math.abs(m.z - pl.z) < 200) out.push(m);
  }

  // Is (x, z) on the rails (within a tram's sweep)? A coarse set of metre
  // cells built once.
  onRails(x, z) {
    if (!this.rails) {
      const R = this.rails = new Set(), p = {};
      for (const tr of this.tracks) for (let s = 0; s <= tr.len; s += 0.5) {
        trackAt(tr, s, p);
        const rx = Math.cos(p.h), rz = -Math.sin(p.h);
        for (let o = -1.9; o <= 1.9; o += 0.5) R.add((Math.floor(p.x + rx * o) + 8192) * 16384 + Math.floor(p.z + rz * o) + 8192);
      }
    }
    return this.rails.has((Math.floor(x) + 8192) * 16384 + Math.floor(z) + 8192);
  }

  // Something has held a tram too long: moved off the rails (a person who
  // froze there, a car out of his sight).
  clear(t, o) {
    const g = this.game, tr = t.tr, i = tr.nearestS(o.x, o.z), side = tr.outSide(i), h = tr.H[i];
    const r = o.h ? 0.4 : (o.halfW || 1) + 0.4;
    let x = tr.X[i] + Math.cos(h) * side * (TRAM_W / 2 + r + 0.3), z = tr.Z[i] - Math.sin(h) * side * (TRAM_W / 2 + r + 0.3);
    if (o.h) {
      const at = g.grid.landing(x, z, 6);
      if (at) { x = at.x; z = at.z; }
      if (o.state === 'dodge') { o.state = 'wander'; o.timer = 3; }
    } else if (o.rest && o.rest.on) { g.gfx.batcher.wake(o.mesh); o.rest.on = false; }
    o.x = x; o.z = z;
    if (o.sync) o.sync();
  }

  // ---- Crossings (traffic.js): a car stops before a track a tram is about
  // to cross. Distance to the point to stop at, or Infinity.
  stopLine(v, fx, fz) {
    const W = this.game.world;
    if (!W.tramCrossings || !this.trams.length) return Infinity;
    // (already on the rails: clear them, do not stop there)
    if (this.onRails(v.x, v.z)) return Infinity;
    let best = Infinity;
    for (let ti = 0; ti < this.tracks.length; ti++) {
      const list = W.tramCrossings[ti];
      if (!list) continue;
      for (const c of list) {
        const dx = c.x - v.x, dz = c.z - v.z;
        if (dx > 50 || dx < -50 || dz > 50 || dz < -50) continue;
        const along = dx * fx + dz * fz;
        if (along < v.halfL + 1 || along > 42) continue;
        if (Math.abs(dx * fz - dz * fx) > c.half + 4) continue;
        // (a road along the rails is not crossing them)
        if (Math.abs(fx * Math.sin(c.h) + fz * Math.cos(c.h)) > 0.8) continue;
        let closed = false;
        for (const t of this.trams) {
          if (t.ti !== ti) continue;
          if (t.s > c.s0 - (t.v * t.v / (2 * BRAKE) + 25) && t.s - TRAM_LEN < c.s1 + 2) { closed = true; break; }
        }
        if (closed && along < best) best = along - 1;
      }
    }
    return best;
  }

  // ---- Stations ----------------------------------------------------------
  atStation(t, st) {
    const g = this.game, pl = g.player, m0 = t.mods[2];
    const d = Math.hypot(m0.x - pl.x, m0.z - pl.z);
    if (d < 90) this.hiss(m0.x, m0.z);
    // Some get off (walk away on the platform), others on.
    const inz = inZone(t.tr.X[st.s], t.tr.Z[st.s], -4);
    for (const s of t.seats) {
      if (!s.p || rand() > 0.35) continue;
      if (inz && d < 120) this.paxOff(t, s); else this.dropPax(t, s);
    }
    t.wantPax = Math.min(t.seats.length || 8, t.wantPax + rand.int(0, 3));
    if (this.rider && this.rider.t === t) {
      this.rider.arrived = true;
      if (!inz) { g.hud.toast(`${st.name} — fin de la zone de jeu : vous descendez.`); this.alight(true); }
      else g.hud.toast(`${st.name}. F : descendre`);
    }
  }

  // ---- Passengers ---------------------------------------------------------
  seatsOf(t) {
    if (t.seats.length) return t.seats;
    for (const m of t.mods) {
      if (m.kind === 'end') { for (const lz of [-3.2, -1.3]) for (const lx of [0.72, -0.72]) t.seats.push(new Seat(m, lx, lz, lz < -2 ? 1 : -1)); }
      else if (m.kind === 'mid') { for (const lz of [-1.6, 0.3, 1.25]) for (const lx of [0.72, -0.72]) t.seats.push(new Seat(m, lx, lz, lz < 0 ? 1 : -1)); }
    }
    return t.seats;
  }

  addPax(t) {
    const g = this.game, free = this.seatsOf(t).filter((s) => !s.p);
    if (!free.length) return;
    const s = rand.pick(free);
    const p = new Ped(g, s.mod.x, s.mod.z, { outfit: randomOutfit(), persistent: true });
    p.managed = true;
    p.inVehicle = s; p.tramPax = true;
    s.x = s.mod.x; s.z = s.mod.z;
    p.sync();
    g.peds.list.push(p);
    s.p = p;
  }

  dropPax(t, s) {
    const g = this.game, p = s.p;
    s.p = null;
    if (!p || p.removed) return;
    p.inVehicle = null;
    p.remove();
    const i = g.peds.list.indexOf(p);
    if (i >= 0) g.peds.list.splice(i, 1);
  }

  // Off at a station: out of the nearest door onto the platform, on their way.
  paxOff(t, s) {
    const g = this.game, p = s.p, q = this._p;
    s.p = null;
    if (!p || p.removed) return;
    const side = s.mod.rev ? -t.doorSide : t.doorSide;
    const dz = DOORS[s.mod.kind][0] ?? 0;
    s.mod.toWorld(side * 2.2, dz + rand.range(-0.4, 0.4), q);
    const at = g.grid.landing(q.x, q.z, 8);
    if (!at) { this.dropPax(t, { p }); return; }
    p.inVehicle = null; p.tramPax = false; p.persistent = false; p.managed = false;
    p.h.root.removeFromParent();
    g.scene.add(p.h.root);
    p.h.root.rotation.set(0, 0, 0);
    p.h.passenger = false;
    if (p.h.carryHidden) p.h.hideCarry(false);
    p.x = at.x; p.z = at.z;
    p.state = 'wander'; p.timer = rand.range(4, 9);
    s.mod.toWorld(side * 6, dz, q);
    p.heading = Math.atan2(q.x - p.x, q.z - p.z);
    if (rand() < 0.3 && g.speech) g.speech.say(p, 'tramGetOff', { cd: 10 });
  }

  // ---- The player's ride ---------------------------------------------------
  // A door of a tram at a station near him on the platform's side: { t, m, dz }.
  doorNear(x, z, r = 1.7) {
    const q = this._p;
    for (const t of this.trams) {
      if (t.state !== 'dwell' || t.doorK < 0.7) continue;
      for (const m of t.mods) for (const dz of DOORS[m.kind]) {
        m.toWorld((m.rev ? -t.doorSide : t.doorSide) * 1.6, dz, q);
        if (Math.hypot(q.x - x, q.z - z) < r) return { t, m, dz };
      }
    }
    return null;
  }

  board(dn) {
    const g = this.game, pl = g.player;
    const side = dn.m.rev ? -dn.t.doorSide : dn.t.doorSide;
    // (a ticket is validated on boarding: good for this ride)
    const valid = this.tickets > 0;
    if (valid) this.tickets--;
    this.rider = { t: dn.t, m: dn.m, seat: new Seat(dn.m, side * 0.55, dn.dz + 0.35, side > 0 ? -1 : 1, true), since: 0, checked: false, checkAt: rand.range(7, 14), inspect: rand() < (valid ? 0.2 : 0.35), arrived: false, valid };
    this.rider.seat.face = 1;
    pl.tramRide = this.rider;
    pl.vx = pl.vz = pl.speed = 0;
    g.audio.door && g.audio.door(pl.x, pl.z);
    if (!valid) g.hud.toast('Vous montez sans ticket. Attention aux contrôleurs (amende 60 €).');
    else g.hud.toast('Ticket validé. Bon voyage sur le T1.');
    // Jo comes along if she follows him.
    const P = g.partner, jp = P && P.active && P.st === 'with' && P.p;
    if (jp && !jp.inVehicle && !jp.wounded && !jp.dead && Math.hypot(jp.x - pl.x, jp.z - pl.z) < 25) {
      const js = new Seat(dn.m, -side * 0.15, dn.dz - 0.35, 1, true);
      jp.inVehicle = js; jp.inTram = true;
      this.joIn = true;
      dn.t.riders.push(jp);
      if (P.say) setTimeout(() => P.say('joTram', true), 1500);
    }
  }

  // Off the tram: out of his door onto the platform (forced: wherever the
  // tram is, put down on the nearest street).
  alight(forced = false) {
    const g = this.game, pl = g.player, R = this.rider;
    if (!R) return;
    const t = R.t, m = R.m, q = this._p;
    const side = m.rev ? -t.doorSide : t.doorSide;
    m.toWorld(side * 2.1, R.seat.lz, q);
    let at = g.grid.landing(q.x, q.z, 30) || g.grid.landing(q.x, q.z, 150);
    if (!at || !inZone(q.x, q.z, -2)) {
      // (beyond the zone: the nearest street to the last metres of track in it)
      const tr = t.tr;
      let s = Math.round(t.s - TRAM_LEN / 2);
      while (s > 0 && !inZone(tr.X[s], tr.Z[s], -8)) s--;
      at = g.grid.landing(tr.X[s], tr.Z[s], 150);
    }
    pl.tramRide = null;
    this.rider = null;
    const h = pl.h;
    h.root.removeFromParent();
    g.scene.add(h.root);
    h.passenger = false;
    if (at) { pl.x = at.x; pl.z = at.z; }
    pl.y = 0;
    pl.heading = Math.atan2(q.x - m.x, q.z - m.z);
    h.root.position.set(pl.x, 0, pl.z);
    h.root.rotation.set(0, pl.heading, 0);
    if (forced) g.hud.fade(0.8);
    // Jo with him.
    for (const r of [...t.riders]) if (r.inTram) {
      this.dropRider(r);
      const j = g.grid.landing(pl.x + Math.cos(pl.heading) * 1.2, pl.z - Math.sin(pl.heading) * 1.2, 10);
      if (j) { r.x = j.x; r.z = j.z; }
    }
    t.riders = t.riders.filter((r) => r.inTram);
  }

  dropRider(r) {
    const g = this.game;
    r.inVehicle = null; r.inTram = false;
    r.h.root.removeFromParent();
    g.scene.add(r.h.root);
    r.h.passenger = false;
    r.h.root.rotation.set(0, r.heading || 0, 0);
    if (r === (g.partner && g.partner.p)) this.joIn = false;
    if (r.inspector) { r.remove(); const i = g.peds.list.indexOf(r); if (i >= 0) g.peds.list.splice(i, 1); }
  }

  // Each frame he rides (from Player.update): carried with his module;
  // F at a station gets him off.
  updateRider(pl, dt) {
    const g = this.game, R = this.rider;
    if (!R || R.t.mods[0].removed) { pl.tramRide = null; this.rider = null; return false; }
    R.since += dt;
    const s = R.seat;
    s.seat(pl.h, 0, dt);
    const q = this._p;
    R.m.toWorld(s.lx, s.lz, q);
    pl.x = q.x; pl.z = q.z; pl.y = 0;
    pl.heading = R.m.heading + (R.m.rev ? Math.PI : 0) + (s.face > 0 ? 0 : Math.PI);
    pl.vx = R.m.vx; pl.vz = R.m.vz; pl.speed = 0;
    const input = g.input, t = R.t;
    const at = t.state === 'dwell' && t.doorK > 0.6;
    if (!g.hud.helpLocked) g.hud.help(at ? 'F : descendre du tram' : `Tram T1 → ${t.dest}${R.valid ? '' : ' (sans ticket)'}`);
    if (at && (input.take('KeyF') || input.hit('Enter'))) { this.alight(false); return true; }
    // Out of the zone between stations (the line runs on): off at its edge.
    if (!inZone(pl.x, pl.z, -3) && t.state === 'run') { g.hud.toast('Le tram quitte le quartier : vous descendez au bord de la zone.'); this.alight(true); return true; }
    this.inspect(R, dt);
    return true;
  }

  // The inspectors: two in the TCL's dark blue, round him after a while.
  inspect(R, dt) {
    const g = this.game, t = R.t;
    if (!R.inspect || R.checked || R.since < R.checkAt) return;
    if (!R.crew) {
      R.crew = [];
      const q = this._p;
      for (const k of [0, 1]) {
        const o = { ...randomOutfit(), top: 0x1d2740, bottom: 0x1a1d24, jacket: null, hat: null, bag: null, role: 'staff' };
        R.m.toWorld(k ? -0.4 : 0.5, R.seat.lz + (k ? 0.9 : -0.9), q);
        const p = new Ped(g, q.x, q.z, { outfit: o, persistent: true, name: 'Le contrôleur TCL' });
        p.managed = true; p.inspector = true; p.inTram = true;
        p.inVehicle = new Seat(R.m, k ? -0.4 : 0.5, R.seat.lz + (k ? 0.95 : -0.95), k ? -1 : 1, true);
        g.peds.list.push(p);
        t.riders.push(p);
        R.crew.push(p);
      }
      R.crewT = 0;
      if (g.speech) g.speech.say(R.crew[0], 'tramCheck', { force: true });
      return;
    }
    R.crewT += dt;
    if (R.crewT < 3) return;
    R.checked = true;
    const pl = g.player;
    if (R.valid) { if (g.speech) g.speech.say(R.crew[0], 'tramCheckOk', { force: true }); return; }
    if (g.money >= FINE) {
      if (g.speech) g.speech.say(R.crew[1], 'tramFine', { force: true });
      g.addMoney(-FINE);
      g.audio.cash && g.audio.cash();
      g.hud.toast(`Amende TCL : −${FINE} € (voyage sans titre).`);
      R.valid = true; // (the fine covers the trip)
      if (this.joIn && g.partner && g.partner.say) setTimeout(() => g.partner.say('joTramFine', true), 2600);
    } else if (g.speech) {
      g.speech.say(R.crew[1], 'tramFineBroke', { force: true });
      g.hud.toast('Pas de quoi payer : les contrôleurs relèvent votre identité.');
    }
    void pl;
  }

  // The ticket machine on the platform (E).
  machineNear(x, z) {
    for (const m of this.game.world.tramMachines || []) if (Math.hypot(m.x - x, m.z - z) < 1.4) return m;
    return null;
  }

  buyTicket() {
    const g = this.game;
    if (g.money < TICKET) { g.hud.toast('Pas assez d’argent pour un ticket (2,10 €).'); g.audio.fail && g.audio.fail(); return; }
    g.addMoney(-TICKET);
    g.audio.beep && g.audio.beep();
    this.tickets++;
    g.hud.toast(`Ticket 1 voyage TCL : 2,10 €${this.tickets > 1 ? ` (${this.tickets} en poche)` : ''}. Il se valide en montant.`);
  }

  // ---- Sounds ----------------------------------------------------------------
  // The bell: two strokes of a bright gong, where the cab is.
  bell(t) {
    const a = this.game.audio, m = t.mods[0];
    if (!a || !a.ctx) return;
    const p = a.place(m.x, m.z, 6, 220);
    if (!p) return;
    const c = a.ctx, now = c.currentTime;
    const pan = c.createStereoPanner(); pan.pan.value = p.pan;
    pan.connect(a.sfx || a.master);
    for (const [dt, f] of [[0, 1], [0.21, 1]]) {
      for (const [hz, v, dur] of [[1150, 0.12, 0.9], [1745, 0.06, 0.6], [2890, 0.03, 0.35]]) {
        const o = c.createOscillator(), gg = c.createGain();
        o.type = 'sine'; o.frequency.value = hz * f;
        gg.gain.setValueAtTime(0.0001, now + dt);
        gg.gain.exponentialRampToValueAtTime(v * p.g, now + dt + 0.005);
        gg.gain.exponentialRampToValueAtTime(0.0001, now + dt + dur);
        o.connect(gg).connect(pan);
        o.start(now + dt); o.stop(now + dt + dur + 0.05);
      }
    }
  }

  // The doors closing: three beeps.
  chime(t) {
    const a = this.game.audio, m = t.mods[2];
    if (!a || !a.ctx) return;
    const p = a.place(m.x, m.z, 4, 60);
    if (!p) return;
    const c = a.ctx, now = c.currentTime, pan = c.createStereoPanner();
    pan.pan.value = p.pan; pan.connect(a.sfx || a.master);
    for (let i = 0; i < 4; i++) {
      const o = c.createOscillator(), gg = c.createGain();
      o.type = 'square'; o.frequency.value = 1960;
      gg.gain.setValueAtTime(0.0001, now + i * 0.32);
      gg.gain.exponentialRampToValueAtTime(0.035 * p.g, now + i * 0.32 + 0.01);
      gg.gain.setValueAtTime(0.035 * p.g, now + i * 0.32 + 0.16);
      gg.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.32 + 0.2);
      o.connect(gg).connect(pan);
      o.start(now + i * 0.32); o.stop(now + i * 0.32 + 0.25);
    }
  }

  hiss(x, z) {
    const a = this.game.audio;
    if (!a || !a.ctx) return;
    const p = a.place(x, z, 4, 60);
    if (!p) return;
    a.noiseBurst(0.7, 2600, 0.08 * p.g, 0.5, 'highpass');
  }

  // The running sound of the nearest tram: the traction's whine rising
  // with the speed, the wheels' rumble.
  voiceUpdate() {
    const g = this.game, a = g.audio;
    if (!a || !a.ctx) return;
    const pl = g.player;
    let best = null, bd = 140;
    for (const t of this.trams) for (const m of t.mods) { const d = Math.hypot(m.x - pl.x, m.z - pl.z); if (d < bd) { bd = d; best = { t, m }; } }
    const c = a.ctx, now = c.currentTime;
    if (!this.voice) {
      if (!best) return;
      const V = this.voice = {};
      V.pan = c.createStereoPanner(); V.pan.connect(a.sfx || a.master);
      V.whine = c.createOscillator(); V.whine.type = 'sawtooth';
      V.wf = c.createBiquadFilter(); V.wf.type = 'bandpass'; V.wf.Q.value = 6;
      V.wg = c.createGain(); V.wg.gain.value = 0;
      V.whine.connect(V.wf).connect(V.wg).connect(V.pan);
      const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      let s = 1;
      for (let i = 0; i < len; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
      V.noise = c.createBufferSource(); V.noise.buffer = buf; V.noise.loop = true;
      V.nf = c.createBiquadFilter(); V.nf.type = 'lowpass'; V.nf.frequency.value = 260;
      V.ng = c.createGain(); V.ng.gain.value = 0;
      V.noise.connect(V.nf).connect(V.ng).connect(V.pan);
      V.whine.start(); V.noise.start();
    }
    const V = this.voice;
    const p = best ? a.place(best.m.x, best.m.z, 8, 140) : null;
    const sp = best ? best.t.v : 0, k = p ? p.g : 0;
    const ride = this.rider ? 0.45 : 0;
    const gain = (k + ride) * Math.min(1, sp / 4);
    V.whine.frequency.setTargetAtTime(90 + sp * 38, now, 0.2);
    V.wf.frequency.setTargetAtTime(400 + sp * 95, now, 0.2);
    V.wg.gain.setTargetAtTime(0.022 * gain, now, 0.15);
    V.ng.gain.setTargetAtTime(0.09 * (k + ride) * Math.min(1, sp / 6), now, 0.15);
    if (p) V.pan.pan.setTargetAtTime(this.rider ? 0 : p.pan, now, 0.1);
  }

  // ---- Each frame --------------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player;
    if (g.interior && !this.rider) { this.quiet(); return; }
    // Near the line at all?
    const nx = clamp(pl.x, 440, 960), nz = clamp(pl.z, 220, 1030);
    const far = Math.hypot(pl.x - nx, pl.z - nz) > NEAR;
    if (far && !this.rider) { for (const t of [...this.trams]) this.despawn(t); this.seeded = false; this.quiet(); return; }
    const h = g.sky.time ?? 12, hw = this.headway(h);
    if (!this.trams.length && hw && !this.seeded) this.seed();
    this.seeded = true;
    for (let i = 0; i < this.tracks.length; i++) {
      if (!hw) continue;
      if ((this.nextT[i] -= dt) <= 0) { this.nextT[i] = this.spawn(i) ? hw * rand.range(0.85, 1.2) : 5; }
    }
    // (the lights: brighter at night, the glass lit from within)
    const night = g.sky.night || 0;
    LIGHT_MAT.color.setScalar(0.7 + night * 1.6);
    for (const t of [...this.trams]) {
      this.move(t, dt);
      if (t.s - TRAM_LEN > t.tr.len) { this.despawn(t); continue; }
      // (the leaves only where they can be seen: the rest is plain matrices)
      const m = t.mods[2], d = Math.hypot(m.x - pl.x, m.z - pl.z);
      this.place(t, d < 260);
      if (d < 160) this.collide(t, dt);
      // Passengers while near; none far off.
      if (d < 110 && (this.rider ? this.rider.t === t || d < 70 : true)) {
        t.paxT -= dt;
        if (t.paxT <= 0 && t.seats.filter((s) => s.p).length < t.wantPax) { t.paxT = 0.25; this.addPax(t); }
      } else if (d > 160) for (const s of t.seats) if (s.p) this.dropPax(t, s);
      for (const s of t.seats) if (s.p) { s.x = s.mod.x; s.z = s.mod.z; }
      for (const r of t.riders) if (r.inVehicle) { r.inVehicle.x = r.inVehicle.mod.x; r.inVehicle.z = r.inVehicle.mod.z; }
      // (a tram seen over the rooftops of the far bank: nothing to hide)
      const show = d < 900;
      for (const mm of t.mods) mm.obj.visible = show;
      t.doors.visible = show && d < 250;
    }
    // Boarding, the ticket machine.
    if (!this.rider && !pl.vehicle && !pl.dead && !g.interior && !pl.boarding && nx === pl.x && nz === pl.z) {
      const dn = this.doorNear(pl.x, pl.z);
      const mc = this.machineNear(pl.x, pl.z);
      if (dn && !g.hud.helpLocked) g.hud.help(`F : monter dans le tram (→ ${dn.t.dest})${this.hasTicket() ? '' : ' — sans ticket'}`);
      else if (mc && !g.hud.helpLocked) g.hud.help(`E : acheter un ticket TCL (2,10 €)${this.tickets ? ` — ${this.tickets} en poche` : ''}`);
      if (dn && (g.input.take('KeyF') || (g.input.hit('Enter') && !g.missions.talking())) && !pl.nearestVehicle(2.2)) this.board(dn);
      else if (mc && g.input.take('KeyE')) this.buyTicket();
    }
    this.voiceUpdate();
  }

  quiet() {
    const V = this.voice, a = this.game.audio;
    if (V && a && a.ctx) { V.wg.gain.setTargetAtTime(0, a.ctx.currentTime, 0.1); V.ng.gain.setTargetAtTime(0, a.ctx.currentTime, 0.1); }
  }

  // New game, respawn: off the tram, the line emptied.
  reset() {
    if (this.rider) { const pl = this.game.player; pl.tramRide = null; const h = pl.h; h.root.removeFromParent(); this.game.scene.add(h.root); h.passenger = false; this.rider = null; }
    for (const t of [...this.trams]) this.despawn(t);
    this.nextT = this.tracks.map((_, i) => 4 + i * 35);
    this.seeded = false;
  }
}

// Shaders compiled at the title (render/warmup.js): a module of each kind.
export function tramWarmMeshes() {
  const t = buildTram('Debourg');
  void wrapAngle; void GLASS_MAT; void BODY_MAT;
  return [...t.mods.slice(0, 3).map((m) => m.obj), t.doors];
}
