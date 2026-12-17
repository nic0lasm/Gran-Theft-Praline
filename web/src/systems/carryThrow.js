// Street things picked up and thrown: a café chair, a table, a flower tub,
// a market crate, and what a car has knocked down (a bin, a road sign, a
// bike, a Vélo'v)... G takes one up in both hands, a click throws it where
// the camera looks, G again sets it down. In the air it is a body of the
// physics engine (systems/debris.js) with its real weight: a light chair
// flies far and fast, a bike goes a few metres. What it meets feels its
// weight: a passer-by staggers or goes down, a car is dented, its glass
// stars or bursts, a shop window cracks or comes down, a chair standing in
// the way goes over (debris.js domino). The heavier the thing, the slower
// he walks with it.

import * as THREE from 'three';
import { clamp, dist, rand } from '../util.js';
import { leaveCar } from './roadRage.js';
import { T } from '../world/grid.js';

// What can be lifted (kg at most), and how it is named in the hints.
const MAX_KG = 25;
const NAME = {
  chair: 'la chaise', table: 'la table', bucket: 'le seau de fleurs', bloom: 'le bac à fleurs', fruit: 'la cagette',
  bin: 'la poubelle', sign: 'le panneau', bike: 'le vélo', velov: 'le Vélo’v', hoop: 'l’arceau', wheel: 'la roue',
  door: 'la portière', hood: 'le capot', lid: 'le capot du coffre', bumper: 'le pare-chocs',
};
// Standing (not knocked down), only what stands free on the pavement.
const STANDING = new Set(['chair', 'table', 'bucket', 'bloom', 'fruit']);
const KG = { chair: 5, table: 14, bucket: 9, bloom: 12, fruit: 12, bin: 12, sign: 18, bike: 15, velov: 22, hoop: 9, wheel: 18, door: 22, hood: 15, lid: 12, bumper: 6 };
// The energy of a throw (J): a light thing leaves faster, never above THROW_MAX.
const THROW_E = 260, THROW_MAX = 13;
const REACH = 1.5;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _X = new THREE.Vector3(1, 0, 0), _Y = new THREE.Vector3(0, 1, 0);

export class CarryThrow {
  constructor(game) {
    this.game = game;
    this.held = null; // { d, it, kg, flat, bx }
    this.flying = []; // thrown records { rec, t, hit: Set }
    this.scanT = 0;
    this.near = null;
  }

  // A wall of the engine there (the cells of street items are not: the
  // items have their own shapes, debris.js).
  wall(x, z) {
    const g = this.game, gr = g.grid, c = g.debris && g.debris.cells;
    return gr.blocked(x, z) && !(c && gr.type(x, z) === T.OBST && c.has(gr.iz(z) * gr.w + gr.ix(x)));
  }

  // Is the box of what he holds, about (x, z) and turned to (fx, fz),
  // clear of the walls? (its corners and the middle of its sides)
  clear(x, z, fx, fz, H) {
    const bx = H.bx, a = (H.flat ? bx.hy : bx.hz) + 0.05, w = bx.hx + 0.05;
    for (const [u, v] of [[0, 0], [a, 0], [-a, 0], [0, w], [0, -w], [a, w], [a, -w], [-a, w], [-a, -w]]) {
      if (this.wall(x + fx * u + fz * v, z + fz * u - fx * v)) return false;
    }
    return true;
  }

  reset() {
    if (this.held) this.setDown(true);
    this.flying.length = 0;
    this.near = null;
  }

  // What lies or stands within reach in front of him: { it, d } (d: the
  // knocked-down record when it lies), or null.
  liftable(pl) {
    const g = this.game, D = g.debris;
    if (!D || !D.hash || !D.hash.size || !D.engine()) return null;
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    let best = null, bs = Infinity;
    const score = (x, z) => {
      const dx = x - pl.x, dz = z - pl.z, dd = Math.hypot(dx, dz);
      if (dd > REACH) return Infinity;
      // (in front of him counts more than behind)
      return dd - (dd > 0.01 ? (dx * fx + dz * fz) / dd : 0) * 0.5;
    };
    // Pieces lying about (knocked down, thrown before).
    for (const d of D.down) {
      if (!d.piece || !d.piece.parent || d.old || d.held || d.it.off) continue;
      const kg = KG[d.it.kind];
      if (!kg || kg > MAX_KG) continue;
      const p = d.piece.position;
      if (p.y > 1.3) continue;
      // (still flying or rolling: not yet)
      if (d.rec && D.awake.has(d.rec)) { const lv = d.rec.body.GetLinearVelocity(); if (lv.GetX() ** 2 + lv.GetY() ** 2 + lv.GetZ() ** 2 > 1) continue; }
      const s = score(p.x, p.z);
      if (s < bs) { bs = s; best = { it: d.it, d }; }
    }
    // Free-standing ones.
    const C = 8;
    for (let cz = Math.floor((pl.z - REACH) / C); cz <= Math.floor((pl.z + REACH) / C); cz++) {
      for (let cx = Math.floor((pl.x - REACH) / C); cx <= Math.floor((pl.x + REACH) / C); cx++) {
        const l = D.hash.get(cx + ',' + cz);
        if (!l) continue;
        for (const it of l) {
          if (it.down || it.off || !STANDING.has(it.kind)) continue;
          const bx = D.boxOf(it), s = score(bx.wx, bx.wz);
          if (s < bs) { bs = s; best = { it, d: null }; }
        }
      }
    }
    return best;
  }

  // Can he take something up now?
  canLift(pl) {
    const g = this.game;
    return !this.held && !g.interior && !pl.vehicle && !pl.dead && !pl.rag && !pl.swim && !pl.dive && !pl.climb && !pl.climbCar && !pl.vault &&
      !pl.prone && !pl.cuffed && !pl.getup && !pl.boarding && !pl.sky && !pl.roll && !pl.busy && !pl.shield && !(pl.y > 0.05) &&
      !(g.burglary && g.burglary.carry) && !(g.props && g.props.held) && !pl.caseHeld && !pl.drag;
  }

  // Up in his hands.
  lift(n) {
    const g = this.game, D = g.debris, it = n.it;
    let d = n.d;
    const bx = D.boxOf(it);
    if (!d) {
      // Standing: taken off its spot (it comes back there once he is far).
      const piece = D.pieceOf(it);
      D.setDown(it, true);
      if (g.bodies && g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(it.x, it.z);
      d = { it, piece, vel: new THREE.Vector3(), ang: new THREE.Vector3(), rest: true, t: 0 };
      D.down.push(d);
    } else if (d.rec) D.release(d.rec);
    d.held = true;
    const fi = this.flying.findIndex((f) => f.d === d);
    if (fi >= 0) this.flying.splice(fi, 1);
    // Tall things (a road sign, a bike on its end) carried lying along his
    // arms, the rest upright.
    // (a wheel held up before him, its axle forward)
    const flat = (bx.hy > 0.55 && it.kind !== 'chair') || it.kind === 'wheel';
    this.held = { d, it, kg: KG[it.kind] || 10, flat, bx };
    g.audio.noiseBurst(0.1, D && it.kind === 'chair' ? 700 : 420, 0.15);
    g.player.speed = Math.min(g.player.speed, 1);
    if (!this.told) { this.told = true; g.hud.toast(`Vous prenez ${NAME[it.kind] || 'l’objet'}. Clic : le lancer · G : le poser.`); }
  }

  // Where it sits in his hands (or would leave them).
  pose(pl, out, q, H = this.held) {
    const bx = H.bx;
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    const along = H.flat ? bx.hy : bx.hz, up = H.flat ? bx.hz : bx.hy;
    const reach = 0.28 + along * (H.flat ? 0.35 : 1);
    const y = clamp(1.02 - up * 0.35, 0.65, 1.1) + (pl.y || 0);
    out.set(pl.x + fx * reach, y, pl.z + fz * reach);
    q.setFromAxisAngle(_Y, pl.heading);
    if (H.flat) q.multiply(_q2.setFromAxisAngle(_X, Math.PI / 2));
    return out;
  }

  // Set down at his feet (drop: let go of it as it is, falling).
  setDown(drop = false) {
    const g = this.game, D = g.debris, H = this.held, pl = g.player;
    if (!H) return;
    this.held = null;
    const d = H.d;
    d.held = false;
    if (!d.piece || !d.piece.parent) return;
    const p = d.piece.position;
    if (!drop) {
      // At his feet in front, standing as it stood (a chair on its legs).
      const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
      let r = 0.35 + Math.max(H.bx.hx, H.bx.hz);
      if (this.wall(pl.x + fx * r, pl.z + fz * r)) r = 0.1;
      p.set(pl.x + fx * r, H.bx.cy + 0.03, pl.z + fz * r);
      d.piece.quaternion.setFromAxisAngle(_Y, pl.heading);
    }
    d.rest = true;
    if (D.engine()) D.addBody(d.piece, d.it, H.bx, _v.set(drop ? pl.vx * 0.5 : 0, 0, drop ? pl.vz * 0.5 : 0), _w.set(0, 0, 0), d);
    g.audio.noiseBurst(0.08, 500, 0.12);
  }

  // Thrown where the camera looks.
  throwIt() {
    const g = this.game, D = g.debris, H = this.held, pl = g.player;
    if (!H || !D.engine()) return;
    const d = H.d;
    this.held = null;
    d.held = false;
    const dir = _w;
    g.camera.getWorldDirection(dir);
    const hz = Math.hypot(dir.x, dir.z) || 1;
    // (he turns to it; the arc lifted a little over the line of sight)
    pl.heading = Math.atan2(dir.x, dir.z);
    const pitch = clamp(Math.atan2(dir.y, hz) + 0.2, -0.35, 0.9);
    const fx = dir.x / hz, fz = dir.z / hz;
    const sp = Math.min(THROW_MAX, Math.sqrt(2 * THROW_E / H.kg));
    const piece = d.piece;
    this.pose(pl, piece.position, piece.quaternion, H);
    piece.position.y += 0.3;
    // Its whole box clear of the walls (a wall at his back, a facade in
    // front): moved forward, else back towards his chest, where it fits.
    const P0 = piece.position, x0 = P0.x, z0 = P0.z;
    for (const k of [0, 0.15, 0.3, 0.45, 0.6, -0.15, -0.3]) {
      P0.set(x0 + fx * k, P0.y, z0 + fz * k);
      if (this.clear(P0.x, P0.z, fx, fz, H)) break;
    }
    const vel = _v.set(fx * Math.cos(pitch) * sp + (pl.vx || 0) * 0.6, Math.sin(pitch) * sp + 0.5, fz * Math.cos(pitch) * sp + (pl.vz || 0) * 0.6);
    // Tumbling end over end, top first (a sign or a bike less: it goes
    // like a spear).
    const spin = (H.flat ? 1.5 : 5) * (0.8 + rand() * 0.4);
    const ang = new THREE.Vector3(fz, 0, -fx).multiplyScalar(spin);
    d.rest = false;
    D.addBody(piece, d.it, H.bx, vel, ang, d);
    if (d.rec) {
      D.awake.add(d.rec);
      this.flying.push({ d, rec: d.rec, t: 0, kg: H.kg, hit: new Set(), slow: 0 });
    }
    pl.punchT = 0.3; pl.stomp = false;
    g.audio.noiseBurst(0.16, 520, 0.18);
  }

  // The player's keys: G takes up / sets down, a click throws. True when
  // the key was used here.
  key(pl) {
    const g = this.game, input = g.input;
    if (this.held) {
      if (input.hit('KeyG')) { input.pressed.delete('KeyG'); this.setDown(false); return true; }
      return false;
    }
    if (!input.hit('KeyG') || !this.canLift(pl)) return false;
    // (someone right in front of him: G is still the shove)
    if (g.peds.shoveTarget && g.peds.shoveTarget(pl)) return false;
    const n = this.liftable(pl);
    if (!n) return false;
    input.pressed.delete('KeyG');
    this.lift(n);
    return true;
  }

  // Click while carrying: thrown (from player.js, in place of the gun).
  fire() {
    const g = this.game;
    if (!this.held) return false;
    g.player.h.gun.visible = false;
    if (g.input.clicked & 1) this.throwIt();
    return true;
  }

  // The most he can walk with it (m/s).
  maxSpeed() {
    const H = this.held;
    if (!H) return Infinity;
    return H.kg > 16 ? 2.4 : H.kg > 10 ? 3.2 : 4.4;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (this.held) {
      // Let go: in a car, knocked down, in the river, in a room...
      if (g.interior || pl.vehicle || pl.dead || pl.rag || pl.swim || pl.dive || pl.climb || pl.prone || pl.cuffed || pl.getup || pl.sky || pl.boarding || pl.roll || pl.busy) {
        this.setDown(true);
      } else {
        const d = this.held.d;
        if (!d.piece || !d.piece.parent || !d.it.down) { this.held = null; d.held = false; }
        else {
          this.pose(pl, d.piece.position, d.piece.quaternion);
          if (!g.hud.helpLocked) g.hud.help(`Clic : lancer ${NAME[d.it.kind] || 'l’objet'} · G : poser`);
        }
      }
    } else if (!g.interior && !g.hud.helpSet && !g.hud.helpLocked && this.canLift(pl) && pl.speed < 2.5) {
      if ((this.scanT -= dt) <= 0) { this.scanT = 0.25; this.near = this.liftable(pl); }
      const n = this.near;
      if (n && (n.d ? n.d.piece && n.d.piece.parent && !n.d.held : !n.it.down)) g.hud.help(`G : prendre ${NAME[this.near.it.kind] || 'l’objet'}`);
    } else this.near = null;
    if (this.flying.length) this.impacts(dt);
  }

  // What a thrown thing meets on its way.
  impacts(dt) {
    const g = this.game, D = g.debris;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const F = this.flying[i], r = F.rec;
      F.t += dt;
      if (F.d.rec !== r || !D.held.includes(r) || F.t > (F.life || 4)) { this.flying.splice(i, 1); continue; }
      const lv = r.body.GetLinearVelocity();
      const vx = lv.GetX(), vy = lv.GetY(), vz = lv.GetZ(), sp = Math.hypot(vx, vy, vz);
      if (sp < 2) { if ((F.slow += dt) > 0.3) this.flying.splice(i, 1); continue; }
      F.slow = 0;
      const p = F.d.piece.position, E = 0.5 * F.kg * sp * sp, R = r.r;
      // Someone in the way.
      for (const ped of g.peds.list) {
        if (ped.dead || ped.inVehicle || ped.removed || ped.rag || F.hit.has(ped)) continue;
        const dx = ped.x - p.x, dz = ped.z - p.z;
        if (Math.abs(dx) > R + 0.45 || Math.abs(dz) > R + 0.45) continue;
        if (Math.hypot(dx, dz) > R + 0.35 || p.y > 2 || p.y + R < 0.15) continue;
        F.hit.add(ped);
        this.hitPed(ped, F, p, vx, vz, sp, E);
        this.slow(r, 0.35);
        break;
      }
      // A car.
      for (const v of g.vehicles) {
        if (v.isBoat || v.removed || F.hit.has(v) || Math.abs(v.x - p.x) > 6 || Math.abs(v.z - p.z) > 6) continue;
        if (!v.contains(p.x, p.z, R + 0.12)) continue;
        const top = (v.y || 0) + (v.def.hgt || 1.4);
        if (p.y - R > top) continue;
        F.hit.add(v);
        this.hitCar(v, F, p, sp, E, top);
      }
      // A shop window.
      if (g.shotGlass && sp > 3) {
        const l = sp || 1;
        _v.set(p.x + vx / l * R, p.y, p.z + vz / l * R);
        if (g.shotGlass.thrown(_v, 'player', E, R)) this.slow(r, 0.6);
      }
    }
  }

  slow(r, k) {
    const b = this.game.bodies, lv = r.body.GetLinearVelocity();
    b.tmpV.Set(lv.GetX() * k, lv.GetY() * k, lv.GetZ() * k);
    b.bi.SetLinearVelocity(r.id, b.tmpV);
  }

  hitPed(ped, F, p, vx, vz, sp, E) {
    const g = this.game, l = Math.hypot(vx, vz) || 1, nx = vx / l, nz = vz / l;
    const head = p.y > 1.45;
    ped.hitDir = { x: nx, z: nz };
    ped.hitY = p.y;
    const dmg = clamp(E / (head ? 6 : 9), 3, 70);
    g.audio.impact('flesh', p.x, p.z, clamp(E / 200, 0.4, 1));
    g.audio.noiseBurst(0.12, F.d.it.kind === 'chair' || F.d.it.kind === 'table' ? 600 : 380, 0.25);
    // (a wheel off a crash: the player's doing only if it was his crash)
    const by = F.by === undefined ? 'player' : F.by;
    ped.damage(dmg, by, by ? 'assault' : 'runover');
    // Hard enough (or on the head): off his feet.
    if (!ped.dead && !ped.rag && !ped.fly && !ped.inVehicle && (E > 140 || (head && E > 60))) {
      const k = clamp(E / 250, 0.6, 1.6);
      ped.fly = { vx: nx * 2.2 * k, vz: nz * 2.2 * k, vy: 0.35, spin: head ? 2.5 : 1.6 };
    }
    if (g.peds.spectate) g.peds.spectate(p.x, p.z, 20, 2, 4);
  }

  hitCar(v, F, p, sp, E, top) {
    const g = this.game;
    const k = clamp(Math.sqrt(E) / 2.2, 3, 7.5);
    const glassY = (v.y || 0) + (v.def.hgt || 1.4) * 0.62;
    if (!v.def.bike) {
      if (p.y > glassY && E > 50 && v.breakGlassAt) v.breakGlassAt(p.x, p.z);
      if (v.dent && E > 60) v.dent(p.x, p.z, k, true);
    }
    g.audio.impact('metal', p.x, p.z, clamp(E / 200, 0.4, 1));
    if (F.by === null) return;
    // The driver: out to have it out with him, or off.
    const drv = v.driver;
    if (drv && drv !== 'player' && !drv.cop && !v.police && !drv.persistent && E > 90 && !v.def.bike && rand() < 0.5) leaveCar(g, v, rand() < 0.65 ? 'rage' : 'flee');
    if (drv && drv !== 'player' && (drv.cop || v.police)) g.police.crime(2, p.x, p.z, 'cop');
    else if (E > 60) g.police.crime(1, p.x, p.z, 'vandalism');
  }
}
