// Plastic explosive with a radio detonator, as in GTA: the « Quenelle »
// block (Marcel sells them at the Arsenal, one at a time). Thrown, a
// charge sticks to what it hits first: a wall, a car (and rides away with
// it), someone (who runs off screaming), the road. In a car, the click
// drops one on the road behind. With one in hand, E puts it by hand: under
// a parked car, out of sight (if somebody else drives off in it, it goes
// off), on the front of a cash machine (the solid-explosive cousin of the
// gas attack), on the back doors of a cash-in-transit van (they
// burst open, the bags fall out), on a bank's strongroom door. G sets off
// every charge within reach of the detonator, a tenth of a second apart; a
// bullet into one sets it off too. Five can be armed at once.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from '../world/grid.js';
import { isWater } from '../world/riverScene.js';
import { WEAPONS } from './weapons.js';
import { dist, clamp, rand } from '../util.js';

const MAX = 5; // armed at once
const RANGE = 320; // the detonator's reach (m)
const CARRY = 5; // blocks on him
const GRAV = 13;
const PLANT_T = 1.6; // seconds to put one by hand
const SEE_R = 14; // who notices a charge land next to them

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _w = new THREE.Vector3();
const _e = new THREE.Euler();

// The block: putty in grey tape, the detonator box on top, its stub aerial;
// the lamp is its own mesh (it blinks). Lying flat, the face it sticks by
// at y = 0.
let GEO = null;
function charge() {
  if (!GEO) {
    const box = (c, w, h, d, x, y, z) => {
      const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
      const col = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      g.deleteAttribute('uv');
      return g;
    };
    const ant = new THREE.CylinderGeometry(0.003, 0.003, 0.07, 5).translate(0.075, 0.095, -0.03).toNonIndexed();
    { const n = ant.attributes.position.count, a = new Float32Array(n * 3).fill(0.05); ant.setAttribute('color', new THREE.BufferAttribute(a, 3)); ant.deleteAttribute('uv'); }
    GEO = {
      body: mergeGeometries([
        box(0xe2d9bf, 0.22, 0.05, 0.11, 0, 0.025, 0),
        box(0x6c6f73, 0.026, 0.054, 0.114, -0.06, 0.025, 0),
        box(0x6c6f73, 0.026, 0.054, 0.114, 0.06, 0.025, 0),
        box(0x1c1c1c, 0.07, 0.03, 0.05, 0.05, 0.065, -0.02),
        box(0x9a1d14, 0.012, 0.004, 0.03, 0.018, 0.056, 0.03),
        box(0x1d3d8a, 0.012, 0.004, 0.03, 0.03, 0.056, 0.03),
        ant,
      ]),
      mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 }),
      lamp: new THREE.SphereGeometry(0.007, 6, 4).translate(0.07, 0.083, 0.0),
      on: new THREE.MeshBasicMaterial({ color: 0xff2a1a }),
      off: new THREE.MeshBasicMaterial({ color: 0x3a0806 }),
    };
  }
  const m = new THREE.Mesh(GEO.body, GEO.mat);
  m.castShadow = true;
  const lamp = new THREE.Mesh(GEO.lamp, GEO.off);
  m.add(lamp);
  m.userData.noBatch = true; lamp.userData.noBatch = true;
  return { mesh: m, lamp };
}
export function chargeWarmMeshes() { const c = charge(); c.lamp.material = GEO.on; return [c.mesh]; }

export class Charges {
  constructor(game) {
    this.game = game;
    this.list = []; // { mesh, lamp, on: 'car'|'ped'|'wall'|'ground', v, p, l (local), ln (local normal), x, y, z, t, hidden, trap, atm, van, hook, interior }
    this.flying = []; // thrown, not yet stuck
    this.queue = []; // going off: { c, t }
    this.plant = null; // by hand: { kind, t, ... }
    this.stats = { thrown: 0, planted: 0, blown: 0, cars: 0, vans: 0, atms: 0, vaults: 0, traps: 0 };
    this.told = false;
  }

  reset() {
    for (const c of this.list) c.mesh.removeFromParent();
    for (const f of this.flying) f.mesh.removeFromParent();
    for (const w of this.wrecks || []) for (const o of w.objs) o.removeFromParent();
    this.wrecks = [];
    this.list = []; this.flying = []; this.queue = []; this.plant = null;
  }

  // ---- What he carries ---------------------------------------------------------
  count() { const inv = this.game.player.ammo.c4; return inv ? inv.clip + inv.reserve : 0; }
  take() {
    const pl = this.game.player, inv = pl.ammo.c4;
    if (!inv || inv.clip + inv.reserve <= 0) return false;
    if (inv.clip > 0) inv.clip--; else inv.reserve--;
    if (inv.clip === 0 && inv.reserve > 0) { inv.clip = 1; inv.reserve--; }
    if (inv.clip + inv.reserve <= 0) { delete pl.ammo.c4; if (pl.weapon === 'c4') pl.weapon = 'fists'; }
    return true;
  }

  // The Arsenal's row (pickups.js).
  arsenalRows(items, buy) {
    const g = this.game, pl = g.player, w = WEAPONS.c4, n = this.count();
    if (n >= CARRY) { items.push({ label: `${w.name} (vous en portez ${CARRY}, le maximum)`, tag: 'Plein', action: () => { g.hud.toast(`Marcel : « ${CARRY}, c’est déjà de quoi raser la rue. »`); return false; } }); return; }
    items.push({ label: `${w.name} et son détonateur (${n}/${CARRY})`, price: w.ammoPrice, action: buy(w.ammoPrice, () => {
      pl.giveWeapon('c4', 1);
      if (!this.told) {
        this.told = true;
        g.hud.toast('Pain de plastic : clic pour le lancer (il colle là où il touche), E pour le poser à la main sous une voiture ou sur un distributeur, G pour tout faire sauter. Une balle dedans le fait sauter aussi.');
      }
    }) });
  }

  // ---- Throwing ----------------------------------------------------------------
  throwOne() {
    const g = this.game, pl = g.player;
    if (pl.vehicle) return;
    if (!this.take()) { g.audio.click(); return; }
    pl.punchT = 0.3;
    const pos = new THREE.Vector3(), vel = new THREE.Vector3();
    g.combat.throwStart(pos, vel);
    const { mesh, lamp } = charge();
    mesh.position.copy(pos);
    g.scene.add(mesh);
    this.flying.push({ mesh, lamp, pos, vel, t: 0, spin: rand.range(5, 9) });
    g.audio.noiseBurst(0.1, 600, 0.1);
    this.stats.thrown++;
  }

  // Dropped out of the car on the road behind (the click, at the wheel).
  dropFromCar(v) {
    const g = this.game;
    if (!this.take()) { g.audio.click(); return; }
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let x = v.x - fx * (v.halfL + 0.6), z = v.z - fz * (v.halfL + 0.6);
    if (g.grid.blocked(x, z)) { x = v.x; z = v.z; }
    this.stick({ on: 'ground', x, y: 0.02, z, n: UP });
    g.audio.noiseBurst(0.08, 900, 0.08);
    this.stats.thrown++;
  }

  updateFlying(dt) {
    const g = this.game, grid = g.grid;
    const ceil = g.interior ? g.interior.B.H - 0.1 : 60;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      f.vel.y -= GRAV * dt;
      const n = _v.copy(f.pos).addScaledVector(f.vel, dt);
      let hit = null;
      // A wall (or furniture below hip height): stuck on its face.
      const wall = (x, z, y) => { const t = grid.type(x, z); return t === T.BUILD || (t === T.OBST && y < (g.interior ? 0.9 : 1.6)); };
      if (wall(n.x, n.z, n.y)) {
        const bx = wall(n.x, f.pos.z, n.y), bz = wall(f.pos.x, n.z, n.y);
        const nn = new THREE.Vector3(bx || !bz ? -Math.sign(f.vel.x) : 0, 0, bz && !bx ? -Math.sign(f.vel.z) : 0);
        if (!nn.x && !nn.z) nn.set(-Math.sign(f.vel.x) || 1, 0, 0);
        nn.normalize();
        // (right up to the face: the crossing found by halving the step)
        let a = 0, b = 1;
        for (let k = 0; k < 6; k++) {
          const m = (a + b) / 2;
          if (wall(f.pos.x + (n.x - f.pos.x) * m, f.pos.z + (n.z - f.pos.z) * m, n.y)) b = m; else a = m;
        }
        hit = { on: 'wall', x: f.pos.x + (n.x - f.pos.x) * a, y: clamp(f.pos.y + (n.y - f.pos.y) * a, 0.15, ceil - 0.2), z: f.pos.z + (n.z - f.pos.z) * a, n: nn };
        if (grid.type(f.pos.x, f.pos.z) === T.OBST && n.y < 1) hit.n = UP;
      }
      if (!hit && n.y > ceil) hit = { on: 'wall', x: n.x, y: ceil, z: n.z, n: new THREE.Vector3(0, -1, 0) };
      // A car or a boat-free road: the first car in the way.
      if (!hit) {
        for (const v of g.vehicles) {
          if (v.removed || Math.abs(v.x - n.x) > 4 || Math.abs(v.z - n.z) > 4) continue;
          if (n.y < v.def.hgt + (v.y || 0) && v.contains(n.x, n.z, 0.05)) { hit = { on: 'car', v, x: n.x, y: n.y, z: n.z, from: f.pos }; break; }
        }
      }
      // Someone (never Jo, never a story character).
      if (!hit) {
        for (const q of g.peds.list) {
          if (q.dead || q.inVehicle || q.removed || q.ally) continue;
          if (Math.abs(q.x - n.x) < 0.34 && Math.abs(q.z - n.z) < 0.34 && n.y < (q.y || 0) + 1.75 && n.y > (q.y || 0) + 0.5) { hit = { on: 'ped', p: q, x: n.x, y: n.y, z: n.z }; break; }
        }
      }
      // The river: lost.
      if (!hit && !g.interior && isWater(n.x, n.z) && n.y <= 0.1) {
        if (g.river) g.river.splash(n.x, n.z, 0.3);
        f.mesh.removeFromParent(); this.flying.splice(i, 1);
        g.hud.toast('Le pain de plastic a coulé.');
        continue;
      }
      if (!hit && n.y <= 0.02) hit = { on: 'ground', x: n.x, y: 0.02, z: n.z, n: UP };
      if (hit) {
        f.mesh.removeFromParent();
        this.flying.splice(i, 1);
        this.stick(hit, { mesh: f.mesh, lamp: f.lamp });
        continue;
      }
      f.pos.copy(n);
      f.mesh.position.copy(n);
      f.mesh.rotation.x += f.spin * dt; f.mesh.rotation.z += f.spin * 0.7 * dt;
    }
  }

  // ---- Sticking ----------------------------------------------------------------
  // Makes the charge of a hit: where it sits, on what, and how it is turned.
  stick(hit, made = null, opts = {}) {
    const g = this.game;
    const { mesh, lamp } = made || charge();
    const c = { mesh, lamp, on: hit.on, t: 0, hidden: !!opts.hidden, trap: !!opts.trap, atm: opts.atm || null, van: null, hook: opts.hook || null, interior: g.interior || null, l: null, ln: null, x: hit.x, y: hit.y, z: hit.z };
    if (hit.on === 'car') {
      const v = hit.v;
      c.v = v;
      // In the car's frame: its yaw (or its full pose when tilted).
      const q = this.carQ(v, _q).invert();
      const L = _w.set(hit.x - v.x, hit.y - (v.q ? v.y : 0), hit.z - v.z).applyQuaternion(q);
      const W = v.halfW, Lh = v.halfL, H = v.def.hgt;
      let ln;
      if (opts.under) {
        L.set(clamp(L.x, -W * 0.5, W * 0.5), 0.28, clamp(L.z, -Lh * 0.6, Lh * 0.6));
        ln = new THREE.Vector3(0, -1, 0);
      } else if (L.y > H - 0.45 || (hit.from && hit.from.y > H)) {
        // (on the roof, or the bonnet and the boot lid lower down)
        const roof = Math.abs(L.z) < Lh * 0.38 || v.def.van || v.def.bus;
        L.set(clamp(L.x, -W * 0.85, W * 0.85), roof ? H : H * 0.62, clamp(L.z, -Lh * 0.9, Lh * 0.9));
        ln = UP.clone();
      } else if (Math.abs(L.x) / W > Math.abs(L.z) / Lh) {
        const s = Math.sign(L.x) || 1;
        L.set(s * W * 0.99, clamp(L.y, 0.45, H * 0.62), clamp(L.z, -Lh * 0.9, Lh * 0.9));
        ln = new THREE.Vector3(s, 0, 0);
      } else {
        const s = Math.sign(L.z) || 1;
        L.set(clamp(L.x, -W * 0.85, W * 0.85), clamp(L.y, 0.45, H * 0.62), s * Lh * 0.99);
        ln = new THREE.Vector3(0, 0, s);
      }
      c.l = L.clone(); c.ln = ln;
      // (the back doors of a cash-in-transit van: systems/cashTransit.js)
      if (g.cashTransit && g.cashTransit.s && g.cashTransit.s.v === v && L.z < -Lh * 0.55 && !opts.under) c.van = g.cashTransit.s;
    } else if (hit.on === 'ped') {
      const p = hit.p;
      c.p = p;
      // (front or back: the side it came from)
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      c.side = (hit.x - p.x) * fx + (hit.z - p.z) * fz >= 0 ? 1 : -1;
      c.hy = clamp(hit.y - (p.y || 0), 0.9, 1.4);
    } else {
      c.n = (hit.n || UP).clone();
    }
    g.scene.add(mesh);
    this.list.push(c);
    this.place(c);
    // Too many: the oldest is let go (its lamp dies).
    if (this.list.length > MAX) this.fizzle(this.list[0]);
    g.audio.tone(2600, 0.04, 0.04, 'square');
    g.audio.noiseBurst(0.06, 1400, 0.08);
    if (!c.hidden) this.noticed(c);
    if (!this.toldG) { this.toldG = true; g.hud.toast('Charge armée. G pour la mise à feu (toutes les charges à portée).'); }
    return c;
  }

  carQ(v, out) {
    if (v.q) return out.copy(v.q);
    return out.setFromAxisAngle(UP, v.heading);
  }

  // Where a charge is now (it rides with what it is stuck to).
  place(c) {
    const m = c.mesh;
    if (c.on === 'car') {
      const v = c.v, q = this.carQ(v, _q);
      _w.copy(c.l).applyQuaternion(q);
      c.x = v.x + _w.x; c.y = (v.q ? v.y : 0) + _w.y; c.z = v.z + _w.z;
      m.position.set(c.x, c.y, c.z);
      _n.copy(c.ln).applyQuaternion(q);
      m.quaternion.setFromUnitVectors(UP, _n);
      // (along the car, turned with it)
      _q2.setFromAxisAngle(UP, Math.abs(c.ln.y) > 0.5 ? 0 : Math.PI / 2);
      m.quaternion.multiply(_q2);
      return;
    }
    if (c.on === 'ped') {
      const p = c.p, down = p.dead || p.rag || p.fly;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const r = down ? 0 : 0.15;
      c.x = p.x + fx * r * c.side; c.z = p.z + fz * r * c.side;
      c.y = (p.y || 0) + (down ? 0.28 : c.hy);
      m.position.set(c.x, c.y, c.z);
      if (down) m.quaternion.identity();
      else {
        _n.set(fx * c.side, 0, fz * c.side);
        m.quaternion.setFromUnitVectors(UP, _n);
        _q2.setFromAxisAngle(UP, Math.PI / 2);
        m.quaternion.multiply(_q2);
      }
      return;
    }
    m.position.set(c.x, c.y, c.z);
    m.quaternion.setFromUnitVectors(UP, c.n);
    if (Math.abs(c.n.y) > 0.5) { _q2.setFromAxisAngle(UP, (c.x * 7.1 + c.z * 3.3) % 6.28); m.quaternion.multiply(_q2); }
  }

  // Seen landing: those close by run, someone says it, the police (or a
  // witness) hear of explosives.
  noticed(c) {
    const g = this.game, grid = g.grid;
    let saw = 0;
    for (const p of g.peds.list) {
      if (p.dead || p.removed || p.inVehicle || p.persistent || p.ally || p.brain) continue;
      const dx = p.x - c.x, dz = p.z - c.z;
      if (Math.abs(dx) > SEE_R || Math.abs(dz) > SEE_R) continue;
      const d = Math.hypot(dx, dz);
      if (d > SEE_R || (p !== c.p && !grid.lineOfSight(p.x, p.z, c.x, c.z))) continue;
      if (p.cop) { saw += 2; continue; }
      p.state = 'flee'; p.threat = { x: c.x, z: c.z }; p.timer = 14;
      if (saw < 1 && g.speech && p !== c.p) g.speech.say(p, 'bombSeen', { force: true });
      saw++;
    }
    if (c.on === 'ped' && c.p && !c.p.cop) {
      const p = c.p;
      if (!p.brain && !p.persistent) { p.state = 'flee'; p.threat = { x: g.player.x, z: g.player.z }; p.timer = 25; }
      if (g.speech) g.speech.say(p, 'bombOnMe', { force: true, cd: 0 });
    }
    if (saw) g.police.crime(saw >= 2 ? 2 : 1, c.x, c.z, 'explosive');
  }

  fizzle(c) {
    const i = this.list.indexOf(c);
    if (i >= 0) this.list.splice(i, 1);
    c.mesh.removeFromParent();
  }

  // ---- By hand -----------------------------------------------------------------
  // What E would do with a block in hand (null: nothing here).
  handPrompt() {
    const g = this.game, pl = g.player;
    if (pl.weapon !== 'c4' || pl.vehicle || pl.dead || pl.rag || pl.swim || pl.busy || g.interior || this.plant) return null;
    if (g.input.aiming()) return null;
    // A cash machine in front of him.
    if (g.atmRaid) {
      const a = g.atmRaid.near(pl);
      if (a && !a.out && !this.list.some((c) => c.atm === a)) return { kind: 'atm', a, text: 'coller le pain de plastic sur le distributeur' };
    }
    // The back doors of a cash-in-transit van at its round.
    const S = g.cashTransit && g.cashTransit.s;
    if (S && !S.blown && !S.v.removed && !S.v.dead && S.v.speed < 0.5 && !this.list.some((c) => c.van === S)) {
      const v = S.v, fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      if (dist(pl.x, pl.z, v.x - fx * (v.halfL + 0.4), v.z - fz * (v.halfL + 0.4)) < 1.6) return { kind: 'van', v, text: 'coller le pain de plastic sur les portes arrière du fourgon' };
    }
    // A car beside him: under it.
    let best = null, bd = 1.9;
    for (const v of g.vehicles) {
      if (v.removed || v.dead || v.isBoat || v.def.bike || v === pl.vehicle) continue;
      if (Math.abs(v.x - pl.x) > 5 || Math.abs(v.z - pl.z) > 5) continue;
      // (distance to the body's edge)
      const q = this.carQ(v, _q).invert();
      const L = _w.set(pl.x - v.x, 0, pl.z - v.z).applyQuaternion(q);
      const ex = Math.max(0, Math.abs(L.x) - v.halfW), ez = Math.max(0, Math.abs(L.z) - v.halfL);
      const d = Math.hypot(ex, ez);
      if (d < bd) { bd = d; best = { v, lz: L.z }; }
    }
    if (best) {
      const v = best.v;
      if (v.def.armored) return null;
      if (v.driver && v.driver !== 'player' && v.speed > 0.5) return null;
      return { kind: 'car', v, text: v.driver && v.driver !== 'player' ? 'glisser le pain de plastic sous la voiture' : 'piéger la voiture (sous le plancher : saute au démarrage, ou sur G)' };
    }
    return null;
  }

  startPlant(P) {
    const g = this.game, pl = g.player;
    this.plant = { ...P, t: 0 };
    pl.speed = 0; pl.vx = pl.vz = 0;
    if (P.kind === 'atm') pl.heading = Math.atan2(-P.a.nx, -P.a.nz);
    else pl.heading = Math.atan2(P.v.x - pl.x, P.v.z - pl.z);
    g.audio.noiseBurst(0.25, 500, 0.06);
  }

  // Player.update hands over while he is at it (true: his frame is done).
  updatePlayer(dt) {
    const g = this.game, pl = g.player, P = this.plant, input = g.input;
    if (!P) return false;
    const ax = input.axis();
    // (moved off, aimed, or the car drove away)
    const gone = P.v && (P.v.removed || P.v.dead || dist(P.v.x, P.v.z, pl.x, pl.z) > Math.max(P.v.halfL, P.v.halfW) + 3);
    if (pl.dead || pl.rag || pl.vehicle || gone || input.aiming() || Math.abs(ax.x) + Math.abs(ax.y) > 0.5) { this.plant = null; g.hud.progress(null); return false; }
    P.t += dt;
    pl.speed = 0; pl.vx = pl.vz = 0;
    if (pl.h.gun) pl.h.gun.visible = P.t < 0.3;
    pl.h.animate(dt, 0, P.kind === 'atm' ? 'atm' : P.kind === 'van' ? 'work' : 'crouch');
    g.hud.progress(P.kind === 'car' ? 'Le pain de plastic sous le plancher…' : P.kind === 'van' ? 'Le pain de plastic sur les portes blindées…' : 'Le pain de plastic contre la façade du distributeur…', P.t / PLANT_T);
    if (P.t < PLANT_T) return true;
    this.plantDone();
    return true;
  }

  plantDone() {
    const g = this.game, P = this.plant;
    this.plant = null;
    g.hud.progress(null);
    if (!this.take()) return;
    this.stats.planted++;
    if (P.kind === 'atm') {
      const a = P.a, f = g.atmRaid.face(a, 1.1, 0.02);
      this.stick({ on: 'wall', x: f.x, y: f.y, z: f.z, n: new THREE.Vector3(a.nx, 0, a.nz) }, null, { atm: a });
      g.hud.toast('Le pain de plastic est collé contre la bouche à billets. Reculez, puis G.');
    } else if (P.kind === 'van') {
      const v = P.v;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      this.stick({ on: 'car', v, x: v.x - fx * v.halfL, y: 1.25, z: v.z - fz * v.halfL }, null, {});
      g.hud.toast('Charge sur les portes du fourgon. Reculez et G : les sacs tomberont à l’arrière.');
    } else {
      const v = P.v, drv = v.driver && v.driver !== 'player';
      this.stick({ on: 'car', v, x: v.x, y: 0.3, z: v.z }, null, { under: true, hidden: true, trap: true });
      g.hud.toast(drv ? 'Charge sous la voiture : elle saute dès qu’elle repart, ou sur G.' : 'Voiture piégée : le premier qui démarre saute avec. Ou G quand vous voulez.');
    }
  }

  // A bank's strongroom door (bankDefs.js): put by hand there, its own
  // hook when it goes off.
  plantAt(x, y, z, nx, nz, hook) {
    if (!this.take()) return null;
    this.stats.planted++;
    return this.stick({ on: 'wall', x, y, z, n: new THREE.Vector3(nx, 0, nz) }, null, { hook, hidden: true });
  }

  // ---- Going off ----------------------------------------------------------------
  armedNear() {
    const g = this.game, pl = g.player;
    const px = pl.vehicle ? pl.vehicle.x : pl.x, pz = pl.vehicle ? pl.vehicle.z : pl.z;
    return this.list.filter((c) => (c.interior || null) === (g.interior || null) && !this.queue.some((q) => q.c === c) && dist(c.x, c.z, px, pz) < RANGE);
  }

  detonateAll() {
    const g = this.game, pl = g.player;
    const near = this.armedNear();
    // The detonator's two beeps, the thumb on the button.
    g.audio.tone(1800, 0.05, 0.05, 'square');
    g.audio.tone(2400, 0.05, 0.05, 'square', 0.07);
    if (!near.length) { g.hud.toast(this.list.length ? 'Hors de portée du détonateur.' : 'Aucune charge armée.'); return; }
    near.sort((a, b) => dist(a.x, a.z, pl.x, pl.z) - dist(b.x, b.z, pl.x, pl.z));
    near.forEach((c, i) => this.queue.push({ c, t: 0.15 + i * 0.11 }));
  }

  boom(c) {
    const g = this.game;
    const i = this.list.indexOf(c);
    if (i < 0) return;
    this.list.splice(i, 1);
    c.mesh.removeFromParent();
    this.stats.blown++;
    g.stats.c4Blown = (g.stats.c4Blown || 0) + 1;
    this.place(c);
    const pos = new THREE.Vector3(c.x, Math.max(0.3, c.y), c.z);
    // A cash machine: the front torn off, the cassettes on the pavement.
    if (c.atm && g.atmRaid && !c.atm.out) { this.stats.atms++; g.atmRaid.blowMachine(c.atm, 'c4'); return; }
    // The cash van's back doors.
    if (c.van && g.cashTransit && g.cashTransit.s === c.van && !c.v.removed) {
      this.stats.vans++;
      g.combat.blast(pos, { radius: 5.5, dmg: 200, from: 'player' });
      g.cashTransit.blownOpen(c.van);
      this.vanDoors(c.v);
      return;
    }
    if (c.hook) { const h = c.hook; c.hook = null; g.combat.blast(pos, { radius: 5, dmg: 220, from: 'player' }); h(); this.stats.vaults++; return; }
    g.combat.blast(pos, { radius: 7.5, dmg: 260, from: 'player' });
    if (c.on === 'car' && c.v && !c.v.removed) {
      const v = c.v;
      this.stats.cars++;
      g.stats.c4Cars = (g.stats.c4Cars || 0) + 1;
      // (stuck right on it: the car goes up at once; an armoured van holds)
      if (!v.dead && !v.def.armored) { v.lastHitBy = 'player'; g.explodeVehicle(v); }
      else if (!v.dead) v.damage(1600);
    }
    if (c.on === 'ped' && c.p && !c.p.dead) c.p.damage(500, 'player', 'explosion');
  }

  // The van's back blown open: the dark hold where the doors were, the two
  // leaves on the road behind (scene meshes, gone with the van).
  vanDoors(v) {
    const g = this.game;
    // (the leaves' outer skin, grimy, seen in the shade of the road)
    const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(v.paint ?? 0xd9dcdf).multiplyScalar(0.62), roughness: 0.7, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 });
    const grp = new THREE.Group();
    const W = v.halfW * 1.6, H = v.def.hgt * 0.62;
    const hold = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.04), dark);
    hold.position.set(0, 0.45 + H / 2, -v.halfL - 0.015);
    grp.add(hold);
    // (a case and a bag left in the hold)
    const cs = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.6 }));
    cs.position.set(-0.35, 0.62, -v.halfL + 0.05);
    grp.add(cs);
    grp.position.set(v.x, v.q ? v.y : 0, v.z);
    this.carQ(v, grp.quaternion);
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const leaves = [];
    for (const sd of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(W / 2, 0.05, H), paint);
      const out = rand.range(2.2, 4.2);
      d.position.set(v.x - fx * (v.halfL + out) + rx * sd * rand.range(0.6, 1.6), 0.03, v.z - fz * (v.halfL + out) + rz * sd * rand.range(0.6, 1.6));
      d.rotation.set(sd > 0 ? rand.range(0.05, 0.12) : 0, v.heading + rand.range(-0.7, 0.7), 0);
      if (sd > 0) d.position.y = 0.12; // (one propped on its hinge)
      d.castShadow = true;
      leaves.push(d);
    }
    for (const o of [grp, ...leaves]) { o.traverse((m) => { m.userData.noBatch = true; m.castShadow = true; }); g.scene.add(o); }
    (this.wrecks || (this.wrecks = [])).push({ v, objs: [grp, ...leaves] });
  }

  // A bullet along muzzle → dir for len metres: a charge it passes within a
  // hand of goes off.
  shotThrough(o, dir, len) {
    for (const c of this.list) {
      const dx = c.x - o.x, dy = c.y + 0.03 - o.y, dz = c.z - o.z;
      const t = dx * dir.x + dy * dir.y + dz * dir.z;
      if (t < 0 || t > len + 0.3) continue;
      const px = dx - dir.x * t, py = dy - dir.y * t, pz = dz - dir.z * t;
      if (px * px + py * py + pz * pz < 0.14 * 0.14 && !this.queue.some((q) => q.c === c)) { this.queue.push({ c, t: 0.02 }); return; }
    }
  }

  // ---- Every frame ---------------------------------------------------------------
  // Before the player: G and E are ours when there is a charge to fire or one
  // to put down (so nothing else answers the same key).
  preUpdate() {
    const g = this.game, pl = g.player, input = g.input;
    if (g.paused || pl.dead) return;
    if (input.hit('KeyG') && this.list.length && !pl.cuffed && !(g.burglary && g.burglary.carry) && !(g.props && g.props.held) && !(g.carry && g.carry.held)) {
      input.pressed.delete('KeyG');
      this.detonateAll();
    }
    if (pl.weapon === 'c4' && !this.plant) {
      const P = this.handPrompt();
      this.prompt = P;
      if (P && input.hit('KeyE')) { input.pressed.delete('KeyE'); this.startPlant(P); }
    } else this.prompt = null;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (this.flying.length) this.updateFlying(dt);
    // At the wheel, the click drops one behind.
    if (pl.vehicle && pl.weapon === 'c4' && (g.input.clicked & 1) && !pl.vehicle.isBoat && !g.phone.open) this.dropFromCar(pl.vehicle);
    // Charges going off one after the other.
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if ((q.t -= dt) <= 0) { this.queue.splice(i, 1); this.boom(q.c); }
    }
    // (a blown van's doors go with it)
    if (this.wrecks && this.wrecks.length) {
      for (let i = this.wrecks.length - 1; i >= 0; i--) {
        const w = this.wrecks[i], v = w.v;
        if (v.removed) { for (const o of w.objs) o.removeFromParent(); this.wrecks.splice(i, 1); continue; }
        // (the hold rides with the van, pushed by the blast or driven off)
        w.objs[0].position.set(v.x, v.q ? v.y : 0, v.z);
        this.carQ(v, w.objs[0].quaternion);
      }
    }
    if (!this.list.length) { this.hint(); return; }
    const blink = (g.time * 1.6) % 1 < 0.14;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      c.t += dt;
      // What it was on is gone.
      if ((c.on === 'car' && c.v.removed) || (c.on === 'ped' && c.p.removed) || (c.interior && c.interior !== g.interior)) { this.fizzle(c); continue; }
      if (c.on === 'car' || c.on === 'ped') this.place(c);
      c.lamp.material = blink ? GEO.on : GEO.off;
      c.mesh.visible = !c.interior || c.interior === g.interior;
      // A car bomb: somebody else drives off with it.
      if (c.trap && c.v && !c.v.dead && c.t > 1 && c.v.driver && c.v.driver !== 'player' && !c.v.driver.ally && pl.vehicle !== c.v && c.v.speed > 1.2 && !this.queue.some((q) => q.c === c)) {
        this.stats.traps++;
        g.stats.c4Traps = (g.stats.c4Traps || 0) + 1;
        g.audio.tone(900, 0.08, 0.05, 'square');
        this.queue.push({ c, t: 0.35 });
      }
    }
    this.hint();
  }

  hint() {
    const g = this.game, pl = g.player, hud = g.hud;
    if (pl.dead) return;
    // (these two keys are answered before anyone else's: preUpdate)
    const n = this.armedNear().length;
    if (n && this.list.length) hud.offer('G', `mise à feu (${n} charge${n > 1 ? 's' : ''})`, false, false, true);
    if (this.prompt) { hud.offer('E', this.prompt.text, false, false, true); return; }
    if (pl.weapon === 'c4') {
      const left = this.count();
      hud.help(pl.vehicle ? `Clic : lâcher une charge derrière (${left})` : `Clic : lancer (${left})`);
      if (!pl.vehicle) hud.help('Près d’une voiture ou d’un distributeur, le plastic se pose.');
    }
  }

  drawMinimap(dot) {
    if (!this.list.length) return;
    const g = this.game, flash = (g.time * 1.6) % 1 < 0.5;
    for (const c of this.list) if (!c.interior) dot(c.x, c.z, 2.6, flash ? '#ff3020' : '#7a120c', '#141414');
  }
}
