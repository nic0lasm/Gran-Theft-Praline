// The tram line T1 on the Rhône's left bank, as OpenStreetMap has it
// (tramT1.json, tools/city/web_tram.py): its two one-way tracks along rue
// Servient and down the cours de la Liberté, the stations Liberté and
// Guillotière - Gabriel Péri (Saxe-Préfecture just past the zone's edge).
//
// - tramTracks(): each track smoothed (centripetal Catmull-Rom through the
//   OSM nodes) and sampled every metre: x, z, heading, the stations' places
//   along it, the platforms on its outer side, its crossings with the roads.
// - planTram(world): on the grid before its fields are worked out (finishGrid):
//   the platforms are pavement (some stand where the survey has the road),
//   the poles of the overhead line are posts.
// - buildTramLine(world): the grooved rails set in their concrete bed, the
//   contact wires, the poles and their arms, the platforms with their
//   shelter, the station's name, the ticket machine.

import * as THREE from 'three';
import DATA from './tramT1.json';
import { T } from './grid.js';
import { ZONE } from './zone.js';
import { Parts } from '../render/parts.js';
import { makeRng } from '../util.js';

export const TRAM_LINE = DATA.line;
export const GAUGE = 1.435; // (standard gauge, rail centre to rail centre about 1.5 m)
export const WIRE_Y = 5.9; // the contact wire over the rails
const PLAT0 = 1.36, PLAT1 = 3.7; // a platform's band, out from its track's centre
const PLAT_HALF = 19; // half its length (a Citadis 302 is 32.4 m)
const POLE_OFF = 3.9, POLE_EVERY = 32;

// The zone with a margin (where the line is drawn at all).
function inZone(x, z, m = 0) { return x >= ZONE.minX - m && x <= ZONE.maxX + m && z >= ZONE.minZ - m && z <= ZONE.maxZ + m; }

// Centripetal Catmull-Rom between p1 and p2 at u (0..1).
function cr(p0, p1, p2, p3, u) {
  const d = (a, b) => Math.max(1e-3, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const L = (a, b, ta, tb) => [((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta), ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta)];
  const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
  return L(B1, B2, t1, t2);
}

let TRACKS = null;
export function tramTracks() {
  if (TRACKS) return TRACKS;
  TRACKS = DATA.tracks.map((t) => {
    const P = t.pts, n = P.length, dense = [];
    for (let i = 0; i + 1 < n; i++) {
      // (an end point repeated: the curve leaves straight)
      const p0 = i > 0 ? P[i - 1] : [2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]];
      const p3 = i + 2 < n ? P[i + 2] : [2 * P[n - 1][0] - P[n - 2][0], 2 * P[n - 1][1] - P[n - 2][1]];
      const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]), k = Math.max(1, Math.ceil(L / 0.5));
      for (let j = 0; j < k; j++) dense.push(cr(p0, P[i], P[i + 1], p3, j / k));
    }
    dense.push(P[n - 1]);
    // Every metre along it.
    const X = [], Z = [];
    let acc = 0, next = 0;
    X.push(dense[0][0]); Z.push(dense[0][1]);
    for (let i = 1; i < dense.length; i++) {
      const [ax, az] = dense[i - 1], [bx, bz] = dense[i], l = Math.hypot(bx - ax, bz - az);
      while (acc + l >= next + 1) {
        next += 1;
        const f = (next - acc) / l;
        X.push(ax + (bx - ax) * f); Z.push(az + (bz - az) * f);
      }
      acc += l;
    }
    const N = X.length, H = new Float32Array(N), C = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
      H[i] = Math.atan2(X[b] - X[a], Z[b] - Z[a]);
    }
    // Curvature (rad/m over ±4 m): the speed it can take there.
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 4), b = Math.min(N - 1, i + 4);
      let d = H[b] - H[a];
      d = Math.atan2(Math.sin(d), Math.cos(d));
      C[i] = Math.abs(d) / Math.max(1, b - a);
    }
    const nearestS = (x, z) => { let bi = 0, bd = Infinity; for (let i = 0; i < N; i++) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } } return bi; };
    const stops = t.stops.map((s) => ({ name: s.name, s: nearestS(P[s.i][0], P[s.i][1]) }));
    return { dir: t.dir, to: t.to, X: Float32Array.from(X), Z: Float32Array.from(Z), H, C, len: N - 1, stops, nearestS };
  });
  // The other track beside each: which side is out (away from it).
  for (const tr of TRACKS) {
    const o = TRACKS.find((u) => u !== tr);
    tr.outSide = (s) => {
      const i = Math.max(0, Math.min(tr.len, Math.round(s)));
      const j = o.nearestS(tr.X[i], tr.Z[i]);
      const rx = Math.cos(tr.H[i]), rz = -Math.sin(tr.H[i]); // (right of the way)
      return (o.X[j] - tr.X[i]) * rx + (o.Z[j] - tr.Z[i]) * rz > 0 ? -1 : 1;
    };
    for (const st of tr.stops) {
      st.side = tr.outSide(st.s);
      st.inZone = inZone(tr.X[st.s], tr.Z[st.s], 12);
    }
  }
  return TRACKS;
}

// A point along a track at s (metres from its start): x, z, heading.
export function trackAt(tr, s, out = {}) {
  const i = Math.max(0, Math.min(tr.len - 1, Math.floor(s))), f = Math.max(0, Math.min(1, s - i));
  out.x = tr.X[i] + (tr.X[i + 1] - tr.X[i]) * f;
  out.z = tr.Z[i] + (tr.Z[i + 1] - tr.Z[i]) * f;
  let d = tr.H[i + 1] - tr.H[i];
  d = Math.atan2(Math.sin(d), Math.cos(d));
  out.h = tr.H[i] + d * f;
  return out;
}

// The point at lateral offset off (right of the way positive) at s.
function sideAt(tr, s, off, out = {}) {
  trackAt(tr, s, out);
  out.x += Math.cos(out.h) * off; out.z -= Math.sin(out.h) * off;
  return out;
}

// The crossings: where a street crosses the rails (the survey keeps the
// rails' strip out of the carriageway, so: carriageway on both sides of it,
// 4 to 9 m out), s0..s1 along the track, its middle.
function findCrossings(world, tr) {
  const g = world.grid, list = [];
  let s0 = -1;
  const roadAt = (s, side) => {
    const h = tr.H[s], rx = Math.cos(h) * side, rz = -Math.sin(h) * side;
    for (let o = 4; o <= 9; o++) if (g.type(tr.X[s] + rx * o, tr.Z[s] + rz * o) === T.ROAD) return true;
    return false;
  };
  for (let s = 0; s <= tr.len + 1; s++) {
    const cross = s <= tr.len && inZone(tr.X[s], tr.Z[s], -1) && roadAt(s, 1) && roadAt(s, -1);
    if (cross && s0 < 0) s0 = s;
    else if (!cross && s0 >= 0) {
      if (s - s0 >= 3) { const m = (s0 + s) >> 1; list.push({ s0, s1: s, x: tr.X[m], z: tr.Z[m], h: tr.H[m], half: (s - s0) / 2 }); }
      s0 = -1;
    }
  }
  return list;
}

// A pole's cell: pavement all round (no carriageway, no wall, no post).
function clearAround(g, x, z) {
  for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
    const t = g.type(x + ox, z + oz);
    if (t === T.ROAD || t === T.BUILD || t === T.WATER || t === T.OBST) return false;
  }
  return true;
}

// Before the grid's fields: platforms are pavement, poles are posts.
export function planTram(world) {
  const g = world.grid, tracks = tramTracks();
  const plan = { platforms: [], poles: [] };
  const p = {};
  for (const tr of tracks) {
    for (const st of tr.stops) {
      if (!inZone(tr.X[st.s], tr.Z[st.s], 60)) continue;
      const pl = { tr, st, s0: Math.max(0, st.s - PLAT_HALF), s1: Math.min(tr.len, st.s + PLAT_HALF), side: st.side };
      plan.platforms.push(pl);
      for (let s = pl.s0; s <= pl.s1; s += 0.5) {
        for (let o = PLAT0; o <= PLAT1; o += 0.5) {
          sideAt(tr, s, o * pl.side, p);
          if (!inZone(p.x, p.z, -2)) continue;
          const ix = g.ix(p.x), iz = g.iz(p.z), t = g.typeI(ix, iz);
          if (t === T.ROAD) g.set(ix, iz, T.OPEN);
        }
      }
    }
  }
  // The poles: every 32 m along the southbound track, on whichever side
  // is pavement (out from the outer track), the arm over both.
  const S = tracks.find((t) => t.dir === 'S') || tracks[0], N = tracks.find((t) => t !== S);
  for (let s = 12; s < S.len; s += POLE_EVERY) {
    trackAt(S, s, p);
    if (!inZone(p.x, p.z, -3)) continue;
    // (not on a platform: the poles stand at its ends there)
    if (plan.platforms.some((pl) => pl.tr === S && s > pl.s0 - 2 && s < pl.s1 + 2)) continue;
    const out = S.outSide(s);
    const cands = [];
    sideAt(S, s, out * POLE_OFF, p); cands.push({ x: p.x, z: p.z });
    const jn = N.nearestS(p.x, p.z);
    const so = N.outSide(jn);
    sideAt(N, jn, so * POLE_OFF, p); cands.push({ x: p.x, z: p.z });
    for (const c of cands) {
      const t = g.type(c.x, c.z);
      if ((t === T.OPEN || t === T.GRASS || t === T.PLAZA) && clearAround(g, c.x, c.z)) {
        g.set(g.ix(c.x), g.iz(c.z), T.OBST);
        // The arm reaches over both tracks to 0.7 m past the far one.
        const a = trackAt(S, s), b = trackAt(N, jn);
        const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, dx = mx - c.x, dz = mz - c.z, dl = Math.hypot(dx, dz) || 1;
        const reach = dl + Math.hypot(a.x - b.x, a.z - b.z) / 2 + 0.7;
        plan.poles.push({ x: c.x, z: c.z, ux: dx / dl, uz: dz / dl, reach });
        break;
      }
    }
  }
  world.tramPlan = plan;
  return plan;
}

// ---- What is drawn ---------------------------------------------------------

export const TRAM_KIT_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05 });
export const RAIL_MAT = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.3, metalness: 0.92 });
export const BED_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
export const WIRE_MAT = new THREE.LineBasicMaterial({ color: 0x1c1e20 });
export const SHELTER_GLASS = new THREE.MeshStandardMaterial({ color: 0x9fb4bf, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false });
let SIGN_MAT = null;

// The station's names on one canvas: a TCL tram sign (line badge, name).
function signMaterial(names) {
  if (SIGN_MAT) return SIGN_MAT;
  const W = 512, Hh = 96, c = document.createElement('canvas');
  c.width = W; c.height = Hh * Math.max(1, names.length);
  const x = c.getContext('2d');
  names.forEach((n, i) => {
    const y = i * Hh;
    x.fillStyle = '#1d2733'; x.fillRect(0, y, W, Hh);
    x.fillStyle = '#e2001a'; x.fillRect(0, y + Hh - 10, W, 10);
    // (the line's badge: a round with its number)
    x.fillStyle = '#7a2a8c'; x.beginPath(); x.arc(52, y + 43, 32, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#fff'; x.font = 'bold 34px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(TRAM_LINE, 52, y + 44);
    x.textAlign = 'left'; x.font = `bold ${n.length > 18 ? 30 : 40}px Arial, sans-serif`;
    x.fillText(n, 100, y + 44);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  SIGN_MAT = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
  SIGN_MAT.userData.rows = names;
  return SIGN_MAT;
}

export function buildTramLine(world) {
  const tracks = tramTracks(), plan = world.tramPlan || planTram(world);
  const group = new THREE.Group();
  group.name = 'tramLine';
  const R = makeRng(4417);
  // Rails and their bed: ribbons along each track, metre by metre.
  const rp = [], rn = [], bp = [], bn = [], bc = [];
  const ribbon = (P, Nn, x0, z0, x1, z1, x2, z2, x3, z3, y) => {
    P.push(x0, y, z0, x1, y, z1, x2, y, z2, x0, y, z0, x2, y, z2, x3, y, z3);
    for (let k = 0; k < 6; k++) Nn.push(0, 1, 0);
  };
  const colr = (r, g, b) => { for (let k = 0; k < 6; k++) bc.push(r, g, b); };
  const a = {}, b = {};
  for (const tr of tracks) {
    for (let s = 0; s < tr.len; s++) {
      trackAt(tr, s, a); trackAt(tr, s + 1, b);
      if (!inZone(a.x, a.z, 90)) continue;
      const arx = Math.cos(a.h), arz = -Math.sin(a.h), brx = Math.cos(b.h), brz = -Math.sin(b.h);
      const band = (o0, o1, y, col, P = bp, Nn = bn) => {
        ribbon(P, Nn, a.x + arx * o0, a.z + arz * o0, b.x + brx * o0, b.z + brz * o0, b.x + brx * o1, b.z + brz * o1, a.x + arx * o1, a.z + arz * o1, y);
        if (col) colr(...col);
      };
      // (the concrete bed, a little patchy; the grooves dark)
      const k = 0.92 + R() * 0.08;
      band(-1.3, 1.3, 0.008, [0.33 * k, 0.325 * k, 0.315 * k]);
      for (const sgn of [-1, 1]) {
        const o = sgn * GAUGE / 2 + sgn * 0.035;
        band(o - 0.03 * sgn - 0.04 * sgn, o - 0.03 * sgn, 0.012, [0.05, 0.05, 0.05]);
        band(o - 0.033, o + 0.033, 0.016, null, rp, rn);
      }
    }
  }
  const geo = (P, Nn, C) => {
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    gg.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    if (C) gg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    gg.computeBoundingSphere();
    return gg;
  };
  const bed = new THREE.Mesh(geo(bp, bn, bc), BED_MAT);
  bed.receiveShadow = true;
  const rails = new THREE.Mesh(geo(rp, rn), RAIL_MAT);
  rails.receiveShadow = true;
  group.add(bed, rails);

  // The contact wires, staggered ±0.2 m from pole to pole (wears the
  // pantograph's strip evenly), and the wire ends at the zone's edge.
  const wp = [];
  for (const tr of tracks) {
    let prev = null;
    for (let s = 0; s <= tr.len; s += 8) {
      trackAt(tr, s, a);
      if (!inZone(a.x, a.z, 60)) { prev = null; continue; }
      const st = Math.sin((s / POLE_EVERY) * Math.PI) * 0.2;
      const x = a.x + Math.cos(a.h) * st, z = a.z - Math.sin(a.h) * st;
      if (prev) wp.push(prev[0], WIRE_Y, prev[1], x, WIRE_Y, z);
      prev = [x, z];
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  group.add(new THREE.LineSegments(wg, WIRE_MAT));

  // Poles, arms, platforms, shelters, machines: one vertex-coloured mesh.
  const P = new Parts(R);
  const POLE = 0x6d7278, DARK = 0x2a2d31;
  for (const pole of plan.poles) {
    const ry = Math.atan2(pole.ux, pole.uz);
    P.add('cyl', pole.x, 3.4, pole.z, 0.12, 6.8, 0.12, POLE, 0, 0, 0, 0.02);
    P.add('cyl', pole.x, 0.25, pole.z, 0.19, 0.5, 0.19, POLE, 0, 0, 0, 0.02);
    // (the arm, a tie over it, the drop to the wire over each track)
    const L = pole.reach;
    P.add('box', pole.x + pole.ux * L / 2, 6.25, pole.z + pole.uz * L / 2, 0.07, 0.09, L, POLE, 0, ry, 0, 0.02);
    P.add('box', pole.x + pole.ux * L * 0.3, 6.55, pole.z + pole.uz * L * 0.3, 0.03, 0.03, L * 0.6, POLE, 0, ry, 0, 0.02); // (the upper tie)
    P.add('box', pole.x + pole.ux * L * 0.6, 6.4, pole.z + pole.uz * L * 0.6, 0.03, 0.3, 0.03, POLE, 0, 0, 0, 0.02);
    for (const tr of tracks) {
      const j = tr.nearestS(pole.x + pole.ux * L * 0.6, pole.z + pole.uz * L * 0.6);
      const x = tr.X[j], z = tr.Z[j];
      P.add('box', x, (6.25 + WIRE_Y) / 2, z, 0.025, 6.25 - WIRE_Y, 0.025, DARK, 0, 0, 0, 0);
      P.add('cyl', x, 6.15, z, 0.05, 0.16, 0.05, 0x8a7a5a, 0, 0, 0, 0); // (insulator)
    }
  }
  const machines = [];
  for (const pl of plan.platforms) {
    const { tr, st, side } = pl;
    // The slab, the white edge stone, the bumpy warning strip.
    for (let s = pl.s0; s < pl.s1; s += 2) {
      trackAt(tr, s + 1, a);
      const rx = Math.cos(a.h) * side, rz = -Math.sin(a.h) * side, ry = a.h;
      const at = (o) => ({ x: a.x + rx * o, z: a.z + rz * o });
      let c = at((PLAT0 + PLAT1) / 2);
      P.add('box', c.x, 0.012, c.z, PLAT1 - PLAT0, 0.04, 2.02, 0x9e9a92, 0, ry, 0, 0.03);
      c = at(PLAT0 + 0.15);
      P.add('box', c.x, 0.02, c.z, 0.3, 0.045, 2.02, 0xd9d6cf, 0, ry, 0, 0.02);
      c = at(PLAT0 + 0.62);
      P.add('box', c.x, 0.018, c.z, 0.42, 0.042, 2.02, 0xe4e1d8, 0, ry, 0, 0.02);
    }
    // The shelter: two posts, a glass roof, a glass back, a bench, at the
    // platform's middle, on its back half.
    trackAt(tr, st.s + 4, a);
    const rx = Math.cos(a.h) * side, rz = -Math.sin(a.h) * side, ry = a.h;
    const off = PLAT1 - 0.55, cx = a.x + rx * off, cz = a.z + rz * off;
    const along = (d) => ({ x: Math.sin(a.h) * d, z: Math.cos(a.h) * d });
    for (const d of [-2.3, 2.3]) { const v = along(d); P.add('box', cx + v.x, 1.25, cz + v.z, 0.08, 2.5, 0.08, 0x3b3f45, 0, ry, 0, 0.02); }
    P.add('box', cx - rx * 0.25, 2.52, cz - rz * 0.25, 1.4, 0.06, 4.9, 0x3b3f45, 0, ry, 0, 0.02);
    P.add('box', cx + rx * 0.05, 0.47, cz + rz * 0.05, 0.42, 0.06, 3.6, 0x5a6068, 0, ry, 0, 0.02);
    P.add('box', cx + rx * 0.2, 0.25, cz + rz * 0.2, 0.06, 0.45, 3.4, 0x3b3f45, 0, ry, 0, 0.02);
    // (glass: back wall and roof, separately below)
    pl.shelter = { x: cx, z: cz, ry, rx, rz };
    // The ticket machine (distributeur automatique) and a totem with the
    // name, towards the platform's ends.
    const mv = along(-9);
    const mx = a.x + rx * (PLAT1 - 0.45) + mv.x, mz = a.z + rz * (PLAT1 - 0.45) + mv.z;
    P.add('box', mx, 0.85, mz, 0.5, 1.7, 0.62, 0x4a4f57, 0, ry, 0, 0.02);
    P.add('box', mx - rx * 0.26, 1.25, mz - rz * 0.26, 0.03, 0.3, 0.38, 0x203040, 0, ry, 0, 0); // screen
    P.add('box', mx - rx * 0.26, 1.72, mz - rz * 0.26, 0.03, 0.12, 0.62, 0xe2001a, 0, ry, 0, 0); // band
    machines.push({ x: mx - rx * 0.8, z: mz - rz * 0.8, mx, mz, name: st.name });
    const tv = along(12);
    pl.totem = { x: a.x + rx * (PLAT1 - 0.4) + tv.x, z: a.z + rz * (PLAT1 - 0.4) + tv.z, ry };
    P.add('box', pl.totem.x, 1.35, pl.totem.z, 0.12, 2.7, 0.12, 0x3b3f45, 0, ry, 0, 0.02);
  }
  const kit = new THREE.Mesh(P.geometry(), TRAM_KIT_MAT);
  kit.castShadow = kit.receiveShadow = true;
  group.add(kit);
  // Glass of the shelters; the names on the totems and shelter roofs.
  const names = [...new Set(plan.platforms.map((pl) => pl.st.name))];
  const sm = signMaterial(names);
  for (const pl of plan.platforms) {
    const s = pl.shelter;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.0), SHELTER_GLASS);
    back.position.set(s.x + s.rx * 0.32, 1.45, s.z + s.rz * 0.32);
    back.rotation.y = s.ry + Math.PI / 2;
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 4.85), SHELTER_GLASS);
    roof.position.set(s.x - s.rx * 0.25, 2.56, s.z - s.rz * 0.25);
    roof.rotation.set(-Math.PI / 2, 0, s.ry);
    group.add(back, roof);
    // (the name: a lit box on the totem, both faces)
    const i = names.indexOf(pl.st.name), n = names.length;
    const sg = new THREE.PlaneGeometry(1.5, 0.28);
    const uv = sg.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / n);
    for (const f of [0, Math.PI]) {
      const m = new THREE.Mesh(sg, sm);
      m.position.set(pl.totem.x, 2.55, pl.totem.z);
      m.rotation.y = pl.totem.ry + Math.PI / 2 + f;
      m.translateZ(0.07);
      group.add(m);
    }
  }
  world.scene.add(group);
  world.tramMachines = machines;
  world.tramCrossings = tracks.map((tr) => findCrossings(world, tr));
  return { group, machines };
}
