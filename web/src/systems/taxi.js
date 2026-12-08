// Taxis: H on foot hails one passing by; it pulls up beside the player,
// who gets in with F and rides to the point set on the map (M). The ride
// itself is skipped behind a fade, the fare taken from his money, and the
// taxi drops him at the kerb there before driving off.

import { dist, rand } from '../util.js';
import { T } from '../world/grid.js';

export class TaxiService {
  constructor(game) {
    this.game = game;
    this.taxi = null; // the one hailed
    this.waitT = 0;
  }

  // The nearest free taxi in sight, driven by someone.
  near(maxD = 60) {
    const g = this.game, pl = g.player;
    let best = null, bd = maxD;
    for (const v of g.vehicles) {
      if (!v.def.taxi || !v.ai || !v.driver || v.driver === 'player' || v.driver.dead || v.mission || v.dead) continue;
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (d < bd && g.grid.lineOfSight(pl.x, pl.z, v.x, v.z)) { bd = d; best = v; }
    }
    return best;
  }

  hail() {
    const g = this.game, pl = g.player;
    g.audio.tone(2400, 0.12, 0.06, 'sine'); g.audio.tone(2900, 0.25, 0.06, 'sine', 0.13); // a whistle
    if (g.police.wanted > 0) { g.hud.toast('Aucun taxi ne s’arrête pour un homme recherché.'); return; }
    const v = this.near();
    if (!v) { g.hud.toast('Pas de taxi libre en vue.'); return; }
    this.taxi = v;
    this.waitT = 25;
    v.ai.mode = 'follow';
    v.ai.target = this.kerb() || { x: pl.x, z: pl.z };
    v.ai.pathT = 0;
    v.hailed = true;
    this.kerbT = 1;
    g.hud.toast('Un taxi vous a vu.');
  }

  update(dt) {
    const g = this.game, pl = g.player, v = this.taxi;
    if (!v) return;
    this.waitT -= dt;
    const gone = v.removed || v.dead || !v.driver || v.driver === 'player' || v.driver.dead || !v.ai;
    if (gone || this.waitT <= 0 || pl.vehicle || pl.dead || g.interior || g.police.wanted > 0) { this.release(); return; }
    const d = dist(v.x, v.z, pl.x, pl.z);
    if (v.ai.mode === 'follow') {
      // Aim for the road beside him, not the pavement he stands on.
      if ((this.kerbT -= dt) <= 0) { this.kerbT = 1; v.ai.target = this.kerb() || v.ai.target; }
      if (d < 5 + v.speed * 0.9 || (d < 12 && v.speed < 0.5)) { v.ai.mode = 'stop'; v.brakeLight = 1; }
    } else if (v.ai.mode === 'stop' && d > 20) { v.ai.mode = 'follow'; }
  }

  // The road cell nearest the player.
  kerb() {
    const g = this.game, pl = g.player;
    const r = g.grid.findNearest(pl.x, pl.z, (t) => t === T.ROAD, 14);
    return r ? { x: r.x, z: r.z } : null;
  }

  // Off it goes again, back to cruising.
  release() {
    const v = this.taxi;
    this.taxi = null;
    if (v && v.ai && !v.removed) { v.ai.mode = 'cruise'; v.ai.target = null; }
    if (v) v.hailed = false;
  }

  waiting(v) { return this.taxi === v && v.ai && v.ai.mode === 'stop' && v.speed < 1.5; }

  // F by the waiting taxi: the ride.
  ride() {
    const g = this.game, pl = g.player, v = this.taxi, wp = g.hud.waypoint;
    if (!wp) { g.hud.toast('Où allez-vous ? Posez un point sur la carte (M), puis montez.'); return; }
    const d = dist(pl.x, pl.z, wp.x, wp.z);
    if (d < 60) { g.hud.toast('C’est à deux pas, allez-y à pied !'); return; }
    const fare = Math.round(6 + d * 0.025); // same meter as Taxi Lyonnais on the phone
    if (g.money < fare) { g.audio.fail(); g.hud.toast(`La course coûte ${fare} € : vous n’avez pas assez.`); return; }
    // The kerb nearest the point, by a road the taxi can stop on.
    const grid = g.grid;
    const walk = g.phone && g.phone.safeSpot(wp.x, wp.z);
    const road = walk && grid.findNearest(walk.x, walk.z, (t) => t === T.ROAD, 14);
    if (!road || !walk) { g.hud.toast('Le chauffeur : « Je ne peux pas vous déposer là. »'); return; }
    g.audio.door();
    this.release();
    v.ai.mode = 'stop'; // until the fade covers the screen
    g.hud.fade(1.6, () => {
      g.addMoney(-fare);
      pl.x = walk.x; pl.z = walk.z; pl.vx = pl.vz = 0;
      pl.heading = Math.atan2(walk.x - road.x, walk.z - road.z);
      if (g.cam) g.cam.yaw = pl.heading + Math.PI;
      // The taxi at the kerb beside him, then off it drives.
      if (!v.removed && v.ai) {
        // A car's half width plus a step off his shoulder, on the road side.
        let dx = road.x - walk.x, dz = road.z - walk.z;
        const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n;
        const cx = walk.x + dx * 3.2, cz = walk.z + dz * 3.2;
        const at = grid.type(cx, cz) === T.ROAD && n < 3.2 ? { x: cx, z: cz } : road;
        v.x = at.x; v.z = at.z; v.vx = v.vz = 0;
        const h = v.ai.roadHeading && v.ai.roadHeading(grid, true, g.world);
        if (h != null) v.heading = h;
        v.ai.mode = 'stop'; v.ai.departT = 1.5;
      }
      g.sky.time = (g.sky.time + d / 9000) % 24;
      g.hud.toast(`Le chauffeur : « Nous y sommes. » Course : ${fare} €`);
      g.hud.waypoint = null; g.hud.wpRoute = null;
    });
  }
}
