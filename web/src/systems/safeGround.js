// Never shut in. The player is set down only on ground joined to the
// streets (grid.computeReach): after the hospital or the police station,
// out of a door, off a taxi, a boat, the big wheel. And if he ends up
// somewhere shut in all the same (a courtyard behind its block, a garden
// walled round, a door placed before the town moved), he is taken out to
// the nearest pavement after a moment, instead of having to reload.
//
// audit() lists every place the game puts him and says which ones are not
// joined to the streets: the e2e test of the exits (web/tests/sorties.cjs)
// fails on any.

import { T } from '../world/grid.js';
import { MISSIONS } from './missions.js';

const HOP_R = 25; // (m) a low wall hopped over: the street still within this

export class SafeGround {
  constructor(game) {
    this.game = game;
    this.t = 0;
    this.stuck = 0;
    this.moves = []; // where a body had to be moved (tests, console)
  }

  get grid() { return this.game.world.grid; } // (the town's, even from inside a shop)

  // Again once the whole town stands (shop doors, street furniture, stalls).
  refresh() {
    const g = this.game;
    return this.grid.computeReach([g.world.bellecourCenter, g.spawnPoint]);
  }

  // Put a body (the player) down at its x, z if the ground there is fit,
  // else at the nearest fit pavement. True if it was moved.
  land(o, why) {
    const p = this.grid.landing(o.x, o.z);
    if (!p || !p.moved) return false;
    this.note(why, o.x, o.z, p.x, p.z);
    o.x = p.x; o.z = p.z;
    return true;
  }

  // A fit point near x, z (same as land, for a point not yet a body).
  spot(x, z, why) {
    const p = this.grid.landing(x, z);
    if (!p) return { x, z };
    if (p.moved && why) this.note(why, x, z, p.x, p.z);
    return { x: p.x, z: p.z };
  }

  note(why, x, z, nx, nz) {
    this.moves.push({ why, x, z, nx, nz });
    if (this.moves.length > 40) this.moves.shift();
    console.warn(`[sol sûr] ${why} : (${x.toFixed(1)}, ${z.toFixed(1)}) hors des rues, posé en (${nx.toFixed(1)}, ${nz.toFixed(1)})`);
  }

  // Hopped over a low wall (the player jumps the obstacles, T.OBST): the
  // streets are still near through such cells, no need to move him.
  hopOut(x, z) {
    const g = this.grid, w = g.w, cx = g.ix(x), cz = g.iz(z);
    if (!g.reach || !g.inside(cx, cz)) return false;
    const S = HOP_R * 2 + 1, seen = new Uint8Array(S * S), q = [[cx, cz]];
    seen[HOP_R * S + HOP_R] = 1;
    for (let h = 0; h < q.length; h++) {
      const [ix, iz] = q[h];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const jx = ix + dx, jz = iz + dz, lx = jx - cx + HOP_R, lz = jz - cz + HOP_R;
        if (lx < 0 || lz < 0 || lx >= S || lz >= S || seen[lz * S + lx] || !g.inside(jx, jz)) continue;
        seen[lz * S + lx] = 1;
        const t = g.cells[jz * w + jx];
        if (t === T.BUILD || t === T.WATER) continue;
        if (g.reach[jz * w + jx] === 1) return true;
        q.push([jx, jz]);
      }
    }
    return false;
  }

  // The watch: on foot, on the ground, out in the town.
  update(dt) {
    const g = this.game, pl = g.player;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.5;
    if (g.state !== 'play' || g.interior || this.fading || pl.dead || pl.vehicle || pl.swim || pl.dive || pl.climb || pl.vault
      || pl.rag || pl.getup || pl.cuffed || pl.busy || pl.onCar || (pl.y || 0) > 0.6 || (g.attractions && g.attractions.riding)) { this.stuck = 0; return; }
    const grid = this.grid;
    if (!grid.reach || grid.reachable(pl.x, pl.z) || this.hopOut(pl.x, pl.z)) { this.stuck = 0; return; }
    // (landed there in a helicopter: he flies out again)
    if (g.helis && g.helis.list.some((h) => !h.dead && Math.abs(h.x - pl.x) < 25 && Math.abs(h.z - pl.z) < 25)) { this.stuck = 0; return; }
    this.stuck += 0.5;
    if (this.stuck < 1.5) return;
    this.stuck = 0;
    const p = grid.landing(pl.x, pl.z);
    if (!p) return;
    this.note('enfermé', pl.x, pl.z, p.x, p.z);
    this.fading = true;
    g.hud.fade(0.6, () => {
      this.fading = false;
      if (pl.vehicle || pl.dead || g.interior) return;
      pl.x = p.x; pl.z = p.z; pl.y = 0; pl.vx = pl.vz = 0; pl.speed = 0;
      if (g.police.wanted > 0) g.police.lastSeen = { x: pl.x, z: pl.z };
    });
  }

  // ---- Every place the game sets the player down -----------------------
  // [{ what, x, z, ok, to }] (to: where land() would put him instead).
  audit() {
    const g = this.game, grid = this.grid, out = [];
    const add = (what, x, z, fit = true) => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      const ix = grid.ix(x), iz = grid.iz(z);
      // fit: the very point a body is set down at (respawns, shop doors);
      // else a place to walk to (it may stand by a wall or a kerb).
      // A fit point a step off (a lamp, a bollard by the door): land()
      // nudges him there, that is fine; farther, the place is shut in.
      let ok = fit ? grid.standI(ix, iz, 1, true) : grid.reachable(x, z) || grid.findNearest(x, z, (t, jx, jz) => grid.standI(jx, jz, 0, true), 3) !== null;
      const r = { what, x: +x.toFixed(1), z: +z.toFixed(1), ok };
      if (!ok) {
        const p = grid.landing(x, z);
        r.to = p && { x: +p.x.toFixed(1), z: +p.z.toFixed(1) };
        r.d = p ? +Math.hypot(p.x - x, p.z - z).toFixed(1) : null;
        r.ok = p !== null && r.d <= 3;
      }
      out.push(r);
    };
    const pois = g.world.pois;
    add('départ', g.spawnPoint.x, g.spawnPoint.z);
    for (const id of ['hopital', 'commissariat']) {
      const p = pois[id];
      if (p) add(`réapparition ${id}`, p.x + p.nx * 2, p.z + p.nz * 2);
    }
    // (out of the tribunal after a garde à vue sent to court: systems/custody.js)
    if (g.custody) add('sortie du tribunal (pont Lafayette)', g.custody.courtOut.x, g.custody.courtOut.z, false);
    for (const [id, p] of Object.entries(pois)) add(`lieu ${id}`, p.x, p.z, false);
    for (const s of g.interiors.shops) {
      const d = s.door;
      add(`sortie ${s.def.id} (${d.label || ''})`, d.x + d.nx * 1.4, d.z + d.nz * 1.4);
    }
    // (the building doors burgled at night: burglary.js)
    if (g.burglary) for (const d of g.burglary.doors()) add(`cambriolage ${d.label}`, d.x + d.nx * 1.4, d.z + d.nz * 1.4);
    (g.world.traboules || []).forEach((t, i) => {
      add(`traboule ${i} a`, t.a.x + t.a.nx * 1.2, t.a.z + t.a.nz * 1.2, false);
      add(`traboule ${i} b`, t.b.x + t.b.nx * 1.2, t.b.z + t.b.nz * 1.2, false);
    });
    for (const st of g.world.metroStations || []) st.entrances.forEach((e, i) => add(`métro ${st.name} ${i}`, e.x + (e.nx || 0) * 1.5, e.z + (e.nz || 0) * 1.5, false));
    // (up the stairs of the station he rode to: attractions.arrival)
    for (const st of g.world.metroStations || []) { const p = g.attractions.arrival(st); add(`arrivée métro ${st.name}`, p.x, p.z); }
    // The tram's platforms (where he gets off) and ticket machines.
    for (const pl of (g.world.tramPlan && g.world.tramPlan.platforms) || []) {
      const tr = pl.tr, i = pl.st.s, h = tr.H[i], o = 2.5 * pl.side;
      const x = tr.X[i] + Math.cos(h) * o, z = tr.Z[i] - Math.sin(h) * o;
      if (g.grid.inside(g.grid.ix(x), g.grid.iz(z))) add(`tram ${pl.st.name} quai ${tr.dir}`, x, z, false);
    }
    for (const m of g.world.tramMachines || []) if (g.grid.inside(g.grid.ix(m.x), g.grid.iz(m.z))) add(`tram distributeur ${m.name}`, m.x, m.z, false);
    const wheel = g.world.bellecour && g.world.bellecour.wheel;
    if (wheel && wheel.booth) add('grande roue', wheel.booth.x, wheel.booth.z + 1);
    // The river: pontoon and ladder tops (out of a boat, out of the water).
    const lay = g.river && g.river.layout;
    if (lay) {
      (lay.docks || []).forEach((d, i) => add(`ponton ${i}`, d.top.x, d.top.z, false));
      (lay.ladders || []).forEach((l, i) => add(`échelle ${i}`, l.top.x, l.top.z, false));
    }
    // The parachute landing target on Bellecour (where a jump ends).
    const tg = g.para && g.para.placeTarget();
    if (tg) add('cible de parachute', tg.x, tg.z);
    // Missions: the places to go to and the things to pick up there.
    MISSIONS.forEach((m, i) => (m.steps || []).forEach((s, k) => {
      if (s.where === undefined) return;
      let p = null;
      try { p = typeof s.where === 'string' ? pois[s.where] : typeof s.where === 'function' ? s.where(g) : s.where; } catch (e) { p = null; }
      if (p && Number.isFinite(p.x)) add(`mission ${i + 1} étape ${k + 1} (${s.type})`, p.x, p.z, false);
    }));
    return out;
  }
}
