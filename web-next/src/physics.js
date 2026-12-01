// Jolt Physics (JoltPhysics.js, MIT) for the real city: the ground is a height
// field from the city ground raster, buildings are static wall meshes from
// their real footprints, the player is a CharacterVirtual and cars are Jolt
// wheeled vehicles. Nothing here reads the photomesh: collisions always come
// from the city data, the mesh is only the picture.
//
// Frame: x east, y up (NGF altitude - 167.8 m), z south, metres.

import initJolt from 'jolt-physics';

const STATIC = 0;
const MOVING = 1;

export async function createPhysics() {
  const Jolt = await initJolt();

  const settings = new Jolt.JoltSettings();
  const objectFilter = new Jolt.ObjectLayerPairFilterTable(2);
  objectFilter.EnableCollision(STATIC, MOVING);
  objectFilter.EnableCollision(MOVING, MOVING);
  const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(2, 2);
  bpInterface.MapObjectToBroadPhaseLayer(STATIC, new Jolt.BroadPhaseLayer(0));
  bpInterface.MapObjectToBroadPhaseLayer(MOVING, new Jolt.BroadPhaseLayer(1));
  settings.mObjectLayerPairFilter = objectFilter;
  settings.mBroadPhaseLayerInterface = bpInterface;
  settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
    settings.mBroadPhaseLayerInterface, 2, settings.mObjectLayerPairFilter, 2,
  );
  const jolt = new Jolt.JoltInterface(settings);
  Jolt.destroy(settings);
  const system = jolt.GetPhysicsSystem();
  const bodies = system.GetBodyInterface();
  const gravity = new Jolt.Vec3(0, -9.81, 0);
  system.SetGravity(gravity);

  const v3 = (x, y, z) => new Jolt.Vec3(x, y, z);
  const r3 = (x, y, z) => new Jolt.RVec3(x, y, z);

  function addStatic(shapeSettings) {
    const result = shapeSettings.Create();
    if (result.HasError()) throw new Error('Jolt shape: ' + result.GetError().c_str());
    const shape = result.Get();
    const create = new Jolt.BodyCreationSettings(shape, r3(0, 0, 0), Jolt.Quat.prototype.sIdentity(), Jolt.EMotionType_Static, STATIC);
    create.mFriction = 0.8;
    const body = bodies.CreateBody(create);
    Jolt.destroy(create);
    bodies.AddBody(body.GetID(), Jolt.EActivation_DontActivate);
    return body;
  }

  // Ground: grid of n x n heights, row 0 at z0 (north), cell centres.
  function addGround({ x0, z0, step, nx, nz }, heights) {
    const n = Math.max(nx, nz);
    const s = new Jolt.HeightFieldShapeSettings();
    s.mOffset.Set(x0 + step / 2, 0, z0 + step / 2);
    s.mScale.Set(step, 1, step);
    s.mSampleCount = n;
    s.mBlockSize = 4;
    s.mHeightSamples.resize(n * n);
    const dst = new Float32Array(Jolt.HEAPF32.buffer, Jolt.getPointer(s.mHeightSamples.data()), n * n);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const rr = Math.min(r, nz - 1), cc = Math.min(c, nx - 1);
        const h = heights[rr * nx + cc];
        dst[r * n + c] = Number.isFinite(h) ? h : 0;
      }
    }
    return addStatic(s);
  }

  // Buildings: one static mesh of walls, from y0 - 2 m to y1, both faces.
  function addBuildings(list) {
    let count = 0;
    for (const b of list) count += b.ring.length * 2;
    const tris = new Jolt.TriangleList();
    tris.resize(count);
    let t = 0;
    const set = (tri, k, x, y, z) => {
      const v = tri.get_mV(k);
      v.x = x;
      v.y = y;
      v.z = z;
    };
    for (const b of list) {
      const ring = b.ring;
      const lo = b.y0 - 2;
      const hi = Math.max(b.y1, b.y0 + 3);
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[(i + 1) % ring.length];
        let tri = tris.at(t++);
        set(tri, 0, ax, lo, az);
        set(tri, 1, bx, lo, bz);
        set(tri, 2, bx, hi, bz);
        tri = tris.at(t++);
        set(tri, 0, ax, lo, az);
        set(tri, 1, bx, hi, bz);
        set(tri, 2, ax, hi, az);
      }
    }
    const s = new Jolt.MeshShapeSettings(tris, new Jolt.PhysicsMaterialList());
    const body = addStatic(s);
    Jolt.destroy(tris);
    return body;
  }

  // --- player --------------------------------------------------------------
  const bpFilter = new Jolt.DefaultBroadPhaseLayerFilter(jolt.GetObjectVsBroadPhaseLayerFilter(), MOVING);
  const objFilter = new Jolt.DefaultObjectLayerFilter(jolt.GetObjectLayerPairFilter(), MOVING);
  const bodyFilter = new Jolt.BodyFilter();
  const shapeFilter = new Jolt.ShapeFilter();

  function createCharacter(x, y, z, { radius = 0.3, height = 1.8 } = {}) {
    const half = (height - 2 * radius) / 2;
    const capsule = new Jolt.RotatedTranslatedShapeSettings(
      v3(0, half + radius, 0), Jolt.Quat.prototype.sIdentity(), new Jolt.CapsuleShapeSettings(half, radius),
    ).Create().Get();
    const s = new Jolt.CharacterVirtualSettings();
    s.mMass = 75;
    s.mMaxSlopeAngle = (50 * Math.PI) / 180;
    s.mMaxStrength = 100;
    s.mShape = capsule;
    s.mBackFaceMode = Jolt.EBackFaceMode_CollideWithBackFaces;
    s.mCharacterPadding = 0.02;
    s.mPenetrationRecoverySpeed = 1;
    s.mPredictiveContactDistance = 0.1;
    s.mSupportingVolume = new Jolt.Plane(Jolt.Vec3.prototype.sAxisY(), -radius);
    const ch = new Jolt.CharacterVirtual(s, r3(x, y, z), Jolt.Quat.prototype.sIdentity(), system);
    Jolt.destroy(s);
    const upd = new Jolt.ExtendedUpdateSettings();
    upd.mStickToFloorStepDown = v3(0, -0.5, 0);
    upd.mWalkStairsStepUp = v3(0, 0.45, 0);
    const desired = v3(0, 0, 0);
    let vy = 0;
    return {
      // vx, vz: wanted horizontal speed (m/s); jump: start a jump this frame.
      update(dt, vx, vz, jump) {
        ch.UpdateGroundVelocity();
        const grounded = ch.GetGroundState() === Jolt.EGroundState_OnGround;
        if (grounded) vy = jump ? 5 : 0;
        else vy -= 9.81 * dt;
        desired.Set(vx, vy, vz);
        const g = ch.GetGroundVelocity();
        if (grounded) desired.Set(vx + g.GetX(), vy + g.GetY(), vz + g.GetZ());
        ch.SetLinearVelocity(desired);
        ch.ExtendedUpdate(dt, gravity, upd, bpFilter, objFilter, bodyFilter, shapeFilter, jolt.GetTempAllocator());
        const p = ch.GetPosition();
        return { x: p.GetX(), y: p.GetY(), z: p.GetZ(), grounded };
      },
      teleport(px, py, pz) {
        ch.SetPosition(r3(px, py, pz));
        vy = 0;
      },
      get position() {
        const p = ch.GetPosition();
        return { x: p.GetX(), y: p.GetY(), z: p.GetZ() };
      },
    };
  }

  // --- car -----------------------------------------------------------------
  // A medium hatchback: 4.1 x 1.8 m, 1 250 kg, front-wheel drive. Forward = +z local.
  function createCar(x, y, z, yaw = 0) {
    const hw = 0.9, hh = 0.38, hl = 2.05;
    const wheelR = 0.31, wheelW = 0.2, wheelY = -0.1, wheelX = 0.78, frontZ = 1.3, rearZ = -1.25;
    const shape = new Jolt.OffsetCenterOfMassShapeSettings(v3(0, -0.15, 0), new Jolt.BoxShapeSettings(v3(hw, hh, hl), 0.05))
      .Create().Get();
    const rot = Jolt.Quat.prototype.sRotation(Jolt.Vec3.prototype.sAxisY(), yaw);
    const create = new Jolt.BodyCreationSettings(shape, r3(x, y, z), rot, Jolt.EMotionType_Dynamic, MOVING);
    create.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
    create.mMassPropertiesOverride.mMass = 1250;
    const body = bodies.CreateBody(create);
    Jolt.destroy(create);
    bodies.AddBody(body.GetID(), Jolt.EActivation_Activate);

    const vs = new Jolt.VehicleConstraintSettings();
    vs.mMaxPitchRollAngle = (60 * Math.PI) / 180;
    vs.mWheels.clear();
    const wheels = [
      [-wheelX, frontZ, true], [wheelX, frontZ, true], [-wheelX, rearZ, false], [wheelX, rearZ, false],
    ];
    for (const [wx, wz, front] of wheels) {
      const w = new Jolt.WheelSettingsWV();
      w.mPosition = v3(wx, wheelY, wz);
      w.mMaxSteerAngle = front ? (34 * Math.PI) / 180 : 0;
      w.mMaxHandBrakeTorque = front ? 0 : 4000;
      w.mRadius = wheelR;
      w.mWidth = wheelW;
      w.mSuspensionMinLength = 0.1;
      w.mSuspensionMaxLength = 0.3;
      vs.mWheels.push_back(w);
    }
    const ctrl = new Jolt.WheeledVehicleControllerSettings();
    ctrl.mEngine.mMaxTorque = 320;
    ctrl.mEngine.mMaxRPM = 6500;
    ctrl.mTransmission.mClutchStrength = 10;
    ctrl.mDifferentials.clear();
    const diff = new Jolt.VehicleDifferentialSettings();
    diff.mLeftWheel = 0;
    diff.mRightWheel = 1;
    ctrl.mDifferentials.push_back(diff);
    vs.mController = ctrl;
    const constraint = new Jolt.VehicleConstraint(body, vs);
    constraint.SetVehicleCollisionTester(new Jolt.VehicleCollisionTesterCastCylinder(MOVING, 0.5));
    system.AddConstraint(constraint);
    system.AddStepListener(new Jolt.VehicleConstraintStepListener(constraint));
    const controller = Jolt.castObject(constraint.GetController(), Jolt.WheeledVehicleController);
    const right = v3(1, 0, 0), up = v3(0, 1, 0);

    return {
      wheelRadius: wheelR,
      wheelWidth: wheelW,
      wheelOffsets: wheels.map(([wx, wz]) => [wx, wheelY, wz]),
      drive(forward, steer, brake, handBrake) {
        controller.SetDriverInput(forward, steer, brake, handBrake);
        if (forward || steer || brake || handBrake) bodies.ActivateBody(body.GetID());
      },
      // Writes body and wheel poses: {p:[x,y,z], q:[x,y,z,w]}.
      read(out) {
        const p = body.GetPosition(), q = body.GetRotation();
        out.body.p = [p.GetX(), p.GetY(), p.GetZ()];
        out.body.q = [q.GetX(), q.GetY(), q.GetZ(), q.GetW()];
        for (let i = 0; i < 4; i++) {
          const m = constraint.GetWheelWorldTransform(i, right, up);
          const t = m.GetTranslation(), r = m.GetQuaternion();
          out.wheels[i].p = [t.GetX(), t.GetY(), t.GetZ()];
          out.wheels[i].q = [r.GetX(), r.GetY(), r.GetZ(), r.GetW()];
        }
        const v = body.GetLinearVelocity();
        out.speed = Math.hypot(v.GetX(), v.GetZ());
        return out;
      },
      place(px, py, pz, pyaw) {
        bodies.SetPositionAndRotation(body.GetID(), r3(px, py, pz), Jolt.Quat.prototype.sRotation(Jolt.Vec3.prototype.sAxisY(), pyaw), Jolt.EActivation_Activate);
        bodies.SetLinearAndAngularVelocity(body.GetID(), v3(0, 0, 0), v3(0, 0, 0));
      },
    };
  }

  // A box moved by the game (traffic): pushes the player's car and walker,
  // nothing pushes it. Half extents hw, hh, hl; origin at the box's bottom.
  function createKinematic(hw, hh, hl) {
    const shape = new Jolt.RotatedTranslatedShapeSettings(v3(0, hh, 0), Jolt.Quat.prototype.sIdentity(), new Jolt.BoxShapeSettings(v3(hw, hh, hl), 0.05)).Create().Get();
    const create = new Jolt.BodyCreationSettings(shape, r3(0, -500, 0), Jolt.Quat.prototype.sIdentity(), Jolt.EMotionType_Kinematic, MOVING);
    const body = bodies.CreateBody(create);
    Jolt.destroy(create);
    const id = body.GetID();
    bodies.AddBody(id, Jolt.EActivation_Activate);
    const p = r3(0, 0, 0), axis = Jolt.Vec3.prototype.sAxisY();
    return {
      // Towards this pose over dt (velocities follow), or there at once.
      move(x, y, z, yaw, dt) {
        p.Set(x, y, z);
        const q = Jolt.Quat.prototype.sRotation(axis, yaw);
        if (dt > 0) bodies.MoveKinematic(id, p, q, dt);
        else bodies.SetPositionAndRotation(id, p, q, Jolt.EActivation_Activate);
      },
      remove() {
        bodies.RemoveBody(id);
        bodies.DestroyBody(id);
      },
    };
  }

  // Ray down from (x, yTop, z) against everything static; returns the hit height or null.
  const rayBp = new Jolt.DefaultBroadPhaseLayerFilter(jolt.GetObjectVsBroadPhaseLayerFilter(), MOVING);
  const rayObj = new Jolt.DefaultObjectLayerFilter(jolt.GetObjectLayerPairFilter(), MOVING);
  const raySettings = new Jolt.RayCastSettings();
  function groundHeight(x, z, yTop = 200, depth = 400) {
    const ray = new Jolt.RRayCast(r3(x, yTop, z), v3(0, -depth, 0));
    const hits = new Jolt.CastRayClosestHitCollisionCollector();
    system.GetNarrowPhaseQuery().CastRay(ray, raySettings, hits, rayBp, rayObj, bodyFilter, shapeFilter);
    const y = hits.HadHit() ? yTop - depth * hits.mHit.mFraction : null;
    Jolt.destroy(ray);
    Jolt.destroy(hits);
    return y;
  }

  return {
    Jolt,
    addGround,
    addBuildings,
    createCharacter,
    createCar,
    createKinematic,
    groundHeight,
    step(dt) {
      jolt.Step(dt, dt > 1 / 55 ? 2 : 1);
    },
  };
}
