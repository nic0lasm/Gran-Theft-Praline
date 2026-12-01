// Passers-by on the sidewalks: the people of the first web game (procedural
// rig of web/src/entities/humanoid.js, Rocketbox avatars up close through
// avatar.js), walking along the street facades of facades.js, from one
// facade to the next at the corners, some stopping at a shop window or on
// the phone. They live around the player and move on when left behind.

import * as THREE from 'three';
import { Humanoid, randomOutfit } from '../../web/src/entities/humanoid.js';
import { avatarFrame } from '../../web/src/entities/avatar.js';

const COUNT = 90;
const NEAR = 25, FAR = 85, LOST = 120; // spawn ring and forget distance
const WALKABLE = new Set([2, 5, 6, 7, 12, 13, 14, 15]);

export function createPeople(gfx, city, street, facades) {
  const { codes, meta } = street;
  const code = (x, z) => {
    const c = Math.floor((x - meta.x0) / meta.step), r = Math.floor((z - meta.z0) / meta.step);
    return c < 0 || r < 0 || c >= meta.nx || r >= meta.nz ? 0 : codes[r * meta.nx + c];
  };
  const segs = facades.list.filter((s) => s.L > 4);
  // Corners: from the end of a facade to the facades that start or end near it.
  const ends = segs.map((s) => [[s.ax, s.az], [s.bx, s.bz]]);
  const next = segs.map(() => [[], []]);
  segs.forEach((s, i) => {
    for (let e = 0; e < 2; e++) {
      const [x, z] = ends[i][e];
      segs.forEach((o, j) => {
        if (j === i) return;
        for (let f = 0; f < 2; f++) {
          const [u, v] = ends[j][f];
          if ((u - x) ** 2 + (v - z) ** 2 < 25) next[i][e].push([j, f]);
        }
      });
    }
  });

  const group = new THREE.Group();
  group.name = 'passants';
  gfx.scene.add(group);
  const rng = Math.random;
  const people = [];

  // A walker: segment k, position s along it, t metres off the facade,
  // direction dir (+1 towards b, -1 towards a).
  const at = (p) => {
    const sg = segs[p.k];
    return [sg.ax + sg.dx * p.s + sg.nx * p.t, sg.az + sg.dz * p.s + sg.nz * p.t];
  };
  const place = (p, near, min = NEAR) => {
    for (let tries = 0; tries < 60; tries++) {
      const k = Math.floor(rng() * segs.length), sg = segs[k];
      const s = 0.5 + rng() * (sg.L - 1), t = 1.1 + rng() * 1.8;
      const x = sg.ax + sg.dx * s + sg.nx * t, z = sg.az + sg.dz * s + sg.nz * t;
      const d = Math.hypot(x - near.x, z - near.z);
      if (d < min || d > FAR || !WALKABLE.has(code(x, z))) continue;
      Object.assign(p, { k, s, t, dir: rng() < 0.5 ? 1 : -1 });
      return true;
    }
    return false;
  };
  const start = (p) => {
    const stand = rng() < 0.18;
    p.speed = stand ? 0 : 1.15 + rng() * 0.45;
    p.state = stand ? (rng() < 0.5 ? 'phone' : 'look') : 'walk';
    p.timer = stand ? 6 + rng() * 20 : 0;
  };

  const spawnAround = (pos) => {
    for (const p of people) {
      // The first time, anywhere around, close by too.
      if (!place(p, pos, 4)) continue;
      start(p);
      p.h.root.visible = true;
    }
  };
  for (let i = 0; i < COUNT; i++) {
    const h = new Humanoid(randomOutfit(), 1);
    group.add(h.root);
    h.root.visible = false;
    people.push({ h, k: 0, s: 0, t: 1.5, dir: 1, speed: 0, state: 'walk', timer: 0 });
  }
  let spawned = false;

  const update = (dt, pos) => {
    if (!spawned) {
      spawnAround(pos);
      spawned = true;
    }
    for (const p of people) {
      const sg = segs[p.k];
      if (p.timer > 0) {
        p.timer -= dt;
        if (p.timer <= 0) { p.speed = 1.15 + rng() * 0.45; p.state = 'walk'; }
      }
      p.s += p.dir * p.speed * dt;
      // At the end of the facade: round the corner, or turn back.
      if (p.s < 0.3 || p.s > sg.L - 0.3) {
        const e = p.s < 0.3 ? 0 : 1;
        const opts = next[p.k][e];
        if (opts.length && rng() < 0.85) {
          const [j, f] = opts[Math.floor(rng() * opts.length)];
          p.k = j;
          p.s = f === 0 ? 0.35 : segs[j].L - 0.35;
          p.dir = f === 0 ? 1 : -1;
        } else {
          p.dir = -p.dir;
          p.s = Math.min(sg.L - 0.31, Math.max(0.31, p.s));
        }
      }
      const [x, z] = at(p);
      // Left behind: back in the ring around the player.
      if (Math.hypot(x - pos.x, z - pos.z) > LOST) {
        if (place(p, pos)) start(p);
        continue;
      }
      const g = segs[p.k];
      const root = p.h.root;
      root.position.set(x, city.heightAt(x, z), z);
      // Walking: along the facade; standing: facing the shop window.
      root.rotation.y = p.speed > 0 ? Math.atan2(g.dx * p.dir, g.dz * p.dir) : Math.atan2(-g.nx, -g.nz);
      p.h.animate(dt, p.speed, p.state === 'walk' ? 'walk' : p.state);
    }
    avatarFrame(gfx.camera, gfx.quality);
  };

  return { group, count: people.length, update };
}
