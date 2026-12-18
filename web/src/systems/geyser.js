// A fire hydrant knocked off its foot: the water main pushes a column of
// water straight up out of the broken barrel, and what is in it is moved by
// it as the water's momentum says.
//
// The column: a barrel of 100 mm open on a main at 4-5 bar throws water up
// at ~14 m/s, some 10 m high (the geysers of the news, « une gerbe de
// plusieurs mètres »), ~110 kg of water a second. At a height h the water
// still goes up at v = sqrt(v0² - 2gh) and carries a momentum flux of
// ṁ·v: ~1,500 N near the ground, enough to lift a man (700 N), less and
// less as it rises and breaks into spray. A body in it takes the share of
// the column it covers, at the speed of the water relative to its own
// (F = ṁ·c·(v - u)²/v): a bin rides up the column and bobs at the height
// where the water just holds its weight, a café chair dances on it, a
// person standing on it is knocked off their feet and thrown up and aside,
// a car parked over it has that corner lifted on its springs while the
// water bursts out from under it. What the column meets first shadows what
// is above it. Off its axis a body is pushed further off (the water slides
// round its underside), so nothing balances there for long.
//
// The water comes down round it and runs over the street: a wet patch that
// spreads (further along the gutter), shiny, the player soaked if he stands
// in the fall. The pressure builds in half a second (a little surge), pulses,
// and holds until the water board shuts the valve upstream (a few minutes);
// the hydrant stands again once the player is far off (debris.js), its
// patch dries.

import * as THREE from 'three';
import { makeRng, clamp } from '../util.js';
import { reliefAt } from '../world/relief.js';
import { GROUND_FX } from '../world/groundDetail.js';
import { WATER_VERT, WATER_FRAG } from './fireHose.js';

const rnd = makeRng(0x6e75e2);
const GRAV = 9.8;
const V0 = 14; // m/s out of the barrel (a column ~10 m high)
const R0 = 0.05; // m: the barrel's mouth
const MDOT = 1000 * Math.PI * R0 * R0 * V0; // kg/s at full pressure (~110)
const SPREAD = 0.035; // m of radius the column gains per metre up
const BREAK = 7; // m: the column breaking into spray loses its push over this
const MOUTH = 0.12; // m: the broken barrel's top over the pavement
const LIFE = 300; // s until the valve upstream is shut (fading out over FADE)
const FADE = 25;
const RISE = 0.5; // s for the pressure to build after the break
const NEAR = 110; // m from the player: forces, drops, sound
const MAX_SHOWN = 4; // columns drawn (and wet patches) at once, the nearest
const CAP = 4800; // drops
const RATE = 640; // drops a second out of a column at full pressure
const PART_R = [0.14, 0.13, 0.1, 0.05, 0.045, 0.05, 0.045, 0.07, 0.055, 0.07, 0.055]; // ragdoll parts (activeRagdoll.js)
const _v = new THREE.Vector3(), _size = new THREE.Vector2();

// The column's core: a tapered sleeve of water streaking upwards.
const CORE_VERT = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const CORE_FRAG = `uniform float uTime; uniform float uLen; uniform vec3 uCol; uniform float uA;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n1(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + vec2(1.0, 1.0)), f.x), f.y); }
  void main(){
    float y = vUv.y;
    float s = n1(vec2(vUv.x * 16.0, y * uLen * 1.6 - uTime * 10.0)) * 0.6 + n1(vec2(vUv.x * 41.0, y * uLen * 4.0 - uTime * 13.0)) * 0.4;
    float face = abs(dot(normalize(vN), normalize(vV)));
    float a = uA * (0.35 + 0.65 * s) * (0.55 + 0.45 * (1.0 - face)) * smoothstep(1.0, 0.45, y) * smoothstep(0.0, 0.04, y);
    if (a < 0.01) discard;
    gl_FragColor = vec4(uCol * (0.88 + 0.22 * s), a);
  }`;

export class Geysers {
  constructor(game) {
    this.game = game;
    this.list = []; // { x, z, it, t, p, top, ... }
    this.pts = null;
    this.ri = 0;
    this.sound = 0;
    this.stats = { started: 0, lifted: 0, people: 0, cars: 0, bikes: 0 };
    this.spill = GROUND_FX.uSpill ? GROUND_FX.uSpill.value : null;
  }

  // The hydrant it (or a point) is broken off: water.
  start(x, z, it = null) {
    const g = this.game;
    if (it && this.list.some((G) => G.it === it && !G.end)) return null;
    const G = {
      x, z, it, t: 0, p: 0, v0: 0, mdot: 0, top: 0, topR: 0, end: false, endT: 0,
      wetR: 0.6, wetK: 1, acc: 0, seen: false, mesh: null, stub: null, ph: rnd() * 6,
      hit: new Map(), // (people knocked: when, so not every frame)
    };
    this.list.push(G);
    this.stats.started++;
    if (g.audio && Math.hypot(x - g.player.x, z - g.player.z) < 60) {
      g.audio.noiseBurst(1.1, 650, 0.38, 0.5);
      g.audio.noiseBurst(0.5, 2400, 0.14, 0.6, 'highpass');
    }
    return G;
  }

  reset() {
    for (const G of this.list) this.drop(G);
    this.list.length = 0;
    if (this.spill) for (const s of this.spill) s.set(0, 0, 0, 0);
    if (this.pts) { this.life.fill(0); this.alpha.fill(0); this.pts.visible = false; }
    this.sound = 0;
    if (this.game.audio && this.game.audio.geyser) this.game.audio.geyser(0);
  }

  drop(G) {
    if (G.mesh) { G.mesh.removeFromParent(); G.mesh.geometry.dispose(); G.mesh = null; }
    if (G.stub) { G.stub.removeFromParent(); G.stub = null; }
  }

  // ---- The water's push -----------------------------------------------
  // At height h over the mouth, on a body of radius ro whose middle is d off
  // the axis, going up at u: the force (N) and the share of the column it
  // covers.
  force(G, h, d, ro, u, out) {
    out.F = 0; out.c = 0;
    const v2 = G.v0 * G.v0 - 2 * GRAV * h;
    if (v2 <= 0.04 || h < -0.3) return out;
    const vj = Math.sqrt(v2), rj = R0 + SPREAD * Math.max(0, h);
    const rr = rj + ro;
    if (d >= rr) return out;
    const c = Math.min(1, (ro * ro) / (rj * rj)) * Math.exp(-(d * d) / (rr * rr * 0.45));
    const w = vj - u;
    out.c = c;
    if (w <= 0) return out;
    out.F = G.mdot * c * (w * w) / vj * Math.exp(-Math.max(0, h) / BREAK);
    return out;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (!this.list.length) {
      if (this.pts && this.pts.visible) this.stepPts(dt);
      if (this.sound > 0) { this.sound = 0; if (g.audio.geyser) g.audio.geyser(0); }
      return;
    }
    const inside = !!g.interior;
    let level = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const G = this.list[i];
      G.t += dt;
      // (the hydrant stood again, debris.js: the water is off)
      if (G.it && !G.it.down && !G.end) { G.end = true; G.endT = 0; }
      // The pressure: a surge as the barrel goes, then it holds, pulsing a
      // little, until the valve upstream is shut.
      let p;
      if (G.end) { G.endT += dt; p = Math.max(0, G.p - dt * 0.8); }
      else if (G.t < RISE) p = (G.t / RISE) * 1.12;
      else if (G.t < RISE + 1) p = 1.12 - 0.12 * (G.t - RISE);
      else p = 1 + 0.035 * Math.sin(G.t * 10.7 + G.ph) + 0.025 * Math.sin(G.t * 3.1 + G.ph * 2);
      if (G.t > LIFE) { p *= clamp(1 - (G.t - LIFE) / FADE, 0, 1); if (G.t > LIFE + FADE) G.end = true; }
      G.p = p;
      G.v0 = V0 * Math.sqrt(Math.max(0, p));
      G.mdot = MDOT * Math.sqrt(Math.max(0, p));
      // The water on the street spreads while it flows, dries once it stops.
      if (p > 0.05) G.wetR = Math.min(12, G.wetR + dt * (1.6 / Math.sqrt(1 + G.wetR)) * p);
      else G.wetK -= dt / 120;
      if (G.end && G.p <= 0 && G.wetK <= 0) { this.drop(G); this.list.splice(i, 1); continue; }
      const d = Math.hypot(G.x - pl.x, G.z - pl.z);
      G.near = !inside && d < NEAR && G.p > 0.02;
      G.top = G.v0 * G.v0 / (2 * GRAV);
      G.topR = 0;
      if (G.near) {
        this.push(G, dt);
        level += G.p * clamp(1 / (1 + (d / 12) * (d / 12)), 0, 1);
      }
    }
    this.draw(dt);
    this.stepPts(dt);
    // The roar of the water (and its hiss where it falls).
    this.sound = level;
    if (g.audio.geyser) g.audio.geyser(Math.min(1, level));
  }

  // What is in the column: pushed, lifted, knocked over.
  push(G, dt) {
    const g = this.game, b = g.bodies, pl = g.player;
    const x = G.x, z = G.z, hTop = G.top;
    const ok = b && b.ready && !b.broken && b.bi;
    const cand = this.cand || (this.cand = []);
    cand.length = 0;
    const R = 1.2 + SPREAD * hTop;
    // Pieces of furniture lying or flying (debris.js), torn wheels and
    // panels (they are pieces too).
    const D = g.debris;
    if (ok && D && D.held) for (const r of D.held) {
      const piece = r.d.piece;
      if (!piece || r.d.held) continue;
      const p = piece.position, dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz > (R + r.r) * (R + r.r) || p.y - r.r > hTop) continue;
      cand.push({ kind: 'piece', r, id: r.id, px: p.x, py: p.y, pz: p.z, ro: Math.max(0.12, r.r * 0.8), h: p.y - r.r * 0.55 - MOUTH });
    }
    // Ragdolls (people knocked down, bodies): each part on its own.
    if (ok) for (const u of b.users) {
      if (!u.rag || !u.ids || Math.abs(u.x - x) > R + 1.2 || Math.abs(u.z - z) > R + 1.2) continue;
      for (let i = 0; i < u.ids.length; i++) {
        const q = b.bi.GetPosition(u.ids[i]), px = q.GetX(), py = q.GetY(), pz = q.GetZ();
        const dx = px - x, dz = pz - z, ro = PART_R[i] || 0.06;
        if (dx * dx + dz * dz > (R + ro) * (R + ro) || py - ro > hTop) continue;
        cand.push({ kind: 'part', u, id: u.ids[i], px, py, pz, ro, h: py - ro - MOUTH });
      }
    }
    // Parked scooters lying, in the engine.
    if (ok && b.dyn) for (const [v, r] of b.dyn.props) {
      if (Math.abs(v.x - x) > R + 1 || Math.abs(v.z - z) > R + 1) continue;
      const q = b.bi.GetPosition(r.id);
      cand.push({ kind: 'prop', r, id: r.id, px: q.GetX(), py: q.GetY(), pz: q.GetZ(), ro: 0.35, h: q.GetY() - 0.3 - MOUTH });
    }
    // Cars over it (their underside).
    for (const v of g.vehicles) {
      if (v.removed || v.isBoat || Math.abs(v.x - x) > v.halfL + 1 || Math.abs(v.z - z) > v.halfL + 1) continue;
      if (!v.contains(x, z, 0.05)) continue;
      const under = (v.y || 0) + (v.def.bike ? 0.35 : v.def.bus ? 0.4 : 0.26);
      cand.push({ kind: 'car', v, px: x, py: under, pz: z, ro: 2, h: under - MOUTH });
    }
    cand.sort((a, c) => a.h - c.h);
    // The column from the bottom up: each takes its share of what is left.
    const f = this.f || (this.f = { F: 0, c: 0 });
    let rem = 1;
    for (const c of cand) {
      if (rem < 0.04) break;
      const dx = c.px - x, dz = c.pz - z, d = Math.hypot(dx, dz);
      let u = 0;
      if (c.id && ok) u = b.bi.GetLinearVelocity(c.id).GetY();
      else if (c.kind === 'car' && c.v.dyn && c.v.dyn.vel) u = c.v.dyn.vel.y || 0;
      this.force(G, c.h, c.kind === 'car' ? 0 : d, c.ro, u, f);
      if (f.c <= 0) continue;
      const F = f.F * rem;
      // (the column stops at the first thing that covers most of it: the
      // water bursts out sideways there)
      if (!G.topR && f.c * rem > 0.35) { G.top = Math.max(0.05, c.h); G.topR = c.kind === 'car' ? 1.2 : Math.max(0.25, c.ro); }
      rem *= 1 - Math.min(0.92, f.c);
      if (F <= 0) continue;
      const J = F * dt;
      if (c.kind === 'car') { this.lift(G, c.v, J, c.py); continue; }
      // The push: up through the bottom of the body where the axis meets
      // it, and off the axis (the water slides round its underside).
      const off = d > 1e-3 ? 0.28 : 0, ux = d > 1e-3 ? dx / d : 0, uz = d > 1e-3 ? dz / d : 0;
      const k = Math.min(1, c.ro / Math.max(d, 1e-3));
      b.tmpV.Set(ux * J * off, J, uz * J * off);
      b.tmpR.Set(x + dx * (1 - k), c.h + MOUTH, z + dz * (1 - k));
      b.bi.AddImpulse(c.id, b.tmpV, b.tmpR);
      b.bi.ActivateBody(c.id);
      if (c.kind === 'piece') { D.awake.add(c.r); if (c.py > 1.5 && !c.r.geyser) { c.r.geyser = true; this.stats.lifted++; } }
      else if (c.kind === 'part' && c.u.asleep !== undefined) { c.u.asleep = false; c.u.still = 0; }
    }
    // People standing on it: off their feet (the jet hits the legs, the body
    // tips over it and goes up and aside); a two-wheeler ridden over it goes
    // down. Not through a car or what already covers the column below the
    // knees.
    if (G.p > 0.3 && G.top > 0.6) {
      const rj = R0 + SPREAD * 0.6;
      const knock = (o, isPl) => {
        const t = G.hit.get(o);
        if (t !== undefined && g.time - t < 1.6) return;
        const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz);
        if (d > rj + 0.26) return;
        G.hit.set(o, g.time);
        const a = d > 0.02 ? Math.atan2(dx, dz) : rnd() * Math.PI * 2;
        const out = 1.3 + rnd() * 1.1, up = (2.2 + rnd() * 1.2) * Math.min(1.1, G.p);
        const v = { x: Math.sin(a) * out, y: up, z: Math.cos(a) * out };
        if (isPl) {
          if (pl.knockDown(v, 2.5 + rnd() * 1.5)) { pl.hurt && pl.hurt(2); this.stats.people++; }
        } else {
          o.fly = { vx: v.x, vy: v.y, vz: v.z, spin: 2 + rnd() * 2 };
          o.flyBy = null;
          if (o.state !== undefined && !o.dead) { o.state = 'flee'; o.threat = { x, z }; o.timer = 4 + rnd() * 3; }
          if (g.audio && g.audio.vocal && rnd() < 0.7) g.audio.vocal('scream', o.outfit && o.outfit.female, o.x, o.z, 0.7, o);
          this.stats.people++;
        }
      };
      if (!pl.vehicle && !pl.dead && !pl.rag && !pl.swim && !pl.climb && !pl.sky && (pl.y || 0) < 0.5) knock(pl, true);
      for (const q of g.peds.list) {
        if (q.removed || q.inVehicle || q.dead || q.rag || q.fly || q.persistent || q.ally || q === pl) continue;
        if (Math.abs(q.x - x) > 1 || Math.abs(q.z - z) > 1) continue;
        knock(q, false);
      }
      for (const v of g.vehicles) {
        if (!v.def.bike || v.isBoat || v.removed || !v.driver || v.speed < 2.5 || v.lowside || v.spilled > g.time - 3) continue;
        if (Math.abs(v.x - x) > 2 || Math.abs(v.z - z) > 2 || !v.contains(x, z, 0.12)) continue;
        if (G.hit.has(v) && g.time - G.hit.get(v) < 3) continue;
        G.hit.set(v, g.time);
        v.lowside = (Math.sin(v.heading) * (z - v.z) - Math.cos(v.heading) * (x - v.x)) > 0 ? 1 : -1;
        this.stats.bikes++;
      }
    }
    // Soaked: the player standing where it comes down.
    if (!pl.vehicle && pl.stains) {
      const d = Math.hypot(pl.x - x, pl.z - z), reach = 0.6 + G.top * 0.28;
      if (d < reach) pl.stains.wet = Math.min(1, pl.stains.wet + dt * 0.35 * G.p);
    }
  }

  // A car over the column: that end lifted on its springs (the engine's
  // car), or the body heaving (a car the game moves).
  lift(G, v, J, y) {
    const g = this.game, b = g.bodies;
    if (!v.hitByGeyser) { v.hitByGeyser = true; this.stats.cars++; }
    if (v.dyn && b && b.dyn && b.dyn.push(v, 0, J, 0, G.x, y, G.z)) return;
    const m = (v.dyn && v.dyn.mass) || 1300 * (v.def.van ? 1.6 : v.def.bus ? 8 : 1);
    const c = Math.cos(v.heading), s = Math.sin(v.heading), dx = G.x - v.x, dz = G.z - v.z;
    const lz = dx * s + dz * c, lx = dx * c - dz * s;
    const a = J / m;
    if (v.heaveV !== undefined) {
      v.heaveV += a * 0.6;
      v.pitchV -= a * (lz / Math.max(1, v.halfL)) * 1.6;
      v.rollV += a * (lx / Math.max(0.6, v.halfW)) * 1.6;
    }
  }

  // ---- What is seen ------------------------------------------------------
  draw(dt) {
    const g = this.game, pl = g.player;
    // The nearest columns get a core and a stub; the nearest wet patches
    // go to the ground's shader.
    const shown = this.shown || (this.shown = []);
    shown.length = 0;
    for (const G of this.list) shown.push(G);
    shown.sort((a, c) => Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(c.x - pl.x, c.z - pl.z));
    const night = clamp((g.sky.night - 0.2) / 0.7, 0, 1);
    for (let i = 0; i < shown.length; i++) {
      const G = shown[i];
      const on = i < MAX_SHOWN && !g.interior && Math.hypot(G.x - pl.x, G.z - pl.z) < 260;
      if (on && !G.stub && !(G.it && !G.it.down)) G.stub = this.makeStub(G);
      if (G.stub) G.stub.visible = on && !(G.it && !G.it.down);
      const col = on && G.p > 0.02;
      if (col && !G.mesh) G.mesh = this.makeCore(G);
      if (G.mesh) {
        G.mesh.visible = col;
        if (col) {
          const H = Math.max(0.05, Math.min(G.top, G.v0 * G.v0 / (2 * GRAV)));
          G.mesh.scale.set(1, H, 1);
          const u = G.mesh.material.uniforms;
          u.uTime.value = g.time; u.uLen.value = H; u.uA.value = 0.62 * Math.min(1, G.p * 1.4);
          u.uCol.value.setRGB(0.86 - 0.66 * night, 0.9 - 0.68 * night, 0.95 - 0.7 * night);
        }
      }
      if (this.spill && i < 4) this.spill[i].set(G.x, G.z, G.wetR, clamp(G.wetK, 0, 1));
    }
    if (this.spill) for (let i = shown.length; i < 4; i++) this.spill[i].set(0, 0, 0, 0);
    // Drops: out of the mouth, up the column, down round it.
    for (const G of this.list) {
      if (!G.near || G.p <= 0.02) continue;
      const d = Math.hypot(G.x - pl.x, G.z - pl.z);
      const rate = RATE * Math.min(1, G.p) * (d < 50 ? 1 : 0.5);
      G.acc += dt * rate;
      this.ensurePts();
      const y0 = MOUTH, top = G.top;
      const w = g.weather, wa = w ? w.windA || 0 : 0, ws = w && w.state === 'orage' ? 1.8 : 0.6;
      for (; G.acc >= 1; G.acc--) {
        const a = rnd() * Math.PI * 2, s = 0.08 + rnd() * rnd() * 1.1;
        const vy = G.v0 * (0.88 + rnd() * 0.12);
        this.emit(G.x + Math.sin(a) * 0.03, y0 + rnd() * 0.1, G.z + Math.cos(a) * 0.03,
          Math.sin(a) * s + Math.cos(wa) * ws * 0.3, vy, Math.cos(a) * s + Math.sin(wa) * ws * 0.3, 3.4, 0.1, 0, G, top);
      }
    }
  }

  makeCore(G) {
    const H1 = 1, r0 = R0 * 1.3, r1 = R0 + SPREAD * (V0 * V0 / (2 * GRAV));
    const geo = new THREE.CylinderGeometry(r1, r0, H1, 14, 6, true);
    geo.translate(0, H1 / 2, 0);
    // (radius at a height scales with the column's real height: set per frame
    // through the y scale, the top radius stays a fair guess)
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uLen: { value: 10 }, uCol: { value: new THREE.Color(0.86, 0.9, 0.95) }, uA: { value: 0.6 } },
      vertexShader: CORE_VERT, fragmentShader: CORE_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(G.x, MOUTH + reliefAt(G.x, G.z), G.z);
    m.renderOrder = 4;
    m.userData.noBatch = true; m.userData.noAO = true; m.userData.noOcclude = true;
    m.castShadow = false; m.receiveShadow = false;
    m.frustumCulled = false;
    this.game.scene.add(m);
    return m;
  }

  // The broken barrel left in the pavement.
  makeStub(G) {
    if (!this.stubMat) {
      this.stubMat = new THREE.MeshStandardMaterial({ color: 0x8a1814, roughness: 0.55, metalness: 0.35 });
      this.stubGeo = new THREE.CylinderGeometry(0.1, 0.12, MOUTH, 12, 1, true);
      this.stubGeo.translate(0, MOUTH / 2, 0);
      this.flangeGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.03, 12);
      this.flangeGeo.translate(0, 0.015, 0);
      this.boreMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9, side: THREE.BackSide });
    }
    const gr = new THREE.Group();
    const a = new THREE.Mesh(this.stubGeo, this.stubMat), f = new THREE.Mesh(this.flangeGeo, this.stubMat), bore = new THREE.Mesh(this.stubGeo, this.boreMat);
    bore.scale.set(0.82, 0.99, 0.82);
    gr.add(a, f, bore);
    gr.position.set(G.x, reliefAt(G.x, G.z), G.z);
    gr.traverse((o) => { o.userData.noBatch = true; });
    this.game.scene.add(gr);
    return gr;
  }

  ensurePts() {
    if (this.pts) return;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(CAP * 3);
    this.vel = new Float32Array(CAP * 3);
    this.life = new Float32Array(CAP);
    this.max = new Float32Array(CAP);
    this.alpha = new Float32Array(CAP);
    this.size = new Float32Array(CAP);
    this.kind = new Uint8Array(CAP);
    this.wy = new Float32Array(CAP);
    this.cap = new Float32Array(CAP * 3); // (where the column was stopped for it: height, axis x, z)
    this.capR = new Float32Array(CAP);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aS', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 900 }, uCol: { value: new THREE.Color(0.84, 0.88, 0.93) } },
      vertexShader: WATER_VERT, fragmentShader: WATER_FRAG,
      transparent: true, depthWrite: false, fog: false,
    });
    const p = new THREE.Points(geo, mat);
    p.frustumCulled = false;
    p.renderOrder = 4;
    p.userData.noBatch = true; p.userData.noAO = true; p.userData.noOcclude = true;
    p.onBeforeRender = (r, s, cam) => {
      const t = r.getRenderTarget();
      const h = t ? t.height : r.getDrawingBufferSize(_size).y;
      mat.uniforms.uScale.value = h / (2 * Math.tan(((cam.fov || 50) * Math.PI) / 360));
    };
    p.visible = false;
    this.ptsMat = mat;
    this.pts = p;
    this.game.scene.add(p);
  }

  // kind 0: water going up the column then falling; 1: spray off where it
  // lands or bursts out (under a car, off a body in it).
  emit(x, y, z, vx, vy, vz, life, size, kind, G = null, top = 99) {
    const i = this.ri; this.ri = (this.ri + 1) % CAP;
    this.pos[i * 3] = x; this.pos[i * 3 + 2] = z;
    this.wy[i] = y; this.pos[i * 3 + 1] = y;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.max[i] = life; this.size[i] = size; this.kind[i] = kind;
    this.cap[i * 3] = top; this.cap[i * 3 + 1] = G ? G.x : x; this.cap[i * 3 + 2] = G ? G.z : z;
    this.capR[i] = G ? G.topR : 0;
  }

  stepPts(dt) {
    if (!this.pts) return;
    const g = this.game;
    const P = this.pos, V = this.vel, L = this.life, A = this.alpha, S = this.size, W = this.wy, C = this.cap;
    let alive = 0, splashes = 0;
    const kd0 = Math.exp(-0.12 * dt), kd1 = Math.exp(-2.2 * dt);
    for (let i = 0; i < CAP; i++) {
      if (L[i] <= 0) { if (A[i]) A[i] = 0; continue; }
      L[i] -= dt;
      if (L[i] <= 0) { A[i] = 0; continue; }
      alive++;
      const j = i * 3, k = L[i] / this.max[i], age = this.max[i] - L[i];
      if (this.kind[i] === 0) {
        V[j + 1] -= GRAV * dt;
        V[j] *= kd0; V[j + 1] *= kd0; V[j + 2] *= kd0;
        let x = P[j] + V[j] * dt, z = P[j + 2] + V[j + 2] * dt, y = W[i] + V[j + 1] * dt;
        // Stopped by what covers the column (a car, a body): out sideways.
        if (V[j + 1] > 0 && y > C[j] && C[j] < 20) {
          const R = this.capR[i];
          const a = rnd() * Math.PI * 2, sp = 2 + rnd() * 4.5 * Math.min(1, V[j + 1] / 8);
          x = C[j + 1] + Math.sin(a) * R * 0.6; z = C[j + 2] + Math.cos(a) * R * 0.6; y = C[j];
          V[j] = Math.sin(a) * sp; V[j + 2] = Math.cos(a) * sp; V[j + 1] = rnd() * 1.6;
          C[j] = 99;
        }
        // Up a rope, breaking into spray at the top, falling as rain round it.
        S[i] = Math.min(0.3, 0.06 + age * 0.12);
        A[i] = (V[j + 1] > 0 ? 0.5 : 0.3) * Math.min(1, k * 4);
        if (y < 0.03) {
          L[i] = 0; A[i] = 0;
          if (splashes < 10 && rnd() < 0.12) {
            splashes++;
            for (let s = 0; s < 2; s++) {
              const a = rnd() * Math.PI * 2, sp = 0.6 + rnd() * 1.8;
              this.emit(x, 0.04, z, Math.sin(a) * sp, 0.8 + rnd() * 1.8, Math.cos(a) * sp, 0.4 + rnd() * 0.4, 0.12 + rnd() * 0.12, 1);
            }
          }
          continue;
        }
        P[j] = x; P[j + 2] = z; W[i] = y;
      } else {
        V[j + 1] -= GRAV * 0.4 * dt;
        V[j] *= kd1; V[j + 1] *= kd1; V[j + 2] *= kd1;
        P[j] += V[j] * dt; P[j + 2] += V[j + 2] * dt;
        W[i] = Math.max(0.03, W[i] + V[j + 1] * dt);
        S[i] += dt * 0.8;
        A[i] = 0.24 * k;
      }
      P[j + 1] = W[i] + reliefAt(P[j], P[j + 2]);
    }
    const geo = this.pts.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aA.needsUpdate = true;
    geo.attributes.aS.needsUpdate = true;
    this.pts.visible = alive > 0 && !g.interior;
    const night = clamp((g.sky.night - 0.2) / 0.7, 0, 1);
    this.ptsMat.uniforms.uCol.value.setRGB(0.84 - 0.64 * night, 0.88 - 0.66 * night, 0.93 - 0.7 * night);
  }
}
