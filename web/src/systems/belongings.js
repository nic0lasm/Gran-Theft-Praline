// What people carry, let go: handbags, shopping bags, rucksacks, coffee
// cups, umbrellas, phones and hats.
//
// A passer-by knocked down by a car, blown over by a blast or a squall,
// shot, tackled, thrown off a bike, kept everything on: the paper bag
// stayed in the fist of a body tumbling over a bonnet, the handbag on the
// shoulder, the umbrella vanished, the hat stayed on the skull. Now, as
// the body goes, what it held leaves it with the speed it had (the fling of
// the arm for what was in a hand) and goes on as a body of the physics
// engine (debris.js keeps it: it tumbles, bounces, slides, floats or sinks
// in a river, is kicked by feet, pushed by cars, thrown by blasts):
//   - what is held in a hand goes nearly always (a paper bag, a phone, an
//     open umbrella, a coffee: peds.dropCup);
//   - a handbag slips off its shoulder more often the harder the blow, a
//     rucksack only in a hard one (both straps tear), a hat flies off
//     unless it is a helmet;
//   - the light ones are then the wind's (a = ½ρ·Cd·A·|u|·u / m on the wind
//     less their speed, a rotor's wash too): an open umbrella sails off
//     across a square and cartwheels on its rim, a cap skids along the
//     pavement, a paper bag tumbles, a cup rolls; a rucksack or a phone stay
//     where they fell;
//   - a hat is also lifted off a head by a squall (lift ½ρ·u²·Cl·A beating
//     its weight and the grip of the head, ~15 m/s), and the hero puts his
//     back on by walking over it.
// While carried, the bags swing (entities/bagSwing.js).

import * as THREE from 'three';
import { clamp, dist, makeRng } from '../util.js';
import { swingCarry, settleCarry, BAGS } from '../entities/bagSwing.js';
import { looseCarryGeo } from '../entities/humanoid.js';

const RHO = 1.2;
// The things let go: debris kind, mass (kg: debris.js KIND), the air on
// them (Cd·A, m²), and the shape for the engine.
export const ITEM = {
  handbag: { kg: 0.8, cda: 0.05, shape: 'box' },
  paperbag: { kg: 1.0, cda: 0.09, shape: 'box' },
  backpack: { kg: 4, cda: 0.1, shape: 'box' },
  cup: { kg: 0.08, cda: 0.006, shape: 'cyl' },
  phone: { kg: 0.19, cda: 0.004, shape: 'box' },
  hat: { kg: 0.12, cda: 0.05, shape: 'box' },
  // (open: ~0.8 m² of canopy, Cd ~1.2 into its hollow, ~0.5 over its dome)
  umbrella: { kg: 0.45, cda: 0.75, shape: 'hull' },
};
const SLOT_KIND = { side: 'handbag', handL: 'paperbag', back: 'backpack' };
const R_TRACK = 70; // m: people watched round the player
const R_AIR = 60; // m: loose things the wind moves
const R_SWING = 32; // m: bags swung round the camera
const MAX_OURS = 28; // loose things of ours at once
const HAT_U = 15; // m/s: the gust at a head that takes a hat off
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _c = new THREE.Vector3(), _up = new THREE.Vector3(), _air = { x: 0, y: 0, z: 0, u: 0 };
const _box = new THREE.Box3();

// The umbrella's hull, in its own frame (entities/humanoid.js
// umbrellaGeo): the canopy's rim, a ring part way up, the ferrule and the
// handle; turned inside out, the canopy is a cup thrown up round the top.
function umbrellaHull(inside) {
  const pts = [], rim = inside ? [0.36, 1.34] : [0.52, 0.76], mid = inside ? [0.22, 1.11] : [0.3, 0.93];
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; pts.push([Math.cos(a) * rim[0], rim[1], Math.sin(a) * rim[0]]); }
  for (let k = 0; k < 8; k++) { const a = ((k + 0.5) / 8) * Math.PI * 2; pts.push([Math.cos(a) * mid[0], mid[1], Math.sin(a) * mid[0]]); }
  pts.push([0, 1.03, 0], [0, -0.09, 0]);
  return pts;
}
const UMB_HULL = [umbrellaHull(false), umbrellaHull(true)];

export class Belongings {
  constructor(game) {
    this.game = game;
    this.on = true; // (off for comparisons: nothing let go, no swing, no wind on them)
    this.rng = makeRng(0x5ac5); // (its own: the game's seeded one stays as it was)
    this.st = new WeakMap(); // person → { down, pend, s, umb, x, z, vx, vz }
    this.ours = []; // { d, kind, t, owner }
    this.heroHat = null; // { d, child, gear }
    this.count = 0; // let go since the start (tests)
    this.byKind = {};
    this.last = null;
    this.stats = { swung: 0, air: 0, gustHats: 0 };
  }

  reset() {
    const D = this.game.debris;
    for (const o of this.ours) this.forget(o, D);
    this.ours.length = 0;
    this.heroHat = null;
    this.st = new WeakMap();
  }

  // An item's lying body gone, the piece removed (debris.js lists too).
  forget(o, D) {
    const d = o.d;
    if (!D || !d) return;
    if (d.rec) D.release(d.rec);
    D.drop(d);
    const i = D.down.indexOf(d);
    if (i >= 0) D.down.splice(i, 1);
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (!g.peds || !pl) return;
    const cam = g.camera.position;
    const engine = this.on && !g.interior && g.debris && g.debris.engine();
    // People: the moment each goes down (a body thrown or falling).
    this.person(pl, true, dt, engine);
    for (const p of g.peds.list) {
      if (p.removed || !p.h) continue;
      if (Math.abs(p.x - pl.x) > R_TRACK || Math.abs(p.z - pl.z) > R_TRACK) { this.st.delete(p); continue; }
      this.person(p, false, dt, engine);
    }
    // Their bags swinging, near the camera.
    BAGS.on = this.on;
    BAGS.n = 0;
    const now = g.time, air = (x, y, z, o) => g.wind.air(x, y, z, o);
    this.swing(pl, cam, now, air);
    for (const p of g.peds.list) if (!p.removed && p.h && p.h.carry.length) this.swing(p, cam, now, air);
    this.stats.swung = BAGS.n;
    if (!engine) return;
    this.airOn(dt, engine);
    this.heroHatBack();
    // Too many lying about: the oldest still ones go.
    if (this.ours.length > MAX_OURS) {
      const D = g.debris;
      for (let i = 0; i < this.ours.length && this.ours.length > MAX_OURS; i++) {
        const o = this.ours[i];
        if (o.d.rec && D.awake.has(o.d.rec)) continue;
        if (this.heroHat && this.heroHat.d === o.d) continue;
        this.forget(o, D);
        this.ours.splice(i--, 1);
      }
    }
    // Gone from debris.js (put away far off): ours too.
    if ((this.chk = (this.chk || 0) - dt) <= 0) {
      this.chk = 1;
      for (let i = this.ours.length - 1; i >= 0; i--) if (!this.ours[i].d.piece) this.ours.splice(i, 1);
      if (this.heroHat && !this.heroHat.d.piece) this.heroHat = null;
    }
  }

  swing(p, cam, now, air) {
    const h = p.h;
    if (!h || !h.carry || !h.carry.length) return;
    const far = Math.abs(p.x - cam.x) > R_SWING || Math.abs(p.z - cam.z) > R_SWING;
    // (sitting, lying, in a seat, out of the scene: fixed as it is drawn)
    if (far || !this.on || p.rag || p.fly || p.inVehicle || p.vehicle || p.dead || p.bench || (h.fall || 0) > 0.3 || h.carryHidden || h.animState === 'sit' || h.animState === 'ragdoll') { settleCarry(h); return; }
    swingCarry(h, now, air);
  }

  // One person: going down now? (a pending let-go waits a few frames for
  // the body's speed).
  person(p, hero, dt, engine) {
    let st = this.st.get(p);
    const h = p.h;
    if (!st) { st = { down: false, pend: null, umb: false, x: p.x, z: p.z, vx: 0, vz: 0 }; this.st.set(p, st); }
    if (dt > 0) {
      const vx = (p.x - st.x) / dt, vz = (p.z - st.z) / dt;
      if (vx * vx + vz * vz < 900) { st.vx = vx; st.vz = vz; }
    }
    st.x = p.x; st.z = p.z;
    const down = hero ? !!p.rag : !!(p.fly || p.rag);
    if (down && !st.down && engine && !p.inVehicle && !p.vehicle) st.pend = { t: 0, s: 0, umb: st.umb };
    st.down = down;
    if (st.pend) {
      const P = st.pend;
      P.t += dt;
      const f = p.fly, rv = p.rag && p.rag.vel;
      if (f) P.s = Math.max(P.s, Math.hypot(f.vx || 0, f.vy || 0, f.vz || 0));
      if (rv) P.s = Math.max(P.s, rv.length());
      P.s = Math.max(P.s, Math.hypot(st.vx, st.vz));
      if (P.t >= 0.05 || !down) { st.pend = null; if (engine) this.letGo(p, hero, P, st); }
    }
    // Running for it in a panic (a car coming, shots): the umbrella is
    // dropped as often as folded (peds.js folds it away out of a walk).
    const umb = !!(h.umbrella && h.umbrella.visible);
    if (st.umb && !umb && !down && engine && !hero && (p.state === 'flee' || p.state === 'dodge') && this.rng() < 0.6) {
      const a = this.rng() * Math.PI * 2;
      if (this.throwMesh(h.umbrella, 'umbrella', _v.set(st.vx * 0.7 + Math.cos(a) * 0.6, 0.6, st.vz * 0.7 + Math.sin(a) * 0.6), this.spin(2.5), p)) p.lostUmb = true;
    }
    st.umb = umb;
    // A squall takes a hat off a head.
    if (engine && !down && !p.inVehicle && !p.vehicle && h.gear && h.gear.visible && dt > 0) this.gustHat(p, hero, dt);
  }

  // The speed things leave with: the body's (thrown, or as it ran), a
  // share of it, flung out a little more from a hand, and up.
  startVel(p, st, P, hand, out) {
    const f = p.fly, rv = p.rag && p.rag.vel, R = this.rng;
    let bx = st.vx, by = 0, bz = st.vz;
    if (f) { bx = f.vx || 0; by = f.vy || 0; bz = f.vz || 0; } else if (rv) { bx = rv.x; by = rv.y; bz = rv.z; }
    const k = R.range(0.65, 1.05), s = P.s, fl = hand ? R.range(0.8, 1.8) * Math.min(1, 0.4 + s / 6) : R.range(0.3, 0.9);
    const a = R() * Math.PI * 2;
    return out.set(bx * k + Math.cos(a) * fl, Math.max(0.3, by * 0.6) + R.range(0.4, 1.6) * Math.min(1, 0.3 + s / 5), bz * k + Math.sin(a) * fl);
  }

  spin(k) {
    const R = this.rng;
    return _w.set(R.range(-1, 1), R.range(-1, 1), R.range(-1, 1)).multiplyScalar(k);
  }

  // Going down with speed P.s: what leaves the body.
  letGo(p, hero, P, st) {
    const h = p.h, R = this.rng, s = P.s;
    if (!h) return;
    // Bags (not the hero's: the loot, the holdall, stay on him).
    if (!hero && h.carry && h.carry.length) {
      for (const c of h.carry.slice()) {
        const kind = SLOT_KIND[c.slot];
        if (!kind || !c.mesh.parent || !c.mesh.visible) continue;
        const pr = c.slot === 'handL' ? 0.92 : c.slot === 'side' ? clamp(0.28 + 0.075 * s, 0.28, 0.9) : s > 8 ? 0.4 : 0;
        if (R() >= pr) continue;
        // (it leaves with the speed it swung at, when it swung)
        const vel = this.startVel(p, st, P, c.slot === 'handL', _v);
        if (c.sw && c.sw.live) vel.addScaledVector(c.sw.V, 0.5);
        const d = this.throwMesh(c.mesh, kind, vel, this.spin(c.slot === 'handL' ? 7 : 4), p, looseCarryGeo(c.slot, c.col));
        if (!d) continue;
        const i = h.carry.indexOf(c);
        if (i >= 0) h.carry.splice(i, 1);
        c.mesh.removeFromParent();
      }
    }
    // The open umbrella (startRag folds it away first: it was open a moment ago).
    if (h.umbrella && (P.umb || h.umbrella.visible)) {
      const vel = this.startVel(p, st, P, true, _v);
      vel.y += 0.8;
      const d = this.throwMesh(h.umbrella, 'umbrella', vel, this.spin(5), p);
      if (d) { h.setUmbrella(false); p.lostUmb = true; }
    }
    // A phone in the hand.
    if (h.phoneMesh && h.phoneMesh.visible && R() < 0.75) {
      const d = this.throwMesh(h.phoneMesh, 'phone', this.startVel(p, st, P, true, _v), this.spin(12), p);
      if (d) h.phoneMesh.visible = false;
    }
    // A hat (never a helmet).
    if (h.gear && !h.helmetOn && R() < clamp(0.35 + 0.085 * s, 0.35, 0.95)) this.hatOff(p, hero, this.startVel(p, st, P, false, _v).setY(R.range(1, 2.6)));
  }

  // A squall tears an umbrella turned inside out from its hand (wind.js):
  // it sails off downwind. True when it went.
  umbrellaAway(p, w) {
    const h = p.h, u = h && h.umbrella;
    if (!u || !u.visible) return false;
    const R = this.rng;
    const d = this.throwMesh(u, 'umbrella', _v.set(w.x * R.range(0.4, 0.7), R.range(1, 2.4), w.z * R.range(0.4, 0.7)), this.spin(4), p);
    if (!d) return false;
    h.setUmbrella(false);
    p.lostUmb = true;
    this.stats.umbAway = (this.stats.umbAway || 0) + 1;
    return true;
  }

  hatOff(p, hero, vel) {
    const h = p.h, child = h.gear && h.gear.children.find((m) => m.userData.slot === 'hat' && m.visible);
    if (!child) return null;
    const d = this.throwMesh(child, 'hat', vel, this.spin(9), p);
    if (!d) return null;
    child.visible = false;
    if (hero) this.heroHat = { d, child, gear: h.gear };
    return d;
  }

  gustHat(p, hero, dt) {
    const g = this.game, h = p.h;
    if (!h.gear.children.some((m) => m.userData.slot === 'hat' && m.visible) || h.helmetOn) return;
    const w = g.wind.air(p.x, (p.y || 0) + 1.75, p.z, _air);
    const u = Math.hypot(w.x, w.z);
    if (u < HAT_U) return;
    // (the lift beats weight and grip more often the harder it blows)
    if (this.rng() > (u - HAT_U + 0.5) * 0.4 * dt) return;
    const d = this.hatOff(p, hero, _v.set(w.x * 0.55, 1.2 + 0.08 * u, w.z * 0.55));
    if (!d) return;
    this.stats.gustHats++;
    if (hero) {
      g.audio.noiseBurst(0.18, 1200, 0.08, 0.7);
      if (!this.toldGust) { this.toldGust = true; g.hud.toast('Une rafale vous arrache votre chapeau ! Marchez dessus pour le ramasser.'); }
    } else if (g.speech && dist(p.x, p.z, g.player.x, g.player.z) < 25) g.speech.say(p, 'windGust', { cd: 8 });
  }

  // A mesh carried (on the body, in a hand) as a loose body of the engine,
  // where it is now: kind (ITEM), vel and spin its start. Null without the
  // engine (the caller keeps the old way).
  throwMesh(mesh, kind, vel, spin, owner, geoLoose = null) {
    const g = this.game, D = g.debris, b = this.on && !g.interior && D && D.engine();
    const T = ITEM[kind];
    if (!b || !T || !mesh.geometry) return null;
    mesh.updateWorldMatrix(true, false);
    mesh.matrixWorld.decompose(_p, _q, _s);
    if (!(Math.abs(_s.x) > 1e-4)) return null;
    // (geoLoose: how it looks let go, a handbag's strap folded over)
    const geo = geoLoose || mesh.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox;
    // Its shape, in the piece's frame (the piece sits on the shape's middle).
    const sa = _up.set(Math.abs(_s.x), Math.abs(_s.y), Math.abs(_s.z));
    let hull = null;
    if (T.shape === 'hull') {
      const inv = !!mesh.userData.inside;
      _c.set(0, inv ? 0.62 : 0.47, 0);
      hull = UMB_HULL[inv ? 1 : 0].map((q) => [(q[0] - _c.x) * sa.x, (q[1] - _c.y) * sa.y, (q[2] - _c.z) * sa.z]);
    } else bb.getCenter(_c);
    const hx = Math.max(0.006, (bb.max.x - bb.min.x) / 2 * sa.x), hy = Math.max(0.006, (bb.max.y - bb.min.y) / 2 * sa.y), hz = Math.max(0.006, (bb.max.z - bb.min.z) / 2 * sa.z);
    const piece = new THREE.Group();
    piece.position.copy(_c).multiply(_s).applyQuaternion(_q).add(_p);
    piece.quaternion.copy(_q);
    const m = new THREE.Mesh(geo, mesh.material);
    m.scale.copy(_s);
    m.position.copy(_c).multiply(_s).negate();
    m.castShadow = true;
    m.userData.shared = true;
    piece.add(m);
    piece.name = 'belonging';
    g.scene.add(piece);
    const it = {
      kind, shape: T.shape, hull, x: piece.position.x, z: piece.position.z, ry: 0, parts: [], down: true, off: false, light: true,
      box: T.shape === 'cyl'
        ? { hx: Math.max(hx, hz), hy, hz: Math.max(hx, hz), cy: piece.position.y, wx: piece.position.x, wz: piece.position.z, r: Math.max(hx, hy, hz) }
        : { hx, hy, hz, cy: piece.position.y, wx: piece.position.x, wz: piece.position.z, r: Math.max(hx, hy, hz) },
      angDamp: kind === 'umbrella' || kind === 'hat' ? 0.6 : 0.3,
      setDown() {},
    };
    const d = D.addBody(piece, it, it.box, vel, spin, true);
    if (!d || !d.rec) {
      // (no room in the engine after all: as it was)
      if (d) { const i = D.down.indexOf(d); if (i >= 0) D.down.splice(i, 1); const j = D.loose.indexOf(d); if (j >= 0) D.loose.splice(j, 1); }
      piece.removeFromParent();
      return null;
    }
    this.ours.push({ d, kind, t: g.time, owner });
    this.count++;
    this.byKind[kind] = (this.byKind[kind] || 0) + 1;
    this.last = { d, kind, owner, t: g.time, v: vel.clone() };
    return d;
  }

  // The air on the light ones (near the player): drag on the wind less
  // their own speed, a little above the middle so that they tip and roll.
  airOn(dt, b) {
    const g = this.game, pl = g.player, D = g.debris;
    let n = 0;
    for (const o of this.ours) {
      const d = o.d, rec = d.rec, pc = d.piece;
      if (!rec || !pc || d.held) continue;
      const T = ITEM[o.kind];
      if (T.cda / T.kg < 0.02) continue; // (a rucksack, a phone: the wind does not move them)
      const p = pc.position;
      if (Math.abs(p.x - pl.x) > R_AIR || Math.abs(p.z - pl.z) > R_AIR) continue;
      const w = g.wind.air(p.x, p.y, p.z, _air);
      const lv = rec.body.GetLinearVelocity();
      const rx = w.x - lv.GetX(), ry = w.y - lv.GetY(), rz = w.z - lv.GetZ(), ru = Math.hypot(rx, ry, rz);
      if (ru < 0.8) continue;
      let A = T.cda;
      if (o.kind === 'umbrella') {
        // (the canopy's axis along the air: all of it; edge on: a quarter)
        _up.set(0, 1, 0).applyQuaternion(pc.quaternion);
        A *= 0.25 + 0.75 * Math.abs((_up.x * rx + _up.y * ry + _up.z * rz) / ru);
      }
      const F = 0.5 * RHO * A * ru, J = F * dt;
      // (lying still: only when the push beats what holds it there, its
      // weight on the ground; it is left to sleep otherwise)
      const moving = D.awake.has(rec) && (lv.GetX() ** 2 + lv.GetY() ** 2 + lv.GetZ() ** 2 > 0.04 || p.y > rec.r + 0.15);
      if (!moving && F * ru < T.kg * 9.81 * 0.45) continue;
      b.tmpV.Set(rx * J, ry * J, rz * J);
      b.tmpR.Set(p.x, p.y + rec.r * 0.35, p.z);
      b.bi.AddImpulse(rec.id, b.tmpV, b.tmpR);
      b.bi.ActivateBody(rec.id); D.awake.add(rec); n++;
    }
    this.stats.air = n;
  }

  // The hero walks over his hat: back on his head.
  heroHatBack() {
    const H = this.heroHat, g = this.game, pl = g.player;
    if (!H) return;
    const D = g.debris;
    if (!H.d.piece || pl.h.gear !== H.gear) { this.heroHat = null; return; }
    if (pl.vehicle || pl.rag || pl.dead || pl.swim) return;
    const p = H.d.piece.position;
    if (Math.abs(p.x - pl.x) > 0.9 || Math.abs(p.z - pl.z) > 0.9 || dist(p.x, p.z, pl.x, pl.z) > 0.8 || p.y > 1.2) return;
    if (H.d.rec && D.awake.has(H.d.rec)) { const lv = H.d.rec.body.GetLinearVelocity(); if (lv.GetX() ** 2 + lv.GetY() ** 2 + lv.GetZ() ** 2 > 0.5) return; }
    const i = this.ours.findIndex((o) => o.d === H.d);
    if (i >= 0) { this.forget(this.ours[i], D); this.ours.splice(i, 1); }
    H.child.visible = true;
    this.heroHat = null;
    g.audio.noiseBurst(0.08, 900, 0.06);
    if (!this.toldBack) { this.toldBack = true; g.hud.toast('Vous ramassez votre chapeau et le remettez.'); }
  }
}
