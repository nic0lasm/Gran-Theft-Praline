// Crime scenes: a while after someone is killed in the street (and once
// the police are not after the player any more), a patrol car comes. One
// officer sets a cordon round the body, portable posts with blue and white
// « POLICE NATIONALE » tape; the other kneels by it, lays numbered yellow
// markers (by the spent cases lying round it when there are some,
// smallBits.js, which he takes away at the end), photographs, then covers it
// with a survival blanket. They hold
// the cordon a minute or two (onlookers stop and film), take it down and
// drive off. The player walking in gets told to go back, then the police
// are called on him; a car through the cordon tears the tape.

import * as THREE from 'three';
import { COP_OUTFIT } from '../entities/humanoid.js';
import { spawnUnit, kerbOf, noProgress, rerouteUnit } from './rescue.js';
import { Driver } from './traffic.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';

const R = 4.5, POSTS = 6, TAPE_Y = 0.92, TAPE_H = 0.075;

function tapeTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#f4f6f8'; x.fillRect(0, 0, 512, 32);
  x.fillStyle = '#1d3d8f'; x.fillRect(0, 0, 512, 4); x.fillRect(0, 28, 512, 4);
  x.font = 'bold 19px sans-serif'; x.textBaseline = 'middle';
  x.fillText('POLICE NATIONALE', 14, 17); x.fillText('ZONE INTERDITE', 290, 17);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function markTexture(n) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#f2c200'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#111'; x.font = 'bold 40px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(n), 32, 36);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let MATS = null;
export function sceneMaterials() {
  if (MATS) return MATS;
  MATS = {
    tape: new THREE.MeshStandardMaterial({ map: tapeTexture(), roughness: 0.55, side: THREE.DoubleSide }),
    post: new THREE.MeshStandardMaterial({ color: 0xa3a8ad, roughness: 0.4, metalness: 0.7 }),
    base: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.8 }),
    sheet: new THREE.MeshStandardMaterial({ color: 0xd8ab45, roughness: 0.3, metalness: 0.75, side: THREE.DoubleSide }),
    marks: [1, 2, 3, 4, 5].map((n) => new THREE.MeshStandardMaterial({ map: markTexture(n), roughness: 0.6 })),
  };
  return MATS;
}
const POST_GEO = new THREE.CylinderGeometry(0.022, 0.022, 1.0, 6).translate(0, 0.5, 0);
const BASE_GEO = new THREE.CylinderGeometry(0.17, 0.19, 0.05, 12).translate(0, 0.025, 0);
// (an evidence tent: a little folded card standing on the ground)
const MARK_GEO = (() => { const g = new THREE.CylinderGeometry(0.075, 0.075, 0.1, 3, 1, false); g.rotateZ(Math.PI / 2); g.rotateY(Math.PI / 2); g.translate(0, 0.04, 0); return g; })();

function walkTo(p, x, z, dt, near, speed = 1.5) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; return true; }
  p.speed = speed;
  const want = Math.atan2(x - p.x, z - p.z);
  if (d < 3 && p.game.grid.clearPath(p.x, p.z, x, z, 0.25)) {
    p.heading = dampAngle(p.heading, want, 8, dt);
    const k = Math.min(1, speed * dt / d);
    p.x += (x - p.x) * k; p.z += (z - p.z) * k; p.moved = true;
    return false;
  }
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 1.2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// The officers follow the scene's orders (S.ord[i]: go, face, pose).
function officerBrain(p, dt) {
  const O = p.ord;
  if (!O) { p.speed = 0; p.anim = 'idle'; return; }
  // (a spot he cannot get to: done from where he is after a while)
  if (O.tx !== O.x || O.tz !== O.z) { O.tx = O.x; O.tz = O.z; O.walkT = 0; }
  if ((O.walkT = (O.walkT || 0) + dt) < 9 && !walkTo(p, O.x, O.z, dt, 0.55, O.fast ? 2.6 : 1.45)) { p.anim = 'walk'; O.there = false; return; }
  O.there = true; p.speed = 0;
  p.heading = dampAngle(p.heading, Math.atan2(O.fx - p.x, O.fz - p.z), 6, dt);
  p.anim = O.anim || 'idle';
}

export class CrimeScenes {
  constructor(game) {
    this.game = game;
    this.pending = [];
    this.s = null;
    this.cd = 0;
    game.events.on('pedDied', (p) => this.report(p));
  }

  report(p) {
    const g = this.game;
    if (g.interior || p.inVehicle || p.metroY || this.pending.length >= 3) return;
    if (dist(p.x, p.z, g.player.x, g.player.z) > 120) return;
    for (const q of this.pending) if (dist(q.x, q.z, p.x, p.z) < 12) return;
    if (this.s && dist(this.s.x, this.s.z, p.x, p.z) < 12) return;
    this.pending.push({ p, x: p.x, z: p.z, t: 0, wait: rand.range(22, 40) });
  }

  reset() { if (this.s) this.dispose(this.s); this.pending = []; }

  update(dt) {
    const g = this.game, pl = g.player;
    if (this.s) { this.step(this.s, dt); return; }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const P = this.pending[i];
      P.t += dt;
      const d = dist(P.x, P.z, pl.x, pl.z);
      if (P.t > 240 || d > 200) { this.pending.splice(i, 1); continue; }
      // (they come once nobody is being chased)
      if (P.t > P.wait && g.police.wanted === 0 && !g.interior && d < 150) {
        if (this.start(P)) this.pending.splice(i, 1);
        else P.wait = P.t + 12;
        break;
      }
    }
  }

  start(P) {
    const g = this.game, kb = kerbOf(g, P);
    if (!kb) return false;
    const v = spawnUnit(g, 'police', 0xf4f4f4, P, kb, () => ({ ...COP_OUTFIT }), 2);
    if (!v) return false;
    v.rescue = true; v.siren = false;
    v.ai.cruise = 12;
    for (const c of v.crew) {
      c.cop = true; c.footCop = true; c.sceneCop = true; c.health = 120; c.h0 = 120;
      c.h.gun.visible = false; c.h.setSlung(null, true);
    }
    // The cordon: posts round the body, pulled in where a wall is near.
    const posts = [];
    const a0 = rand() * Math.PI * 2;
    for (let k = 0; k < POSTS; k++) {
      const a = a0 + k / POSTS * Math.PI * 2;
      let r = R;
      while (r > 2.2 && (g.grid.blocked(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r) || g.grid.type(P.x + Math.sin(a) * r, P.z + Math.cos(a) * r) === T.BUILD)) r -= 0.4;
      posts.push({ x: P.x + Math.sin(a) * r, z: P.z + Math.cos(a) * r, m: null });
    }
    this.s = { v, kb, x: P.x, z: P.z, body: P.p, crew: v.crew.slice(), phase: 'drive', T: 0, t: 0, posts, tapes: [], marks: [], sheet: null, placed: 0, markN: 0, warnT: 0, holdFor: rand.range(70, 100), specT: 2, tearT: 0, nd: 0, nt: 0 };
    return true;
  }

  // --- Meshes.
  addPost(S, k) {
    const M = sceneMaterials(), o = S.posts[k], grp = new THREE.Group();
    grp.add(new THREE.Mesh(POST_GEO, M.post), new THREE.Mesh(BASE_GEO, M.base));
    grp.position.set(o.x, 0, o.z);
    this.game.scene.add(grp);
    o.m = grp;
    if (k > 0) this.addTape(S, k - 1, k);
    if (k === POSTS - 1) this.addTape(S, k, 0);
  }

  addTape(S, i, j) {
    const a = S.posts[i], b = S.posts[j], L = dist(a.x, a.z, b.x, b.z);
    const geo = new THREE.PlaneGeometry(L, TAPE_H, 6, 1);
    // (the print repeats every 1.6 m; a little sag in the middle)
    const uv = geo.attributes.uv, pos = geo.attributes.position;
    for (let n = 0; n < uv.count; n++) { uv.setX(n, uv.getX(n) * L / 1.6); const u = pos.getX(n) / L; pos.setY(n, pos.getY(n) - 0.06 * (1 - 4 * u * u)); }
    const m = new THREE.Mesh(geo, sceneMaterials().tape);
    m.position.set((a.x + b.x) / 2, TAPE_Y, (a.z + b.z) / 2);
    m.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
    this.game.scene.add(m);
    S.tapes.push({ m, a, b, torn: false });
  }

  addMark(S, x, z) {
    const M = sceneMaterials();
    const m = new THREE.Mesh(MARK_GEO, M.marks[S.marks.length % M.marks.length]);
    m.position.set(x, 0, z); m.rotation.y = rand() * Math.PI * 2;
    this.game.scene.add(m);
    S.marks.push(m);
  }

  addSheet(S) {
    const b = S.body;
    if (!b || b.removed || S.sheet) return;
    const geo = new THREE.PlaneGeometry(1.9, 1.05, 8, 4);
    geo.rotateX(-Math.PI / 2);
    // (crumpled over the body: higher in the middle, folds)
    const p = geo.attributes.position;
    for (let n = 0; n < p.count; n++) {
      const x = p.getX(n), z = p.getZ(n);
      p.setY(n, 0.05 + 0.16 * Math.max(0, 1 - (x * x) / 0.8 - (z * z) / 0.3) + rand.range(0, 0.035));
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, sceneMaterials().sheet);
    // (along the body: from its hips to its head when the ragdoll gives them)
    const r = b.h.root;
    m.position.set(b.x, 0, b.z);
    m.rotation.y = (b.vh ?? b.heading ?? 0) + Math.PI / 2;
    if (r) { m.position.x = r.position.x; m.position.z = r.position.z; }
    this.game.scene.add(m);
    S.sheet = m;
  }

  // --- The scene, phase by phase.
  step(S, dt) {
    const g = this.game, pl = g.player, v = S.v, [A, B] = S.crew;
    S.T += dt; S.t += dt;
    const dpl = dist(pl.x, pl.z, S.x, S.z);
    if (dpl > 170) { this.dispose(S); return; }
    if (S.phase === 'gone') { if (dpl > 60 || S.T > 120) this.dispose(S); return; }
    // An officer hurt, or a chase on: the police proper take over.
    if (S.phase !== 'drive' && S.phase !== 'leave' && (g.police.wanted > 0 || A.dead || B.dead || A.removed || B.removed || A.rag || B.rag || A.health < A.h0 || B.health < B.h0)) { this.handOver(S); return; }
    if (S.phase === 'drive') {
      if (v.removed || v.dead || !v.ai || v.driver !== A || A.dead) { this.dispose(S); return; }
      if (g.police.wanted > 0) { this.dispose(S); return; }
      const d = dist(v.x, v.z, S.kb.x, S.kb.z);
      if ((v.ai.pathT || 0) <= 0) v.ai.target = S.kb;
      if (noProgress(S, d, dt) && d > 30 && dist(v.x, v.z, pl.x, pl.z) > 45 && !g.traffic.inView(v, d)) rerouteUnit(g, v, S.kb);
      v.ai.cruise = d < 40 ? Math.max(3.5, d * 0.3) : 12;
      if (dist(v.x, v.z, pl.x, pl.z) > 128) v.ai.drive(dt, g);
      if (S.t > 150) { this.dispose(S); return; }
      if (d < 6 + v.speed * 0.5 || (d < 18 && v.speed < 0.6 && S.T > 15)) {
        v.ai.mode = 'stop'; v.ai.departT = 0;
        if (v.speed < 0.6) this.out(S);
      }
      return;
    }
    v.blink = 2;
    // (the blanket goes with the body when the ambulance takes it)
    if (S.sheet && (!S.body || S.body.removed)) { g.scene.remove(S.sheet); S.sheet.geometry.dispose(); S.sheet = null; }
    this.onlookers(S, dt);
    this.tear(S, dt);
    if (S.phase === 'setup' || S.phase === 'hold') this.trespass(S, dt);
    const oa = A.ord, ob = B.ord;
    if (S.phase === 'setup') {
      // B: post after post round the body.
      if (S.placed < POSTS) {
        const o = S.posts[S.placed];
        ob.x = o.x; ob.z = o.z; ob.fx = S.x; ob.fz = S.z;
        if (ob.there) { ob.anim = 'measure'; if ((S.nt += dt) > 1.0) { this.addPost(S, S.placed); S.placed++; S.nt = 0; ob.there = false; } }
        else ob.anim = 'idle';
      } else { ob.anim = 'guard'; }
      // A: to the body, markers, photos, the blanket.
      if (!oa.goal) { oa.goal = 'body'; this.near(S, oa, 0.9); }
      if (oa.there) {
        S.nd += dt;
        if (oa.goal === 'body') { oa.anim = 'measure'; if (S.nd > 6) { oa.goal = 'mark'; S.nd = 0; this.nextMark(S, oa, rand.range(1.2, 2.6)); } }
        else if (oa.goal === 'mark') { oa.anim = 'measure'; if (S.nd > 1.3) { this.addMark(S, oa.x + Math.sin(oa.hd) * 0.4, oa.z + Math.cos(oa.hd) * 0.4); if (oa.bit) { S.marks[S.marks.length - 1].userData.bit = oa.bit; oa.bit = null; } S.nd = 0; if (S.marks.length >= 4) { oa.goal = 'photo'; this.near(S, oa, 1.8); } else this.nextMark(S, oa, rand.range(1.2, 2.8)); } }
        else if (oa.goal === 'photo') { oa.anim = 'photo'; if (((S.nd * 1.4) | 0) !== ((S.nd * 1.4 - dt * 1.4) | 0) && g.audio && g.audio.ctx && dpl < 25) g.audio.tone(2400, 0.03, 0.03, 'square'); if (S.nd > 6) { oa.goal = 'sheet'; S.nd = 0; this.near(S, oa, 0.9); } }
        else if (oa.goal === 'sheet') { oa.anim = 'measure'; if (S.nd > 1.6) { this.addSheet(S); oa.goal = 'guard'; S.nd = 0; } }
      }
      if (oa.goal === 'guard' && S.placed >= POSTS) {
        S.phase = 'hold'; S.T = 0;
        this.guardSpot(S, oa, 0); this.guardSpot(S, ob, Math.PI);
      }
      return;
    }
    if (S.phase === 'hold') {
      // At the tape, facing out; a word now and then to each other.
      oa.anim = S.T % 14 < 3 ? 'talk' : 'guard'; ob.anim = 'guard';
      if (S.T > S.holdFor) { S.phase = 'down'; S.T = 0; S.downK = POSTS - 1; S.nt = 0; }
      return;
    }
    if (S.phase === 'down') {
      // B takes the posts back, A the markers; the blanket goes with the body.
      if (S.downK >= 0) {
        const o = S.posts[S.downK];
        ob.x = o.x; ob.z = o.z; ob.fx = S.x; ob.fz = S.z;
        if (ob.there) { ob.anim = 'measure'; if ((S.nt += dt) > 0.6) { this.takePost(S, S.downK); S.downK--; S.nt = 0; ob.there = false; } }
      }
      if (S.marks.length) {
        const m = S.marks[S.marks.length - 1];
        oa.x = m.position.x - 0.35; oa.z = m.position.z; oa.fx = m.position.x; oa.fz = m.position.z;
        if (oa.there) { oa.anim = 'measure'; if ((S.nd += dt) > 0.8) { const b = m.userData.bit; if (b && !b.gone && !b.fly) g.bits.remove(b); g.scene.remove(m); S.marks.pop(); S.nd = 0; oa.there = false; } }
      }
      if (S.downK < 0 && !S.marks.length) { this.board(S); }
      return;
    }
    if (S.phase === 'leave') {
      if (S.sheet && (!S.body || S.body.removed)) { g.scene.remove(S.sheet); S.sheet = null; }
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (d > 128 && v.ai) v.ai.drive(dt, g);
      if (v.removed || d > 140 || (S.T > 60 && !g.traffic.inView(v, d))) this.dispose(S);
    }
  }

  // A spot by the body, at r metres, on open ground.
  near(S, O, r) {
    const g = this.game;
    for (let k = 0; k < 10; k++) {
      const a = rand() * Math.PI * 2, x = S.x + Math.sin(a) * r, z = S.z + Math.cos(a) * r;
      if (g.grid.blocked(x, z)) continue;
      O.x = x; O.z = z; O.fx = S.x; O.fz = S.z; O.hd = Math.atan2(S.x - x, S.z - z); O.there = false; O.walkT = 0;
      return;
    }
    O.x = S.x + 0.8; O.z = S.z; O.fx = S.x; O.fz = S.z; O.hd = -Math.PI / 2; O.there = false;
  }

  // The next marker: by a spent case nobody has marked yet (one marker for
  // those lying together), else somewhere round the body.
  nextMark(S, O, r) {
    const g = this.game;
    O.bit = null;
    this.near(S, O, r);
    for (const b of g.bits.casesNear(S.x, S.z, R - 0.8)) {
      if (S.marks.some((m) => dist(m.position.x, m.position.z, b.p.x, b.p.z) < 0.4)) continue;
      // (he comes up to it from the side he is on)
      const dx = b.p.x - S.crew[0].x, dz = b.p.z - S.crew[0].z, d = Math.hypot(dx, dz) || 1;
      const x = b.p.x - dx / d * 0.46, z = b.p.z - dz / d * 0.46;
      if (g.grid.blocked(x, z)) continue;
      O.x = x; O.z = z; O.fx = b.p.x; O.fz = b.p.z; O.hd = Math.atan2(dx, dz); O.bit = b;
      return;
    }
  }

  // Inside the tape by a post, facing out.
  guardSpot(S, O, off) {
    const k = Math.round(((off / (Math.PI * 2)) * POSTS)) % POSTS, a = S.posts[k], b = S.posts[(k + 1) % POSTS];
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, dx = mx - S.x, dz = mz - S.z, d = Math.hypot(dx, dz) || 1;
    O.x = mx - dx / d * 0.7; O.z = mz - dz / d * 0.7; O.fx = mx + dx / d * 5; O.fz = mz + dz / d * 5; O.there = false;
  }

  takePost(S, k) {
    const o = S.posts[k];
    if (o.m) { this.game.scene.remove(o.m); o.m = null; }
    for (let i = S.tapes.length - 1; i >= 0; i--) {
      const t = S.tapes[i];
      if (t.a === o || t.b === o) { this.game.scene.remove(t.m); t.m.geometry.dispose(); S.tapes.splice(i, 1); }
    }
  }

  out(S) {
    const g = this.game, v = S.v;
    let side = 1;
    for (const p of S.crew) {
      const q = v.doorPoint(side); side = -side;
      p.inVehicle = null;
      if (!g.grid.blocked(q.x, q.z)) { p.x = q.x; p.z = q.z; }
      p.heading = p.vh = v.heading;
      p.state = 'wander'; p.brain = officerBrain; p.anim = 'idle';
      p.ord = { x: p.x, z: p.z, fx: S.x, fz: S.z, anim: 'idle', there: false };
    }
    v.crew = []; v.driver = null; v.ai = null;
    v.vx = v.vz = 0;
    S.phase = 'setup'; S.T = 0; S.nt = 0; S.nd = 0;
    if (g.speech) g.speech.say(S.crew[0], 'sceneArrive', { cd: 4 });
  }

  board(S) {
    const v = S.v, [A, B] = S.crew, back = { x: v.x, z: v.z };
    for (const p of [A, B]) { p.ord.x = back.x; p.ord.z = back.z; p.ord.anim = 'idle'; }
    if (dist(A.x, A.z, back.x, back.z) < 2.6 && dist(B.x, B.z, back.x, back.z) < 2.6 || S.T > 40) {
      for (const p of [A, B]) { p.brain = null; p.inVehicle = v; p.ord = null; }
      v.crew = [A, B]; v.driver = A;
      v.ai = new Driver(v, { mode: 'cruise', cruise: 10 });
      v.blink = 0;
      S.phase = 'leave'; S.T = 0;
    }
  }

  // Passers-by stop at the tape and look, some filming.
  onlookers(S, dt) {
    const g = this.game;
    if ((S.specT -= dt) > 0) return;
    S.specT = 3;
    let took = 0;
    for (const p of g.peds.list) {
      if (took >= 2) break;
      if (p.dead || p.cop || p.inVehicle || p.persistent || p.brain || p.rag || p.state !== 'wander' || p.sceneSeen) continue;
      const d = Math.abs(p.x - S.x) + Math.abs(p.z - S.z);
      if (d > 30 || d < R + 1.5) continue;
      p.sceneSeen = true;
      if (rand() > 0.4) continue;
      p.releaseActivity();
      if (rand() < 0.4) { p.state = 'film'; p.filmAt = { x: S.x, z: S.z }; p.ring = null; p.timer = rand.range(8, 16); }
      else { p.state = 'watch'; p.faceP = { x: S.x, z: S.z }; p.timer = rand.range(8, 20); }
      p.speed = 0;
      took++;
    }
  }

  // A car through the cordon: the tape snaps.
  tear(S, dt) {
    if ((S.tearT -= dt) > 0 || !S.tapes.length) return;
    S.tearT = 0.2;
    const g = this.game;
    for (const v of g.vehicles) {
      if (v === S.v || v.speed < 1.5 || Math.abs(v.x - S.x) > R + 4 || Math.abs(v.z - S.z) > R + 4) continue;
      for (const t of S.tapes) {
        if (t.torn) continue;
        const ax = t.a.x, az = t.a.z, bx = t.b.x - ax, bz = t.b.z - az, L2 = bx * bx + bz * bz;
        const u = Math.max(0, Math.min(1, ((v.x - ax) * bx + (v.z - az) * bz) / L2));
        if (dist(v.x, v.z, ax + bx * u, az + bz * u) < v.halfW + 0.3) {
          t.torn = true; t.m.visible = false;
          if (v === g.player.vehicle && g.speech) g.speech.say(S.crew[1], 'sceneTorn', { force: true });
        }
      }
    }
  }

  // The player inside the cordon: told to go back, then the police called.
  trespass(S, dt) {
    const g = this.game, pl = g.player;
    if (S.placed < 2 || pl.vehicle || pl.dead) { S.warnT = 0; return; }
    const d = dist(pl.x, pl.z, S.x, S.z);
    if (d > R - 0.4) { S.warnT = Math.max(0, S.warnT - dt); return; }
    const [A, B] = S.crew, cop = dist(A.x, A.z, pl.x, pl.z) < dist(B.x, B.z, pl.x, pl.z) ? A : B;
    if (S.warnT === 0 && g.speech) g.speech.say(cop, 'sceneBack', { force: true });
    S.warnT += dt;
    cop.ord.fx = pl.x; cop.ord.fz = pl.z;
    if (!g.hud.helpLocked) g.hud.help('Scène de crime : sortez du périmètre');
    if (S.warnT > 5) { if (g.speech) g.speech.say(cop, 'sceneArrest', { force: true }); g.police.setWanted(Math.max(1, g.police.wanted), pl.x, pl.z); }
  }

  handOver(S) {
    const g = this.game, Pol = g.police;
    for (const c of S.crew) {
      if (c.removed || c.dead || c.inVehicle) continue;
      c.brain = null; c.persistent = false; c.footCop = false; c.ord = null;
      c.h.gun.visible = true;
      c.state = 'chase'; c.leaving = Pol.wanted === 0;
      if (Pol.cops.indexOf(c) < 0) Pol.cops.push(c);
    }
    S.v.rescue = false;
    // (the cordon stays up until the player is gone)
    S.phase = 'gone'; S.T = 0;
  }

  dispose(S) {
    const g = this.game, v = S.v;
    for (let k = 0; k < POSTS; k++) this.takePost(S, k);
    for (const t of S.tapes) { g.scene.remove(t.m); t.m.geometry.dispose(); }
    for (const m of S.marks) g.scene.remove(m);
    if (S.sheet) { g.scene.remove(S.sheet); S.sheet.geometry.dispose(); }
    for (const p of S.crew) { if (p.removed || g.police.cops.indexOf(p) >= 0) continue; if (p.inVehicle === v || !p.dead) { p.inVehicle = null; p.remove(); } }
    if (!v.removed && v.rescue) g.removeVehicle(v);
    this.s = null;
  }
}
