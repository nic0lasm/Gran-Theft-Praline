// Going through a body's pockets, as in GTA 6: no more notes popping out
// of the dead. He crouches by the body (E; E held still drags it away),
// a quick rummage in the jacket then the trousers, and he comes up with
// what was on it: cash, spare magazines for the gun it carried, a cop's
// or a GIGN man's kit, a gangster's box of stolen pralines, a TCL card,
// a watch, a bag of coussins… or nothing at all. A gunman brought down
// who gave up can be frisked the same way, alive. People who see it cry
// out; going through a policeman's pockets in front of witnesses is a
// crime of its own. Jo, walking with him, sees to the bodies nearby once
// the shooting is over and hands him what she finds.
//
// Ped fields: p.pockets (rolled the first time someone looks, from the
// ped's kind), p.searched (true once emptied), p.lootBy (the one at it).

import { WEAPONS } from './weapons.js';
import { makeRng, dist, dampAngle } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0x10075);
const DUR = 1.15; // a body: down, two pockets, up (GTA 6 is quick about it)
const DUR_ALIVE = 1.5; // a man on the ground who gave up: frisked
const GRANT = 0.7; // (when the hand comes up with it, as a share of the time)

const TRIFLES = [
  'un paquet de mouchoirs', 'un ticket de PMU perdant', 'un trousseau de clés', 'un plan TCL tout froissé',
  'une carte de la bibliothèque de la Part-Dieu', 'un briquet', 'des tickets de caisse', 'un paquet de chewing-gums',
  'un stylo de la Banque Populaire', 'une carte de fidélité de boulangerie', 'deux pièces de 20 centimes', 'des écouteurs emmêlés',
];

// The weapon a body had (its gun fell from the hand: spare rounds stay in the pockets).
function weaponOf(p) {
  if (p.knife) return 'knife';
  if (p.swat) return 'rifle';
  if (p.cop || p.gunSound || (p.brain && p.brain.armed)) {
    const w = WEAPONS[p.gunSound];
    return w && !w.melee ? p.gunSound : 'pistol';
  }
  return null;
}

const SPARE = { pistol: 24, smg: 60, rifle: 60, shotgun: 12, sniper: 10 };

export class Loot {
  constructor(game) {
    this.game = game;
    this.active = null; // { p, t, dur, alive, got, kx, kz }
    this.jo = null; // Jo's own search: { p, t, ph }
    this.joCd = 0;
  }

  reset() {
    if (this.active && this.active.p) this.active.p.lootBy = null;
    if (this.jo && this.jo.p) this.jo.p.lootBy = null;
    this.active = null; this.jo = null; this.joCd = 0;
  }

  searched(p) { return !!p.searched; }

  // What a body has on it: rolled once, from who it was.
  pockets(p) {
    if (p.pockets) return p.pockets;
    const g = this.game;
    const L = { cash: 0, wpn: null, rounds: 0, armor: 0, stock: 0, tickets: 0, heal: 0, knife: false, things: [] };
    const wpn = weaponOf(p);
    if (wpn && wpn !== 'knife') { L.wpn = wpn; L.rounds = Math.round((SPARE[wpn] || 12) * rnd.range(0.5, 1)); }
    if (p.cop || p.swat) {
      if (rnd() < 0.6) L.cash = rnd.int(5, 40);
      if (p.swat && rnd() < 0.6) { L.armor = 50; L.things.push('un gilet pare-balles'); }
      L.things.push(rnd.pick(['des menottes', 'un carnet de PV', 'une lampe torche', 'une carte de la police nationale']));
    } else if (wpn && wpn !== 'knife') {
      // A gunman, a guard: notes in the pockets, sometimes a box from the Pralus job.
      L.cash = p.armedGuard ? rnd.int(10, 60) : rnd.int(40, 260);
      if (!p.armedGuard && g.stock && rnd() < 0.3) { L.stock = 1; L.things.push('une boîte de pralines Pralus volée'); }
      if (rnd() < 0.35) L.things.push(rnd.pick(['un téléphone jetable', 'un rouleau de scotch', 'une cagoule', 'un paquet de cigarettes']));
    } else {
      // Anyone else.
      const rich = p.state === 'atm' || p.cashT > 0;
      if (wpn === 'knife') { L.knife = rnd() < 0.5; L.cash = rnd.int(10, 80); }
      else if (rich) L.cash = rnd.int(80, 260);
      else if (rnd() < 0.62) L.cash = rnd.int(5, 70);
      if (rnd() < 0.1) { L.tickets = 2; L.things.push('une carte Técély (2 trajets)'); }
      if (rnd() < 0.06) { const v = rnd.int(60, 180); L.cash += v; L.things.push(`une montre (revendue ${v} €)`); }
      if (rnd() < 0.08) { L.heal = 6; L.things.push('des coussins de Lyon (+6 santé)'); }
      if (rnd() < 0.45) L.things.push(rnd.pick(TRIFLES));
      if (!rich && rnd() < 0.15) { L.cash = 0; L.tickets = 0; L.heal = 0; L.things.length = 0; }
    }
    p.pockets = L;
    return L;
  }

  // Someone alive to frisk: a gunman or a cop on the ground who gave up.
  frisky(pl) {
    const g = this.game;
    if (!g.downed) return null;
    let best = null, bd = 1.7;
    for (const p of g.peds.list) {
      const D = p.downed;
      if (!D || !D.give || D.ph !== 'lie' || p.dead || p.removed || p.searched || p.lootBy) continue;
      const dx = p.x - pl.x, dz = p.z - pl.z;
      if (Math.abs(dx) > 2 || Math.abs(dz) > 2) continue;
      const d = Math.hypot(dx, dz);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // Where the hands go: the middle of the body (between the hips and the head).
  centre(p) {
    const h = p.rag && p.rag.headP;
    if (h) return { x: (p.x + h.x) / 2, z: (p.z + h.z) / 2 };
    if (p.downed) { const f = Math.sin(p.heading), c = Math.cos(p.heading); return { x: p.x - f * 0.35, z: p.z - c * 0.35 }; }
    return { x: p.x, z: p.z };
  }

  start(p) {
    const g = this.game, pl = g.player;
    if (p.lootBy || p.removed) return false;
    const alive = !p.dead;
    const c = this.centre(p);
    // He kneels on his own side of the body, 0.55 m off its middle.
    let dx = pl.x - c.x, dz = pl.z - c.z, l = Math.hypot(dx, dz) || 1;
    let kx = c.x + dx / l * 0.55, kz = c.z + dz / l * 0.55;
    if (!g.grid.walkable(kx, kz)) { kx = pl.x; kz = pl.z; }
    this.active = { p, t: 0, dur: alive ? DUR_ALIVE : DUR, alive, got: false, kx, kz, cx: c.x, cz: c.z };
    p.lootBy = pl;
    pl.speed = 0; pl.vx = pl.vz = 0;
    if (pl.prone) pl.clearProne();
    g.hud.help(alive ? 'Vous le fouillez…' : 'Vous fouillez le corps…');
    if (alive && g.speech) g.speech.say(p, 'downedLooted', { cd: 2, force: true });
    this.witnesses(pl, p);
    return true;
  }

  stop() {
    const a = this.active;
    if (a && a.p) a.p.lootBy = null;
    this.active = null;
  }

  // Player side, each frame at it (from player.updateOnFoot). True: handled.
  updatePlayer(dt) {
    const g = this.game, pl = g.player, input = g.input, a = this.active, p = a.p;
    a.t += dt;
    const ax = input.axis();
    const quit = p.removed || p.dragBy || (p.dead !== !a.alive) || (a.alive && (!p.downed || !p.downed.give))
      || pl.rag || pl.dead || pl.vehicle || pl.swim || input.aiming()
      || (a.t > 0.2 && (input.hit('KeyE') || input.hit('KeyF') || input.hit('Space') || Math.hypot(ax.x, ax.y) > 0.5));
    if (quit) { this.stop(); return false; }
    // To the kneeling spot, face to the body.
    const k = Math.min(1, dt * 10);
    const nx = pl.x + (a.kx - pl.x) * k, nz = pl.z + (a.kz - pl.z) * k;
    if (g.grid.walkable(nx, nz)) { pl.x = nx; pl.z = nz; }
    pl.speed = 0; pl.vx = pl.vz = 0;
    pl.heading = dampAngle(pl.heading, Math.atan2(a.cx - pl.x, a.cz - pl.z), 12, dt);
    const u = Math.min(1, a.t / a.dur);
    if (!a.got && u >= GRANT) { a.got = true; this.grant(p, 'player'); }
    // (a rustle of cloth now and then)
    if ((a.rus = (a.rus || 0) - dt) <= 0 && u > 0.15 && u < GRANT) { a.rus = 0.28; g.audio.noiseBurst(0.06, 2600, 0.05, 2, 'bandpass'); }
    pl.h.gun.visible = false;
    pl.h.animate(dt, 0, 'loot', u);
    if (u >= 1) this.stop();
    return true;
  }

  // What was in the pockets goes to him (Jo's finds too: she hands them over).
  grant(p, by) {
    const g = this.game, pl = g.player;
    const L = this.pockets(p);
    p.searched = true;
    const got = [];
    if (L.cash > 0) { g.addMoney(L.cash); got.push(`${L.cash} €`); g.audio.cash(); }
    if (by === 'player') {
      if (L.wpn && L.rounds > 0 && WEAPONS[L.wpn]) {
        // (rounds for a gun of his kept in the boot go with it; a gun he has
        // no room for on him stays on the body: armory.js)
        const ok = pl.hasWeapon(L.wpn) ? pl.giveWeapon(L.wpn, L.rounds)
          : g.armory.owns(L.wpn) ? (g.armory.addAmmo(L.wpn, L.rounds), true)
          : pl.giveWeapon(L.wpn, L.rounds, true);
        if (ok) got.push(`${L.rounds} cartouches (${WEAPONS[L.wpn].name.toLowerCase()})`);
      }
      if (L.knife && WEAPONS.knife && !g.armory.owns('knife') && pl.giveWeapon('knife', 0, true)) got.push('un couteau');
      if (L.armor && pl.armor < 100) pl.armor = Math.min(100, pl.armor + L.armor);
      if (L.heal) pl.health = Math.min(100, pl.health + L.heal);
      if (L.tickets && g.tram) g.tram.tickets += L.tickets;
      if (L.stock && g.stock) g.stock.add(L.stock);
      got.push(...L.things);
    } else {
      // (Jo keeps the trifles, hands over the cash and the pralines)
      if (L.stock && g.stock) { g.stock.add(L.stock); got.push(L.stock > 1 ? `${L.stock} boîtes de pralines` : 'une boîte de pralines'); }
    }
    g.stats.looted = (g.stats.looted || 0) + 1;
    if (by === 'player') {
      g.hud.toast(got.length ? 'Fouillé : ' + got.join(', ') + '.' : rnd.pick(['Rien. Pas même un ticket de métro.', 'Les poches sont vides.', 'Rien d’intéressant.']));
      if (!got.length) g.audio.tone(220, 0.08, 0.04, 'triangle'); else g.audio.pickup();
    } else if (got.length) g.hud.toast(`${g.partner && g.partner.as ? 'Nicolito' : 'Jo'} a fouillé le corps : ${got.join(', ')}.`);
    g.events.emit('looted', p, by);
    return got.length > 0;
  }

  // Seen at it: a gasp, some run, the bold stare; a policeman's pockets in
  // front of people, or a cop seeing any of it, is a crime.
  witnesses(pl, body) {
    const g = this.game;
    let seen = 0, cop = false;
    for (const o of g.peds.list) {
      if (o === body || o.dead || o.inVehicle || o.rag || o.fly || o.removed || o.ally || o.downed) continue;
      const dx = pl.x - o.x, dz = pl.z - o.z;
      if (Math.abs(dx) > 20 || Math.abs(dz) > 20) continue;
      const d = Math.hypot(dx, dz);
      if (d > 20 || d < 0.5) continue;
      if ((Math.sin(o.heading) * dx + Math.cos(o.heading) * dz) / d < 0.2 && d > 4) continue;
      if (!g.grid.lineOfSight(o.x, o.z, pl.x, pl.z)) continue;
      seen++;
      if (o.cop) { cop = true; continue; }
      if (o.persistent || o.brain || o.managed || o.state === 'flee' || o.state === 'duck') continue;
      if (seen === 1 && g.speech) g.speech.say(o, body.cop ? 'lootCopSeen' : 'lootSeen', { force: true });
      o.releaseActivity();
      if (o.bold && rnd() < 0.5) { o.state = 'watch'; o.timer = rnd.range(2, 4); o.faceP = pl; o.speed = 0; }
      else { o.state = 'flee'; o.threat = { x: pl.x, z: pl.z }; o.timer = rnd.range(4, 8); }
    }
    if (cop) g.police.crime(body.cop ? 3 : 2, pl.x, pl.z, 'looting');
    else if (seen && body.cop) g.police.crime(2, pl.x, pl.z, 'looting');
    else if (seen && g.police.wanted === 0 && body.killer === 'player') g.police.crime(1, pl.x, pl.z, 'looting');
    return seen;
  }

  // ---- Jo going through the bodies (from Partner.think, walking with him) ----
  // True while she is at it (think does nothing else then).
  joUpdate(P, p, dt, dP) {
    const g = this.game, pl = g.player;
    this.joCd -= dt;
    let J = this.jo;
    if (!J) {
      if (this.joCd > 0) return false;
      this.joCd = 1.2;
      if (g.police.wanted > 1 || pl.vehicle || dP > 14 || P.order !== 'follow') return false;
      // (a body nearby, of someone who fought them: not any passer-by)
      let best = null, bd = 13;
      for (const o of g.peds.list) {
        if (!o.dead || o.removed || o.searched || o.lootBy || o.dragBy || o.inVehicle || !o.rag) continue;
        if (!(o.cop || o.swat || o.gunSound || o.knife || (o.brain && o.brain.armed))) continue;
        const d = dist(o.x, o.z, p.x, p.z);
        if (d < bd && dist(o.x, o.z, pl.x, pl.z) < 18) { bd = d; best = o; }
      }
      if (!best) return false;
      J = this.jo = { p: best, t: 0, ph: 'go' };
      best.lootBy = p;
      P.say(rnd() < 0.5 ? 'joLoot' : 'joLootGo', false, 20);
    }
    const o = J.p;
    if (o.removed || o.dragBy || !o.dead || o.searched || o.lootBy !== p || dP > 22 || g.police.wanted > 1 || pl.vehicle) {
      if (o.lootBy === p) o.lootBy = null;
      this.jo = null; this.joCd = 4;
      return false;
    }
    const c = this.centre(o);
    if (J.ph === 'go') {
      J.t += dt;
      const d = dist(p.x, p.z, c.x, c.z);
      if (d > 0.7 && J.t < 9) { P.goTo(p, c.x, c.z, 2.6, dt, 'run'); return true; }
      if (d > 0.9) { o.lootBy = null; this.jo = null; this.joCd = 6; return false; }
      J.ph = 'search'; J.t = 0;
    }
    J.t += dt;
    p.speed = 0;
    p.heading = dampAngle(p.heading, Math.atan2(c.x - p.x, c.z - p.z), 10, dt);
    p.anim = 'loot'; p.lootU = Math.min(1, J.t / 1.4);
    if (J.t >= 1.4) {
      o.lootBy = null;
      const got = this.grant(o, 'jo');
      P.say(got ? 'joLootDone' : 'joLootEmpty', true, 4);
      this.jo = null; this.joCd = 3;
      p.lootU = 0;
    }
    return true;
  }
}
