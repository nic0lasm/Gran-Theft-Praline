// The awnings and the Christmas lights in the wind (world/hangWind.js for
// the forces and the shaders that move them).
//
// Each frame: the wind's speed and the phases of the cloth's ripple and of
// the valances' flutter (their rate set by the street's wind, summed here
// so that a change of wind never jumps them) go to the shaders.
//
// The awnings, every quarter of a second: what the wind does to each (the
// same sums as its shader), and who rolls it in.
//   - Most of the cafés' awnings are motorised and carry a wind sensor on
//     their front bar (an accelerometer, as the Somfy Eolis 3D): when the
//     bar's bouncing passes its threshold (about 9 cm, a 7 m/s gust under
//     it) the motor winds the awning in, some twenty seconds, and holds it
//     in for twelve minutes after the last strong shake (EN 13561 awnings
//     of class 2 are tested to about 10 m/s; the sensors are set below).
//   - The others are wound by hand: the shopkeeper winds it in a minute or
//     two after the gusts pass 8.5 m/s, takes half a minute about it, and
//     lets it out again after a calm half-hour.
//   - Shops shutting for the night wind theirs in the same way, and those
//     opening wind it out: no more awnings appearing and vanishing at once.
// Rolled in, its cloth gives no shelter from the rain (peds.js), and the
// index of the awnings' mesh leaves it out (world/shutters.js).
//
// Near the player an awning flapping hard is heard: the dull clap of its
// cloth and valance.
//
// The strings of lights need nothing per frame beyond the uniforms; at the
// start each gets its street's share of the wind (how open it is, at its
// height), as the awnings do.

import { HANG_FX, awningLoad, swingLean, AWN } from '../world/hangWind.js';
import { clamp, makeRng } from '../util.js';

const rnd = makeRng(0x4a7e11);
const TICK = 0.25; // s
const TRIP = 0.09; // m of the bar's lift (with its bounce) that trips the sensor
const HAND = 8.5; // m/s of gust at which a shopkeeper winds it in
const LOCK = 12 / 60, CALM = 30 / 60; // h of game time: sensor's lock after the last shake; calm before winding out again
const SNAP = 320; // m: beyond, the awnings go in or out at once (nobody sees)
// The street's share of the roof wind at height y above it (as Wind.at).
const shareAt = (ex, y) => { const st = 0.33 + 0.55 * ex; return st + (0.92 - st) * clamp(y / 18, 0, 1); };

export class Hanging {
  constructor(game) {
    this.game = game;
    this.on = true;
    this.t = 0; this.phC = 0; this.phV = 0;
    this.A = null; // the awnings' state once the world has them
    this.tick = 0;
    this.clock = null; // game hours, summed (sky.time wraps)
    this.stats = { trips: 0, hand: 0, winding: 0, out: 0, in: 0, claps: 0 };
    this._o = {};
  }

  reset() {
    // (a new game, a respawn: the awnings as the hour has them, the timers cleared)
    if (this.A) this.settle();
  }

  // The awnings' state arrays and the strings' shares, the first time.
  init() {
    const g = this.game, W = g.world, aw = W && W.awnings;
    if (!aw || !g.wind || !g.wind.exposure) return false;
    const n = aw.list.length, hours = aw.hours;
    const byF = new Map(hours.fronts.map((s) => [s.f, s]));
    const A = this.A = {
      n, list: aw.list, s: aw.list.map((f) => byF.get(f)), data: aw.data, tex: aw.tex, hours,
      x: new Float32Array(n), z: new Float32Array(n), share: new Float32Array(n), ext: new Float32Array(n),
      motor: new Uint8Array(n), windIn: new Uint8Array(n), last: new Float64Array(n), pend: new Float32Array(n),
    };
    for (let i = 0; i < n; i++) {
      const f = aw.list[i], G = f.awnGeo, um = (G.u0 + G.u1) / 2, d = G.d0 + G.out * 0.5;
      A.x[i] = f.x + f.nz * um + f.nx * d; A.z[i] = f.z - f.nx * um + f.nz * d;
      A.share[i] = shareAt(g.wind.exposure(A.x[i], A.z[i]), (G.yTop + G.yLow) / 2);
      A.motor[i] = rnd() < 0.65 ? 1 : 0;
      A.data[i * 4 + 1] = A.share[i];
    }
    this.settle();
    // The strings: their street's share of the wind at their height.
    const L = W.illuminations && W.illuminations.swing;
    if (L) {
      const sp = W.illuminations.spans;
      this.S = L;
      L.share = new Float32Array(sp.length);
      const ba = L.bulbs.geometry.attributes.aSw, wa = L.wires.geometry.attributes.aSw;
      L.of.forEach(([b0, b1, w0, w1], j) => {
        const sh = L.share[j] = shareAt(g.wind.exposure(sp[j].mx, sp[j].mz), 6.8);
        for (let i = b0; i < b1; i++) ba.array[i * 4 + 3] = sh;
        for (let i = w0; i < w1; i++) wa.array[i * 4 + 3] = sh;
      });
      ba.needsUpdate = true; wa.needsUpdate = true;
    }
    return true;
  }

  // Every awning as the hour and the wind have it now, no winding.
  settle() {
    const A = this.A;
    for (let i = 0; i < A.n; i++) {
      A.windIn[i] = 0; A.pend[i] = 0; A.last[i] = -1e9;
      const open = A.s[i] ? !A.s[i].down : true;
      A.ext[i] = open ? 1 : 0;
      this.put(i);
    }
    A.tex.needsUpdate = true;
    A.hours.dirty = true;
  }

  put(i) {
    const A = this.A, f = A.list[i], e = A.ext[i];
    const was = f.awnExt;
    f.awnExt = e;
    f.awnIn = e < 0.6;
    // (no shelter under one wound in: peds.js; shutters.js keeps it so too)
    f.closed = (A.s[i] ? A.s[i].down : false) || f.awnIn;
    A.data[i * 4] = e;
    if ((was > 0) !== (e > 0) || was === undefined) A.hours.dirty = true;
  }

  // The awning i in the wind now (tests, the sensors).
  awning(i) {
    const A = this.A, f = A.list[i], o = awningLoad(this.game.wind, A.x[i], A.z[i], f.nx, f.nz, f.awnGeo.out, A.share[i], {});
    o.ext = A.ext[i]; o.windIn = !!A.windIn[i]; o.motor = !!A.motor[i]; o.share = A.share[i]; o.x = A.x[i]; o.z = A.z[i];
    o.open = A.s[i] ? !A.s[i].down : true;
    return o;
  }

  // String j's lean in the wind now (rad).
  string(j) {
    const L = this.S, sp = this.game.world.illuminations.spans[j], r = L.of[j];
    const o = swingLean(this.game.wind, sp.mx, sp.mz, -(sp.bz - sp.az) / sp.l, (sp.bx - sp.ax) / sp.l, L.share[j], r[4]);
    o.r = r[4]; o.omega = r[5]; o.share = L.share[j];
    return o;
  }

  update(dt) {
    const g = this.game, W = g.wind;
    if (!W) return;
    if (!this.A && !this.init()) return;
    const U = this.on && W.on && !g.interior ? W.U : 0;
    this.t = (this.t + dt) % 3600;
    // (the valances flutter at 0.12 U/h in their street's wind; the cloth ripples slower)
    const fV = (AWN.st * U * 0.55) / AWN.valH;
    this.phV = (this.phV + 2 * Math.PI * fV * dt) % (2 * Math.PI * 1000);
    this.phC = (this.phC + 2 * Math.PI * fV * 0.3 * dt) % (2 * Math.PI * 1000);
    HANG_FX.uHang.value.set(U, this.t, this.phC, this.phV);
    // The game's clock (hours), for the sensors' locks and the shopkeepers.
    const sky = g.sky, h = sky ? sky.time : 12;
    let jump = false;
    if (this.clock === null) this.clock = h, this.lastH = h;
    else {
      let dh = h - this.lastH;
      if (dh < -12) dh += 24;
      this.lastH = h;
      if (dh < 0 || dh > 0.5) jump = true; // (slept, a taxi ride, a load)
      else this.clock += dh;
    }
    if (jump) { this.settle(); return; }
    this.wind(dt);
    if ((this.tick -= dt) <= 0) { this.tick = TICK; this.sense(TICK); }
  }

  // Winding in and out, each frame for those on the move.
  wind(dt) {
    const A = this.A, cam = this.game.camera.position;
    let moving = 0, changed = false;
    for (let i = 0; i < A.n; i++) {
      const open = A.s[i] ? !A.s[i].down : true;
      const want = open && !A.windIn[i] ? 1 : 0, e = A.ext[i];
      if (e === want) continue;
      const far = Math.abs(A.x[i] - cam.x) > SNAP || Math.abs(A.z[i] - cam.z) > SNAP;
      // (a motor: some twenty seconds in, a little more out; by hand, half a minute)
      const rate = A.motor[i] ? (want ? 1 / 24 : 1 / 20) : 1 / 32;
      A.ext[i] = far ? want : want > e ? Math.min(1, e + rate * dt) : Math.max(0, e - rate * dt);
      this.put(i);
      changed = true;
      moving++;
    }
    this.stats.winding = moving;
    if (changed) A.tex.needsUpdate = true;
  }

  // The sensors and the shopkeepers.
  sense(dt) {
    const g = this.game, A = this.A, W = g.wind, pl = g.player, o = this._o;
    if (!W.on || g.interior) return;
    let out = 0, inn = 0, clap = 0, clapD = 1e9;
    for (let i = 0; i < A.n; i++) {
      const f = A.list[i];
      if (A.ext[i] > 0) out++; else inn++;
      awningLoad(W, A.x[i], A.z[i], f.nx, f.nz, f.awnGeo.out, A.share[i], o);
      const shake = o.lift * (1 + AWN.bounceK * W.sig);
      if (A.motor[i]) {
        if (A.ext[i] > 0.3 && shake >= TRIP) {
          if (!A.windIn[i]) this.stats.trips++;
          A.windIn[i] = 1; A.last[i] = this.clock;
        } else if (A.windIn[i] && shake >= TRIP * 0.6) A.last[i] = this.clock;
        if (A.windIn[i] && this.clock - A.last[i] > LOCK) A.windIn[i] = 0;
      } else {
        if (o.U >= HAND && A.ext[i] > 0) {
          // (the shopkeeper sees it, and goes out to wind it in)
          if (!A.windIn[i]) {
            if (!(A.pend[i] > 0)) A.pend[i] = 40 + rnd() * 80;
            else if ((A.pend[i] -= dt) <= 0) { A.windIn[i] = 1; A.pend[i] = 0; this.stats.hand++; }
          }
          A.last[i] = this.clock;
        } else if (A.windIn[i] && o.U >= HAND * 0.7) A.last[i] = this.clock;
        else if (!A.windIn[i]) A.pend[i] = 0;
        if (A.windIn[i] && this.clock - A.last[i] > CALM) A.windIn[i] = 0;
      }
      // (near the player: the loudest one flapping)
      if (A.ext[i] > 0.5 && o.U > 4.5) {
        const d = Math.hypot(A.x[i] - pl.x, A.z[i] - pl.z);
        if (d < 14) { const k = clamp((o.U - 4.5) / 6, 0, 1) * (1 - d / 14); if (k > clap) { clap = k; clapD = d; } }
      }
    }
    this.stats.out = out; this.stats.in = inn;
    // The cloth's clap: a few a second, the harder the wind.
    if (clap > 0.05 && g.audio && g.audio.noiseBurst && rnd() < clap * 0.9) {
      g.audio.noiseBurst(0.05 + rnd() * 0.04, 260 + rnd() * 160, 0.05 + 0.13 * clap, 0.7);
      this.stats.claps++;
    }
    void clapD;
  }
}
