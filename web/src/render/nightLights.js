// Street lamps at night. Every lamp paints a pool of light on the ground
// (world/groundDetail.js); the few nearest the camera are also real
// lights (spots aimed down), so people, cars and facades beside them are
// lit too. The lights always stay in the scene (intensity 0 by day) so
// shaders never recompile; when a light moves to another lamp it fades
// out, jumps, and fades in, and the painted pool of a lit lamp is taken
// out in proportion.

import * as THREE from 'three';
import { GROUND_FX } from '../world/groundDetail.js';
import { reliefAt } from '../world/relief.js';

const N = 4; // must match uLive[4] in the ground shader
const HEAD_Y = 5.5; // just under the lantern glass
const POWER = 170; // candela: about the painted pool's brightness under the lamp
const REACH = 55; // lamps further from the camera stay painted only
const CONE = Math.PI * 0.46; // half-angle from straight down

export class NightLights {
  constructor(game) {
    this.game = game;
    this.slots = [];
    for (let i = 0; i < N; i++) {
      // Aimed down with a wide, fully soft cone: a lantern's top and
      // reflector send its light to the street, so a facade a metre or two
      // beside the head no longer flares white (as a bare bulb would).
      const light = new THREE.SpotLight(0xffc68e, 0, 19, CONE, 1, 2);
      light.position.set(0, -50, 0);
      light.target.position.set(0, -60, 0);
      game.scene.add(light, light.target);
      this.slots.push({ light, lamp: null, w: 0 });
    }
    this.pickT = 0;
    this.want = [];
    this._f = new THREE.Vector3();
  }

  // The lamps worth a real light: nearest to a point ahead of the camera.
  pick() {
    const g = this.game, cam = g.camera;
    cam.getWorldDirection(this._f);
    const fl = Math.hypot(this._f.x, this._f.z) || 1;
    const fx = cam.position.x + (this._f.x / fl) * 12, fz = cam.position.z + (this._f.z / fl) * 12;
    const best = [];
    for (const l of g.world.lamps) {
      if (l.out) continue; // (shot out: lampShots.js)
      const dc = Math.hypot(l.x - cam.position.x, l.z - cam.position.z);
      if (dc > REACH) continue;
      const d = Math.hypot(l.x - fx, l.z - fz);
      if (best.length < N || d < best[best.length - 1].d) {
        best.push({ l, d });
        best.sort((a, b) => a.d - b.d);
        if (best.length > N) best.pop();
      }
    }
    this.want = best.map((b) => b.l);
  }

  // A lamp shot out: its light goes at once.
  drop(l) {
    for (const s of this.slots) if (s.lamp === l) { s.lamp = null; s.w = 0; }
    this.want = this.want.filter((w) => w !== l);
  }

  update(dt) {
    const g = this.game;
    const night = g.sky.night;
    const on = night > 0.04 && !g.interior;
    this.pickT -= dt;
    if (on && this.pickT <= 0) { this.pickT = 0.3; this.pick(); }
    const want = on ? this.want : [];
    // Free slots go to wanted lamps that have none.
    for (const s of this.slots) {
      const keep = s.lamp && want.includes(s.lamp);
      if (!keep) s.w = Math.max(0, s.w - dt * 2.5);
      else s.w = Math.min(1, s.w + dt * 2.5);
      if (!keep && s.w === 0) s.lamp = null;
    }
    for (const l of want) {
      if (this.slots.some((s) => s.lamp === l)) continue;
      const free = this.slots.find((s) => !s.lamp);
      if (!free) break;
      free.lamp = l; free.w = 0;
      const r = reliefAt(l.x, l.z); // (on the slopes the city is drawn raised: relief.js)
      free.light.position.set(l.x, (l.y != null ? l.y - 0.3 : HEAD_Y) + r, l.z); // (l.y: a wall lantern's glass)
      free.light.target.position.set(l.x, r, l.z);
    }
    const live = GROUND_FX.uLive.value;
    this.slots.forEach((s, i) => {
      const w = s.lamp ? s.w : 0;
      s.light.intensity = POWER * w * night;
      if (s.lamp) live[i].set(s.lamp.x, s.lamp.z, w); else live[i].set(1e6, 1e6, 0);
    });
  }
}
