// Cars: low-poly models and an arcade driving model (mass transfer is faked
// with grip and steering that fade with speed; handbrake slides the rear).

import * as THREE from 'three';
import { clamp, rand, wrapAngle } from '../util.js';
const _gm = new THREE.Matrix4(), _gi = new THREE.Matrix4(), _gv = new THREE.Vector3(), _gs = new THREE.Vector3(), _gl = new THREE.Vector3();
import { crushed, insideCrushed, flankAt, endAt } from './crushOutline.js';
import { buildCar, CAR_MAT, crumple, crush, crushRoof, crushSide, splitBumper } from './carModels.js';
import { buildScooter, buildMoto } from './scooterModel.js';
import { buildBicycle, BIKE } from './bicycleModel.js';
import { buildKickScooter } from './kickScooterModel.js';
import { buildSkateboard } from './skateModel.js';
// The hire scooters' colours (no names).
const SCOOT_PAINTS = [0x14a38b, 0x5bbf2e, 0x1f5fc8, 0xe8407a, 0x14a38b, 0x5bbf2e];
// (the printed undersides of skateboards)
const OLLIE_T = 0.62; // (an ollie: up and down, seconds)
const SKATE_PAINTS = [0xd8342c, 0x1d1d1f, 0x2a64c8, 0xf0c419, 0x2f9e5a, 0xe8e6df, 0x7a3fb0];
import { WEATHER } from '../systems/weather.js';
import { reliefPull } from '../world/relief.js';
import { vehicleAir } from '../systems/windPush.js';
const _pull = [0, 0], _fl = [0, 0];
// A cyclist's legs: what a rider and his bike (88 kg) can keep up uphill,
// watts (out of the saddle: more).
const PEDAL_W = 260, PEDAL_SPRINT_W = 400, PEDAL_M = 88;
// How deep the nose must fold for the engine to die (m): about 55 km/h
// square into a wall, as crash tests leave cars that will not start.
export const STALL_D = 0.4;

export const VEHICLE_TYPES = {
  citadine: { name: 'Citadine', len: 3.7, wid: 1.7, hgt: 1.45, maxSpeed: 38, accel: 9, grip: 9, steer: 0.6, health: 700, cabin: [0.55, 0.15], profile: 'hatch' },
  berline: { name: 'Berline', len: 4.6, wid: 1.85, hgt: 1.45, maxSpeed: 46, accel: 10, grip: 8.5, steer: 0.55, health: 900, cabin: [0.5, 0.05], profile: 'sedan' },
  sportive: { name: 'Sportive', len: 4.4, wid: 1.9, hgt: 1.2, maxSpeed: 62, accel: 15, grip: 10, steer: 0.55, health: 750, cabin: [0.42, -0.05], profile: 'coupe' },
  utilitaire: { name: 'Utilitaire', len: 5.1, wid: 2.0, hgt: 2.3, maxSpeed: 33, accel: 7, grip: 7, steer: 0.5, health: 1300, cabin: [0.8, 0.0], van: true },
  police: { name: 'Police', len: 4.6, wid: 1.85, hgt: 1.5, maxSpeed: 52, accel: 12.5, grip: 9.5, steer: 0.58, health: 1200, cabin: [0.5, 0.05], police: true, profile: 'sedan' },
  taxi: { name: 'Taxi', len: 4.6, wid: 1.85, hgt: 1.5, maxSpeed: 44, accel: 10, grip: 8.5, steer: 0.55, health: 900, cabin: [0.5, 0.05], taxi: true, profile: 'sedan' },
  ambulance: { name: 'Ambulance du SAMU', len: 5.1, wid: 2.0, hgt: 2.4, maxSpeed: 40, accel: 8, grip: 7.5, steer: 0.5, health: 1300, cabin: [0.8, 0.0], van: true, ambulance: true },
  pompiers: { name: 'Fourgon des pompiers', len: 5.4, wid: 2.1, hgt: 2.5, maxSpeed: 38, accel: 7.5, grip: 7.5, steer: 0.48, health: 1600, cabin: [0.8, 0.0], van: true, fire: true },
  depanneuse: { name: 'Dépanneuse', len: 5.4, wid: 2.0, hgt: 2.35, maxSpeed: 34, accel: 7, grip: 7.2, steer: 0.48, health: 1500, cabin: [0.8, 0.0], van: true, tow: true },
  benne: { name: 'Benne à ordures', len: 8.2, wid: 2.5, hgt: 3.2, maxSpeed: 24, accel: 4.6, grip: 6.8, steer: 0.45, health: 4200, cabin: [0.9, 0.0], van: true, garbage: true },
  // The police's prisoner van (« fourgon cellulaire »): a white panel van, the
  // POLICE band, blue lights, the cells in the box (systems/custody.js).
  cellulaire: { name: 'Fourgon cellulaire', len: 5.4, wid: 2.05, hgt: 2.55, maxSpeed: 34, accel: 7, grip: 7.2, steer: 0.48, health: 2400, cabin: [0.8, 0.0], van: true, cellulaire: true },
  fourgon: { name: 'Fourgon blindé', len: 5.6, wid: 2.2, hgt: 2.6, maxSpeed: 31, accel: 6.5, grip: 7, steer: 0.45, health: 3200, cabin: [0.85, 0.0], van: true, armored: true },
  bus: { name: 'Bus TCL', len: 12, wid: 2.55, hgt: 3.05, maxSpeed: 22, accel: 4.2, grip: 6.5, steer: 0.42, health: 5000, cabin: [1.0, 0.0], van: true, bus: true },
  scooter: { name: 'Scooter', len: 1.9, wid: 0.7, hgt: 1.2, maxSpeed: 30, accel: 9, grip: 11, steer: 0.7, health: 300, bike: true },
  moto: { name: 'Moto', len: 2.1, wid: 0.8, hgt: 1.3, maxSpeed: 52, accel: 13, grip: 12, steer: 0.6, health: 340, bike: true, moto: true },
  motoPolice: { name: 'Moto de police', len: 2.1, wid: 0.8, hgt: 1.3, maxSpeed: 55, accel: 13.5, grip: 12.5, steer: 0.6, health: 420, bike: true, moto: true, police: true },
  // Bicycles: pedalled (no engine), gentle brakes, they roll a long way.
  velov: { name: 'Vélo’v', len: 1.8, wid: 0.62, hgt: 1.1, maxSpeed: 7.2, accel: 2.3, grip: 10, steer: 0.8, health: 120, bike: true, cycle: true, velov: true, brake: 6, rev: 0.12, coast: true },
  skate: { name: 'Skateboard', len: 0.8, wid: 0.21, hgt: 0.12, maxSpeed: 6.2, accel: 1.9, grip: 8, steer: 0.55, health: 60, bike: true, cycle: true, scoot: true, skate: true, brake: 2.6, rev: 0.05, coast: true },
  trottinette: { name: 'Trottinette', len: 1.15, wid: 0.55, hgt: 1.2, maxSpeed: 7, accel: 2.4, grip: 9, steer: 0.85, health: 70, bike: true, cycle: true, scoot: true, brake: 5, rev: 0.1, coast: true },
  velo: { name: 'Vélo', len: 1.78, wid: 0.6, hgt: 1.05, maxSpeed: 8, accel: 2.6, grip: 10, steer: 0.8, health: 110, bike: true, cycle: true, brake: 6.5, rev: 0.12, coast: true },
};
// The colours of the town bikes going by.
const BIKE_PAINTS = [0x1d2a44, 0x1b1b1d, 0xe8e6df, 0x2f5d3a, 0x7a1c22, 0x8a9096, 0x3c6e9a, 0xb9a37a];

const PAINTS = [0xb71c1c, 0x1565c0, 0xeeeeee, 0x212121, 0x9e9e9e, 0x2e7d32, 0xf9a825, 0x6a1b9a, 0x37474f, 0xd84315, 0x0097a7, 0x5d4037, 0xc0c0c0, 0x880e4f];

const sharedGeo = {
  wheel: (() => { const g = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12); g.rotateZ(Math.PI / 2); return g; })(),
  smallWheel: (() => { const g = new THREE.CylinderGeometry(0.24, 0.24, 0.12, 10); g.rotateZ(Math.PI / 2); return g; })(),
};
const sharedMat = {
  tyre: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x1b2633, roughness: 0.1, metalness: 0.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.7 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.3, metalness: 0.8 }),
  burnt: new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 1 }),
  blue: new THREE.MeshStandardMaterial({ color: 0x1a3a8a, roughness: 0.5 }),
  red: new THREE.MeshStandardMaterial({ color: 0xb01020, roughness: 0.5 }),
  pink: new THREE.MeshStandardMaterial({ color: 0xe0559a, roughness: 0.5 }),
};

let nextId = 1;

export const REST_KEY = 17;

// Who hears about each dent (the crash debris: set by the game).
export const DENTS = { on: null, slam: null, shatter: null, bag: null, face: null, side: null, sideHit: null, wall: null, wheelOff: null, panelWhy: null, bumper: null };
// The bare brake disc left on a hub whose wheel was torn off (by radius).
const DISC_GEO = new Map();
// Bodies in the boot (systems/bootBodies.js): a popped lid lets one fall.
export const BOOT_HOOK = { spill: null };
// Airbags: a cushion of pale nylon, shared.
const BAG_GEO = new THREE.SphereGeometry(0.21, 18, 12);
const BAG_MAT = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.95 });

// Doors torn off, tumbling to the road and lying there for a while.
const LOOSE = [];
const _rp = new THREE.Vector3();
const _lq = new THREE.Quaternion(), _lm = new THREE.Matrix4(), _lx = new THREE.Vector3(), _ly = new THREE.Vector3(), _lz = new THREE.Vector3(), _le = new THREE.Euler();
export function updateLooseDoors(dt, px, pz) {
  for (let i = LOOSE.length - 1; i >= 0; i--) {
    const L = LOOSE[i], o = L.obj;
    L.t += dt;
    if ((L.t > 90 && Math.hypot(o.position.x - px, o.position.z - pz) > 60) || L.t > 300) { o.removeFromParent(); LOOSE.splice(i, 1); continue; }
    if (L.rest) continue;
    L.vy -= 9.8 * dt;
    o.position.x += L.vx * dt; o.position.y += L.vy * dt; o.position.z += L.vz * dt;
    if (!L.down) {
      _le.set(L.wx * dt, L.wy * dt, L.wz * dt);
      o.quaternion.multiply(_lq.setFromEuler(_le));
    } else o.quaternion.slerp(L.flat, Math.min(1, dt * 9));
    if (o.position.y < L.floor) {
      // On the road: it bangs down, slides and comes to lie flat.
      o.position.y = L.floor;
      if (!L.down) {
        L.down = true;
        const r = Math.random() * Math.PI * 2, s = L.s;
        if (s === 0) L.flat = new THREE.Quaternion().setFromAxisAngle(_ly.set(0, 1, 0), r);
        else {
          _lx.set(0, s, 0); _ly.set(Math.cos(r), 0, Math.sin(r)); _lz.crossVectors(_lx, _ly);
          L.flat = new THREE.Quaternion().setFromRotationMatrix(_lm.makeBasis(_lx, _ly, _lz));
        }
        if (DENTS.slam && Math.abs(L.vy) > 2) DENTS.slam(L);
      }
      L.vy = Math.abs(L.vy) > 1.5 ? -L.vy * 0.2 : 0;
      const f = Math.exp(-dt * 3.5);
      L.vx *= f; L.vz *= f;
      if (Math.hypot(L.vx, L.vz) < 0.05 && L.vy === 0 && o.quaternion.angleTo(L.flat) < 0.01) { o.quaternion.copy(L.flat); L.rest = true; }
    }
  }
}

// Whether a vehicle of a type would stand clear of walls there: asked
// before building one (a car takes a few milliseconds to build, and the
// spawners try several spots in a frame).
export function fitsAt(type, x, z, h, grid) {
  const d = VEHICLE_TYPES[type];
  const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h), L = d.len / 2, W = d.wid / 2;
  for (let i = 0; i < FIT_PTS.length; i += 2) {
    const a = FIT_PTS[i] * L, b = FIT_PTS[i + 1] * W;
    if (grid.blocked(x + fx * a + rx * b, z + fz * a + rz * b)) return false;
  }
  return true;
}
// (the corners and edge points of samplePoints, as fractions of the half sizes)
const FIT_PTS = [1, 1, 1, -1, -1, 1, -1, -1, 1, 0, -1, 0, 0, 1, 0, -1, 0.5, 1, 0.5, -1, -0.5, 1, -0.5, -1];

export class Vehicle {
  constructor(type, x, z, heading, paint = null) {
    const def = VEHICLE_TYPES[type];
    this.id = nextId++;
    this.type = type;
    this.def = def;
    this.x = x; this.z = z; this.heading = heading;
    this.vx = 0; this.vz = 0;
    this.steerAngle = 0;
    this.health = def.health;
    this.maxHealth = def.health;
    this.driver = null; // 'player' | ped-like object | null
    this.ai = null;
    this.dead = false;
    this.burnTimer = 0;
    this.locked = false;
    this.siren = false;
    this.throttle = 0; this.brakeLight = 0;
    this.halfL = def.len / 2; this.halfW = def.wid / 2;
    this.radius = Math.max(def.len, def.wid) / 2;
    this.paint = paint ?? (def.velov ? 0xc3c8cd : def.skate ? rand.pick(SKATE_PAINTS) : def.scoot ? rand.pick(SCOOT_PAINTS) : def.cycle ? rand.pick(BIKE_PAINTS) : def.police ? 0xf4f4f4 : def.taxi ? 0xf2f2f2 : def.bus ? 0xeeeeea : def.armored ? 0x8a8f94 : def.garbage ? 0xf0f0ec : rand.pick(PAINTS));
    this.buildModel();
    this.sync();
  }

  buildModel() {
    const d = this.def;
    // Metallic paint, but white is a solid paint under its clear coat (as
    // a white metal it mirrored the sky and the sun and bloomed).
    const solid = new THREE.Color(this.paint).getHSL({}).l > 0.8;
    this.bodyMat = solid
      ? new THREE.MeshPhysicalMaterial({ color: this.paint, roughness: 0.4, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 })
      : new THREE.MeshPhysicalMaterial({ color: this.paint, roughness: 0.34, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.05 });
    // Every car's paint drawn together, each in its colour.
    this.bodyMat.userData.batchGroup = solid ? 'carPaintSolid' : 'carPaint';
    this.bodyMat.userData.batchSnow = true; // (snow on the roof: systems/snow.js)
    const m = d.skate ? buildSkateboard(this.bodyMat) : d.scoot ? buildKickScooter(this.bodyMat) : d.cycle ? buildBicycle(this.bodyMat, !!d.velov) : d.moto ? buildMoto(this.bodyMat, !!d.police) : d.bike ? buildScooter(this.bodyMat) : buildCar(d, this.bodyMat);
    this.crank = m.crank || null; this.pedals = m.pedals || null;
    if (d.cycle) this.lean = 0.1;
    this.mesh = m.group;
    this.chassis = m.chassis;
    this.parts = m.parts;
    this.headMat = m.headMat;
    this.tailMat = m.tailMat;
    this.indMats = m.indMats || null;
    this.blink = 0; // indicators: 1 left, -1 right, 2 hazards
    this.lightA = m.lightA;
    this.lightB = m.lightB;
    this.towArm = m.towArm || null; // (a tow truck's wheel-lift)
    this.monitor = m.monitor || null; // (a fire engine's roof monitor, systems/fireHose.js)
    this.wheels = m.wheels;
    this.wheelR = m.wheelR || (d.bus ? 0.5 : d.van ? 0.38 : 0.34);
    this.frontWheels = m.frontWheels;
    this.rearZ = m.rearZ ?? null; // (a wheelie pivots on the rear tyre)
    this.seats = m.seats || (d.bike ? [{ x: 0, y: 0.9, z: -0.22 }, { x: 0, y: 0.95, z: -0.66 }] : null);
    this.wipers = m.wipers || [];
    this.steerWheel = m.steerWheel || null;
    this.leverAt = m.leverAt || null;
    this.lamps = m.lamps || null;
    this.glassMesh = m.glassMesh || null;
    this.glassMat0 = this.glassMesh ? this.glassMesh.material : null;
    this.screenMesh = m.screenMesh || null; // the windscreen (cracks on its own)
    this.screenBroken = false;
    this.screenGone = false; // (gone: someone went through it)
    this.beltY = m.beltY || d.hgt * 0.5;
    this.crushF = null; this.crushR = null; // (how far each end has folded up, dent())
    this.roofCrush = null; // (how far a rollover pressed the roof down, crushTop())
    this.sideCrush = null; // (how far each flank is pushed in, crushSide())
    // Doors that open (cars): { pivot, s, front, a (angle), w, hold, holdT, glass }.
    this.doors = m.doors || [];
    // Bumpers (cars, vans): { e (+1 front), pivot, holder, state 0 on, 1
    // sprung at a corner, 2 hanging, 3 off; h the loose corner's side, a
    // its droop, b its swing }.
    this.bumpers = m.bumpers || [];
    this.headMesh = m.headMesh || null;
    this.headMeshes = m.headMeshes || (m.headMesh ? [m.headMesh] : []);
    this.headOut = this.headMeshes.map(() => false); // smashed lamps (left, right)
    this.dentCd = 0; this.dentK = 0;
    this.rev = 0; // bodywork changes (dents, repairs)
    this.glassBroken = false;
    this.headBroken = false;
    this.wipeT = 0;
    this.wipeRate = 0.85 + Math.random() * 0.3;
    // Suspension state: pitch and roll of the body on its springs, heave.
    this.pitch = 0; this.pitchV = 0; this.roll = 0; this.rollV = 0; this.heave = 0; this.heaveV = 0;
    this.prevVF = 0; this.prevVS = 0;
    this.spin = 0; // extra yaw rate from impacts
    this.smokeT = 0;
  }

  // What a car shows, as numbers (k: a Float64Array(REST_KEY)): while none
  // of them changes and nobody drives it, its meshes stand still and it can
  // sleep (Batcher.sleep, Game.restVehicles).
  sleepKey(k) {
    const c = this.bodyMat.color, ch = this.chassis;
    k[0] = this.x; k[1] = this.z; k[2] = this.heading; k[3] = this.health;
    k[4] = c.r; k[5] = c.g; k[6] = c.b;
    k[7] = ch.position.y; k[8] = ch.rotation.x; k[9] = ch.rotation.z; k[10] = this.mesh.rotation.z;
    k[11] = this.wipeT; k[12] = this.steerAngle; k[13] = this.rev; k[14] = this.y || 0;
    let f = (this.glassBroken ? 1 : 0) + (this.headBroken ? 2 : 0) + (this.flat ? 4 : 0) + (this.screenBroken ? 128 : 0) + (this.screenGone ? 64 : 0);
    if (this.flatW) for (let i = 0; i < 4; i++) if (this.flatW[i]) f += 8 << i;
    for (let i = 0; i < this.doors.length; i++) if (this.doors[i].glassGone) f += 256 << i;
    for (let i = 0; i < this.headOut.length; i++) if (this.headOut[i]) f += 16384 << i;
    if (this.lostW) for (let i = 0; i < 4; i++) if (this.lostW[i]) f += 2 ** (20 + i);
    k[15] = f;
    let da = 0;
    for (let i = 0; i < this.doors.length; i++) da += this.doors[i].a * (i + 1);
    for (let i = 0; i < this.bumpers.length; i++) { const b = this.bumpers[i]; da += (b.a * 3 + b.b * 5 + b.state * 11) * (i + 7); }
    k[16] = da + (this.towArm ? this.towArm.rotation.x * 1e3 : 0) + (this.monitor ? this.monitor.yaw.rotation.y * 1e5 + this.monitor.pitch.rotation.x * 1e7 : 0);
  }

  // (a car the physics engine drives, carDynamics.js, never sleeps)
  get resting() { return !this.driver && !this.ai && !this.dyn && !this.q && !this.dead && !(this.burnTimer > 0) && this.vx === 0 && this.vz === 0 && !this.siren && !(this.alarmT > 0) && !this.blink && !this.doorBusy && !this.bumperBusy && !(this.bags && this.bags.t < 3); }

  get speed() { return Math.hypot(this.vx, this.vz); }
  // Ridden on two wheels by anyone (not a skateboard): rideBike's dynamics.
  get leanRide() { return !!this.driver && this.def.bike && !this.def.skate && !this.isBoat; }
  get fwdX() { return Math.sin(this.heading); }
  get fwdZ() { return Math.cos(this.heading); }
  get forwardSpeed() { return this.vx * this.fwdX + this.vz * this.fwdZ; }

  sync() {
    if (this.q) {
      this.mesh.position.set(this.x, this.y, this.z);
      this.mesh.quaternion.copy(this.q);
      return;
    }
    this.mesh.position.set(this.x, 0, this.z);
    this.mesh.rotation.set(0, this.heading, 0);
  }

  // Corner and edge sample points (world space).
  samplePoints(x = this.x, z = this.z, h = this.heading) {
    const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const L = this.halfL, W = this.halfW;
    const pts = [];
    for (const [a, b] of [[L, W], [L, -W], [-L, W], [-L, -W], [L, 0], [-L, 0], [0, W], [0, -W], [L * 0.5, W], [L * 0.5, -W], [-L * 0.5, W], [-L * 0.5, -W]]) {
      pts.push({ x: x + fx * a + rx * b, z: z + fz * a + rz * b });
    }
    return pts;
  }

  // controls: {throttle -1..1, steer -1..1, handbrake bool}
  physics(dt, controls, grid) {
    if (this.plunge) return 0; // (going into the river: systems/plunge.js)
    if (this.dyn && this.dyn.prop) return 0; // (a parked scooter lying loose)
    if (this.dyn) {
      // Driven by the physics engine (carDynamics.js): the controls wait
      // for its next step, the blows it measured come back.
      this.dyn.ctrl = controls;
      this.throttle = controls.throttle;
      this.handbrakeOn = !!controls.handbrake;
      const fv = this.forwardSpeed;
      this.brakeLight = this.dead ? 0 : (controls.throttle < 0 && fv > 0.5) || (controls.throttle > 0 && fv < -0.5) || controls.handbrake ? 1 : 0;
      const k = this.joltImpact || 0;
      this.joltImpact = 0;
      return k;
    }
    const d = this.def;
    if (this.dead) controls = { throttle: 0, steer: 0, handbrake: true };
    // (on a skateboard the jump key pops an ollie, it does not brake)
    let hb = !!controls.handbrake;
    if (d.skate) {
      if (hb && !this.hbWas && !(this.ollieT > 0) && this.driver && !this.dead) this.ollieT = OLLIE_T;
      this.hbWas = hb; hb = false;
    }
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const sx = Math.cos(this.heading), sz = -Math.sin(this.heading);
    let vF = this.vx * fx + this.vz * fz;
    let vS = this.vx * sx + this.vz * sz;
    // Burst tyres (spike strip): slower, slippery, pulls to the side.
    const flat = this.flat ? 1 : 0;
    // (a cyclist sprinting out of the saddle goes a little faster)
    const spr = d.cycle && !d.scoot && controls.sprint && controls.throttle > 0 ? 1 : 0;
    const tu = this.tune;
    const max = d.maxSpeed * (tu ? tu.top : 1) * (this.health < this.maxHealth * 0.25 ? 0.6 : 1) * (flat ? 0.5 : 1) * (1 + 0.3 * spr);
    // (a stalled engine pulls neither way: only the brakes are left)
    const thr = this.stalled ? (controls.throttle < 0 && vF > 0.5) || (controls.throttle > 0 && vF < -0.5) ? controls.throttle : 0 : controls.throttle;
    this.sprint = spr;
    // Wet roads: tyres hold less and brakes bite later.
    // In a puddle (systems/puddles.js): what the water the tyres float on
    // leaves of their grip.
    const P = this.pud, aq = P && P.any ? (d.bike ? Math.min(P.k[0], P.k[1]) : (P.k[0] + P.k[1] + P.k[2] + P.k[3]) / 4) : 1;
    // And what they roll on (systems/surfaces.js: gravel, a lawn, setts,
    // slabs against the asphalt; a two-wheeler goes by its weaker tyre).
    const Sf = this.surf, sk = Sf && Sf.any ? (d.bike ? Math.min(Sf.k[0], Sf.k[1]) : Sf.mean) : 1;
    const wetK = (1 - 0.3 * WEATHER.wet) * aq * sk, brakeK = (1 - 0.25 * WEATHER.wet) * aq * sk * (tu ? tu.brake : 1);
    this.brakeLight = 0;
    // A ridden two-wheeler (the player's or one of the traffic's) follows
    // its own dynamics (rideBike): it turns by leaning, brakes within what
    // two tyres can hold and rolls back only at walking pace.
    this.preVx = this.vx; this.preVz = this.vz;
    // The slopes (relief.js): gravity pulls the vehicle down them, along
    // (slower up, faster down) and across (the tyres hold that).
    let gF = 0;
    if (reliefPull(this.x, this.z, _pull)) {
      gF = _pull[0] * fx + _pull[1] * fz;
      vF += gF * dt;
      vS += (_pull[0] * sx + _pull[1] * sz) * dt;
    }
    this.gradeF = gF;
    // The wind (systems/windPush.js): a headwind's drag or a tailwind's help
    // along the way; across, a push the tyres hold (a rider has to lean
    // into it, rideBike).
    const air = vehicleAir(this, vF, vS, fx, fz, sx, sz);
    this.windAS = air.aS;
    if (air.aF || air.aS) {
      vF += air.aF * dt;
      const lean = this.leanRide ? clamp((Math.abs(vF) - 2.5) / 3.5, 0, 1) : 0;
      vS += air.aS * dt * (1 - lean);
    }
    if (this.leanRide) {
      vF = this.rideBike(dt, controls, vF, max, wetK, brakeK, hb, flat);
    } else if (thr > 0) {
      if (vF < -0.5) { vF += 22 * dt; this.brakeLight = 1; }
      else vF += this.legs(thr * d.accel * (tu ? tu.acc : 1) * (1 + 0.6 * spr) * Math.max(0, 1 - vF / max) * 1.4, vF, thr, gF) * dt;
    } else if (thr < 0) {
      if (vF > 0.5) { vF -= (d.brake || 24) * brakeK * dt * -thr; this.brakeLight = 1; }
      else vF = Math.max(-max * (d.rev || 0.3), vF + thr * d.accel * 0.7 * dt);
    } else if (d.coast) {
      // Freewheeling: a bicycle rolls on.
      vF -= vF * 0.03 * dt + Math.sign(vF) * Math.min(Math.abs(vF), 0.18 * dt);
    } else {
      vF -= vF * 0.35 * dt + Math.sign(vF) * Math.min(Math.abs(vF), 1.2 * dt);
    }
    this.handbrakeOn = hb;
    if (hb) {
      vF -= Math.sign(vF) * Math.min(Math.abs(vF), 7 * dt);
      this.brakeLight = 1;
    }
    // Air drag (a rider sitting up on a bicycle catches far more of it for
    // his weight: a long descent tops out near 50 km/h).
    vF -= vF * Math.abs(vF) * (d.cycle ? 0.0027 : 0.0009) * dt;
    // The tread sinking into gravel or a soft lawn (rolling resistance over
    // the asphalt's, surfaces.js).
    if (Sf && Sf.any && vF) {
      let c = 0;
      for (let i = 0; i < Sf.n; i++) c += Sf.crr[i];
      c /= Math.max(1, Sf.n);
      if (c > 0) vF -= Math.sign(vF) * Math.min(Math.abs(vF), c * 9.81 * Math.min(1, Math.abs(vF) / 0.8) * dt);
    }
    const speedK = Math.min(1, Math.abs(vF) / max);
    const pb = this.bikeYaw !== undefined && this.leanRide;
    // (a two-wheeler's locked rear only steps out a little)
    const grip = (hb ? (pb ? 4.5 : 1.4) : d.grip * (1 - 0.35 * speedK)) * wetK * (flat ? 0.55 : 1);
    if (flat && Math.abs(vF) > 3) this.spin += (Math.random() - 0.5 + this.flatPull) * 2.6 * dt * Math.min(1, Math.abs(vF) / 15);
    vS *= Math.exp(-grip * dt);
    let yaw;
    if (pb) {
      yaw = this.bikeYaw;
    } else {
      const targetSteer = controls.steer * d.steer * (1 - 0.6 * speedK);
      this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 8);
      const wheelBase = d.len * 0.62;
      yaw = (vF / wheelBase) * Math.tan(this.steerAngle);
    }
    if (hb) yaw *= pb ? 1.2 : 1.45;
    this.heading = wrapAngle(this.heading + (yaw + this.spin) * dt);
    this.spin *= Math.exp(-(hb ? 1.5 : 3) * dt);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    const nsx = Math.cos(this.heading), nsz = -Math.sin(this.heading);
    this.vx = nfx * vF + nsx * vS;
    this.vz = nfz * vF + nsz * vS;
    // Move with wall collisions.
    const ox = this.x, oz = this.z, oh = this.heading;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    let impact = 0;
    for (let iter = 0; iter < 4; iter++) {
      let hit = null;
      for (const p of this.samplePoints()) if (grid.blocked(p.x, p.z)) { hit = p; break; }
      if (!hit) break;
      const n = grid.wallNormal(hit.x, hit.z) || { x: -this.vx / (this.speed || 1), z: -this.vz / (this.speed || 1) };
      const vn = this.vx * n.x + this.vz * n.z;
      if (vn < 0) {
        if (-vn > impact) this.hitAt = hit;
        impact = Math.max(impact, -vn);
        // (a two-wheeler hardly bounces: it folds against the wall)
        const e = pb ? 1.12 : 1.35;
        this.vx -= e * vn * n.x;
        this.vz -= e * vn * n.z;
        this.vx *= 0.85; this.vz *= 0.85;
      }
      this.x += n.x * 0.12;
      this.z += n.z * 0.12;
    }
    // Still stuck: revert.
    if (this.samplePoints().some((p) => grid.blocked(p.x, p.z))) {
      this.x = ox; this.z = oz; this.heading = oh;
      if (this.samplePoints().some((p) => grid.blocked(p.x, p.z))) {
        const n = grid.wallNormal(this.x, this.z);
        if (n) { this.x += n.x * 0.3; this.z += n.z * 0.3; }
      }
      this.vx *= -0.2; this.vz *= -0.2;
    }
    this.throttle = thr;
    if (impact > 2) this.bump = Math.min(1.2, impact * 0.08);
    this.dentCd -= dt;
    if (impact > 3.5 && this.hitAt) this.dent(this.hitAt.x, this.hitAt.z, impact);
    // A rider of the traffic into a wall or a post: off (systems/bikeSpills.js).
    if (pb && this.driver !== 'player' && impact > (d.cycle ? 5 : 6.5)) this.spillHit = { kind: 'wall', vx: this.preVx, vz: this.preVz, k: impact, by: null };
    // (a shop window where it struck: systems/shotGlass.js)
    if (impact > 1.2 && DENTS.wall) DENTS.wall(this, impact);
    return impact;
  }

  // The player's motorbike, scooter or bicycle. A two-wheeler turns by
  // leaning: the bars ask for a lean, the bike rolls into it at the rate a
  // rider can (counter-steering, so a beat late), and at speed the turn is
  // what that lean holds against gravity (yaw rate = g tan(lean) / v). Its
  // tyres give one budget of grip shared between braking and cornering, so
  // braking hard stands the bike up and widens the line. The front brake
  // dives the forks; the rear one alone (Space) locks and slides, and
  // locked while leaned over the bike falls on its side and slides away
  // (a lowside). Reversing is paddling with the feet. Returns the new
  // forward speed; sets this.bikeYaw and this.bikeLean.
  // The starter, held by whoever drives a stalled car (dt: time it was
  // held this frame). Every 1.3 s of cranking may catch: likelier the
  // shallower the fold and the sounder the car (four times in five at
  // best), never less than one in eight, so a wreck can still limp away.
  // Returns 'crank' while turning over, 'caught' the moment it fires.
  starter(dt) {
    if (!this.stalled) return null;
    const t0 = this.crankT || 0;
    this.crankT = t0 + dt;
    if (Math.floor(this.crankT / 1.3) === Math.floor(t0 / 1.3)) return 'crank';
    const d = this.crushF ? this.crushF.d : STALL_D, hr = this.health / this.maxHealth;
    const p = clamp(0.8 - (d - STALL_D) * 3.5 - (1 - hr) * 0.4, 0.12, 0.8);
    if (Math.random() < p) { this.stalled = false; this.crankT = 0; return 'caught'; }
    return 'crank';
  }

  // A bicycle climbs on its rider's legs: what they push with is capped by
  // the power he can keep up (P / (m v)), which only shows uphill, where
  // the slope takes most of it. Motor vehicles and electric kick scooters
  // are left as they are. a: the push asked for (m/s²); gF: the slope's
  // pull along the way (m/s², < 0 uphill).
  legs(a, vF, thr, gF) {
    const d = this.def;
    if (!d.cycle || d.scoot || gF > -0.15 || a <= 0) return a;
    const cap = thr * (this.sprint ? PEDAL_SPRINT_W : PEDAL_W) / (PEDAL_M * Math.max(1.2, vF));
    const w = Math.min(1, (-gF - 0.15) / 0.3);
    return a + (Math.min(a, cap) - a) * w;
  }

  rideBike(dt, controls, vF, max, wetK, brakeK, hb, flat) {
    const d = this.def, thr = controls.throttle, tu = this.tune, g = 9.81, ai = this.driver !== 'player';
    const mu = (d.moto ? 1.12 : d.cycle ? 0.85 : 0.98) * wetK * (flat ? 0.6 : 1);
    const v = Math.abs(vF), grip = mu * g;
    // (what the turn takes of the grip, from the last step)
    const aLat = Math.abs(vF * (this.bikeYaw || 0));
    const brakeMax = d.cycle ? (d.brake || 6) : d.moto ? 10.2 : 8.4;
    let decel = 0;
    if (thr > 0) {
      if (vF < -0.3) { decel = 6; this.brakeLight = 1; }
      else {
        const spr = this.sprint || 0;
        vF += this.legs(thr * d.accel * (tu ? tu.acc : 1) * (1 + 0.6 * spr) * Math.max(0, 1 - vF / max) * 1.4, vF, thr, this.gradeF || 0) * dt;
      }
    } else if (thr < 0) {
      if (vF > 0.5) {
        // Both brakes: the friction circle leaves less for braking in a turn.
        const avail = Math.sqrt(Math.max(0.3 * grip * grip, grip * grip - aLat * aLat));
        // (a rider of the traffic: its brake inputs were set for the old
        // arcade brakes, a squeeze of 0.7 is a firm stop)
        decel = Math.min(brakeMax * brakeK, avail) * (ai ? Math.min(1, -thr * 1.45) : -thr);
        this.brakeLight = 1;
      } else {
        // Paddling backwards with the feet (a bicycle: pushed back).
        const back = Math.min(1.2, max * (d.rev || 0.3));
        vF = Math.max(-back, vF + thr * 1.6 * dt);
      }
    } else if (d.coast) {
      vF -= vF * 0.03 * dt + Math.sign(vF) * Math.min(Math.abs(vF), 0.18 * dt);
    } else {
      // (engine braking)
      vF -= vF * 0.3 * dt + Math.sign(vF) * Math.min(Math.abs(vF), 1.0 * dt);
    }
    if (hb && v > 0.3) {
      // The rear brake alone: about half a g, the rear tyre locked.
      decel = Math.max(decel, (d.cycle ? 4.2 : 5.2) * brakeK);
      this.brakeLight = 1;
    }
    if (decel) vF -= Math.sign(vF) * Math.min(Math.abs(vF), decel * dt);
    // Stopped with nothing pressed: a foot down, the brake held (on a slope
    // the bike would roll back otherwise).
    if (!thr && !hb && Math.abs(vF) < 0.6 && this.gradeF) vF = 0;
    this.bikeDecel = decel;
    // Steering: the bars, then the lean they ask for, held within the grip
    // braking leaves.
    const targetSteer = controls.steer * d.steer * (1 - 0.3 * Math.min(1, v / max));
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 8);
    const wheelBase = d.len * 0.62;
    const yawK = (vF / wheelBase) * Math.tan(this.steerAngle);
    const latCap = Math.sqrt(Math.max(0.05 * grip * grip, grip * grip - decel * decel)) * 0.97;
    // (a rider of the traffic: its steer is the error to the heading it
    // wants, asked as a turn rate, within the lean a town rider takes, a
    // little over half a g; in a hurry nearly all of it)
    const yawAsk = ai ? clamp(controls.steer, -1, 1) * 1.3 : yawK;
    const cap = ai ? Math.min(latCap, (controls.hurry ? 0.9 : 0.55) * g) : latCap;
    // A crosswind (windPush.js) wants a lean into it to hold the line: a
    // rider of the traffic leans into it as it comes (the bike still rolls
    // into the lean a beat late); the hero's body does about two thirds of
    // it by reflex, and later still, so a gust carries his bike off its line
    // until he steers against it.
    const aW = this.windAS || 0;
    this.windAWs = (this.windAWs || 0) + (aW - (this.windAWs || 0)) * Math.min(1, dt / 0.6);
    const want = Math.atan(clamp(vF * yawAsk - (v > 2.5 ? (ai ? aW : this.windAWs * 0.65) : 0), -cap, cap) / g);
    const lean = this.bikeLean || 0;
    // (a rider throws a light bike over faster; at a crawl the lean is small)
    const rate = (d.moto ? 2.3 : d.cycle ? 3.4 : 2.9) * dt;
    this.bikeLean = lean + clamp((want - lean) * Math.min(1, dt * 9), -rate, rate);
    // At a crawl the bars steer it; past walking pace the lean does.
    const w = vF > 0 ? clamp((v - 2.5) / 3.5, 0, 1) : 0;
    const yawLean = vF > 0.5 ? (g * Math.tan(this.bikeLean) + aW) / vF : 0;
    this.bikeYaw = (1 - w) * yawK + w * yawLean;
    // Leaned over into a puddle (puddles.js): the water takes the grip the
    // lean needs, the front washes out and the bike goes down.
    // The same on loose gravel, a wet lawn or wet setts (surfaces.js).
    if (!this.lowside && v > 6 && ((this.pud && this.pud.any) || (this.surf && this.surf.any)) && g * Math.tan(Math.abs(this.bikeLean)) > grip * 1.02) this.lowside = Math.sign(this.bikeLean) || 1;
    // Rear locked while leaned over at speed: the bike goes down.
    if (hb && !d.cycle && v > 10 && Math.abs(this.bikeLean) > 0.48 && !this.lowside) this.lowside = Math.sign(this.bikeLean) || 1;
    // A rider of the traffic grabbing a fistful of brake in a fright
    // (controls.grab, systems/traffic.js) while leaned over: the front
    // tucks, likelier the deeper the lean and on a wet road.
    if (ai && controls.grab && !this.grabbed && !this.lowside && v > 7) {
      const L = Math.abs(this.bikeLean);
      if (L > 0.22 && Math.random() < Math.min(0.75, (L - 0.22) * 2.6 * (1 + WEATHER.wet))) this.lowside = Math.sign(this.bikeLean) || 1;
    }
    this.grabbed = !!controls.grab;
    return vF;
  }

  damage(amount) {
    if (this.dead) return;
    const k = this.def.armored ? 0.6 : 1;
    this.health -= amount * k;
    if (this.health <= 0) {
      this.health = 0;
      this.burnTimer = this.burnTimer || 4.5;
    }
  }

  // Crumple the bodywork where it was hit (world point x, z, impact speed
  // k in m/s): dents, then cracked glass and broken headlights.
  dent(wx, wz, k, force = false, soft = false, by = null) {
    // (one dent per blow: the engine may count a crash over two or three
    // steps, a light first touch then the full blow, which still dents)
    if (this.def.bike || k < 3 || (!force && this.dentCd > 0 && k < this.dentK + 4)) return;
    this.dentCd = 0.25; this.dentK = k;
    this.rev++;
    const dx = wx - this.x, dz = wz - this.z;
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const W = this.halfW, L = this.halfL;
    // Which face was hit, and where on it.
    const side = Math.abs(lx) * L > Math.abs(lz) * W;
    const t = Math.min(W / (Math.abs(lx) || 1e-6), L / (Math.abs(lz) || 1e-6));
    const px = lx * t, pz = lz * t;
    const nx = side ? -Math.sign(lx) : 0, nz = side ? 0 : -Math.sign(lz);
    const radius = 0.45 + Math.min(0.75, k * 0.04), py = 0.45 + Math.random() * 0.35;
    const parts = this.parts.filter((p) => p !== this.glassMesh || !this.glassBroken);
    // A crash square into one end folds its crumple zone up (soft: the
    // blow came from another car, which takes its share); a lighter knock
    // or a blow on a flank, a dent where it struck (a door gives deeper).
    // (a hard one square on a flank caves the side in: crushSide)
    // (k for two cars is the change of speed of each: about half the
    // closing speed, hence the lower threshold)
    const caved = side && k >= (by ? 3.5 : 7) && this.crushSide(parts, Math.sign(px), k, pz, soft, by);
    if (!caved && (side || k < 8 || !this.crushEnd(parts, pz > 0 ? 1 : -1, k, px, soft))) {
      const depth = Math.min(side ? 0.4 : 0.3, (k - 3) * 0.024);
      crumple(parts, px, py, pz, nx, nz, radius, depth, side ? 0.42 : 0.32);
    }
    // A hard blow on a door (or a big crash) springs its lock: it swings
    // free from then on, banging as the car moves.
    // A door standing open and struck from that side comes off.
    if (this.doors.length && side && k > 7) {
      const open = this.doors.find((d) => d.s === Math.sign(px) && d.a > 0.35);
      if (open) this.tearDoor(open, 1.5 + k * 0.1);
    }
    if (this.doors.length && k > 12) {
      const hit = side ? this.doors.find((d) => d.s === Math.sign(px) && pz > d.z0 - 0.3 && pz < d.z1 + 0.3) : null;
      const d = hit && Math.random() < 0.6 ? hit : k > 16 && Math.random() < 0.3 ? this.doors[Math.floor(Math.random() * this.doors.length)] : null;
      if (d && !d.hood && !d.broken && !d.jammed) { d.broken = true; this.flingDoor(d.s, d.front, 1 + Math.random() * 2); }
    }
    // A hard frontal blow fires the airbags.
    if (!side && pz > 0 && k > 12) this.deployAirbags();
    if (this.bumpers.length && k > 5) this.knockBumpers(side, px, pz, k, by);
    // A blow on the nose buckles the bonnet's catch: it springs up and
    // flaps from then on (a very hard one throws it off).
    const hood = this.hood;
    if (hood && !side && pz > 0 && k > 10 && (hood.broken || Math.random() < (k > 14 ? 0.85 : 0.45))) {
      hood.broken = true; hood.hold = null;
      hood.w = Math.max(hood.w, 2 + k * 0.12 + Math.random() * 2); hood.a = Math.max(hood.a, 0.05);
      this.doorBusy = true;
      if (k > 18 && Math.random() < clamp((k - 18) / 14, 0, 0.6)) this.tearDoor(hood, 2);
    }
    // Rammed from behind: the boot's catch gives and the lid flies up.
    const boot = this.boot;
    if (boot && !side && pz < 0 && k > 10 && (boot.broken || Math.random() < (k > 14 ? 0.8 : 0.4))) {
      boot.broken = true; boot.hold = null;
      boot.w = Math.max(boot.w, 2.5 + k * 0.15 + Math.random() * 2); boot.a = Math.max(boot.a, 0.05);
      this.doorBusy = true;
      if (this.bootBodies > 0 && k > 12 && BOOT_HOOK.spill) BOOT_HOOK.spill(this, k > 20 ? 2 : 1);
    }
    // Glass by the pane: a blow on the nose stars the windscreen, one on a
    // flank bursts the side windows there, one from behind the rear glass;
    // a big crash takes the windscreen as well.
    let glass = false, lamp = 0;
    if (k > 9) {
      if (side) {
        let any = false;
        for (const d of this.doors) {
          if (d.hood || d.s !== Math.sign(px) || !(k > 14 || (pz > d.z0 - 0.4 && pz < d.z1 + 0.4))) continue;
          any = true;
          if (this.smashWindow(d, false)) glass = true;
        }
        if (!any && this.crackBody()) glass = true;
      } else if (pz > 0) { if (this.crackScreen()) glass = true; }
      else if (this.crackBody()) glass = true;
      if (k > 18 && this.crackScreen()) glass = true;
    }
    if (this.headMeshes.length && !side && pz > 0 && k > 7) {
      // (the lamp on the side struck; a blow square on the nose, both)
      const n = this.headMeshes.length, i = n < 2 ? 0 : px > 0 ? 0 : 1;
      if (this.breakLamp(i)) lamp = 1;
      if (n > 1 && (Math.abs(px) < this.halfW * 0.3 || k > 14) && this.breakLamp(1 - i)) lamp = 1;
    } else if (!side && pz < 0 && k > 8) lamp = -1;
    // Bits of it on the road: paint flakes, plastic, glass, lamp lenses.
    if (DENTS.on && k > 6) {
      const wx = this.x + px * c + pz * s, wz = this.z - px * s + pz * c;
      DENTS.on(this, wx, (this.y || 0) + py, wz, -(nx * c + nz * s), -(-nx * s + nz * c), k, glass, lamp);
    }
  }

  // The crumple zone of one end (sgn 1: the nose, -1: the tail) folded up
  // by a crash at k m/s: about half a metre at 55 km/h into a wall, most
  // of a metre at 85, as the crash tests measure; another car is softer
  // than a wall. Across the car the fold follows what was hit (DENTS.face
  // looks: a wall square on or offset, a post, a tree), else the side of
  // the blow. Only what is deeper than an earlier crash is added. Returns
  // false where there is no zone to fold (a bus, an armoured van).
  crushEnd(parts, sgn, k, px, soft) {
    const d = this.def;
    if (d.bus || d.armored || d.garbage || d.tram) return false;
    const W = this.halfW, L = this.halfL;
    // (a van's nose is short: the cab sits right behind it)
    const zone = d.van ? Math.min(0.95, L * 0.36) : L * (sgn > 0 ? 0.62 : 0.55);
    // (the wheels stand firm: the fold stops about where the tyre starts,
    // deeper crashes fold it higher instead)
    let wz = 0;
    for (const w of this.wheels || []) { const z = w.parent ? w.parent.position.z * sgn : 0; if (z > wz) wz = z; }
    const cap = wz > 0 ? Math.max(0.2, L - wz - this.wheelR * 0.75) : zone * 0.62;
    let depth = Math.min(zone * 0.62, cap, Math.max(0, (k - 6) * 0.05) * (soft ? 0.6 : 1));
    if (depth < 0.06) return false;
    const was = sgn > 0 ? this.crushF : this.crushR;
    const face = DENTS.face ? DENTS.face(this, sgn) : null;
    const now = face && face.post ? { d: Math.min(zone * 0.7, cap + 0.15, depth * 1.35), post: true, x0: face.x0, w: 0.42, skew: 0 }
      : { d: depth, post: false, x0: 0, w: 0, skew: face ? face.skew : clamp((px / W) * (soft ? 0.9 : 0.5), -0.9, 0.9) };
    if (was) {
      if (now.d <= was.d + 0.03) return true; // (no deeper than before: it holds)
      if (was.post !== now.post) { now.post = was.post; now.x0 = was.x0; now.w = was.w; }
      now.skew = was.skew;
    }
    if (!crush(parts, sgn, L, L - zone, W, this.beltY, now, was)) return false;
    if (sgn > 0) this.crushF = now; else this.crushR = now;
    // (a deep fold at the nose reaches the engine bay: radiator, hoses,
    // fuel cut-off. The engine dies and steams; a restart may catch.)
    if (sgn > 0 && now.d >= STALL_D && !this.stalled) { this.stalled = true; this.steamT = 9; this.crankT = 0; }
    // (a deep fold at the nose pushes the front wheels back a little and
    // bends the steering)
    if (sgn > 0 && now.d > 0.3) this.align = clamp((this.align || 0) + (Math.random() - 0.5) * 0.04, -0.08, 0.08);
    return true;
  }

  // A blow square on a flank (sd: the side, +1 left; pz where along it; k
  // in m/s; soft and by: another car did it): the side caves in instead of
  // a dent. What struck shapes it: the nose of a car a band as wide as that
  // car, its flank a long shallow scrape, a post or a tree trunk a narrow V
  // that goes deep and bends the whole car round it, a wall a broad shallow
  // push. A side barrier test at 50 km/h leaves about 25-30 cm in the
  // door, the pole test at 32 km/h as much on a hand's width; at 60-70 km/h
  // a pole reaches the middle of the car. The doors over the crush jam,
  // their glass bursts, the windscreen cracks as the pillar twists, the one
  // sitting on that side is hurt. Returns false where it is no case for it
  // (a bus, a light knock).
  crushSide(parts, sd, k, pz, soft, by) {
    const d = this.def;
    if (d.bike || d.bus || d.armored || d.garbage || d.tram || this.isBoat || !sd) return false;
    const W = this.halfW, L = this.halfL;
    let kind = 'band', z0 = pz, hw = 0.8, D = 0;
    if (by) {
      // (which face of the other car: its nose or tail into this flank, or
      // the two flanks rubbing)
      const fx = Math.sin(by.heading), fz = Math.cos(by.heading), ox = this.x - by.x, oz = this.z - by.z, ol = Math.hypot(ox, oz) || 1;
      const end = Math.abs((ox * fx + oz * fz) / ol) > 0.62;
      if (end) { hw = by.halfW * 0.92; D = (k - 2.5) * 0.07; }
      else { kind = 'rub'; hw = Math.min(L, by.halfL) * 0.85; D = (k - 4) * 0.03; }
    } else {
      const f = DENTS.side ? DENTS.side(this, sd, pz) : null;
      if (f && f.post) { kind = 'post'; z0 = f.z0; hw = 0.3; D = (k - 3.5) * 0.062; }
      else if (f) { kind = 'wall'; z0 = f.z0; hw = Math.max(0.6, f.hw); D = (k - 5) * 0.034; }
      else D = (k - 5) * 0.05;
    }
    const cap = kind === 'post' ? W * 0.95 : kind === 'wall' ? 0.32 : kind === 'rub' ? 0.18 : W * 0.72;
    D = Math.min(cap, D * (soft && !by ? 0.7 : 1));
    if (D < 0.06) return false;
    // The fields along the car (24 samples over its length and a little
    // more), as they are and as this blow leaves them.
    const was = this.sideCrush;
    const n = 24, zA = -L - 0.2, dz = (2 * L + 0.4) / (n - 1);
    const F = { z0: zA, dz, n, I: { 1: was ? was.I[1].slice() : new Float32Array(n), [-1]: was ? was.I[-1].slice() : new Float32Array(n) }, B: was ? was.B.slice() : new Float32Array(n) };
    // (the bend: a pole or a bonnet driven deep pushes the whole section
    // across, the ends holding, so the car takes a banana shape)
    const bend = kind === 'post' ? Math.max(0, D - 0.18) * 0.55 : kind === 'band' ? Math.max(0, D - 0.3) * 0.35 : 0;
    let grew = 0;
    for (let i = 0; i < n; i++) {
      const z = zA + i * dz, u = Math.abs(z - z0);
      const p = kind === 'post' ? Math.exp(-(u / hw) * (u / hw)) * 0.8 + 0.2 * Math.exp(-(u / 0.9) * (u / 0.9))
        : u <= hw ? 1 : u < hw + 0.45 ? 0.5 + 0.5 * Math.cos(Math.PI * (u - hw) / 0.45) : 0;
      const v = D * p;
      if (v > F.I[sd][i]) { grew = Math.max(grew, v - F.I[sd][i]); F.I[sd][i] = v; }
      if (bend > 0) {
        const s = 0.42 * L;
        const t = -sd * bend * Math.exp(-(u / s) * (u / s));
        if (sd * t < sd * F.B[i]) F.B[i] = clamp(t, -0.3, 0.3);
      }
    }
    if (grew < 0.02) return true; // (no deeper than before: it holds)
    if (!crushSide(parts, sd, F, was, W, this.beltY, d.hgt)) return false;
    this.sideCrush = F;
    this.rev++;
    // The doors over it jam shut (or stay as they hang, if already sprung).
    const deepAt = (z) => { const u = (z - zA) / dz, i = clamp(Math.round(u), 0, n - 1); return F.I[sd][i]; };
    let maxDoor = 0;
    for (const dr of this.doors) {
      if (dr.hood || dr.s !== sd) continue;
      const dd = Math.max(deepAt(dr.z0), deepAt((dr.z0 + dr.z1) / 2), deepAt(dr.z1));
      maxDoor = Math.max(maxDoor, dd);
      if (dd > 0.13 && !dr.jammed) { dr.jammed = true; if (!dr.broken) { dr.hold = null; dr.w = 0; dr.a = 0; dr.pivot.rotation.y = 0; } }
      if (dd > 0.08 && dr.glass) this.smashWindow(dr, false);
    }
    // (a blow this hard trips the fuel cut-off: the engine dies, a turn
    // of the key may bring it back)
    if (D > 0.35 && !this.stalled) { this.stalled = true; this.crankT = 0; }
    // (the pillars twist: the windscreen stars; deep, the rear glass too)
    const deep = Math.max(...F.I[sd]);
    if (deep > 0.22) this.crackScreen();
    if (deep > 0.38) this.crackBody();
    // The one sitting on that side takes it (the player's own car: hurt).
    const seat = this.seats && this.seats[0];
    const near = seat ? Math.sign(seat.x || 1) === sd : false;
    this.sideHit = { sd, D, kind, t: 0, near };
    if (DENTS.sideHit) DENTS.sideHit(this, sd, D, kind, near, maxDoor);
    return true;
  }

  // Is the door on this side (front, else any) jammed by a crush?
  doorJammed(side) {
    const d = this.door(side, true);
    return !!(d && d.jammed);
  }

  // A rollover: the roof or a top corner struck the ground (local struck
  // direction sx, sy: sy 1 the roof square on, sx ±1 the side of it, the
  // roof rail; k the blow in m/s). The roof goes down a little more at
  // every blow, deeper on the side that took it, and the glasshouse leans
  // away from it; the glass bursts as the pillars fold. A roll at 60 km/h
  // leaves it a hand lower, two or three rolls on a fast road flatten it to
  // the headrests (a crash-test roof gives way about that much). Returns
  // the world point struck, or null for a body with no roof to crush.
  crushTop(k, sx, sy) {
    const d = this.def;
    if (d.bike || d.bus || d.tram || d.armored || this.isBoat || k < 1.8) return null;
    const H = d.hgt, belt = this.beltY, span = H - belt;
    if (span < 0.2) return null;
    const was = this.roofCrush;
    const side = Math.abs(sx) > 0.25 ? Math.sign(sx) : 0;
    // (square on the roof: mostly down; on the rail: some down, the rest
    // sideways, the pillars of that side folding in)
    const add = Math.max(0, (k - 1.5) * 0.05) * (0.35 + 0.65 * Math.max(0, sy));
    const push = -side * Math.max(0, (k - 1.5) * 0.03) * Math.min(1, Math.abs(sx) * 1.4);
    const now = {
      d: Math.min(span * 0.66, (was ? was.d : 0) + add),
      skew: clamp((was ? was.skew : 0) * 0.7 + side * 0.55 * Math.abs(sx), -0.9, 0.9),
      lean: clamp((was ? was.lean : 0) + push, -0.24, 0.24),
    };
    if (was && now.d < was.d + 0.01 && Math.abs(now.lean - was.lean) < 0.01) return this.roofPoint(sx, sy);
    // (the glass goes down with its frame, crazed or not)
    const parts = this.parts;
    if (!crushRoof(parts, belt, H, this.halfW, now, was)) return null;
    this.roofCrush = now;
    this.rev++;
    // (on its side: the flank takes the road too, the doors pushed in)
    if (Math.abs(sx) > 0.6 && k > 4) {
      const pz = (rand() - 0.5) * this.halfL * 0.8;
      crumple(parts, side * this.halfW, belt * (0.8 + rand() * 0.3), pz, -side, 0, 0.6 + Math.min(0.6, k * 0.04), Math.min(0.3, (k - 3) * 0.02), 0.34);
    }
    // Glass: the windscreen stars first, then the side windows of the
    // struck side burst, then the rest.
    const deep = now.d;
    if (deep > 0.05 || k > 6) this.crackScreen();
    for (const dr of this.doors) {
      if (dr.hood || !dr.glass) continue;
      if (deep > 0.24 || (deep > 0.12 && (!side || dr.s === side)) || (k > 9 && dr.s === side)) this.smashWindow(dr, false);
    }
    if (deep > 0.16) this.crackBody();
    if (deep > 0.3 && !this.screenGone && rand() < 0.5) this.punchScreen();
    return this.roofPoint(sx, sy);
  }

  // The world point on the roof (or its rail on side sx) of this car as it
  // lies now.
  roofPoint(sx, sy) {
    const H = this.def.hgt;
    _rp.set(clamp(sx, -1, 1) * this.halfW * 0.9, this.beltY + (H - this.beltY) * clamp(0.4 + 0.6 * sy, 0.3, 1), 0);
    return this.mesh.localToWorld(_rp);
  }

  // Someone went through the windscreen: there is a hole in it, the rest
  // hangs in crazed pieces (gone, here), glass sprayed ahead.
  punchScreen() {
    const m = this.screenMesh;
    if (!m) { this.crackBody(); return; }
    if (this.screenGone) return;
    this.screenGone = true; this.screenBroken = true; this.cracked = true; this.rev++;
    m.visible = false;
    if (DENTS.shatter) {
      const c = Math.cos(this.heading), s = Math.sin(this.heading), lz = this.halfL * 0.3;
      DENTS.shatter(this, this.x + lz * s, (this.y || 0) + this.def.hgt * 0.8, this.z + lz * c, s, c);
    }
  }

  // Body shop: panels beaten back into shape, new glass and lamps.
  // The driver's from the wheel hub, the passenger's from the dashboard:
  // out in a few hundredths of a second, then sagging as the gas escapes.
  deployAirbags() {
    if (this.bags || !this.steerWheel || this.def.bike || !this.chassis) return;
    const pv = this.steerWheel.parent.position;
    const mk = (x, y, z, s) => {
      const m = new THREE.Mesh(BAG_GEO, BAG_MAT);
      m.position.set(x, y, z); m.scale.setScalar(0.001); m.userData.noBatch = true; m.userData.size = s;
      this.chassis.add(m);
      return m;
    };
    this.bags = { t: 0, list: [mk(pv.x, pv.y + 0.03, pv.z - 0.16, [1, 1.05, 0.6]), mk(-pv.x, pv.y + 0.1, pv.z + 0.03, [1.2, 1, 0.75])] };
    this.rev++;
    if (DENTS.bag) DENTS.bag(this);
  }

  updateBags(dt) {
    const B = this.bags;
    if (!B || B.t >= 3) return;
    B.t += dt;
    const t = B.t, f = t < 0.045 ? t / 0.045 : t < 0.6 ? 1 : Math.max(0.58, 1 - (t - 0.6) * 0.3);
    for (const m of B.list) { const s = m.userData.size; m.scale.set(s[0] * f, s[1] * f, s[2] * f * (t < 0.6 ? 1 : 0.85)); }
  }

  repairBody() {
    if (this.bags) { for (const m of this.bags.list) m.removeFromParent(); this.bags = null; }
    for (const p of this.parts) {
      const g = p.geometry;
      // (back to the shape shared by its type)
      if (g.userData.sharedFrom) { p.geometry = g.userData.sharedFrom; g.dispose(); continue; }
      if (!g.userData.orig) continue;
      g.attributes.position.array.set(g.userData.orig);
      g.userData.base = null;
      g.attributes.position.needsUpdate = true;
      if (g.userData.origN) { g.attributes.normal.array.set(g.userData.origN); g.attributes.normal.needsUpdate = true; }
      g.computeBoundingSphere(); g.userData.grown = false;
    }
    this.rev++;
    if (this.glassBroken || this.screenBroken) { this.glassBroken = this.screenBroken = false; this.setGlassMat(this.glassMat0); }
    if (this.screenGone) { this.screenGone = false; if (this.screenMesh) this.screenMesh.visible = true; }
    this.crushF = this.crushR = null; this.roofCrush = null; this.sideCrush = null; this.sideHit = null;
    this.stalled = false; this.steamT = 0; this.flipT = 0; this.leak = false;
    for (const d of this.doors.concat(this.torn || [])) if (d.glassGone) { d.glassGone = false; if (d.glass) d.glass.visible = true; }
    // (new doors for the ones torn off)
    for (const d of this.torn || []) {
      if (d.panel && DENTS.panelBack) DENTS.panelBack(d);
      const i = LOOSE.indexOf(d.loose);
      if (i >= 0) LOOSE.splice(i, 1);
      if (d.bumper) continue; // (put back below)
      this.chassis.add(d.pivot);
      d.pivot.position.copy(d.home); d.pivot.quaternion.identity();
      d.a = 0; d.w = 0; d.hold = null; d.bangs = 0; d.loose = null;
      this.doors.push(d);
      for (const m of d.holder.children) this.parts.push(m);
    }
    this.torn = null;
    for (const b of this.bumpers) if (b.pivot) this.refitBumper(b);
    this.holeGen = (this.holeGen || 0) + 1; // (the bullet holes go, effects.carHole)
    for (const d of this.doors) { d.broken = false; d.bangs = 0; d.jammed = false; }
    if (this.doors.length) this.closeDoors();
    if (this.headOut.some(Boolean)) { this.headOut.fill(false); this.headBroken = false; for (const m of this.headMeshes) m.material = this.headMat; }
    this.refitWheels();
    this.setFlat(false);
    this.align = 0;
    if (this.bent) {
      for (const w of this.wheels) { w.parent.rotation.z = 0; if (!this.frontWheels.includes(w.parent)) w.parent.rotation.y = 0; }
      this.bent = null;
    }
  }

  // A hard knock square on a corner bends that wheel: it leans, wobbles as
  // it turns, knocks, and the car pulls (a front one bends the steering
  // too: the wheel held off centre to go straight). Until it is repaired.
  bendWheel(hx, hz, k) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    // (where the blow came from, in the car's frame: +x left, +z ahead)
    const dx = hx - this.x, dz = hz - this.z, l = Math.hypot(dx, dz) || 1;
    const ax = (dx * fz - dz * fx) / l, az = (dx * fx + dz * fz) / l;
    let best = -1, bd = 0.82;
    for (let i = 0; i < 4; i++) {
      const p = this.wheels[i].parent.position, pl = Math.hypot(p.x, p.z) || 1;
      const d = (p.x * ax + p.z * az) / pl;
      if (d > bd) { bd = d; best = i; }
    }
    if (best < 0) return -1;
    const b = this.bent || (this.bent = [0, 0, 0, 0]);
    const add = Math.min(0.12, (k - 6.5) * 0.018);
    this.bentWas = b[best];
    if (b[best] >= 0.2 || (this.lostW && this.lostW[best])) return best;
    b[best] = Math.min(0.2, b[best] + add);
    const side = Math.sign(this.wheels[best].parent.position.x) || 1;
    // (the pull: towards the bent side, a rear wheel half as much)
    this.align = Math.max(-0.1, Math.min(0.1, (this.align || 0) + side * add * (best < 2 ? 0.35 : 0.18)));
    this.restKey = null;
    return best;
  }

  // The bent wheels' lean and wobble (with the spin), and their knock.
  bentWheels(dt) {
    const b = this.bent, spd = Math.abs(this.forwardSpeed);
    let knock = 0;
    for (let i = 0; i < 4; i++) {
      if (!b[i] || (this.lostW && this.lostW[i])) continue;
      const s = this.wheels[i], h = s.parent, side = Math.sign(h.position.x) || 1;
      // (the top of the wheel tucked in, swaying once a turn)
      h.rotation.z = -side * (b[i] * 0.8 + b[i] * 0.45 * Math.sin(s.rotation.x));
      const toe = side * b[i] * 0.35 + b[i] * 0.25 * Math.cos(s.rotation.x);
      if (i < 2) h.rotation.y += toe; else h.rotation.y = toe;
      if (b[i] > knock) knock = b[i];
    }
    // A knock each turn of the worst wheel, near the player only.
    if (knock > 0.07 && spd > 1 && spd < 18 && this.driver === 'player') {
      this.knockPh = (this.knockPh || 0) + (spd / (2 * Math.PI * this.wheelR)) * dt;
      if (this.knockPh >= 1) { this.knockPh -= 1; this.knocked = knock; } // (player.updateDriving plays it)
    }
  }

  // Tyres burst by a spike strip (or put back on by a mechanic).
  setFlat(on) {
    if (on && this.tune && this.tune.runFlat) return;
    this.flat = !!on;
    this.flatPull = on ? (Math.random() < 0.5 ? -0.25 : 0.25) : 0;
    this.flatW = on ? [true, true, true, true] : null;
    for (const w of this.wheels || []) w.scale.set(1, on ? 0.72 : 1, on ? 0.72 : 1);
  }

  // One tyre shot out: the car pulls to that side and that wheel slides.
  burstTyre(i) {
    if (this.def.bike || !this.wheels[i] || (this.flatW && this.flatW[i])) return false;
    // (run-flat tyres from the body shop: a hole, and it rolls on)
    if (this.tune && this.tune.runFlat) return false;
    this.flatW = this.flatW || [false, false, false, false];
    this.flatW[i] = true;
    this.wheels[i].scale.set(1, 0.78, 0.78);
    // (the rim sits lower: pull towards the burst side)
    this.flatPull = (this.flatPull || 0) + (i % 2 ? -0.12 : 0.12);
    if (this.flatW.every(Boolean)) this.flat = true;
    return true;
  }

  // Torn off in a crash (kick: how hard, m/s): the wheel goes its own way
  // (DENTS.wheelOff makes it a body of the physics engine, systems/
  // looseWheels.js) and the hub is left with its bare brake disc, half the
  // tyre's radius: the corner drops onto it, the disc grinds on the road in
  // sparks, drags and pulls the car to that side (carDynamics.js reads
  // lostW). The body shop puts a new one on.
  loseWheel(i, kick = 3) {
    const s = this.wheels && this.wheels[i];
    if (!s || this.def.bike || (this.lostW && this.lostW[i]) || !this.mesh.parent) return false;
    if (DENTS.wheelOff) DENTS.wheelOff(this, i, kick);
    this.lostW = this.lostW || [false, false, false, false];
    this.lostW[i] = true;
    this.lostN = (this.lostN || 0) + 1;
    // (the grinding: the rims' sparks and scrape, effects.rimSparks)
    this.flatW = this.flatW || [false, false, false, false];
    this.flatW[i] = true;
    const side = Math.sign(s.parent.position.x) || 1;
    this.flatPull = (this.flatPull || 0) + side * (i < 2 ? 0.22 : 0.12);
    s.userData.worn = s.children.filter((c) => c.visible);
    for (const c of s.userData.worn) c.visible = false;
    const rd = this.wheelR * 0.5;
    let geo = DISC_GEO.get(rd);
    if (!geo) {
      geo = new THREE.CylinderGeometry(rd, rd, 0.035, 22, 1);
      geo.rotateZ(Math.PI / 2);
      geo.userData.shared = true;
      DISC_GEO.set(rd, geo);
    }
    const disc = new THREE.Mesh(geo, CAR_MAT.brake);
    disc.castShadow = true;
    disc.position.x = -side * 0.03;
    s.add(disc);
    s.userData.disc = disc;
    if (this.bent) this.bent[i] = 0;
    s.parent.rotation.z = 0;
    // (off the engine's wheels, the arcade model shows the drop: the
    // hub at the disc's height, the body leaning onto that corner)
    const drop = this.wheelR - rd, p = s.parent.position;
    const T = this.lostT || (this.lostT = { p: 0, r: 0, y: 0 });
    T.p += Math.sign(p.z) * drop / Math.max(1, 2 * Math.abs(p.z));
    T.r -= side * drop / Math.max(0.8, 2 * Math.abs(p.x));
    T.y -= drop * 0.25;
    if (!this.dyn) p.y = this.wheelR - drop;
    this.rev++;
    this.restKey = null;
    return true;
  }

  // A new wheel on each bare hub (the body shop, a mechanic).
  refitWheels() {
    if (!this.lostW) return;
    for (let i = 0; i < 4; i++) {
      const s = this.wheels[i];
      if (!this.lostW[i] || !s) continue;
      for (const c of s.userData.worn || []) c.visible = true;
      if (s.userData.disc) s.userData.disc.removeFromParent();
      s.userData.disc = null; s.userData.worn = null;
      if (!this.dyn) s.parent.position.y = this.wheelR;
    }
    this.lostW = null; this.lostN = 0; this.lostT = null;
    this.rev++;
  }

  // Glass by the pane. The windscreen (laminated) stars and holds; a side
  // window (toughened) bursts into little cubes and is gone; the rest of the
  // glass cracks. Each returns whether anything broke.
  crackGlass() { return this.crackScreen(); }

  crackScreen() {
    const m = this.screenMesh;
    if (!m) return this.crackBody();
    if (this.screenBroken) return false;
    this.screenBroken = true; this.cracked = true; this.rev++;
    m.material = CAR_MAT.glassBroken;
    return true;
  }

  crackBody() {
    if (!this.glassMesh || this.glassBroken) return false;
    this.glassBroken = true; this.cracked = true; this.rev++;
    this.glassMesh.material = CAR_MAT.glassBroken;
    return true;
  }

  // A side window gone (shards: the cubes fly and fall, a crash throws its
  // own).
  smashWindow(d, shards = true) {
    if (!d || !d.glass) return this.crackBody();
    if (d.glassGone) return false;
    d.glassGone = true; d.glass.visible = false; this.rev++;
    if (shards && DENTS.shatter) {
      const c = Math.cos(this.heading), s = Math.sin(this.heading);
      const lx = d.s * this.halfW * 0.92, lz = (d.z0 + d.z1) / 2;
      DENTS.shatter(this, this.x + lx * c + lz * s, (this.y || 0) + this.def.hgt * 0.72, this.z - lx * s + lz * c, d.s * c, -d.s * s);
    }
    return true;
  }

  // A headlamp smashed (0 left, 1 right): dark, and its beam gone.
  breakLamp(i) {
    const m = this.headMeshes[i];
    if (!m || this.headOut[i]) return false;
    this.headOut[i] = true; this.rev++;
    m.material = CAR_MAT.lampBroken;
    this.headBroken = this.headOut.every(Boolean);
    return true;
  }

  // A shot at the nose: a lamp if it hit near one.
  lampAt(wx, wy, wz) {
    if (!this.headMeshes.length || wy - (this.y || 0) > this.def.hgt * 0.62) return false;
    const dx = wx - this.x, dz = wz - this.z;
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (lz < this.halfL * 0.72 || Math.abs(lx) < this.halfW * 0.3) return false;
    return this.breakLamp(this.headMeshes.length < 2 || lx > 0 ? 0 : 1);
  }

  // Is the window on that side open to the air (gone, or no doors)?
  windowGone(side) {
    const d = this.doors.find((x) => x.s === side && x.front) || null;
    return d ? !!d.glassGone : this.glassBroken;
  }

  // A shot or a blow on the glass at a world point: which pane it is.
  breakGlassAt(wx, wz) {
    const dx = wx - this.x, dz = wz - this.z;
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) > this.halfW * 0.6) {
      const d = this.doors.find((x) => !x.hood && x.s === Math.sign(lx) && lz > x.z0 - 0.05 && lz < x.z1 + 0.05);
      if (d) return this.smashWindow(d);
    }
    if (lz > 0 && Math.abs(lx) < this.halfW * 0.8) return this.crackScreen();
    return this.crackBody();
  }

  setGlassMat(m) {
    this.glassMesh.material = m;
    if (this.screenMesh) this.screenMesh.material = m;
    for (const d of this.doors) if (d.glass) d.glass.material = m;
  }

  // ---- Doors ---------------------------------------------------------------
  // side 1 = left (the driver's), -1 = right; front or rear door.
  door(side, front = true) { return this.doors.find((d) => d.s === side && d.front === front) || this.doors.find((d) => d.s === side) || null; }

  // The bonnet (on the doors list, hinged at the windscreen), or null.
  get hood() { return this.doors.find((d) => d.hood && !d.boot) || null; }
  get boot() { return this.doors.find((d) => d.boot) || null; }

  // Opened by a hand and held open for `hold` seconds, then pushed shut.
  openDoor(side, front = true, hold = 1) {
    const d = this.door(side, front);
    if (!d || d.jammed) return null;
    d.hold = d.max; d.holdT = hold;
    this.doorBusy = true;
    return d;
  }

  // Shoved open and let go (a dive out, people running away): it stays
  // open, swings as the car moves and slams when the car drives off.
  flingDoor(side, front = true, w = 3) {
    const d = this.door(side, front);
    if (!d || d.jammed) return null;
    d.hold = null; d.w = Math.max(d.w, w); d.a = Math.max(d.a, 0.05);
    this.doorBusy = true;
    return d;
  }

  // Every open door pushed shut.
  closeDoors() {
    for (const d of this.doors) if ((d.a > 0 || d.hold) && !(d.hood && d.broken)) { d.hold = 0; d.holdT = 0; this.doorBusy = true; }
  }

  // Ripped off its hinges (struck wide open, or banging at speed): the door
  // flies off with the car's speed and lies in the road.
  tearDoor(d, kick = 2, lift = 0) {
    const scene = this.mesh.parent;
    if (!scene || !d) return;
    d.pivot.updateWorldMatrix(true, false);
    scene.attach(d.pivot);
    this.doors.splice(this.doors.indexOf(d), 1);
    for (const m of d.holder.children) { const i = this.parts.indexOf(m); if (i >= 0) this.parts.splice(i, 1); }
    const c = Math.cos(this.heading), sn = Math.sin(this.heading), out = d.s * kick;
    // (how high the hinge lies once the door is flat, outer face up: the
    // flank's curve and the glass hang below it; the bonnet lies as it sat,
    // its nose lower than its hinge)
    let lo = 0;
    for (const m of d.holder.children) {
      const g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      lo = Math.max(lo, d.hood ? d.home.y - g.boundingBox.min.y : d.s > 0 ? d.home.x - g.boundingBox.min.x : g.boundingBox.max.x - d.home.x);
    }
    (this.torn || (this.torn = [])).push(d);
    this.rev++;
    // A body of the physics engine when it is there (systems/loosePanels.js):
    // it flies, flutters, slides and lies where the street lets it.
    if (DENTS.panelOff && DENTS.panelOff(this, d, kick, lift)) { if (DENTS.slam) DENTS.slam(this, d); return; }
    // (a bonnet torn off by the wind sails up and back over the roof)
    const air = d.hood ? 0.45 : 0.7, up = d.hood ? 2.5 + Math.abs(this.forwardSpeed) * 0.12 : 1.2;
    LOOSE.push(d.loose = {
      obj: d.pivot, s: d.s, t: 0, floor: Math.min(d.hood ? 0.5 : 0.4, lo) + 0.02,
      vx: this.vx * air + c * out, vy: up + lift + Math.random() * 1.5, vz: this.vz * air - sn * out,
      wx: (Math.random() - 0.5) * 8, wy: (Math.random() - 0.5) * 6, wz: (Math.random() - 0.5) * 8,
      x: d.pivot.position.x, z: d.pivot.position.z,
    });
    this.rev++;
    if (DENTS.slam) DENTS.slam(this, d);
  }

  updateDoors(dt) {
    if (!this.doors.length || dt <= 0) return false;
    const vF = this.forwardSpeed, aF = (vF - (this.doorVF ?? vF)) / dt;
    this.doorVF = vF;
    let busy = false;
    for (const d of this.doors) {
      if (d.hold !== null) {
        // Held: a firm hand towards the angle wanted.
        if ((d.holdT -= dt) <= 0 && d.hold > 0) d.hold = 0;
        d.w += ((d.hold - d.a) * 60 - d.w * 13) * dt;
      } else if (d.hood) {
        // A sprung bonnet: its weight holds it down on the safety catch, the
        // wind under its nose lifts it at speed, flapping, then throws it
        // against the windscreen.
        if (d.broken) {
          const v = Math.max(0, vF), t = (d.ft = (d.ft || 0) + dt * (4 + v * 0.6));
          const gust = 1 + 0.4 * Math.sin(t * 2.3) * Math.sin(t * 0.71 + 1);
          // (a boot lid gets no wind under it: the road's bumps bounce it,
          // braking throws it up, speeding up slams it)
          const F = d.boot
            ? Math.abs(vF) * 0.35 * gust * (Math.sin(t * 7.3) + 0.4) - 5.5 * Math.cos(d.a) - clamp(aF, -12, 12) * 0.5
            : v * v * (0.0105 + Math.sin(d.a) * 0.02) * gust - 5.5 * Math.cos(d.a) - clamp(aF, -12, 12) * 0.15;
          if (d.a <= 0.031 && d.w <= 0.05 && F <= 0) { d.a = 0.03; d.w = 0; }
          else d.w += (F - d.w * 1.4) * dt;
        }
      } else if (d.a > 0 || d.w !== 0) {
        // Swinging free on its hinge: the car's speeding up and the wind
        // push it shut, braking swings it open.
        d.w += (-clamp(aF, -12, 12) * 0.55 - vF * Math.abs(vF) * 0.01 - d.w * 1.2) * dt;
      }
      d.a += d.w * dt;
      if (d.a > d.max) {
        // Against its stop: banged hard enough, often enough, it gives.
        if (d.w > 3 && d.hold === null && (d.bangs = (d.bangs || 0) + 1) >= (d.hood ? 4 : 3)) { this.tearDoor(d, 1); busy = true; continue; }
        if (d.hood && d.w > 1.5 && DENTS.slam) DENTS.slam(this, d);
        d.a = d.max; d.w = -Math.abs(d.w) * 0.3;
      }
      if (d.a <= 0) {
        if (d.broken && d.hold === null) {
          // The lock is gone: it bangs on the frame and swings back out.
          if (d.w < -1.2 && DENTS.slam) DENTS.slam(this, d);
          d.a = 0.03; d.w = Math.abs(d.w) * 0.45;
        } else {
          // Shut: a slam when it comes in hard.
          if (d.w < -1.2 && DENTS.slam) DENTS.slam(this, d);
          d.a = 0; d.w = 0;
          if (d.hold === 0) d.hold = null;
        }
      }
      if (Math.abs(d.w) < 0.02 && d.hold === null) d.w = 0;
      if (d.hood) d.pivot.rotation.x = d.boot ? d.a : -d.a;
      else d.pivot.rotation.y = -d.s * d.a;
      if (d.hold !== null || d.w !== 0) busy = true;
    }
    this.doorBusy = busy;
    return busy;
  }

  // ---- Bumpers -------------------------------------------------------------
  // A blow (dent): one square on an end springs the clips at the corner
  // struck, a harder one leaves the bumper hanging from the other corner, a
  // very hard one (or any blow on one already hanging) tears it off. A hard
  // knock on a flank near an end pops that end's corner.
  knockBumpers(side, px, pz, k, by) {
    const W = this.halfW, L = this.halfL;
    const e = Math.sign(pz) || 1, b = this.bumpers.find((x) => x.e === e);
    if (!b || b.state === 3) return;
    const h = Math.abs(px) > W * 0.2 ? Math.sign(px) : b.state ? b.h : Math.random() < 0.5 ? 1 : -1;
    if (side) {
      if (Math.abs(pz) < L - 0.8 || k < 7) return;
      if (b.state === 2 && k > 9) this.tearBumper(b, 1 + k * 0.06);
      else if (Math.random() < 0.65) this.loosenBumper(b, h, k > 12 || b.state === 1);
      return;
    }
    // (another car is softer than a wall: it takes some of the blow)
    const kk = by ? k * 1.25 : k;
    if (b.state === 2) { if (kk > 6.5) this.tearBumper(b, 1 + kk * 0.08); return; }
    const deep = (e > 0 ? this.crushF : this.crushR);
    const r = Math.random();
    if (kk > 15 && r < clamp((kk - 15) / 14, 0, 0.5)) this.tearBumper(b, 1.5 + kk * 0.08);
    else if (kk > 10 || (deep && deep.d > 0.3)) this.loosenBumper(b, h, r < clamp(0.35 + (kk - 10) * 0.08, 0.35, 0.9) || b.state === 1);
    else if (kk > 6.5 && r < 0.4 + (kk - 6.5) * 0.12) this.loosenBumper(b, h, b.state === 1 && kk > 8);
  }

  // Sprung at the corner h (+1 the left): the clips there gone, it stands
  // out a little and shakes (hang: it drops from the other corner).
  loosenBumper(b, h, hang) {
    if (!b || b.state === 3 || b.state >= (hang ? 2 : 1)) return;
    if (!b.pivot && !this.cutBumper(b)) return;
    if (b.state === 0) {
      b.h = h || 1;
      const H = b.hold, z = H.z - b.e * (b.shift || 0);
      b.pivot.position.set(-b.h * H.x, H.y, z);
      b.holder.position.set(b.h * H.x, -H.y, -z);
      b.a = 0; b.w = 0; b.b = 0; b.wb = 0;
    }
    b.state = hang ? 2 : 1;
    this.bumpLoose = this.bumpers.filter((x) => x.state === 1 || x.state === 2).length;
    b.wear = 0;
    b.lim = hang ? 80 + Math.random() * 240 : 60 + Math.random() * 240;
    if (hang) b.w = Math.max(b.w, 1 + Math.random() * 2);
    this.bumperBusy = true;
    this.rev++;
    if (DENTS.bumper) DENTS.bumper(this, b, hang ? 'hang' : 'pop');
  }

  // Off: a body of the physics engine where there is room for it
  // (systems/loosePanels.js), else it hangs on (against a wall); without
  // the engine, it falls the old way.
  tearBumper(b, kick = 1, lift = 0) {
    const scene = this.mesh.parent;
    if (!scene || !b || b.state === 3) return false;
    if (!b.pivot && !this.cutBumper(b)) return false;
    b.pivot.updateWorldMatrix(true, true);
    const was = b.state;
    b.state = 3;
    this.bumpLoose = this.bumpers.filter((x) => x.state === 1 || x.state === 2).length;
    const mine = b.holder.children.filter((m) => this.parts.includes(m));
    for (const m of mine) this.parts.splice(this.parts.indexOf(m), 1);
    (this.torn || (this.torn = [])).push(b);
    this.rev++;
    if (DENTS.panelOff) {
      if (DENTS.panelOff(this, b, kick, lift)) { b.drag = null; this.bumpDrag = null; if (DENTS.bumper) DENTS.bumper(this, b, 'off'); return true; }
      if (DENTS.panelWhy && DENTS.panelWhy() === 'wall') {
        // (no room: it stays on, hanging)
        b.state = was; this.torn.pop(); this.parts.push(...mine);
        if (was < 2) { b.state = 0; this.loosenBumper(b, b.h, true); }
        this.bumpLoose = this.bumpers.filter((x) => x.state === 1 || x.state === 2).length;
        this.bumperBusy = true;
        return false;
      }
    }
    scene.attach(b.pivot);
    const c = Math.cos(this.heading), sn = Math.sin(this.heading), out = b.e * kick;
    LOOSE.push(b.loose = {
      obj: b.pivot, s: 0, t: 0, floor: 0.12,
      vx: this.vx * 0.6 + sn * out, vy: 0.6 + lift + Math.random(), vz: this.vz * 0.6 + c * out,
      wx: (Math.random() - 0.5) * 6, wy: (Math.random() - 0.5) * 4, wz: (Math.random() - 0.5) * 6,
      x: b.pivot.position.x, z: b.pivot.position.z,
    });
    this.bumpDrag = null;
    if (DENTS.bumper) DENTS.bumper(this, b, 'off');
    return true;
  }

  // Cut out of the shell as it is now (dents and all): each kind of the
  // body's meshes loses the bumper's part to a mesh of its own on the
  // bumper's pivot (the body keeps the shape it was built from, for the
  // garage: repairBody puts it back). False when there is nothing there.
  cutBumper(b) {
    const pivot = new THREE.Group(), holder = new THREE.Group();
    pivot.add(holder);
    let any = false;
    // (folded back by a crash: the fold is nearly all of it at the bumper)
    const cr = b.e > 0 ? this.crushF : this.crushR, shift = cr ? cr.d * 0.9 : 0;
    b.shift = shift;
    for (const k of ['paint', 'grille', 'trim', 'dark']) {
      const m = b.shell[k];
      if (!m || m.parent !== this.chassis) continue;
      const old = m.geometry, r = splitBumper(old, b.spec, k, shift);
      if (!r.part) continue;
      const from = old.userData.shared ? old : old.userData.sharedFrom || old;
      r.body.userData.sharedFrom = from;
      if (old !== from) old.dispose();
      m.geometry = r.body;
      const pm = new THREE.Mesh(r.part, m.material);
      pm.castShadow = m.castShadow; pm.receiveShadow = true;
      pm.userData.bumperPart = true;
      holder.add(pm);
      this.parts.push(pm);
      any = true;
    }
    if (!any) return false;
    if (b.plate) { holder.add(b.plate); b.plate.userData.plate = true; }
    this.chassis.add(pivot);
    b.pivot = pivot; b.holder = holder;
    this.rev++;
    return true;
  }

  // Back on (a garage): the pieces go, the body has its whole shell again
  // (repairBody), the plate goes back on it.
  refitBumper(b) {
    if (b.pivot) {
      if (b.state === 3 && b.panel && DENTS.panelBack) DENTS.panelBack(b);
      for (const m of [...b.holder.children]) {
        if (m === b.plate) continue;
        const i = this.parts.indexOf(m);
        if (i >= 0) this.parts.splice(i, 1);
        m.removeFromParent();
        if (m.geometry) m.geometry.dispose();
      }
      if (b.plate) this.chassis.add(b.plate);
      b.pivot.removeFromParent();
      b.pivot = b.holder = null;
    }
    b.state = 0; b.a = b.w = b.b = b.wb = 0; b.wear = 0; b.drag = null; b.loose = null;
    this.bumpDrag = null;
    this.bumpLoose = this.bumpers.filter((x) => x.state === 1 || x.state === 2).length;
    this.rev++;
  }

  // Each frame while one is sprung or hanging: the loose end on its corner
  // like a pendulum (gravity, the car's ups and downs), stopped by the
  // body above and the road below; on the road it drags, back along the
  // car with the speed (a rear one trails out behind, a front one is
  // pushed under the wing, reversing swings it out), scrapes in sparks and
  // wears its last clip through. Returns whether any moves.
  updateBumpers(dt) {
    if (dt <= 0) return true;
    const ch = this.chassis, vF = this.forwardSpeed, sp = Math.abs(vF);
    ch.updateWorldMatrix(true, false);
    const M = ch.matrixWorld.elements;
    // (the world height of the car's middle, for its accelerations)
    const hy = M[13];
    const vy = this.bumpVY0 === undefined ? 0 : (hy - this.bumpY0) / dt;
    const ay = this.bumpVY0 === undefined ? 0 : clamp((vy - this.bumpVY0) / dt, -40, 40);
    this.bumpY0 = hy; this.bumpVY0 = vy;
    const geff = Math.max(0, 9.81 + ay);
    let busy = false, drag = null;
    for (const b of this.bumpers) {
      if (b.state === 0 || b.state === 3) continue;
      const h = b.h, H = b.hold, P = b.pivot.position;
      if (b.state === 1) {
        // Sprung: held at its other clips, it stands out a finger's width,
        // a little low, and buzzes with the road and the wind.
        const buzz = Math.min(1, sp / 14) * (Math.random() - 0.5) * 60 - ay * 0.04;
        b.w += ((0.03 - b.a) * 260 - b.w * 9 + buzz) * dt;
        b.a = clamp(b.a + b.w * dt, 0, 0.08);
        b.wb += ((-b.e * 0.035 - b.b) * 260 - b.wb * 9) * dt;
        b.b += b.wb * dt;
        b.wear += sp * dt * (1 + Math.abs(ay) / 12);
        if (b.wear > b.lim || (Math.abs(ay) > 28 && Math.random() < 0.3)) this.loosenBumper(b, h, true);
      } else {
        // Hanging: the arm from the corner that holds to the lowest point of
        // the loose end, in the car's frame; its height in the world for a
        // droop a, solved for the road.
        const dx = h * (b.low.x + H.x), dy = b.low.y - H.y, dz = b.low.z - H.z;
        const c1 = M[1], c2 = M[5], c3 = M[9];
        const py = M[13] + c1 * P.x + c2 * P.y + c3 * P.z;
        const lowY = (a) => {
          const th = -h * a, cs = Math.cos(th), sn = Math.sin(th);
          return py + c1 * (dx * cs - dy * sn) + c2 * (dx * sn + dy * cs) + c3 * dz;
        };
        // (the droop where it meets the road, by halves; none if it never does)
        let aG = 1.3;
        if (lowY(0) <= 0.03) aG = 0;
        else if (lowY(1.3) < 0.03) {
          let lo = 0, hi = 1.3;
          for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (lowY(m) > 0.03) lo = m; else hi = m; }
          aG = lo;
        }
        // Gravity on it as a rod from the corner (its middle halfway out):
        // α = −(3 g / A²)·d(y_mid)/da.
        const th = -h * b.a, cs = Math.cos(th), sn = Math.sin(th);
        const dYda = c1 * h * (dx * sn + dy * cs) + c2 * -h * (dx * cs - dy * sn);
        const A2 = dx * dx + dy * dy;
        b.w += (-(3 * geff / A2) * 0.5 * dYda - b.w * 1.6) * dt;
        b.a += b.w * dt;
        let touch = false;
        if (b.a >= aG - 0.004) {
          // On the road: it bounces a little, then lies on it.
          if (b.w > 4.5 && sp > 3 && Math.random() < 0.25) { this.tearBumper(b, 0.5); continue; }
          if (b.w > 1.2 && DENTS.bumper) DENTS.bumper(this, b, 'bang', b.w);
          b.a = aG; b.w = b.w > 1 ? -b.w * 0.25 : 0;
          touch = true;
        }
        if (b.a < 0) { b.a = 0; if (b.w < -1.5 && DENTS.bumper) DENTS.bumper(this, b, 'bang', -b.w * 0.5); b.w = Math.abs(b.w) * 0.2; }
        // The swing along the car: the road's grip on the dragging end, the
        // air on one that hangs free.
        // (lying still, its loose end sags out off the wing)
        const want = touch ? clamp(-b.e * 0.1 + vF * 0.06, -0.7, 0.7) : clamp(vF * Math.abs(vF) * (b.e > 0 ? 0.0012 : 0.0004), -0.3, 0.3);
        const bLo = b.e > 0 ? -0.38 : -0.08, bHi = b.e > 0 ? 0.06 : 0.55;
        b.wb += ((clamp(want, bLo, bHi) - b.b) * (touch ? 14 : 6) - b.wb * 4.5) * dt;
        b.b = clamp(b.b + b.wb * dt, bLo, bHi);
        if ((b.b === bLo || b.b === bHi) && Math.abs(b.wb) > 0) b.wb *= -0.2;
        // Dragging: sparks off its steel clips, the scrape; its last clip
        // wears through (sooner the faster), a hard knock throws it off.
        b.wear += sp * dt * (touch ? 1 : 0.25);
        if (touch && sp > 1.5) {
          // (the end's point on the road, in the world: the arm turned by
          // the droop, then the swing, from the corner)
          const t1 = -h * b.a, x1 = dx * Math.cos(t1) - dy * Math.sin(t1), y1 = dx * Math.sin(t1) + dy * Math.cos(t1);
          const t2 = h * b.b, lx = P.x + x1 * Math.cos(t2) + dz * Math.sin(t2), lz = P.z - x1 * Math.sin(t2) + dz * Math.cos(t2), ly = P.y + y1;
          drag = { x: M[0] * lx + M[4] * ly + M[8] * lz + M[12], y: M[1] * lx + M[5] * ly + M[9] * lz + M[13], z: M[2] * lx + M[6] * ly + M[10] * lz + M[14], sp, b };
        }
        if (b.wear > b.lim || (touch && sp > 19 && Math.random() < dt * 0.6)) { this.tearBumper(b, 0.3); continue; }
      }
      b.pivot.rotation.set(0, h * b.b, -h * b.a);
      // (still: the car standing, the piece at rest)
      if (sp > 0.05 || Math.abs(ay) > 0.5 || Math.abs(b.w) > 0.02 || Math.abs(b.wb) > 0.02 || Math.abs(b.b - (b.restB ?? b.b)) > 1e-4) busy = true;
      b.restB = b.b;
    }
    this.bumpDrag = drag;
    this.bumperBusy = busy;
    return busy;
  }

  // Which tyre (0-3) a world point is on, or -1.
  tyreAt(px, py, pz) {
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    const dx = px - this.x, dz = pz - this.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c, ly = py - (this.y || 0);
    for (let i = 0; i < this.wheels.length; i++) {
      const h = this.wheels[i].parent.position;
      if (Math.hypot(lx - h.x, lz - h.z, ly - this.wheelR) < this.wheelR + 0.14 && Math.abs(lx) > this.halfW - 0.45) return i;
    }
    return -1;
  }

  explode() {
    for (let i = 0; i < 4; i++) {
      const a = Math.random() * Math.PI * 2;
      this.dent(this.x + Math.cos(a) * 3, this.z + Math.sin(a) * 3, 12, true);
    }
    this.dead = true;
    this.health = 0;
    for (const p of this.parts) p.material = sharedMat.burnt;
    for (const w of this.wheels) w.traverse((o) => { if (o.isMesh) o.material = sharedMat.burnt; });
    this.bodyMat = sharedMat.burnt;
    // The blast throws the panels: the bonnet always, the boot often, a door
    // now and then (high and wide); the others hang open, sprung; no window
    // is left.
    for (const d of this.doors.slice()) {
      if (d.glass) { d.glassGone = true; d.glass.visible = false; }
      const p = d.boot ? 0.7 : d.hood ? 1 : 0.35;
      if (Math.random() < p) this.tearDoor(d, d.hood ? 2 : 4 + Math.random() * 3, 3 + Math.random() * 4);
      else { d.broken = true; d.hold = null; d.w = Math.max(d.w, 3 + Math.random() * 3); d.a = Math.max(d.a, 0.05); }
    }
    this.doorBusy = this.doors.length > 0;
    // (the bumpers: blown off, or left hanging)
    for (const b of this.bumpers) {
      if (b.state === 3) continue;
      if (Math.random() < 0.55) this.tearBumper(b, 3 + Math.random() * 3, 2 + Math.random() * 3);
      else this.loosenBumper(b, Math.random() < 0.5 ? 1 : -1, true);
    }
  }

  // Occupants sit in the seats as children of the chassis, so they follow
  // the suspension. Vans (no modelled cabin) keep them out of sight.
  seat(h, idx, dt = 0) {
    const s = this.seats && this.seats[Math.min(idx, this.seats.length - 1)];
    const r = h.root;
    if (!s || this.dead) { r.visible = false; return; }
    if (r.parent !== this.chassis) this.chassis.add(r);
    r.visible = true;
    r.position.set(s.x, s.y - 0.5 * r.scale.y, s.z);
    r.rotation.set(0, 0, 0);
    h.steer = idx === 0 ? (this.steerK ?? this.steerAngle) : 0;
    h.passenger = idx > 0 && !this.def.bike;
    // (how far the floor is under the seat, in the rig's units: low cars
    // fold the legs less, so the feet stay on the floor and not under the car)
    h.seatDrop = s.fy !== undefined && !this.def.bike ? (s.y - s.fy) / (r.scale.y || 1) : null;
    h.latG = this.latG || 0; h.lonG = this.lonG || 0;
    // Backing up: the driver looks over the shoulder (smoothed).
    h.revK = (h.revK || 0) + ((idx === 0 && this.forwardSpeed < -0.8 ? 1 : 0) - (h.revK || 0)) * Math.min(1, (dt || 1 / 30) * 5);
    if (h.carry && h.carry.length && !h.carryHidden && !this.def.bike) h.hideCarry(true);
    if (this.def.skate) { h.scootDown = this.footDown || 0; h.skatePush = this.pushK || 0; h.skatePh = this.pushPh || 0; h.ollieK = this.ollieK || 0; h.animate(dt, 0, 'skate'); return; }
    if (this.def.scoot) { h.scootDown = this.footDown || 0; h.animate(dt, 0, 'scoot'); return; }
    if (this.def.cycle) { this.pedalPose(h, r); h.animate(dt, 0, 'pedal'); return; }
    h.grip = null;
    // (on two wheels, a helmet: the law here)
    if (this.def.bike && !h.helmetOn && h.setHelmet) h.setHelmet(true, this.def.police ? 0xf2f2f0 : Math.random() < 0.35 ? this.paint : Math.random() < 0.6 ? 0x111214 : 0xe8e8e6);
    h.animate(dt, 0, this.def.bike ? (idx === 0 ? 'ride' : 'pillion') : 'drive');
    // (only where it shows: the realistic body near the camera)
    if (idx === 0 && this.steerWheel && (h.avatar || h.hero) && !this.def.bike && !(h.hotwireK > 0.05) && !h.handsUp && !(h.gestT > 0) && !h.drivePhone && h.driveAim == null && !this.dead) this.gripWheel(h, dt || 1 / 30);
  }

  // Both hands on the steering wheel rim (two-bone arm, upper arm 0.28 and
  // forearm to the grip 0.3 of the rig), carried round as it turns up to
  // about a quarter turn, then sliding on the rim.
  gripWheel(h, dt = 1 / 30) {
    const w = this.steerWheel, pv = w.parent;
    _gm.identity();
    for (let o = h.hips; o && o !== this.chassis; o = o.parent) { o.updateMatrix(); _gm.premultiply(o.matrix); }
    _gi.copy(_gm).invert(); // chassis → hips
    pv.updateMatrix();
    const tw = w.rotation.z, R = 0.165, L1 = 0.28, L2 = 0.3;
    // Push-pull steering: each hand holds a point of the rim and is carried
    // round with it; past about 60° it lets go and takes the rim again
    // further back (one hand at a time, the other holding on), and with the
    // wheel back near straight the hands return to ten to two. H.a: the rim
    // point each hand holds (wheel frame), H.t: time left re-gripping.
    let H = h.hoh;
    if (!H) H = h.hoh = { a: [0.55, Math.PI - 0.55], t: [0, 0], from: [0, 0], wheel: null, gear: 0, shiftT: 0, shiftCd: 0 };
    if (H.wheel !== this) { H.wheel = this; H.a[0] = 0.55 - tw; H.a[1] = Math.PI - 0.55 - tw; H.t[0] = H.t[1] = 0; H.gear = 0; H.shiftT = 0; }
    // A gear change: the right hand drops to the lever and back (the engine's
    // own gearbox on the simulated cars; by speed for the others).
    let gear = this.dyn && this.dyn.gear != null ? this.dyn.gear : 0;
    if (!this.dyn) {
      const sp = this.forwardSpeed;
      gear = sp < -0.5 ? -1 : sp < 0.5 ? H.gear || 1 : sp < 5.5 ? 1 : sp < 10 ? 2 : sp < 15 ? 3 : sp < 21 ? 4 : 5;
    }
    H.shiftCd -= dt;
    if (gear !== H.gear) {
      if (H.gear !== 0 && gear !== 0 && this.leverAt && H.shiftCd <= 0 && Math.abs(tw) < 1.2) { H.shiftT = 0.5; H.shiftCd = 1.1; }
      H.gear = gear;
    }
    const shiftK = H.shiftT > 0 ? (H.shiftT -= dt, H.shiftT > 0.36 ? (0.5 - H.shiftT) / 0.14 : H.shiftT < 0.15 ? Math.max(0, H.shiftT) / 0.15 : 1) : 0;
    const LIM = 1.05, REL = 0.24;
    for (let i = 0; i < 2; i++) {
      const base = i === 0 ? 0.55 : Math.PI - 0.55, disp = H.a[i] + tw - base, o = 1 - i;
      if (H.t[i] > 0) H.t[i] -= dt;
      else if (Math.abs(disp) > LIM && !(H.t[o] > 0) && shiftK === 0) {
        H.from[i] = H.a[i] + tw; H.a[i] = base - Math.sign(disp) * 0.45 - tw; H.t[i] = REL;
      } else if (Math.abs(disp) > LIM + 0.2) H.a[i] = base + Math.sign(disp) * (LIM + 0.2) - tw; // (sliding on the rim)
      else if (Math.abs(tw) < 0.25 && Math.abs(disp) > 0.4 && !(H.t[o] > 0)) {
        H.from[i] = H.a[i] + tw; H.a[i] = base - tw; H.t[i] = REL;
      }
    }
    // (world points too, for the realistic avatar's own arms: avatar.js hands())
    pv.updateWorldMatrix(true, false);
    const grip = h.grip || (h.gripPts = h.gripPts || [new THREE.Vector3(), new THREE.Vector3()]);
    h.grip = grip;
    let gi = 0;
    for (const [arm, elbow] of [[h.armL, h.elbowL], [h.armR, h.elbowR]]) {
      const sgn = Math.sign(arm.position.x) || 1, i = sgn > 0 ? 0 : 1;
      let phi = H.a[i] + tw, lift = 0;
      if (H.t[i] > 0) {
        const k = 1 - H.t[i] / REL, e = k * k * (3 - 2 * k);
        phi = H.from[i] + (phi - H.from[i]) * e;
        lift = Math.sin(Math.PI * k) * 0.07;
      }
      // (the wrist short of the rim towards the shoulder: the palm on it)
      const gp = grip[gi++].set(R * Math.cos(phi), R * Math.sin(phi), -0.03).applyMatrix4(pv.matrixWorld);
      arm.updateWorldMatrix(true, false);
      _gs.setFromMatrixPosition(arm.matrixWorld);
      gp.addScaledVector(_gs.sub(gp).normalize(), 0.075 + lift);
      _gv.set(R * Math.cos(phi), R * Math.sin(phi), -0.025 - lift).applyMatrix4(pv.matrix).applyMatrix4(_gi);
      if (i === 1 && shiftK > 0) {
        // (the knob, palm on top of it)
        const L = this.leverAt, e = shiftK * shiftK * (3 - 2 * shiftK);
        _gs.set(L.x, L.y + 0.04, L.z);
        _gl.copy(_gs).applyMatrix4(this.chassis.matrixWorld);
        gp.lerp(_gl, e);
        _gv.lerp(_gs.applyMatrix4(_gi), e);
      }
      const dx = _gv.x - arm.position.x, dy = _gv.y - arm.position.y, dz = _gv.z - arm.position.z;
      const D = clamp(Math.hypot(dx, dy, dz), 0.12, L1 + L2 - 0.002);
      const bend = Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2), -1, 1));
      const a = -L1 - L2 * Math.cos(bend), b = L2 * Math.sin(bend);
      const rz = Math.asin(clamp(-dx / a, -1, 1));
      const y1 = Math.cos(rz) * a;
      const rx = Math.atan2(dz, dy) - Math.atan2(b, y1);
      arm.rotation.set(rx, 0, rz);
      elbow.rotation.set(-bend, 0, 0);
    }
    h.touch();
  }

  // On a bicycle: the feet on the pedals (two-bone leg in the side plane,
  // thigh 0.43 and shin 0.39 of the rig), the body over the bars; stopped,
  // off the saddle with the left foot on the road.
  pedalPose(h, r) {
    const sc = r.scale.y || 1, down = this.footDown || 0;
    r.position.y -= 0.08 * down; r.position.z += 0.1 * down;
    const lean = 0.36 + 0.2 * (this.sprintK || 0);
    const hipY = r.position.y + sc * 0.46, hipZ = r.position.z + sc * 0.03;
    const L1 = 0.43, L2 = 0.39, P = h.pedal || (h.pedal = { lean: 0, l: [0, 0], r: [0, 0], down: 0 });
    const th = this.crank ? this.crank.rotation.x : 0;
    for (const side of [-1, 1]) {
      const a = th + (side > 0 ? Math.PI : 0);
      // (the ankle a little above and behind the pedal axle)
      const ay = BIKE.BB.y - BIKE.CRANK * Math.cos(a) + 0.075, az = BIKE.BB.z - BIKE.CRANK * Math.sin(a) - 0.05;
      const dy = (ay - hipY) / sc, dz = (az - hipZ) / sc;
      const D = clamp(Math.hypot(dy, dz), 0.2, L1 + L2 - 0.004);
      const ad = Math.atan2(-dz, -dy);
      const knee = Math.acos(clamp((D * D - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
      const b = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1));
      const o = side < 0 ? P.l : P.r;
      o[0] = ad - b - lean; o[1] = knee;
    }
    if (down > 0) {
      // The left leg (+x) straight down beside the bike.
      P.r[0] += (-0.05 - lean - P.r[0]) * down; P.r[1] += (0.1 - P.r[1]) * down;
    }
    P.lean = lean; P.down = down;
  }

  // Visual update: wheels, lights, wipers.
  visuals(dt, night, time) {
    const vF = this.forwardSpeed;
    const dyn = this.dyn && this.dyn.wheels ? this.dyn : null;
    // Nothing to redraw for a car left standing (most of them are parked
    // scooters): skip it until it moves, someone gets in or night falls.
    const q = this.q, key = this.x + this.z * 1.3e-3 + this.heading * 7.1 + (this.y || 0) * 3.3 + (q ? q.x + q.z * 2 + q.w * 3 : 0) + (night > 0.15 ? 0.5 : 0);
    const still = !dyn && !this.driver && !this.siren && !(this.alarmT > 0) && !this.bump && !this.dead && !(this.burnTimer > 0) && Math.abs(vF) < 0.01 &&
      Math.abs(this.pitchV) + Math.abs(this.rollV) + Math.abs(this.heaveV) < 1e-4 && Math.abs(this.pitch) + Math.abs(this.roll) + Math.abs(this.heave) < 1e-3 &&
      (!this.wipers.length || this.wipeT % 1 <= 0.02);
    const doorsMoving = this.doors.length ? this.updateDoors(dt) : false;
    // (a loose bumper on a car standing still sleeps with it)
    const bumpersMoving = this.bumpLoose && (this.bumperBusy || !still) ? this.updateBumpers(dt) : false;
    if (this.bags) this.updateBags(dt);
    if (still && !doorsMoving && !bumpersMoving && this.restKey === key) return;
    this.restKey = still ? key : null;
    if (dyn) {
      // Wheels on their springs, turning as the engine turns them (a
      // spinning or locked wheel shows it).
      for (let i = 0; i < this.wheels.length; i++) {
        const o = dyn.wheels[i], s = this.wheels[i];
        if (!o) continue;
        s.rotation.x = o.rot;
        s.parent.position.y = dyn.attach - o.len - (this.flatW && this.flatW[i] && !(this.lostW && this.lostW[i]) ? this.wheelR * 0.22 : 0);
        if (i < 2) s.parent.rotation.y = o.steer;
      }
    } else {
      for (const w of this.wheels) w.rotation.x += (vF / this.wheelR) * dt;
      for (const fw of this.frontWheels) fw.rotation.y = this.steerAngle;
    }
    // The steering wheel: about five times the road wheels' angle (dyn cars
    // read their own steer, as the wheels above).
    if (this.bent) this.bentWheels(dt);
    if (this.steerWheel) {
      const st = dyn && dyn.wheels[0] ? dyn.wheels[0].steer : this.steerAngle;
      // (bent steering: the rim stays turned when the wheels point ahead, and
      // a bent front wheel shakes it at speed)
      let off = 0;
      if (this.align) off = this.align * Math.min(1, Math.abs(vF) / 8);
      if (this.bent && (this.bent[0] || this.bent[1]) && Math.abs(vF) > 4) off += Math.sin(this.wheels[0].rotation.x) * Math.max(this.bent[0], this.bent[1]) * Math.min(1, Math.abs(vF) / 20) * 0.04;
      this.steerWheel.rotation.z = -(st + off) * 5.2;
      this.steerK = st + off;
    }
    if (this.crank && dt > 0) {
      // Pedalling (about 5 m a turn of the cranks) while the rider pushes,
      // still when freewheeling; stopped, a foot comes down to the road.
      const push = this.driver && !this.dead && this.throttle > 0.05;
      if (push) this.crank.rotation.x += Math.max(vF, 1.2) * 1.26 * dt * (this.sprint ? 1.15 : 1);
      for (const p of this.pedals) p.rotation.x = -this.crank.rotation.x;
      const stop = this.driver && Math.abs(vF) < 0.6 && !push ? 1 : 0;
      this.footDown = (this.footDown || 0) + (stop - (this.footDown || 0)) * Math.min(1, dt * 5);
      this.sprintK = (this.sprintK || 0) + ((this.sprint ? 1 : 0) - (this.sprintK || 0)) * Math.min(1, dt * 4);
    }
    if (this.def.skate && dt > 0) {
      // Pushing with the back foot, every 0.8 s while speeding up; an ollie
      // pops the board (nose first) and the rider with it.
      const push = this.driver && !this.dead && this.throttle > 0.05 && !(this.ollieT > 0);
      this.pushK = (this.pushK || 0) + ((push ? 1 : 0) - (this.pushK || 0)) * Math.min(1, dt * 6);
      if (this.pushK > 0.02) this.pushPh = ((this.pushPh || 0) + dt * 1.25) % 1;
      else this.pushPh = 0;
      if (this.ollieT > 0) {
        this.ollieT -= dt;
        const t = Math.min(1, 1 - this.ollieT / OLLIE_T);
        this.airY = 0.34 * 4 * t * (1 - t);
        this.airP = t < 0.2 ? 0.32 * t / 0.2 : Math.max(0, 0.32 - (t - 0.2) * 0.9);
        this.ollieK = Math.sin(Math.PI * t);
        if (this.ollieT <= 0) { this.airY = this.airP = this.ollieK = 0; this.landed = true; }
      }
    }
    if (this.def.scoot && dt > 0) {
      // (stopped, a foot down on the road)
      const stop = this.driver && Math.abs(vF) < 0.6 && !(this.throttle > 0.05) ? 1 : 0;
      this.footDown = (this.footDown || 0) + (stop - (this.footDown || 0)) * Math.min(1, dt * 5);
    }
    // Lights only on cars with someone at the wheel.
    // (or parked with them left on: a car meet, systems/carMeet.js)
    const on = !this.dead && (!!this.driver || !!this.lightsOn);
    if (this.headMat && this.alarmT > 0 && !this.dead) {
      // Alarm going off: every lamp flashes.
      const ph = Math.floor(time * 2.6) % 2;
      this.headMat.emissiveIntensity = ph ? 2.2 : 0.05;
      this.tailMat.emissiveIntensity = ph ? 2.0 : 0.05;
    } else if (this.headMat && this.flashT > 0) {
      // Flashing the headlights at someone (a near miss).
      this.flashT -= dt;
      this.headMat.emissiveIntensity = (this.flashT * 7) % 2 < 1 ? 3 : 0.2 + night * 2.5;
      this.tailMat.emissiveIntensity = this.brakeLight ? 2.5 : 0.3 + night * 0.9;
    } else if (this.headMat) {
      // (dipped beams on in the fog, day or night)
      this.headMat.emissiveIntensity = on ? 0.2 + Math.max(night, WEATHER.fog * 0.7) * 2.5 : 0.05;
      this.tailMat.emissiveIntensity = !on ? 0.05 : (this.brakeLight ? 2.5 : 0.3 + night * 0.9);
    }
    if (this.indMats) {
      // Indicators: about 1.5 flashes a second.
      const b = this.dead ? 0 : this.blink, ph = (time * 1.5 + (this.id || 0) * 0.37) % 1 < 0.5 ? 2.6 : 0;
      this.indMats[0].emissiveIntensity = b === 1 || b === 2 ? ph : 0;
      this.indMats[1].emissiveIntensity = b === -1 || b === 2 ? ph : 0;
    }
    if (this.lamps) {
      const L = this.lamps, U = L.userData;
      L.visible = U.beams.visible = on && (night > 0.15 || WEATHER.fog > 0.3) && !this.headBroken;
      // (one lamp left: its beam alone, the pool narrower on its side)
      const one = this.headOut.length > 1 && this.headOut[0] !== this.headOut[1] ? (this.headOut[0] ? 1 : 0) : -1;
      if (U.one !== one && U.beamSide) {
        U.one = one;
        U.beams.geometry = one < 0 ? U.beamGeo : U.beamSide[one];
        if (U.pool) { U.pool.scale.x = one < 0 ? 1 : 0.6; U.pool.position.x = one < 0 ? 0 : (one === 0 ? 1 : -1) * this.halfW * 0.45; }
      }
    }
    if (this.wipers.length) {
      // Sweep while it rains, then finish the stroke and park. Near the
      // camera the glass decides (systems/glazing.js: rain, falling snow,
      // the spray of the road, melt water; wipeAmp: a blade held back by
      // heavy snow sweeps a shorter arc).
      const want = this.wipeWant;
      const raining = (want !== undefined ? want > 0 : WEATHER.rain > 0.08) && on;
      this.wipeHz = raining ? (want !== undefined ? want : 0.55 + 0.9 * WEATHER.rain) * this.wipeRate : 0;
      if (raining) this.wipeT += dt * this.wipeHz;
      else if (this.wipeT % 1 > 0.02) this.wipeT = Math.min(Math.ceil(this.wipeT), this.wipeT + dt * 1.2);
      const a = (this.wipeAmp ?? 1.75) * (0.5 - 0.5 * Math.cos(this.wipeT * Math.PI * 2));
      for (const w of this.wipers) w.rotation.y = a;
    }
    if (this.lightA) {
      const on = this.siren && !this.dead;
      const ph = Math.floor(time * 6) % 2;
      this.lightA.emissiveIntensity = on ? (ph ? 4 : 0.1) : 0.15;
      this.lightB.emissiveIntensity = on ? (ph ? 0.1 : 4) : 0.15;
      if (this.def.tow || this.def.garbage) {
        // (amber, turning: the two lamps out of step, faster)
        const ph2 = Math.floor(time * 8) % 2;
        this.lightA.emissiveIntensity = on ? (ph2 ? 3.2 : 0.3) : 0.15;
        this.lightB.emissiveIntensity = on ? (ph2 ? 0.3 : 3.2) : 0.15;
      } else {
        this.lightA.emissive.setHex(0x2050ff);
        this.lightB.emissive.setHex(on && this.def.police ? 0xff2030 : 0x2050ff);
      }
    }
    this.sync();
    // Suspension: the body pitches under braking and acceleration, rolls in
    // corners and bounces on impacts (damped springs).
    if (dt > 0) {
      const vS = this.vx * Math.cos(this.heading) - this.vz * Math.sin(this.heading);
      const aF = clamp((vF - this.prevVF) / dt, -30, 30);
      const yawRate = this.def.bike ? 0 : (vF / (this.def.len * 0.62)) * Math.tan(this.steerAngle);
      const aS = clamp(vF * yawRate + (vS - this.prevVS) / dt, -25, 25);
      this.prevVF = vF; this.prevVS = vS;
      // (felt by whoever sits inside: smoothed g-forces for their bodies)
      const kk = Math.min(1, dt * 6);
      const yaw = this.prevH === undefined ? 0 : wrapAngle(this.heading - this.prevH) / dt;
      this.prevH = this.heading;
      const lat = clamp(vF * yaw, -15, 15);
      this.latG = (this.latG || 0) + (lat - (this.latG || 0)) * kk;
      this.lonG = (this.lonG || 0) + (aF - (this.lonG || 0)) * kk;
      // (a ridden two-wheeler: its forks dive under the brakes and squat
      // under power)
      const k = this.def.bike ? (this.bikeLean !== undefined && this.leanRide ? 0.75 : 0) : this.def.van ? 1.4 : 1;
      const tp = clamp(aF * 0.0045 * k, -0.07, 0.07);
      // (a gust across pushes high on the flank: the body heels downwind,
      // a van or a bus the most)
      const tr = clamp((aS - (this.windAS || 0) * (this.def.van ? 1.5 : 1.2)) * 0.006 * k, -0.08, 0.08);
      const st = 90, dmp = 11;
      this.pitchV += ((tp - this.pitch) * st - this.pitchV * dmp) * dt;
      this.pitch += this.pitchV * dt;
      this.rollV += ((tr - this.roll) * st - this.rollV * dmp) * dt;
      this.roll += this.rollV * dt;
      this.heaveV += ((-this.heave) * 140 - this.heaveV * 9) * dt;
      this.heave += this.heaveV * dt;
      if (this.bump) { this.heaveV += this.bump; this.pitchV += (rand() - 0.5) * this.bump * 2; this.rollV += (rand() - 0.5) * this.bump * 2; this.bump = 0; }
      // Small road vibration at speed.
      const vib = Math.min(1, Math.abs(vF) / 30) * 0.004;
      if (dyn) {
        // The body already pitches and rolls on its real springs.
        this.chassis.rotation.set(0, 0, 0);
        this.chassis.position.y = Math.sin(time * 37 + this.id) * vib;
      } else {
        this.chassis.rotation.x = this.pitch;
        // A two-wheeler leans into the turn, the way the forces balance
        // (tan lean = lateral acceleration / g), a little less at walking pace.
        if (this.def.bike) {
          // (a bicycle left standing leans on its stand; a rider stopped
          // tips it onto the foot put down)
          // (a rider of the traffic stopping puts a foot down: the old pose)
          if (this.driver && this.dumpLean) this.dumpLean = 0;
          const phys = this.bikeLean !== undefined && this.leanRide && (this.driver === 'player' || Math.abs(vF) >= 1);
          const want = phys ? (Math.abs(vF) < 0.6 ? 0 : clamp(-this.bikeLean, -0.82, 0.82)) : this.def.skate ? (Math.abs(vF) < 1 ? 0 : clamp(-Math.atan(lat / 9.81) * 0.35, -0.2, 0.2)) : this.dumpLean && !this.driver ? this.dumpLean : this.def.cycle && !this.driver && Math.abs(vF) < 0.3 ? 0.1 : this.def.cycle && (this.footDown || 0) > 0.05 && Math.abs(vF) < 1 ? 0.13 * this.footDown : Math.abs(vF) < 1 ? 0 : clamp(-Math.atan(lat / 9.81) * 0.9, -0.62, 0.62);
          // (the ridden bike's lean is already the physical one)
          this.lean = phys ? want : (this.lean || 0) + (want - (this.lean || 0)) * Math.min(1, dt * 7);
        }
        this.chassis.rotation.z = this.def.bike ? 0 : this.roll;
        this.chassis.position.y = this.heave + Math.sin(time * 37 + this.id) * vib;
        // (a wheel gone: leaning on the bare disc)
        if (this.lostT) { this.chassis.rotation.x += this.lostT.p; this.chassis.rotation.z += this.lostT.r; this.chassis.position.y += this.lostT.y; }
        if (this.def.skate) { this.chassis.position.y += this.airY || 0; this.chassis.rotation.x = -(this.airP || 0); }
        if (this.def.bike && !this.q) this.mesh.rotation.z = this.lean; // about the tyres' contact
        // A wheelie: the whole bike turns about the rear tyre's contact.
        if (this.rearZ !== null && !this.q) {
          if (this.wA && this.driver !== 'player' && !this.aiWheelie) this.wA = 0;
          const a = this.wA || 0;
          this.mesh.rotation.order = 'YXZ';
          this.mesh.rotation.x = -a;
          if (a > 0) {
            const zl = this.rearZ * (1 - Math.cos(a));
            this.mesh.position.y += -this.rearZ * Math.sin(a);
            this.mesh.position.x += Math.sin(this.heading) * zl; this.mesh.position.z += Math.cos(this.heading) * zl;
          }
        }
      }
    }
  }

  // Seat positions for exiting: left side door.
  doorPoint(side = 1) {
    const rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
    const off = this.halfW + 0.8;
    return { x: this.x + rx * off * side, z: this.z + rz * off * side };
  }

  // Ray (origin o, dir d normalized, both THREE.Vector3) vs oriented box. Returns distance or -1.
  rayHit(o, d, maxDist) {
    const c = Math.cos(-this.heading), s = Math.sin(-this.heading);
    const lx = o.x - this.x, lz = o.z - this.z;
    const ox = lx * c + lz * s, oz = -lx * s + lz * c, oy = o.y;
    const dx = d.x * c + d.z * s, dz = -d.x * s + d.z * c, dy = d.y;
    const min = [-this.halfW, 0.2, -this.halfL], max = [this.halfW, this.def.hgt, this.halfL];
    const O = [ox, oy, oz], D = [dx, dy, dz];
    let t0 = 0, t1 = maxDist;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(D[k]) < 1e-8) { if (O[k] < min[k] || O[k] > max[k]) return -1; continue; }
      let a = (min[k] - O[k]) / D[k], b = (max[k] - O[k]) / D[k];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return -1;
    }
    return t0;
  }

  // Is point (x,z) inside the footprint grown by r?
  contains(x, z, r = 0) {
    const c = Math.cos(-this.heading), s = Math.sin(-this.heading);
    const lx = x - this.x, lz = z - this.z;
    const px = lx * c + lz * s, pz = -lx * s + lz * c;
    if (Math.abs(px) > this.halfW + r || Math.abs(pz) > this.halfL + r) return false;
    // (crushed: the folded body, entities/crushOutline.js)
    return !crushed(this) || this.def.bike || insideCrushed(this, px, pz, r);
  }

  // How far the body reaches from its centre (its own frame) towards a
  // point at local (px, pz): across (its flank there) and along (its end
  // there), as the crashes left them.
  reach(px, pz, out = [0, 0]) {
    if (!crushed(this) || this.def.bike) { out[0] = this.halfW; out[1] = this.halfL; return out; }
    const e = flankAt(this, pz, undefined, _fl);
    out[0] = px >= 0 ? Math.max(0.05, e[1]) : Math.max(0.05, -e[0]);
    out[1] = Math.max(0.1, endAt(this, pz >= 0 ? 1 : -1, px));
    return out;
  }
}

// Pairwise car collisions using two circles per car.
let _cellsAge = 0;
export function collideVehicles(list, onImpact) {
  const circ = (v) => {
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const r = v.halfW * 1.05;
    const off = Math.max(0, v.halfL - r);
    // Circles along the body no further apart than their radius: with only
    // one at each end, a motorbike driven square into a car's flank slipped
    // between them and through the car.
    const n = off > 0.05 ? Math.ceil((2 * off) / r) + 1 : 1;
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : -off + (2 * off * i) / (n - 1);
      out.push({ x: v.x + fx * t, z: v.z + fz * t, r });
    }
    return out;
  };
  // Only pairs where one of the two moves: a spatial hash of 16 m cells,
  // each moving car checked against its own and the neighbouring cells.
  const cells = _cells;
  // (the cells' lists kept from frame to frame, emptied: no new arrays;
  // the map is cleared now and then so cells long left do not pile up)
  if (++_cellsAge > 600) { _cellsAge = 0; cells.clear(); } else for (const c of cells.values()) c.length = 0;
  const moving = _moving;
  moving.length = 0;
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    v._ci = i;
    v._mv = false;
    const k = (Math.floor(v.x / 16) + 4096) * 8192 + Math.floor(v.z / 16) + 4096;
    let c = cells.get(k);
    if (!c) cells.set(k, (c = []));
    c.push(v);
    if (v.dyn || v.driver || Math.abs(v.vx) + Math.abs(v.vz) > 0.02) { v._mv = true; moving.push(v); }
  }
  for (const m of moving) {
    const cx = Math.floor(m.x / 16) + 4096, cz = Math.floor(m.z / 16) + 4096;
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const c = cells.get((cx + ox) * 8192 + cz + oz);
      if (c) for (const o of c) {
        if (o === m) continue;
        // A pair of moving cars once, from the first in the list.
        if (o._ci < m._ci && o._mv) continue;
        // (a car on a tow truck's lift and the truck)
        if (o.towBy === m || m.towBy === o) continue;
        const a = o._ci < m._ci ? o : m, b = a === m ? o : m;
        collidePair(a, b, circ, onImpact);
      }
    }
  }
}

const _cells = new Map(), _moving = [];

// Mass in cars (about 1.4 t), for the blows between vehicles: a car the
// physics engine drives has its own; a loose parked scooter there stays
// put for the game (the engine moves it).
export function massOf(v) {
  if (v.dyn) return v.dyn.prop ? 1e3 : v.dyn.mass / 1400;
  const d = v.def;
  if (d.bike) return (d.cycle ? 0.06 : d.moto ? 0.16 : 0.09) + (v.driver ? 0.055 : 0);
  return d.armored ? 4 : d.bus ? 9 : d.van ? 1.6 : 1;
}

function collidePair(a, b, circ, onImpact) {
  // (two cars in the physics engine meet there; one going into the river)
  if ((a.dyn && b.dyn) || a.plunge || b.plunge) return;
  const dx0 = b.x - a.x, dz0 = b.z - a.z;
  const rr = a.radius + b.radius;
  if (dx0 * dx0 + dz0 * dz0 > rr * rr) return;
  const ca = circ(a), cb = circ(b);
  for (const p of ca) {
    for (const q of cb) {
      const dx = q.x - p.x, dz = q.z - p.z;
      const d2 = dx * dx + dz * dz, R = p.r + q.r;
      if (d2 >= R * R || d2 < 1e-8) continue;
      const dd = Math.sqrt(d2), nx = dx / dd, nz = dz / dd;
      const pen = R - dd;
      // A car in the physics engine meeting one outside it: the engine's
      // is not moved out of the overlap (its own step answers for where it
      // is), but it takes its share of the blow by the masses: a motorbike
      // shoves a car a little and bounces off it, not the other way round.
      const pa = a.dyn ? 1e3 : massOf(a), pb = b.dyn ? 1e3 : massOf(b);
      const ta = pb / (pa + pb), tb = pa / (pa + pb);
      a.x -= nx * pen * ta; a.z -= nz * pen * ta;
      b.x += nx * pen * tb; b.z += nz * pen * tb;
      const ma = massOf(a), mb = massOf(b);
      const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (rv < 0) {
        // (a light two-wheeler folds into a car more than it bounces)
        const e = a.def.bike || b.def.bike ? 1.15 : 1.3;
        const jimp = -e * rv / (1 / ma + 1 / mb);
        a.vx -= (jimp / ma) * nx; a.vz -= (jimp / ma) * nz;
        b.vx += (jimp / mb) * nx; b.vz += (jimp / mb) * nz;
        // Off-centre hits make the cars spin.
        const cx = p.x + nx * p.r, cz = p.z + nz * p.r;
        const ia = ma * (a.def.len * a.def.len + a.def.wid * a.def.wid) / 12;
        const ib = mb * (b.def.len * b.def.len + b.def.wid * b.def.wid) / 12;
        const ta2 = (cx - a.x) * (-jimp * nz) - (cz - a.z) * (-jimp * nx);
        const tb2 = (cx - b.x) * (jimp * nz) - (cz - b.z) * (jimp * nx);
        a.spin = clamp((a.spin || 0) - ta2 / ia * 0.9, -4, 4);
        b.spin = clamp((b.spin || 0) - tb2 / ib * 0.9, -4, 4);
        a.bump = Math.min(1.2, -rv * 0.06); b.bump = Math.min(1.2, -rv * 0.06);
        onImpact(a, b, -rv);
      }
    }
  }
}
