// Weapons: fists, pistol, SMG, shotgun. Hitscan against the city, people
// and vehicles. Fictional names, no real brands.

import * as THREE from 'three';
import { CALM } from './peds.js';
import { T } from '../world/grid.js';
import { WATER_Y, isWater } from '../world/riverScene.js';
import { rand, dist, clamp } from '../util.js';
import { modKey, clipOf } from './gunMods.js';

// Muzzle climb per shot (radians of view).
const QUIET_R = 14, QUIET_RUN = 5, QUIET_SEE = 10, QUIET_COP = 14;
const RECOIL = { pistol: 0.012, smg: 0.006, shotgun: 0.035, rifle: 0.008, sniper: 0.05 };
const _ric = new THREE.Vector3();
const _upN = new THREE.Vector3(0, 1, 0);
const _seatW = new THREE.Vector3();
// How much of a round gets through a car's sheet metal (glass stops
// nothing, the engine block everything).
const PEN = { pistol: 0.5, smg: 0.4, shotgun: 0.12, rifle: 0.8, sniper: 0.95 };
const _pv = new THREE.Vector3(), _po = new THREE.Vector3();

export const WEAPONS = {
  fists: { id: 'fists', name: 'Poings', melee: true, dmg: 18, rate: 0.45, range: 1.6 },
  // Melee: a baseball bat named after the old stadium, a knife for the
  // rosette (Lyon's dry sausage), Guignol's stick that beats the gendarme.
  bat: { id: 'bat', name: 'Batte « Gerland »', melee: true, dmg: 44, rate: 0.75, range: 2.2, swing: 'bat', dur: 0.5, knock: 0.6, gun: 'bat', price: 150 },
  knife: { id: 'knife', name: 'Couteau « Rosette »', melee: true, dmg: 58, rate: 0.42, range: 1.6, swing: 'stab', dur: 0.3, gun: 'knife', price: 90 },
  baton: { id: 'baton', name: 'Bâton « Guignol »', melee: true, dmg: 30, rate: 0.55, range: 2.0, swing: 'bat', dur: 0.42, knock: 0.35, gun: 'baton', price: 120 },
  pistol: { id: 'pistol', name: 'Pistolet « Gone 9 »', dmg: 34, rate: 0.26, clip: 12, spread: 0.012, range: 90, sound: 'pistol', price: 400, ammoPrice: 60, ammoPack: 24 },
  smg: { id: 'smg', name: 'Pistolet-mitrailleur « Ficelle »', dmg: 17, rate: 0.085, clip: 32, spread: 0.035, range: 70, sound: 'smg', auto: true, price: 1600, ammoPrice: 120, ammoPack: 96 },
  shotgun: { id: 'shotgun', name: 'Fusil à pompe « Bouchon »', dmg: 13, pellets: 8, rate: 0.85, clip: 6, spread: 0.09, range: 35, sound: 'shotgun', price: 2200, ammoPrice: 100, ammoPack: 18, gun: 'long' },
  rifle: { id: 'rifle', name: 'Carabine « Fourvière »', dmg: 26, rate: 0.11, clip: 30, spread: 0.014, range: 120, sound: 'rifle', auto: true, price: 3200, ammoPrice: 140, ammoPack: 90, gun: 'long', icon: '▬' },
  sniper: { id: 'sniper', name: 'Fusil de précision « Crayon »', dmg: 120, rate: 1.15, clip: 5, spread: 0.0008, range: 240, sound: 'sniper', scope: true, price: 4800, ammoPrice: 150, ammoPack: 15, gun: 'sniper' },
  grenade: { id: 'grenade', name: 'Grenade « Marron chaud »', throw: 'grenade', rate: 0.9, clip: 1, ammoPrice: 300, ammoPack: 5, gun: 'grenade' },
  molotov: { id: 'molotov', name: 'Cocktail « Beaujolais »', throw: 'molotov', rate: 0.9, clip: 1, ammoPrice: 200, ammoPack: 5, gun: 'molotov' },
  // A block of plastic explosive with a radio detonator (systems/charges.js):
  // thrown, it sticks where it lands (a wall, a car, someone); E puts it
  // under a car or on a cash machine by hand; G sets them all off.
  c4: { id: 'c4', name: 'Pain de plastic « Quenelle »', throw: 'c4', rate: 0.7, clip: 1, ammoPrice: 450, ammoPack: 1, gun: 'c4' },
  // A can of petrol: held down, it pours a trail on the ground (systems/
  // fuel.js); the right button tosses a lit match. Its ammo is how full it
  // is, in per cent.
  jerrycan: { id: 'jerrycan', name: 'Jerrican d’essence', pour: true, rate: 0, clip: 100, ammoPrice: 60, ammoPack: 100, gun: 'jerrycan' },
  // An electric pulse pistol (systems/taser.js): two darts on wires, five
  // seconds of current, whoever is hit drops stiff and shaking, then gets
  // up. One cartridge at a time.
  taser: { id: 'taser', name: 'Pistolet à impulsion « Canut »', stun: true, dmg: 0, rate: 1.0, clip: 1, spread: 0.02, range: 9, price: 300, ammoPrice: 45, ammoPack: 6, gun: 'taser' },
};
WEAPONS.smg.gun = 'smg';
export const WEAPON_ORDER = ['fists', 'pistol', 'smg', 'shotgun', 'rifle', 'sniper', 'grenade', 'molotov', 'bat', 'knife', 'baton', 'taser', 'jerrycan', 'c4'];

// Guns that take a suppressor (sold at the Arsenal, kept on the gun in
// its ammo record: saved with it, lost with it).
export const SUPPRESSIBLE = new Set(['pistol', 'smg', 'rifle', 'sniper']);
export function gunKind(pl, w) {
  const k = w.gun || 'pistol';
  const m = modKey(w.id, pl.ammo[w.id]);
  return m ? `${k}:${m}` : k;
}
export const MELEE = WEAPON_ORDER.filter((id) => WEAPONS[id].melee && id !== 'fists');
// Guns that take magazines (the ammo crate and Marcel refill these).
export const GUNS = WEAPON_ORDER.filter((id) => !WEAPONS[id].melee && !WEAPONS[id].throw && !WEAPONS[id].pour);
// What makes the police reach for their guns rather than the taser.
export const LETHAL = (id) => { const w = WEAPONS[id]; return !!w && !w.melee && !w.pour && !w.stun; };


// Which part of a person a round struck: 'legs' under the hips, 'arm' when
// the shot's line passes along either arm of the rig (shoulder → elbow →
// hand: an arm held out in front takes it before the chest), else 'chest'.
const _la = new THREE.Vector3(), _lb = new THREE.Vector3(), _lc = new THREE.Vector3();
// Closest distance between the line P + t·D (|D| = 1) and the segment AB.
function lineSeg(P, D, A, B) {
  const ux = B.x - A.x, uy = B.y - A.y, uz = B.z - A.z;
  const wx = A.x - P.x, wy = A.y - P.y, wz = A.z - P.z;
  const a = ux * ux + uy * uy + uz * uz, b = ux * D.x + uy * D.y + uz * D.z;
  const d = ux * wx + uy * wy + uz * wz, e = D.x * wx + D.y * wy + D.z * wz;
  const den = a - b * b;
  let s = den > 1e-9 ? (b * e - d) / den : 0;
  s = Math.max(0, Math.min(1, s));
  const qx = A.x + ux * s - P.x, qy = A.y + uy * s - P.y, qz = A.z + uz * s - P.z;
  const t = qx * D.x + qy * D.y + qz * D.z;
  return Math.hypot(qx - D.x * t, qy - D.y * t, qz - D.z * t);
}
function limbAt(p, P, D) {
  const y = P.y - (p.y || 0);
  if (y < 0.85) return 'legs';
  const h = p.h;
  if (!h || p.rag || !h.armR || !D) return 'chest';
  for (const [arm, elbow] of [[h.armR, h.elbowR], [h.armL, h.elbowL]]) {
    elbow.updateWorldMatrix(true, false);
    arm.getWorldPosition(_la); elbow.getWorldPosition(_lb);
    _lc.set(0, -0.3, 0); elbow.localToWorld(_lc);
    if (lineSeg(P, D, _la, _lb) < 0.07 || lineSeg(P, D, _lb, _lc) < 0.065) return 'arm';
  }
  return 'chest';
}

export class WeaponSystem {
  constructor(game) {
    this.game = game;
    this.cd = 0;
    this.reloadT = 0;
    // Set by the cover system while the player stands up over low cover:
    // shots pass over that car or obstacle, both ways.
    this.coverSkip = null;
  }

  // Raycast in 3D against the world (buildings are tall solids on the grid).
  rayWorld(o, d, maxD) {
    const g = this.game.grid;
    const step = 0.3;
    const db = this.game.debris, loose = !this.game.interior && db && db.hash.size ? db.rayCells : null;
    // The trees' cells: the round meets the trunk itself (systems/treeFall.js
    // rayHit), save behind the one the player covers at (its cell still
    // shelters him, as the cover system takes it).
    const tf = this.game.treeFall, trees = !this.game.interior && tf && tf.on && tf.cells && tf.cells.size ? tf.cells : null;
    const cv = trees && this.game.cover && this.game.cover.active && this.game.cover.active.obst ? this.game.cover.active : null;
    const cvI = cv ? g.iz(cv.z - cv.nz * 0.5) * g.w + g.ix(cv.x - cv.nx * 0.5) : -1;
    for (let s = 0; s <= maxD; s += step) {
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
      // Over the rivers the floor is the water, well below the street.
      const floor = isWater(x, z) ? WATER_Y : 0;
      if (y <= floor) return { dist: s, point: new THREE.Vector3(x, floor, z), kind: floor < 0 ? 'water' : 'ground', normal: floor < 0 ? null : _upN };
      const t = g.type(x, z);
      if (t === T.BUILD) {
        // The face crossed: along x if stepping back in x alone leaves the building.
        const px = x - d.x * step, pz = z - d.z * step;
        const normal = g.type(px, z) !== T.BUILD ? new THREE.Vector3(-Math.sign(d.x), 0, 0) : new THREE.Vector3(0, 0, -Math.sign(d.z));
        return { dist: s, point: new THREE.Vector3(px, y, pz), kind: 'wall', normal };
      }
      if (t === T.OBST && y < (this.game.interior ? 1.0 : 3)) {
        const cs = this.coverSkip;
        if (cs && Math.abs(x - cs.x) < cs.r && Math.abs(z - cs.z) < cs.r) continue;
        // (a cell made solid only by a bin, a post, a shelter: the item's
        // own shape takes the bullet, systems/debris.js standingRay)
        if (loose && loose.has(g.iz(z) * g.w + g.ix(x))) continue;
        if (trees) {
          const ci = g.iz(z) * g.w + g.ix(x);
          if (trees.has(ci)) {
            if (ci !== cvI) continue;
            const th = tf.boxHit(ci, s, x, y, z, o);
            if (th) return th;
          }
        }
        return { dist: s, point: new THREE.Vector3(x, y, z), kind: 'wall' };
      }
    }
    return null;
  }

  // Ray vs a standing person (vertical capsule ~ cylinder r 0.38, h 1.9; lying: low box).
  rayPerson(o, d, p, maxD) {
    if (p.prone) return this.rayProne(o, d, p, maxD);
    // (shot down, on his back propped up: legs ahead, chest and head behind)
    if (p.downed && p.downed.ph !== 'fall') return this.rayProne(o, d, p, maxD, 0.62, -0.95, 0.95, 0.34);
    const ox = o.x - p.x, oz = o.z - p.z;
    const a = d.x * d.x + d.z * d.z;
    const b = 2 * (ox * d.x + oz * d.z);
    const r = p.dead ? 0.9 : 0.38;
    const c = ox * ox + oz * oz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a < 1e-9) return -1;
    const sq = Math.sqrt(disc);
    for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
      if (t < 0 || t > maxD) continue;
      const y = o.y + d.y * t;
      if (p.swim) { if (y >= p.y - 0.1 && y <= p.y + 1.3) return t; continue; }
      if (y >= 0 && y <= (p.dead ? 0.4 : p.crouch ? 1.15 : 1.95)) return t;
    }
    return -1;
  }

  // The player down on the belly: a body 1.9 m long, 0.45 m high, laid
  // along his heading (entities/player.js updateProne). The ray's pass
  // through a 1 m circle round him, sampled against that slab.
  rayProne(o, d, p, maxD, top = 0.45, a0 = -0.95, a1 = 0.85, half = 0.3) {
    const ox = o.x - p.x, oz = o.z - p.z;
    const a = d.x * d.x + d.z * d.z;
    if (a < 1e-9) return -1;
    const b = 2 * (ox * d.x + oz * d.z), c = ox * ox + oz * oz - 1.0;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    const sq = Math.sqrt(disc), t0 = Math.max(0, (-b - sq) / (2 * a)), t1 = Math.min(maxD, (-b + sq) / (2 * a));
    if (t1 < t0) return -1;
    const hx = Math.sin(p.heading), hz = Math.cos(p.heading), y0 = p.y || 0;
    for (let i = 0; i <= 8; i++) {
      const t = t0 + ((t1 - t0) * i) / 8;
      const y = o.y + d.y * t - y0;
      if (y < 0 || y > top) continue;
      const rx = o.x + d.x * t - p.x, rz = o.z + d.z * t - p.z;
      const along = rx * hx + rz * hz, across = Math.abs(rx * hz - rz * hx);
      if (along > a0 && along < a1 && across < half) return t;
    }
    return -1;
  }

  // First thing hit along the ray. `ignore` = shooter entity.
  trace(o, d, maxD, ignore) {
    const g = this.game;
    let best = this.rayWorld(o, d, maxD);
    let bestD = best ? best.dist : maxD;
    let hit = best ? { target: null, ...best } : null;
    // The trees: trunks, limbs; the crowns crossed (leaves cut by applyHit).
    const P = this.passes || (this.passes = []);
    P.length = 0;
    if (g.treeFall && !g.interior) {
      const th = g.treeFall.rayHit(o, d, bestD, P);
      if (th) { bestD = th.dist; hit = th; }
      if (P.length) { (this.passO || (this.passO = new THREE.Vector3())).copy(o); (this.passDir || (this.passDir = new THREE.Vector3())).copy(d); }
    }
    for (const p of g.peds.list) {
      if (p === ignore || p.inVehicle) continue;
      if (p.hostage && ignore === g.player) continue; // (held right in front of the muzzle)
      if (Math.abs(p.x - o.x) > bestD + 1 && Math.abs(p.z - o.z) > bestD + 1) continue;
      const t = this.rayPerson(o, d, p, bestD);
      if (t >= 0 && t < bestD) { bestD = t; hit = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'ped', target: p }; }
    }
    const pl = g.player;
    if (ignore !== pl && !pl.vehicle && !pl.dead) {
      const t = this.rayPerson(o, d, pl, bestD);
      if (t >= 0 && t < bestD) { bestD = t; hit = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'player', target: pl }; }
    }
    for (const v of g.vehicles) {
      if (ignore && (ignore === v || ignore.inVehicle === v || (ignore === pl && pl.vehicle === v))) continue;
      if (this.coverSkip && this.coverSkip.v === v) continue;
      if (dist(v.x, v.z, o.x, o.z) > bestD + 6) continue;
      const t = v.rayHit(o, d, bestD);
      if (t >= 0 && t < bestD) { bestD = t; hit = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'vehicle', target: v }; }
    }
    // Boats on the rivers.
    if (g.river && !g.interior) {
      for (const b of g.river.boats) {
        if (b.removed || (b.dead && b.sink > 1)) continue;
        if (ignore && (ignore === b || ignore.inVehicle === b || (ignore === pl && pl.vehicle === b))) continue;
        if (dist(b.x, b.z, o.x, o.z) > bestD + b.radius + 2) continue;
        const t = b.rayHit(o, d, bestD);
        if (t >= 0 && t < bestD) { bestD = t; hit = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'vehicle', target: b }; }
      }
    }
    // The player's helicopter (systems/heli.js).
    if (g.helis) for (const hh of g.helis.list) {
      if (hh.dead || (ignore && (ignore === hh || (ignore === pl && pl.vehicle === hh)))) continue;
      if (dist(hh.x, hh.z, o.x, o.z) > bestD + 6) continue;
      const t = hh.rayHit(o, d, bestD);
      if (t >= 0 && t < bestD) { bestD = t; hit = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'vehicle', target: hh }; }
    }
    // The police helicopter: its cabin and engines as one ball.
    const hl = g.police && g.police.heli;
    if (hl && !hl.gone) {
      const cx = hl.x - o.x, cy = hl.y + 0.3 - o.y, cz = hl.z - o.z;
      const tc = cx * d.x + cy * d.y + cz * d.z, r = 2.1;
      const m2 = cx * cx + cy * cy + cz * cz - tc * tc;
      if (tc > 0 && m2 < r * r) {
        const t = tc - Math.sqrt(r * r - m2);
        if (t >= 0 && t < bestD) { bestD = t; hit = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'heli', target: hl }; }
      }
    }
    // The television's helicopter, the same way.
    if (g.news && g.news.heli) {
      const t = g.news.hitTest(o, d);
      if (t >= 0 && t < bestD) { bestD = t; hit = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'newsHeli', target: g.news.heli }; }
    }
    // Police dogs: a small ball each.
    if (g.dogs) for (const dg of g.dogs.list) {
      if (!dg.k9 || dg.loose) continue;
      const cx = dg.x - o.x, cy = 0.5 - o.y, cz = dg.z - o.z;
      const tc = cx * d.x + cy * d.y + cz * d.z, r = 0.36;
      if (tc < 0 || tc > bestD + r) continue;
      const m2 = cx * cx + cy * cy + cz * cz - tc * tc;
      if (m2 < r * r) {
        const t = tc - Math.sqrt(r * r - m2);
        if (t >= 0 && t < bestD) { bestD = t; hit = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'dog', target: dg }; }
      }
    }
    const ph = g.props.rayHit(o, d, bestD);
    if (ph) { bestD = ph.dist; hit = ph; }
    // Street furniture lying about (systems/debris.js).
    const dh = !g.interior && g.debris && g.debris.hash.size ? g.debris.rayHit(o, d, bestD) : null;
    if (dh) { bestD = dh.dist; hit = dh; }
    // The lanterns of the street lamps, up on their posts.
    const lh = g.lampShots && g.lampShots.rayHit(o, d, bestD);
    if (lh) { bestD = lh.dist; hit = lh; }
    // The domes of the surveillance cameras (systems/cctv.js).
    const ch = g.cctv && g.cctv.rayHit(o, d, bestD);
    if (ch) { bestD = ch.dist; hit = ch; }
    this.passEnd = bestD;
    return hit;
  }

  applyHit(hit, dmg, from, dir = null, pen = 0.5) {
    const g = this.game;
    // Leaves cut in the crowns the round went through (the last trace's).
    if (this.passes && this.passes.length) {
      if (g.treeFall && !g.interior) g.treeFall.cut(this.passes, this.passO, this.passDir, this.passEnd);
      this.passes.length = 0;
    }
    if (!hit) return;
    if (hit.kind === 'ped') {
      g.effects.blood(hit.point);
      // (point-blank: a fine spray back onto the shooter)
      if (from === 'player' && rand() < 0.6 && dist(hit.point.x, hit.point.z, g.player.x, g.player.z) < 2.3) g.player.stains.spatter('front', 0.8);
      // Spatter: on the wall just behind, or on the ground.
      if (dir && !g.interior && rand() < 0.7) {
        const w = this.rayWorld(hit.point.clone().addScaledVector(dir, 0.4), dir, 2.2);
        if (w && w.normal && w.kind === 'wall') g.effects.splat(w.point, w.normal, rand.range(0.25, 0.5));
        else {
          const l = Math.hypot(dir.x, dir.z) || 1, k = rand.range(0.3, 1.4);
          g.effects.splat(new THREE.Vector3(hit.point.x + dir.x / l * k, 0, hit.point.z + dir.z / l * k), _upN, rand.range(0.2, 0.45));
        }
      }
      let head = hit.point.y > 1.55;
      const T = hit.target;
      // (shot down, propped on an elbow: the head is the end behind the hips)
      if (T.downed && T.downed.ph !== 'fall') head = hit.point.y - (T.y || 0) > 0.4 && (hit.point.x - T.x) * Math.sin(T.heading) + (hit.point.z - T.z) * Math.cos(T.heading) < -0.42;
      const was = hit.target.dead;
      // Where and which way the bullet struck (hit reactions, the fall);
      // a leg or an arm counts (a limp; the gun knocked out of the hand).
      hit.target.hitDir = dir; hit.target.hitY = hit.point.y - (hit.target.y || 0); hit.target.hitDmg = dmg;
      hit.target.hitPart = head ? 'head' : limbAt(hit.target, hit.point, dir);
      // A helmet takes a head shot once, and is knocked off.
      const helm = head && hit.target.h && hit.target.h.helmetOn;
      if (helm) { hit.target.h.setHelmet(false); g.effects.sparks(hit.point, 0xffe0a0, 5); g.audio.noiseBurst(0.06, 2600, 0.25, 0.8, 'highpass'); }
      hit.target.damage(dmg * (head && !helm ? 2.5 : 1), from);
      g.audio.impact('flesh', hit.point.x, hit.point.z, 0.7);
      if (from === 'player' && !was) g.combat.hitMarker(hit.target.dead, head);
    } else if (hit.kind === 'dog') {
      g.dogs.shot(hit.target, from);
    } else if (hit.kind === 'debris') {
      if (dir) g.debris.shot(hit, dir, dmg);
    } else if (hit.kind === 'lamp') {
      g.lampShots.shot(hit.target, hit.point, dir, from);
    } else if (hit.kind === 'cctv') {
      g.cctv.shot(hit, dir, from);
    } else if (hit.kind === 'newsHeli') {
      g.effects.sparks(hit.point, 0xffe0a0, 5);
      if (from === 'player') g.news.hit(dmg);
    } else if (hit.kind === 'heli') {
      g.effects.sparks(hit.point, 0xffe0a0, 5);
      g.police.heliHit(dmg, from);
    } else if (hit.kind === 'prop' || hit.kind === 'product' || hit.kind === 'camera') {
      g.props.shot(hit, dir || new THREE.Vector3(0, 0, 1), dmg);
    } else if (hit.kind === 'player') {
      g.effects.blood(hit.point);
      g.player.hitDir = dir; g.player.hitY = hit.point.y - (g.player.y || 0); g.player.hitPoint = hit.point;
      g.player.hurt(dmg);
    } else if (hit.kind === 'vehicle') {
      const v = hit.target;
      if (dir && g.effects.metalSparks) g.effects.metalSparks(hit.point, dir); else g.effects.sparks(hit.point, 0xffe0a0, 4);
      g.audio.impact('metal', hit.point.x, hit.point.z);
      if (dir && !v.isBoat && hit.point.y - (v.y || 0) <= v.def.hgt * 0.62) {
        if (v.lampAt && v.lampAt(hit.point.x, hit.point.y, hit.point.z)) { g.audio.glass(hit.point.x, hit.point.z); if (g.effects.carDebris) g.effects.carDebris(v, hit.point.x, hit.point.y, hit.point.z, -dir.x, -dir.z, 7, false, 1); }
        else g.effects.carHole(v, hit.point, dir);
      }
      if (from === 'player') { v.lastHitBy = 'player'; g.combat.hitMarker(false, false); }
      v.damage(dmg * 1.2);
      // (low in the back: the tank, perhaps)
      if (g.fuel && !g.interior) g.fuel.shot(v, hit.point);
      // Tyres burst under fire, windows star, and the body takes the blow.
      if (!v.isBoat) {
        const ti = v.tyreAt ? v.tyreAt(hit.point.x, hit.point.y, hit.point.z) : -1;
        if (ti >= 0 && v.burstTyre(ti)) { g.audio.noiseBurst && g.audio.noiseBurst(0.25, 900, 0.5); g.effects.smoke(hit.point.clone(), 0.2, 0.5); }
        else if (v.breakGlassAt && hit.point.y - (v.y || 0) > v.def.hgt * 0.62 && rand() < 0.8) v.breakGlassAt(hit.point.x, hit.point.z);
        g.startAlarm(v, 0.6);
        if (dir) this.pierceCar(v, hit, dmg, from, dir, pen);
        if (v.dyn && dir && g.bodies.dyn) {
          const k = Math.min(400, dmg * 6);
          g.bodies.dyn.push(v, dir.x * k, dir.y * k, dir.z * k, hit.point.x, hit.point.y, hit.point.z);
        }
      }
      if (from === 'player') {
        if (v.police) g.police.crime(3, v.x, v.z, 'cop');
        else if (v.driver && !v.driver.dead) {
          // Drivers under fire flee, sometimes on foot.
          if (v.ai) { v.ai.mode = 'panic'; v.ai.cruise = 16; }
        }
        g.events.emit('vehicleShot', v);
      }
    } else if (hit.kind === 'tree') {
      g.treeFall.shot(hit, dir, from);
    } else if (hit.kind === 'water') {
      // A bullet in the river: a little spout.
      for (let i = 0; i < 4; i++) {
        const m = g.effects.sprite(0xeef4f6, 0.7, false, true), mat = m.material;
        m.position.copy(hit.point);
        const v = new THREE.Vector3(rand.range(-0.4, 0.4), rand.range(2, 3.5), rand.range(-0.4, 0.4));
        g.effects.add(m, 0.5, (it, kk, dt) => { v.y -= 9.8 * dt; m.position.addScaledVector(v, dt); m.scale.setScalar(0.25 + (1 - kk) * 0.3); mat.opacity = 0.7 * kk; });
      }
    } else {
      // A shop window takes it (shotGlass.js), or the stone does; inside,
      // a jeweller's counter (jewelDefs.js).
      if (g.interior && g.interior.def.onShot && g.interior.def.onShot(g.interiors, hit.point, from)) return;
      if (g.shotGlass && !g.interior && hit.kind === 'wall' && g.shotGlass.shot(hit.point, dir, from)) return;
      g.effects.sparks(hit.point, 0xd8cdb5, 4);
      if (!g.interior) g.audio.impact('stone', hit.point.x, hit.point.z, 0.8);
      // A glancing shot skips off the stone with a whine.
      if (dir && hit.normal && !g.interior) {
        const dn = dir.x * hit.normal.x + dir.y * hit.normal.y + dir.z * hit.normal.z;
        if (dn > -0.35 && rand() < 0.55) {
          _ric.copy(dir).addScaledVector(hit.normal, -2 * dn).negate();
          g.effects.metalSparks(hit.point, _ric, 5);
          const dp = dist(hit.point.x, hit.point.z, g.player.x, g.player.z);
          g.audio.ricochet(Math.max(0, 1 - dp / 45) > 0 ? 1 : 0, hit.point.x, hit.point.z);
        }
      }
      if (hit.normal && !g.interior) g.effects.hole(hit.point, hit.normal);
      if (g.fuel && !g.interior) g.fuel.spark(hit.point, from);
    }
  }

  // A round into a car: through the glass whole, through the panels
  // weakened (pen), never through the engine block. Whoever sits on its
  // line takes it (the player too, at the wheel); a rifle round of the
  // player's that meets nobody may carry on out of the far side.
  pierceCar(v, hit, dmg, from, dir, pen) {
    const g = this.game, pl = g.player;
    if (v.isBoat || v.def.bike || !v.seats || !v.chassis || this.piercing) return;
    const P = hit.point, up = P.y - (v.y || 0);
    const lz = (P.x - v.x) * v.fwdX + (P.z - v.z) * v.fwdZ;
    const glass = up > v.def.hgt * 0.62;
    const engine = !glass && lz > v.halfL * 0.45 && !v.def.bus;
    const k = glass ? 1 : engine ? 0 : pen;
    if (k <= 0) return;
    v.chassis.updateWorldMatrix(true, false);
    let who = null, bt = 3, at = null;
    const n = 1 + (v.crew ? v.crew.length : 0);
    for (let i = 0; i < n; i++) {
      const p = i === 0 ? v.driver : v.crew[i - 1];
      const isPl = p === 'player' || p === pl;
      if (!p || (isPl ? (pl.vehicle !== v || from === 'player' || pl.dead) : (p.dead || p.inVehicle !== v))) continue;
      const s = v.seats[Math.min(i, v.seats.length - 1)];
      // (head and chest, then the belly: two balls on the seat)
      for (const yo of [0.55, 0.25]) {
        const w = v.chassis.localToWorld(_seatW.set(s.x, s.y + yo, s.z));
        _pv.copy(w).sub(P);
        const t = _pv.dot(dir);
        if (t < -0.15 || t > bt) continue;
        if (_pv.addScaledVector(dir, -t).lengthSq() > 0.38 * 0.38) continue;
        bt = t; who = isPl ? pl : p; at = _po.copy(P).addScaledVector(dir, Math.max(0, t));
      }
    }
    if (who === pl) {
      g.effects.blood(at);
      pl.hitDir = dir; pl.hitY = at.y - (v.y || 0); pl.hitPoint = at.clone();
      pl.hurt(dmg * k * (glass ? 0.8 : 1)); // (he ducks behind the door)
      return;
    }
    if (who) {
      g.effects.blood(at);
      who.hitDir = dir; who.hitY = 1.1;
      who.damage(dmg * k * (glass ? 1.6 : 1.2), from, 'bullet');
      if (from === 'player') g.combat.hitMarker(who.dead, false);
      return;
    }
    // Out of the far side (the player's rifle rounds): whoever hides behind.
    if (from !== 'player' || pen < 0.8 || glass) return;
    const skip0 = this.coverSkip;
    this.coverSkip = { v };
    this.piercing = true;
    const h2 = this.trace(_po.copy(P).addScaledVector(dir, 0.05), dir, 50, pl);
    if (h2 && h2.kind !== 'vehicle') {
      g.effects.tracer(P, h2.point);
      this.applyHit(h2, dmg * k * 0.6, from, dir, 0);
    }
    this.piercing = false;
    this.coverSkip = skip0;
  }

  // Player shooting from the camera crosshair.
  // Blows timed to land partway through their move (stomp).
  tickPending(dt) {
    const P = this.pending;
    if (!P || !P.length) return;
    for (let i = P.length - 1; i >= 0; i--) if ((P[i].t -= dt) <= 0) { const f = P[i].fn; P.splice(i, 1); f(); }
  }

  // Another weapon taken in hand: the reload under way is dropped, and the
  // wait after the last shot was the other one's.
  switched() {
    this.reloadT = 0;
    this.cd = Math.min(Math.max(this.cd, 0.12), 0.18);
    this.fireBuf = 0;
  }

  playerFire(dt) {
    const g = this.game, pl = g.player, input = g.input;
    this.cd -= dt;
    // (a click a touch early, before the last shot is over, is kept)
    this.fireBuf = (input.clicked & 1) !== 0 && !input.block && !input.wheelOpen ? 0.2 : Math.max(0, (this.fireBuf || 0) - dt);
    this.bloom = Math.max(0, (this.bloom || 0) - dt * 1.5);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) this.finishReload();
      return;
    }
    const w = WEAPONS[pl.weapon];
    const wantFire = (w.auto && input.firing()) || this.fireBuf > 0;
    if (w.pour) { g.fuel.pourTick(dt, input.firing() && !pl.vehicle && !g.interior, (input.clicked & 4) !== 0 && !pl.vehicle && !g.interior); return; }
    if (w.throw) {
      if (input.aiming() && !pl.vehicle) g.combat.showArc();
      if (w.throw === 'grenade') {
        // (pressed: the pin out, the fuse burning; let go: thrown)
        if (g.combat.cook) g.combat.cookGrenade(w, dt, input.firing());
        else if (wantFire && this.cd <= 0) { this.cd = w.rate; this.fireBuf = 0; g.combat.cookGrenade(w, dt, true); }
      } else if (w.throw === 'c4') {
        if (wantFire && this.cd <= 0 && g.charges) { this.cd = w.rate; this.fireBuf = 0; g.charges.throwOne(); }
      } else if (wantFire && this.cd <= 0) { this.cd = w.rate; this.fireBuf = 0; g.combat.throwHeld(w); }
      return;
    }
    if (input.hit('KeyR') && !w.melee) this.reload();
    if (!wantFire || this.cd > 0) return;
    this.cd = w.rate;
    this.fireBuf = 0;
    if (w.melee) { this.punch(w); return; }
    const inv = pl.ammo[w.id];
    if (!inv || inv.clip <= 0) {
      if (inv && inv.reserve > 0) this.reload();
      else { g.audio.dryFire(); this.cd = 0.3; }
      return;
    }
    inv.clip--;
    pl.shotT = 0.15;
    // Suppressed: a dull cough heard a few metres off, no flash; only who
    // is close or sees it reacts (the gunshot's crime and panic are not raised).
    const quiet = !!inv.sup && SUPPRESSIBLE.has(w.id);
    if (quiet) this.quietShotT = g.time;
    else if (!w.stun) this.lastShotT = g.time;
    // Aim ray from the camera, then from the muzzle to that point.
    const cam = g.camera;
    const camDir = new THREE.Vector3();
    cam.getWorldDirection(camDir);
    // In cover without aiming: blind fire, the gun held over or round the
    // cover while the body stays down (wild, but safe).
    const blind = g.cover.active && !input.aiming() && !g.combat?.scoped ? g.cover.blindMuzzle() : null;
    const muzzle = blind ? new THREE.Vector3(blind.x, (pl.y || 0) + blind.y, blind.z) : pl.muzzlePoint();
    // (the camera is drawn raised on the slopes, relief.js: the aim is traced in the level world)
    const camAt = cam.position.clone();
    camAt.y -= g.cam.reliefY || 0;
    // (a blind shot ignores the cover it comes over, for the aim too)
    const skip0 = this.coverSkip;
    if (blind) this.coverSkip = blind.skip;
    const aimHit = this.trace(camAt.clone().addScaledVector(camDir, 2.5), camDir, w.range, pl);
    const aimPoint = aimHit ? aimHit.point : camAt.clone().addScaledVector(camDir, w.range);
    // (a red dot tightens the aimed shot, a front grip the hip shot and the burst)
    const aimed = g.input.aiming();
    const spreadK = (aimed ? (inv.sight ? 0.62 : 1) : inv.grip ? 1.9 : 2.2) * (pl.speed > 3 ? 1.6 : 1) * (1 + this.bloom) * (blind ? 3 : 1) * (1 + (pl.gas || 0) * 2.5);
    if (w.stun) {
      // The taser: two darts and their wires (systems/taser.js); no bang,
      // no flash, a small kick.
      const dir = aimPoint.clone().sub(muzzle).normalize();
      dir.x += rand.range(-1, 1) * w.spread * spreadK; dir.y += rand.range(-1, 1) * w.spread * spreadK * 0.5; dir.z += rand.range(-1, 1) * w.spread * spreadK;
      dir.normalize();
      const hit = this.trace(muzzle, dir, w.range, pl);
      this.coverSkip = skip0;
      g.taser.fire(pl, muzzle, dir, hit, w.range);
      g.cam.kick(0.006, 0);
      g.stats.shots++;
      if (inv.clip <= 0 && inv.reserve > 0) this.reload();
      return;
    }
    const pellets = w.pellets || 1;
    for (let i = 0; i < pellets; i++) {
      const dir = aimPoint.clone().sub(muzzle).normalize();
      dir.x += rand.range(-1, 1) * w.spread * spreadK;
      dir.y += rand.range(-1, 1) * w.spread * spreadK;
      dir.z += rand.range(-1, 1) * w.spread * spreadK;
      if (blind) {
        // Unseen hands: a wide, mostly level error, and never back over the shooter.
        dir.x += rand.range(-0.07, 0.07); dir.y += rand.range(-0.02, 0.05); dir.z += rand.range(-0.07, 0.07);
        const back = dir.x * blind.nx + dir.z * blind.nz;
        if (back > -0.2) { dir.x -= blind.nx * (back + 0.2); dir.z -= blind.nz * (back + 0.2); }
      }
      dir.normalize();
      const range = quiet ? w.range * 0.85 : w.range;
      const hit = this.trace(muzzle, dir, range, pl);
      const end = hit ? hit.point : muzzle.clone().addScaledVector(dir, range);
      g.effects.tracer(muzzle, end);
      // (a bullet into a stuck charge sets it off, systems/charges.js)
      if (g.charges && g.charges.list.length) g.charges.shotThrough(muzzle, dir, muzzle.distanceTo(end));
      this.whizPeds(muzzle, end, hit && hit.target);
      this.applyHit(hit, w.dmg, 'player', dir, PEN[w.id] || 0.5);
    }
    this.coverSkip = skip0;
    if (quiet) g.effects.muzzle(muzzle, 3);
    else g.effects.muzzle(muzzle);
    // Kick: the muzzle climbs and wanders a little, the spread blooms with
    // each shot of a burst (both settle back between shots).
    const kick = (RECOIL[w.id] || 0.01) * (quiet ? 0.8 : 1) * (inv.grip ? 0.68 : 1);
    g.cam.kick(kick * (g.combat && g.combat.scoped ? 0.6 : 1), rand.range(-0.35, 0.35) * kick);
    this.bloom = Math.min(2.5, this.bloom + kick * 30 * (inv.grip ? 0.7 : 1));
    // (the spent case thrown out, systems/smallBits.js: it rings where it falls)
    g.bits.shot(pl, w.id, muzzle);
    g.stats.shots++;
    if (quiet) { g.audio.suppressed(w.sound); this.quietShot(pl); }
    else {
      g.audio.gunshot(w.sound);
      // Shots are a crime when someone hears them.
      g.police.crime(1, pl.x, pl.z, 'shot');
    }
    if (inv.clip <= 0 && inv.reserve > 0) this.reload();
  }

  // Who hears a suppressed shot: the close ones run (or drop), those a few
  // metres further turn round wondering what that was; a cop who hears or
  // sees it calls it a shot like any other.
  quietShot(pl) {
    const g = this.game, grid = g.grid;
    let cop = false, said = false;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || p.removed || p.rag || p.fly) continue;
      const dx = p.x - pl.x, dz = p.z - pl.z;
      if (Math.abs(dx) > QUIET_R || Math.abs(dz) > QUIET_R) continue;
      const d = Math.hypot(dx, dz);
      if (d > QUIET_R || !grid.lineOfSight(p.x, p.z, pl.x, pl.z)) continue;
      if (p.cop) { if (d < QUIET_COP) cop = true; continue; }
      if (p.persistent || p.brain || p.managed || p.hostage || !CALM.has(p.state)) continue;
      // (facing him, they see the gun as well as hear it)
      const facing = (Math.sin(p.heading) * -dx + Math.cos(p.heading) * -dz) / Math.max(d, 0.01) > 0.3;
      p.releaseActivity();
      if (p.state === 'sit' && p.seatAX !== undefined) { p.x = p.seatAX; p.z = p.seatAZ; }
      if (d < QUIET_RUN || (facing && d < QUIET_SEE)) {
        p.state = d < 4 && rand() < 0.4 ? 'duck' : 'flee';
        p.threat = { x: pl.x, z: pl.z }; p.timer = p.state === 'duck' ? rand.range(2, 4) : rand.range(6, 10);
        if (!said && g.speech) said = !!g.speech.say(p, 'panic', { cd: 6, gap: 0.3 });
      } else {
        p.state = 'watch'; p.timer = rand.range(1.5, 3); p.faceP = pl; p.speed = 0;
        if (!said && g.speech && rand() < 0.5) said = !!g.speech.say(p, 'quietHuh', { cd: 8 });
      }
    }
    if (cop) g.police.crime(1, pl.x, pl.z, 'shot');
  }

  reload() {
    const pl = this.game.player, w = WEAPONS[pl.weapon];
    const inv = pl.ammo[w.id];
    if (!inv || inv.reserve <= 0 || inv.clip >= clipOf(w.id, inv) || this.reloadT > 0) return;
    // (a long magazine takes a moment more to seat; the pump gun's tube, two more shells)
    this.reloadT = this.reloadDur = (w.id === 'shotgun' ? 1.6 : w.id === 'sniper' ? 2.0 : w.id === 'rifle' ? 1.4 : w.stun ? 1.3 : 1.1) + (inv.mag ? (w.id === 'shotgun' ? 0.5 : 0.15) : 0);
    this.game.audio.reload();
    this.game.bits.mag(pl, w.id);
  }

  finishReload() {
    const pl = this.game.player, w = WEAPONS[pl.weapon];
    const inv = pl.ammo[w.id];
    if (!inv) return;
    const need = clipOf(w.id, inv) - inv.clip;
    const take = Math.min(need, inv.reserve);
    inv.clip += take; inv.reserve -= take;
  }

  stomp(target, fx, fz, d) {
    const g = this.game, pl = g.player;
    pl.punchDur = pl.punchT = 0.55; pl.stomp = true;
    this.combo = 0;
    // (in kicking range of the body, beside it)
    if (d > 0.6) { const step = Math.min(1.2, d - 0.55); if (g.grid.walkable(pl.x + fx * step, pl.z + fz * step)) { pl.x += fx * step; pl.z += fz * step; } }
    const hit = () => {
      if (target.removed || target.dead && !target.rag) return;
      g.audio.punch(); g.audio.noiseBurst(0.12, 180, 0.3);
      if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.06);
      target.hitDir = { x: fx, z: fz }; target.hitY = 0.5; target.hitDmg = 26;
      target.damage(24 * (1 + ((g.stats.fitness || 0) / 100) * 0.6), 'player', 'assault');
      if (rand() < 0.6) pl.stains.spatter('feet', 1);
      // (pressed into the ground, a little forward)
      if (target.rag && target.rag.physical) target.rag.hit(1, fx * 22, -55, fz * 22);
      if (target.ko > 0) target.ko += 2;
      if (!g.interior) g.peds.spectate(target.x, target.z, 24, 3, 3, true);
    };
    // (the boot comes down a moment after the knee comes up)
    this.pending = this.pending || [];
    this.pending.push({ t: 0.24, fn: hit });
  }

  punch(w = WEAPONS.fists) {
    const g = this.game, pl = g.player;
    pl.punchDur = w.dur || 0.3;
    pl.punchT = pl.punchDur;
    // Soft lock: the nearest person in a wide arc in front (or just behind
    // the shoulder) draws the blow; the player turns to face them and
    // steps in, as in the big open-world games.
    let fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    let target = null, best = Infinity;
    const reach = (w.range || 1.6) + 0.2;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || p.ally) continue;
      const dx = p.x - pl.x, dz = p.z - pl.z;
      const d = Math.hypot(dx, dz);
      const front = (dx * fx + dz * fz) / (d || 1);
      if (d > reach + 0.9 || front < -0.2) continue;
      const score = d - front * 0.8;
      if (score < best) { best = score; target = p; }
    }
    if (!target) { g.props.punch(pl, fx, fz); this.combo = 0; return; }
    const dx = target.x - pl.x, dz = target.z - pl.z, d = Math.hypot(dx, dz) || 1;
    pl.heading = Math.atan2(dx, dz);
    fx = dx / d; fz = dz / d;
    // Someone on the ground: a kick, stamped down (bare-handed).
    if (w.id === 'fists' && (target.rag || target.fly || target.getup || target.wounded || target.downed || target.ko > 0)) {
      this.stomp(target, fx, fz, d);
      return;
    }
    // From behind, unseen: a takedown (a choke hold bare-handed, a blow
    // that knocks out with a bat, the knife for good).
    const th = target.vh ?? target.heading;
    const away = Math.sin(th) * fx + Math.cos(th) * fz;
    if (away > 0.55 && d < reach + 0.4 && CALM.has(target.state) && (!target.brain && !target.persistent || target.bounty === 'mark' && !target.tied && g.bounty.job && g.bounty.job.st === 'loiter') && !target.cop && !target.rag && !target.fly && !target.getup && pl.speed < 3.6 && !pl.choke) {
      this.takedown(target, w, fx, fz);
      return;
    }
    if (d > reach) { const step = Math.min(0.9, d - reach + 0.3); if (g.grid.walkable(pl.x + fx * step, pl.z + fz * step)) { pl.x += fx * step; pl.z += fz * step; } }
    // Combos: hits landed in quick succession build up; the third one is
    // a haymaker that floors the target.
    const now = g.time;
    this.combo = now - (this.comboT || -9) < 1.1 ? (this.combo || 0) + 1 : 1;
    this.comboT = now;
    const finisher = this.combo >= 3;
    if (finisher) this.combo = 0;
    // A fight in the street draws a few onlookers, phones out.
    if (!g.interior) g.peds.spectate(target.x, target.z, 24, w.id === 'fists' ? 4 : 2, 3, w.id === 'fists');
    g.audio.punch();
    if (w.swing === 'stab' || w.swing === 'bat') g.effects.blood(new THREE.Vector3(target.x - fx * 0.2, 1.3, target.z - fz * 0.2));
    // (some of it ends up on him: the knife hand and sleeve, the knuckles)
    if (w.swing === 'stab') { g.player.stains.spatter('hands', 1); if (rand() < 0.5) g.player.stains.spatter('front', 0.7); }
    else if (w.swing === 'bat' ? rand() < 0.3 : w.id === 'fists' && (finisher || rand() < 0.2)) g.player.stains.spatter('hands', 0.6);
    // Where it lands: jabs to the head, a bat to the body, low kicks aside.
    target.hitDir = { x: fx, z: fz };
    target.hitY = w.swing === 'bat' ? 1.25 : w.swing === 'stab' ? 1.15 : finisher ? 1.62 : (this.combo % 2 ? 1.6 : 1.3);
    target.hitDmg = finisher ? 40 : w.dmg;
    let dmg = w.dmg * (finisher ? 1.6 : 1) * (1 + ((this.game.stats.fitness || 0) / 100) * 0.6);
    // Someone squaring up to him and facing the blow may take it on the
    // forearms (bare fists only): little harm, and he hits back at once.
    if (w.id === 'fists' && target.fighting && !finisher && !(target.stunT > 0) && !(target.swingT > 0) && away < -0.5 && rand() < 0.3) {
      target.blockT = 0.4;
      target.rageCd = Math.min(target.rageCd || 0, 0.3);
      target.h.flinch(fx, fz, 0.25, 'chest', th);
      target.damage(dmg * 0.2, 'player', 'assault');
      g.audio.noiseBurst && g.audio.noiseBurst(0.05, 1800, 0.2);
      this.combo = 0;
      return;
    }
    // Bare fists floor someone on their feet rather than kill them: knocked
    // out for a while (hitting them on the ground can still finish them).
    let ko = false;
    if (w.id === 'fists' && !target.cop && (!target.persistent || target.bounty === 'mark') && !target.rag && !target.fly && !target.getup && target.health - dmg <= 0) {
      dmg = Math.max(0, target.health - 1); ko = true;
    }
    target.damage(dmg, 'player', 'assault');
    if (ko && !target.dead) {
      if (!target.bounty) target.brain = null;
      target.state = 'flee'; target.threat = { x: pl.x, z: pl.z }; target.timer = 12;
      target.ko = rand.range(8, 20);
      target.fly = { vx: fx * 2.6, vz: fz * 2.6, vy: 1.2, spin: 3 + Math.random() * 2 };
      target.heading = pl.heading + Math.PI;
      if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.14);
      if (!g.interior) g.peds.spectate(target.x, target.z, 24, 3, 3, true);
    }
    if (!target.dead) { target.stunT = finisher ? 0 : w.swing === 'bat' ? 0.9 : 0.65; target.swingT = 0; }
    if (!target.fly && !target.rag && ((w.knock && (target.dead || Math.random() < w.knock)) || (finisher && !target.dead))) {
      // A bat blow, or the last punch of a combo, knocks people over
      // (they get up again if alive).
      const k = finisher && !w.knock ? 2.6 : 3.2;
      target.fly = { vx: fx * k, vz: fz * k, vy: finisher ? 1.2 : 2.2, spin: 3 + Math.random() * 2 };
      target.heading = pl.heading + Math.PI;
      if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.12);
    }
    if (!target.dead && target.cop) target.state = 'chase';
  }

  takedown(p, w, fx, fz) {
    const g = this.game, pl = g.player;
    this.combo = 0;
    p.releaseActivity();
    if (w.swing === 'stab') {
      g.effects.blood(new THREE.Vector3(p.x, 1.35, p.z));
      p.hitDir = { x: fx, z: fz }; p.hitY = 1.35; p.hitDmg = 60;
      pl.stains.spatter('hands', 1); pl.stains.spatter('front', 0.6);
      p.damage(999, 'player', 'stealth');
      g.audio.noiseBurst(0.12, 700, 0.12);
      return;
    }
    if (w.swing === 'bat') {
      // One blow to the back of the head: out cold.
      g.audio.punch();
      p.hitDir = { x: fx, z: fz }; p.hitY = 1.62; p.hitDmg = 20;
      p.damage(Math.min(20, p.health - 5), 'player', 'assault');
      if (!p.dead) { p.ko = rand.range(45, 75); p.fly = { vx: fx * 1.5, vz: fz * 1.5, vy: 0.3, spin: 1.5 }; }
      return;
    }
    // Bare hands: an arm round the neck, held until they go limp.
    pl.choke = { p, t: 0, dur: rand.range(1.6, 2.2) };
    p.state = 'choked'; p.speed = 0;
  }

  // The player's bullet cracking past people (within 1.6 m of the chest):
  // they duck and flinch; a cop or a gunman keeps his head down a moment
  // (suppT: fewer shots, and wide, see npcShoot).
  whizPeds(o, e, struck) {
    const g = this.game, peds = g.peds && g.peds.list;
    if (!peds) return;
    const x0 = Math.min(o.x, e.x) - 1.6, x1 = Math.max(o.x, e.x) + 1.6, z0 = Math.min(o.z, e.z) - 1.6, z1 = Math.max(o.z, e.z) + 1.6;
    const dx = e.x - o.x, dy = e.y - o.y, dz = e.z - o.z, L2 = dx * dx + dy * dy + dz * dz || 1;
    for (const p of peds) {
      if (p === struck || p.dead || p.removed || p.inVehicle || p.hostage || p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue;
      const py = (p.y || 0) + 1.3;
      const t = ((p.x - o.x) * dx + (py - o.y) * dy + (p.z - o.z) * dz) / L2;
      if (t <= 0.02 || t >= 1) continue;
      const cx = o.x + dx * t - p.x, cy = o.y + dy * t - py, cz = o.z + dz * t - p.z;
      const d = Math.hypot(cx, cy, cz);
      if (d > 1.6) continue;
      const k = 1 - d / 1.6;
      const armed = p.cop || p.brain || p.gunman;
      p.suppT = Math.min(2.6, Math.max(p.suppT || 0, armed ? rand.range(1.2, 2.2) * (0.6 + k) : 1));
      if (g.time - (p.whizAt || -9) > 0.5 && p.h && p.h.flinch && !p.rag && !p.fly) {
        p.whizAt = g.time;
        const l = Math.hypot(cx, cz) || 1;
        p.h.flinch(-cx / l, -cz / l, 0.25 + 0.35 * k, d < 0.7 ? 'head' : 'chest', p.vh ?? p.heading);
      }
    }
  }

  // An enemy bullet past the player's ear: the crack on the side it went
  // by, a jolt of the view and a dark edge (hud: pl.suppress).
  whizPlayer(o, e) {
    const g = this.game, pl = g.player;
    const py = (pl.y || 0) + (pl.prone ? 0.3 : pl.crouch ? 0.9 : 1.45);
    const dx = e.x - o.x, dy = e.y - o.y, dz = e.z - o.z, L2 = dx * dx + dy * dy + dz * dz || 1;
    const t = ((pl.x - o.x) * dx + (py - o.y) * dy + (pl.z - o.z) * dz) / L2;
    if (t <= 0.02 || t >= 1.05) return;
    const cx = o.x + dx * t - pl.x, cy = o.y + dy * t - py, cz = o.z + dz * t - pl.z;
    const d = Math.hypot(cx, cy, cz);
    if (d > 1.8) return;
    const k = 1 - d / 1.8;
    // (left or right of the view)
    const yaw = g.cam ? g.cam.yaw : pl.heading;
    const pan = (cx * Math.cos(yaw) - cz * Math.sin(yaw)) / Math.max(0.3, d);
    g.audio.whiz(k, pan);
    pl.suppress = Math.min(1, (pl.suppress || 0) + 0.25 + 0.45 * k);
    if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.04 + 0.08 * k);
  }

  // NPC shooting at the player (or anything) with a hit chance.
  npcShoot(shooter, target, acc) {
    const g = this.game;
    if (shooter.disarmT > 0) return; // (shot in the arm: nothing in the hand)
    const sy = shooter.h ? (shooter.y || 0) + (shooter.downed ? 0.55 : 1.4) : shooter.y ?? 1.4; // people: from the chest (shot down: from the ground)
    const o = new THREE.Vector3(shooter.x, sy, shooter.z);
    const tx = target.x, tz = target.z;
    const base = target.vehicle ? (target.vehicle.y || 0) : (target.y || 0);
    const ty = base + (target.vehicle ? 1.0 : target.swim ? 0.25 : target.prone ? 0.22 : target.downed ? 0.35 : target.crouch ? 0.75 : 1.2);
    const dir = new THREE.Vector3(tx - o.x, ty - o.y, tz - o.z);
    const d = dir.length();
    dir.normalize();
    // Under fire (bullets cracking past, whizPeds): the head stays down and
    // the shots go wide.
    // (a man flat on the ground is a small target past a few metres)
    const flat = target.prone && !target.vehicle ? clamp(1 - (d - 4) / 25, 0.35, 1) : 1;
    const hitChance = Math.max(0.05, acc) * (shooter.suppT > 0 ? 0.35 : 1) * flat;
    const miss = rand() > hitChance;
    if (miss) {
      const wide = shooter.suppT > 0 ? 2 : 1;
      dir.x += rand.range(-0.08, 0.08) * wide;
      dir.y += rand.range(-0.03, 0.06) * wide;
      dir.z += rand.range(-0.08, 0.08) * wide;
      dir.normalize();
    }
    const hit = this.trace(o, dir, d + 8, shooter.heli ? null : shooter);
    const end = hit ? hit.point : o.clone().addScaledVector(dir, d + 8);
    if (!shooter.heli) {
      const m = o.clone().addScaledVector(dir, 0.6);
      g.effects.muzzle(m);
      g.effects.tracer(m, end, 0xfff0c0);
    } else g.effects.tracer(o, end, 0xfff0c0);
    // (his spent case: a pistol's unless his gun says otherwise)
    g.bits.shot(shooter, shooter.gunSound || (shooter.heli ? 'rifle' : 'pistol'), o);
    const dp = dist(shooter.x, shooter.z, g.player.x, g.player.z);
    g.audio.gunshot(shooter.gunSound || 'pistol', Math.max(0.15, 1 - dp / 80), shooter.x, shooter.z);
    if (target === g.player && !target.vehicle && !(hit && hit.kind === 'player')) this.whizPlayer(o, end);
    if (shooter.ally) {
      // Jo, his partner: never the player, his car or herself; her hits
      // count as his (the cops included).
      if (!hit || hit.kind === 'player' || (hit.kind === 'vehicle' && hit.target === g.player.vehicle) || (hit.kind === 'ped' && hit.target.ally)) return;
      this.applyHit(hit, 11, 'ally', dir);
      return;
    }
    if (shooter.turfMate) {
      // (his men on a square: their fire never finds him, his car, Jo or each other)
      if (!hit || hit.kind === 'player' || (hit.kind === 'vehicle' && hit.target === g.player.vehicle) || (hit.kind === 'ped' && (hit.target.ally || hit.target.turfMate))) return;
      this.applyHit(hit, 9, 'npc', dir);
      return;
    }
    if (hit && hit.kind === 'vehicle' && hit.target === g.player.vehicle) {
      g.effects.sparks(hit.point);
      hit.target.damage(14);
      // A shot low on the car may find a tyre.
      const tyre = hit.target.tyreAt ? hit.target.tyreAt(hit.point.x, hit.point.y, hit.point.z) : -1;
      if (tyre >= 0 && rand() < 0.5) hit.target.burstTyre(tyre);
      this.pierceCar(hit.target, hit, 9, 'npc', dir, shooter.gunSound === 'rifle' ? 0.8 : 0.5);
    } else if (hit) {
      if (hit.kind === 'ped' && hit.target.cop) return; // no friendly fire among cops
      this.applyHit(hit, 9, 'npc', dir);
    }
  }
}
