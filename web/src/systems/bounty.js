// Lulu's bad debts: bounty hunting, as Jason and Lucia track people down
// for money in GTA 6. Now and then (or when he asks) Lulu texts a name:
// someone who took boxes on credit and vanished, a runner who kept the
// takings, a mouth that talked to the police. A description, where he was
// last seen, and a price: so much brought in alive to the back of the
// Comptoir, a third of it for a picture of the body.
//
// The search: a circle on the map, somewhere in the city, and in it a man
// (or a woman) who looks like the description, among the passers-by who
// look the same. Seen up close, he is marked. Then, by what kind he is:
//  - a runner: off at a sprint the moment he knows (a hand on him, a gun,
//    someone running at him), into a car if one stops near him;
//  - a hard man: two friends with him, guns under the coats, a shoot-out;
//    hurt badly enough, he goes down on his knees;
//  - a coward: hands up, the money he owes held out (take it and he walks;
//    Lulu will hear of it).
// Taken alive: on his knees with a gun on him, knocked out (fists, a choke
// hold from behind, the taser), or shot down and giving up: E ties his
// wrists. He is walked in front of him, goes in the back of the car with
// him, and may make a run for it if left behind. At the Comptoir's door,
// E hands him over. Dead: a picture of the face (E by the body).
// Seen tying a man up or walking him off by a policeman: a kidnapping.
//
// Ped fields: p.bounty ('mark' | 'mate'), p.bountyArmed, p.tied, p.seatIdx.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { Driver } from './traffic.js';
import { leaveCar } from './roadRage.js';
import { gearGroup } from '../entities/clothes.js';
import { T } from '../world/grid.js';
import { makeRng, dist, dampAngle, clamp, formatMoney, wrapAngle } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xb0a17e);

const FIRST_M = ['Didier', 'Karim', 'Johnny', 'Sébastien', 'Mehdi', 'Gilles', 'Thierry', 'Steve', 'Farid', 'Ludovic', 'Patrice', 'Kevin'];
const FIRST_F = ['Sandra', 'Nadège', 'Linda', 'Samia', 'Jessica', 'Corinne'];
const LAST = ['Chaboud', 'Perrichon', 'Mollard', 'Benhamou', 'Ravier', 'Granjon', 'Faure', 'Delorme', 'Bouvier', 'Ferrand', 'Gaillard', 'Ruffieux'];
const NICK_M = ['la Fourmi', 'le Pied-Nickel', 'Belle Gueule', 'le Notaire', 'Tête de Veau', 'la Bise', 'le Mouflon', 'Coco'];
const NICK_F = ['la Comtesse', 'Pimprenelle', 'la Pie'];
const WHY = [
  ['m’a pris quarante boîtes à crédit avant Noël. Depuis, plus de nouvelles.', 'm’a pris trente boîtes à crédit. Envolée, plus de nouvelles.'],
  ['a gardé la recette de toute une tournée. Trois mille balles.', 'a gardé la recette de toute une tournée. Trois mille balles.'],
  ['a causé aux flics de la rue de Brest. On sait comment ils ont su.', 'a causé aux flics de la rue de Brest. On sait comment ils ont su.'],
  ['revend mes pralines à ma place, sur mes trottoirs, et ne paie rien.', 'revend mes pralines à ma place, sur mes trottoirs, et ne paie rien.'],
  ['m’a emprunté cinq mille euros « pour une semaine ». C’était en juillet.', 'm’a emprunté cinq mille euros « pour une semaine ». C’était en juillet.'],
];

// Who he looks like (the crowd's own faces: lookalikes in the street), as a
// witness would say it. The smaller wardrobe only (all quality levels).
const LOOKS_M = {
  Male_Adult_01: 't-shirt blanc et bermuda beige',
  Male_Adult_06: 'pull rouge et jean',
  Male_Adult_09: 't-shirt noir, jean et baskets blanches',
  Male_Adult_11: 'polo foncé, jean et chaussures marron',
};
const LOOKS_F = {
  Female_Adult_01: 'pull rose, jean, cheveux longs',
  Female_Adult_02: 'haut blanc et jupe bleue',
  Female_Adult_03: 't-shirt violet et pantalon noir',
  Female_Adult_12: 'haut noir et short en jean',
};
const HATS = ['casquette-noire', 'casquette-rouge', 'casquette-beige', 'bonnet-noir', 'bonnet-moutarde', 'gapette'];
const HAT_WORDS = { 'casquette-noire': 'casquette noire', 'casquette-rouge': 'casquette rouge', 'casquette-beige': 'casquette beige', 'bonnet-noir': 'bonnet noir', 'bonnet-moutarde': 'bonnet jaune', gapette: 'casquette plate' };

const KINDS = { runner: { pay: [1100, 1500] }, hard: { pay: [1900, 2600] }, meek: { pay: [800, 1100] } };
const DEAD_SHARE = 0.35;
const SEARCH_R = 45;
const TIE_T = 1.6;

function bountyBrain(p, dt) {
  const B = p.game.bounty, J = B && B.job;
  if (!J || (J.mark !== p && !J.mates.includes(p))) { if (B) B.release(p, false); else p.brain = null; return; }
  if (p === J.mark) B.thinkMark(J, p, dt); else B.thinkMate(J, p, dt);
}
// (Jo and downed.js: who is a gunman)
bountyBrain.armed = (p) => !!p.bountyArmed && !p.tied && p.state !== 'kneel';

export class Bounty {
  constructor(game) {
    this.game = game;
    this.job = null;
    this.offerT = 240; // (the first text, once the story is under way)
    this.told = false;
    this.grudge = 0; // (bribes taken: Lulu is slower to trust him)
  }

  reset() {
    this.letGo();
    if (this.job) this.drop(this.job);
    this.job = null;
    this.offerT = rnd.range(180, 300);
  }

  // The hands at work (tying him): player.js asks each frame.
  get active() { return !!(this.job && this.job.tie); }

  ready() {
    const g = this.game, pl = g.player;
    return !g.missions.active && !g.police.wanted && !g.interior && !pl.dead && !pl.cuffed && !pl.cuffs && !(g.arrest && g.arrest.A) && !(g.deals && g.deals.job && g.deals.job.st !== 'offer');
  }

  // Lulu, on the phone.
  request() {
    const g = this.game;
    if (this.job && this.job.st !== 'offer') { g.hud.toast('Lulu : « Occupe-toi déjà de celui que je t’ai donné. »'); return; }
    this.job = null;
    this.offerT = rnd.range(5, 10);
    this.asked = true;
    g.hud.toast('Lulu : « Des ardoises, j’en ai plein le tiroir. Je t’envoie un nom. »');
  }

  update(dt) {
    const g = this.game;
    if (this.later && g.time > this.later.at) { if (!g.player.dead) g.phone.text('Lulu', this.later.text); this.later = null; }
    if (this.job) { this.updateJob(this.job, dt); if (this.job) this.late(dt); else this.letGo(); return; }
    this.letGo();
    if (!this.ready() || (g.missions.index < 1 && !this.asked)) return;
    if ((this.offerT -= dt) > 0) return;
    if (!this.told) {
      this.told = true;
      g.phone.text('Lulu', 'Dis donc, toi qui cours vite : j’ai des gens qui me doivent de l’argent et qui se cachent. Je te donne leur fiche, tu me les ramènes au Comptoir, par la porte de derrière. Vivants, ils paient. Morts, ils paient moins.');
      this.offerT = 10;
      return;
    }
    this.offer();
  }

  // ---- The text ----------------------------------------------------------------
  offer() {
    const g = this.game, pl = g.player;
    const spot = this.pickSpot();
    if (!spot) { this.offerT = 30; return; }
    this.asked = false;
    const f = rnd() < 0.25;
    const looks = f ? LOOKS_F : LOOKS_M;
    const avatar = rnd.pick(Object.keys(looks));
    const hat = !f && rnd() < 0.75 ? rnd.pick(HATS) : null;
    const glasses = rnd() < 0.3 ? 'solaires' : null;
    const first = rnd.pick(f ? FIRST_F : FIRST_M), last = rnd.pick(LAST), nick = rnd.pick(f ? NICK_F : NICK_M);
    const kind = rnd.pick(['runner', 'runner', 'hard', 'meek']);
    const K = KINDS[kind];
    const alive = Math.round(rnd.range(K.pay[0], K.pay[1]) / 50) * 50;
    const dead = Math.round(alive * DEAD_SHARE / 10) * 10;
    const desc = [looks[avatar], hat && HAT_WORDS[hat], glasses && 'lunettes noires'].filter(Boolean).join(', ');
    const why = rnd.pick(WHY)[f ? 1 : 0];
    const name = `${first} ${last}`, full = `${first} « ${nick} » ${last}`;
    // (the circle on the map: he is somewhere in it, not at its middle)
    const a = rnd() * Math.PI * 2, r = rnd.range(8, SEARCH_R * 0.6);
    const zone = { x: spot.x + Math.sin(a) * r, z: spot.z + Math.cos(a) * r, r: SEARCH_R };
    const J = {
      st: 'offer', kind, f, avatar, hat, glasses, name, nick, full, desc, why, alive, dead, spot, zone,
      expire: g.time + 120, t: 0, mark: null, mates: [], told: {}, spotT: 0, spotted: false, noticeT: 0,
    };
    this.job = J;
    const il = f ? 'Elle' : 'Il';
    g.phone.text('Lulu', `Fiche : ${full}. ${il} ${why} Vu${f ? 'e' : ''} ${spot.where}. Signalement : ${desc}. ${formatMoney(alive)} vivant${f ? 'e' : ''}, ${formatMoney(dead)} mort${f ? 'e' : ''}, photo à l’appui.`,
      { label: `Accepter : ${name}`, act: () => this.accept(J) });
  }

  // Where he hangs about: a pavement or a square 180-420 m off, with a
  // street name, away from the commissariat and from Lulu's door.
  pickSpot() {
    const g = this.game, pl = g.player, grid = g.grid, pois = g.world.pois || {};
    for (let k = 0; k < 50; k++) {
      const a = rnd() * Math.PI * 2, r = rnd.range(180, 420);
      const L = grid.landing(pl.x + Math.sin(a) * r, pl.z + Math.cos(a) * r, 12);
      if (!L || !grid.reachable(L.x, L.z) || grid.type(L.x, L.z) === T.ROAD) continue;
      if (dist(L.x, L.z, pl.x, pl.z) < 150) continue;
      if (pois.commissariat && dist(L.x, L.z, pois.commissariat.x, pois.commissariat.z) < 120) continue;
      if (pois.comptoir && dist(L.x, L.z, pois.comptoir.x, pois.comptoir.z) < 120) continue;
      const name = g.world.zoneName(L.x, L.z);
      if (!name || /Rhône|Saône|Presqu/.test(name)) continue;
      return { x: L.x, z: L.z, where: g.police.where(L.x, L.z) };
    }
    return null;
  }

  accept(J) {
    const g = this.game, pl = g.player;
    if (this.job !== J || J.st !== 'offer' || g.time > J.expire) { g.hud.toast('Lulu : « Trop tard, j’ai mis quelqu’un d’autre dessus. »'); return; }
    if (!this.ready()) { g.hud.toast('Pas maintenant.'); return; }
    J.st = 'search';
    J.deadline = g.time + 300 + dist(pl.x, pl.z, J.zone.x, J.zone.z) / 2;
    g.phone.route(J.zone, `la zone où ${J.f ? 'elle' : 'il'} traîne`);
    g.audio.chime();
  }

  // ---- The job ---------------------------------------------------------------------
  updateJob(J, dt) {
    const g = this.game, pl = g.player, m = J.mark;
    J.t += dt;
    if (J.st === 'offer') {
      if (g.time > J.expire || !this.ready()) { this.job = null; this.offerT = rnd.range(300, 480); }
      return;
    }
    if (J.st === 'done') { this.finish(J); return; }
    if (J.st === 'handover') return;
    // (whatever happens, the dead are dead)
    if (m && m.dead && J.st !== 'dead') this.killed(J);
    if (m && m.removed && J.st !== 'dead') { this.fail(J, `${J.name} a disparu.`); return; }
    if (J.st === 'search' || J.st === 'loiter') {
      if (g.missions.active) { this.fail(J, null, `Lulu : « Fais ta mission. ${J.name} attendra. »`); return; }
      if (g.time > J.deadline) { this.fail(J, `${J.name} a quitté le quartier.`, `Lulu : « Trop lent. Il paraît que ${J.f ? 'elle' : 'il'} a pris un train. »`); return; }
      if (!m && dist(pl.x, pl.z, J.spot.x, J.spot.z) < 150 && !g.interior && !(this.seen(J.spot.x, J.spot.z) && dist(pl.x, pl.z, J.spot.x, J.spot.z) < 70)) this.spawn(J);
      if (!g.interior && !J.spotted) {
        g.hud.objective(`Prime : ${J.full} (${J.desc}), ${J.spot.where}`);
        g.hud.timer(J.deadline - g.time);
      }
      if (m && !J.spotted) this.watchFor(J, m, dt);
      return;
    }
    if (J.st === 'run' || J.st === 'drive') {
      // Lost: far off and out of sight for a while.
      const far = dist(m.x, m.z, pl.x, pl.z) > 160;
      J.lostT = far && !this.seen(m.x, m.z) ? (J.lostT || 0) + dt : 0;
      if (J.lostT > 20) { this.fail(J, `${J.name} vous a semé${J.f ? 'e' : ''}.`, `Lulu : « Tu l’as laissé${J.f ? 'e' : ''} filer ? Bravo l’artiste. »`); return; }
    }
    if (J.st === 'fight') {
      // (all his friends down: he runs or gives up)
      const up = J.mates.filter((p) => !p.dead && !p.removed && !p.downed);
      if (!up.length && !m.dead && !m.rag && !m.downed && J.st === 'fight') {
        if (m.health < 85) this.kneel(J, m, true); else this.run(J, m);
      }
    }
    if (J.st === 'escort') this.updateEscort(J, dt);
    if (J.st === 'escort' || J.st === 'kneel' || J.st === 'fight') {
      const at = J.tied ? m : null;
      if (at && !at.inVehicle && (J.copT = (J.copT || 0) - dt) <= 0) {
        J.copT = 1;
        // (walked off with his hands tied, under a policeman's nose)
        if (!g.police.wanted && this.copSees(at.x, at.z)) {
          g.police.lastCrime = 'kidnap';
          g.police.setWanted(2, pl.x, pl.z);
          g.police.radio(`Enlèvement en cours ${g.police.where(pl.x, pl.z)}, un homme ligoté`, 0);
          g.hud.toast('Un policier vous a vu emmener un homme ligoté !');
        }
      }
    }
    if (J.st === 'dead' && !m.removed && dist(m.x, m.z, pl.x, pl.z) > 220) {
      this.fail(J, 'Le corps est trop loin : plus de photo possible.', null);
    }
    // The objective line.
    if (!g.interior) {
      g.hud.timer(null);
      if (J.st === 'escort') g.hud.objective(m.inVehicle ? `Conduisez ${J.name} au Comptoir du Palais` : `Emmenez ${J.name} au Comptoir du Palais (E à la porte)`);
      else if (J.st === 'dead') g.hud.objective(`Photographiez le corps de ${J.name} (E)`);
      else if (J.tied) g.hud.objective(`Rattrapez ${J.name}`);
      else g.hud.objective(`Attrapez ${J.name} : ${formatMoney(J.alive)} vivant${J.f ? 'e' : ''}, ${formatMoney(J.dead)} mort${J.f ? 'e' : ''}`);
    }
  }

  // Him, by the spot (and his two friends round him, a hard one).
  spawn(J) {
    const g = this.game, s = J.spot;
    const m = this.make(s.x, s.z, { female: J.f, avatar: J.avatar });
    m.bounty = 'mark'; m.speaker = J.name;
    m.health = m.maxHealth = J.kind === 'hard' ? 110 : 80;
    if (J.hat || J.glasses) m.h.setGear(gearGroup({ hat: J.hat, glasses: J.glasses }));
    m.h.vip = true; // (always the realistic body: the hat and the face are the clues)
    m.pockets = { cash: Math.round(J.alive * 0.12) + rnd.int(20, 90), wpn: J.kind === 'hard' ? 'pistol' : null, rounds: J.kind === 'hard' ? rnd.int(8, 16) : 0, armor: 0, stock: 0, tickets: 0, heal: 0, knife: false, things: ['un carnet de dettes'] };
    if (J.kind === 'hard') m.bountyArmed = true;
    J.mark = m; J.st = 'loiter';
    // (where he walks to and fro, waiting for someone, smoking)
    J.pts = [{ x: s.x, z: s.z }];
    for (let k = 0; k < 20 && J.pts.length < 3; k++) {
      const a = rnd() * Math.PI * 2, r = rnd.range(6, 13);
      const L = g.grid.landing(s.x + Math.sin(a) * r, s.z + Math.cos(a) * r, 4);
      if (L && g.grid.reachable(L.x, L.z) && g.grid.type(L.x, L.z) !== T.ROAD && g.grid.clearPath(s.x, s.z, L.x, L.z, 0.3)) J.pts.push({ x: L.x, z: L.z });
    }
    J.pi = 0; J.waitT = rnd.range(3, 7);
    m.waitAnim = rnd.pick(['smoke', 'phone', 'idle']);
    if (J.kind === 'hard') {
      for (let i = 0; i < 2; i++) {
        const a = rnd() * Math.PI * 2;
        const L = g.grid.landing(s.x + Math.sin(a) * 1.8, s.z + Math.cos(a) * 1.8, 4);
        if (!L) continue;
        const q = this.make(L.x, L.z, { female: false, hood: true });
        q.bounty = 'mate'; q.bountyArmed = true;
        q.health = q.maxHealth = 95;
        q.pockets = { cash: rnd.int(30, 160), wpn: 'pistol', rounds: rnd.int(6, 14), armor: 0, stock: 0, tickets: 0, heal: 0, knife: false, things: [] };
        J.mates.push(q);
      }
    }
  }

  make(x, z, o) {
    const g = this.game;
    const outfit = { skin: 0xd8a080, hair: 0x2a1c14, top: 0x444444, bottom: 0x334455, shoes: 0x222222, hat: null, legs: 'pants', sleeves: 'long', ...o };
    const p = new Ped(g, x, z, { persistent: true, outfit });
    p.brain = bountyBrain; p.anim = 'idle';
    g.peds.list.push(p);
    return p;
  }

  // ---- Their brains ----------------------------------------------------------------------
  thinkMark(J, p, dt) {
    const g = this.game, pl = g.player;
    if (p.state === 'choked') { p.speed = 0; p.anim = 'idle'; return; } // (an arm round his neck: player.updateChoke)
    const d = dist(p.x, p.z, pl.x, pl.z), face = Math.atan2(pl.x - p.x, pl.z - p.z);
    // Just back on his feet after a fall: tied, he runs (or is taken back
    // in hand); free, he runs.
    if (J.fell) {
      J.fell = false;
      if (J.tied) { if (d < 3.5 && !pl.vehicle) this.escort(J, false); else this.run(J, p); }
      else if (J.st !== 'run') this.run(J, p);
    }
    const aimed = p.state === 'hands';
    if (aimed) p.state = 'wander';
    const hurt = p.hurtBy; p.hurtBy = null;
    switch (J.st) {
      case 'loiter': {
        // To and fro between his spots, a pause at each.
        const q = J.pts[J.pi];
        if (dist(p.x, p.z, q.x, q.z) > 0.6) walk(p, q.x, q.z, dt, 1.2);
        else {
          p.speed = 0; p.anim = p.waitAnim;
          if ((J.waitT -= dt) <= 0) { J.waitT = rnd.range(4, 9); J.pi = (J.pi + 1) % J.pts.length; }
        }
        // (on his guard: who is this coming?)
        const shot = g.weapons.lastShotT > (J.shotRef ?? (J.shotRef = g.weapons.lastShotT ?? -99)) && d < 40;
        const behind = Math.abs(wrapAngle(face - (p.vh ?? p.heading))) > 2.1;
        const watched = J.spotted && d < 12 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
        J.noticeT = watched && !behind ? J.noticeT + dt * (pl.sneak ? 0.4 : 1) : Math.max(0, J.noticeT - dt * 0.5);
        if (J.noticeT > 4.5 && !J.told.notice) { J.told.notice = true; this.say(p, J.f ? 'Qu’est-ce que vous me voulez, vous ?' : 'Qu’est-ce t’as à me regarder, toi ?'); }
        if (aimed || hurt || shot || (d < 3.2 && !pl.sneak && !behind) || (d < 10 && pl.speed > 4.8 && !behind) || J.noticeT > 7 || (pl.vehicle && d < 5 && pl.vehicle.speed > 4)) {
          this.markSpotted(J);
          this.react(J, p, aimed);
        }
        return;
      }
      case 'run': {
        // Shot and hurt: most give up there and then.
        if (hurt && !J.tied && p.health < 55 && !J.told.hurtRoll) { J.told.hurtRoll = true; if (rnd() < 0.7) { this.kneel(J, p, true); return; } }
        // A gun on him at close range: a runner may stop and give up.
        if (aimed && !J.tied && d < 12) {
          J.aimT = (J.aimT || 0) + dt;
          if (J.aimT > 1.2 && J.kind !== 'hard') { if (!J.told.giveRoll) { J.told.giveRoll = true; if (rnd() < 0.65) { this.kneel(J, p); return; } } }
        }
        // A sprinting player running into him: tackled.
        if (d < 0.95 && !pl.vehicle && pl.speed > 5 && !p.fly && !p.rag) {
          const l = d || 1;
          p.fly = { vx: (p.x - pl.x) / l * 3.5 + pl.vx * 0.5, vz: (p.z - pl.z) / l * 3.5 + pl.vz * 0.5, vy: 0.4, spin: 2 };
          p.ko = rnd.range(2.5, 4);
          g.audio.punch();
          return;
        }
        // Into a car that stops by him: the driver pulled out.
        if (!J.tied && !J.told.car && J.runT > 1.5) {
          const v = this.carNear(p);
          if (v) { J.car = v; J.told.car = true; }
        }
        if (J.car) {
          const v = J.car, door = v.doorPoint(1);
          if (v.removed || v.dead || !v.driver || v.driver === 'player' || v.speed > 4) J.car = null;
          else if (dist(p.x, p.z, door.x, door.z) < 1.3) { this.takeCar(J, p, v); return; }
          else { walk(p, door.x, door.z, dt, 5.4); return; }
        }
        J.runT = (J.runT || 0) + dt;
        p.speed = J.tied ? 3.9 : J.runT < 18 ? 5.7 : 4.5; // (he tires)
        p.anim = J.tied ? 'escorted' : 'run';
        const away = Math.atan2(p.x - pl.x, p.z - pl.z);
        p.heading = dampAngle(p.heading, p.steerFree(away, true, 2.5), 6, dt);
        if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1.2, true);
        if (d < 12 && !J.told.runYell) { J.told.runYell = true; this.say(p, J.tied ? 'Lâche-moi ! Au secours !' : rnd.pick(['C’est Lulu qui t’envoie ?! Va te faire voir !', 'Tu m’auras pas !', 'Laisse-moi tranquille !'])); }
        return;
      }
      case 'plead': {
        // Hands up, the notes held out; a gun on him: on his knees.
        p.speed = 0; p.anim = 'hands';
        p.heading = dampAngle(p.heading, face, 6, dt);
        if (aimed || hurt) { this.kneel(J, p); return; }
        if (d > 14) { J.awayT = (J.awayT || 0) + dt; if (J.awayT > 2.5) this.run(J, p); } else J.awayT = 0;
        return;
      }
      case 'kneel': {
        // On his knees, hands behind the head, waiting for the cable ties;
        // left alone too long, he is off.
        p.speed = 0; p.anim = 'cuffed'; p.kneelK = Math.min(1, (p.kneelK || 0) + dt * 2.5);
        p.heading = dampAngle(p.heading, face, 3, dt);
        p.h.gun.visible = false;
        if (d > 16 || (pl.vehicle && d > 6)) { J.awayT = (J.awayT || 0) + dt; if (J.awayT > 4) { p.kneelK = 0; this.run(J, p); } } else J.awayT = 0;
        return;
      }
      case 'fight': {
        if (hurt && p.health < 50) { this.kneel(J, p, true); return; }
        this.gunfight(p, dt, d, face);
        return;
      }
      case 'escort': {
        this.thinkCaptive(J, p, dt, d);
        return;
      }
      default:
        p.speed = 0; p.anim = 'idle';
    }
  }

  thinkMate(J, p, dt) {
    const g = this.game, pl = g.player, m = J.mark;
    const d = dist(p.x, p.z, pl.x, pl.z), face = Math.atan2(pl.x - p.x, pl.z - p.z);
    const aimed = p.state === 'hands';
    if (aimed) p.state = 'wander';
    const hurt = p.hurtBy; p.hurtBy = null;
    if (J.st === 'loiter') {
      // (standing with him, talking, an eye on the street)
      p.speed = 0; p.anim = 'talk';
      if (m && !m.dead) {
        if (dist(p.x, p.z, m.x, m.z) > 2.4) walk(p, m.x, m.z, dt, 1.4);
        else p.heading = dampAngle(p.heading, Math.atan2(m.x - p.x, m.z - p.z), 3, dt);
      }
      if (aimed || hurt) { this.markSpotted(J); this.react(J, m, true); }
      return;
    }
    if (J.st === 'fight' || J.st === 'run' || J.st === 'kneel' || J.st === 'plead' || J.st === 'drive') {
      // They fight on while he runs or kneels.
      if (!J.matesUp) this.armUp(J);
      this.gunfight(p, dt, d, face);
      return;
    }
    // (him tied up or dead: they are off)
    p.speed = 5; p.anim = 'run';
    const away = Math.atan2(p.x - pl.x, p.z - pl.z);
    p.heading = dampAngle(p.heading, p.steerFree(away, true, 2.5), 6, dt);
    if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1.2, true);
    if (d > 45 && !this.seen(p.x, p.z)) this.release(p, true);
  }

  // Walked in front of him, a hand on the collar.
  thinkCaptive(J, p, dt, d) {
    const g = this.game, pl = g.player;
    p.h.gun.visible = false;
    if (pl.vehicle || g.interior) { p.speed = 0; p.anim = 'escorted'; return; }
    const h = pl.heading, tx = pl.x + Math.sin(h) * 0.58, tz = pl.z + Math.cos(h) * 0.58;
    const dd = dist(p.x, p.z, tx, tz);
    p.anim = 'escorted';
    if (dd < 0.18) { p.speed = 0; p.heading = dampAngle(p.heading, h, 6, dt); return; }
    p.speed = clamp(dd * 3, 0.8, Math.max(1.6, pl.speed + 1));
    const want = Math.atan2(tx - p.x, tz - p.z);
    p.heading = dampAngle(p.heading, want, 10, dt);
    if (dd < 2.5 && g.grid.clearPath(p.x, p.z, tx, tz, 0.25)) {
      const k = Math.min(1, p.speed * dt / dd);
      p.x += (tx - p.x) * k; p.z += (tz - p.z) * k; p.moved = true;
    } else if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  }

  walkAway(p, dt) {
    const pl = this.game.player;
    p.speed = 1.6; p.anim = 'walk';
    const away = Math.atan2(p.x - pl.x, p.z - pl.z);
    p.heading = dampAngle(p.heading, p.steerFree(away, false, 2), 5, dt);
    if (!p.move(dt, false)) p.heading = p.steerFree(p.heading + 1, true);
  }

  // Shooting it out (the deals.js gunman).
  gunfight(p, dt, d, face) {
    const g = this.game, pl = g.player;
    if (pl.dead) return;
    const los = d < 60 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
    p.h.gun.visible = true;
    if (!los || d > 26) {
      p.cover = null; p.crouch = false;
      walk(p, pl.x, pl.z, dt, 4.4);
    } else {
      const cs = d < 5 ? null : g.cover.aiUpdate(p, dt, pl.x, pl.z);
      if (cs === 'move' || cs === 'duck') return;
      p.speed = 0; p.anim = 'aim';
      p.heading = dampAngle(p.heading, face, 10, dt);
      if (!cs && p.suppT > 0.7) { p.anim = 'cover'; p.shootCd = Math.max(p.shootCd || 0, 0.3); }
    }
    if (los && d < 40) {
      p.shootCd = (p.shootCd ?? 0.5) - dt;
      if (p.shootCd <= 0) {
        p.shootCd = rnd.range(0.6, 1.3);
        p.heading = face;
        const jo = g.partner && g.partner.drawFire(p, d);
        if (jo) { p.heading = Math.atan2(jo.x - p.x, jo.z - p.z); g.weapons.npcShoot(p, jo, 0.16); }
        else g.weapons.npcShoot(p, pl, 0.15 * clamp(1.35 - d / 40, 0.3, 1.1));
      }
    }
  }

  // ---- What he does once he knows --------------------------------------------------------
  react(J, p, aimed) {
    if (J.kind === 'hard') { this.fight(J); return; }
    if (J.kind === 'meek') { if (aimed) this.kneel(J, p); else this.plead(J, p); return; }
    if (aimed && rnd() < 0.35) { this.kneel(J, p); return; }
    this.run(J, p);
  }

  markSpotted(J) {
    if (J.spotted) return;
    J.spotted = true;
    const g = this.game;
    g.hud.toast(`C’est ${J.f ? 'elle' : 'lui'} : ${J.full}.`);
    g.audio.tone(660, 0.08, 0.05, 'triangle'); g.audio.tone(990, 0.1, 0.04, 'triangle', 0.09);
    if (g.hud.waypoint && dist(g.hud.waypoint.x, g.hud.waypoint.z, J.zone.x, J.zone.z) < 60) { g.hud.waypoint = null; g.hud.wpRoute = null; }
    const P = g.partner;
    if (P && P.active && P.st === 'with' && !P.p.inVehicle) g.speech.say(P.p, J.f ? 'C’est elle, là. Doucement…' : 'C’est lui, là-bas. Doucement…', { force: true });
  }

  // Looked at, up close, in plain view: it is him.
  watchFor(J, m, dt) {
    const g = this.game, pl = g.player;
    const d = dist(m.x, m.z, pl.x, pl.z);
    const look = d < 18 && this.seen(m.x, m.z) && g.grid.lineOfSight(pl.x, pl.z, m.x, m.z);
    J.spotT = look ? J.spotT + dt * (d < 9 ? 2 : 1) : Math.max(0, J.spotT - dt);
    if (J.spotT > 1.2 || d < 4) this.markSpotted(J);
  }

  run(J, p) {
    J.st = 'run'; J.runT = 0; J.aimT = 0;
    p.kneelK = 0;
    p.h.gun.visible = false;
    if (J.tied) return;
    this.armUp(J);
  }

  plead(J, p) {
    J.st = 'plead';
    J.bribe = Math.round(J.alive * 0.5 / 10) * 10;
    this.say(p, J.f ? `Attendez ! Attendez… J’ai ${J.bribe} € sur moi. Prenez-les et vous m’avez jamais vue.` : `Attends, attends ! J’ai ${J.bribe} € sur moi. Prends-les et tu m’as jamais vu.`);
  }

  kneel(J, p, hurt = false) {
    J.st = 'kneel'; J.awayT = 0;
    p.cover = null; p.crouch = false; p.speed = 0;
    if (p.h.gun.visible && p.bountyArmed) p.h.gun.visible = false;
    this.say(p, hurt ? 'Arrête ! Arrête, je me rends !' : J.f ? 'D’accord, d’accord ! Tirez pas !' : 'OK ! OK ! Tire pas !');
  }

  fight(J) {
    const g = this.game, m = J.mark;
    J.st = 'fight';
    this.armUp(J);
    if (m && !m.dead) { m.alerted = true; m.h.setGun('pistol'); m.h.gun.visible = true; m.gunSound = 'pistol'; m.shootCd = rnd.range(0.6, 1.1); }
    this.say(m, rnd.pick(['Lulu t’envoie ? Dis-lui bonjour de ma part !', 'Allez, on le fume !', 'T’aurais pas dû venir, mon grand.']));
    g.hud.toast(`${J.name} n’est pas venu${J.f ? 'e' : ''} seul${J.f ? 'e' : ''} !`);
  }

  armUp(J) {
    if (J.matesUp) return;
    J.matesUp = true;
    for (const q of J.mates) {
      if (q.dead || q.removed) continue;
      q.alerted = true;
      q.h.setGun('pistol'); q.h.gun.visible = true; q.gunSound = 'pistol';
      q.shootCd = rnd.range(0.4, 0.9);
    }
  }

  // A car slowing by him, a driver at the wheel he can pull out.
  carNear(p) {
    const g = this.game;
    for (const v of g.vehicles) {
      if (v.removed || v.dead || v.police || v.isBoat || v.isHeli || v.plunge || v.personal || v.mission) continue;
      if (!v.driver || v.driver === 'player' || !v.ai || v.speed > 3.5) continue;
      if (v.def.bike || v.def.bus || v.def.cycle || v.def.scoot || v.def.skate || v.def.tram) continue;
      if (Math.abs(v.x - p.x) > 10 || Math.abs(v.z - p.z) > 10) continue;
      const door = v.doorPoint(1);
      if (dist(door.x, door.z, p.x, p.z) < 9 && !g.grid.blocked(door.x, door.z)) return v;
    }
    return null;
  }

  takeCar(J, p, v) {
    const g = this.game, pl = g.player;
    const was = leaveCar(g, v, 'flee', { x: p.x, z: p.z });
    if (!was && v.driver) { J.car = null; return; }
    p.inVehicle = v; v.driver = p;
    v.parked = false;
    v.ai = new Driver(v, { mode: 'panic', cruise: 13 });
    p.sync();
    J.st = 'drive'; J.car = v; J.stuckT = 0;
    if (dist(v.x, v.z, pl.x, pl.z) < 40) { g.audio.door && g.audio.door(); this.say(was || p, 'Ma voiture ! Au voleur !'); }
    g.hud.toast(`${J.name} a volé une voiture !`);
  }

  // At the wheel: run him off the road, burst a tyre, wreck it; stopped,
  // he is out of it and on foot.
  updateDrive(J, dt) {
    const g = this.game, m = J.mark, v = J.car;
    if (!v || v.removed || m.inVehicle !== v) { if (!m.inVehicle) { J.st = 'run'; J.car = null; } return; }
    J.stuckT = v.speed < 1.2 ? J.stuckT + dt : 0;
    if (v.dead || v.health <= v.maxHealth * 0.2 || v.plunge || J.stuckT > 3 || (v.flat && v.flat.some && v.flat.some(Boolean) && v.speed < 4)) {
      if (v.plunge) return; // (the river has him: plunge.js swims him out)
      leaveCar(g, v, 'flee');
      m.brain = bountyBrain; m.state = 'wander';
      J.st = 'run'; J.car = null; J.runT = 6; J.told.car = true;
      this.say(m, 'Merde !');
    }
  }

  // ---- The captive -------------------------------------------------------------------------
  escort(J, first) {
    const g = this.game, m = J.mark;
    J.st = 'escort'; J.tied = true;
    m.tied = true; m.bountyArmed = false; m.kneelK = 0; m.alerted = false;
    m.h.gun.visible = false;
    if (first) {
      g.phone.route(g.world.pois.comptoir, 'le Comptoir du Palais');
      g.hud.toast(`${J.name} est ligoté${J.f ? 'e' : ''}. Emmenez-${J.f ? 'la' : 'le'} au Comptoir du Palais (à pied, ou à l’arrière d’une voiture).`);
    }
  }

  updateEscort(J, dt) {
    const g = this.game, pl = g.player, m = J.mark, door = g.world.pois.comptoir;
    if (m.rag || m.fly || m.getup) return;
    const v = pl.vehicle;
    // In the car with him: shoved onto the back seat; out of it, out too.
    if (v && !m.inVehicle) {
      const ok = !v.def.bike && !v.isBoat && !v.isHeli && !v.def.cycle && !v.def.scoot && !v.def.skate && !v.def.bus && !v.plunge;
      if (ok && dist(m.x, m.z, v.x, v.z) < 8) {
        m.inVehicle = v; m.seatIdx = (v.seats && v.seats.length > 2) ? 2 : 1;
        m.speed = 0; m.vs = 0;
        if (v.openDoor) v.openDoor(-1, true, 0.4);
        g.audio.door && g.audio.door();
        m.sync();
      } else if (!J.told.bike) { J.told.bike = true; if (!ok) g.hud.toast(`Pas de place pour ${J.name} : il faut une voiture.`); }
    } else if (!v) J.told.bike = false;
    if (m.inVehicle) {
      const c = m.inVehicle;
      if (c.removed || c.dead) { m.inVehicle = null; m.die(null); return; }
      if (c.plunge) return;
      if (pl.vehicle !== c) this.outOfCar(J, m, c);
      return;
    }
    // Left behind (he ran off, went indoors): a run for it.
    const d = dist(m.x, m.z, pl.x, pl.z);
    if (!pl.vehicle && !g.interior) J.leftT = d > 6 ? (J.leftT || 0) + dt : 0;
    else J.leftT = (J.leftT || 0) + dt * 0.5;
    if (J.leftT > 2.5) { J.leftT = 0; this.run(J, m); g.hud.toast(`${J.name} s’enfuit, les mains attachées !`); return; }
    // (a word now and then on the way)
    if ((J.moanT = (J.moanT ?? 6) - dt) <= 0) {
      J.moanT = rnd.range(9, 16);
      this.say(m, rnd.pick(['Je vais le rembourser, je te jure…', 'Desserre un peu, ça coupe la circulation.', 'Lulu, il va me tuer ?', 'Tu sais pas à qui tu as affaire.', 'J’ai des enfants, moi !']));
    }
    if (door && dist(pl.x, pl.z, door.x, door.z) < 9 && !J.told.door) { J.told.door = true; g.hud.toast('E à la porte du Comptoir : le livrer à Lulu.'); }
  }

  outOfCar(J, m, c) {
    const g = this.game, pl = g.player;
    m.inVehicle = null; m.seatIdx = undefined;
    m.h.passenger = false;
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    let pt = null;
    for (const side of [-1, 1]) {
      const q = c.doorPoint(side);
      q.x -= fx * 0.9; q.z -= fz * 0.9;
      if (!g.grid.blocked(q.x, q.z)) { pt = q; if (c.openDoor) c.openDoor(side, true, 0.6); break; }
    }
    if (!pt) pt = g.grid.landing(c.x, c.z, 10) || { x: pl.x, z: pl.z };
    m.x = pt.x; m.z = pt.z; m.y = 0;
    m.heading = m.vh = c.heading;
    m.sync();
    J.leftT = 0;
    // (out at speed: thrown out with him)
    if (c.speed > 4) { m.fly = { vx: c.vx * 0.6, vz: c.vz * 0.6, vy: 0.5, spin: 2 }; m.ko = 2; }
  }

  // ---- The player's side ------------------------------------------------------------------
  // What E does near him (player.js asks each frame): null, or the help.
  prompt(pl) {
    const J = this.job;
    if (!J || pl.vehicle || pl.dead || J.tie) return null;
    const m = J.mark, g = this.game;
    if (!m || m.removed) return null;
    const d = dist(pl.x, pl.z, m.x, m.z);
    if (J.st === 'dead') return m.dead && d < 2.4 && !J.photo ? `E : photographier le corps pour Lulu (${formatMoney(J.dead)})` : null;
    if (m.dead) return null;
    const her = J.f ? 'la' : 'le';
    if (J.st === 'escort') {
      const door = g.world.pois.comptoir;
      if (door && !m.inVehicle && dist(pl.x, pl.z, door.x, door.z) < 7 && d < 4) return `E : livrer ${J.name} à Lulu (${formatMoney(J.alive)})`;
      return null;
    }
    if (J.st === 'plead' && d < 3.5) return `E : prendre ses ${formatMoney(J.bribe)} et ${her} laisser filer · ou braquez-${her} pour ${her} ligoter`;
    if (d > 1.9) return null;
    if (J.tied && (m.rag || m.fly)) return `E : ${her} relever`;
    if (J.tied && J.st === 'run' && d < 1.5) return `E : ${her} reprendre par le col`;
    if (this.tieable(J, m)) return 'E : lui attacher les mains';
    return null;
  }

  tieable(J, m) {
    if (m.dead || m.removed || m.inVehicle) return false;
    if (J.st === 'kneel') return true;
    if (m.downed) return !!m.downed.give;
    if ((m.rag || m.fly) && (m.ko > 0 || (m.rag && m.rag.asleep))) return true;
    return false;
  }

  use() {
    const g = this.game, J = this.job, pl = g.player;
    if (!J) return false;
    const m = J.mark;
    const d = dist(pl.x, pl.z, m.x, m.z);
    if (J.st === 'dead') { if (d < 2.4 && m.dead) { this.photo(J); return true; } return false; }
    if (J.st === 'escort') {
      const door = g.world.pois.comptoir;
      if (door && dist(pl.x, pl.z, door.x, door.z) < 7 && d < 4 && !m.inVehicle) { this.deliver(J); return true; }
      return false;
    }
    if (J.st === 'plead' && d < 3.5) { this.bribed(J); return true; }
    if (J.tied && (m.rag || m.fly) && d < 1.9) { m.ko = 0; J.fell = false; J.lift = true; return true; }
    if (J.tied && J.st === 'run' && d < 1.5 && !m.rag && !m.fly && !m.getup) { this.escort(J, false); this.say(m, 'Aïe ! Ça va, ça va…'); return true; }
    if (d < 1.9 && this.tieable(J, m)) {
      J.tie = { t: 0, ground: !!(m.rag || m.fly || m.downed) };
      pl.speed = 0; pl.vx = pl.vz = 0;
      g.audio.noiseBurst(0.08, 2200, 0.06, 2, 'bandpass');
      return true;
    }
    return false;
  }

  // Kneeling by him (or bent over him), the cable ties pulled tight.
  updatePlayer(dt) {
    const g = this.game, J = this.job, pl = g.player, m = J.mark, input = g.input;
    const T0 = J.tie;
    T0.t += dt;
    const ax = input.axis();
    if (m.dead || m.removed || pl.rag || pl.dead || pl.vehicle || input.aiming() || (T0.t > 0.2 && Math.hypot(ax.x, ax.y) > 0.5) || (m.getup && !T0.ground)) { J.tie = null; return false; }
    pl.speed = 0; pl.vx = pl.vz = 0;
    pl.heading = dampAngle(pl.heading, Math.atan2(m.x - pl.x, m.z - pl.z), 12, dt);
    const u = Math.min(1, T0.t / TIE_T);
    if ((T0.rus = (T0.rus || 0) - dt) <= 0 && u < 0.9) { T0.rus = 0.32; g.audio.noiseBurst(0.05, 3000, 0.05, 2, 'bandpass'); }
    pl.h.gun.visible = false;
    pl.h.animate(dt, 0, T0.ground ? 'loot' : 'give', u);
    if (u >= 1) { J.tie = null; this.tied(J); }
    return true;
  }

  tied(J) {
    const g = this.game, m = J.mark, pl = g.player;
    g.audio.tone(1400, 0.03, 0.04, 'square'); g.audio.tone(1250, 0.03, 0.04, 'square', 0.06);
    // (shot down and giving up: back on his feet, hands tied)
    if (m.downed) { m.downed = null; m.state = 'wander'; if (!m.rag && !m.fly) m.fly = { vx: 0, vz: 0, vy: 0.05, spin: 0 }; }
    if (m.rag || m.fly) { m.ko = 0.3; J.fell = false; J.lift = true; }
    this.escort(J, true);
    this.say(m, J.f ? 'Aïe ! Vous me faites mal !' : rnd.pick(['Aïe ! Doucement !', 'C’est bon, c’est bon…', 'Tu vas le regretter.']));
    g.police.crime(1, m.x, m.z, 'kidnap');
    g.stats.bountyTies = (g.stats.bountyTies || 0) + 1;
  }

  // Handed over at Lulu's back door.
  deliver(J) {
    const g = this.game, m = J.mark;
    J.st = 'handover';
    m.speed = 0;
    g.hud.fade(0.9, () => {
      J.st = 'done';
      if (!m.removed) m.remove();
      g.addMoney(J.alive);
      g.audio.cash();
      g.stats.bounties = (g.stats.bounties || 0) + 1;
      g.stats.bountyCash = (g.stats.bountyCash || 0) + J.alive;
      g.hud.objective(null); g.hud.timer(null);
      g.hud.big('Prime encaissée', `${J.full} · ${formatMoney(J.alive)}`, 3);
      g.phone.text('Lulu', rnd.pick([
        `${J.name} est dans l’arrière-salle. On parle remboursement. Tes ${formatMoney(J.alive)}, c’est fait.`,
        `Beau travail. ${J.f ? 'Elle' : 'Il'} va tout rembourser, avec les intérêts. Voilà ta part : ${formatMoney(J.alive)}.`,
      ]));
      g.events.emit('bounty', J);
      g.persist && g.persist();
      this.after(rnd.range(420, 600));
    });
  }

  photo(J) {
    const g = this.game;
    J.photo = true; J.st = 'done';
    g.audio.tone(2400, 0.02, 0.05, 'square'); g.audio.noiseBurst(0.06, 4000, 0.08);
    if (g.hud.flash) g.hud.flash();
    g.addMoney(J.dead);
    g.audio.cash();
    g.stats.bounties = (g.stats.bounties || 0) + 1;
    g.stats.bountyCash = (g.stats.bountyCash || 0) + J.dead;
    g.hud.objective(null); g.hud.timer(null);
    g.hud.toast(`Photo envoyée à Lulu : ${formatMoney(J.dead)}.`);
    g.phone.text('Lulu', rnd.pick([`Bon. Un mort, ça rembourse pas. ${formatMoney(J.dead)}, et la prochaine fois tu me l${J.f ? 'a' : 'e'} ramènes entier${J.f ? 'e' : ''}.`, `Reçu. C’est moins bien payé, tu le sais : ${formatMoney(J.dead)}.`]));
    g.events.emit('bounty', J);
    this.after(rnd.range(480, 660));
  }

  bribed(J) {
    const g = this.game, m = J.mark;
    g.addMoney(J.bribe);
    g.audio.cash();
    g.hud.toast(`Vous empochez ${formatMoney(J.bribe)}. ${J.name} file sans demander son reste.`);
    this.say(m, J.f ? 'Merci… Merci. Vous êtes quelqu’un de bien.' : 'T’es réglo, toi. On s’est jamais vus.');
    this.grudge++;
    g.hud.objective(null); g.hud.timer(null);
    const name = J.name;
    this.release(m, false);
    m.state = 'flee'; m.threat = { x: g.player.x, z: g.player.z }; m.timer = 8;
    for (const q of J.mates) this.release(q, true);
    this.job = null;
    this.offerT = rnd.range(600, 800) + this.grudge * 120;
    this.later = { at: g.time + 40, text: `${name} se vante dans tout le quartier de t’avoir acheté. Je retiens, Nicolito. Je retiens.` };
  }

  // ---- Endings --------------------------------------------------------------------------------
  killed(J) {
    const g = this.game, m = J.mark;
    J.st = 'dead'; J.tie = null;
    if (m.inVehicle) {
      // (dead in a car: out of it, to be photographed)
      const c = m.inVehicle;
      if (c.driver === m) c.driver = null;
      m.inVehicle = null; m.seatIdx = undefined;
      m.x = c.doorPoint(1).x; m.z = c.doorPoint(1).z;
      if (!m.rag) m.startRag(0, 0, 0, 0.3);
    }
    g.hud.toast(`${J.name} est mort${J.f ? 'e' : ''}. Photographiez le corps (E) : ${formatMoney(J.dead)}.`);
  }

  fail(J, toast, text) {
    const g = this.game;
    if (toast) g.hud.toast(toast);
    if (text) g.phone.text('Lulu', text.replace(/^Lulu : « /, '').replace(/ »$/, ''));
    this.drop(J);
    this.job = null;
    this.offerT = rnd.range(300, 480);
  }

  finish(J) {
    for (const q of J.mates) if (!q.removed && q.brain === bountyBrain) this.release(q, true);
    if (J.mark && !J.mark.removed && J.mark.brain === bountyBrain) this.release(J.mark, true);
    if (this.job === J) this.job = null;
  }

  after(t) {
    const J = this.job;
    if (J) for (const q of J.mates) if (!q.removed && q.brain === bountyBrain && !q.dead) this.release(q, true);
    this.offerT = t;
  }

  // Back into the crowd (or gone, out of sight).
  release(p, remove) {
    if (!p || p.removed) return;
    p.brain = null; p.bounty = null; p.speaker = null; p.tied = false; p.bountyArmed = false; p.kneelK = 0;
    if (p.inVehicle && p.seatIdx !== undefined) { p.inVehicle = null; p.seatIdx = undefined; }
    if (!p.dead && remove && !this.seen(p.x, p.z) && !p.inVehicle) { p.remove(); return; }
    p.persistent = false;
    if (p.h.gun.visible && !p.cop) p.h.gun.visible = false;
    if (!p.dead && !p.inVehicle) { p.state = 'flee'; p.timer = 8; p.threat = { x: this.game.player.x, z: this.game.player.z }; }
  }

  drop(J) {
    const g = this.game;
    J.tie = null;
    const m = J.mark;
    // (a captive in his car: let out, gone)
    if (m && !m.removed && m.seatIdx !== undefined && m.inVehicle) { m.inVehicle = null; m.seatIdx = undefined; m.remove(); }
    for (const p of [m, ...J.mates]) if (p && !p.removed && p.brain === bountyBrain) { if (p.dead) p.brain = null; else this.release(p, true); }
    if (J.st !== 'offer') { g.hud.objective(null); g.hud.timer(null); }
    if (g.hud.waypoint && J.zone && dist(g.hud.waypoint.x, g.hud.waypoint.z, J.zone.x, J.zone.z) < 60) { g.hud.waypoint = null; g.hud.wpRoute = null; }
  }

  // No shop door while he is walked along (interiors.js asks).
  blockDoor() {
    const J = this.job;
    return !!J && (J.st === 'handover' || (J.st === 'escort' && J.mark && !J.mark.inVehicle));
  }

  // ---- Helpers -----------------------------------------------------------------------------
  say(p, text) { if (p && !p.dead && !p.removed) this.game.speech.say(p, text, { force: true }); }

  copSees(x, z) {
    const g = this.game, grid = g.grid;
    for (const c of g.police.cops) {
      if (c.dead || c.removed || c.downed || c.inVehicle) continue;
      const d = dist(c.x, c.z, x, z);
      if (d < 22 && grid.lineOfSight(c.x, c.z, x, z)) return true;
    }
    for (const v of g.police.units) if (!v.dead && !v.removed && v.driver && dist(v.x, v.z, x, z) < 25 && grid.lineOfSight(v.x, v.z, x, z)) return true;
    return false;
  }

  seen(x, z) {
    const g = this.game, c = g.camera.position, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz);
    if (d < 5) return true;
    if (d > 150) return false;
    const fx = -Math.sin(g.cam.yaw), fz = -Math.cos(g.cam.yaw);
    if (dx * fx + dz * fz < 0.6 * d) return false;
    return g.grid.lineOfSight(c.x, c.z, x, z);
  }

  // The search circle, then him (hud.js minimap).
  drawMinimap(ctx, P, zoom, dot, flash) {
    const J = this.job;
    if (!J || J.st === 'offer') return;
    const g = this.game, m = J.mark;
    if (!J.spotted && (J.st === 'search' || J.st === 'loiter')) {
      const [x, y] = P(J.zone.x, J.zone.z);
      ctx.beginPath(); ctx.arc(x, y, J.zone.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,150,40,0.16)'; ctx.fill();
      ctx.lineWidth = 2 * zoom; ctx.strokeStyle = 'rgba(255,150,40,0.75)'; ctx.stroke();
      return;
    }
    if (m && !m.removed && !(m.inVehicle && m.seatIdx !== undefined)) {
      const x = m.inVehicle ? m.inVehicle.x : m.x, z = m.inVehicle ? m.inVehicle.z : m.z;
      dot(x, z, 4.5, J.st === 'dead' ? '#9a9a9a' : flash && J.st !== 'escort' ? '#ffffff' : '#ff6a1a', '#000');
    }
    if (J.st === 'escort' && g.world.pois.comptoir) { const c = g.world.pois.comptoir; dot(c.x, c.z, 6, '#ff6a1a', '#fff'); }
  }

  // (each frame, after peds.update: the knocked-down captive back on his
  // feet, the man at the wheel)
  late(dt) {
    const J = this.job;
    if (!J || !J.mark) { this.letGo(); return; }
    const m = J.mark;
    this.hands(J, m);
    if (J.st === 'drive') this.updateDrive(J, dt);
    // (knocked down while free or tied: back up, the brain takes it up)
    if ((m.rag || m.fly || m.getup) && !m.dead) J.down = true;
    else if (J.down) { J.down = false; if (J.lift && J.tied) { J.lift = false; this.escort(J, false); } else J.fell = true; }
    // (a fist knock-out clears brains: weapons.js keeps ours, but in case)
    if (!m.dead && !m.removed && !m.inVehicle && !m.rag && !m.getup && m.brain !== bountyBrain) m.brain = bountyBrain;
  }
}

const _gr = [new THREE.Vector3(), new THREE.Vector3()];

// His two hands on the captive's shoulders, pushing him along (the
// avatar's arm reach, h.grip).
Bounty.prototype.hands = function (J, m) {
  const g = this.game, pl = g.player, h = pl.h;
  const hold = J.st === 'escort' && !m.inVehicle && !pl.vehicle && !m.rag && !m.fly && !m.getup && !J.tie && !g.input.aiming() && !pl.rag && !pl.dead && dist(m.x, m.z, pl.x, pl.z) < 1.0;
  if (!hold) { this.letGo(); return; }
  if (h.grip && !h.gripBounty) return; // (something else of his holds the hands)
  const a = m.vh ?? m.heading, fx = Math.sin(a), fz = Math.cos(a), rx = Math.cos(a), rz = -Math.sin(a);
  const y = (m.y || 0) + 1.3;
  _gr[0].set(m.x + rx * 0.17 - fx * 0.08, y, m.z + rz * 0.17 - fz * 0.08);
  _gr[1].set(m.x - rx * 0.17 - fx * 0.08, y, m.z - rz * 0.17 - fz * 0.08);
  h.grip = _gr; h.gripPair = false; h.gripBounty = true;
  h.gun.visible = false;
  // (a man pushed along goes at a walk, no faster)
  if (pl.speed > 2.4) pl.speed = 2.4;
};

Bounty.prototype.letGo = function () {
  const h = this.game.player.h;
  if (h.gripBounty) { h.grip = null; h.gripBounty = false; }
};

function walk(p, x, z, dt, speed) {
  p.speed = speed; p.anim = speed > 3 ? 'run' : 'walk';
  p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(x - p.x, z - p.z), true, 1.4), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
}
