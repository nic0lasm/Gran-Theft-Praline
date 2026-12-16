// A helicopter going down, whichever it is (the police's, the television's,
// the one the player flies): from the moment it is lost to the wreck
// burning where it ends.
//
// The fall. The main rotor turns one way; its torque turns the body the
// other way, which the tail rotor holds. Tail rotor shot away, the body
// spins up under the turbine's torque until the air holds it (about a turn
// a second); the turbine dying, the torque goes and the spin slowly dies
// too. The rotor keeps its speed while the turbine drives it, then the air
// coming up through it as the machine sinks keeps it turning (part
// autorotation, nobody to manage it): its lift, along the tilted disc, is
// short of the weight, so the machine sinks, faster and faster as the
// blades slow, and the tilt of the disc carries it sideways, round and
// round as the body spins. A body tilted and spinning wobbles: nose down as
// the power goes, rolling from side to side.
//
// What it meets on the way down, at the buildings' real heights
// (world.roofTops): the rotor's sweep into a facade shatters the blades
// (they fly off, the lift is gone, the machine kicks away and tumbles); the
// hull against a wall bounces off it in a shower of sparks.
//
// The end. On a roof, in the street or in the river. In the river it
// splashes and sinks. Elsewhere the hull becomes a rigid body in the
// physics engine (physics.js, layer L_WRECK) with the speed and spin it came
// down with: it bounces, rolls over, slides off a roof into the street, its
// blades breaking off if they had not. It catches fire and blows up a few
// seconds later (at once after a hard fall), then lies there burnt and
// smoking until the player is far away.
//
// The owners hand their machine over with down() and forget it; the
// player's (heli.js) keeps it in its list and is told when the wreck goes.

import * as THREE from 'three';
import { J, L_ROOF, L_WRECK } from './physics.js';
import { T } from '../world/grid.js';
import { WATER_Y, riverAt } from '../world/riverScene.js';
import { rand, clamp, lerp, dist } from '../util.js';

const G = 9.81;
const LIFT = 1.07; // the root above the skids' feet
const HUB = 1.84; // the rotor's hub above the root
const BLADE = 5.0; // the rotor's radius
const MASS = 2100; // kg (a light twin, fuelled)
const COLS_R = 13; // the roof columns built round a wreck (m)
const COLS_MOVE = 5; // rebuilt once it has moved this far

const _Y = new THREE.Vector3(0, 1, 0), _qy = new THREE.Quaternion();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _up = new THREE.Vector3(), _p = new THREE.Vector3(), _d = new THREE.Vector3();

export class HeliCrash {
  constructor(game) {
    this.game = game;
    this.list = []; // machines going down, wrecks lying
    this.pieces = []; // broken blades
    this.bladeMat = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.55, metalness: 0.4 });
    this.bladeGeo = new THREE.BoxGeometry(0.28, 0.04, 2.3);
  }

  // o: { x, y, z (the root), vx, vy, vz, yaw, pitch, roll, root, body,
  // rotor, disc, from ('player' | 'npc'), tail (its tail rotor is gone),
  // power (what the turbine still gives, 0..1), powerT (seconds it takes
  // to die), dir (±1: which way the torque turns it), src (the player's
  // machine, written back), onLand(rec, k), onGone(rec), onBlow(rec), name }.
  down(o) {
    const r = {
      ...o, phase: 'fall', t: 0, w: o.w || 0, rpm: o.rpm ?? 1, rotorOn: true,
      power: o.power ?? 1, powerT: o.powerT || 3, dir: o.dir || (rand() < 0.5 ? 1 : -1),
      pitch: o.pitch || 0, roll: o.roll || 0, burnT: 0, fireT: 0, smokeT: 0, wallT: 0, age: 0,
    };
    r.root.rotation.set(0, r.yaw, 0);
    this.list.push(r);
    return r;
  }

  reset() {
    for (const r of [...this.list]) this.dispose(r);
    for (const p of this.pieces) p.m.removeFromParent();
    this.pieces.length = 0;
  }

  // The roof (or street, or river) under (x, z): its height and kind.
  floorAt(x, z) {
    const w = this.game.world, g = w.grid;
    const t = g.type(x, z);
    if (t === T.WATER && riverAt(x, z, 0.5)) return { y: WATER_Y, water: true };
    if (t === T.BUILD) return { y: w.roofTops ? w.roofTops.top(x, z) : 20, roof: true };
    return { y: 0 };
  }

  // Is (x, z) inside a building standing higher than y?
  wallAt(x, z, y) {
    const w = this.game.world;
    if (w.grid.type(x, z) !== T.BUILD) return false;
    return (w.roofTops ? w.roofTops.top(x, z) : 20) > y;
  }

  update(dt) {
    const g = this.game;
    if (g.interior) return;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i];
      r.age += dt;
      if (r.phase === 'fall') this.fall(r, dt);
      else if (r.phase === 'sink') this.sink(r, dt);
      else this.wreck(r, dt);
      if (r.gone) continue;
      this.burn(r, dt);
      // The rotor and its blur while it still turns.
      if (r.rotorOn) {
        r.rotor.rotation.y += dt * 42 * r.rpm;
        if (r.disc) r.disc.material.opacity = 0.16 * r.rpm;
      }
      this.writeBack(r);
      // The beat of the blades as it comes down (the player's own heli has its own).
      if (r.phase === 'fall' && !r.src && g.audio.heli && !(g.police && g.police.heli) && !(g.news && g.news.heli)) {
        const pl = g.player, d = Math.hypot(dist(r.x, r.z, pl.x, pl.z), r.y - (pl.y || 0));
        g.audio.heli((r.rotorOn ? r.rpm : 0.15) * clamp(1 - (d - 30) / 280, 0, 1) * 0.85, 1);
      }
      // Far from the player, a while after: taken away.
      const far = dist(r.x, r.z, g.player.x, g.player.z);
      if (r.phase !== 'fall' && ((r.age > 25 && far > 170) || (r.age > 240 && far > 60))) this.dispose(r);
    }
    this.updatePieces(dt);
  }

  // The player's machine follows its record (heli.js reads it).
  writeBack(r) {
    const h = r.src;
    if (!h) return;
    h.x = r.x; h.y = r.y; h.z = r.z; h.heading = r.yaw;
    h.vx = r.vx; h.vz = r.vz; h.vy = r.vy;
    h.rotorK = r.rotorOn ? r.rpm : 0;
  }

  // One step of the fall.
  fall(r, dt) {
    const g = this.game;
    r.t += dt;
    r.power = Math.max(0, r.power - dt / r.powerT);
    // The rotor: driven, then kept turning by the air coming up through it.
    const air = r.rotorOn ? clamp(-r.vy / 20, 0, 1) * 0.8 : 0;
    const want = r.rotorOn ? Math.max(r.power, air) : 0;
    r.rpm += (want - r.rpm) * Math.min(1, dt * (want > r.rpm ? 0.8 : 0.45));
    // The spin: the turbine's torque on a body the tail no longer holds,
    // against the air's drag on the turning body (quadratic).
    const torque = r.tail ? 5 * r.power * r.rpm * r.rpm * r.dir : 0;
    r.w += (torque - 0.11 * r.w * Math.abs(r.w)) * dt;
    r.wMax = Math.max(r.wMax || 0, Math.abs(r.w));
    if (!r.rotorOn) r.w *= Math.exp(-0.25 * dt);
    r.yaw += r.w * dt;
    // The wobble of a tilted spinning body; the nose drops as the power goes.
    const wob = clamp(Math.abs(r.w) / 5, 0, 1);
    const pT = r.rotorOn ? 0.1 + 0.22 * (1 - r.power) + wob * 0.12 * Math.sin(r.t * 1.9) : 0.55 * Math.sin(r.t * 1.3 + 0.4);
    const rT = r.rotorOn ? wob * 0.34 * Math.sin(r.t * 2.4 + 0.7) : 0.9 * Math.sin(r.t * 0.9);
    r.pitch = lerp(r.pitch, pT, Math.min(1, dt * (r.rotorOn ? 1.6 : 0.9)));
    r.roll = lerp(r.roll, rT, Math.min(1, dt * (r.rotorOn ? 1.6 : 0.9)));
    // The forces: lift along the disc, gravity, the air.
    _e.set(r.pitch, 0, r.roll, 'YXZ');
    _q.setFromEuler(_e).premultiply(_qy.setFromAxisAngle(_Y, r.yaw));
    _up.set(0, 1, 0).applyQuaternion(_q);
    const lift = r.rotorOn ? G * 0.93 * r.rpm * r.rpm : 0;
    const vh = Math.hypot(r.vx, r.vz);
    r.vx += (lift * _up.x - (0.06 + 0.004 * vh) * r.vx) * dt;
    r.vz += (lift * _up.z - (0.06 + 0.004 * vh) * r.vz) * dt;
    r.vy += (lift * _up.y - G - (r.rotorOn ? 0.02 : 0.012) * r.vy * Math.abs(r.vy)) * dt;
    const ox = r.x, oz = r.z;
    r.x += r.vx * dt; r.z += r.vz * dt; r.y += r.vy * dt;
    r.wallT -= dt;
    // The rotor's sweep against the buildings.
    if (r.rotorOn) {
      const hy = r.y + HUB * _up.y;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4, tx = r.x + Math.sin(a) * BLADE, tz = r.z + Math.cos(a) * BLADE;
        if (this.wallAt(tx, tz, hy - 0.2)) { this.strike(r, Math.sin(a), Math.cos(a), _p.set(tx, hy, tz)); break; }
      }
    }
    // The hull against a wall: back out, bounce, sparks.
    const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw), sx = Math.cos(r.yaw), sz = -Math.sin(r.yaw);
    const low = r.y - LIFT + 0.3;
    for (const [a, b] of [[2.4, 0], [0, 1.2], [0, -1.2], [-6.8, 0], [-3.4, 0]]) {
      const px = r.x + fx * a + sx * b, pz = r.z + fz * a + sz * b;
      if (!this.wallAt(px, pz, low)) continue;
      const k = Math.hypot(r.vx, r.vz);
      r.x = ox; r.z = oz;
      // (pushed out along the way it came, the tail's blow turning it back)
      r.vx *= -0.28; r.vz *= -0.28;
      if (a < -1) r.w *= -0.45;
      if (r.wallT <= 0) {
        r.wallT = 0.2;
        _p.set(px, Math.max(low, 1), pz);
        g.effects.metalSparks(_p, _d.set(fx * Math.sign(a || 1), 0, fz * Math.sign(a || 1)), 14);
        g.audio.crash(Math.min(30, 6 + k * 1.5), px, pz);
      }
      break;
    }
    // Down.
    const fl = this.floorAt(r.x, r.z);
    if (r.y - LIFT <= fl.y + (fl.water ? 0.4 : 0)) this.land(r, fl);
    else this.pose(r);
  }

  pose(r) {
    r.root.position.set(r.x, r.y, r.z);
    r.root.rotation.set(0, r.yaw, 0);
    r.body.rotation.set(r.pitch, 0, r.roll, 'YXZ');
  }

  // The rotor into something: the blades break off and fly.
  strike(r, nx, nz, at) {
    const g = this.game;
    if (!r.rotorOn) return;
    r.rotorOn = false;
    r.rotor.visible = false;
    if (r.disc) r.disc.visible = false;
    g.effects.metalSparks(at, _d.set(nx, 0, nz), 24);
    g.audio.crash(30, at.x, at.z);
    g.audio.noiseBurst(0.5, 2400, 0.35, 0.6, 'highpass');
    // (the blades as they were turning: thrown off along their sweep)
    r.root.updateMatrixWorld();
    const hub = r.rotor.getWorldPosition(new THREE.Vector3());
    const spin = 42 * r.rpm;
    for (let k = 0; k < 4; k++) {
      const a = r.yaw + r.rotor.rotation.y + (k * Math.PI) / 2;
      const ux = Math.sin(a), uz = Math.cos(a);
      const m = new THREE.Mesh(this.bladeGeo, this.bladeMat);
      m.castShadow = true;
      m.position.set(hub.x + ux * 1.4, hub.y, hub.z + uz * 1.4);
      m.rotation.set(0, a, 0);
      g.scene.add(m);
      const tang = Math.min(24, spin * 1.4) * (rand.range(0.4, 0.8));
      this.pieces.push({
        m, vx: r.vx + uz * tang + ux * rand.range(2, 6), vy: r.vy * 0.5 + rand.range(1, 6), vz: r.vz - ux * tang + uz * rand.range(2, 6),
        wx: rand.range(-6, 6), wy: rand.range(-14, 14), wz: rand.range(-6, 6), rest: false, t: 0,
      });
    }
    // The kick of a rotor striking: away from the wall, a jolt and a tumble.
    r.vx -= nx * 3; r.vz -= nz * 3;
    r.w += r.dir * rand.range(1.5, 3);
    r.roll += rand.range(-0.6, 0.6); r.pitch += rand.range(-0.3, 0.5);
    r.rpm = 0;
  }

  // Into the river, onto a roof or the street.
  land(r, fl) {
    const g = this.game;
    const k = Math.max(0, -r.vy) + 0.3 * Math.hypot(r.vx, r.vz);
    r.landK = k; r.landY = r.y - LIFT; r.landFloor = fl.y;
    this.writeBack(r);
    if (r.onLand) r.onLand(r, k, fl);
    if (fl.water) {
      r.phase = 'sink'; r.t = 0;
      r.y = WATER_Y + 0.2;
      if (g.river) { g.river.splash(r.x, r.z, 2.4); g.river.splash(r.x - Math.sin(r.yaw) * 4, r.z - Math.cos(r.yaw) * 4, 1.6); }
      g.audio.noiseBurst(0.9, 700, 0.6);
      r.rotorOn = false; r.rotor.visible = false; if (r.disc) r.disc.visible = false;
      this.pose(r);
      return;
    }
    // The blades into the ground or the roof, if they had not gone yet.
    if (r.rotorOn) { const a = rand() * Math.PI * 2; this.strike(r, Math.sin(a), Math.cos(a), _p.set(r.x, fl.y + 1, r.z)); }
    g.audio.crash(30, r.x, r.z);
    const pl = g.player, d = dist(r.x, r.z, pl.x, pl.z);
    g.cam.shake = Math.max(g.cam.shake, clamp(1 - d / 60, 0, 0.9));
    if (g.peds && g.peds.spectate) g.peds.spectate(r.x, r.z, 45, 3);
    // Fire: at once after a hard fall, else a few seconds of flames first.
    r.burnT = k > 14 ? 0.15 : rand.range(2, 4.5);
    r.fireT = 40;
    r.phase = 'wreck';
    r.age = 0;
    r.y = Math.max(r.y, fl.y + LIFT - 0.25);
    if (!this.toBody(r)) {
      // (no engine: it settles where it fell, on its side)
      r.y = fl.y + LIFT - 0.35;
      r.roll = (r.roll >= 0 ? 1 : -1) * 0.5; r.pitch = 0.15;
      r.vx = r.vy = r.vz = 0;
      this.pose(r);
    }
  }

  // The hull as a rigid body.
  toBody(r) {
    const g = this.game, b = g.bodies, Jl = J();
    if (!b || !b.ready || b.broken || !Jl || g.interior) return false;
    const tmp = [];
    const V = (x, y, z) => { const v = new Jl.Vec3(x, y, z); tmp.push(v); return v; };
    const cs = new Jl.StaticCompoundShapeSettings();
    cs.AddRef();
    const q0 = Jl.Quat.prototype.sIdentity();
    const box = (cx, cy, cz, hx, hy, hz) => cs.AddShape(V(cx, cy, cz), q0, new Jl.BoxShapeSettings(V(hx, hy, hz), 0.05), 0);
    box(0, 0.1, 0.15, 0.85, 0.72, 2.1); // cabin
    box(0, 1.2, -0.55, 0.55, 0.35, 0.9); // engine deck
    box(0, 0.62, -4.4, 0.22, 0.28, 2.4); // tail boom
    box(0, 1.2, -6.7, 0.06, 0.55, 0.35); // fin
    box(0, -0.98, 0.15, 0.98, 0.08, 1.55); // skids
    const shape = cs.Create().Get();
    shape.AddRef();
    // The pose it came down with.
    r.root.updateMatrixWorld();
    r.body.getWorldQuaternion(_q);
    const at = new Jl.RVec3(r.x, r.y, r.z), rot = new Jl.Quat(_q.x, _q.y, _q.z, _q.w);
    const st = new Jl.BodyCreationSettings(shape, at, rot, Jl.EMotionType_Dynamic, L_WRECK);
    st.mOverrideMassProperties = Jl.EOverrideMassProperties_CalculateInertia;
    st.mMassPropertiesOverride.mMass = MASS;
    st.mFriction = 0.55; st.mRestitution = 0.12;
    st.mLinearDamping = 0.05; st.mAngularDamping = 0.35;
    st.mMotionQuality = Jl.EMotionQuality_LinearCast;
    const body = b.bi.CreateBody(st);
    Jl.destroy(st); Jl.destroy(at); Jl.destroy(rot);
    cs.Release();
    for (const t of tmp) Jl.destroy(t);
    shape.Release();
    if (!body || !Jl.getPointer(body)) return false;
    const id = new Jl.BodyID(body.GetID().GetIndexAndSequenceNumber());
    b.bi.AddBody(id, Jl.EActivation_Activate);
    b.tmpV.Set(r.vx, r.vy, r.vz); b.bi.SetLinearVelocity(id, b.tmpV);
    // (its spin about the vertical, and the tumble it was in)
    b.tmpV.Set(rand.range(-0.8, 0.8), r.w, rand.range(-0.8, 0.8)); b.bi.SetAngularVelocity(id, b.tmpV);
    r.jb = { body, id };
    r.root.quaternion.copy(_q);
    r.body.rotation.set(0, 0, 0);
    if (!b.wrecks) b.wrecks = new Set();
    b.wrecks.add(r);
    this.columns(r);
    return true;
  }

  // The buildings round a wreck at their real heights, and a ground, in
  // its own layer (L_ROOF).
  columns(r) {
    const g = this.game, b = g.bodies, w = g.world, grid = w.grid;
    if (!b.roofGround) b.roofGround = b.addStaticBox(0, -0.5, 0, 2000, 0.5, 2000, 0.9, L_ROOF);
    for (const id of r.cols || []) { b.bi.RemoveBody(id); b.bi.DestroyBody(id); J().destroy(id); }
    r.cols = [];
    r.colX = r.x; r.colZ = r.z;
    const loose = b.looseCells;
    const ix0 = grid.ix(r.x - COLS_R), ix1 = grid.ix(r.x + COLS_R), iz0 = grid.iz(r.z - COLS_R), iz1 = grid.iz(r.z + COLS_R);
    // (runs along x of cells as high as each other)
    const hAt = (ix, iz) => {
      if (!grid.inside(ix, iz)) return 0;
      const t = grid.typeI(ix, iz), x = grid.minX + ix + 0.5, z = grid.minZ + iz + 0.5;
      if (t === T.BUILD) return Math.round((w.roofTops ? w.roofTops.top(x, z) : 20) * 4) / 4;
      if (t === T.OBST && !(loose && loose.has(iz * grid.w + ix))) return 1.25;
      return 0;
    };
    for (let iz = iz0; iz <= iz1; iz++) {
      let run = ix0, h0 = hAt(ix0, iz);
      for (let ix = ix0 + 1; ix <= ix1 + 1; ix++) {
        const h = ix <= ix1 ? hAt(ix, iz) : -1;
        if (h === h0) continue;
        if (h0 > 0) {
          const id = b.addStaticBox(grid.minX + (run + ix) / 2, h0 / 2, grid.minZ + iz + 0.5, (ix - run) / 2, h0 / 2, 0.5, 0.6, L_ROOF);
          if (id) r.cols.push(id);
        }
        run = ix; h0 = h;
      }
    }
  }

  // The wreck: read back from the engine; columns follow it; it sleeps.
  wreck(r, dt) {
    const g = this.game, b = g.bodies;
    if (!r.jb) return;
    if (!b || b.broken || !b.ready) { r.jb = null; return; }
    const body = r.jb.body, p = body.GetPosition(), q = body.GetRotation(), v = body.GetLinearVelocity();
    r.x = p.GetX(); r.y = p.GetY(); r.z = p.GetZ();
    r.vx = v.GetX(); r.vy = v.GetY(); r.vz = v.GetZ();
    r.root.position.set(r.x, r.y, r.z);
    r.root.quaternion.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
    _e.setFromQuaternion(r.root.quaternion, 'YXZ');
    r.yaw = _e.y;
    // A blow on the way (a bounce, the boom on the kerb): its sound.
    const sp = Math.hypot(r.vx, r.vy, r.vz);
    if (r.lastSp !== undefined && r.lastSp - sp > 4 && dist(r.x, r.z, g.player.x, g.player.z) < 120) g.audio.crash(Math.min(30, (r.lastSp - sp) * 2), r.x, r.z);
    r.lastSp = sp;
    if (Math.hypot(r.x - r.colX, r.z - r.colZ) > COLS_MOVE) this.columns(r);
    // Fell out of the world (under the river's bed): taken away.
    if (r.y < -30) { this.dispose(r); return; }
    const active = body.IsActive();
    if (active) b.wrecks.add(r);
    else b.wrecks.delete(r);
  }

  sink(r, dt) {
    r.t += dt;
    r.y -= dt * (0.4 + r.t * 0.25);
    r.pitch = lerp(r.pitch, 0.6, dt * 0.4);
    r.roll = lerp(r.roll, 0.4, dt * 0.3);
    r.vx *= Math.exp(-1.5 * dt); r.vz *= Math.exp(-1.5 * dt);
    r.x += r.vx * dt; r.z += r.vz * dt;
    if (r.t % 0.3 < dt && this.game.river && r.y > WATER_Y - 3) this.game.river.splash(r.x, r.z, 0.6);
    this.pose(r);
    if (r.y < WATER_Y - 8) { r.root.visible = false; r.fireT = 0; r.burnT = 0; }
  }

  // Flames, then the blast, then smoke.
  burn(r, dt) {
    const g = this.game;
    if (r.phase === 'fall') {
      // (the engine burning on the way down)
      if ((r.smokeT -= dt) <= 0) { r.smokeT = 0.06; r.root.updateMatrixWorld(); g.effects.smoke(r.body.localToWorld(_p.set(0, 1.2, -1)), 0.1, 1.6); if (rand() < 0.4) g.effects.fire(_p); }
      return;
    }
    if (r.phase === 'sink') return;
    if (r.burnT > 0 && (r.burnT -= dt) <= 0) this.blow(r);
    if (r.fireT <= 0) return;
    r.fireT -= dt;
    if ((r.smokeT -= dt) <= 0) {
      const k = clamp(r.fireT / 40, 0, 1);
      r.smokeT = 0.07 + (1 - k) * 0.25;
      r.root.updateMatrixWorld();
      const at = r.body.localToWorld(_p.set(rand.range(-0.5, 0.5), 1.1, rand.range(-1.6, 0.4)));
      g.effects.smoke(at, r.exploded ? 0.08 : 0.2, 1.3 + k);
      if (r.fireT > 14 && rand() < 0.7) g.effects.fire(at);
    }
  }

  blow(r) {
    const g = this.game;
    if (r.exploded) return;
    r.exploded = true;
    r.root.updateMatrixWorld();
    const p = r.body.localToWorld(new THREE.Vector3(0, 0.8, -0.6));
    if (g.combat) g.combat.blast(p, { radius: 9, dmg: 260, from: r.from || 'npc' });
    else g.effects.explosion(p);
    r.root.traverse((o) => { if (o.isMesh && o.material && o.material.color && o.material.blending !== THREE.AdditiveBlending && !o.userData.burnt) { o.material = o.material.clone(); o.material.color.multiplyScalar(0.16); o.material.roughness = 0.9; o.material.metalness = 0.1; if (o.material.emissive) o.material.emissiveIntensity = 0; o.userData.burnt = true; } });
    // (the fuel going up lifts it and turns it over a little)
    const b = g.bodies, Jl = J();
    if (r.jb && b && b.ready && !b.broken && Jl) {
      b.tmpV.Set(rand.range(-1, 1), rand.range(2, 3.5), rand.range(-1, 1)); b.bi.AddLinearVelocity(r.jb.id, b.tmpV);
      const av = b.bi.GetAngularVelocity(r.jb.id);
      b.tmpV.Set(av.GetX() + rand.range(-1.2, 1.2), av.GetY() + rand.range(-1, 1), av.GetZ() + rand.range(-1.2, 1.2)); b.bi.SetAngularVelocity(r.jb.id, b.tmpV);
      b.bi.ActivateBody(r.jb.id);
      b.wrecks.add(r);
    }
    if (r.onBlow) r.onBlow(r);
  }

  dispose(r) {
    const g = this.game, b = g.bodies, Jl = J();
    if (r.gone) return;
    r.gone = true;
    if (b && b.bi && !b.broken && Jl) {
      if (r.jb) { b.bi.RemoveBody(r.jb.id); b.bi.DestroyBody(r.jb.id); Jl.destroy(r.jb.id); }
      for (const id of r.cols || []) { b.bi.RemoveBody(id); b.bi.DestroyBody(id); Jl.destroy(id); }
    }
    r.jb = null; r.cols = null;
    if (b && b.wrecks) b.wrecks.delete(r);
    r.root.removeFromParent();
    const i = this.list.indexOf(r);
    if (i >= 0) this.list.splice(i, 1);
    if (r.onGone) r.onGone(r);
    // (its blades go with it once nothing is left falling)
    if (!this.list.length) { for (const p of this.pieces) p.m.removeFromParent(); this.pieces.length = 0; }
  }

  // The broken blades: thrown, tumbling, bouncing off what they land on.
  updatePieces(dt) {
    const g = this.game;
    for (const p of this.pieces) {
      if (p.rest) continue;
      p.t += dt;
      p.vy -= G * dt;
      const m = p.m;
      const ox = m.position.x, oz = m.position.z;
      m.position.x += p.vx * dt; m.position.y += p.vy * dt; m.position.z += p.vz * dt;
      m.rotation.x += p.wx * dt; m.rotation.y += p.wy * dt; m.rotation.z += p.wz * dt;
      // (a wall: back off it)
      if (this.wallAt(m.position.x, m.position.z, m.position.y)) {
        const f = this.floorAt(ox, oz);
        if (m.position.y > f.y + 0.1 || this.wallAt(ox, oz, m.position.y)) { m.position.x = ox; m.position.z = oz; p.vx *= -0.3; p.vz *= -0.3; }
      }
      const f = this.floorAt(m.position.x, m.position.z);
      if (f.water && m.position.y < WATER_Y) { if (g.river) g.river.splash(m.position.x, m.position.z, 0.4); m.visible = false; p.rest = true; continue; }
      if (m.position.y <= f.y + 0.03) {
        m.position.y = f.y + 0.03;
        if (p.vy < -3 && dist(m.position.x, m.position.z, g.player.x, g.player.z) < 60) g.audio.tone(210 + rand() * 160, 0.18, 0.03, 'triangle', 0, -60);
        p.vy = -p.vy * 0.25;
        p.vx *= 0.55; p.vz *= 0.55;
        p.wx *= 0.4; p.wy *= 0.6; p.wz *= 0.4;
        // (lying flat once it has stopped)
        if (Math.abs(p.vy) < 0.8 && Math.hypot(p.vx, p.vz) < 0.6) { p.rest = true; m.rotation.x = 0; m.rotation.z = rand.range(-0.1, 0.1); }
      }
      if (p.t > 30) p.rest = true;
    }
  }
}
