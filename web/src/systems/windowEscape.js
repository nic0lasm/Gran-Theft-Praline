// Out of a wreck through its window. A car left on its roof or its side
// by a roll (the kerb trip of carDynamics.trip(), a tumble), or one whose
// two front doors are jammed by side blows (Vehicle.crushSide): the
// hero used to step out of a door that could not open, standing up
// beside a car lying on its roof. Now he gets out the way one does:
//  - on its roof: the side window kicked out if it still holds, then out
//    on his belly, crawling from under the sill onto the road, and up;
//  - on its side: up through the window facing the sky, onto the flank,
//    and a drop down to the road on the roof's side;
//  - on its wheels, both doors jammed: through a window, a leg over the
//    sill first, and down.
// The way out is the side with room in front of it (walls, other cars);
// where he stands up at the end goes through the safe-ground rule
// (systems/safeGround.js), as every set-down does.

import * as THREE from 'three';
import { Grid } from '../world/grid.js';
import { clamp, lerp } from '../util.js';
import { leanPose } from '../entities/locomotion.js';

const _v = new THREE.Vector3();

// How the hero must leave v (null: by a door as usual).
export function escapeKind(v) {
  if (!v || v.isBoat || v.isHeli || v.def.bike || v.def.bus || v.def.tram) return null;
  const up = v.dyn ? v.upY ?? 1 : 1;
  if (up < -0.3) return 'roof';
  if (up < 0.55) return 'side';
  if (v.doorJammed && v.doorJammed(1) && v.doorJammed(-1)) return 'window';
  return null;
}

// Room to come out on that side (1 left, -1 right): the ground over the
// next metre and a half clear of walls and cars.
function room(g, v, x0, z0, dx, dz, from, to) {
  for (let d = from; d <= to; d += 0.35) {
    const x = x0 + dx * d, z = z0 + dz * d;
    if (Grid.blocks(g.grid.type(x, z))) return false;
    for (const o of g.vehicles) {
      if (o === v || o.removed || Math.abs(o.x - x) > 6 || Math.abs(o.z - z) > 6) continue;
      if (o.contains && o.contains(x, z, 0.15)) return false;
    }
  }
  return true;
}

// Starts the way out (the player has just left the seat: p.vehicle is
// null, his model back in the scene). seat: where he sat, world.
export function startEscape(p, v, kind, seat) {
  const g = p.game;
  // The car's left on the road (x across, its sign = the door side), and
  // its forward.
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  const lx = c, lz = -s; // (the car's +x, its left, as doorPoint has it)
  const E = { kind, t: 0, v, seat: { x: seat.x, y: seat.y, z: seat.z } };
  if (kind === 'side') {
    // Which flank faces the sky: the car's +x tipped up or down. He comes
    // out of the window there and drops on the side the roof points to.
    _v.set(1, 0, 0).applyQuaternion(v.q);
    const upSide = _v.y > 0 ? 1 : -1;
    _v.set(0, 1, 0).applyQuaternion(v.q);
    let rx = _v.x, rz = _v.z;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl; rz /= rl;
    // (the roof's side, or the floor's when the roof lies against a wall)
    let dir = 1;
    if (!room(g, v, v.x, v.z, rx, rz, v.def.hgt * 0.6 + 0.3, v.def.hgt + 1.1)) dir = room(g, v, v.x, v.z, -rx, -rz, 0.6, 1.8) ? -1 : 1;
    const out = dir > 0 ? v.def.hgt + 0.55 : 0.95;
    // (the flank facing the sky: the car's width above the road)
    E.top = { x: v.x, y: v.halfW * 2 + 0.05, z: v.z };
    E.end = { x: v.x + rx * dir * out, z: v.z + rz * dir * out };
    E.side = upSide;
    E.dur = 1.55;
    E.h = Math.atan2(rx * dir, rz * dir);
  } else {
    // A side window: the one with room in front of it (the driver's
    // first); on the roof the windows are at the road, either side.
    let side = 0;
    for (const sd of [1, -1]) {
      const fx = v.x + lx * sd * v.halfW, fz = v.z + lz * sd * v.halfW;
      if (room(g, v, fx, fz, lx * sd, lz * sd, 0.3, kind === 'roof' ? 1.9 : 1.2)) { side = sd; break; }
    }
    if (!side) side = 1;
    const ox = lx * side, oz = lz * side;
    E.side = side;
    E.h = Math.atan2(ox, oz);
    E.sill = { x: v.x + ox * v.halfW, z: v.z + oz * v.halfW };
    if (kind === 'roof') {
      // On his belly: the hips from just inside the sill to clear of the
      // car (he lies 1.9 m long, the root at the belly).
      E.from = { x: E.sill.x - ox * 0.55, z: E.sill.z - oz * 0.55 };
      E.end = { x: E.sill.x + ox * 1.25, z: E.sill.z + oz * 1.25 };
      E.dur = 2.6;
    } else {
      E.end = { x: E.sill.x + ox * 0.75, z: E.sill.z + oz * 0.75 };
      E.sillY = (v.y || 0) + v.def.hgt * 0.56;
      E.dur = 1.25;
    }
  }
  // The window there: kicked out if the glass is still in. (On its roof
  // the car's left lies on the road's right: the door on that side of
  // the road is the other one.)
  const door = v.door ? v.door(kind === 'roof' ? -E.side : E.side, true) : null;
  E.glass = !!(door && door.glass && !door.glassGone);
  E.door = door;
  E.kick = E.glass ? 0.45 : 0.1;
  p.escape = E;
  p.x = seat.x; p.z = seat.z;
  p.heading = E.h;
  p.vx = p.vz = p.speed = 0;
  if (!g.hud.helpLocked) g.hud.help(kind === 'roof' ? 'Vous sortez en rampant par la fenêtre' : 'Vous sortez par la fenêtre');
  return E;
}

// Each frame until he stands on the road. Returns true while it plays.
export function updateEscape(p, dt) {
  const E = p.escape, g = p.game, h = p.h, v = E.v;
  if (p.rag || p.dead || p.cuffed || p.vehicle || v.removed) { endEscape(p, false); return false; }
  // (put somewhere else by the game, a mission, a respawn: let him go)
  if (E.px !== undefined && Math.hypot(p.x - E.px, p.z - E.pz) > 0.3) { p.escape = null; p.h.root.visible = true; p.y = 0; return false; }
  E.t += dt;
  p.vx = p.vz = p.speed = 0;
  p.h.gun.visible = false;
  g.audio.engine(false, 0, 0);
  // The glass first: a kick or an elbow, it goes out in cubes.
  if (E.glass && E.t > 0.3) {
    E.glass = false;
    if (v.smashWindow && E.door) v.smashWindow(E.door, true);
    g.audio.glass(E.sill ? E.sill.x : v.x, E.sill ? E.sill.z : v.z);
    g.audio.punch(v.x, v.z);
  }
  const kick = E.kick; // (the time the glass takes)
  const t = Math.max(0, E.t - kick);
  let anim = 'idle', k = 0, x = E.end.x, y = 0, z = E.end.z, done = false;
  if (E.kind === 'roof') {
    // Hidden in the wreck while the glass goes, then out on his belly.
    h.root.visible = E.t > kick * 0.8;
    const u = clamp(t / (E.dur - kick - 0.2), 0, 1), e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
    x = lerp(E.from.x, E.end.x, e); z = lerp(E.from.z, E.end.z, e);
    anim = 'prone';
    p.speed = u < 1 ? 0.75 : 0;
    // (an elbow on the road now and then, and the grit)
    if (u < 1 && (E.scuff = (E.scuff || 0) - dt) <= 0) { E.scuff = 0.5; g.audio.tone && g.audio.tone(60 + Math.random() * 30, 0.05, 0.02, 'triangle'); }
    done = u >= 1 && t > E.dur - kick;
  } else if (E.kind === 'side') {
    // Up out of the window facing the sky, sitting on the flank, then
    // over and down to the road.
    const u = clamp(t / E.dur, 0, 1);
    if (u < 0.55) {
      const a = u / 0.55, e = a * a * (3 - 2 * a);
      x = lerp(E.seat.x, E.top.x, e); z = lerp(E.seat.z, E.top.z, e);
      // (his feet from the seat to the sill: half out of the window)
      y = lerp(Math.max(0, E.seat.y - 0.3), E.top.y - 0.45, e);
      anim = 'climb'; k = a;
    } else {
      const a = (u - 0.55) / 0.45, e = a * a * (3 - 2 * a);
      x = lerp(E.top.x, E.end.x, e); z = lerp(E.top.z, E.end.z, e);
      y = Math.max(0, lerp(E.top.y - 0.45, 0, a * a) + Math.sin(Math.PI * a) * 0.15);
      anim = 'vault'; k = a;
    }
    done = u >= 1;
  } else {
    // A leg over the sill, the body after it, and down.
    const u = clamp(t / E.dur, 0, 1);
    if (u < 0.5) {
      const a = u / 0.5, e = a * a * (3 - 2 * a);
      x = lerp(E.seat.x, E.sill.x, e); z = lerp(E.seat.z, E.sill.z, e);
      y = lerp(Math.max(0, E.seat.y), E.sillY - 0.5, e);
    } else {
      const a = (u - 0.5) / 0.5, e = a * a * (3 - 2 * a);
      x = lerp(E.sill.x, E.end.x, e); z = lerp(E.sill.z, E.end.z, e);
      y = Math.max(0, lerp(E.sillY - 0.5, 0, a * a));
    }
    anim = 'vault'; k = u;
    done = u >= 1;
  }
  p.x = x; p.y = y; p.z = z; p.heading = E.h;
  E.px = x; E.pz = z;
  h.animate(dt, p.speed, anim, k);
  h.root.position.set(x, y, z);
  leanPose(h.root, E.h, null);
  if (done) { endEscape(p, true); return false; }
  return true;
}

// On the road: standing (or getting up off the belly), set down on fit
// ground.
export function endEscape(p, ok) {
  const E = p.escape, g = p.game;
  p.escape = null;
  p.h.root.visible = true;
  p.y = 0;
  p.x = E.end.x; p.z = E.end.z;
  if (g.safeGround) g.safeGround.land(p, 'sortie par la fenêtre');
  if (!ok) return;
  if (E.kind === 'roof') {
    // (from the belly onto his feet: the prone get-up)
    p.prone = { st: 'up', t: 0, inside: !!g.interior, sp: 0 };
    p.h.root.position.set(p.x, 0, p.z);
  } else p.h.land = { t: 0, k: 0.45 };
  g.stats.windowEscapes = (g.stats.windowEscapes || 0) + 1;
}
