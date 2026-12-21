// The retractable bollards of Lyon's pedestrian streets and of the
// Presqu'île's « zone à trafic limité » (world/zoneEntries.js: each one where
// the Métropole's CRITER traffic system has it, with its way, its delivery
// hours, ZTL or not).
//
// A bollard is a steel post 27 cm across standing 70 cm out of the
// carriageway, a red reflective band near its top and a crown of red LEDs
// that blink while it moves. It sinks into its well and rises again:
//  - down through its delivery hours (most 6 h - 11 h 30, the ZTL's 6 h -
//    13 h: Métropole de Lyon), by the game's clock;
//  - for a vehicle that comes to it from inside the closed area (a loop in
//    the road sees it): the player is never shut in;
//  - for a vehicle with its siren on (police, SAMU, fire brigade), from
//    either side;
//  - for a driver of the town who waits at it from outside: a resident's
//    badge, a delivery's remote, a few seconds at the reader.
//  The player's own car from outside, out of the hours, stays out.
// It rises again once nothing stands over it (never under a vehicle).
//
// Up, it is an obstacle cell of the grid (the cars, the walkers and the
// engine's walls go by it), the traffic stops before it (stopLine,
// traffic.js) and steers clear of a street it closes (gateOk).

import * as THREE from 'three';
import { zoneBollards } from '../world/zoneEntries.js';
import { T } from '../world/grid.js';

const R = 0.135, H = 0.7; // the post: radius, height out of the ground (m)
const TRAVEL = 3.2; // seconds from down to up (and back)
const TICK = 0.1; // seconds between two looks when none moves
const SHOW = 180; // m (seen no further: a post a few pixels wide)
const SEE = 14; // vehicles within this of a bollard ask for it (m)
const CLEAR = 3.2; // it rises once no vehicle is within this (m)
const HOLD = 2.5; // seconds it waits down after the last vehicle went
const BADGE = 3.5; // seconds a resident waits at the reader
const GATE_CELL = 16, GATE_R = 7; // the traffic's hash of the closed ways: cells, reach (m)

export class Bollards {
  constructor(game) {
    this.game = game;
    this.list = zoneBollards().map((b) => ({
      ...b, ox: Math.sin(b.out), oz: Math.cos(b.out),
      h: 1, // 1 up, 0 down
      want: 1, hold: 0, wait: 0, blink: 0,
    }));
    this.meshes = [];
    this.gate = null; // (gateCells)
    this.t = 0;
    this.dirty = true;
    if (this.list.length) this.build();
  }

  build() {
    const scene = this.game.scene;
    const n = this.list.length;
    const steel = new THREE.MeshStandardMaterial({ color: 0xb4b9bd, roughness: 0.28, metalness: 0.9 });
    const band = new THREE.MeshStandardMaterial({ color: 0xc81e24, roughness: 0.35, emissive: 0x000000 });
    this.led = new THREE.MeshStandardMaterial({ color: 0x3a0c0c, roughness: 0.3, emissive: 0xff2a1a, emissiveIntensity: 0 });
    const well = new THREE.MeshStandardMaterial({ color: 0x55595c, roughness: 0.6, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // (its geometry from its top down: the mesh moves down as it sinks)
    const post = new THREE.CylinderGeometry(R, R, H, 20, 1, true).translate(0, -H / 2, 0);
    const cap = new THREE.CylinderGeometry(R * 0.96, R, 0.02, 20).translate(0, -0.01, 0);
    const stripe = new THREE.CylinderGeometry(R + 0.002, R + 0.002, 0.07, 20, 1, true).translate(0, -0.12, 0);
    const crown = new THREE.CylinderGeometry(R * 0.7, R * 0.7, 0.012, 16).translate(0, 0.004, 0);
    // The well's ring and its cover plate, flush with the road.
    const ring = new THREE.RingGeometry(R + 0.005, R + 0.11, 24).rotateX(-Math.PI / 2).translate(0, 0.012, 0);
    const mk = (geo, mat, shadow) => {
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.castShadow = shadow; im.receiveShadow = true;
      im.userData.noChunk = true;
      im.frustumCulled = false;
      scene.add(im);
      this.meshes.push(im);
      return im;
    };
    this.parts = [mk(post, steel, true), mk(cap, steel, false), mk(stripe, band, false), mk(crown, this.led, false)];
    const rim = mk(ring, well, false);
    const m = new THREE.Matrix4();
    this.list.forEach((b, i) => { rim.setMatrixAt(i, m.makeTranslation(b.x, 0, b.z)); });
    rim.instanceMatrix.needsUpdate = true;
    this.place();
  }

  // The posts at their heights (a sunk one hidden under the road).
  place() {
    const m = new THREE.Matrix4();
    this.list.forEach((b, i) => {
      // (y 0: the relief raises it in the shader, world/relief.js)
      const y = b.h <= 0.001 ? -5 : H * b.h;
      m.makeTranslation(b.x, y, b.z);
      for (const im of this.parts) im.setMatrixAt(i, m);
    });
    for (const im of this.parts) im.instanceMatrix.needsUpdate = true;
  }

  // Whether a bollard's delivery hours have it down now.
  hoursDown(b) {
    if (!b.down) return false;
    const sky = this.game.sky;
    const t = ((sky ? sky.hours : 12) * 60) % 1440;
    return t >= b.down[0] && t < b.down[1];
  }

  update(dt) {
    if (!this.list.length) return;
    this.t += dt;
    // (ten times a second, every frame while one moves)
    this.acc = (this.acc || 0) + dt;
    if (!this.moving && this.acc < TICK) return;
    dt = this.acc;
    this.acc = 0;
    const g = this.game, pv = g.player && g.player.vehicle;
    let moved = false, anyMoving = false;
    const px = g.player ? g.player.x : 0, pz = g.player ? g.player.z : 0;
    const cars = g.player ? g.vehicles.filter((v) => (v.x - px) ** 2 + (v.z - pz) ** 2 < 240 * 240) : g.vehicles;
    for (const b of this.list) {
      let want = this.hoursDown(b) ? 0 : 1;
      let over = false;
      // (only near the player: the town far off keeps its bollards as they are)
      const near = !g.player || (b.x - g.player.x) ** 2 + (b.z - g.player.z) ** 2 < 220 * 220;
      if (near) {
        let asks = false, waiting = false;
        for (const v of cars) {
          const dx = v.x - b.x, dz = v.z - b.z;
          if (dx > SEE || dx < -SEE || dz > SEE || dz < -SEE) continue;
          const d = Math.hypot(dx, dz);
          if (d > SEE) continue;
          // (nor up under one left standing over it)
          const hx = Math.sin(v.heading), hz = Math.cos(v.heading);
          if (Math.abs(dx * hx + dz * hz) < (v.halfL || 2) + 0.4 && Math.abs(dx * hz - dz * hx) < (v.halfW || 1) + 0.4) over = true;
          // (a parked car, an empty one: nobody to ask)
          if (v.dead || !v.driver) continue;
          if (d < CLEAR + (v.halfL || 2) && v.speed > 0.3) over = true;
          if (v.def.cycle || v.def.bike || v.def.scoot || v.def.skate) continue;
          const coming = -(dx * hx + dz * hz) > 0 || v.speed < 0.5;
          if (!coming && d > CLEAR + (v.halfL || 2)) continue;
          const side = dx * b.ox + dz * b.oz; // > 0: outside
          if (v.siren) { asks = true; continue; }
          // (from inside it always sinks: those that let the vehicles in
          // only have a loop on that side too, and nobody is shut in)
          if (side < 0) { asks = true; continue; }
          // (a driver of the town waiting outside: a resident's badge, a
          // delivery's remote; even at one that lets the vehicles out only,
          // rather than a queue that never moves)
          if (side > 0 && v !== pv && v.driver !== 'player' && v.speed < 0.6 && d < 10) waiting = true;
        }
        b.wait = waiting ? b.wait + dt : 0;
        if (b.wait > BADGE) asks = true;
        if (asks) b.hold = HOLD;
        else if (b.hold > 0 && !over) b.hold -= dt;
        if (b.hold > 0) want = 0;
      }
      // (never up under a vehicle)
      if (want === 1 && over && b.h < 0.95) want = b.h > 0 ? -1 : 0;
      const target = want < 0 ? b.h : want;
      if (b.h !== target) {
        b.h = target > b.h ? Math.min(target, b.h + dt / TRAVEL) : Math.max(target, b.h - dt / TRAVEL);
        moved = true;
        anyMoving = true;
        b.blink = 1;
      } else b.blink = 0;
      b.want = target;
    }
    this.moving = anyMoving;
    // (drawn only with one within SHOW m of the camera: most of the town has
    // none)
    const cam = g.camera && g.camera.position;
    if (cam) {
      let show = false;
      for (const b of this.list) if ((b.x - cam.x) ** 2 + (b.z - cam.z) ** 2 < SHOW * SHOW) { show = true; break; }
      for (const im of this.meshes) im.visible = show;
    }
    if (moved || this.dirty) { this.place(); this.dirty = false; }
    // The LEDs: blinking while a bollard moves (one material for all: on
    // while any near one moves, else a dim glow at night).
    const hr = g.sky ? g.sky.hours : 12, night = hr < 8 || hr > 17.5;
    this.led.emissiveIntensity = anyMoving ? (Math.floor(this.t * 3) % 2 ? 2.2 : 0.1) : night ? 0.8 : 0.15;
    this.cells();
  }

  // A bollard up is an obstacle cell of the town's grid (what the cars,
  // the walkers and the engine's walls go by, physics.js ensureStatics),
  // its own cell again once down.
  cells() {
    const g = this.game.world && this.game.world.grid;
    if (!g) return;
    for (const b of this.list) {
      if (b.cell === undefined) {
        const t = g.type(b.x, b.z);
        b.cell = t === T.BUILD || t === T.WATER || t === T.OBST ? null : t;
      }
      if (b.cell === null) continue;
      const up = b.h > 0.35;
      if (up === !!b.solid) continue;
      g.set(g.ix(b.x), g.iz(b.z), up ? T.OBST : b.cell);
      b.solid = up;
      if (this.game.bodies && this.game.bodies.dropStaticsAt && this.game.grid === g) this.game.bodies.dropStaticsAt(b.x, b.z);
    }
  }

  // Distance to a closed bollard ahead of a car of the town going (fx, fz)
  // that it may not pass (traffic.js: it stops before it as at a red light),
  // or Infinity.
  stopLine(v, fx, fz) {
    let best = Infinity;
    for (const b of this.list) {
      if (b.h < 0.05 && b.want === 0) continue;
      const dx = b.x - v.x, dz = b.z - v.z;
      if (dx > 30 || dx < -30 || dz > 30 || dz < -30) continue;
      const along = dx * fx + dz * fz;
      if (along < (v.halfL || 2) || along > 26) continue;
      if (Math.abs(dx * fz - dz * fx) > 3) continue;
      // (from inside, where it lets them out, it sinks for them: no stop)
      const inside = -(dx * b.ox + dz * b.oz) < 0;
      if (inside) continue;
      if (v.siren) continue;
      if (along + 3 < best) best = along + 3;
    }
    return best;
  }

  // Whether the traffic may drive (fx, fz) at (x, z): not into a street a
  // bollard up closes (traffic.js scores the way away).
  gateOk(x, z, fx, fz) {
    const cell = this.gateCells(x, z);
    if (!cell) return true;
    for (const b of cell) {
      if (b.h < 0.5 && b.want === 0) continue;
      const dx = x - b.x, dz = z - b.z;
      if (dx * dx + dz * dz > GATE_R * GATE_R) continue;
      // (going in: against its way out)
      if (fx * b.ox + fz * b.oz < -0.3 * Math.hypot(fx, fz)) return false;
    }
    return true;
  }

  // The bollards within GATE_R of (x, z): a hash of GATE_CELL m cells.
  gateCells(x, z) {
    if (!this.gate) {
      this.gate = new Map();
      for (const b of this.list) {
        for (let i = Math.floor((b.x - GATE_R) / GATE_CELL); i <= Math.floor((b.x + GATE_R) / GATE_CELL); i++) {
          for (let j = Math.floor((b.z - GATE_R) / GATE_CELL); j <= Math.floor((b.z + GATE_R) / GATE_CELL); j++) {
            const k = i * 65536 + j, l = this.gate.get(k);
            if (l) l.push(b); else this.gate.set(k, [b]);
          }
        }
      }
    }
    return this.gate.get(Math.floor(x / GATE_CELL) * 65536 + Math.floor(z / GATE_CELL));
  }

  // For the tests and the views: the bollards' states.
  states() {
    return this.list.map((b) => ({ x: b.x, z: b.z, h: b.h, ztl: b.ztl, kind: b.kind }));
  }
}
