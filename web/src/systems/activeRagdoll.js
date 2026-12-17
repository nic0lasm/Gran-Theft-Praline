// Active ragdolls: when a person is shot down, thrown by a blast or hit by a
// car, the body becomes eleven rigid parts (pelvis, chest, head, upper arms,
// forearms, thighs, shins) held by limited joints - a lower back that bends a
// little, shoulders and hips with cones, elbows and knees that only fold
// one way - simulated by Jolt (physics.js) against the ground, the walls and
// the cars.
//
// "Active": the joints have motors. A person still conscious fights the
// fall (in the spirit of GTA's Euphoria): arms thrown out towards where the
// body is falling to catch it, chin tucked when falling backwards, knees
// bent; once down, a wounded person curls up and writhes before getting up
// (getup.js). The dying keep some tone for a moment and then go limp, with
// a little joint friction so the body settles heavily instead of flopping.
//
// Each frame the parts are turned back into the procedural rig's joints
// (humanoid.js), which the realistic avatar copies as usual.

import * as THREE from 'three';
import { J, L_MOVING, L_WET } from './physics.js';
import { WATER_Y } from '../world/riverScene.js';

// Jolt skeleton: joint i is the rig joint NAMES[i]; parents in Jolt's order.
const NAMES = ['hips', 'torso', 'head', 'armL', 'elbowL', 'armR', 'elbowR', 'legL', 'kneeL', 'legR', 'kneeR'];
const PARENT = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 0, 9];
const PEL = 0, CHE = 1, HEA = 2, UAL = 3, FAL = 4, UAR = 5, FAR = 6, THL = 7, SHL = 8, THR = 9, SHR = 10;
// Rig parents (the rig hangs arms and head from the hips, not the chest).
const RIGPAR = [-1, 0, 0, 0, 3, 0, 5, 0, 7, 0, 9];
// Motor strength (N·m at full tone) per joint.
const TORQUE = [0, 220, 40, 60, 30, 60, 30, 200, 120, 200, 120];

const settingsCache = new Map(), KEEP = 24;
let groupId = 0;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _qi = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _e = new THREE.Euler();

// Joint pivots in the rig's standing pose (model space, scale s).
function pivots(h, s) {
  const hy = 0.95;
  const P = [
    [0, hy, 0], [0, hy + 0.12, 0], [0, hy + 0.61, 0],
    [h.armL.position.x, hy + h.armL.position.y, 0], [h.armL.position.x, hy + h.armL.position.y + h.elbowL.position.y, 0],
    [h.armR.position.x, hy + h.armR.position.y, 0], [h.armR.position.x, hy + h.armR.position.y + h.elbowR.position.y, 0],
    [h.legL.position.x, hy + h.legL.position.y, 0], [h.legL.position.x, hy + h.legL.position.y + h.kneeL.position.y, 0],
    [h.legR.position.x, hy + h.legR.position.y, 0], [h.legR.position.x, hy + h.legR.position.y + h.kneeR.position.y, 0],
  ];
  return P.map((p) => p.map((c) => c * s));
}

function buildSettings(P, s) {
  const Jl = J();
  const v3 = (x, y, z) => new Jl.Vec3(x, y, z);
  const rs = new Jl.RagdollSettings();
  const sk = new Jl.Skeleton();
  NAMES.forEach((n, i) => sk.AddJoint(new Jl.JPHString(n, n.length), PARENT[i]));
  rs.mSkeleton = sk;
  const q0 = Jl.Quat.prototype.sIdentity();
  const off = (y, shape) => new Jl.RotatedTranslatedShapeSettings(v3(0, y * s, 0), q0, shape);
  const cap = (len, r) => new Jl.CapsuleShapeSettings(Math.max(0.01, (len * s) / 2 - r * s), r * s);
  const shapes = [
    off(0, new Jl.BoxShapeSettings(v3(0.14 * s, 0.09 * s, 0.1 * s), 0.03 * s)),
    off(0.22, new Jl.BoxShapeSettings(v3(0.125 * s, 0.2 * s, 0.1 * s), 0.04 * s)),
    off(0.11, new Jl.SphereShapeSettings(0.1 * s)),
    off(-0.135, cap(0.27, 0.045)), off(-0.155, cap(0.31, 0.04)),
    off(-0.135, cap(0.27, 0.045)), off(-0.155, cap(0.31, 0.04)),
    off(-0.215, cap(0.43, 0.07)), off(-0.225, cap(0.47, 0.055)),
    off(-0.215, cap(0.43, 0.07)), off(-0.225, cap(0.47, 0.055)),
  ];
  const parts = rs.mParts;
  parts.resize(NAMES.length);
  const W = Jl.EConstraintSpace_WorldSpace;
  const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  for (let i = 0; i < NAMES.length; i++) {
    const part = parts.at(i);
    part.SetShape(shapes[i].Create().Get());
    part.mPosition = new Jl.RVec3(P[i][0], P[i][1], P[i][2]);
    part.mRotation = q0;
    part.mMotionType = Jl.EMotionType_Dynamic;
    part.mObjectLayer = L_MOVING;
    part.mMotionQuality = Jl.EMotionQuality_LinearCast;
    part.mFriction = 0.75;
    part.mRestitution = 0.05;
    part.mLinearDamping = 0.08;
    part.mAngularDamping = 0.5;
    part.mMaxAngularVelocity = 30;
    if (i === 0) continue;
    const pv = V(P[i]);
    const rv = (x) => new Jl.RVec3(x.x, x.y, x.z), vv = (x) => new Jl.Vec3(x.x, x.y, x.z);
    if (i === FAL || i === FAR || i === SHL || i === SHR) {
      // Elbows and knees: hinges about the side axis.
      const c = new Jl.HingeConstraintSettings();
      c.mSpace = W;
      c.mPoint1 = rv(pv); c.mPoint2 = rv(pv);
      c.mHingeAxis1 = v3(1, 0, 0); c.mHingeAxis2 = v3(1, 0, 0);
      c.mNormalAxis1 = v3(0, -1, 0); c.mNormalAxis2 = v3(0, -1, 0);
      const knee = i === SHL || i === SHR;
      // Rig: elbows fold with a negative x rotation, knees with a positive one.
      c.mLimitsMin = knee ? -0.02 : -2.5;
      c.mLimitsMax = knee ? 2.5 : 0.02;
      c.mMaxFrictionTorque = 1.5;
      const ms = c.mMotorSettings;
      ms.mSpringSettings.mFrequency = 7; ms.mSpringSettings.mDamping = 1;
      part.mToParent = c;
      continue;
    }
    // Ball joints: a cone of swing around a direction proper to each joint,
    // a limited twist about the limb.
    let center, limb, cone, plane, twist;
    if (i === CHE) { center = V([0, 1, 0.25]); limb = V([0, 1, 0]); cone = 0.55; plane = 0.4; twist = 0.4; }
    else if (i === HEA) { center = V([0, 1, 0.2]); limb = V([0, 1, 0]); cone = 0.7; plane = 0.55; twist = 0.9; }
    else if (i === UAL || i === UAR) {
      const sd = Math.sign(P[i][0]) || 1;
      center = V([sd * 0.45, -0.5, 0.75]); limb = V([0, -1, 0]); cone = 1.35; plane = 1.35; twist = 0.9;
    } else {
      const sd = Math.sign(P[i][0]) || 1;
      center = V([sd * 0.22, -0.72, 0.6]); limb = V([0, -1, 0]); cone = 1.05; plane = 0.8; twist = 0.5;
    }
    center.normalize();
    const pl1 = new THREE.Vector3().crossVectors(center, new THREE.Vector3(1, 0, 0));
    if (pl1.lengthSq() < 1e-4) pl1.crossVectors(center, new THREE.Vector3(0, 0, 1));
    pl1.normalize();
    // Body 2's axes: the cone centre and its plane axis carried onto the
    // limb, so that the standing pose has no twist.
    const rq = new THREE.Quaternion().setFromUnitVectors(center, limb);
    const pl2 = pl1.clone().applyQuaternion(rq);
    const c = new Jl.SwingTwistConstraintSettings();
    c.mSpace = W;
    c.mPosition1 = rv(pv); c.mPosition2 = rv(pv);
    c.mTwistAxis1 = vv(center); c.mTwistAxis2 = vv(limb);
    c.mPlaneAxis1 = vv(pl1); c.mPlaneAxis2 = vv(pl2);
    c.mNormalHalfConeAngle = cone; c.mPlaneHalfConeAngle = plane;
    c.mTwistMinAngle = -twist; c.mTwistMaxAngle = twist;
    c.mMaxFrictionTorque = 2;
    for (const ms of [c.mSwingMotorSettings, c.mTwistMotorSettings]) { ms.mSpringSettings.mFrequency = 7; ms.mSpringSettings.mDamping = 1; }
    part.mToParent = c;
  }
  rs.Stabilize();
  rs.DisableParentChildCollisions();
  rs.CalculateBodyIndexToConstraintIndex();
  rs.CalculateConstraintIndexToBodyIdxPair();
  return rs;
}

// Body poses for the motors, as rig joint rotations (x, z) - the same
// conventions as Humanoid.animate.
const POSES = {
  // Falling forwards: arms out ahead and down to take the impact.
  braceF: { torso: [0.15, 0], head: [-0.35, 0], armL: [-1.25, 0.3], elbowL: [-0.35, 0], armR: [-1.25, -0.3], elbowR: [-0.35, 0], legL: [-0.25, 0], kneeL: [0.45, 0], legR: [-0.1, 0], kneeR: [0.3, 0] },
  // Falling backwards: hands behind to catch, chin on the chest.
  braceB: { torso: [0.35, 0], head: [0.5, 0], armL: [0.55, 0.45], elbowL: [-0.25, 0], armR: [0.55, -0.45], elbowR: [-0.25, 0], legL: [-0.55, 0], kneeL: [0.7, 0], legR: [-0.35, 0], kneeR: [0.5, 0] },
  // Down and hurting: knees drawn up, arms round the belly.
  curl: { torso: [0.45, 0], head: [0.45, 0], armL: [-0.75, 0.15], elbowL: [-1.9, 0], armR: [-0.7, -0.15], elbowR: [-1.9, 0], legL: [-1.05, 0.05], kneeL: [1.6, 0], legR: [-0.8, -0.05], kneeR: [1.35, 0] },
  // Neutral tone (dying).
  // Current through the body: every muscle locked, fists to the chest, legs straight.
  stiff: { torso: [-0.15, 0], head: [-0.35, 0], armL: [-0.2, 0.12], elbowL: [-2.4, 0], armR: [-0.2, -0.12], elbowR: [-2.4, 0], legL: [0.05, 0.08], kneeL: [0.05, 0], legR: [0.05, -0.08], kneeR: [0.05, 0] },
  slack: { torso: [0.05, 0], head: [0.1, 0], armL: [-0.15, 0.1], elbowL: [-0.4, 0], armR: [-0.15, -0.1], elbowR: [-0.4, 0], legL: [-0.15, 0], kneeL: [0.25, 0], legR: [-0.1, 0], kneeR: [0.2, 0] },
};

export class ActiveRagdoll {
  // world: BodyWorld; h: humanoid; v: velocity {x, y, z}; spin: rad/s about a
  // horizontal axis across v; opts: { alive, from: {x, z} hit direction }.
  constructor(world, h, v = { x: 0, y: 0, z: 0 }, spin = 0, ground = 0, opts = {}) {
    const Jl = J();
    this.world = world;
    this.h = h;
    this.ground = ground;
    this.alive = !!opts.alive;
    this.t = 0;
    this.still = 0;
    this.asleep = false;
    h.root.updateMatrixWorld(true);
    const s = h.root.scale.x;
    this.s = s;
    const P = pivots(h, 1);
    const key = s.toFixed(2) + ':' + P[3][0].toFixed(3) + ':' + P[7][0].toFixed(3);
    // Jolt counts references to the settings: each ragdoll holds them, and
    // the last one let go frees them. A cached entry keeps one ragdoll of
    // its own (never in the world) so that the next body built from them
    // does not read freed memory (the engine died of it). The least used
    // entries go beyond KEEP.
    let ent = settingsCache.get(key);
    if (ent) settingsCache.delete(key);
    else {
      const built = buildSettings(pivots(h, s), s);
      ent = { rs: built, keep: built.CreateRagdoll(0, 0, world.system) };
      if (settingsCache.size >= KEEP) {
        const [k0, e0] = settingsCache.entries().next().value;
        settingsCache.delete(k0);
        Jl.destroy(e0.keep);
      }
    }
    settingsCache.set(key, ent);
    const rs = ent.rs;
    this.rag = rs.CreateRagdoll(++groupId, 0, world.system);
    this.bi = world.bi;
    // Start from the pose the rig has now.
    this.pose = new Jl.SkeletonPose();
    this.pose.SetSkeleton(rs.mSkeleton);
    this.restP = pivots(h, s);
    this.fromRig(this.pose);
    this.rag.SetPose(this.pose);
    this.rag.AddToPhysicsSystem(Jl.EActivation_Activate);
    this.ids = [];
    for (let i = 0; i < NAMES.length; i++) this.ids.push(new Jl.BodyID(this.rag.GetBodyID(i).GetIndexAndSequenceNumber()));
    this.cons = [];
    for (let i = 0; i < this.rag.GetConstraintCount(); i++) {
      const c = this.rag.GetConstraint(i);
      const hinge = c.GetSubType() === Jl.EConstraintSubType_Hinge;
      this.cons.push({ hinge, c: hinge ? Jl.castObject(c, Jl.HingeConstraint) : Jl.castObject(c, Jl.SwingTwistConstraint) });
    }
    // Velocities: the body's own, plus the spin.
    try { this.kick(v, spin, true); } catch (e) { this.dispose(); throw e; }
    this.target = new Jl.SkeletonPose();
    this.target.SetSkeleton(rs.mSkeleton);
    this.tone = this.alive ? 1 : 0.7;
    this.motorsOn = false;
    world.users.add(this);
    this.rig = { q: NAMES.map(() => new THREE.Quaternion()) };
    this.read();
  }

  get physical() { return true; }
  get x() { return this.pp ? this.pp.x : this.h.root.position.x; }
  get z() { return this.pp ? this.pp.z : this.h.root.position.z; }

  // Rig → Jolt pose (model space = world, root offset zero).
  fromRig(pose) {
    const Jl = J(), h = this.h;
    const W = NAMES.map((n) => h[n].getWorldQuaternion(new THREE.Quaternion()));
    const Pw = NAMES.map((n, i) => {
      // The chest pivots 12 cm above the hips, the neck at the top of the chest.
      if (i === CHE) return h.torso.localToWorld(new THREE.Vector3(0, 0.12, 0));
      if (i === HEA) return h.hips.localToWorld(new THREE.Vector3(0, 0.61, 0));
      return h[n].getWorldPosition(new THREE.Vector3());
    });
    // Body frames: the rig's joint frames without the root scale.
    // (Jolt values made here are copied in, then freed.)
    const o = new Jl.RVec3(0, 0, 0), tv = new Jl.Vec3(0, 0, 0), tq = new Jl.Quat(0, 0, 0, 1);
    pose.SetRootOffset(o);
    for (let i = 0; i < NAMES.length; i++) {
      const js = pose.GetJoint(i);
      const p = PARENT[i];
      if (p < 0) {
        tv.Set(Pw[i].x, Pw[i].y, Pw[i].z);
        tq.Set(W[i].x, W[i].y, W[i].z, W[i].w);
      } else {
        _qi.copy(W[p]).invert();
        _v.subVectors(Pw[i], Pw[p]).applyQuaternion(_qi);
        _q.copy(_qi).multiply(W[i]);
        tv.Set(_v.x, _v.y, _v.z);
        tq.Set(_q.x, _q.y, _q.z, _q.w);
      }
      js.mTranslation = tv;
      js.mRotation = tq;
    }
    Jl.destroy(o); Jl.destroy(tv); Jl.destroy(tq);
    pose.CalculateJointMatrices();
  }

  // A push (car, blast, bullet) on the whole body, with a spin.
  kick(v, spin = 0, initial = false) {
    if (!this.rag) return;
    const Jl = J(), bi = this.bi;
    this.asleep = false; this.still = 0;
    const sp = Math.hypot(v.x, v.z);
    const ax = sp > 0.1 ? _v2.set(v.z / sp, 0, -v.x / sp) : _v2.set(1, 0, 0);
    const c = this.centre(_v);
    const lv = new Jl.Vec3(0, 0, 0), av = new Jl.Vec3(ax.x * spin, 0, ax.z * spin);
    for (let i = 0; i < this.ids.length; i++) {
      const id = this.ids[i];
      const p = bi.GetPosition(id);
      const rx = p.GetX() - c.x, ry = p.GetY() - c.y, rz = p.GetZ() - c.z;
      // w × r
      const wx = av.GetY() * rz - av.GetZ() * ry, wy = av.GetZ() * rx - av.GetX() * rz, wz = av.GetX() * ry - av.GetY() * rx;
      const old = initial ? null : bi.GetLinearVelocity(id);
      lv.Set(v.x + wx + (old ? old.GetX() : 0), v.y + wy + (old ? old.GetY() : 0), v.z + wz + (old ? old.GetZ() : 0));
      bi.SetLinearAndAngularVelocity(id, lv, av);
      bi.ActivateBody(id);
    }
    Jl.destroy(lv); Jl.destroy(av);
  }

  // Struck by a car moving at (vx, vz): the legs are swept at its speed, the
  // hips a little less, the upper body lags and comes down on the bonnet.
  struck(vx, vz) {
    if (!this.rag) return;
    const Jl = J(), bi = this.bi, sp = Math.hypot(vx, vz);
    const share = [0.75, 0.6, 0.5, 0.55, 0.5, 0.55, 0.5, 0.85, 0.9, 0.85, 0.9];
    const lift = [0.22, 0.2, 0.18, 0.2, 0.2, 0.2, 0.2, 0.2, 0.12, 0.2, 0.12];
    const lv = new Jl.Vec3(0, 0, 0);
    for (let i = 0; i < this.ids.length; i++) {
      lv.Set(vx * share[i], Math.min(2.6, sp * lift[i]), vz * share[i]);
      bi.SetLinearVelocity(this.ids[i], lv);
      bi.ActivateBody(this.ids[i]);
    }
    Jl.destroy(lv);
    this.asleep = false; this.still = 0;
  }

  // A blow on one part (a bullet): impulse at that part.
  hit(part, ix, iy, iz) {
    if (!this.rag) return;
    const Jl = J();
    const id = this.ids[part] ?? this.ids[CHE];
    const imp = new Jl.Vec3(ix, iy, iz);
    this.bi.AddImpulse(id, imp);
    Jl.destroy(imp);
    this.bi.ActivateBody(id);
    this.asleep = false; this.still = 0;
  }

  // Part of its momentum handed on (it knocked someone over): every part's
  // speed scaled by k, the spins kept.
  slowBy(k) {
    if (!this.rag) return;
    const Jl = J(), bi = this.bi, lv = new Jl.Vec3(0, 0, 0);
    for (const id of this.ids) {
      const o = bi.GetLinearVelocity(id);
      lv.Set(o.GetX() * k, o.GetY(), o.GetZ() * k);
      bi.SetLinearVelocity(id, lv);
    }
    Jl.destroy(lv);
    if (this.vel) { this.vel.x *= k; this.vel.z *= k; }
  }

  // Dragged by the forearms towards a point (hands at x, y, z, across the
  // heading): their bodies are steered there, the rest follows by the joints.
  pull(x, y, z, heading, vx, vz) {
    if (!this.rag) return;
    const Jl = J(), bi = this.bi;
    this.held = true; this.asleep = false; this.posed = false;
    const sx = Math.cos(heading), sz = -Math.sin(heading);
    const lv = new Jl.Vec3(0, 0, 0);
    for (const [i, side, k] of [[FAL, 1, 1], [FAR, -1, 1], [CHE, 0, 0.35]]) {
      const id = this.ids[i];
      const p = bi.GetPosition(id);
      const tx = x + sx * 0.17 * side, ty = i === CHE ? y - 0.15 : y, tz = z + sz * 0.17 * side;
      let ux = (tx - p.GetX()) * 9 * k + vx, uy = (ty - p.GetY()) * 9 * k, uz = (tz - p.GetZ()) * 9 * k + vz;
      const m = Math.hypot(ux, uy, uz);
      if (m > 5) { ux *= 5 / m; uy *= 5 / m; uz *= 5 / m; }
      if (i === CHE) { const o = bi.GetLinearVelocity(id); ux = o.GetX() * 0.5 + ux * 0.5; uy = o.GetY() * 0.5 + uy * 0.5; uz = o.GetZ() * 0.5 + uz * 0.5; }
      lv.Set(ux, uy, uz);
      bi.SetLinearVelocity(id, lv);
      bi.ActivateBody(id);
    }
    Jl.destroy(lv);
    this.still = 0;
  }

  centre(out) {
    // (Jolt hands back the same temporary for each call: read it at once.)
    const a = this.bi.GetPosition(this.ids[PEL]);
    const ax = a.GetX(), ay = a.GetY(), az = a.GetZ();
    const b = this.bi.GetPosition(this.ids[CHE]);
    return out.set((ax + b.GetX()) / 2, (ay + b.GetY()) / 2, (az + b.GetZ()) / 2);
  }

  // Pelvis and chest positions (the body's axis on the ground).
  axis(outP, outC) {
    const a = this.bi.GetPosition(this.ids[PEL]); outP.set(a.GetX(), a.GetY(), a.GetZ());
    const b = this.bi.GetPosition(this.ids[CHE]); outC.set(b.GetX(), b.GetY(), b.GetZ());
  }

  // Motors: drive towards a behaviour pose with a strength (0..1).
  preStep() {
    if (this.asleep) return;
    const Jl = J();
    const k = this.tone;
    if (k < 0.03) {
      if (this.motorsOn) {
        for (const c of this.cons) {
          if (c.hinge) c.c.SetMotorState(Jl.EMotorState_Off);
          else { c.c.SetSwingMotorState(Jl.EMotorState_Off); c.c.SetTwistMotorState(Jl.EMotorState_Off); }
          c.c.SetMaxFrictionTorque(c.hinge ? 2.5 : 4);
        }
        this.motorsOn = false;
      }
      return;
    }
    this.targetPose(POSES[this.behaviour()] || POSES.slack);
    this.rag.DriveToPoseUsingMotors(this.target);
    this.motorsOn = true;
    for (let i = 0; i < this.cons.length; i++) {
      const c = this.cons[i], tq = TORQUE[i + 1] * k * this.s;
      if (c.hinge) { const m = c.c.GetMotorSettings(); m.mMinTorqueLimit = -tq; m.mMaxTorqueLimit = tq; }
      else {
        for (const m of [c.c.GetSwingMotorSettings(), c.c.GetTwistMotorSettings()]) { m.mMinTorqueLimit = -tq; m.mMaxTorqueLimit = tq; }
      }
    }
  }

  // What the body tries to do now.
  behaviour() {
    if (this.stiff) return 'stiff';
    if (this.down) return this.alive ? 'curl' : 'slack';
    // Falling: which way, seen from the chest?
    const vx = this.vel.x, vz = this.vel.z;
    const fx = this.fwd.x, fz = this.fwd.z;
    return vx * fx + vz * fz >= -0.2 ? 'braceF' : 'braceB';
  }

  // Behaviour pose → target joint rotations (relative to the Jolt parent).
  targetPose(P) {
    const Jl = J(), t = this.target;
    const Wq = this.rig.tq || (this.rig.tq = NAMES.map(() => new THREE.Quaternion()));
    // Model rotations in the pelvis frame (root = identity).
    Wq[PEL].identity();
    for (let i = 1; i < NAMES.length; i++) {
      const e = P[NAMES[i]] || [0, 0];
      _q.setFromEuler(_e.set(e[0], 0, e[1]));
      Wq[i].copy(Wq[RIGPAR[i]]).multiply(_q);
    }
    for (let i = 0; i < NAMES.length; i++) {
      const js = t.GetJoint(i);
      const p = PARENT[i];
      if (p < 0) _q.identity(); else _q.copy(Wq[p]).invert().multiply(Wq[i]);
      const r = js.mRotation; r.Set(_q.x, _q.y, _q.z, _q.w); js.mRotation = r;
      const tr = js.mTranslation;
      if (p >= 0) tr.Set(this.restP[i][0] - this.restP[p][0], this.restP[i][1] - this.restP[p][1], this.restP[i][2] - this.restP[p][2]);
      js.mTranslation = tr;
    }
    t.CalculateJointMatrices();
  }

  update(dt) {
    this.t += dt;
    if (this.held) { this.still = 0; this.t = Math.min(this.t, 1); }
    if (this.asleep && this.posed) return;
    this.read();
    // Tone: the conscious keep fighting; the dying fade within a second.
    if (!this.alive) this.tone = Math.max(0, this.tone - dt * 0.9);
    else if (this.stiff) this.tone = 1;
    else if (this.down) this.tone = Math.max(0.35, this.tone - dt * 0.4);
    // Down: the body rests on the ground (pelvis or chest low, slow).
    const sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    if (!this.down && this.t > 0.25 && this.pelvisY < this.ground + 0.35 && sp < 2.5) this.down = true;
    if (sp < 0.12) this.still += dt; else this.still = 0;
    // Gone over into a river (physics.js water()): in it once the pelvis is
    // down at the water. A body in the water drifts on, it does not settle.
    this.wet = this.bi.GetObjectLayer(this.ids[PEL]) === L_WET;
    this.inWater = this.wet && this.pelvisY < WATER_Y + 0.5;
    const settled = this.inWater ? this.t > 25 : this.still > (this.alive ? 0.6 : 0.8) || this.t > (this.alive ? 6 : 10);
    if (settled && !this.asleep) {
      this.asleep = true;
      if (!this.alive) this.freeze();
    }
    this.toRig();
    this.posed = this.asleep;
  }

  // Positions and frames of the parts.
  read() {
    const bi = this.bi, rq = this.rig.q;
    for (let i = 0; i < this.ids.length; i++) {
      const q = bi.GetRotation(this.ids[i]);
      rq[i].set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
    }
    const p = bi.GetPosition(this.ids[PEL]);
    this.pp = this.pp || new THREE.Vector3();
    this.pp.set(p.GetX(), p.GetY(), p.GetZ());
    this.pelvisY = this.pp.y;
    const lv = bi.GetLinearVelocity(this.ids[CHE]);
    this.vel = this.vel || new THREE.Vector3();
    this.vel.set(lv.GetX(), lv.GetY(), lv.GetZ());
    const c = bi.GetPosition(this.ids[HEA]);
    this.headP = this.headP || new THREE.Vector3();
    this.headP.set(c.GetX(), c.GetY(), c.GetZ());
    this.fwd = this.fwd || new THREE.Vector3();
    this.fwd.set(0, 0, 1).applyQuaternion(rq[CHE]);
  }

  // Parts → the rig: root on the pelvis, joints relative to their rig parent.
  toRig() {
    const h = this.h, rq = this.rig.q, s = this.s, r = h.root;
    r.quaternion.copy(rq[PEL]);
    r.position.copy(this.pp).sub(_v.set(0, 0.95 * s, 0).applyQuaternion(rq[PEL]));
    h.body.rotation.set(0, 0, 0); h.body.position.set(0, 0, 0);
    h.hips.rotation.set(0, 0, 0); h.hips.position.set(0, 0.95, 0);
    h.fall = 0;
    for (let i = 1; i < NAMES.length; i++) {
      _q2.copy(rq[RIGPAR[i]]).invert().multiply(rq[i]);
      h[NAMES[i]].quaternion.copy(_q2);
    }
  }

  // A body at rest leaves the simulation (the pose holds).
  freeze() {
    if (!this.rag) return;
    this.read();
    this.toRig();
    this.dispose();
  }

  dispose() {
    if (!this.rag) return;
    this.world.users.delete(this);
    this.rag.RemoveFromPhysicsSystem();
    for (const id of this.ids || []) J().destroy(id);
    this.idsGone = true;
    J().destroy(this.rag);
    this.rag = null;
    for (const k of ['pose', 'target']) if (this[k]) { J().destroy(this[k]); this[k] = null; }
  }

  // Where to stand up, and how the body lies.
  getUp() {
    const f = _v.copy(this.pp);
    const bi = this.bi;
    let fx = 0, fz = 0;
    if (this.rag) {
      const a = bi.GetPosition(this.ids[SHL]);
      fx = a.GetX(); fz = a.GetZ();
      const b = bi.GetPosition(this.ids[SHR]);
      fx = (fx + b.GetX()) / 2; fz = (fz + b.GetZ()) / 2;
    } else { fx = f.x; fz = f.z; }
    // Face up when the chest's front points to the sky.
    const front = _v2.set(0, 0, 1).applyQuaternion(this.rig.q[CHE]);
    return { x: fx, z: fz, head: this.headP.clone(), pelvis: this.pp.clone(), faceUp: front.y > 0 };
  }
}
