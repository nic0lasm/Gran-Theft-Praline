// Bodies in a car's boot (put there by entities/player.js startStow): who
// they were is kept, so they can come out again the same. E at the back
// of the car pulls one out by the arms (and the player is dragging it);
// a hard knock from behind pops the lid and one tumbles out onto the
// road; Sami at the Gerland garage makes them go away, for a fee.
import { Ped } from './peds.js';
import { BOOT_HOOK } from '../entities/vehicle.js';
import { rand } from '../util.js';

export class BootBodies {
  constructor(game) {
    this.game = game;
    this.fee = 150; // (Sami, per body)
    // (queued: the knock comes from inside the physics step)
    this.queue = [];
    this.cars = new Set(); // (the cars with someone in the boot)
    BOOT_HOOK.spill = (v, n) => { if (!this.queue.some((q) => q.v === v)) this.queue.push({ v, n }); };
  }

  reset() { this.queue.length = 0; this.cars.clear(); }

  update() {
    if (this.cars.size && (this.pruneT = (this.pruneT || 0) + 1) > 120) {
      this.pruneT = 0;
      for (const v of this.cars) if (v.removed || !this.count(v)) this.cars.delete(v);
    }
    if (!this.queue.length) return;
    for (const q of this.queue) if (!q.v.removed) this.spill(q.v, q.n);
    this.queue.length = 0;
  }

  // The player heaved this body in: remember who it was.
  stow(v, p) {
    (v.bootList || (v.bootList = [])).push({ outfit: { ...p.outfit, avatar: p.h.avatarName || null }, name: p.name || null });
    v.bootBodies = v.bootList.length;
    this.cars.add(v);
  }

  count(v) { return v && v.bootList ? v.bootList.length : 0; }

  // Out of the boot, dead, a step behind the bumper.
  make(v, back) {
    const g = this.game, e = v.bootList.pop();
    v.bootBodies = v.bootList.length;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let x = v.x - fx * (v.halfL + back), z = v.z - fz * (v.halfL + back);
    if (g.grid.blocked(x, z)) { x = v.x - fx * (v.halfL - 0.3); z = v.z - fz * (v.halfL - 0.3); }
    const p = new Ped(g, x, z, { outfit: e.outfit, name: e.name });
    p.heading = p.vh = v.heading + Math.PI;
    p.fromBoot = true;
    g.peds.list.push(p);
    p.die(null);
    return p;
  }

  // E behind a car with someone in the boot: the lid up, one pulled out,
  // and he is dragging it.
  unload(v) {
    const g = this.game, pl = g.player, b = v.boot;
    if (!this.count(v)) return false;
    if (b) { b.hold = b.max; b.holdT = 1.4; v.doorBusy = true; }
    if (g.audio.door) g.audio.door();
    const p = this.make(v, 0.35);
    g.audio.noiseBurst(0.2, 140, 0.35);
    pl.startDrag(p);
    const left = this.count(v);
    g.hud.toast(left ? `Corps sorti du coffre (encore ${left}).` : 'Corps sorti du coffre.');
    g.stats.bodiesOut = (g.stats.bodiesOut || 0) + 1;
    g.peds.bootSeen(pl, v);
    return true;
  }

  // Rammed from behind with the lid popped: one (or two) fall out, carried
  // by the car's own speed and thrown back.
  spill(v, n) {
    const g = this.game, pl = g.player;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    for (let k = 0; k < n && this.count(v); k++) {
      const p = this.make(v, 0.55 + k * 0.5);
      const r = p.rag;
      // (half the car's speed, thrown back off the sill)
      if (r && r.kick) r.kick({ x: v.vx * 0.5 - fx * rand.range(1.5, 2.5), y: rand.range(1, 1.8), z: v.vz * 0.5 - fz * rand.range(1.5, 2.5) }, rand.range(1, 3));
      g.audio.noiseBurst(0.25, 110, 0.4);
    }
    g.peds.spectate(v.x, v.z, 30, 3);
    const d = Math.hypot(v.x - pl.x, v.z - pl.z);
    if (pl.vehicle === v || pl.lastVehicle === v) {
      g.hud.toast('Le coffre s’est ouvert : un corps est tombé sur la chaussée !');
      if (pl.vehicle === v) g.peds.bootSeen(pl, v);
    } else if (d < 40) g.hud.toast('Un corps vient de tomber d’un coffre !');
  }
}
