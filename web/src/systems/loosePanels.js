// Doors, bonnets and boot lids torn off (vehicle.tearDoor): the panel
// leaves the car with the speed it had there and goes on as a body of the
// physics engine (a thin plate: systems/debris.js keeps it). It is a sheet
// of steel in the wind: the air pushes on its face, more the flatter it
// meets it, at a point ahead of its middle, so it flutters, sails a little
// and tumbles as a sheet of card does. It bangs down on the road, slides
// on in sparks, wedges against a kerb or a post, knocks down whoever it
// meets at speed (carryThrow.impacts), dents a car. Lying still it can be
// picked up and thrown (carryThrow.js). Far off and out of sight it goes,
// as the street's debris does; a garage puts a new one on the car
// (vehicle.repairBody: forget).

import * as THREE from 'three';
import { clamp, dist, rand } from '../util.js';

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _n = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _box = new THREE.Box3();
const RHO = 1.2, CN = 1.15, CT = 0.25; // (air, and how a flat plate takes it face on)
// How much each weighs (kg), and how it is named.
export const PANEL_KG = { door: 22, hood: 15, lid: 12, bumper: 6 };

export class LoosePanels {
  constructor(game) {
    this.game = game;
    this.count = 0; // (torn off as bodies since the start, for the tests)
    this.last = null; // the last one: { d, v, door, t }
    this.live = []; // the ones still in the air or sliding: { d, t, thin, h1, h2, vy, sparkT }
  }

  // No wall at any corner of a footprint (the street items' cells are no
  // walls: they have their own shapes, debris.js).
  clear(pts) {
    const g = this.game, gr = g.grid, c = g.debris && g.debris.cells, T_OBST = 4;
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], z = pts[i + 1];
      if (gr.blocked(x, z) && !(c && gr.type(x, z) === T_OBST && c.has(gr.iz(z) * gr.w + gr.ix(x)))) return false;
    }
    return true;
  }

  // The panel door (one of v.doors, its pivot already in the scene) as a
  // body: null when the engine is not there (it falls the old way).
  spawn(v, door, kick, lift) {
    const g = this.game, D = g.debris;
    this.why = null;
    if (!D || !D.engine() || g.interior || !door.pivot.parent) { this.why = 'engine'; return null; }
    const pv = door.pivot;
    pv.updateWorldMatrix(true, true);
    // Its box in the hinge's frame (the panel as dented: bounds made anew).
    _mi.copy(pv.matrixWorld).invert();
    // (its thickness is the skin's, the biggest mesh: the trim inside a
    // door reaches in over the sill and would make a block of it)
    const bb = new THREE.Box3(), skin = new THREE.Box3();
    let most = 0;
    door.holder.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      o.geometry.computeBoundingBox();
      _box.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(_mi, o.matrixWorld));
      bb.union(_box);
      const n = o.geometry.attributes.position.count;
      if (n > most) { most = n; skin.copy(_box); }
    });
    if (bb.isEmpty()) { this.why = 'empty'; return null; }
    const ss = skin.getSize(new THREE.Vector3());
    // (its thin axis: across a door, up through a bonnet)
    const thin = ss.x <= ss.y && ss.x <= ss.z ? 0 : ss.y <= ss.z ? 1 : 2;
    const key = ['x', 'y', 'z'][thin];
    bb.min[key] = skin.min[key]; bb.max[key] = skin.max[key];
    const ctr = bb.getCenter(new THREE.Vector3()), size = bb.getSize(new THREE.Vector3());
    const h = [Math.max(0.03, size.x / 2), Math.max(0.03, size.y / 2), Math.max(0.03, size.z / 2)];
    // (a sheet, not a block: the skin's curve and the mirror sink a little
    // into what it lies on rather than let it stand on its edge)
    // (a bumper is a curved shell: its whole box, so its ends never sink)
    if (!door.bumper) h[thin] = Math.min(h[thin], 0.08);
    const big = [0, 1, 2].filter((i) => i !== thin);
    // The piece: the box's middle, turned as the hinge was.
    const piece = new THREE.Group();
    pv.localToWorld(piece.position.copy(ctr));
    pv.getWorldQuaternion(piece.quaternion);
    // Out of the car's own body (the engine would shove it out hard): a
    // door to the side, past the flank; a bonnet or a lid up off the body.
    const car = v.mesh;
    car.updateWorldMatrix(true, false);
    _mi.copy(car.matrixWorld).invert();
    // (a bumper: past the end of the car, or past its flank on the side of
    // its loose end when a front one goes as the car drives on over it)
    const bs = door.bumper && door.e > 0 && (v.forwardSpeed || 0) > 3 ? door.h : 0;
    let lo = Infinity, inner = Infinity;
    const corners = [];
    for (let k = 0; k < 8; k++) {
      _p.set(k & 1 ? h[0] : -h[0], k & 2 ? h[1] : -h[1], k & 4 ? h[2] : -h[2]).applyQuaternion(piece.quaternion).add(piece.position);
      corners.push(_p.x, _p.z);
      _v.copy(_p).applyMatrix4(_mi);
      lo = Math.min(lo, _v.y);
      inner = Math.min(inner, door.bumper ? (bs ? _v.x * bs : _v.z * door.e) : _v.x * door.s);
    }
    car.getWorldQuaternion(_q);
    const waist = (v.def.hgt || 1.4) * 0.55;
    if (door.hood) {
      const up = Math.max(0, waist + 0.04 - lo);
      piece.position.add(_v.set(0, up, 0).applyQuaternion(_q));
    } else if (door.bumper) {
      const out = Math.max(0, (bs ? v.halfW : v.halfL) + 0.06 - inner);
      piece.position.add(_v.set(bs * out, Math.max(0, 0.04 - lo), bs ? 0 : door.e * out).applyQuaternion(_q));
      for (let k = 0; k < corners.length; k += 2) { corners[k] += _v.x; corners[k + 1] += _v.z; }
    } else {
      const out = Math.max(0, v.halfW + 0.05 - inner);
      piece.position.add(_v.set(door.s * out, 0, 0).applyQuaternion(_q));
      for (let k = 0; k < corners.length; k += 2) { corners[k] += _v.x; corners[k + 1] += _v.z; }
    }
    // Clear of the walls (pressed against one, it is moved back along the
    // car, else it stays on (the old fall) rather than start in a wall).
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let ok = false;
    // (a bumper only away from the car's end, or along its flank)
    const tries = door.bumper ? (bs ? [0, -0.4, 0.4, -0.8] : [0, 0.4 * door.e, 0.8 * door.e]) : [0, -0.4, 0.4, -0.8, 0.8];
    for (const s of tries) {
      const pts = corners.map((c, i) => c + (i & 1 ? fz : fx) * s);
      if (this.clear(pts)) { piece.position.x += fx * s; piece.position.z += fz * s; ok = true; break; }
    }
    if (!ok) { this.why = 'wall'; return null; }
    g.scene.add(piece);
    piece.updateMatrixWorld(true);
    piece.attach(pv);
    const kind = door.bumper ? 'bumper' : door.hood ? (door.boot ? 'lid' : 'hood') : 'door';
    const it = {
      kind, x: piece.position.x, z: piece.position.z, ry: 0, parts: [], down: true, off: false,
      box: { hx: h[0], hy: h[1], hz: h[2], cy: h[1], wx: piece.position.x, wz: piece.position.z, r: Math.max(h[0], h[1], h[2]) },
      setDown() {},
    };
    // Its start: the car's speed there (a share of it lost to the tear),
    // kicked out from the side (a door) or up off its hinge, and a tumble.
    const c = Math.cos(v.heading), sn = Math.sin(v.heading), out = door.hood || door.bumper ? 0 : door.s * kick;
    const tv = v.tearVel, cvx = tv ? tv.x : v.vx, cvz = tv ? tv.z : v.vz;
    const up = door.hood ? 2 + Math.abs(v.forwardSpeed || 0) * 0.1 : door.bumper ? 0.4 + kick * 0.3 : 1;
    // (a blast (lift) throws a bonnet or a lid high and off over an end,
    // the air on its face holding it back)
    // (a bumper torn as it dragged keeps less of the car's speed: the road
    // already held it)
    const fw = door.hood ? (door.boot ? -1 : 1) * (kick * (0.3 + rand() * 0.5) + lift * 0.35) : door.bumper ? door.e * kick * (0.4 + rand() * 0.4) : 0, sd = door.hood || door.bumper ? (rand() - 0.5) * lift * 0.5 : 0;
    const keep = door.bumper && kick < 1 ? 0.55 : 0.85;
    const vel = _v.set(cvx * keep + c * out + sn * fw + c * sd, up + lift * (door.hood ? 1.4 : 1) + rand() * (door.bumper ? 0.5 : 1.2), cvz * keep - sn * out + c * fw - sn * sd);
    const ang = _w.set((rand() - 0.5) * 7, (rand() - 0.5) * 5, (rand() - 0.5) * 7);
    const d = D.addBody(piece, it, it.box, vel, ang, true);
    door.panel = d;
    this.count++;
    this.last = { d, v, door, t: g.time };
    if (d && d.rec) this.live.push({ d, t: 0, thin, h1: h[big[0]], h2: h[big[1]], ax: big, h, vy: vel.y, sparkT: 0, plastic: !!door.bumper });
    // What it meets on its way: the player's doing if it was his car or he
    // drove into it.
    const pc = g.player.vehicle;
    const by = pc && (v === pc || dist(v.x, v.z, pc.x, pc.z) < v.radius + pc.radius + 1.5) ? 'player' : null;
    if (d && d.rec && g.carry) g.carry.flying.push({ d, rec: d.rec, t: 0, kg: PANEL_KG[kind], hit: new Set([v]), slow: 0, by, life: 7 });
    return d;
  }

  // A torn panel put back on its car (a garage): its body and piece go.
  forget(door) {
    const g = this.game, D = g.debris, d = door.panel;
    door.panel = null;
    if (!d || !D) return;
    if (d.rec) D.release(d.rec);
    const i = D.down.indexOf(d);
    if (i >= 0) D.down.splice(i, 1);
    if (g.carry) {
      if (g.carry.held && g.carry.held.d === d) g.carry.held = null;
      const f = g.carry.flying.findIndex((x) => x.d === d);
      if (f >= 0) g.carry.flying.splice(f, 1);
    }
    const j = this.live.findIndex((o) => o.d === d);
    if (j >= 0) this.live.splice(j, 1);
    if (d.piece) d.piece.removeFromParent();
    d.piece = null;
  }

  update(dt) {
    const L = this.live;
    if (!L.length) return;
    const g = this.game, b = g.bodies, D = g.debris;
    const near = g.player;
    for (let k = L.length - 1; k >= 0; k--) {
      const o = L[k], r = o.d.rec;
      o.t += dt;
      if (!r || !D.held.includes(r) || o.t > 25 || !b || !b.ready || o.d.held) { L.splice(k, 1); continue; }
      if (!D.awake.has(r)) continue;
      const lv = r.body.GetLinearVelocity(), vx = lv.GetX(), vy = lv.GetY(), vz = lv.GetZ();
      const sp2 = vx * vx + vy * vy + vz * vz;
      const piece = o.d.piece, P = piece.position;
      const q = r.body.GetRotation();
      _q.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      // The air on its face: a push along its normal as the wind meets it,
      // at a point a quarter of the way in from its leading edge.
      if (sp2 > 4 && !o.plastic) {
        const sp = Math.sqrt(sp2);
        _n.set(o.thin === 0 ? 1 : 0, o.thin === 1 ? 1 : 0, o.thin === 2 ? 1 : 0).applyQuaternion(_q);
        const vn = vx * _n.x + vy * _n.y + vz * _n.z;
        const A = 4 * o.h1 * o.h2, kg = r.m;
        // (never more than twice its weight: it is a door, not a sail)
        const F = clamp(-0.5 * RHO * CN * A * vn * sp, -2 * 9.81 * kg, 2 * 9.81 * kg);
        // Leading edge: along the flow in its plane.
        _a.set(vx - vn * _n.x, vy - vn * _n.y, vz - vn * _n.z);
        const la = _a.length();
        b.tmpR.Set(P.x, P.y, P.z);
        if (la > 0.2) {
          _a.divideScalar(la);
          _b.set(o.ax[0] === 0 ? 1 : 0, o.ax[0] === 1 ? 1 : 0, o.ax[0] === 2 ? 1 : 0).applyQuaternion(_q);
          _c.set(o.ax[1] === 0 ? 1 : 0, o.ax[1] === 1 ? 1 : 0, o.ax[1] === 2 ? 1 : 0).applyQuaternion(_q);
          const half = Math.abs(_a.dot(_b)) * o.h1 + Math.abs(_a.dot(_c)) * o.h2;
          const off = half * 0.3;
          b.tmpR.Set(P.x + _a.x * off, P.y + _a.y * off, P.z + _a.z * off);
        }
        // (and along its face: the air dragging at its edges and seams, which
        // also blows a bonnet off the roof it fell on)
        const ft = la > 0.2 ? Math.min(-0.5 * RHO * CT * A * la * la, 0) : 0;
        b.tmpV.Set((_n.x * F + _a.x * ft) * dt, (_n.y * F + _a.y * ft) * dt, (_n.z * F + _a.z * ft) * dt);
        b.bi.AddImpulse(r.id, b.tmpV, b.tmpR);
      }
      // Come to a stop standing on an edge (against a kerb, a post): it
      // tips over onto a face, as a sheet does.
      if (sp2 < 0.25) {
        _n.set(o.thin === 0 ? 1 : 0, o.thin === 1 ? 1 : 0, o.thin === 2 ? 1 : 0).applyQuaternion(_q);
        if (Math.abs(_n.y) < 0.5) {
          const l = Math.hypot(_n.x, _n.z) || 1, sg = o.t % 2 < 1 ? 1 : -1, k2 = 6 * dt * sg;
          b.tmpV.Set(_n.z / l * k2, 0, -_n.x / l * k2);
          b.bi.AddAngularImpulse(r.id, b.tmpV);
        }
      }
      // On the road: a bang as it comes down, sparks as it slides.
      const low = P.y < Math.max(o.h[0], o.h[1], o.h[2]) + 0.12;
      const dn = dist(P.x, P.z, near.x, near.z);
      if (o.vy < -2.2 && vy > o.vy + 1.8 && dn < 60) {
        const k2 = clamp(-o.vy / 8, 0.3, 1);
        g.audio.impact(o.plastic ? 'plastic' : 'metal', P.x, P.z, k2);
        if (!o.plastic && P.y < 1.5 && -o.vy > 3.5) g.effects.sparks(_v.set(P.x, Math.max(0.05, P.y - 0.1), P.z), 0xffd27a, 8, 1.2);
      }
      o.vy = vy;
      const hs = Math.hypot(vx, vz);
      if (low && hs > 3.5 && dn < 60 && (o.sparkT -= dt) <= 0) {
        // (a bumper's plastic only scuffs: a few sparks off its clips)
        if (o.plastic && rand() < 0.6) { o.sparkT = 0.12; continue; }
        o.sparkT = 0.09;
        g.effects.sparks(_v.set(P.x - vx * 0.03, 0.05, P.z - vz * 0.03), 0xffc060, Math.round(clamp(hs / 2.5, 3, 7)), 1.4, 0.8);
        if (rand() < 0.35) g.audio.noiseBurst(0.12, 2400, clamp(hs / 30, 0.05, 0.25) * (1 - dn / 60), 1.2, 'bandpass');
      }
    }
  }
}
