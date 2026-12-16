// Wheels torn off in crashes (vehicle.loseWheel, carDynamics.tear): the
// wheel leaves the hub with the speed that corner had, kicked out and up,
// spinning as it rolled, and goes on as a body of the physics engine (a
// disc: systems/debris.js keeps it): it bounces, rolls on down the street,
// wobbles and falls flat, floats in the river. Whoever it meets at speed
// feels its weight (carryThrow.impacts): a passer-by is knocked down, a car
// dented. Lying still, it can be picked up and thrown like the rest
// (carryThrow.js). Far off and out of sight it goes, as the street's
// debris does.

import * as THREE from 'three';
import { dist, rand } from '../util.js';

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
const _Z = new THREE.Vector3(0, 0, 1), _UP = new THREE.Vector3(0, 1, 0);
const R_TOP = 0.7; // (above this it is in the air, not rolling)

export class LooseWheels {
  constructor(game) {
    this.game = game;
    this.count = 0; // (torn off since the start, for the tests)
    this.last = null; // the last one: { d, v, i }
    this.live = []; // the ones still rolling about: { d, t }
  }

  // A tyre is round at its shoulders: rolling slower and slower it wobbles
  // and falls flat, it does not stay balanced on its tread.
  update(dt) {
    const L = this.live;
    if (!L.length) return;
    const g = this.game, b = g.bodies, D = g.debris;
    for (let k = L.length - 1; k >= 0; k--) {
      const o = L[k], r = o.d.rec;
      o.t += dt;
      if (!r || !D.held.includes(r) || o.t > 30 || !b || !b.ready) { L.splice(k, 1); continue; }
      if (!D.awake.has(r)) continue;
      const q = r.body.GetRotation();
      _q.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      const ax = _v.set(0, 1, 0).applyQuaternion(_q); // (its axle)
      const lv = r.body.GetLinearVelocity(), sp = Math.hypot(lv.GetX(), lv.GetZ());
      if (Math.abs(ax.y) > 0.85 || sp > 2.5 || o.d.piece.position.y > R_TOP) { o.still = 0; continue; }
      // (propped against a post or a kerb and not moving: it stays so)
      const w = r.body.GetAngularVelocity();
      if (sp < 0.05 && Math.abs(w.GetX()) + Math.abs(w.GetY()) + Math.abs(w.GetZ()) < 0.1) { if ((o.still = (o.still || 0) + dt) > 1) continue; } else o.still = 0;
      // (tipped towards the side it leans to, more as it slows)
      const lean = ax.y || (o.t % 2 < 1 ? 0.05 : -0.05);
      const h = _w.set(-ax.z, 0, ax.x); // (horizontal, across the axle: the axis it falls about)
      const l = h.length();
      if (l < 1e-3) continue;
      const k2 = 2.5 * (1 - sp / 2.5) * dt * Math.sign(lean);
      b.tmpV.Set(h.x / l * k2, 0, h.z / l * k2);
      b.bi.AddAngularImpulse(r.id, b.tmpV);
    }
  }

  // No wall within r of (x, z) (the street items' cells are no walls: they
  // have their own shapes, debris.js).
  clear(x, z, r) {
    const g = this.game, gr = g.grid, c = g.debris && g.debris.cells, T_OBST = 4;
    for (const [u, w] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]]) {
      const px = x + u, pz = z + w;
      if (gr.blocked(px, pz) && !(c && gr.type(px, pz) === T_OBST && c.has(gr.iz(pz) * gr.w + gr.ix(px)))) return false;
    }
    return true;
  }

  // The wheel i of v, torn off: its own piece and body (kick: m/s).
  spawn(v, i, kick) {
    const g = this.game, D = g.debris;
    const s = v.wheels[i];
    if (!D || !s || !D.engine() || g.interior) return null;
    // The wheel as it turned on the hub: its tyre, rim and brake barrel.
    s.updateWorldMatrix(true, false);
    s.getWorldPosition(_p);
    s.parent.getWorldQuaternion(_q);
    // (the piece's own frame: its axle along y, as the engine's disc)
    const piece = new THREE.Group();
    piece.quaternion.copy(_q).multiply(_q2.setFromAxisAngle(_Z, Math.PI / 2));
    const hold = new THREE.Group();
    hold.quaternion.setFromAxisAngle(_Z, -Math.PI / 2);
    const spin = new THREE.Group();
    spin.rotation.x = s.rotation.x;
    for (const c of s.children) {
      if (!c.isMesh || !c.visible) continue;
      const m = new THREE.Mesh(c.geometry, c.material);
      m.position.copy(c.position); m.quaternion.copy(c.quaternion); m.scale.copy(c.scale);
      m.castShadow = true;
      spin.add(m);
    }
    hold.add(spin);
    piece.add(hold);
    g.scene.add(piece);
    const R = v.wheelR, hw = v.def.bus ? 0.16 : 0.11;
    // Where it leaves the hub it may stand in the wall the car struck: moved
    // back from it (against the blow: tv.ax, tv.az, in the car's frame) and
    // out to the side until its disc is clear of the walls.
    const tv = v.tearVel, fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const side = Math.sign(s.parent.position.x) || 1;
    const ox = fz * side, oz = -fx * side; // (outwards, on that side)
    let bx = tv ? tv.ax * fz + tv.az * fx : 0, bz = tv ? -tv.ax * fx + tv.az * fz : 0;
    if (!tv) { bx = -fx; bz = -fz; }
    // (and clear of its own car's body, which reaches over the tyre)
    const x0 = _p.x + ox * 0.3, z0 = _p.z + oz * 0.3;
    _p.x = x0; _p.z = z0;
    for (let k = 0; k <= 12; k++) {
      const a = k * 0.1;
      const x = x0 + bx * a + ox * a * 0.5, z = z0 + bz * a + oz * a * 0.5;
      if (this.clear(x, z, R + 0.05)) { _p.x = x; _p.z = z; break; }
    }
    piece.position.copy(_p);
    const it = {
      kind: 'wheel', shape: 'cyl', x: _p.x, z: _p.z, ry: 0, parts: [], down: true, off: false,
      // (lying flat is how it stands: its middle a half width up)
      box: { hx: R, hy: hw, hz: R, cy: hw, wx: _p.x, wz: _p.z, r: R },
      setDown() {},
    };
    // Its start: the car's speed after the blow (tv) or as it goes, kicked
    // out from the car's side, back off what it struck, and up; spinning
    // about its axle as it rolled (ω = up × v / R), and a wobble.
    const cvx = tv ? tv.x : v.vx, cvz = tv ? tv.z : v.vz;
    const out = kick * (0.5 + rand() * 0.4), back = tv ? kick * 0.35 : 0;
    const vel = _v.set(cvx + ox * out + bx * back, 1.2 + kick * (0.25 + rand() * 0.25), cvz + oz * out + bz * back);
    const ang = _w.copy(_UP).cross(_p.set(v.vx, 0, v.vz)).divideScalar(R);
    ang.x += (rand() - 0.5) * 3; ang.y += (rand() - 0.5) * 4; ang.z += (rand() - 0.5) * 3;
    const d = D.addBody(piece, it, it.box, vel, ang, true);
    this.count++;
    this.last = { d, v, i, t: g.time };
    if (d && d.rec) this.live.push({ d, t: 0 });
    // What it meets on its way, while it flies and rolls fast: the player's
    // doing if it was his car or he drove into it.
    const pv = g.player.vehicle;
    const by = pv && (v === pv || dist(v.x, v.z, pv.x, pv.z) < v.radius + pv.radius + 1.5) ? 'player' : null;
    if (d && d.rec && g.carry) g.carry.flying.push({ d, rec: d.rec, t: 0, kg: 18, hit: new Set([v]), slow: 0, by, life: 9 });
    // The bang of the arm giving, sparks off the hub.
    const near = dist(v.x, v.z, g.player.x, g.player.z);
    if (near < 90) {
      g.effects.sparks(piece.position.clone(), 0xffd27a, 16, 1.8);
      if (g.audio.impact) g.audio.impact('metal', piece.position.x, piece.position.z, 1);
      g.audio.noiseBurst(0.22, 260, 0.4);
    }
    if (v === pv && !this.told) {
      this.told = true;
      g.hud.toast('Roue arrachée ! La voiture frotte sur le disque : elle tire de ce côté et freine. Un garage ou un mécano (téléphone) en remet une.');
    }
    if (near < 60 && g.peds.spectate) g.peds.spectate(v.x, v.z, 30, 2, 4);
    return d;
  }
}
