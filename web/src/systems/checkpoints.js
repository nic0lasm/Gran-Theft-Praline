// The people at the checkpoints of the Fête des Lumières perimeter
// (world/fetePerimeter.js), brought in near the player while it is up: at
// each opening in the barriers a security agent searching the bags of one
// visitor at a time, the municipal police standing in the pen behind the
// blocks. Walking through on foot, the player gets the visual check too.

import { Ped } from './peds.js';
import { randomOutfit, COP_OUTFIT } from '../entities/humanoid.js';
import { WEAPONS } from './weapons.js';
import { rand, dist, dampAngle } from '../util.js';

const NEAR = 100, FAR = 130;
const ASK = ['Bonsoir, vous pouvez ouvrir votre sac ?', 'Bonsoir, contrôle des sacs, s’il vous plaît.', 'Ouvrez bien le sac, merci.', 'Bonsoir ! Le sac, s’il vous plaît.'];
const THANKS = ['C’est bon, bonne fête !', 'Merci, bonne soirée !', 'Allez-y, bonne Fête des Lumières !', 'Merci, vous pouvez passer.'];

// Walk back to the post if pushed off it, then stand facing the way given.
// The police join a chase when the player is wanted.
function standBrain(p, dt) {
  const g = p.game, t = p.post;
  if (p.cop && g.police.wanted > 0) {
    p.h.gun.visible = true;
    g.police.copUpdate(p, dt);
    return;
  }
  if (p.cop) p.h.gun.visible = false;
  const d = dist(p.x, p.z, t.x, t.z);
  if (d > 0.35) {
    p.speed = d > 6 ? 2.8 : 1.3;
    p.anim = 'walk';
    p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(t.x - p.x, t.z - p.z), true, 1.5), 8, dt);
    if (!p.move(dt, true) && d < 1.2) { p.x = t.x; p.z = t.z; }
    return;
  }
  p.speed = 0;
  p.heading = dampAngle(p.heading, t.h, 5, dt);
  p.gestT = (p.gestT || 0) - dt;
  if (p.gestT <= 0) { p.gestT = rand.range(2, 6); p.gest = rand() < (p.busy ? 0.65 : 0.2) ? 'talk' : 'idle'; }
  p.anim = p.gest || 'idle';
}

export class Checkpoints {
  constructor(game) {
    this.game = game;
    this.per = game.world.bellecour && game.world.bellecour.perimeter;
    this.live = new Map(); // entry → its people
  }

  outfitGuard() {
    return { ...randomOutfit(), female: false, role: 'guard', top: 0x151515, jacket: 0x151515, bottom: 0x151515, hat: null, bag: null };
  }

  spawn(e) {
    const g = this.game, L = { gates: [], cops: [] };
    for (const post of e.posts) {
      if (post.kind === 'cop') {
        const p = new Ped(g, post.x, post.z, { cop: true, outfit: { ...COP_OUTFIT }, persistent: true, name: 'Police municipale' });
        p.post = post; p.heading = post.h; p.brain = standBrain; p.h.gun.visible = false;
        g.peds.list.push(p);
        g.police.cops.push(p);
        L.cops.push(p);
        continue;
      }
      const a = new Ped(g, post.x, post.z, { outfit: this.outfitGuard(), persistent: true, name: 'Agent de sécurité' });
      a.post = post; a.heading = post.h; a.brain = standBrain; a.health = 110;
      g.peds.list.push(a);
      const gate = { post, agent: a, visitor: null, wait: rand.range(0, 3), greetAt: -99 };
      // Someone already at the table.
      if (rand() < 0.7) this.visitor(gate, true);
      L.gates.push(gate);
    }
    return L;
  }

  // A visitor coming through the gate to have their bag searched.
  visitor(gate, there) {
    const g = this.game, v = gate.post.visitor, from = there ? v : gate.post.queue;
    const p = new Ped(g, from.x + rand.range(-0.2, 0.2), from.z + rand.range(-0.2, 0.2), { persistent: true });
    p.post = { x: v.x, z: v.z, h: v.h };
    p.heading = there ? v.h : Math.atan2(v.x - from.x, v.z - from.z);
    p.brain = standBrain;
    p.checkT = rand.range(4, 9);
    g.peds.list.push(p);
    gate.visitor = p;
    gate.agent.busy = true;
    gate.asked = false;
  }

  // Done: off into the festival like everyone else.
  release(gate) {
    const p = gate.visitor, e = gate.entry;
    gate.visitor = null;
    gate.agent.busy = false;
    gate.wait = rand.range(1.5, 6);
    if (!p || p.removed || p.dead) return;
    p.brain = null;
    p.persistent = false;
    p.state = 'wander';
    p.timer = rand.range(4, 8);
    p.heading = Math.atan2(e.inward.x, e.inward.z) + rand.range(-0.3, 0.3);
  }

  despawn(L) {
    // (Some may be gone already: bodies cleared, the police's own clean-up.)
    const rm = (p) => { if (p && !p.removed) p.remove(); };
    for (const gt of L.gates) { rm(gt.agent); rm(gt.visitor); }
    for (const c of L.cops) rm(c);
  }

  // In plain sight of the camera, close enough to see someone appear.
  seen(x, z) {
    const g = this.game, cam = g.camera.position;
    const dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz);
    if (d > 60) return false;
    return (-Math.sin(g.cam.yaw) * dx - Math.cos(g.cam.yaw) * dz) > 0.4 * d && g.grid.lineOfSight(cam.x, cam.z, x, z);
  }

  update(dt) {
    const g = this.game, per = this.per;
    if (!per) return;
    const pl = g.player;
    for (const e of per.entries) {
      const d = dist(pl.x, pl.z, e.x, e.z);
      let L = this.live.get(e);
      if (!L && per.active && !g.interior && d < NEAR) {
        L = this.spawn(e);
        for (const gt of L.gates) gt.entry = e;
        this.live.set(e, L);
      } else if (L && (!per.active || g.interior || d > FAR)) {
        this.despawn(L);
        this.live.delete(e);
        continue;
      }
      if (!L) continue;
      for (const gt of L.gates) this.updateGate(gt, dt);
    }
    if (!per.active || g.interior || pl.dead) return;
    // At the wheel by a checkpoint: why the street is shut.
    if (pl.vehicle && per.near(pl.x, pl.z, 16)) g.hud.help('Fête des Lumières : la Presqu’île est fermée aux véhicules, entrée à pied par les contrôles.');
  }

  updateGate(gt, dt) {
    const g = this.game, pl = g.player, a = gt.agent;
    if (a.removed || a.dead) { if (gt.visitor) this.release(gt); return; }
    const p = gt.visitor;
    if (p) {
      if (p.removed || p.dead) { this.release(gt); }
      else if (dist(p.x, p.z, p.post.x, p.post.z) < 0.5) {
        if (!gt.asked) { gt.asked = true; g.speech.say(a, rand.pick(ASK), { cd: 2 }); }
        p.busy = true; // opening the bag, chatting
        p.checkT -= dt;
        if (p.checkT <= 0) { g.speech.say(a, rand.pick(THANKS), { cd: 2 }); this.release(gt); }
      }
    } else {
      gt.wait -= dt;
      const q = gt.post.queue;
      const peds = g.peds;
      if (gt.wait <= 0 && (peds.alive ?? 0) < (peds.lastTarget ?? 0) + 6 && dist(pl.x, pl.z, q.x, q.z) > 2 && !this.seen(q.x, q.z)) this.visitor(gt, false);
      else if (gt.wait <= 0) gt.wait = 1;
    }
    // The player through the gate on foot: the visual check, then on.
    if (pl.vehicle || pl.dead) return;
    const gate = gt.post.gate;
    if (dist(pl.x, pl.z, gate.x, gate.z) > 1.4 || g.time - gt.greetAt < 25) return;
    gt.greetAt = g.time;
    const w = WEAPONS[pl.weapon];
    if (pl.weapon !== 'fists' && w) {
      g.speech.say(a, w.melee ? 'Hé ! On ne rentre pas avec ça !' : 'Une arme ! Police municipale, par ici !', { force: true });
      g.police.crime(1, pl.x, pl.z, 'arme');
    } else {
      g.speech.say(a, 'Bonsoir, ouvrez le sac… Parfait, bonne Fête des Lumières !', { force: true });
    }
  }
}
