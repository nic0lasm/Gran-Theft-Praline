// Breath in the cold: from November to March, when it is cold enough
// (colder at night and early in the morning), people's breath shows, a
// small puff every few breaths, quicker when they run. Near the camera
// only; the puffs share the smoke pool of effects.js (one draw, no new
// shader).

import * as THREE from 'three';
import { rand } from '../util.js';
import { WEATHER } from './weather.js';

// Lyon's mean daily low and high by month (°C, Météo-France normals,
// Lyon-Bron 1991-2020, rounded).
const LOW = [0.9, 1.4, 4.0, 6.6, 10.6, 14.2, 16.4, 16.0, 12.4, 9.2, 4.6, 1.8];
const HIGH = [7.2, 9.0, 13.5, 16.9, 21.0, 25.0, 27.8, 27.3, 22.8, 17.6, 11.4, 7.8];
const _v = new THREE.Vector3();

export class Breath {
  constructor(game) {
    this.game = game;
    this.k = 0; this.checkT = 0;
  }

  // Air temperature now (°C): the street's own (systems/frost.js: the
  // month's normals, the day's weather, a clear or a cloudy night).
  temperature() {
    if (this.game.frost) return this.game.frost.air();
    const sk = this.game.sky, d = sk.date, m = d ? d.getMonth() : 11, h = sk.time;
    // (coldest at 6 h, warmest at 15 h)
    const f = h >= 6 && h <= 15 ? 0.5 - 0.5 * Math.cos(Math.PI * (h - 6) / 9) : 0.5 + 0.5 * Math.cos(Math.PI * ((h < 6 ? h + 24 : h) - 15) / 15);
    return LOW[m] + (HIGH[m] - LOW[m]) * f - 1.5 * WEATHER.rain;
  }

  update(dt) {
    const g = this.game;
    if ((this.checkT -= dt) <= 0) {
      this.checkT = 2;
      const t = this.temperature();
      // (seen below about 9 °C, thicker the colder)
      this.k = g.interior ? 0 : Math.max(0, Math.min(1, (9 - t) / 9));
    }
    if (this.k < 0.05) return;
    const cam = g.camera.position, k = this.k;
    let budget = 4;
    const pl = g.player;
    if (!pl.vehicle && !pl.dead && !pl.rag && !(pl.swim)) budget -= this.breathe(pl, pl.h, pl.speed || 0, dt, k);
    for (const p of g.peds.list) {
      if (budget <= 0) break;
      if (p.dead || p.inVehicle || p.rag || p.fly || p.metroY) continue;
      const dx = p.x - cam.x, dz = p.z - cam.z;
      if (dx * dx + dz * dz > 400) continue;
      budget -= this.breathe(p, p.h, p.speed || 0, dt, k);
    }
  }

  // One person: a breath out every few seconds (quicker running).
  breathe(o, h, speed, dt, k) {
    if (o.breathT === undefined) o.breathT = rand.range(0, 3);
    if ((o.breathT -= dt) > 0) return 0;
    const run = speed > 3;
    o.breathT = run ? rand.range(0.7, 1.1) : rand.range(2.8, 4.2);
    if (!h || !h.head || !h.root.parent) return 0;
    h.head.getWorldPosition(_v);
    const hd = o.heading || 0, fx = Math.sin(hd), fz = Math.cos(hd);
    const x = _v.x + fx * 0.11, y = _v.y + 0.02, z = _v.z + fz * 0.11;
    const out = run ? 0.9 : 0.55;
    const vx = fx * (out + speed * 0.8), vz = fz * (out + speed * 0.8);
    const a = (0.14 + 0.16 * k) * (run ? 1.15 : 1);
    this.game.effects.puff(x, y, z, vx, 0.05, vz, 0.05, run ? 0.5 : 0.38, rand.range(1.1, 1.6) * (0.7 + 0.3 * k), a);
    return 1;
  }
}
