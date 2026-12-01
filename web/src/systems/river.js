// Life on the rivers: boats (moored, hired, stolen, cruising, chasing),
// their wakes and spray, the swimmer (diving off the quai, front crawl,
// climbing out by a ladder), the river police, the boat hire and the
// Course du Rhône, swans.

import * as THREE from 'three';
import { Boat, BOAT_TYPES } from '../entities/boat.js';
import { Humanoid, COP_OUTFIT, randomOutfit } from '../entities/humanoid.js';
import { WATER_Y, WALL_IN, WALL_OUT, RIVERS, RIVER_Z } from '../world/riverScene.js';
import { WATER_FX } from '../world/water.js';
import { WEATHER } from './weather.js';
import { clamp, dist, rand, wrapAngle, dampAngle, lerp, formatMoney } from '../util.js';

const MID = (WALL_IN + WALL_OUT) / 2;
const POLICE_WANT = [0, 1, 1, 2, 2, 3];
const RENTALS = [
  { type: 'jetski', price: 120 },
  { type: 'semirigide', price: 200 },
  { type: 'horsbord', price: 350 },
];
const MEDALS = [{ name: 'or', t: 175, cash: 1500 }, { name: 'argent', t: 205, cash: 800 }, { name: 'bronze', t: 245, cash: 400 }];

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);

function riverOf(x) { return x > 0 ? RIVERS[0] : RIVERS[1]; }

// Soft bubbly foam blob.
function foamTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 40; i++) {
    x.fillStyle = `rgba(0,0,0,${0.2 + Math.random() * 0.5})`;
    x.beginPath(); x.arc(Math.random() * 64, Math.random() * 64, 1 + Math.random() * 4, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Foam patches lying on the water (wakes, bow waves, lapping at piers):
// one instanced mesh, per-instance fade through the instance colour.
class Foam {
  constructor(scene, n = 1100) {
    this.n = n;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: foamTexture(), transparent: true, depthWrite: false, color: 0xffffff, fog: true });
    mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.a *= vColor.r;'); };
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.userData.noAO = true;
    this.mat = mat;
    this.items = [];
    this.next = 0;
    for (let i = 0; i < n; i++) this.items.push({ life: 0 });
    this.mesh.count = n;
    scene.add(this.mesh);
  }

  emit(x, z, o) {
    const it = this.items[this.next];
    this.next = (this.next + 1) % this.n;
    it.x = x; it.z = z; it.vx = o.vx || 0; it.vz = o.vz || 0;
    it.s0 = o.size || 1; it.grow = o.grow ?? 0.6; it.life = it.max = o.life || 4;
    it.a0 = o.alpha ?? 0.7; it.rot = rand() * Math.PI * 2; it.src = o.src || null; it.wake = !!o.wake; it.str = o.str || 1;
    it.stretch = o.stretch || 1; it.heading = o.heading || it.rot;
  }

  update(dt, light) {
    const m = this.mesh, col = m.instanceColor.array;
    for (let i = 0; i < this.n; i++) {
      const it = this.items[i];
      if (it.life <= 0) { col[i * 3] = 0; _s.set(0, 0, 0); m.setMatrixAt(i, _m.makeScale(0, 0, 0)); continue; }
      it.life -= dt;
      const age = it.max - it.life, k = Math.max(0, it.life / it.max);
      it.x += it.vx * dt; it.z += it.vz * dt;
      it.vx *= Math.exp(-0.8 * dt); it.vz *= Math.exp(-0.8 * dt);
      const s = it.s0 + it.grow * age;
      _q.setFromAxisAngle(_up, it.heading);
      m.setMatrixAt(i, _m.compose(_v.set(it.x, WATER_Y + 0.03, it.z), _q, _s.set(s, 1, s * it.stretch)));
      col[i * 3] = it.a0 * Math.pow(k, 1.4) * Math.min(1, age * 6);
    }
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor.needsUpdate = true;
    this.mat.color.setScalar(light);
  }
}

// Swans: white, slow, curious, and off as soon as a boat comes close.
function swanMesh() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 7), white);
  body.scale.set(0.9, 0.55, 1.5);
  body.position.y = 0.08;
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.35, 6), white);
  tail.rotation.x = -2.1; tail.position.set(0, 0.2, -0.45);
  const neck = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.15, 0.32), new THREE.Vector3(0, 0.45, 0.46), new THREE.Vector3(0, 0.75, 0.38), new THREE.Vector3(0, 0.8, 0.5)]), 10, 0.05, 6), white);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 5), new THREE.MeshStandardMaterial({ color: 0xe86a12 }));
  beak.rotation.x = Math.PI / 2 + 0.5; beak.position.set(0, 0.76, 0.6);
  g.add(body, tail, neck, beak);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export class RiverSystem {
  constructor(game) {
    this.game = game;
    const lay = game.world.river;
    this.layout = lay;
    this.boats = [];
    this.swimmers = []; // boaters thrown overboard, swimming off
    this.foam = new Foam(game.scene);
    this.spawnCd = 0;
    this.race = null;
    this.hornCd = 0;
    this.limitSaid = 0;
    // Hire and police landings, the race start.
    const dock = (id) => lay.docks.find((d) => d.id === id);
    this.kiosk = { dock: dock('location'), x: dock('location').top.x, z: dock('location').top.z };
    const hd = dock('hoteldieu');
    this.raceStart = { x: WALL_IN + 22, z: (hd.z0 + hd.z1) / 2 + 8 };
    this.course = this.buildCourse();
    this.raceMarks = this.buildMarks();
    // Boats moored at the pontoons.
    const moorAt = (d, type, z, extra = {}) => {
      const def = BOAT_TYPES[type];
      const x = d.side * (WALL_IN + 3.45 + 0.25 + def.wid / 2 + 0.35);
      const b = this.addBoat(type, x, z, 0, extra.paint);
      b.moored = { x, z, heading: 0 };
      Object.assign(b, extra);
      return b;
    };
    const loc = dock('location');
    moorAt(loc, 'horsbord', loc.z0 + 5);
    moorAt(loc, 'jetski', loc.z0 + 11);
    moorAt(loc, 'semirigide', loc.z0 + 17);
    moorAt(loc, 'horsbord', loc.z0 + 26);
    for (const b of this.boats) b.forHire = true;
    moorAt(hd, 'semirigide', hd.z0 + 6);
    moorAt(hd, 'horsbord', hd.z0 + 15, { paint: 0xb71c1c });
    moorAt(hd, 'jetski', hd.z0 + 23);
    const pd = dock('police');
    const pv = moorAt(pd, 'vedette', (pd.z0 + pd.z1) / 2);
    pv.policeDock = true; pv.police = true;
    // Traffic: sightseeing boats, pleasure boats.
    this.addMouche(RIVERS[0], -300, 1);
    this.addMouche(RIVERS[0], 520, -1);
    this.addMouche(RIVERS[1], 100, 1);
    for (let i = 0; i < 4; i++) this.addLeisure(RIVERS[i % 2]);
    // Swans near the walls.
    this.swans = [];
    for (let i = 0; i < 8; i++) {
      const r = RIVERS[i % 2], m = swanMesh();
      const s = { mesh: m, x: r.side * (WALL_IN + rand.range(8, 30)), z: rand.range(-300, 600), heading: rand() * 6.28, river: r, t: rand() * 10 };
      game.scene.add(m);
      this.swans.push(s);
    }
  }

  // ---- Boats -------------------------------------------------------------
  addBoat(type, x, z, heading, paint = null) {
    const b = new Boat(type, x, z, heading, paint);
    this.game.scene.add(b.mesh);
    this.boats.push(b);
    return b;
  }

  removeBoat(b) {
    const i = this.boats.indexOf(b);
    if (i >= 0) this.boats.splice(i, 1);
    b.mesh.removeFromParent();
    b.removed = true;
    if (this.game.player.lastVehicle === b) this.game.player.lastVehicle = null;
  }

  crew(b, n, outfit) {
    b.crewH = [];
    for (let k = 0; k < n; k++) {
      const h = new Humanoid(outfit ? outfit : randomOutfit());
      b.crewH.push(h);
    }
    b.driver = b.crewH[0] ? { h: b.crewH[0], npc: true } : null;
    return b.crewH;
  }

  addMouche(r, z, dir) {
    const lane = r.side * 0 + MID * r.side + (dir > 0 ? -7 : 7) * 1;
    const b = this.addBoat('mouche', lane, z, dir > 0 ? 0 : Math.PI);
    this.crew(b, 6);
    b.ai = { kind: 'mouche', dir, cruise: 4.5 };
    b.river = r;
    return b;
  }

  addLeisure(r) {
    const type = rand.pick(['horsbord', 'semirigide', 'jetski', 'horsbord']);
    const x = r.side * MID + rand.range(-40, 40), z = rand.range(-500, 700);
    const b = this.addBoat(type, x, z, rand() * 6.28);
    this.crew(b, type === 'jetski' ? 1 : rand.int(1, 3));
    b.ai = { kind: 'leisure', cruise: rand.range(7, 13) };
    b.river = r;
    return b;
  }

  addPoliceBoat() {
    const g = this.game, pl = g.player;
    const r = riverOf(pl.x);
    const up = pl.z - 230 > RIVER_Z[0] + 30, down = pl.z + 230 < RIVER_Z[1] - 30;
    const dir = up && down ? (rand() < 0.5 ? -1 : 1) : up ? -1 : 1;
    const z = clamp(pl.z + dir * 230, RIVER_Z[0] + 20, RIVER_Z[1] - 20);
    if (this.boats.some((o) => dist(o.x, o.z, r.side * MID, z) < 12)) return null;
    const b = this.addBoat('vedette', r.side * MID, z, dir > 0 ? Math.PI : 0);
    this.crew(b, 2, COP_OUTFIT);
    b.siren = true;
    b.ai = { kind: 'police', cruise: 22, shootCd: 2 };
    b.river = r;
    b.copBoat = true;
    if (!this.saidPolice) { this.saidPolice = true; g.hud.toast('La brigade fluviale est à vos trousses !'); }
    return b;
  }

  // Surface height offset (chop, a little more on the Rhône and in the rain).
  wave(x, z) {
    const t = this.game.time, k = (x > 0 ? 1.25 : 0.8) * (0.07 + WEATHER.rain * 0.1);
    return k * (Math.sin(x * 0.21 + t * 0.9) * 0.5 + Math.sin(z * 0.13 - t * 1.3 + x * 0.05) * 0.7 + Math.sin((x + z) * 0.37 + t * 1.7) * 0.3);
  }

  flowAt(x) { return x > 0 ? RIVERS[0].flow : RIVERS[1].flow; }

  inWater(x, z) { const r = riverOf(x); return Math.abs(x) > WALL_IN && Math.abs(x) < WALL_OUT && z > RIVER_Z[0] - 400 && z < RIVER_Z[1] + 400 ? r : null; }

  // Height of whatever is above (x, z): the underside of a bridge.
  ceilingAt(x, z) {
    for (const b of this.layout.bridges) {
      if (Math.abs(z - b.z) < b.width / 2 + 0.6 && x > b.x0 && x < b.x1) return b.soffit(x);
    }
    return Infinity;
  }

  // Boxes a hull can hit: piers, moored barges, pontoons.
  obstacles() {
    if (this._obs) return this._obs;
    const L = this.layout, out = [];
    for (const p of L.piers) out.push({ x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2, halfW: (p.x1 - p.x0) / 2, halfL: (p.z1 - p.z0) / 2, heading: 0, hard: true });
    for (const o of L.obstacles) out.push({ ...o, hard: true });
    for (const d of L.docks) out.push({ x: d.x, z: (d.z0 + d.z1) / 2, halfW: 1.7, halfL: (d.z1 - d.z0) / 2, heading: 0 });
    this._obs = out;
    return out;
  }

  // Walls, river ends, piers, barges, pontoons, other boats. Returns the
  // worst impact speed (m/s).
  collide(b) {
    const r = riverOf(b.x);
    let impact = 0;
    const bounce = (nx, nz, depth) => {
      b.x += nx * depth; b.z += nz * depth;
      const vn = b.vx * nx + b.vz * nz;
      if (vn < 0) {
        impact = Math.max(impact, -vn);
        b.vx -= vn * nx * 1.35; b.vz -= vn * nz * 1.35;
        b.yawRate *= 0.6;
        b.vx *= 0.85; b.vz *= 0.85;
      }
    };
    for (const c of b.corners()) {
      if (c.x < r.x0 + 0.2) bounce(1, 0, r.x0 + 0.2 - c.x);
      else if (c.x > r.x1 - 0.2) bounce(-1, 0, c.x - (r.x1 - 0.2));
    }
    if (b.z < RIVER_Z[0]) { bounce(0, 1, Math.min(0.5, RIVER_Z[0] - b.z) * 0.1); b.vz += 4 * (1 / 60); }
    if (b.z > RIVER_Z[1]) { bounce(0, -1, Math.min(0.5, b.z - RIVER_Z[1]) * 0.1); b.vz -= 4 * (1 / 60); }
    for (const o of this.obstacles()) {
      if (Math.abs(o.x - b.x) > o.halfW + b.radius + 1 || Math.abs(o.z - b.z) > o.halfL + b.radius + 1) continue;
      const c = Math.cos(-o.heading), s = Math.sin(-o.heading);
      for (const p of b.corners()) {
        const lx = p.x - o.x, lz = p.z - o.z;
        const px = lx * c + lz * s, pz = -lx * s + lz * c;
        const ox = o.halfW - Math.abs(px), oz = o.halfL - Math.abs(pz);
        if (ox <= 0 || oz <= 0) continue;
        let nlx = 0, nlz = 0, depth;
        if (ox < oz) { nlx = Math.sign(px) || 1; depth = ox; } else { nlz = Math.sign(pz) || 1; depth = oz; }
        // Back to world.
        const nx = nlx * Math.cos(o.heading) + nlz * Math.sin(o.heading), nz = -nlx * Math.sin(o.heading) + nlz * Math.cos(o.heading);
        bounce(nx, nz, depth + 0.02);
      }
    }
    // Other boats: two circles along each hull.
    for (const o of this.boats) {
      if (o === b || o.removed || Math.abs(o.x - b.x) > 30 || Math.abs(o.z - b.z) > 30) continue;
      for (const ka of [-0.5, 0.5]) {
        for (const kb of [-0.5, 0.5]) {
          const ra = Math.min(b.halfW + 0.1, b.halfL), rb = Math.min(o.halfW + 0.1, o.halfL);
          const ax = b.x + b.fwdX * b.halfL * ka * (b.def.big ? 1.6 : 1), az = b.z + b.fwdZ * b.halfL * ka * (b.def.big ? 1.6 : 1);
          const bx = o.x + o.fwdX * o.halfL * kb * (o.def.big ? 1.6 : 1), bz = o.z + o.fwdZ * o.halfL * kb * (o.def.big ? 1.6 : 1);
          const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz), min = ra + rb;
          if (d >= min || d < 1e-4) continue;
          const nx = dx / d, nz = dz / d, pen = min - d;
          const mb = b.def.len * b.def.wid, mo = o.def.len * o.def.wid, kb2 = mo / (mb + mo);
          b.x += nx * pen * kb2; b.z += nz * pen * kb2;
          o.x -= nx * pen * (1 - kb2); o.z -= nz * pen * (1 - kb2);
          const rv = (b.vx - o.vx) * nx + (b.vz - o.vz) * nz;
          if (rv < 0) {
            impact = Math.max(impact, -rv);
            const j = -rv * 1.3;
            b.vx += nx * j * kb2; b.vz += nz * j * kb2;
            o.vx -= nx * j * (1 - kb2); o.vz -= nz * j * (1 - kb2);
            o.hitBy = b; b.hitBy = o;
            if (-rv > 3) { o.damage((-rv - 3) * 25); if (o.ai && o.ai.kind === 'leisure') o.ai.flee = 8; }
          }
        }
      }
    }
    return impact;
  }

  // Player at the helm.
  driveBoat(b, dt, controls) {
    b.physics(dt, controls, { flow: this.flowAt(b.x), wave: (x, z) => this.wave(x, z) });
    const impact = this.collide(b);
    b.sync();
    if ((b.z < RIVER_Z[0] + 5 || b.z > RIVER_Z[1] - 5) && this.limitSaid <= 0) {
      this.limitSaid = 8;
      this.game.hud.toast('Navigation interdite au-delà : chantier sur le fleuve. Demi-tour !');
    }
    return impact;
  }

  // ---- AI helms ----------------------------------------------------------
  // Next point to steer for, through the middle arch of any bridge on the way.
  route(b, tx, tz, keepRight = 6) {
    const r = riverOf(b.x);
    const dir = tz > b.z ? 1 : -1;
    let gate = null;
    for (const br of this.layout.bridges) {
      if (br.x0 !== r.x0 && br.x1 !== r.x1) continue;
      if ((br.z - b.z) * dir < -br.width / 2 - 4 || (br.z - tz) * dir < -2) continue;
      if (!gate || Math.abs(br.z - b.z) < Math.abs(gate.z - b.z)) gate = br;
    }
    tx = clamp(tx, r.x0 + 12, r.x1 - 12);
    if (!gate) return { x: tx, z: tz };
    const gx = r.side * MID - dir * keepRight * (r.side > 0 ? 1 : 1);
    const dz = (gate.z - b.z) * dir;
    if (dz > gate.width / 2 + 26 && Math.abs(b.x - gx) > 5) return { x: gx, z: gate.z - dir * (gate.width / 2 + 24) };
    return { x: gx, z: gate.z + dir * (gate.width / 2 + 28) };
  }

  helm(b, tx, tz, cruise, keepRight = 6) {
    const t = this.route(b, tx, tz, keepRight);
    const want = Math.atan2(t.x - b.x, t.z - b.z);
    const diff = wrapAngle(want - b.heading);
    const steer = clamp(diff * 2, -1, 1);
    let throttle = clamp((cruise - b.forwardSpeed) * 0.6, -1, 1);
    if (Math.abs(diff) > 1.3) throttle = Math.min(throttle, 0.4);
    return { throttle, steer, target: t };
  }

  // Something in the way ahead (boats, the swimmer)?
  blockedAhead(b, range) {
    const pl = this.game.player;
    const check = (x, z) => {
      const dx = x - b.x, dz = z - b.z;
      const along = dx * b.fwdX + dz * b.fwdZ, side = Math.abs(dx * b.fwdZ - dz * b.fwdX);
      return along > 0 && along < range && side < b.halfW + 4;
    };
    if ((pl.swim || (pl.vehicle && pl.vehicle.isBoat)) && check(pl.x, pl.z)) return pl;
    for (const o of this.boats) if (o !== b && !o.removed && check(o.x, o.z)) return o;
    return null;
  }

  updateAI(b, dt) {
    const g = this.game, pl = g.player, ai = b.ai;
    let c = { throttle: 0, steer: 0 };
    if (b.dead || !b.driver || b.driver === 'player') { /* drifting */ }
    else if (ai.kind === 'mouche') {
      const end = ai.dir > 0 ? RIVER_Z[1] - 60 : RIVER_Z[0] + 60;
      if ((b.z - end) * ai.dir > 0) ai.dir = -ai.dir;
      const lane = riverOf(b.x).side * MID - ai.dir * 7;
      c = this.helm(b, lane, ai.dir > 0 ? RIVER_Z[1] : RIVER_Z[0], ai.cruise, 7);
      const blk = this.blockedAhead(b, 40);
      if (blk) {
        c.throttle = Math.min(c.throttle, -0.2);
        if (blk === pl && this.hornCd <= 0 && dist(b.x, b.z, pl.x, pl.z) < 60) { this.hornCd = 4; g.audio.tone(140, 1.2, 0.12, 'sawtooth'); g.audio.tone(146, 1.2, 0.08, 'square'); }
      }
    } else if (ai.kind === 'leisure') {
      const r = riverOf(b.x);
      if (!ai.wp || dist(b.x, b.z, ai.wp.x, ai.wp.z) < 18 || (ai.wpT = (ai.wpT || 0) + dt) > 60) {
        ai.wp = { x: r.side * MID + rand.range(-60, 60), z: rand.range(RIVER_Z[0] + 60, RIVER_Z[1] - 60) };
        ai.wpT = 0;
      }
      let cruise = ai.cruise;
      if (ai.flee > 0) { ai.flee -= dt; cruise = BOAT_TYPES[b.type].maxSpeed; }
      c = this.helm(b, ai.wp.x, ai.wp.z, cruise);
      if (this.blockedAhead(b, 25)) c.steer = clamp(c.steer + 0.8, -1, 1);
    } else if (ai.kind === 'police') {
      const wanted = g.police.wanted;
      const onWater = pl.swim || (pl.vehicle && pl.vehicle.isBoat);
      if (wanted === 0 || b.leaving) {
        b.leaving = true; b.siren = false;
        c = this.helm(b, b.x, b.z > pl.z ? RIVER_Z[1] : RIVER_Z[0], 14);
      } else {
        const pv = pl.vehicle && pl.vehicle.isBoat ? pl.vehicle : null;
        const lead = pv ? 0.9 : 0;
        let tx = pl.x + (pv ? pv.vx * lead : 0), tz = pl.z + (pv ? pv.vz * lead : 0);
        const d = dist(b.x, b.z, pl.x, pl.z);
        if (!onWater) { tx = riverOf(pl.x).side * (WALL_IN + 14); }
        let cruise = d > 60 ? 24 : pv ? Math.max(10, pv.speed + 6) : 5;
        if (pl.swim && d < 14) cruise = 1.5;
        c = this.helm(b, tx, tz, cruise, 0);
        // Fishing the swimmer out (low wanted level), or shooting.
        if (pl.swim && wanted <= 2 && d < 5 && b.speed < 3 && !pl.dead) {
          g.hud.toast('Les policiers vous repêchent par le col.');
          g.busted();
        }
        ai.shootCd -= dt;
        if (wanted >= 2 && d < 70 && ai.shootCd <= 0 && b.crewH && b.crewH[1] && !pl.dead) {
          ai.shootCd = rand.range(0.6, 1.3);
          const gun = { x: b.x - b.fwdX * 2.5, z: b.z - b.fwdZ * 2.5, y: b.y + 2.4, inVehicle: b, gunSound: wanted >= 4 ? 'rifle' : 'smg' };
          const acc = [0, 0, 0.16, 0.22, 0.3, 0.36][wanted] * clamp(1.4 - d / 50, 0.3, 1.1) * (pv ? 0.8 : 1);
          g.weapons.npcShoot(gun, pl, acc);
        }
      }
    }
    b.physics(dt, c, { flow: b.moored ? 0 : this.flowAt(b.x) * (b.driver ? 1 : 0.4), wave: (x, z) => this.wave(x, z) });
    if (!b.driver || b.dead) { b.vx *= Math.exp(-0.25 * dt); b.vz *= Math.exp(-0.25 * dt); }
    this.collide(b);
    b.sync();
  }

  // ---- Player: boarding, leaving, swimming --------------------------------
  boardable(pl) {
    const g = this.game;
    if (g.interior || pl.vehicle || pl.dead || pl.dive || pl.climb) return null;
    let best = null, bd = Infinity;
    for (const b of this.boats) {
      if (b.removed || (b.dead && b.sink > 0.4) || b.driver === 'player') continue;
      const d = dist(b.x, b.z, pl.x, pl.z);
      if (pl.swim) {
        if (!b.contains(pl.x, pl.z, 1.4)) continue;
      } else {
        // From the quai: the boat must lie against the wall below.
        if (pl.y > 0.6 || Math.abs(pl.x) < WALL_IN - 4.2 || Math.abs(pl.x) > WALL_IN) continue;
        const near = Math.abs(b.x) - b.halfW - WALL_IN;
        if (near > 6 || Math.sign(b.x) !== Math.sign(pl.x) || Math.abs(b.z - pl.z) > b.halfL + 2.5) continue;
      }
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  board(pl, b) {
    const g = this.game;
    if (b.dead) { g.hud.toast('Il est fichu, celui-là.'); return; }
    const fromQuai = !pl.swim;
    // Whoever was at the helm goes over the side.
    if (b.driver && b.driver !== 'player') {
      const h = b.driver.h;
      h.root.removeFromParent();
      const p = b.doorPoint(rand() < 0.5 ? 1 : -1);
      this.swimmers.push({ h, x: p.x, z: p.z, heading: b.heading + Math.PI / 2, t: 0, cop: b.copBoat });
      g.scene.add(h.root);
      this.splash(p.x, p.z, 1);
      if (b.crewH) b.crewH.shift();
      g.police.crime(b.copBoat || b.police ? 3 : 1, pl.x, pl.z, 'carjack');
      g.stats.carjacks = (g.stats.carjacks || 0) + 1;
    } else if (b.playerOwned) {
      // Back in a boat already taken: nobody calls the police twice.
    } else if (b.policeDock) {
      g.police.crime(2, pl.x, pl.z, 'theft');
    } else if (b.forHire && !b.rented) {
      g.police.crime(1, pl.x, pl.z, 'theft');
      g.hud.toast('Bateau de location volé : les Canotiers vont appeler la police.');
    } else if (b.moored && !b.rented && !b.playerOwned) {
      g.police.crime(1, pl.x, pl.z, 'theft');
    }
    if (b.copBoat) { b.copBoat = false; b.siren = false; }
    const enter = () => {
      b.moored = null;
      b.ai = null;
      b.driver = 'player';
      b.playerOwned = true;
      pl.swim = false; pl.dive = null; pl.climb = null;
      pl.vehicle = b; pl.lastVehicle = b;
      pl.vx = pl.vz = 0;
      g.audio.door();
      g.stats.boats = (g.stats.boats || 0) + 1;
      g.events.emit('enterVehicle', b);
      if (!this.boatTip) { this.boatTip = true; g.hud.toast('Bateau : Z/S gaz et marche arrière, Q/D pour virer. F pour descendre près d’une échelle ou d’un ponton.'); }
    };
    if (fromQuai) g.hud.fade(0.5, enter); else enter();
  }

  // A spot on the quai next to a pontoon stair or a ladder within reach.
  landingNear(x, z, reach) {
    let best = null, bd = reach;
    for (const d of this.layout.docks) {
      if (Math.sign(x) !== d.side) continue;
      if (z > d.z0 - 2 && z < d.z1 + 2) { const dd = Math.abs(x - d.x) - 2; if (dd < bd) { bd = dd; best = { x: d.top.x, z: d.top.z, heading: Math.atan2(-d.side, 0) }; } }
    }
    for (const l of this.layout.ladders) {
      if (Math.sign(x) !== l.side) continue;
      const dd = dist(x, z, l.x, l.z);
      if (dd < bd) { bd = dd; best = { x: l.top.x, z: l.top.z, heading: Math.atan2(-l.side, 0), ladder: l }; }
    }
    return best;
  }

  leaveBoat(pl, force = false) {
    const g = this.game, b = pl.vehicle;
    if (!b) return;
    if (!force && b.speed > 9) return;
    const spot = force ? null : this.landingNear(b.x, b.z, b.halfW + 5.5);
    b.driver = null;
    pl.vehicle = null;
    g.scene.add(pl.h.root);
    pl.h.root.rotation.set(0, pl.heading, 0);
    pl.h.root.visible = true;
    g.audio.door();
    g.events.emit('exitVehicle', b);
    if (spot) {
      g.hud.fade(0.5, () => { pl.x = spot.x; pl.z = spot.z; pl.y = 0; pl.swim = false; pl.heading = spot.heading; g.cam.yaw = spot.heading + Math.PI; });
      return;
    }
    // Over the side, on whichever flank faces open water.
    const r = riverOf(b.x);
    let p = b.doorPoint(1);
    if (p.x < r.x0 + 0.6 || p.x > r.x1 - 0.6) p = b.doorPoint(-1);
    pl.x = clamp(p.x, r.x0 + 0.6, r.x1 - 0.6); pl.z = p.z;
    pl.swim = true; pl.y = WATER_Y - 0.3;
    pl.vx = b.vx * 0.3; pl.vz = b.vz * 0.3;
    this.splash(pl.x, pl.z, 1);
  }

  canDive(pl) {
    const g = this.game;
    if (pl.vehicle || g.interior || pl.busy || pl.dead || pl.y > 0.05 || pl.swim || pl.dive || pl.climb) return null;
    const ax = Math.abs(pl.x), side = Math.sign(pl.x);
    if (ax < WALL_IN - 2.4 || ax > WALL_IN - 1.0 || pl.z < RIVER_Z[0] || pl.z > RIVER_Z[1]) return null;
    if (Math.sin(pl.heading) * side < 0.35) return null;
    for (const br of this.layout.bridges) if (Math.abs(pl.z - br.z) < br.width / 2 + 1.5) return null;
    const lx = side * (WALL_IN + 3.5);
    for (const o of this.obstacles()) {
      if (Math.abs(o.x - lx) < o.halfW + 1.5 && Math.abs(o.z - pl.z) < o.halfL + 1.5) return { blocked: true };
    }
    for (const b of this.boats) if (b.contains(lx, pl.z, 1)) return { blocked: true };
    return { side };
  }

  startDive(pl, side) {
    const g = this.game;
    pl.dive = { vx: side * 3.0, vy: 3.2, t: 0 };
    pl.x = side * (WALL_IN - 0.9);
    pl.y = 0.95;
    pl.heading = Math.atan2(side, 0);
    g.stats.dives = (g.stats.dives || 0) + 1;
    g.audio.noiseBurst(0.1, 600, 0.12);
  }

  // Dive, swim, climb: returns true when the player is in one of them.
  updatePlayer(pl, dt) {
    const g = this.game, input = g.input;
    if (pl.dive) {
      const d = pl.dive;
      d.t += dt;
      d.vy -= 15 * dt;
      pl.x += d.vx * dt; pl.y += d.vy * dt;
      pl.h.animate(dt, 0, 'dive', d.t / 0.8);
      pl.h.root.position.set(pl.x, pl.y, pl.z);
      pl.h.root.rotation.y = pl.heading;
      if (pl.y <= WATER_Y - 0.2) {
        pl.dive = null;
        pl.swim = true;
        pl.vx = d.vx * 0.3; pl.vz = 0;
        this.splash(pl.x, pl.z, 1.6);
        pl.burnT = 0;
        if (!this.swimTip) { this.swimTip = true; g.hud.toast('À l’eau ! Nagez vers une échelle ou un ponton (E) pour remonter, ou montez dans un bateau (F).'); }
      }
      return true;
    }
    if (pl.climb) {
      const c = pl.climb;
      c.t += dt;
      const k = Math.min(1, c.t / c.dur);
      if (k < 0.78) {
        const kk = k / 0.78;
        pl.x = c.x0; pl.z = c.z0; pl.y = lerp(c.y0, 0.95, kk);
        pl.heading = Math.atan2(-c.side, 0) + Math.PI;
        pl.h.animate(dt, 0, 'climb');
      } else {
        const kk = (k - 0.78) / 0.22;
        pl.x = lerp(c.x0, c.x1, kk); pl.z = lerp(c.z0, c.z1, kk); pl.y = lerp(0.95, 0, kk) + Math.sin(kk * Math.PI) * 0.3;
        pl.h.animate(dt, 1.5, 'walk');
      }
      pl.h.root.position.set(pl.x, pl.y, pl.z);
      pl.h.root.rotation.set(0, pl.heading, 0);
      if (k >= 1) { pl.climb = null; pl.swim = false; pl.y = 0; pl.heading = Math.atan2(-c.side, 0); g.audio.door(); }
      return true;
    }
    if (!pl.swim) return false;
    // Front crawl, camera-relative.
    pl.burnT = 0;
    const ax = input.axis(), yaw = g.cam.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx;
    let mx = fx * ax.y + rx * ax.x, mz = fz * ax.y + rz * ax.x;
    const ml = Math.hypot(mx, mz);
    const sprint = input.sprint() && pl.stamina > 0.05;
    let target = 0;
    if (ml > 0.1) { mx /= ml; mz /= ml; target = sprint ? 2.7 : 1.6; }
    pl.stamina = clamp(pl.stamina + (sprint && ml > 0.1 ? -dt * 0.1 : dt * 0.12), 0, 1);
    pl.vx = lerp(pl.vx, mx * target, Math.min(1, 2.5 * dt));
    pl.vz = lerp(pl.vz, mz * target, Math.min(1, 2.5 * dt));
    pl.speed = Math.hypot(pl.vx, pl.vz);
    if (pl.speed > 0.3) pl.heading = dampAngle(pl.heading, Math.atan2(pl.vx, pl.vz), 5, dt);
    pl.x += pl.vx * dt;
    pl.z += (pl.vz + this.flowAt(pl.x) * 0.55) * dt;
    // Walls, river ends, obstacles, boats.
    const r = riverOf(pl.x);
    pl.x = clamp(pl.x, r.x0 + 0.45, r.x1 - 0.45);
    pl.z = clamp(pl.z, RIVER_Z[0], RIVER_Z[1]);
    for (const o of this.obstacles()) {
      const c = Math.cos(-o.heading), s = Math.sin(-o.heading);
      const lx = pl.x - o.x, lz = pl.z - o.z;
      let px = lx * c + lz * s, pz = -lx * s + lz * c;
      const ox = o.halfW + 0.4 - Math.abs(px), oz = o.halfL + 0.4 - Math.abs(pz);
      if (ox <= 0 || oz <= 0) continue;
      if (ox < oz) px += Math.sign(px || 1) * ox; else pz += Math.sign(pz || 1) * oz;
      pl.x = o.x + px * Math.cos(o.heading) + pz * Math.sin(o.heading);
      pl.z = o.z - px * Math.sin(o.heading) + pz * Math.cos(o.heading);
    }
    for (const b of this.boats) {
      if (b.removed || !b.contains(pl.x, pl.z, 0.4)) continue;
      const c = Math.cos(-b.heading), s = Math.sin(-b.heading);
      const lx = pl.x - b.x, lz = pl.z - b.z;
      let px = lx * c + lz * s, pz = -lx * s + lz * c;
      const ox = b.halfW + 0.4 - Math.abs(px), oz = b.halfL + 0.4 - Math.abs(pz);
      if (ox < oz) px += Math.sign(px || 1) * ox; else pz += Math.sign(pz || 1) * oz;
      pl.x = b.x + px * Math.cos(b.heading) + pz * Math.sin(b.heading);
      pl.z = b.z - px * Math.sin(b.heading) + pz * Math.cos(b.heading);
      if (b.speed > 4 && (b.hitSwimmerT || 0) < g.time) {
        b.hitSwimmerT = g.time + 1;
        pl.hurt(b.speed * 2.5);
        this.splash(pl.x, pl.z, 1);
        if (b.driver === 'player') g.police.crime(2, pl.x, pl.z, 'assault');
      }
    }
    const moving = pl.speed > 0.35;
    const surf = WATER_Y + this.wave(pl.x, pl.z);
    pl.y = moving ? surf - 0.28 : surf - 1.32;
    const off = moving ? 0.95 : 0;
    pl.h.gun.visible = false;
    pl.h.animate(dt, pl.speed, moving ? 'swim' : 'tread');
    pl.h.root.position.set(pl.x - Math.sin(pl.heading) * off, pl.y, pl.z - Math.cos(pl.heading) * off);
    pl.h.root.rotation.set(0, pl.heading, 0);
    // Stroke splashes.
    if (moving && Math.random() < dt * (sprint ? 5 : 3)) this.foam.emit(pl.x + rand.range(-0.4, 0.4), pl.z + rand.range(-0.4, 0.4), { size: 0.6, grow: 0.5, life: 1.6, alpha: 0.6 });
    // Ways out: a boat, a ladder or a pontoon.
    const b = this.boardable(pl);
    const land = this.landingNear(pl.x, pl.z, 2.4);
    if (b && !g.hud.helpLocked) g.hud.help(`F : monter dans ${b.def.the}`);
    else if (land) g.hud.help(land.ladder ? 'E : remonter par l’échelle' : 'E : remonter sur le ponton');
    if (b && (input.hit('KeyF') || input.hit('Enter'))) this.board(pl, b);
    else if (land && input.hit('KeyE')) {
      const side = Math.sign(pl.x);
      const lx = land.ladder ? land.ladder.x : side * (WALL_IN + 0.6);
      pl.climb = { t: 0, dur: land.ladder ? 2.4 : 1.4, side, x0: side * (WALL_IN + 0.45), z0: land.ladder ? land.ladder.z : pl.z, y0: land.ladder ? pl.y : WATER_Y + 0.5, x1: land.x, z1: land.z };
      void lx;
      pl.swim = false;
    }
    return true;
  }

  // ---- Effects ------------------------------------------------------------
  splash(x, z, k = 1) {
    const g = this.game, fx = g.effects;
    for (let i = 0; i < 8 + k * 8; i++) {
      const m = fx.sprite(0xeef4f6, 0.75, false, true), mat = m.material;
      m.position.set(x + rand.range(-0.4, 0.4) * k, WATER_Y + 0.2, z + rand.range(-0.4, 0.4) * k);
      const v = new THREE.Vector3(rand.range(-1.5, 1.5) * k, rand.range(2, 5) * Math.sqrt(k), rand.range(-1.5, 1.5) * k);
      const s0 = rand.range(0.4, 0.9) * k;
      fx.add(m, rand.range(0.6, 1.1), (it, kk, dt) => {
        v.y -= 9.8 * dt;
        m.position.addScaledVector(v, dt);
        if (m.position.y < WATER_Y) m.position.y = WATER_Y;
        m.scale.setScalar(s0 * (1.6 - kk * 0.6));
        mat.opacity = 0.75 * kk;
      });
    }
    for (let i = 0; i < 5; i++) this.foam.emit(x + rand.range(-1, 1) * k, z + rand.range(-1, 1) * k, { size: 1.2 * k, grow: 1.2, life: 4, alpha: 0.8 });
    const dp = dist(x, z, g.player.x, g.player.z);
    if (dp < 60) g.audio.splash(k * (1 - dp / 60));
  }

  // Spray thrown up at the bow, or the jet-ski's rooster tail.
  spray(b, k) {
    const fx = this.game.effects;
    const m = fx.sprite(0xf4f8fa, 0.5, false, true), mat = m.material;
    const side = rand() < 0.5 ? 1 : -1;
    const rx = Math.cos(b.heading), rz = -Math.sin(b.heading);
    const bow = b.def.bike ? -b.halfL : b.halfL * 0.45;
    m.position.set(b.x + b.fwdX * bow + rx * b.halfW * side, b.y + 0.3, b.z + b.fwdZ * bow + rz * b.halfW * side);
    const out = b.def.bike ? 0.5 : 2.5;
    const v = new THREE.Vector3(rx * side * out * k + b.vx * 0.5, rand.range(1.2, 3) * k, rz * side * out * k + b.vz * 0.5);
    fx.add(m, 0.7, (it, kk, dt) => {
      v.y -= 9.8 * dt;
      m.position.addScaledVector(v, dt);
      m.scale.setScalar(0.5 + (1 - kk) * 1.6);
      mat.opacity = 0.5 * kk;
    });
  }

  blast(pos, radius, dmg, from) {
    const overWater = this.inWater(pos.x, pos.z);
    if (overWater && pos.y < WATER_Y + 1.5) this.splash(pos.x, pos.z, 3);
    for (const b of this.boats) {
      const d = dist(b.x, b.z, pos.x, pos.z);
      if (d > radius || Math.abs(pos.y - b.y) > radius) continue;
      const k = 1 - d / radius;
      b.damage(dmg * 2.2 * k);
      b.vx += ((b.x - pos.x) / (d || 1)) * k * 6; b.vz += ((b.z - pos.z) / (d || 1)) * k * 6;
      if (k > 0.5 && !b.burnTimer) b.burnTimer = rand.range(0.8, 2.5);
      if (from === 'player') { b.lastHitBy = 'player'; if (b.copBoat || b.police) this.game.police.crime(3, b.x, b.z, 'cop'); }
    }
    const pl = this.game.player;
    if (pl.swim && dist(pl.x, pl.z, pos.x, pos.z) < radius * 0.8) pl.hurt(dmg * 0.5 * (1 - dist(pl.x, pl.z, pos.x, pos.z) / radius));
  }

  explodeBoat(b) {
    const g = this.game, pl = g.player;
    b.explode();
    const p = new THREE.Vector3(b.x, b.y + 1, b.z);
    g.effects.explosion(p);
    this.splash(b.x, b.z, 2.5);
    g.audio.explosion();
    const dp = dist(b.x, b.z, pl.x, pl.z);
    g.cam.shake = Math.max(g.cam.shake, Math.max(0, 1 - dp / 40));
    if (pl.vehicle === b) { this.leaveBoat(pl, true); pl.hurt(150); }
    if (b.crewH) for (const h of b.crewH) h.root.visible = false;
    if (b.lastHitBy === 'player' || b.playerOwned) g.police.crime(b.copBoat || b.police ? 3 : 2, b.x, b.z, 'explosion');
    for (const o of this.boats) {
      if (o === b) continue;
      const d = dist(o.x, o.z, b.x, b.z);
      if (d < 8) o.damage(500 * (1 - d / 8));
    }
    g.events.emit('vehicleExploded', b);
  }

  // Police boats can see you anywhere on open water.
  policeSees() {
    const pl = this.game.player;
    for (const b of this.boats) {
      if (!b.copBoat || b.dead || !b.driver || b.leaving) continue;
      if (dist(b.x, b.z, pl.x, pl.z) < 150 && Math.abs(pl.x) > WALL_IN - 30) return true;
    }
    return false;
  }

  sirenNear() {
    const pl = this.game.player;
    let near = Infinity;
    for (const b of this.boats) if (b.siren && !b.dead && b.driver) near = Math.min(near, dist(b.x, b.z, pl.x, pl.z));
    return near;
  }

  // ---- Course du Rhône --------------------------------------------------------
  buildCourse() {
    const m = MID;
    return [
      [m - 30, 300], [m, 352], [m, 428], [m + 45, 560], [m - 40, 680], [m, 760], [m, 836], [m + 50, 870], [m - 50, 870],
      [m, 836], [m, 760], [m + 35, 640], [m - 35, 500], [m, 428], [m, 352], [m + 45, 250], [m - 45, 120], [m, 32],
      [m, -40], [m + 40, -150], [m - 40, -270], [m, -350], [m, -425], [m + 40, -560], [m - 40, -560], [m, -425],
      [m, -350], [m - 50, -200], [m + 30, -60], [m, 32], [m - 50, 150], [this.raceStart.x, this.raceStart.z],
    ].map(([x, z]) => ({ x, z }));
  }

  buildMarks() {
    const g = this.game;
    const grp = new THREE.Group();
    const buoyMat = new THREE.MeshStandardMaterial({ color: 0xff6a14, roughness: 0.5, emissive: 0x401000, emissiveIntensity: 0.4 });
    const band = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const mk = () => {
      const b = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 2.6, 14), buoyMat);
      body.position.y = 1.1;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.8, 0.35, 14), band);
      ring.position.y = 1.7;
      b.add(body, ring);
      b.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      return b;
    };
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 14, 32, 1, true), beamMat);
    beam.userData.noAO = true;
    const next = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 6, 32, 1, true), beamMat.clone());
    next.material.opacity = 0.1;
    // Start: an inflatable arch by the Hôtel-Dieu pontoon.
    const arch = new THREE.Group();
    const tubeMat = new THREE.MeshStandardMaterial({ color: 0xff2e7e, roughness: 0.6 });
    const t = new THREE.Mesh(new THREE.TorusGeometry(8, 0.7, 10, 36, Math.PI), tubeMat);
    arch.add(t);
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, 512, 96);
    x.fillStyle = '#d81b60'; x.font = 'bold 54px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('COURSE DU RHÔNE', 256, 50);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.7), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide }));
    sign.position.y = 8.3;
    arch.add(sign);
    arch.position.set(this.raceStart.x, WATER_Y, this.raceStart.z);
    arch.rotation.y = Math.PI / 2;
    g.scene.add(arch);
    const a = mk(), b = mk();
    grp.add(a, b, beam, next);
    grp.visible = false;
    g.scene.add(grp);
    return { grp, a, b, beam, next };
  }

  startRace() {
    const g = this.game;
    this.race = { i: 0, t: 0, count: 3.5 };
    g.hud.big('COURSE DU RHÔNE', 'Passez toutes les bouées, sous les ponts, jusqu’à l’arrivée.', 3);
    g.audio.star();
  }

  updateRace(dt) {
    const g = this.game, pl = g.player, R = this.race, M = this.raceMarks;
    const boat = pl.vehicle && pl.vehicle.isBoat ? pl.vehicle : null;
    if (!R) {
      M.grp.visible = false;
      if (boat && !g.missions.active && dist(boat.x, boat.z, this.raceStart.x, this.raceStart.z) < 16 && boat.speed < 4) {
        const best = g.save.boatRace;
        g.hud.help(`E : départ de la Course du Rhône${best ? ` (record ${best.toFixed(1)} s)` : ''}`);
        if (g.input.hit('KeyE')) this.startRace();
      }
      return;
    }
    if (!boat || pl.dead) {
      this.race = null; g.hud.objective(null);
      g.hud.toast('Course abandonnée.');
      return;
    }
    if (R.count > 0) {
      const before = Math.ceil(R.count);
      R.count -= dt;
      if (Math.ceil(R.count) !== before && R.count > 0) { g.hud.big(String(Math.ceil(R.count)), '', 0.8); g.audio.beep(); }
      if (R.count <= 0) { g.hud.big('PARTEZ !', '', 0.8); g.audio.pass(); }
      // Held at the line.
      boat.vx *= 0.9; boat.vz *= 0.9;
    } else R.t += dt;
    const cp = this.course[R.i], nx = this.course[R.i + 1];
    M.grp.visible = true;
    M.a.position.set(cp.x - 7.5, WATER_Y + this.wave(cp.x, cp.z), cp.z);
    M.b.position.set(cp.x + 7.5, WATER_Y + this.wave(cp.x, cp.z), cp.z);
    M.beam.position.set(cp.x, WATER_Y + 7, cp.z);
    M.beam.material.opacity = 0.2 + Math.sin(g.time * 5) * 0.08;
    if (nx) { M.next.visible = true; M.next.position.set(nx.x, WATER_Y + 3, nx.z); } else M.next.visible = false;
    g.hud.objective(`Course du Rhône : bouée ${R.i + 1}/${this.course.length} · ${R.t.toFixed(1)} s`);
    if (R.count <= 0 && dist(boat.x, boat.z, cp.x, cp.z) < 10) {
      R.i++;
      g.audio.pickup();
      if (R.i >= this.course.length) {
        const t = R.t;
        this.race = null;
        g.hud.objective(null);
        M.grp.visible = false;
        const best = g.save.boatRace;
        const medal = MEDALS.find((m) => t <= m.t);
        const prevMedal = best ? MEDALS.findIndex((m) => best <= m.t) : -1;
        const won = medal ? MEDALS.indexOf(medal) : -1;
        let cash = 150;
        if (medal && (prevMedal < 0 || won < prevMedal)) cash = medal.cash;
        g.addMoney(cash);
        if (!best || t < best) g.save.boatRace = t;
        g.hud.big(medal ? `MÉDAILLE D’${medal.name.toUpperCase()}` : 'ARRIVÉE', `${t.toFixed(1)} s · +${formatMoney(cash)}${!best || t < best ? ' · nouveau record !' : ''}`, 5);
        g.audio.pass();
        g.persist();
      }
    }
  }

  // ---- Main update --------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player, cam = g.camera;
    this.hornCd -= dt;
    this.limitSaid -= dt;
    const light = clamp(0.25 + (1 - g.sky.night) * 0.85, 0.25, 1);
    // The river mirror is worth rendering only when a river can be seen.
    const cx = cam.position.x;
    g.gfx.waterInView = !g.interior && (Math.abs(cx) > 250 || cam.position.y < 0.2 || !!pl.swim || !!(pl.vehicle && pl.vehicle.isBoat));
    WATER_FX.uWRain.value = WEATHER.rain;
    // Police on the water.
    const wanted = g.police.wanted;
    const nearWater = pl.swim || (pl.vehicle && pl.vehicle.isBoat) || Math.abs(pl.x) > WALL_IN - 25;
    const cops = this.boats.filter((b) => b.copBoat && !b.dead && !b.leaving && b.driver);
    this.spawnCd -= dt;
    if (wanted > 0 && nearWater && !g.interior && cops.length < POLICE_WANT[wanted] && this.spawnCd <= 0) { this.spawnCd = 5; this.addPoliceBoat(); }
    if (wanted === 0) this.saidPolice = false;
    // Boats.
    for (let i = this.boats.length - 1; i >= 0; i--) {
      const b = this.boats[i];
      if (b.removed) continue;
      const dp = dist(b.x, b.z, pl.x, pl.z);
      if (b !== pl.vehicle) {
        if (b.moored && !b.dead) {
          // Bobbing at the pontoon.
          b.x = b.moored.x; b.z = b.moored.z; b.heading = b.moored.heading;
          b.y = WATER_Y + this.wave(b.x, b.z);
          b.pitch = (this.wave(b.x, b.z + b.halfL) - this.wave(b.x, b.z - b.halfL)) / b.def.len;
          b.roll = Math.sin(g.time * 0.9 + b.z) * 0.02;
          b.sync();
        } else this.updateAI(b, dt);
      }
      // Crew on board.
      if (b.crewH) b.crewH.forEach((h, k) => { if (dp < 220) b.seat(h, k + (b.driver === 'player' ? 1 : 0), dt); else h.root.visible = false; });
      b.visuals(dt, g.sky.night, g.time);
      // Fire, explosion, sinking.
      if (b.burnTimer > 0 && !b.dead) {
        b.burnTimer -= dt;
        if (Math.random() < dt * 20) g.effects.fire(new THREE.Vector3(b.x + rand.range(-0.6, 0.6), b.y + 1, b.z + rand.range(-0.6, 0.6)));
        if (b.burnTimer <= 0) this.explodeBoat(b);
      } else if (!b.dead && b.health < b.maxHealth * 0.35 && dp < 90 && Math.random() < dt * 5) {
        g.effects.smoke(new THREE.Vector3(b.x - b.fwdX * b.halfL * 0.7, b.y + 1, b.z - b.fwdZ * b.halfL * 0.7), 0.25, 0.6);
      }
      if (b.dead) {
        b.sink += dt * 0.35;
        b.pitch = Math.min(0.5, b.sink * 0.2);
        if (Math.random() < dt * 3 && b.sink < 2) this.foam.emit(b.x + rand.range(-1, 1), b.z + rand.range(-1, 1), { size: 1.5, grow: 0.8, life: 3, alpha: 0.6 });
        if (b.sink > 4) { this.removeBoat(b); continue; }
      }
      // Police boats that gave up, or strays far from everything.
      if ((b.leaving && dp > 260) || (b.copBoat && wanted === 0 && dp > 260)) { this.removeBoat(b); continue; }
      // Wakes and spray.
      const sp = b.speed;
      if (sp > 1.2 && dp < 450 && !b.dead) {
        b.wakeT = (b.wakeT || 0) - dt;
        if (b.wakeT <= 0) {
          b.wakeT = sp > 10 ? 0.045 : 0.09;
          const k = Math.min(1, sp / 15);
          const sx = b.x - b.fwdX * b.halfL * 0.9, sz = b.z - b.fwdZ * b.halfL * 0.9;
          const rx = Math.cos(b.heading), rz = -Math.sin(b.heading);
          // Prop wash in the middle, the two arms of the V spreading out.
          this.foam.emit(sx, sz, { size: b.def.wid * 0.8, grow: 0.9 + k, life: 3 + k * 5, alpha: 0.45 + k * 0.4, src: b, wake: true, str: k, heading: b.heading, stretch: 1.4 });
          for (const s of [1, -1]) {
            const bx = b.x + b.fwdX * b.halfL * 0.5 + rx * b.halfW * s, bz = b.z + b.fwdZ * b.halfL * 0.5 + rz * b.halfW * s;
            this.foam.emit(bx, bz, { vx: rx * s * (0.6 + k * 1.8), vz: rz * s * (0.6 + k * 1.8), size: 0.6 + k * 0.5, grow: 0.5 + k * 0.6, life: 2.5 + k * 4, alpha: 0.35 + k * 0.4, src: b, wake: true, str: k, heading: b.heading });
          }
        }
        if (dp < 140 && sp > b.def.maxSpeed * 0.45 && Math.random() < dt * (b.def.bike ? 30 : 14)) this.spray(b, Math.min(1.4, sp / 18));
      }
      // Landing after a jump.
      if (b.landed) {
        if (b.landed > 2) { this.splash(b.x, b.z, Math.min(2, b.landed / 4)); if (b === pl.vehicle) g.cam.shake = Math.min(0.5, b.landed * 0.05); }
        b.landed = 0;
      }
    }
    // The player's boat jumps the wakes of others.
    const pb = pl.vehicle && pl.vehicle.isBoat ? pl.vehicle : null;
    if (pb && pb.speed > 9 && !pb.air) {
      for (const it of this.foam.items) {
        if (it.life <= 0 || !it.wake || it.src === pb || it.max - it.life < 0.6 || it.str < 0.35) continue;
        if (Math.abs(it.x - pb.x) > 2.5 || Math.abs(it.z - pb.z) > 2.5) continue;
        pb.air = 1; pb.vy = 1.5 + pb.speed * 0.09 * it.str;
        break;
      }
    }
    // Overboard boaters swim to the wall and vanish.
    for (let i = this.swimmers.length - 1; i >= 0; i--) {
      const s = this.swimmers[i];
      s.t += dt;
      const side = Math.sign(s.x);
      const want = Math.atan2(side * WALL_IN - s.x, 0);
      s.heading = dampAngle(s.heading, want, 1.5, dt);
      s.x += Math.sin(s.heading) * 1.2 * dt; s.z += Math.cos(s.heading) * 1.2 * dt + this.flowAt(s.x) * 0.5 * dt;
      s.x = side > 0 ? Math.max(s.x, WALL_IN + 0.5) : Math.min(s.x, -WALL_IN - 0.5);
      s.h.animate(dt, 1.2, 'swim');
      s.h.root.position.set(s.x - Math.sin(s.heading) * 0.95, WATER_Y - 0.28 + this.wave(s.x, s.z), s.z - Math.cos(s.heading) * 0.95);
      s.h.root.rotation.set(0, s.heading, 0);
      if (s.t > 25 || dist(s.x, s.z, pl.x, pl.z) > 250) { s.h.root.removeFromParent(); s.h.dispose(); this.swimmers.splice(i, 1); }
    }
    // Swans.
    for (const s of this.swans) {
      s.t += dt;
      let flee = null;
      for (const b of this.boats) if (b.speed > 2 && dist(b.x, b.z, s.x, s.z) < 18) { flee = b; break; }
      if (!flee && pl.swim && dist(pl.x, pl.z, s.x, s.z) < 6) flee = pl;
      const want = flee ? Math.atan2(s.x - flee.x, s.z - flee.z) : s.heading + Math.sin(s.t * 0.2) * 0.3;
      s.heading = dampAngle(s.heading, want, flee ? 3 : 0.4, dt);
      const v = flee ? 2.2 : 0.35;
      s.x += Math.sin(s.heading) * v * dt; s.z += Math.cos(s.heading) * v * dt + this.flowAt(s.x) * 0.1 * dt;
      const r = s.river;
      s.x = clamp(s.x, r.x0 + 1.5, r.x1 - 1.5);
      if (s.z > RIVER_Z[1] || s.z < RIVER_Z[0]) s.heading += Math.PI;
      s.z = clamp(s.z, RIVER_Z[0], RIVER_Z[1]);
      s.mesh.position.set(s.x, WATER_Y + this.wave(s.x, s.z), s.z);
      s.mesh.rotation.y = s.heading;
      s.mesh.visible = dist(s.x, s.z, cam.position.x, cam.position.z) < 220;
    }
    // Pier foam: the current breaking on the piers in view.
    this.pierT = (this.pierT || 0) - dt;
    if (this.pierT <= 0) {
      this.pierT = 0.12;
      for (const p of this.layout.piers) {
        const px = (p.x0 + p.x1) / 2;
        if (dist(px, p.z0, cam.position.x, cam.position.z) > 260) continue;
        this.foam.emit(px + rand.range(-1.5, 1.5), p.z0 - 0.5, { vz: -0.2, size: 1.6, grow: 0.7, life: 3, alpha: 0.5 });
        this.foam.emit(px + rand.range(-2.5, 2.5), p.z1 + 0.5, { vz: this.flowAt(px), size: 1.3, grow: 0.9, life: 5, alpha: 0.35 });
      }
    }
    this.foam.update(dt, light);
    // The player's own boat: sounds.
    if (pb) g.audio.water(Math.min(1, pb.speed / 12) * (pb.air ? 0.2 : 1), Math.min(1, pb.speed / 25));
    else if (pl.swim) g.audio.water(pl.speed > 0.35 ? 0.35 : 0.12, 0.1);
    else g.audio.water(0, 0);
    // Siren from the police boats.
    // Boat hire.
    if (!pl.vehicle && !pl.swim && !g.interior && dist(pl.x, pl.z, this.kiosk.x, this.kiosk.z) < 3 && !pl.dead) {
      g.hud.help('E : louer un bateau (Les Canotiers de Bellecour)');
      if (g.input.hit('KeyE')) this.openHire();
    }
    // Moored boats in reach from the quai.
    if (!pl.vehicle && !pl.swim && !pl.dive && !pl.climb && !g.interior) {
      const b = this.boardable(pl);
      if (b) {
        const label = b.playerOwned || b.rented ? `F : monter dans ${b.def.the}` : b.forHire ? `F : voler ${b.def.the} de location` : b.policeDock ? `F : voler ${b.def.the}` : `F : monter dans ${b.def.the}`;
        if (!g.hud.helpLocked) g.hud.help(label);
        if (g.input.hit('KeyF') || g.input.hit('Enter')) this.board(pl, b);
      } else {
        const dv = this.canDive(pl);
        if (dv && !dv.blocked && !g.hud.helpLocked) g.hud.help(`Espace : plonger dans ${riverOf(pl.x).name}`);
      }
    }
    this.updateRace(dt);
  }

  openHire() {
    const g = this.game, hud = g.hud;
    const dock = this.kiosk.dock;
    const items = RENTALS.map((r) => ({
      label: `${BOAT_TYPES[r.type].name} pour la journée`,
      price: r.price,
      action: () => {
        if (g.money < r.price) { hud.toast('Pas assez d’argent.'); g.audio.fail(); return false; }
        g.addMoney(-r.price);
        let b = this.boats.find((o) => o.forHire && !o.rented && o.moored && o.type === r.type);
        if (!b) {
          const def = BOAT_TYPES[r.type];
          const x = dock.side * (WALL_IN + 3.45 + 0.25 + def.wid / 2 + 0.35), z = dock.z1 - 4;
          b = this.addBoat(r.type, x, z, 0);
          b.moored = { x, z, heading: 0 };
          b.forHire = true;
        }
        b.rented = true;
        hud.closeShop();
        hud.toast(`${BOAT_TYPES[r.type].name} loué : il vous attend au ponton. Approchez-vous du bord et appuyez sur F.`);
        return true;
      },
    }));
    hud.shop('Les Canotiers de Bellecour', 'Location de bateaux sur la Saône. Gilet de sauvetage fourni, permis non exigé (pour ces modèles).', items);
  }

  // ---- Minimap -----------------------------------------------------------------
  drawMinimap(ctx, P, zoom, dot, flash) {
    const L = this.layout;
    // Far banks.
    ctx.fillStyle = '#9b9584';
    let [ax, az] = P(WALL_OUT, -3000);
    ctx.fillRect(ax, az, 3000, 6000);
    [ax, az] = P(-WALL_OUT - 3000, -3000);
    ctx.fillRect(ax, az, 3000, 6000);
    // The Presqu'île beyond the map, and the quais.
    ctx.fillStyle = '#bab2a5';
    for (const s of [1, -1]) {
      for (const [z0, z1] of [[-3000, this.game.grid.minZ], [this.game.grid.minZ + this.game.grid.h, 3000]]) {
        const [x0p, z0p] = P(s > 0 ? 0 : -WALL_IN, z0);
        ctx.fillRect(x0p, z0p, WALL_IN, z1 - z0);
      }
    }
    // Bridges, barges, pontoons.
    ctx.fillStyle = '#d8d0bf';
    for (const b of L.bridges) { const [bx, bz] = P(b.x0, b.z - b.width / 2); ctx.fillRect(bx, bz, b.x1 - b.x0, b.width); }
    ctx.fillStyle = '#4a3a2c';
    for (const o of L.obstacles) { const [ox, oz] = P(o.x - o.halfW, o.z - o.halfL); ctx.fillRect(ox, oz, o.halfW * 2, o.halfL * 2); }
    ctx.fillStyle = '#e8e2d0';
    for (const d of L.docks) { const [dx, dz] = P(d.x - 1.6, d.z0); ctx.fillRect(dx, dz, 3.2, d.z1 - d.z0); }
    dot(this.kiosk.x, this.kiosk.z, 5, '#1e88e5');
    // Boats.
    const pl = this.game.player;
    for (const b of this.boats) {
      if (b === pl.vehicle || b.dead) continue;
      if (b.copBoat) dot(b.x, b.z, 4.5, flash ? '#ff3030' : '#3060ff', null);
      else dot(b.x, b.z, b.def.big ? 4 : 2.5, b.rented ? '#ffd34d' : '#f4f4f4', b.def.big ? '#1d3b6e' : null);
    }
    // Race.
    if (this.race) {
      const cp = this.course[this.race.i], nx = this.course[this.race.i + 1];
      if (nx) dot(nx.x, nx.z, 4, 'rgba(255,216,74,0.5)', null);
      dot(cp.x, cp.z, 7, '#ffd84a', '#000');
    } else dot(this.raceStart.x, this.raceStart.z, 5, '#ff2e7e');
    void zoom;
  }
}
