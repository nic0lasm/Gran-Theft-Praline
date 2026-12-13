// Tear gas. From three stars, when the player digs in on foot (in cover, or
// standing his ground in one spot), a cop lobs a canister at him. It lands,
// rolls, and hisses out a white cloud for about fifteen seconds, carried by
// the wind. Inside, the player coughs, his eyes stream (a milky haze with
// red rims), his aim shakes and his health drains a little: the cloud
// drives him out of his cover. Passers-by caught in it run off coughing;
// cops in it cough and keep their heads down (the SWAT have masks).

import { dist, rand } from '../util.js';
import { CALM } from './peds.js';

const EMIT = 14, FADE = 8, R_MAX = 5.5;

export class TearGas {
  constructor(game) {
    this.game = game;
    this.clouds = [];
    this.cd = 15;     // until the next canister may come
    this.campT = 0;   // how long the player has held his ground
    this.camp = { x: 0, z: 0 };
    this.dose = 0;    // what the player has breathed (0..1.5)
    this.coughT = 0;
    this.hurtAcc = 0;
    this.pedT = 0;
    this.thrown = 0;
  }

  reset() {
    for (const c of this.clouds) if (c.mesh) c.mesh.removeFromParent();
    this.clouds.length = 0;
    this.dose = 0; this.campT = 0; this.cd = 15;
    this.game.player.gas = 0;
  }

  // A canister has come to rest (combat.js): the cloud starts.
  start(x, y, z, mesh) {
    this.clouds.push({ x, z, y: Math.max(0.05, y), t: 0, r: 0.8, k: 1, mesh, puff: 0, hiss: 0 });
    if (this.clouds.length > 3) { const o = this.clouds.shift(); if (o.mesh) o.mesh.removeFromParent(); }
    const g = this.game;
    if (dist(x, z, g.player.x, g.player.z) < 40) g.audio.noiseBurst(0.25, 2600, 0.25, 0.6, 'highpass');
  }

  // Strength of the gas at a point (0 outside every cloud).
  at(x, z) {
    let best = 0;
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i], d = dist(x, z, c.x, c.z);
      if (d < c.r) { const s = c.k * (1 - (d / c.r) * 0.5); if (s > best) best = s; }
    }
    return best;
  }

  update(dt) {
    const g = this.game, pl = g.player, pol = g.police;
    if (g.interior) return;
    this.considerThrow(dt);
    const W = g.weather, wind = W ? (W.state === 'orage' ? 3.5 : 1.2) : 1.2, wa = W ? W.windA || 0 : 0;
    const wx = Math.cos(wa) * wind, wz = Math.sin(wa) * wind;
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i];
      c.t += dt;
      const emitting = c.t < EMIT;
      if (emitting) c.r = Math.min(R_MAX, 0.8 + c.t * 1.1);
      else c.k = Math.max(0, 1 - (c.t - EMIT) / FADE);
      // The cloud is carried off slowly by the wind.
      c.x += wx * 0.12 * dt; c.z += wz * 0.12 * dt;
      if (c.k <= 0) { if (c.mesh) c.mesh.removeFromParent(); this.clouds.splice(i, 1); continue; }
      const near = dist(c.x, c.z, pl.x, pl.z) < 140;
      if (!near) continue;
      // Puffs: thick at the canister, then spread over the cloud.
      c.puff -= dt;
      while (c.puff <= 0) {
        c.puff += emitting ? 0.045 : 0.14;
        const a = rand() * 6.283, rr = emitting ? rand() * c.r * 0.8 : rand() * c.r;
        const at = emitting && rand() < 0.45;
        const px = at ? c.mesh.position.x : c.x + Math.cos(a) * rr, pz = at ? c.mesh.position.z : c.z + Math.sin(a) * rr;
        g.effects.tyreCloud(px, at ? 0.2 : 0.3 + rand() * 1.2, pz, wx * 0.3 + Math.cos(a) * (at ? 1.4 : 0.3), wz * 0.3 + Math.sin(a) * (at ? 1.4 : 0.3), 1.6 * c.k);
      }
      // The hiss.
      if (emitting) {
        c.hiss -= dt;
        const dp = dist(c.mesh.position.x, c.mesh.position.z, pl.x, pl.z);
        if (c.hiss <= 0 && dp < 35) { c.hiss = 0.3; g.audio.noiseBurst(0.34, 5200, 0.09 * (1 - dp / 35), 0.5, 'highpass'); }
      }
    }
    this.breathe(dt);
    this.pedT -= dt;
    if (this.pedT <= 0 && this.clouds.length) { this.pedT = 0.4; this.peds(); }
    if (pol.wanted === 0 && !this.clouds.length) this.cd = Math.max(this.cd, 10);
  }

  // From three stars: a player who stays put on foot gets a canister.
  considerThrow(dt) {
    const g = this.game, pl = g.player, pol = g.police;
    this.cd -= dt;
    const onFoot = !pl.vehicle && !pl.dead && !pl.cuffed && !pl.surrender && !pl.swim;
    if (pol.wanted < 3 || !onFoot) { this.campT = 0; return; }
    // Held ground: within 4 m of where he was, or in cover.
    if (dist(pl.x, pl.z, this.camp.x, this.camp.z) > 4 && !g.cover.active) { this.camp.x = pl.x; this.camp.z = pl.z; this.campT = 0; }
    else this.campT += dt;
    if (this.cd > 0 || this.campT < 5 || this.clouds.length >= 2) return;
    // A cop on foot who can see him, not too close nor too far.
    let thrower = null, bd = 1e9;
    for (const c of pol.cops) {
      if (c.dead || c.downed || c.dragging || c.inVehicle || c.fly || c.rag || c.getup || c.throwT > 0) continue;
      const d = dist(c.x, c.z, pl.x, pl.z);
      if (d < 7 || d > 28 || d > bd) continue;
      if (!g.grid.lineOfSight(c.x, c.z, pl.x, pl.z)) continue;
      thrower = c; bd = d;
    }
    if (!thrower) { this.cd = 2; return; }
    this.cd = rand.range(16, 28);
    this.campT = 2.5;
    // The throw lands a little short or to the side, sometimes right on him.
    const a = rand() * 6.283, off = rand.range(0.4, 2.2);
    thrower.throwT = 0.95;
    thrower.throwAt = { x: pl.x + Math.cos(a) * off, z: pl.z + Math.sin(a) * off };
    thrower.heading = Math.atan2(pl.x - thrower.x, pl.z - thrower.z);
    if (g.speech) g.speech.say(thrower, 'copGas', { cd: 3, force: true });
    this.thrown++;
  }

  // The player's lungs and eyes.
  breathe(dt) {
    const g = this.game, pl = g.player;
    let s = this.clouds.length ? this.at(pl.x, pl.z) : 0;
    if (pl.vehicle) s *= 0.35;
    if (pl.swim || pl.dive) s = 0;
    if (s > 0) this.dose = Math.min(1.5, this.dose + s * dt * 0.9);
    else this.dose = Math.max(0, this.dose - dt * 0.22);
    pl.gas = Math.min(1, this.dose);
    if (this.dose < 0.12 || pl.dead) return;
    // Coughing fits.
    this.coughT -= dt;
    if (this.coughT <= 0) {
      this.coughT = rand.range(0.6, 1.4) / Math.min(1.5, 0.5 + this.dose);
      const v = 0.22 + 0.2 * Math.min(1, this.dose);
      g.audio.noiseBurst(0.12, 520, v, 1.2, 'bandpass');
      g.audio.noiseBurst(0.09, 380, v * 0.8, 1.4, 'bandpass');
      if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.05 + 0.05 * Math.min(1, this.dose));
    }
    // A little harm while it is thick.
    if (s > 0.35 && this.dose > 0.5) {
      this.hurtAcc += dt * 2.5 * s;
      if (this.hurtAcc >= 1) { this.hurtAcc -= 1; if (pl.health > 15) pl.hurt(1); }
    }
  }

  // Passers-by run off coughing; cops (not the SWAT) keep their heads down.
  peds() {
    const g = this.game;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || p.fly || p.rag || p.hostage || p.persistent && !p.cop) continue;
      let c = null;
      for (let i = 0; i < this.clouds.length; i++) {
        const k = this.clouds[i];
        if (Math.abs(p.x - k.x) < k.r && Math.abs(p.z - k.z) < k.r && dist(p.x, p.z, k.x, k.z) < k.r * (0.6 + 0.4 * k.k)) { c = k; break; }
      }
      if (!c) continue;
      if (p.cop) {
        if (!p.swat) { p.suppT = Math.max(p.suppT || 0, 1.2); if (g.speech && rand() < 0.15) g.speech.say(p, 'gasCough', { cd: 5 }); }
        continue;
      }
      if (p.brain) continue;
      if (CALM.has(p.state) || p.state === 'flee' && p.timer < 2) {
        if (p.releaseActivity) p.releaseActivity();
        p.state = 'flee'; p.threat = { x: c.x, z: c.z }; p.timer = rand.range(5, 8);
        if (g.speech && rand() < 0.5) g.speech.say(p, 'gasCough', { cd: 4 });
      }
    }
  }
}
