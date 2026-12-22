// Cars driven by the physics engine: every car near the player becomes a
// Jolt rigid body on four wheels (WheeledVehicleController): suspension
// springs and anti-roll bars, an engine with a torque curve, an automatic
// gearbox, a differential, tyres whose grip falls off with slip, brakes and
// a handbrake on the rear wheels. Weight shifts, the body rolls and pitches,
// cars push each other by their mass, spin, climb onto one another and roll
// over. The player's keys and the traffic AI's controls feed the same
// driver input. Farther away, cars keep the light planar model of
// vehicle.js. The game's own fields (x, z, heading, vx, vz) stay the truth
// for the rest of the code: they are written back after each step, and a
// change made to them from outside (a teleport, a blast's push) is carried
// over to the body.

import * as THREE from 'three';
import { J, L_MOVING, L_CAR, carShape, shapeOf } from './physics.js';
import { travelOf } from '../entities/crushOutline.js';
import { WEATHER } from './weather.js';
import { clamp, rand, makeRng } from '../util.js';
import { SURF } from './surfaces.js';
import { reliefPull } from '../world/relief.js';
import { DENTS } from '../entities/vehicle.js';

const STEP = 1 / 60;
const rndS = makeRng(0x3e77a1); // (the setts' jolts: their own draws)
// What the ground under a car holds against dry asphalt (its surfaces and
// the rain on them, the water a puddle lifts them on): the share of the
// ABS's pressure it can take.
const ABS_P = 0.5;
function groundGrip(v) {
  const w = WEATHER.wet, S = v.surf, P = v.pud;
  const aq = P && P.any ? (P.k[0] + P.k[1] + P.k[2] + P.k[3]) / 4 : 1;
  return (S && S.any ? S.mean : 1) * aq * (0.9 - 0.252 * w) / 0.9;
}
const R_IN = 60, R_OUT = 80; // promoted within R_IN, returned beyond R_OUT
const MAX_CARS = 26;
// Loose two-wheelers (kg): a scooter 115, a motorbike 180, a bicycle 15,
// a Vélo'v 22, an electric kick scooter 14.
const PROP_KG = { scooter: 115, moto: 180, velo: 15, velov: 22, trottinette: 14 };
const MASS = { citadine: 1150, berline: 1450, sportive: 1400, utilitaire: 2100, depanneuse: 2700, benne: 14000, police: 1600, taxi: 1450, fourgon: 6500, bus: 12500 };
// Cars: four-wheel drive leaning to the rear (they launch hard and the
// tail can be steered on the throttle); vans and buses: rear-wheel drive.
const GEARS = [2.66, 1.78, 1.3, 1.0, 0.74];
const MAX_RPM = 6500;
const TRIP = 1.25; // (the kerb's blow, trip())
const FOLD_V = 3.5; // m/s: the speed of a fold's travel (reshape(): slow enough that meeting the wall is no new blow)

const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _l = new THREE.Vector3(), _pull = [0, 0];

export class CarDynamics {
  constructor(world) {
    this.world = world;
    this.cars = new Map(); // vehicle → record
    this.props = new Map(); // parked scooter → record (a body without wheels)
  }

  get game() { return this.world.game; }

  // Which cars Jolt should drive: the player's, then the nearest others.
  manage() {
    const g = this.game, pl = g.player, mine = pl.vehicle;
    // On the low setting (or once the automatic quality has dropped to it)
    // a smaller ring of cars is simulated.
    const lo = g.gfx && g.gfx.quality === 'basse' ? 0.6 : 1;
    const rIn = R_IN * lo, rOut = R_OUT * lo, max = Math.round(MAX_CARS * lo * lo);
    const want = [];
    for (const v of g.vehicles) {
      if (v.isBoat || v.removed || v.def.bike || v.towBy || v.towMove || v.parkMove || v.plunge) continue;
      const d = Math.hypot(v.x - pl.x, v.z - pl.z);
      const has = this.cars.has(v);
      // (a car lying on its roof or its side keeps its place first: sent
      // back to the planar model it would stand up on its wheels again,
      // and never burn there)
      const wreck = has && v.upY < 0.5;
      if (v === mine || d < (has ? rOut : rIn)) want.push({ v, k: v === mine ? -1 : wreck ? d - rOut : d + (v.driver ? 0 : 15) });
    }
    want.sort((a, b) => a.k - b.k);
    const keep = new Set();
    for (let i = 0; i < want.length && keep.size < max; i++) keep.add(want[i].v);
    for (const v of [...this.cars.keys()]) if (!keep.has(v) || v.removed || !g.vehicles.includes(v)) this.demote(v);
    for (const v of keep) if (!this.cars.has(v)) this.promote(v);
    // Parked scooters nearby: loose bodies on their stand, knocked over by
    // a car, a blast or a falling body. Ridden ones go back to the game.
    const near = new Set();
    for (const v of g.vehicles) {
      // (a bicycle only once it has gone down with its rider: bikeSpills.js)
      if (!v.def.bike || v.def.skate || (v.def.cycle && !v.spilled) || v.lifted || v.removed || v.driver || v === mine || v.isBoat) continue;
      const d = Math.hypot(v.x - pl.x, v.z - pl.z);
      if (d < (this.props.has(v) ? 45 : 35)) near.add(v);
    }
    for (const v of [...this.props.keys()]) if (!near.has(v) || !g.vehicles.includes(v)) this.dropProp(v);
    for (const v of near) if (!this.props.has(v) && this.props.size < 60) this.addProp(v);
  }

  addProp(v) {
    const Jl = J(), w = this.world;
    // (knocked over: it starts already going over on that side, as the
    // laid-down bike was drawn, or the box would stand on its narrow base)
    const q = new THREE.Quaternion().setFromAxisAngle(_v.set(0, 1, 0), v.heading);
    if (v.knock) q.premultiply(_q.setFromAxisAngle(_v.set(Math.sin(v.heading), 0, Math.cos(v.heading)), v.knock * 0.75));
    const at = new Jl.RVec3(v.x, v.knock ? 0.05 : 0.01, v.z), rot = new Jl.Quat(q.x, q.y, q.z, q.w);
    const bs = new Jl.BodyCreationSettings(carShape(v, true), at, rot, Jl.EMotionType_Dynamic, L_MOVING);
    bs.mOverrideMassProperties = Jl.EOverrideMassProperties_CalculateInertia;
    const mass = PROP_KG[v.type] || 115;
    bs.mMassPropertiesOverride.mMass = mass;
    bs.mFriction = 0.7;
    bs.mRestitution = 0.1;
    bs.mAngularDamping = 0.3;
    const body = w.bi.CreateBody(bs);
    Jl.destroy(bs); Jl.destroy(at); Jl.destroy(rot);
    if (!body || !Jl.getPointer(body)) return;
    const id = new Jl.BodyID(body.GetID().GetIndexAndSequenceNumber());
    // Still sliding, or knocked over in a crash (v.knock = side it falls to).
    const moving = v.speed > 0.3 || v.knock;
    w.bi.AddBody(id, moving ? Jl.EActivation_Activate : Jl.EActivation_DontActivate);
    if (moving) {
      const lv = new Jl.Vec3(v.vx, 0, v.vz);
      w.bi.SetLinearVelocity(id, lv);
      if (v.knock) lv.Set(Math.sin(v.heading) * v.knock * 3, 0, Math.cos(v.heading) * v.knock * 3), w.bi.SetAngularVelocity(id, lv);
      Jl.destroy(lv);
      v.knock = 0;
    }
    const rec = { prop: true, body, id, mass, q, prevQ: q.clone(), cur: new THREE.Vector3(v.x, 0, v.z), prev: new THREE.Vector3(v.x, 0, v.z), vel: new THREE.Vector3(), seen: { x: v.x, z: v.z, h: v.heading, vx: v.vx, vz: v.vz } };
    this.props.set(v, rec);
    v.dyn = rec; v.q = q.clone(); v.y = 0;
  }

  dropProp(v) {
    const rec = this.props.get(v);
    if (!rec) return;
    const w = this.world;
    w.bi.RemoveBody(rec.id);
    w.bi.DestroyBody(rec.id);
    J().destroy(rec.id);
    this.props.delete(v);
    v.dyn = null; v.q = null; v.y = 0;
    v.vx = v.vz = 0;
    v.sync();
  }

  promote(v) {
    const Jl = J(), w = this.world, d = v.def;
    const tmp = [];
    const V = (x, y, z) => { const o = new Jl.Vec3(x, y, z); tmp.push(o); return o; };
    const mass = MASS[v.type] || 1400;
    const hh = v.heading / 2;
    const at = new Jl.RVec3(v.x, (v.y || 0) + 0.02, v.z), rot = new Jl.Quat(0, Math.sin(hh), 0, Math.cos(hh));
    const bs = new Jl.BodyCreationSettings(shapeOf(v, true), at, rot, Jl.EMotionType_Dynamic, L_CAR);
    bs.mOverrideMassProperties = Jl.EOverrideMassProperties_CalculateInertia;
    bs.mMassPropertiesOverride.mMass = mass;
    bs.mFriction = 0.45;
    bs.mRestitution = 0.12;
    bs.mLinearDamping = 0.05;
    bs.mAngularDamping = 0.15;
    // The player's car is fast and thin walls are 1 m: sweep its motion.
    if (v === this.game.player.vehicle) bs.mMotionQuality = Jl.EMotionQuality_LinearCast;
    const body = w.bi.CreateBody(bs);
    Jl.destroy(bs); Jl.destroy(at); Jl.destroy(rot);
    if (!body || !Jl.getPointer(body)) return;
    const id = new Jl.BodyID(body.GetID().GetIndexAndSequenceNumber());
    w.bi.AddBody(id, Jl.EActivation_Activate);

    // Wheels where the model has them: front left, front right, rear left,
    // rear right (vehicle.js order, left is +x).
    const R = v.wheelR;
    const spring = d.bus ? 1.25 : d.van ? 1.45 : d.profile === 'coupe' ? 1.9 : 1.6;
    const sag = 9.81 / Math.pow(2 * Math.PI * spring, 2);
    const maxLen = Math.max(0.24, sag + 0.13), minLen = 0.04;
    const attach = R + (maxLen - sag); // so the wheel sits at the model's height at rest
    const vs = new Jl.VehicleConstraintSettings();
    vs.mMaxPitchRollAngle = Math.PI; // free to roll over
    vs.mWheels.clear();
    const steerMax = Math.min(0.62, d.steer + 0.05);
    const wheelPos = v.wheels.map((s) => s.parent.position);
    for (let i = 0; i < 4; i++) {
      const p = wheelPos[i];
      const ws = new Jl.WheelSettingsWV();
      ws.mPosition = V(p.x, attach, p.z);
      ws.mRadius = R;
      ws.mWidth = d.bus ? 0.32 : 0.22;
      ws.mSuspensionMinLength = minLen;
      ws.mSuspensionMaxLength = maxLen;
      ws.mSuspensionSpring.mFrequency = spring;
      ws.mSuspensionSpring.mDamping = d.van ? 0.55 : 0.5;
      ws.mMaxSteerAngle = i < 2 ? steerMax : 0;
      // (brakes biased to the front, where the weight goes)
      ws.mMaxBrakeTorque = (i < 2 ? 2.2 : 1.1) * mass * R / 0.34 * (v.tune ? v.tune.brake : 1);
      ws.mMaxHandBrakeTorque = i < 2 ? 0 : 3.2 * mass;
      ws.mInertia = d.bus ? 6 : d.van ? 1.6 : 0.9;
      // Street tyres: grip peaks at 8 % slip (longitudinal) and 5° (lateral),
      // then falls off gently, so a slide can be caught.
      const lo = ws.mLongitudinalFriction;
      lo.Clear(); lo.AddPoint(0, 0); lo.AddPoint(0.08, 1.3); lo.AddPoint(0.3, 1.12); lo.AddPoint(1, 1.05);
      const la = ws.mLateralFriction;
      la.Clear(); la.AddPoint(0, 0); la.AddPoint(5, 1.3); la.AddPoint(14, 1.15); la.AddPoint(35, 0.95); la.AddPoint(90, 0.85);
      vs.mWheels.push_back(ws);
    }
    const cs = new Jl.WheeledVehicleControllerSettings();
    // Torque from the game's acceleration; the top speed is where the air
    // drag (drive()) meets what the engine gives in top gear. (Short final
    // drives make the clutch/wheel system stiff and the wheels judder.)
    const diff = d.bus ? 5.2 : d.van ? 4.1 : 3.6;
    // (a tuned engine: more torque, a higher top speed)
    const tu = v.tune, top = d.maxSpeed * (tu ? tu.top : 1);
    const torque = (mass * d.accel * (tu ? tu.acc : 1) * 0.86 * R) / (GEARS[0] * diff) / 0.85;
    cs.mEngine.mMaxTorque = torque;
    cs.mEngine.mMaxRPM = MAX_RPM;
    // (a low idle: the engine clamped at its idle speed would drive the
    // wheels with no limit at a standstill)
    cs.mEngine.mMinRPM = 150;
    cs.mTransmission.mClutchStrength = 10;
    cs.mTransmission.mSwitchTime = d.profile === 'coupe' || d.police ? 0.18 : 0.3;
    cs.mTransmission.mClutchReleaseTime = 0.2;
    cs.mTransmission.mShiftUpRPM = MAX_RPM * 0.88;
    cs.mTransmission.mShiftDownRPM = MAX_RPM * 0.36;
    cs.mDifferentials.clear();
    const rearShare = d.van ? 1 : 0.6;
    for (const [l, rr, share] of [[0, 1, 1 - rearShare], [2, 3, rearShare]]) {
      if (share <= 0) continue;
      const df = new Jl.VehicleDifferentialSettings();
      df.mLeftWheel = l; df.mRightWheel = rr;
      df.mDifferentialRatio = diff;
      df.mLimitedSlipRatio = 1.4;
      df.mEngineTorqueRatio = share;
      cs.mDifferentials.push_back(df);
      Jl.destroy(df);
    }
    cs.mDifferentialLimitedSlipRatio = 1.4;
    vs.mController = cs;
    vs.mAntiRollBars.clear();
    for (const [l, r] of [[0, 1], [2, 3]]) {
      const ar = new Jl.VehicleAntiRollBar();
      ar.mLeftWheel = l; ar.mRightWheel = r;
      ar.mStiffness = mass * (l === 0 ? 1.5 : 1.0);
      vs.mAntiRollBars.push_back(ar);
      Jl.destroy(ar);
    }
    const c = new Jl.VehicleConstraint(body, vs);
    Jl.destroy(vs);
    for (const t of tmp) Jl.destroy(t);
    // The player's wheels are swept cylinders (kerbs, bodies, wrecks); the
    // others cast one ray each.
    const tester = v === this.game.player.vehicle
      ? new Jl.VehicleCollisionTesterCastCylinder(L_MOVING, 0.05)
      : new Jl.VehicleCollisionTesterRay(L_MOVING);
    c.SetVehicleCollisionTester(tester);
    w.system.AddConstraint(c);
    const listener = new Jl.VehicleConstraintStepListener(c);
    w.system.AddStepListener(listener);
    const ctl = Jl.castObject(c.GetController(), Jl.WheeledVehicleController);
    const rec = {
      iyaw: mass * (d.len * d.len + d.wid * d.wid) / 12,
      body, id, c, ctl, listener, tester, cyl: v === this.game.player.vehicle, mass, attach,
      wb: Math.max(1.6, Math.abs(wheelPos[0].z - wheelPos[2].z)), lock: steerMax, // (wheelbase, full lock)
      steer: 0, dir: 1, ctrl: null, prev: new THREE.Vector3(v.x, v.y || 0, v.z), cur: new THREE.Vector3(v.x, v.y || 0, v.z),
      prevQ: new THREE.Quaternion().setFromAxisAngle(_v.set(0, 1, 0), v.heading), q: new THREE.Quaternion(),
      vel: new THREE.Vector3(v.vx, 0, v.vz), seen: { x: v.x, z: v.z, h: v.heading, vx: v.vx, vz: v.vz },
      cr: { F: v.crushF, R: v.crushR, S: v.sideCrush, T: v.roofCrush }, // (the crush its shape was built for)
      wheels: [0, 1, 2, 3].map(() => ({ len: maxLen - sag, rot: 0, steer: 0, contact: true, lat: 0, lon: 0, av: 0 })),
      // air drag: what the engine gives in top gear, at the game's top speed
      drag: (torque * 0.9 * GEARS[GEARS.length - 1] * diff / R) / (top * top),
    };
    rec.q.copy(rec.prevQ);
    if (rec.cyl) this.tyres(rec);
    if (v.vx || v.vz) { w.tmpV.Set(v.vx, 0, v.vz); w.bi.SetLinearVelocity(id, w.tmpV); }
    this.cars.set(v, rec);
    v.dyn = rec;
    v.q = rec.q.clone(); // (the shown pose: between the last two steps)
    v.y = v.y || 0;
  }

  demote(v) {
    if (this.props.has(v)) { this.dropProp(v); return; }
    const rec = this.cars.get(v);
    if (!rec) return;
    const Jl = J(), w = this.world;
    w.system.RemoveStepListener(rec.listener);
    Jl.destroy(rec.listener);
    w.system.RemoveConstraint(rec.c); // (its last reference: freed with it)
    w.bi.RemoveBody(rec.id);
    w.bi.DestroyBody(rec.id);
    Jl.destroy(rec.id);
    this.cars.delete(v);
    v.dyn = null;
    v.q = null;
    // Back on the planar model: upright, on the ground.
    v.y = 0;
    v.chassis.position.set(0, 0, 0);
    v.chassis.rotation.set(0, 0, 0);
    for (let i = 0; i < 4; i++) if (v.wheels[i]) v.wheels[i].parent.position.y = v.wheelR * (v.lostW && v.lostW[i] ? 0.5 : 1);
    v.sync();
  }

  // A wheel torn off (vehicle.loseWheel): the engine's wheel there becomes
  // the bare brake disc, half the radius (the corner drops onto it), its
  // grip that of steel on the road (tyres()). Put back by the body shop.
  hubs(v, r) {
    const Jl = J(), lost = v.lostW;
    if (!r.hub) r.hub = [null, null, null, null];
    for (let i = 0; i < 4; i++) {
      const on = !!(lost && lost[i]);
      if (on === !!r.hub[i]) continue;
      const ws = r.c.GetWheel(i).GetSettings();
      if (on) { r.hub[i] = { R: ws.mRadius }; ws.mRadius = r.hub[i].R * 0.5; }
      else { ws.mRadius = r.hub[i].R; r.hub[i] = null; }
    }
    r.lostW = lost ? r.hub.slice() : null;
    r.lostN = v.lostN || 0;
    if (lost) this.tyres(r);
    this.world.bi.ActivateBody(r.id);
  }

  // Before the step: carry outside changes over, then the driver's input.
  pre(n = 1) {
    const Jl = J(), w = this.world, bi = w.bi;
    const pl = this.game.player;
    for (const [v, r] of this.cars) {
      const s = r.seen;
      if (Math.abs(v.x - s.x) > 0.01 || Math.abs(v.z - s.z) > 0.01 || Math.abs(v.heading - s.h) > 1e-4) {
        // Moved by the game (teleport, respawn, pushed out of a wall).
        const hh = v.heading / 2;
        w.tmpR.Set(v.x, Math.max(0.02, v.y || 0), v.z);
        w.tmpQ.Set(0, Math.sin(hh), 0, Math.cos(hh));
        bi.SetPositionAndRotation(r.id, w.tmpR, w.tmpQ, Jl.EActivation_Activate);
        r.cur.set(v.x, v.y || 0, v.z); r.prev.copy(r.cur);
        r.q.setFromAxisAngle(_v.set(0, 1, 0), v.heading); r.prevQ.copy(r.q);
      }
      if (Math.abs(v.vx - s.vx) > 0.01 || Math.abs(v.vz - s.vz) > 0.01) {
        // Pushed (blast, ram, scripted stop): new horizontal speed.
        const lv = r.body.GetLinearVelocity();
        w.tmpV.Set(v.vx, lv.GetY() + (v.vy || 0), v.vz);
        bi.SetLinearVelocity(r.id, w.tmpV);
        bi.ActivateBody(r.id);
      }
      v.vy = 0;
      if (v.spin) {
        const av = r.body.GetAngularVelocity();
        w.tmpV.Set(av.GetX(), av.GetY() + v.spin, av.GetZ());
        bi.SetAngularVelocity(r.id, w.tmpV);
        bi.ActivateBody(r.id);
        v.spin = 0;
      }
      if (r.cyl !== (v === pl.vehicle)) this.setTester(v, r);
      this.drive(v, r, n);
      if (r.fold) this.foldPush(r, n);
    }
  }

  setTester(v, r) {
    const Jl = J();
    r.cyl = v === this.game.player.vehicle;
    if (r.cyl) this.tyres(r);
    r.tester = r.cyl ? new Jl.VehicleCollisionTesterCastCylinder(L_MOVING, 0.05) : new Jl.VehicleCollisionTesterRay(L_MOVING);
    r.c.SetVehicleCollisionTester(r.tester);
    this.world.bi.SetMotionQuality(r.id, r.cyl ? Jl.EMotionQuality_LinearCast : Jl.EMotionQuality_Discrete);
  }

  // The player's tyres share their grip between braking/driving and
  // cornering (a friction circle Jolt's tyres lack): a locked rear (the
  // handbrake) or a spinning one lets the tail slide out, and the car drifts.
  tyres(r) {
    if (r.cb) return;
    const Jl = J();
    const cb = new Jl.WheeledVehicleControllerCallbacksJS();
    cb.OnTireMaxImpulseCallback = (wi, res, susp, lonF, latF, lonS) => {
      res = Jl.wrapPointer(res, Jl.TireMaxImpulseCallbackResult);
      let lat = latF, lon = lonF;
      if (r.burn) { lon *= wi >= 2 ? 0.06 : 0.035; if (wi >= 2) lat *= 0.35; }
      else if (wi >= 2 && r.cyl) {
        if (r.hb) lat *= 0.5;
        else if (lonS > 0.2) lat *= Math.max(0.6, 1 - (lonS - 0.2) * 0.5);
      }
      // A flat tyre: the rim on the road.
      if (r.flatW && r.flatW[wi]) { lat *= 0.45; lon *= 0.55; }
      // No wheel at all: the bare disc on the road, steel on asphalt.
      if (r.lostW && r.lostW[wi]) { lat *= 0.6; lon *= 0.5; }
      // In a puddle: the share of the patch the water lifts off the road
      // (puddles.js, hydroplaning).
      if (r.aq) { lat *= r.aq[wi]; lon *= r.aq[wi]; }
      // What it rolls on: gravel, a lawn, setts, slabs hold less than the
      // asphalt the engine's ground stands for (surfaces.js).
      if (r.sk) { lat *= r.sk[wi]; lon *= r.sk[wi]; }
      res.mLongitudinalImpulse = lon * susp;
      res.mLateralImpulse = lat * susp;
    };
    cb.SetWheeledVehicleController(r.ctl);
    r.cb = cb;
  }

  // Throttle, brake, steering and handbrake from the game's controls
  // (keys or AI: throttle -1..1, steer -1..1 with +1 to the left).
  drive(v, r, n) {
    const w = this.world, bi = w.bi;
    if ((v.lostN || 0) !== (r.lostN || 0)) this.hubs(v, r);
    const c = v.dead || !r.ctrl ? { throttle: 0, steer: 0, handbrake: true } : r.ctrl;
    r.ctrl = null; // (given again each frame by whoever drives)
    const vF = r.vel.x * Math.sin(v.heading) + r.vel.z * Math.cos(v.heading);
    const speed = Math.hypot(r.vel.x, r.vel.z);
    let fwd = c.throttle, brake = 0, hb = c.handbrake ? 1 : 0;
    // Burnout: throttle and handbrake together, nearly stopped. The tyres
    // lose their bite (callbacks below), the engine races, the wheels spin
    // in their smoke and the car creeps; steering swings the tail round.
    // Letting go of the handbrake launches it.
    r.burn = !!(c.burnout && fwd > 0.5 && speed < 6 && !v.dead && r.cyl);
    if (r.burn) { hb = 0; this.tyres(r); }
    r.hb = hb;
    // S brakes until stopped, then reverses (and W the other way round).
    if (fwd > 0 && vF < -0.8) { brake = fwd; fwd = 0; }
    else if (fwd < 0 && vF > 0.8) { brake = -fwd; fwd = 0; }
    // The traffic AI was written for brakes that stop a car in a few
    // metres: its "brake a little" means "brake".
    if (brake && v.ai && v !== this.game.player.vehicle) brake = Math.min(1, brake * 1.8);
    if (hb) fwd = Math.min(fwd, 0) * 0; // (the handbrake declutches)
    if (v.dead) { fwd = 0; brake = 0.3; }
    // (a stalled engine pulls neither way: only the brakes are left)
    if (v.stalled) fwd = 0;
    // Stopped on a slope with no pedal pressed, the driver keeps a foot on
    // the brake: the car would roll back down (physics.slopes).
    if (v === this.game.player.vehicle && !fwd && !brake && !hb && Math.abs(vF) < 0.6 && reliefPull(v.x, v.z, _pull) > 0.015) brake = 0.6;
    // A battered engine: less pull, and below a fifth it misfires.
    const hr = v.health / v.maxHealth;
    if (fwd > 0 && hr < 0.35) fwd *= (0.45 + 0.55 * hr / 0.35) * (hr < 0.2 && Math.random() < 0.12 ? 0 : 1);
    // ABS, as on any modern car: the brakes ease off before the wheels lock
    // (the handbrake is left alone: it is there to lock them). The engine's
    // brakes hold the wheel and push with the least of the brake and the
    // tyre's grip, so what the ABS lets through sets the stop: the pressure
    // the ground can take, half the brakes' reach on dry asphalt (~16 m
    // from 60 km/h), less on wet asphalt, slabs, setts, gravel, a lawn
    // (groundGrip, surfaces.js). Under walking pace it lets the brakes bite.
    if (brake && !hb && speed > 3) brake *= ABS_P * groundGrip(v);
    if (!v.flatW) r.flatW = null;
    else {
      // Flat tyres: callbacks on this car's tyres, drag, a pull.
      r.flatW = v.flatW;
      this.tyres(r);
      brake = Math.max(brake, v.flat ? 0.08 : 0.03);
    }
    // Steering eases in, and its range narrows with speed (a keyboard is all
    // or nothing; at 100 km/h full lock would spin any car).
    let target = -c.steer * (1 - 0.55 * Math.min(1, speed / 38)) * (hb ? 1.15 : 1);
    // The player's: no more lock than the front tyres can use at that speed
    // (past it they only scrub, then bite all at once under the brakes and
    // throw the car round), all of it again to catch a slide; and hands
    // that go into the slide by themselves.
    const mine = r.cyl && !r.burn;
    const slide = speed > 4 && vF > 2 ? Math.atan2(r.vel.x * Math.cos(v.heading) - r.vel.z * Math.sin(v.heading), vF) : 0; // (+: going off to the left of its nose)
    if (mine && vF > 0) {
      const lock = Math.min(1, (Math.atan(r.wb * 12.5 / Math.max(1, speed * speed)) + 0.12) / r.lock + Math.abs(slide) * (hb ? 1.6 : 1));
      target = -c.steer * lock;
      if (!hb && Math.abs(slide) > 0.06) target = Math.max(-1, Math.min(1, target - (slide - Math.sign(slide) * 0.06) * 0.75 / r.lock));
    }
    // (a burst tyre pulls the car towards its side)
    if (v.flatW && v.flatPull) target -= v.flatPull * 0.7 * Math.min(1, speed / 8);
    // (and bent steering towards its side)
    if (v.align) target -= v.align * Math.min(1, speed / 8);
    r.steer += (target - r.steer) * Math.min(1, STEP * n * (Math.abs(target) > Math.abs(r.steer) ? 7 : 11) * (mine ? 1.45 : 1));
    if (v.flatW && speed > 0.5) {
      // The rim drags on the road where the tyre burst: the car slows and
      // pulls to that side.
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
      const sgn = vF >= 0 ? 1 : -1;
      for (let i = 0; i < 4; i++) {
        if (!v.flatW[i]) continue;
        const h = v.wheels[i].parent.position;
        const F = (v.lostW && v.lostW[i] ? 0.42 : 0.3) * r.mass * 9.81 / 4 * Math.min(1, speed / 3);
        w.tmpV.Set(-fx * F * sgn, 0, -fz * F * sgn);
        w.tmpR.Set(v.x + fx * h.z + sx * h.x, 0.3, v.z + fz * h.z + sz * h.x);
        bi.AddForce(r.id, w.tmpV, w.tmpR, J().EActivation_Activate);
      }
    }
    // Standing water (puddles.js): the tyres plough it aside, each pulled
    // back where it runs through it, and float on it at speed.
    const P = v.pud;
    r.aq = P && P.any ? P.k : null;
    if (r.aq) {
      this.tyres(r);
      if (speed > 1) {
        const pz = this.game.puddles, ux = r.vel.x / speed, uz = r.vel.z / speed;
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
        for (let i = 0; i < P.n; i++) {
          const F = pz.drag(v, i, speed);
          if (!F || !v.wheels[i]) continue;
          const h = v.wheels[i].parent.position;
          w.tmpV.Set(-ux * F, 0, -uz * F);
          w.tmpR.Set(v.x + fx * h.z + sx * h.x, (v.y || 0) + 0.2, v.z + fz * h.z + sz * h.x);
          bi.AddForce(r.id, w.tmpV, w.tmpR, J().EActivation_Activate);
        }
      }
    }
    // The ground under each wheel (surfaces.js): its grip in the tyre
    // callbacks, its rolling resistance here (the tread sinking into gravel
    // or a soft lawn), the setts' jolts.
    const S = v.surf;
    r.sk = S && S.any ? S.k : null;
    if (r.sk) {
      this.tyres(r);
      const nW = Math.max(1, S.n), fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
      const ux = speed > 0.05 ? r.vel.x / speed : 0, uz = speed > 0.05 ? r.vel.z / speed : 0;
      for (let i = 0; i < nW; i++) {
        if (S.s[i] <= 0 || !v.wheels[i]) continue;
        const h = v.wheels[i].parent.position;
        const N = r.mass * 9.81 / nW;
        let Fx = 0, Fy = 0, Fz = 0;
        if (S.crr[i] > 0 && speed > 0.05) {
          const F = S.crr[i] * N * Math.min(1, speed / 0.8);
          Fx = -ux * F; Fz = -uz * F;
        }
        if (S.s[i] === SURF.SETTS && speed > 1.5) {
          // (each sett a few millimetres proud of the next: up and down
          // at the wheel, more the faster it rolls)
          Fy = N * 0.5 * Math.min(1, speed / 12) * (rndS() - 0.5) * 2;
        }
        if (!Fx && !Fy && !Fz) continue;
        w.tmpV.Set(Fx, Fy, Fz);
        w.tmpR.Set(v.x + fx * h.z + sx * h.x, (v.y || 0) + 0.25, v.z + fz * h.z + sz * h.x);
        bi.AddForce(r.id, w.tmpV, w.tmpR, J().EActivation_Activate);
      }
    }
    r.ctl.SetDriverInput(fwd, Math.max(-1, Math.min(1, r.steer)), brake, hb);
    // (a car left on a slope with its brakes off wakes up and rolls away)
    if (fwd || brake || Math.abs(r.steer) > 0.01 || speed > 0.05 || (!hb && !v.dead && reliefPull(v.x, v.z, _pull) > 0.015)) bi.ActivateBody(r.id);
    if (r.burn && c.steer) {
      // (the spinning rear swings round the front: a donut)
      const av = r.body.GetAngularVelocity().GetY();
      w.tmpV.Set(0, (c.steer * 1.8 - av) * r.iyaw * Math.min(1, STEP * n * 7), 0);
      bi.AddAngularImpulse(r.id, w.tmpV);
    }
    // A sliding car straightens up by itself unless the handbrake holds
    // it sideways (the player keeps the car, not the physics).
    if (!hb && speed > 6 && r.cyl) {
      const vS = r.vel.x * Math.cos(v.heading) - r.vel.z * Math.sin(v.heading);
      const slip = Math.abs(Math.atan2(vS, Math.abs(vF)));
      if (slip > 0.2) {
        const av = r.body.GetAngularVelocity().GetY();
        const k = Math.min(1, (slip - 0.2) / 0.5) * 1.2;
        w.tmpV.Set(0, -av * r.iyaw * k * STEP * n * 4, 0);
        bi.AddAngularImpulse(r.id, w.tmpV);
      }
    }
    // Stability control, as on any car now: turning faster than the wheels
    // ask for (the tail coming round under the brakes), it is held back. The
    // handbrake leaves it out: that is how he drifts.
    if (mine && !hb && vF > 5 && !(v.flatW || v.lostW) && !(v.upY < 0.8)) {
      const av = r.body.GetAngularVelocity().GetY();
      const most = 11 / speed, ask = Math.max(-most, Math.min(most, vF * Math.tan(-r.steer * r.lock) / r.wb));
      const over = Math.abs(av) > Math.abs(ask) || av * ask < 0 ? av - ask : 0;
      if (Math.abs(over) > 0.05) {
        w.tmpV.Set(0, -over * r.iyaw * Math.min(1, STEP * n * (brake ? 9 : 5)), 0);
        bi.AddAngularImpulse(r.id, w.tmpV);
      }
    }
    // The wind (windPush.js): its pull along and its push across, high on
    // the flank (the body heels on its springs downwind, a parked car
    // rocks in the gusts without waking).
    const wp = this.game.windPush;
    if (wp && wp.live) {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
      const a = wp.vehicle(v, r.vel.x * fx + r.vel.z * fz, r.vel.x * sx + r.vel.z * sz, fx, fz, sx, sz);
      if (a.aF || a.aS) {
        const m = r.mass;
        w.tmpV.Set((fx * a.aF + sx * a.aS) * m, 0, (fz * a.aF + sz * a.aS) * m);
        w.tmpR.Set(v.x, (v.y || 0) + wp.areaOf(v).h, v.z);
        bi.AddForce(r.id, w.tmpV, w.tmpR, J().EActivation_DontActivate);
      }
    }
    // Air drag and a little downforce (the tyres hold better at speed).
    if (speed > 1) {
      const k = r.drag * speed;
      w.tmpV.Set(-r.vel.x * k, -0.9 * speed * speed, -r.vel.z * k);
      bi.AddForce(r.id, w.tmpV, J().EActivation_DontActivate);
    }
  }

  // After the step: the game's fields from the bodies (n steps were run),
  // impacts, wheels.
  post(n) {
    const Jl = J();
    this.stepN = (this.stepN || 0) + 1;
    for (const [v, r] of this.props) {
      if (!r.body.IsActive()) continue;
      const p = r.body.GetPosition(), q = r.body.GetRotation(), lv = r.body.GetLinearVelocity();
      r.prev.copy(r.cur); r.prevQ.copy(r.q);
      r.cur.set(p.GetX(), p.GetY(), p.GetZ());
      r.q.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      r.vel.set(lv.GetX(), lv.GetY(), lv.GetZ());
      r.moved = 2;
    }
    for (const [v, r] of this.cars) {
      const b = r.body;
      const p = b.GetPosition();
      r.prev.copy(r.cur); r.prevQ.copy(r.q);
      r.cur.set(p.GetX(), p.GetY(), p.GetZ());
      const q = b.GetRotation();
      r.q.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      const lv = b.GetLinearVelocity();
      const nvx = lv.GetX(), nvy = lv.GetY(), nvz = lv.GetZ();
      // An impact is a change of speed no tyre could give in that time.
      const dvx = nvx - r.vel.x, dvy = nvy - r.vel.y, dvz = nvz - r.vel.z;
      const vy0 = r.vel.y;
      const dv = Math.hypot(dvx, dvz, dvy * 0.6) - 15 * STEP * n;
      // (a car over on its side or its roof: the full blow, the road comes
      // up at it as much as it goes along it)
      const dvT = v.upY < 0.6 ? Math.hypot(dvx, dvy, dvz) - 15 * STEP * n : dv;
      // (going on into a fold's room, reshape(): its stop is no new blow)
      if (r.fold) {
        if (this.foldDone(r, n)) { const lv2 = b.GetLinearVelocity(); r.vel.set(lv2.GetX(), lv2.GetY(), lv2.GetZ()); }
        else r.vel.set(nvx, nvy, nvz);
      } else if ((dv > 2.2 || dvT > 1.0) && this.tumble(v, r, Math.max(dv, dvT), dvx, dvy, dvz)) r.vel.set(nvx, nvy, nvz);
      else if (dv > 2.2 && this.impact(v, r, dv, dvx, dvz, dvy)) {
        // (the rebound was cut: the speed as it is now)
        const lv2 = b.GetLinearVelocity();
        r.vel.set(lv2.GetX(), lv2.GetY(), lv2.GetZ());
      } else r.vel.set(nvx, nvy, nvz);
      if (r.hold) this.wallHold(r, n);
      // A kerb taken square at speed (kerbHop()): a hard jolt, not a launch.
      if (this.game.kerbs && v.wheels && v.wheels.length === 4 && !v.def.bike) this.kerbHop(v, r, n, vy0);
      // Crushed by that blow (or by anything since): its own shape, and the
      // fold's travel (reshape()).
      const c = r.cr;
      if (c.F !== v.crushF || c.R !== v.crushR || c.S !== v.sideCrush || c.T !== v.roofCrush) this.reshape(v, r, (v.blowStep || 0) >= this.stepN - 1);
      // Sliding sideways onto a kerb (trip()): the stone stops the tyres.
      if (this.game.kerbs) this.trip(v, r, n);
      // Over a body lying in the road: the wheel climbs it (overBodies()).
      if (this.game.peds.lyingN) this.overBodies(v, r, n);
      // Struck on a flank (r.sideT, impact()): the tyres scrub sideways
      // rather than trip the car. Jolt's tyres keep their grip under a
      // sideways shove and the struck car rolled over like a toy at
      // 55 km/h; a real car (its weight well inside the track) slides and
      // spins, rolling over only in a far harder blow. The roll it picks up
      // is bled off for a moment.
      if (r.sideT > 0) {
        r.sideT -= STEP * n;
        if (v.upY > 0.35) {
          _v.set(0, 0, 1).applyQuaternion(r.q);
          const av = b.GetAngularVelocity(), wx = av.GetX(), wy = av.GetY(), wz = av.GetZ();
          const roll = wx * _v.x + wy * _v.y + wz * _v.z, keep = Math.exp(-14 * STEP * n) - 1;
          const w = this.world;
          w.tmpV.Set(wx + _v.x * roll * keep, wy + _v.y * roll * keep, wz + _v.z * roll * keep);
          w.bi.SetAngularVelocity(r.id, w.tmpV);
        }
      }
      for (let i = 0; i < 4; i++) {
        const wh = Jl.castObject(r.c.GetWheel(i), Jl.WheelWV);
        const o = r.wheels[i];
        o.len = wh.GetSuspensionLength();
        o.rot = wh.GetRotationAngle();
        o.steer = wh.GetSteerAngle();
        o.contact = wh.HasContact();
        o.lat = o.contact ? Math.abs(wh.mLateralSlip) : 0;
        o.lon = o.contact ? wh.mLongitudinalSlip : 0;
        o.av = wh.GetAngularVelocity();
      }
      // (its spin as this step leaves it: impact() reads the one before a blow)
      const avn = b.GetAngularVelocity();
      if (!r.w) r.w = new THREE.Vector3();
      r.w.set(avn.GetX(), avn.GetY(), avn.GetZ());
      r.gear = r.ctl.GetTransmission().GetCurrentGear();
      r.rpm = r.ctl.GetEngine().GetCurrentRPM();
    }
  }

  // The car's metal has folded (Vehicle.crushEnd, crushSide, crushTop):
  // it meets the world with the shape of its crushed body from now on
  // (entities/crushOutline.js, physics.crushedShape), and it goes on into
  // the room the fold has made. A crash is that travel: the nose folds
  // half a metre while the car goes on half a metre into the wall, the
  // cabin coming to rest with the folded nose against the wall; a car
  // struck on its flank is carried that much towards what struck it, the
  // trunk ending in the fold of the doors. The engine only had a rigid box:
  // the car stopped where the box touched and the folded nose stood that
  // far off the wall. (A roof crushed in a roll needs no push: the car
  // settles onto it under its own weight.)
  reshape(v, r, blow) {
    const Jl = J(), w = this.world, bi = w.bi, was = r.cr;
    if (this.crushMode === 0) { r.cr = { F: v.crushF, R: v.crushR, S: v.sideCrush, T: v.roofCrush }; return; } // (probes: as before)
    const sh = shapeOf(v, true);
    // (only a blow met in the engine travels: a blast or a script that
    // crushes a car does not push it into what it never struck)
    const t = blow ? travelOf(v, was) : null;
    r.cr = { F: v.crushF, R: v.crushR, S: v.sideCrush, T: v.roofCrush };
    bi.SetShape(r.id, sh, false, Jl.EActivation_Activate);
    const L = t ? Math.hypot(t.x, t.z) : 0;
    if (L < 0.02 || this.crushMode === 1) return;
    // (driven there in a few steps by the engine itself rather than put
    // there: it stops where the folded metal meets what it struck, and a
    // fold deeper on one side than what was struck there cannot sink the
    // other side into the wall)
    _l.set(t.x / L, 0, t.z / L).applyQuaternion(r.q);
    r.fold = { x: _l.x, y: _l.y, z: _l.z, left: L, want: 0, t: 0, T: 1.5 * L / FOLD_V + 0.05, add: 0, base: 0, wall: !v.blowBy };
    // (the spin the blow gave was the rigid box's, pivoting on the corner
    // it struck with; the crumpling metal takes most of it, and the folded
    // end, coming on against what it struck, stops the rest)
    const av = r.body.GetAngularVelocity();
    w.tmpV.Set(av.GetX() * 0.3, av.GetY() * 0.3, av.GetZ() * 0.3);
    bi.SetAngularVelocity(r.id, w.tmpV);
    v.crushTravel = (v.crushTravel || 0) + L;
  }

  // The fold's travel (reshape()), before the step: on top of whatever
  // else the car does along that way (thrown by the car that struck it,
  // it closes on it by the fold), the speed of the travel.
  foldPush(r, n) {
    const f = r.fold, w = this.world, lv = r.body.GetLinearVelocity();
    const vx = lv.GetX(), vy = lv.GetY(), vz = lv.GetZ(), along = vx * f.x + vy * f.y + vz * f.z;
    f.base = along - f.add; // (its own way along, without the travel)
    // (against a wall or a post nothing carries it on: what speed the engine
    // had not yet taken off in the step of the blow is not its own, and on
    // top of the travel it rammed the wall again and bounced off it)
    if (f.wall && f.base > 0) f.base = 0;
    const vf = Math.min(FOLD_V, f.left / (STEP * n));
    f.want = vf * STEP * n;
    f.add = vf;
    w.tmpV.Set(vx + f.x * (f.base + vf - along), vy + f.y * (f.base + vf - along), vz + f.z * (f.base + vf - along));
    w.bi.SetLinearVelocity(r.id, w.tmpV);
  }

  // After the step: how far it went beyond its own way. It ends where the
  // metal met what it struck (it went less than most of the way it was
  // sent), or at the end of the travel; the travel's speed is taken back.
  foldDone(r, n) {
    const f = r.fold, dt = STEP * n;
    const gone = (r.cur.x - r.prev.x) * f.x + (r.cur.y - r.prev.y) * f.y + (r.cur.z - r.prev.z) * f.z - (f.base || 0) * dt;
    f.left -= Math.max(0, gone);
    f.t += dt;
    if (f.left > 0.01 && gone > 0.7 * f.want && f.t < f.T) return false;
    const w = this.world, lv = r.body.GetLinearVelocity();
    const vx = lv.GetX(), vy = lv.GetY(), vz = lv.GetZ(), along = vx * f.x + vy * f.y + vz * f.z;
    const back = along - Math.min(along, f.base || 0);
    w.tmpV.Set(vx - f.x * back, vy - f.y * back, vz - f.z * back);
    w.bi.SetLinearVelocity(r.id, w.tmpV);
    // (the metal now rests on the wall: what the engine's contact gives back
    // for the last of the travel is no rebound, see wallHold())
    if (f.wall) r.hold = { x: f.x, y: f.y, z: f.z, t: 0.5 };
    r.fold = null;
    return true;
  }

  // Folded against a wall (foldDone()): for a moment the car does not
  // spring back off it faster than a crash test's few km/h. The last of the
  // travel leaves the folded end a hair inside the wall, and the engine,
  // pushing it out, could throw the car back a metre.
  wallHold(r, n) {
    const h = r.hold;
    h.t -= STEP * n;
    if (h.t <= 0) { r.hold = null; return; }
    const lv = r.body.GetLinearVelocity();
    const vx = lv.GetX(), vy = lv.GetY(), vz = lv.GetZ(), along = vx * h.x + vy * h.y + vz * h.z;
    if (along >= -0.5) return;
    const d = -0.5 - along, w = this.world;
    w.tmpV.Set(vx + h.x * d, vy + h.y * d, vz + h.z * d);
    w.bi.SetLinearVelocity(r.id, w.tmpV);
    r.vel.set(vx + h.x * d, vy + h.y * d, vz + h.z * d);
  }

  // A kerb taken square, fast. The engine's wheel is a rigid cylinder on
  // a spring: meeting the 13 cm stone at 70 km/h it is thrown up its face in
  // one step, the spring hits its stop and the whole car was launched off
  // it, 3 to 4 m/s upwards and pitching 3 rad/s, to fly a car's length and
  // land on its nose (and into a wall beyond, on its roof). A real tyre and
  // its bump stop swallow most of it: the car jolts, its nose comes up a
  // hand's width, the rim may bend. For a moment after a wheel goes up a
  // stone (its centre, or the front of the tyre, crossing a kerb's line)
  // what the step added upwards, and to the pitch, is held to that.
  kerbHop(v, r, n, vy0) {
    const k = this.game.kerbs;
    if (!k.ready()) return;
    const sp = Math.hypot(r.vel.x, r.vel.z);
    if (r.hopT > 0) r.hopT -= STEP * n;
    // (going along its length: a slide sideways onto a stone is trip()'s)
    _v.set(1, 0, 0).applyQuaternion(r.q);
    const sx = _v.x, sz = _v.z;
    // (under 40 km/h the spring takes a kerb: no launch to hold)
    if (sp > 11 && Math.abs(r.vel.x * sx + r.vel.z * sz) < 0.5 * sp) {
      _l.set(0, 0, 1).applyQuaternion(r.q);
      const fx = _l.x, fz = _l.z;
      const ux = r.vel.x / sp, uz = r.vel.z / sp, ahead = (v.wheelR || 0.33) + 0.1, mv = sp * STEP * n;
      for (let i = 0; i < 4; i++) {
        const p = v.wheels[i].parent.position;
        const x1 = r.cur.x + sx * p.x + fx * p.z + ux * ahead, z1 = r.cur.z + sz * p.x + fz * p.z + uz * ahead;
        const c = k.crossing(x1 - ux * mv, z1 - uz * mv, x1, z1);
        if (c && c.up) { r.hopT = 0.15; break; }
      }
    }
    if (!(r.hopT > 0)) return;
    const w = this.world, bi = w.bi, lv = r.body.GetLinearVelocity();
    const lvy = lv.GetY(), cap = Math.max(vy0, 0) + 0.45 * n;
    if (lvy > cap) {
      w.tmpV.Set(lv.GetX(), cap, lv.GetZ());
      bi.SetLinearVelocity(r.id, w.tmpV);
      r.vel.y = cap;
    }
    if (r.w) {
      // (the pitch and the roll it added: the turn about the vertical is
      // the tyres' and stays)
      const av = r.body.GetAngularVelocity();
      let dx = av.GetX() - r.w.x, dz = av.GetZ() - r.w.z;
      const dl = Math.hypot(dx, dz), lim = 0.5 * n;
      if (dl > lim) {
        const f = (dl - lim) / dl;
        w.tmpV.Set(av.GetX() - dx * f, av.GetY(), av.GetZ() - dz * f);
        bi.SetAngularVelocity(r.id, w.tmpV);
      }
    }
  }

  // A car sliding sideways meets a kerb. Its wheels cross the line of the
  // stone (kerbBumps.js) not rolling but scrubbing: the stone stops the
  // tyres' sideways run at the road, 10 cm up, while the body, its weight
  // half a metre up, carries on. The engine's wheels only met a step to
  // climb (a ray or a swept cylinder, straight down) and a car thrown
  // sideways at 70 km/h hopped onto the pavement on its four wheels. The
  // blow is given at the tyre, as the stone gives it: the engine turns it
  // into the roll. Slowly, the tyre climbs it (a jolt); a little faster,
  // two wheels lift and drop back; past ~35 km/h sideways the car goes
  // over, onto its side or its roof, and the roll goes on from there
  // (tumble(), crushTop()). The struck wheel's rim may bend or its tyre
  // burst. The same for the traffic: a car spun by a crash rolls on the
  // kerb as the player's does.
  trip(v, r, n) {
    const k = this.game.kerbs, d = v.def;
    const sp = Math.hypot(r.vel.x, r.vel.z);
    if (sp < 3 || d.bike || d.tram || !v.wheels || v.wheels.length !== 4 || !k.ready()) { r.tw = null; return; }
    // (the car's axes on the road: s to its left, f ahead)
    _v.set(1, 0, 0).applyQuaternion(r.q);
    const sx = _v.x, sz = _v.z;
    _l.set(0, 0, 1).applyQuaternion(r.q);
    const fx = _l.x, fz = _l.z;
    _v.set(0, 1, 0).applyQuaternion(r.q);
    // (already over on its side: the roll is the engine's now)
    const upright = _v.y > 0.6;
    const cur = r.tw ? r.twB || (r.twB = new Float32Array(8)) : new Float32Array(8);
    for (let i = 0; i < 4; i++) {
      const p = v.wheels[i].parent.position;
      cur[2 * i] = r.cur.x + sx * p.x + fx * p.z;
      cur[2 * i + 1] = r.cur.z + sz * p.x + fz * p.z;
    }
    const prev = r.tw;
    r.twB = prev; r.tw = cur;
    if (!prev || !upright) return;
    const vLat = r.vel.x * sx + r.vel.z * sz;
    if (Math.abs(vLat) < 2) return;
    const g = this.game, t = g.time, dt = STEP * n;
    const cd = r.tripT || (r.tripT = [-9, -9, -9, -9]);
    const w = this.world, sh = Math.hypot(sx, sz) || 1;
    for (let i = 0; i < 4; i++) {
      if (t - cd[i] < 0.6) continue;
      const c = k.crossing(prev[2 * i], prev[2 * i + 1], cur[2 * i], cur[2 * i + 1]);
      if (!c || !c.up) continue;
      // (the wheel's own sideways run, spin included, into the stone)
      const wl = ((cur[2 * i] - prev[2 * i]) * sx + (cur[2 * i + 1] - prev[2 * i + 1]) * sz) / (sh * dt);
      const vin = wl * (sx * c.nx + sz * c.nz) / sh;
      if (vin < 2) continue;
      cd[i] = t;
      // The stone stops the tyre's sideways run where it meets it, 10 cm
      // up: the impulse that brings that point of the body to rest along
      // the kerb's normal (from the body's mass and its inertia, as the
      // engine reckons them). Slowly the tyre climbs it and only part is
      // taken; a bus or an armoured van stands on tall stiff tyres that
      // ride up it.
      const bi = w.bi;
      w.tmpR.Set(c.x, 0.1, c.z);
      const pv = bi.GetPointVelocity(r.id, w.tmpR);
      const vn = pv.GetX() * c.nx + pv.GetZ() * c.nz;
      if (vn < 1.5) continue;
      const com = r.body.GetCenterOfMassPosition();
      const rx = c.x - com.GetX(), ry = 0.1 - com.GetY(), rz = c.z - com.GetZ();
      // (r × n, n level)
      w.tmpV.Set(ry * c.nz, rz * c.nx - rx * c.nz, -ry * c.nx);
      const ii = bi.GetInverseInertia(r.id).Multiply3x3(w.tmpV);
      const ix = ii.GetX(), iy = ii.GetY(), iz = ii.GetZ();
      // n · ((I⁻¹ (r × n)) × r)
      const ang = c.nx * (iy * rz - iz * ry) + c.nz * (ix * ry - iy * rx);
      const kEff = 1 / r.mass + ang;
      const f = clamp((vn - 1.5) / 3.5, 0, 1) * (d.bus || d.armored ? 0.35 : 1) * (this.tripGain ?? TRIP);
      const Ji = f * vn / kEff;
      const wx = cur[2 * i], wz = cur[2 * i + 1];
      w.tmpV.Set(-c.nx * Ji, 0, -c.nz * Ji);
      w.tmpR.Set(c.x, 0.1, c.z);
      bi.AddImpulse(r.id, w.tmpV, w.tmpR);
      bi.ActivateBody(r.id);
      // (the blow is the stone's, not a crash: the speed after it is the
      // car's new one, and the flank shove's roll damping is off)
      const lv = r.body.GetLinearVelocity();
      r.vel.set(lv.GetX(), lv.GetY(), lv.GetZ());
      r.sideT = 0;
      v.tripK = Math.max(v.tripK || 0, vn);
      v.tripAt = t;
      // The rim against the stone: bent, the tyre may burst.
      if (vin > 6.5 && v.bendWheel) {
        const b0 = v.bent ? v.bent[i] || 0 : 0;
        v.bendWheel(wx + c.nx * 0.6, wz + c.nz * 0.6, 6.5 + (vin - 6.5) * 1.4);
        if (v.bent && v.bent[i] > b0 + 0.1) v.bent[i] = b0 + 0.1;
        if (vin > 9 && rand() < 0.35 && v.burstTyre) v.burstTyre(i);
      }
      if (vin > 4 && Math.hypot(wx - g.player.x, wz - g.player.z) < 120) g.audio.crash(Math.min(14, vin * 1.1), wx, wz);
    }
  }

  // A wheel rolling over a body lying in the road (g.peds.lying: its line
  // from the head down past the feet). The tyre does not climb a ragdoll's
  // light parts by itself (they are pushed along under it): the body lifts
  // that corner as a 20 cm hump would, by the impulse that gives the point
  // an upward speed growing with the car's; the suspension and the weight
  // do the rest. The body itself is in the physics by then (bodyContacts.js
  // wakeUnder), pushed and turned by the tyre.
  overBodies(v, r, n) {
    const g = this.game, P = g.peds, S = P.lyingS, N = P.lyingN, d = v.def;
    if (d.bike || d.tram || !v.wheels || v.wheels.length !== 4) return;
    const sp = Math.hypot(r.vel.x, r.vel.z);
    if (sp < 0.8) return;
    const R = v.halfL + 2.2, cx = r.cur.x, cz = r.cur.z;
    let any = false;
    for (let k = 0; k < N; k++) if (Math.abs((S[4 * k] + S[4 * k + 2]) / 2 - cx) < R && Math.abs((S[4 * k + 1] + S[4 * k + 3]) / 2 - cz) < R) { any = true; break; }
    if (!any) return;
    const t = g.time, cd = r.bodyT || (r.bodyT = [-9, -9, -9, -9]);
    const w = this.world, bi = w.bi;
    const pw = r.bodyW || (r.bodyW = new Float64Array(8).fill(NaN));
    for (let i = 0; i < 4; i++) {
      _v.copy(v.wheels[i].parent.position).applyQuaternion(r.q).add(r.cur);
      const wx = _v.x, wy = _v.y, wz = _v.z;
      // (where the wheel was at the last look: the stretch it rolled since)
      const px = Number.isNaN(pw[2 * i]) ? wx : pw[2 * i], pz = Number.isNaN(pw[2 * i]) ? wz : pw[2 * i + 1];
      pw[2 * i] = wx; pw[2 * i + 1] = wz;
      if (t - cd[i] < 0.4) continue;
      let hit = -1;
      for (let k = 0; k < N && hit < 0; k++) {
        const ax = S[4 * k], az = S[4 * k + 1], bx = S[4 * k + 2], bz = S[4 * k + 3];
        if (Math.max(wx, px) < Math.min(ax, bx) - 0.35 || Math.min(wx, px) > Math.max(ax, bx) + 0.35 || Math.max(wz, pz) < Math.min(az, bz) - 0.35 || Math.min(wz, pz) > Math.max(az, bz) + 0.35) continue;
        const ex = bx - ax, ez = bz - az, e2 = ex * ex + ez * ez || 1e-6;
        for (let j = 0; j <= 2 && hit < 0; j++) {
          const qx = px + (wx - px) * j / 2, qz = pz + (wz - pz) * j / 2;
          const u = clamp(((qx - ax) * ex + (qz - az) * ez) / e2, 0, 1);
          const dx = qx - ax - ex * u, dz = qz - az - ez * u;
          if (dx * dx + dz * dz < 0.32 * 0.32) hit = k;
        }
      }
      if (hit < 0) continue;
      cd[i] = t;
      const com = r.body.GetCenterOfMassPosition();
      const rx = wx - com.GetX(), rz = wz - com.GetZ();
      // n up: r × n = (−rz, 0, rx); n · ((I⁻¹ (r × n)) × r)
      w.tmpV.Set(-rz, 0, rx);
      const ii = bi.GetInverseInertia(r.id).Multiply3x3(w.tmpV);
      const kEff = 1 / r.mass + (ii.GetZ() * rx - ii.GetX() * rz);
      const dv = clamp(0.27 * sp, 0.7, 2.3) * (d.bus || d.armored ? 0.5 : 1);
      w.tmpV.Set(0, dv / kEff, 0);
      w.tmpR.Set(wx, wy, wz);
      bi.AddImpulse(r.id, w.tmpV, w.tmpR);
      bi.ActivateBody(r.id);
      // (the bump is the body's, not a crash)
      const lv = r.body.GetLinearVelocity();
      r.vel.set(lv.GetX(), lv.GetY(), lv.GetZ());
      v.bodyBumpAt = t; v.bodyBumps = (v.bodyBumps || 0) + 1;
      const who = P.lyingP[hit];
      if (Math.hypot(wx - g.player.x, wz - g.player.z) < 90) {
        g.audio.impact('flesh', wx, wz, clamp(sp / 10, 0.35, 0.9));
        if (who && !who.bloodRun && sp > 4 && g.effects.blood) { who.bloodRun = true; g.effects.blood(_v.set(wx, 0.2, wz)); }
      }
    }
  }

  // Interpolated pose for this frame (alpha: how far into the next step).
  apply(alpha, n) {
    for (const [v, r] of this.props) {
      if (!r.moved) continue;
      if (n > 0) r.moved--;
      v.x = r.cur.x; v.y = r.cur.y; v.z = r.cur.z;
      v.q.copy(r.q);
      _v.set(0, 0, 1).applyQuaternion(r.q);
      v.heading = Math.atan2(_v.x, _v.z);
      v.vx = r.vel.x; v.vz = r.vel.z;
      r.seen.x = v.x; r.seen.z = v.z; r.seen.h = v.heading; r.seen.vx = v.vx; r.seen.vz = v.vz;
    }
    for (const [v, r] of this.cars) {
      const k = n > 0 ? (1 - alpha) / n : 0;
      _v.copy(r.cur).lerp(r.prev, k);
      v.x = _v.x; v.y = _v.y; v.z = _v.z;
      v.q.copy(r.q).slerp(r.prevQ, k);
      _v.set(0, 0, 1).applyQuaternion(v.q);
      if (Math.abs(_v.x) + Math.abs(_v.z) > 0.05) v.heading = Math.atan2(_v.x, _v.z);
      v.vx = r.vel.x; v.vz = r.vel.z;
      v.steerAngle = (r.wheels[0].steer + r.wheels[1].steer) / 2; // (+ to the left, as in the game)
      // Lying on its side or its roof.
      _v.set(0, 1, 0).applyQuaternion(v.q);
      v.upY = _v.y;
      r.seen.x = v.x; r.seen.z = v.z; r.seen.h = v.heading; r.seen.vx = v.vx; r.seen.vz = v.vz;
    }
  }

  // A blow: dents where it struck, damage, a shake, and the pair handler
  // when another car was in it.
  impact(v, r, k, dvx, dvz, dvy = 0) {
    const g = this.game;
    v.blowStep = this.stepN;
    v.blowBy = null;
    const l = Math.hypot(dvx, dvz) || 1;
    // The push points away from what was hit.
    const hx = v.x - (dvx / l) * (v.radius + 0.3), hz = v.z - (dvz / l) * (v.radius + 0.3);
    v.hitAt = { x: hx, z: hz };
    if (k > (v.joltImpact || 0)) v.joltDv = { x: dvx, z: dvz };
    v.joltImpact = Math.max(v.joltImpact || 0, k);
    v.bump = Math.min(1.2, k * 0.08);
    // (a shove on a flank, short of a blow hard enough to roll a car over:
    // the tyres slide, post() bleeds off the roll)
    const lat = Math.abs(dvx * Math.cos(v.heading) - dvz * Math.sin(v.heading));
    if (lat > 2.5 && lat > 0.6 * l && k < 14 && !v.def.bike && (v.upY ?? 1) > 0.8 && Math.abs(r.body.GetLinearVelocity().GetY()) < 1.2) r.sideT = 0.8;
    if (k > 3.5) v.dent(hx, hz, k);
    // Wrapped round a post or a trunk (Vehicle.crushSide): the trunk sits in
    // the fold, the car can no longer slide along it.
    const sh = v.sideHit;
    let pinned = false;
    if (sh && !sh.seen) {
      sh.seen = true;
      if (sh.kind === 'post' && sh.D > 0.3) {
        const w = this.world;
        w.tmpV.Set(0, r.body.GetLinearVelocity().GetY(), 0);
        w.bi.SetLinearVelocity(r.id, w.tmpV);
        const av = r.body.GetAngularVelocity();
        w.tmpV.Set(av.GetX() * 0.3, av.GetY() * 0.15, av.GetZ() * 0.3);
        w.bi.SetAngularVelocity(r.id, w.tmpV);
        pinned = true;
      }
    }
    if (k > 7) {
      // A hard knock on a front corner bends the steering: the car pulls
      // towards that side until it is repaired.
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const along = (hx - v.x) * fx + (hz - v.z) * fz, lat = (hx - v.x) * fz - (hz - v.z) * fx;
      if (along > v.halfL * 0.3 && Math.abs(lat) > 0.2) v.align = Math.max(-0.08, Math.min(0.08, (v.align || 0) + Math.sign(lat) * Math.min(0.05, (k - 7) * 0.01)));
    }
    if (k > 6.5 && v.wheels.length === 4 && !v.def.bike) {
      const bi = v.bendWheel(hx, hz, k);
      if (k > 12) this.tear(v, bi, k, dvx, dvz);
    }
    let other = null, best = 1e9;
    for (const o of this.cars.keys()) {
      if (o === v) continue;
      const d = Math.hypot(o.x - hx, o.z - hz) - o.radius;
      if (d < 1.2 && d < best) { best = d; other = o; }
    }
    let damped = pinned;
    if (other) {
      if (other.lastPairT === g.time && other.lastPair === v) return false; // (counted once per pair)
      v.lastPair = other; v.lastPairT = g.time;
      other.blowStep = this.stepN;
      v.blowBy = other; other.blowBy = v;
      g.onCarImpact(v, other, k);
    } else {
      // A shop window where it struck goes (systems/shotGlass.js).
      if (g.shotGlass) g.shotGlass.ram(v, k);
      // A car is no rubber ball: against a wall the crumple zone takes the
      // blow, and it hardly bounces back (the engine's contact gives back a
      // tenth of the speed and more; a crash test, a few km/h at most).
      if (k > 8) {
        const w = this.world, lv = r.body.GetLinearVelocity();
        const nx = dvx / l, nz = dvz / l, vn = lv.GetX() * nx + lv.GetZ() * nz;
        if (vn > 0.3) {
          const cut = vn * (1 - clamp(0.6 - (k - 8) * 0.03, 0.25, 0.6));
          w.tmpV.Set(lv.GetX() - nx * cut, lv.GetY(), lv.GetZ() - nz * cut);
          w.bi.SetLinearVelocity(r.id, w.tmpV);
          damped = true;
        }
      }
      // Nor does a wall throw a car up it. The engine's contact can: the
      // wall met on the bonnet's sloping edge, the car already nose up off
      // a kerb (a kerb taken square at 70 km/h lifts it), and its push was
      // upwards: the car went up the wall and stood on its tail. What the
      // wall gives back is along the ground; the climb and the pitch it
      // added are taken off. (Only for a stop along the ground: a car thrown
      // up and over, its blow mostly upwards or a shove under 6 m/s, keeps
      // its flight.)
      if (this.noClimb !== false && l > 6 && dvy < 0.5 * l) {
        const w = this.world, lv = r.body.GetLinearVelocity(), lvy = lv.GetY(), keep = Math.max(0, r.vel.y);
        if (lvy > keep + 0.3) {
          w.tmpV.Set(lv.GetX(), keep, lv.GetZ());
          w.bi.SetLinearVelocity(r.id, w.tmpV);
          damped = true;
        }
        if (r.w) {
          _v.set(1, 0, 0).applyQuaternion(r.q);
          const av = r.body.GetAngularVelocity(), ax = av.GetX(), ay = av.GetY(), az = av.GetZ();
          const p1 = ax * _v.x + ay * _v.y + az * _v.z, p0 = r.w.x * _v.x + r.w.y * _v.y + r.w.z * _v.z;
          if (Math.abs(p1) > Math.abs(p0) + 0.4) {
            const dp = p1 - p0;
            w.tmpV.Set(ax - _v.x * dp, ay - _v.y * dp, az - _v.z * dp);
            w.bi.SetAngularVelocity(r.id, w.tmpV);
          }
        }
      }
      if (v !== g.player.vehicle && k > 4) {
        v.damage((k - 4) * 18);
        // Head first into a wall or a tree: the driver may go through the
        // windscreen (r.vel: the speed before the blow).
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
        if (k > 16 && -(dvx * fx + dvz * fz) > 0.6 * l) g.ejectDriver(v, k, r.vel.x, r.vel.z);
      }
    }
    return damped;
  }

  // A blow on the top of the car: the roof landing on the road in a roll,
  // a top corner (the roof rail) struck as it goes over, or something
  // coming down onto it. The engine only gives the change of velocity; in
  // the car's own frame it points away from what was struck, which tells
  // the roof (and its side) from a flank, an end or the floor. Returns
  // false where impact() should deal with it as usual (an end or a flank
  // struck on a car on its wheels, a landing on the wheels).
  tumble(v, r, k, dvx, dvy, dvz) {
    const d = v.def;
    if (d.bike || d.bus || d.tram || d.armored) return false;
    _q.copy(r.q).invert();
    _l.set(dvx, dvy, dvz).applyQuaternion(_q);
    const l = _l.length() || 1;
    // (struck from: the opposite of the push)
    const sx = -_l.x / l, sy = -_l.y / l, sz = -_l.z / l;
    _v.set(0, 1, 0).applyQuaternion(r.q);
    const up = _v.y;
    // (on its wheels, only a blow from straight above is the roof's)
    if (up > 0.55 ? sy < 0.7 : sy < 0.3 && (Math.abs(sx) < 0.55 || Math.abs(sz) > Math.abs(sx))) return false;
    const g = this.game;
    v.rolled = true;
    v.joltImpact = Math.max(v.joltImpact || 0, k);
    // (no push forwards or back: nobody goes through the windscreen for a
    // roll, the cabin turns with him)
    v.joltDv = { x: 0, z: 0 };
    v.bump = Math.min(1.2, k * 0.08);
    // (the roof takes the car's weight and its slide along the road too:
    // the faster it went over, the harder the roof is ground down)
    const p = v.crushTop(k + (up < 0.3 ? 0.1 * Math.hypot(r.vel.x, r.vel.z) : 0), sx, Math.max(0, sy));
    if (p) {
      // (the metal and the glass on the road, thrown off away from the car)
      const ox = p.x - v.x, oz = p.z - v.z, ol = Math.hypot(ox, oz) || 1;
      if (k > 5 && DENTS.on) DENTS.on(v, p.x, p.y, p.z, ox / ol, oz / ol, k, v.screenBroken, 0);
    }
    if (v !== g.player.vehicle && k > 4) v.damage((k - 4) * 12);
    else if (v === g.player.vehicle && k > 6 && g.player.hurt) g.player.hurt((k - 6) * 1.2);
    if (v !== g.player.vehicle && k > 4 && Math.hypot(v.x - g.player.x, v.z - g.player.z) < 120) g.audio.crash(k * 0.8, v.x, v.z);
    return true;
  }

  // A violent blow on a corner tears its wheel off: the suspension arm or
  // the hub gives (a kerb or a post taken sideways, a wall or a car met
  // with one corner). Which wheels took it: what stands just past each
  // wheel on the struck face (the grid's walls and posts, another car).
  // One wheel alone in the way takes all of it; a wall square on spreads
  // it over the axle, and the crumple zone takes most. A wheel already
  // bent goes more easily.
  tear(v, bi, k, dvx, dvz) {
    const d = v.def;
    if (d.bus || d.armored || d.garbage || d.tram || d.bike) return;
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    // (the blow's direction in the car's frame, +x left, +z ahead: from
    // where it was struck)
    const l = Math.hypot(dvx, dvz) || 1;
    const ax = -(dvx * c - dvz * s) / l, az = -(dvx * s + dvz * c) / l;
    const side = Math.abs(ax) > Math.abs(az);
    const g = this.game, gr = g.grid;
    const hit = [];
    for (let i = 0; i < 4; i++) {
      const p = v.wheels[i].parent.position;
      // (only the wheels on the struck face)
      if (side ? Math.sign(p.x) !== Math.sign(ax) : Math.sign(p.z) !== Math.sign(az)) continue;
      for (const e of [0.25, 0.6, 1.0]) {
        const lx = side ? Math.sign(ax) * (v.halfW + e) : p.x, lz = side ? p.z : Math.sign(az) * (v.halfL + e);
        const wx = v.x + lx * c + lz * s, wz = v.z - lx * s + lz * c;
        let blocked = gr.blocked(wx, wz);
        if (!blocked) for (const o of this.cars.keys()) if (o !== v && o.contains(wx, wz, 0.1)) { blocked = true; break; }
        if (blocked) { hit.push(i); break; }
      }
    }
    // (nothing found where it struck: the wheel the blow bent, little chance)
    const n = hit.length;
    const pool = n ? hit : bi >= 0 ? [bi] : [];
    if (!pool.length) return;
    const i = pool[n > 1 ? Math.floor(rand() * n) : 0];
    const was = bi === i ? v.bentWas || 0 : v.bent ? v.bent[i] : 0;
    const p = clamp((k - 13) / 9, 0, 0.9) * (n === 1 ? 1 : n ? 0.4 : 0.3) + (was >= 0.2 ? 0.25 : 0);
    if (rand() >= p) return;
    // (it leaves with the car's speed after the blow, not before)
    const lv = v.dyn && v.dyn.body ? v.dyn.body.GetLinearVelocity() : null;
    v.tearVel = lv ? { x: lv.GetX(), z: lv.GetZ(), ax: -ax, az: -az } : null;
    v.loseWheel(i, Math.min(9, k * 0.35));
    v.tearVel = null;
  }

  // Impulse on a simulated car (blasts): (ix, iy, iz) in N·s at a world point.
  push(v, ix, iy, iz, px, py, pz) {
    const r = this.cars.get(v) || this.props.get(v);
    if (!r) return false;
    const w = this.world;
    w.tmpV.Set(ix, iy, iz);
    w.tmpR.Set(px, py, pz);
    w.bi.AddImpulse(r.id, w.tmpV, w.tmpR);
    w.bi.ActivateBody(r.id);
    return true;
  }

  // Roll a car lying on its side or roof back onto its wheels (the player
  // rocks it with the steering keys, as in the big open-world games).
  rock(v, dir) {
    const r = this.cars.get(v);
    if (!r) return;
    const w = this.world;
    _v.set(0, 0, 1).applyQuaternion(v.q);
    const t = r.mass * 2.8 * dir;
    w.tmpV.Set(_v.x * t, 0, _v.z * t);
    w.bi.AddAngularImpulse(r.id, w.tmpV);
    w.tmpV.Set(0, r.mass * 1.2, 0);
    w.bi.AddImpulse(r.id, w.tmpV);
    w.bi.ActivateBody(r.id);
  }

  // Wet roads: the ground holds less.
  weather() {
    const f = 0.9 * (1 - 0.28 * WEATHER.wet);
    if (Math.abs(f - (this.groundF || 0)) > 0.01 && this.world.groundId) {
      this.groundF = f;
      this.world.bi.SetFriction(this.world.groundId, f);
    }
  }

  clear() {
    for (const v of [...this.cars.keys()]) this.demote(v);
    for (const v of [...this.props.keys()]) this.dropProp(v);
  }
}
