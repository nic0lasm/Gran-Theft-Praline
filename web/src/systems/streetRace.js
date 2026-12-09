// Street races. Stopped in traffic, a car pulls up level with the
// player's (a sports car most often): the engine is revved, the driver
// gives him a look and a wave. Hoot back (H) and it is on: a finish a few
// hundred metres up the road goes on the map, 3-2-1, and both go for it,
// lights or no lights. First there wins the stake (150 €, or what the
// player has). Getting out, or the car wrecked, loses it; the rival
// wrecked, the player wins.

import { markerMesh } from './pickups.js';
import { T } from '../world/grid.js';
import { dist, rand, clamp } from '../util.js';

const STAKE = 150;
const FINISH_R = 14;
const RIVALS = { sportive: 0.55, berline: 0.12, citadine: 0.1, moto: 0.3 };

function pathLen(path) {
  let L = 0;
  for (let i = 1; i < path.length; i++) L += dist(path[i - 1].x, path[i - 1].z, path[i].x, path[i].z);
  return L;
}

export class StreetRace {
  constructor(game) {
    this.game = game;
    this.s = null;
    this.cd = 20;
    this.scanT = 0;
    this.marker = markerMesh(0xff7a1a);
    this.marker.scale.set(3, 2, 3);
    this.marker.visible = false;
    game.scene.add(this.marker);
  }

  reset() {
    if (this.s) this.end(this.s, null, true);
    this.s = null;
    this.cd = 20;
  }

  update(dt) {
    const g = this.game, S = this.s;
    if (S) { this.step(S, dt); return; }
    if ((this.cd -= dt) > 0) return;
    if ((this.scanT -= dt) > 0) return;
    this.scanT = 0.5;
    this.look();
  }

  // The player stopped at the wheel, a car stopped level with him.
  look() {
    const g = this.game, pl = g.player, pv = pl.vehicle;
    if (!pv || pv.isBoat || pv.dead || pv.def.bus || pv.def.cycle || pv.def.scoot || pv.siren || pv.speed > 0.6) return;
    if (g.interior || g.police.wanted > 0 || (g.missions && g.missions.active) || g.money < 20) return;
    const fx = Math.sin(pv.heading), fz = Math.cos(pv.heading);
    for (const v of g.vehicles) {
      if (v === pv || !v.ai || v.ai.mode !== 'cruise' || v.raceAsked || v.dead || v.police || v.mission || v.rescue || v.hailed || v.parkMove || v.crew?.length) continue;
      const k = RIVALS[v.type];
      if (!k || v.speed > 0.5) continue;
      const d = v.driver;
      if (!d || d === 'player' || d.dead || d.inVehicle !== v) continue;
      const dx = v.x - pv.x, dz = v.z - pv.z;
      if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
      const along = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx);
      if (Math.abs(along) > 3.2 || lat < 1.5 || lat > 5.5 || Math.cos(v.heading - pv.heading) < 0.9) continue;
      v.raceAsked = true;
      if (rand() > k) continue;
      this.s = { v, d, phase: 'dare', T: 0, revT: 0.3, stake: Math.min(STAKE, Math.floor(g.money)) };
      d.h.gestT = 1.6; d.h.gestK = 'wave';
      if (g.speech) g.speech.say(d, 'raceDare', { force: true });
      pl.glanceAt(v.x, v.z, 2);
      return;
    }
  }

  // From the player's horn (entities/player.js).
  horn() {
    const S = this.s;
    if (!S || S.phase !== 'dare') return;
    this.accept(S);
  }

  step(S, dt) {
    const g = this.game, pl = g.player, pv = pl.vehicle, v = S.v, d = S.d;
    S.T += dt;
    const rivalGone = v.removed || v.dead || !v.driver || v.driver !== d || d.dead;
    if (S.phase === 'dare') {
      // Revving at him; moving off (either of them) ends it.
      if (rivalGone || !pv || pv.speed > 2 || v.speed > 2 || S.T > 7 || g.police.wanted > 0) { this.end(S, null, true); return; }
      g.hud.help(`H : relever le défi (${S.stake} €)`);
      if ((S.revT -= dt) <= 0) { S.revT = rand.range(0.7, 1.3); this.rev(v, 0.8); }
      v.bump = Math.max(v.bump || 0, 0.15);
      return;
    }
    if (S.phase === 'count') {
      if (rivalGone || !pv || pv.dead) { this.end(S, null, true); return; }
      v.ai.mode = 'stop'; v.ai.departT = 0; v.vx *= 0.9; v.vz *= 0.9; v.blink = 0;
      const n = 3 - Math.floor(S.T);
      if (n !== S.n && n > 0) { S.n = n; g.hud.big(String(n), 'Course de rue', 0.9); g.audio.tone(660, 0.15, 0.08, 'square'); this.rev(v, 1); }
      if (S.T >= 3) {
        g.hud.big('Partez !', '', 1);
        g.audio.tone(990, 0.35, 0.09, 'square');
        v.ai.mode = 'follow'; v.ai.target = S.finish; v.ai.cruise = v.def.bike ? 24 : v.type === 'sportive' ? 27 : 23;
        v.ai.path = S.path.slice(); v.ai.pathT = 1.5;
        this.rev(v, 1.2);
        S.phase = 'race'; S.T = 0;
      }
      return;
    }
    if (S.phase === 'race') {
      const f = S.finish;
      this.marker.userData.arrow.rotation.y += dt * 2;
      if (!pv || pv !== S.car) { this.end(S, 'rival', false, 'Tu as abandonné la course.'); return; }
      if (pv.dead) { this.end(S, 'rival', false, 'Ta voiture est hors service.'); return; }
      if (rivalGone) { this.end(S, 'player', false, 'Ton rival a abandonné !'); return; }
      const dp = dist(pv.x, pv.z, f.x, f.z), dr = dist(v.x, v.z, f.x, f.z);
      if (dp < FINISH_R) { this.end(S, 'player'); return; }
      if (dr < FINISH_R) { this.end(S, 'rival'); return; }
      if (S.T > 150) { this.end(S, null, false, 'Course annulée : trop long.'); return; }
      // (the traffic drives no car past 130 m from the player: he is
      // driven here then, so that a lead does not freeze him)
      if (dist(v.x, v.z, pl.x, pl.z) > 130) v.ai.drive(dt, g);
      // His way there (the follow driving's own search gives up on a few
      // hundred metres): kept, and searched again when he is pushed off it.
      v.ai.pathT = 99;
      if ((S.pathT = (S.pathT || 0) - dt) <= 0) {
        S.pathT = 2;
        const P = v.ai.path, w = P && P.length ? P[0] : null;
        if (!w || dist(v.x, v.z, w.x, w.z) > 12) {
          const np = g.grid.findPath(v.x, v.z, f.x, f.z, 40000, 1.3);
          if (np && np.length) v.ai.path = np;
        }
      }
      g.hud.help(`Course de rue · ${Math.round(dp)} m · ${dp < dr ? 'tu mènes' : 'il mène'} (${S.stake} €)`);
      // (never stuck for good: he backs away from a wall, as the police do)
      return;
    }
  }

  rev(v, k) {
    const g = this.game, pl = g.player, dp = dist(v.x, v.z, pl.x, pl.z);
    if (!g.audio || dp > 40) return;
    const vol = 0.07 * k * (1 - dp / 40);
    g.audio.tone(95, 0.55, vol, 'sawtooth', 0, 240);
    g.audio.tone(190, 0.45, vol * 0.5, 'sawtooth', 0.05, 420);
  }

  accept(S) {
    const g = this.game, pl = g.player, pv = pl.vehicle, v = S.v;
    const fin = this.pickFinish(pv);
    if (!fin) {
      if (g.speech) g.speech.say(S.d, 'raceNo', { force: true });
      this.end(S, null, true);
      return;
    }
    S.finish = fin.p; S.path = fin.path; S.car = pv;
    S.phase = 'count'; S.T = 0; S.n = 0;
    v.rescue = true; // (out of the traffic's other errands, kept far off)
    this.marker.position.set(fin.p.x, 0, fin.p.z);
    this.marker.visible = true;
    S.oldWp = g.hud.waypoint;
    g.hud.waypoint = { x: fin.p.x, z: fin.p.z }; g.hud.wpRoute = null; g.hud.wpT = 0;
    if (g.speech) g.speech.say(S.d, 'raceGo', { force: true });
    g.hud.toast(`Course jusqu’au point orange : ${S.stake} € en jeu.`);
  }

  // A road 220-380 m up the street, more or less ahead, that the roads
  // lead to without a long way round.
  pickFinish(pv) {
    const g = this.game, grid = g.grid;
    let paths = 0;
    for (let k = 0; k < 30 && paths < 6; k++) {
      const a = pv.heading + rand.range(-0.6, 0.6), r = rand.range(220, 380);
      let x = pv.x + Math.sin(a) * r, z = pv.z + Math.cos(a) * r;
      const p = grid.findNearest(x, z, (t) => t === T.ROAD, 20);
      if (!p || grid.distE(p.x, p.z) < 2) continue;
      x = p.x; z = p.z;
      paths++;
      const path = grid.findPath(pv.x, pv.z, x, z, 40000, 1.3);
      if (!path || path.length < 2) continue;
      const L = pathLen(path);
      if (L > dist(pv.x, pv.z, x, z) * 1.6 + 30 || L < 180) continue;
      return { p: { x, z }, path };
    }
    return null;
  }

  // winner: 'player', 'rival' or null (no money changes hands).
  end(S, winner, quiet, why) {
    const g = this.game, v = S.v, d = S.d;
    if (winner === 'player') {
      g.addMoney(S.stake);
      g.audio.pass && g.audio.pass();
      g.hud.big('Course gagnée !', `+${S.stake} €${why ? ' · ' + why : ''}`, 3);
      if (g.stats) g.stats.races = (g.stats.races || 0) + 1;
      if (g.speech && d && !d.dead) g.speech.say(d, 'raceLost', { force: true });
    } else if (winner === 'rival') {
      g.addMoney(-Math.min(S.stake, Math.max(0, g.money)));
      g.audio.fail && g.audio.fail();
      g.hud.big('Course perdue', `−${S.stake} €${why ? ' · ' + why : ''}`, 3);
      if (g.speech && d && !d.dead) g.speech.say(d, 'raceWon', { force: true });
    } else if (!quiet && why) g.hud.toast(why);
    this.marker.visible = false;
    if (S.finish && g.hud.waypoint && g.hud.waypoint.x === S.finish.x && g.hud.waypoint.z === S.finish.z) { g.hud.waypoint = S.oldWp || null; g.hud.wpRoute = null; }
    if (!v.removed) {
      v.rescue = false;
      if (v.ai && v.driver === d && !d.dead) { v.ai.mode = 'cruise'; v.ai.cruise = clamp(v.ai.cruise, 8, 12); v.ai.path = null; }
    }
    this.s = null;
    this.cd = winner ? rand.range(90, 150) : rand.range(25, 45);
  }
}
