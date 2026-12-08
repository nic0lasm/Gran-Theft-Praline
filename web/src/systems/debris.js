// Street furniture sent flying by cars: bins, parking meters, road signs,
// bikes, café chairs and tables, parasols, flower buckets, fire hydrants
// (which then spout). The item's instances are hidden and a loose copy of
// it tumbles, bounces and settles on the road; once the player is far
// away and it is out of sight, the item stands again at its place.

import * as THREE from 'three';
import { rand, clamp, dist } from '../util.js';
import { T } from '../world/grid.js';

const CELL = 8;
const MAX_LOOSE = 40;
const _m = new THREE.Matrix4(), _c = new THREE.Color(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _up = new THREE.Vector3();

export class StreetDebris {
  constructor(game) {
    this.game = game;
    this.hash = new Map();
    this.loose = [];
    this.down = [];
    this.spouts = [];
    this.built = null;
  }

  build(furniture) {
    this.hash.clear();
    this.built = furniture;
    for (const it of furniture.knockables || []) {
      const k = Math.floor(it.x / CELL) + ',' + Math.floor(it.z / CELL);
      const l = this.hash.get(k);
      if (l) l.push(it); else this.hash.set(k, [it]);
    }
  }

  update(dt) {
    const g = this.game, f = g.world && g.world.furniture;
    if (!f || !f.knockables) return;
    if (this.built !== f) this.build(f);
    // Cars running into items.
    for (const v of g.peds.fast || []) {
      if (v.isBoat || v.dead && v.speed < 3.5) continue;
      const sp = v.speed;
      if (sp < 3.5) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const lead = sp * dt * 3 + 0.4, hl = v.halfL + 0.25, hw = v.halfW + 0.25;
      const r = hl + lead;
      const c0x = Math.floor((v.x - r) / CELL), c1x = Math.floor((v.x + r) / CELL);
      const c0z = Math.floor((v.z - r) / CELL), c1z = Math.floor((v.z + r) / CELL);
      for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
        const l = this.hash.get(cx + ',' + cz);
        if (!l) continue;
        for (const it of l) {
          if (it.down) continue;
          const dx = it.x - v.x, dz = it.z - v.z;
          const along = dx * fx + dz * fz, lat = dx * fz - dz * fx;
          if (along < -hl || along > hl + lead || Math.abs(lat) > hw) continue;
          this.knock(it, v, lat);
        }
      }
    }
    this.step(dt);
    // Spouting hydrants.
    for (let i = this.spouts.length - 1; i >= 0; i--) {
      const s = this.spouts[i];
      s.t -= dt;
      if (s.t <= 0) { this.spouts.splice(i, 1); continue; }
      if (dist(s.x, s.z, g.player.x, g.player.z) > 90) continue;
      s.acc += dt * 40;
      for (; s.acc >= 1; s.acc--) this.spray(s.x, s.z, Math.min(1, s.t / 3));
    }
    // Put back what lies far from the player and out of sight.
    if (this.down.length && (this.checkT = (this.checkT || 0) - dt) <= 0) {
      this.checkT = 1;
      for (let i = this.down.length - 1; i >= 0; i--) {
        const d = this.down[i];
        if (dist(d.it.x, d.it.z, g.player.x, g.player.z) < 140 || (d.piece && d.piece.parent && dist(d.piece.position.x, d.piece.position.z, g.player.x, g.player.z) < 140)) continue;
        this.drop(d);
        d.rest = true;
        f.setDown(d.it, false);
        if (g.bodies && g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(d.it.x, d.it.z);
        this.down.splice(i, 1);
      }
    }
  }

  // The nearest standing item of a kind within r (a Vélo'v in its dock).
  nearest(x, z, r, kind) {
    const f = this.game.world && this.game.world.furniture;
    if (!f || !f.knockables) return null;
    if (this.built !== f) this.build(f);
    let best = null, bd = r;
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      const l = this.hash.get(cx + ',' + cz);
      if (l) for (const it of l) if (!it.down && it.kind === kind) { const d = dist(it.x, it.z, x, z); if (d < bd) { bd = d; best = it; } }
    }
    return best;
  }

  // Taken away whole (a hired bike): gone from its spot until the player
  // is far off, then back.
  takeAway(it) {
    const f = this.game.world.furniture;
    f.setDown(it, true);
    if (this.game.bodies && this.game.bodies.dropStaticsAt) this.game.bodies.dropStaticsAt(it.x, it.z);
    this.down.push({ it, piece: null, rest: true, t: 0 });
  }

  knock(it, v, lat) {
    const g = this.game, f = g.world.furniture;
    // A loose copy of the item, pivoting about its middle.
    const piece = new THREE.Group();
    piece.position.set(it.x, it.cy, it.z);
    for (const e of it.parts) {
      e.im.getMatrixAt(e.i, _m);
      let mat = e.im.material;
      if (e.im.instanceColor) { e.im.getColorAt(e.i, _c); mat = mat.clone(); mat.color.multiply(_c); mat.userData.own = true; }
      const m = new THREE.Mesh(e.im.geometry, mat);
      m.applyMatrix4(_m);
      m.position.x -= it.x; m.position.y -= it.cy; m.position.z -= it.z;
      m.castShadow = true;
      piece.add(m);
    }
    f.setDown(it, true);
    if (g.bodies && g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(it.x, it.z);
    g.scene.add(piece);
    // Thrown ahead of the car and aside, spinning.
    const sp = v.speed, side = lat >= 0 ? 1 : -1, rx = Math.cos(v.heading) * side, rz = -Math.sin(v.heading) * side;
    const k = rand.range(1.05, 1.45), up = clamp(sp * 0.22, 1.5, 6) * rand.range(0.7, 1.2);
    const vel = new THREE.Vector3(v.vx * k + rx * rand.range(0.8, 3), up, v.vz * k + rz * rand.range(0.8, 3));
    const ang = new THREE.Vector3(rand.range(-1, 1), rand.range(-0.5, 0.5), rand.range(-1, 1)).normalize().multiplyScalar(rand.range(5, 12) * Math.min(1, sp / 10));
    const d = { it, piece, vel, ang, rest: false, t: 0 };
    this.loose.push(d);
    this.down.push(d);
    // Too many lying around: the oldest settled ones stay where they are, frozen.
    if (this.loose.length > MAX_LOOSE) { const o = this.loose.shift(); o.rest = true; }
    // The car feels it a little.
    const slow = it.kind === 'meter' || it.kind === 'sign' || it.kind === 'hydrant' ? 0.9 : 0.97;
    v.vx *= slow; v.vz *= slow;
    if (v.damage) v.damage(it.kind === 'meter' || it.kind === 'hydrant' ? 25 : 6);
    const near = dist(v.x, v.z, g.player.x, g.player.z) < 50;
    if (near) {
      g.audio.noiseBurst(0.18, it.kind === 'bin' || it.kind === 'chair' || it.kind === 'bucket' ? 900 : 380, 0.35);
      if (it.kind !== 'bin' && it.kind !== 'bloom' && it.kind !== 'fruit') g.effects.sparks(new THREE.Vector3(it.x, 0.5, it.z), 0xffd27a, 5);
    }
    if (v === g.player.vehicle) g.cam.shake = Math.max(g.cam.shake || 0, it.kind === 'meter' || it.kind === 'hydrant' ? 0.12 : 0.04);
    if (it.kind === 'hydrant') {
      this.spouts.push({ x: it.x, z: it.z, t: 18, acc: 0 });
      g.peds.spectate(it.x, it.z, 30, 2, 5);
    }
  }

  // Loose pieces: gravity, bounces on the road, friction, then rest lying down.
  step(dt) {
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const d = this.loose[i];
      if (d.rest || !d.piece) { this.loose.splice(i, 1); continue; }
      const p = d.piece;
      d.t += dt;
      d.vel.y -= 9.8 * dt;
      p.position.addScaledVector(d.vel, dt);
      const w = d.ang.length();
      if (w > 1e-3) { _q.setFromAxisAngle(_v.copy(d.ang).divideScalar(w), w * dt); p.quaternion.premultiply(_q); }
      // How high its middle sits on the ground: the full height upright,
      // a thin one lying on its side.
      _up.set(0, 1, 0).applyQuaternion(p.quaternion);
      const lieY = Math.min(0.18, d.it.cy), floor = lieY + (d.it.cy - lieY) * Math.abs(_up.y) ** 3;
      // Walls stop it.
      const grid = this.game.grid;
      if (grid.blocked(p.position.x, p.position.z) && grid.type(p.position.x, p.position.z) !== T.OBST) {
        p.position.x -= d.vel.x * dt; p.position.z -= d.vel.z * dt;
        d.vel.x *= -0.3; d.vel.z *= -0.3;
      }
      if (p.position.y < floor) {
        p.position.y = floor;
        if (d.vel.y < 0) d.vel.y = -d.vel.y * 0.3;
        d.vel.x *= 0.82; d.vel.z *= 0.82;
        d.ang.multiplyScalar(0.8);
        if (Math.abs(d.vel.y) < 0.6) d.vel.y = 0;
        // Gravity topples it onto its side unless it stands straight.
        const uy = _up.y;
        if (Math.abs(uy) < 0.97 && Math.abs(uy) > 0.02) {
          _v.set(0, 1, 0).cross(_up).normalize().multiplyScalar(Math.sign(uy) * 9 * dt);
          d.ang.add(_v);
        }
      }
      if (d.t > 0.4 && p.position.y <= floor + 0.01 && d.vel.lengthSq() < 0.05 && d.ang.lengthSq() < 0.2) { d.rest = true; this.loose.splice(i, 1); }
      else if (d.t > 12) { d.rest = true; this.loose.splice(i, 1); }
    }
  }

  drop(d) {
    const p = d.piece;
    if (!p) return;
    p.removeFromParent();
    p.traverse((o) => { if (o.material && o.material.userData.own) o.material.dispose(); });
    d.piece = null;
  }

  // A jet of water from a broken hydrant.
  spray(x, z, k) {
    const fx = this.game.effects;
    const m = fx.sprite(new THREE.Color(1, 1, 1), 0.45, false, true), mat = m.material;
    m.position.set(x + rand.range(-0.08, 0.08), 0.5, z + rand.range(-0.08, 0.08));
    const v = new THREE.Vector3(rand.range(-0.7, 0.7), rand.range(7, 10) * (0.5 + 0.5 * k), rand.range(-0.7, 0.7));
    fx.add(m, 1.4, (it, kk, dt) => {
      v.y -= 9.8 * dt;
      m.position.addScaledVector(v, dt);
      if (m.position.y < 0.05) { m.position.y = 0.05; v.set(v.x * 2, 0, v.z * 2); }
      m.scale.setScalar(0.35 + (1 - kk) * 1.1);
      mat.opacity = 0.45 * Math.min(1, kk * 2);
    });
  }
}
