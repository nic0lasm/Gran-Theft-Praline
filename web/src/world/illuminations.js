// The Christmas lights of the slice's streets, and the lumignons of the
// 8th of December.
//
// From late November to Epiphany strings of warm bulbs hang across the
// shopping streets, from the string course of one building to the one
// opposite, a string every 12 m: icicle curtains on some streets, stars,
// snowflakes or balls of light on others (one kind along a street, as the
// city hangs them). They are lit from dusk to one in the morning and before
// dawn; by day the wires and the bulbs show against the sky.
//
// On the evening of the 8th the Lyonnais put candles in little glasses on
// their window sills (the lumignons, for the Virgin of Fourvière): about a
// window in five along the streets, two to four glasses each.
//
// The wires are one LineSegments, the bulbs and the flames one Points draw
// each (a sprite shader: a bright core for the bloom, a soft glow round it);
// the lumignons' flames are built the first time the 8th comes round.

import * as THREE from 'three';
import { T } from './grid.js';
import { hashString, makeRng, Buckets } from '../util.js';
import { buildSapins, treeSeason } from './sapins.js';
import { reliefAt } from './relief.js';

const HANG_Y = 7.3; // the string course over the first floor
const SPACING = 12; // one string every 12 m along a street
const MIN_W = 7, MAX_W = 30; // facade to facade
const BULB = 0.24; // sprite size of a bulb (its glow), metres
const FLAME = 0.5;

// The lights are up from the last weeks of November to Epiphany.
export const lightsSeason = (d) => {
  const m = d.getMonth(), day = d.getDate();
  return (m === 10 && day >= 21) || m === 11 || (m === 0 && day <= 6);
};
// Lit from dusk to 1 am, and again from 6 to 8 in the dark mornings.
const lightsHour = (h) => h >= 15 || h < 1 || (h >= 6 && h < 8.5);
const lumignonsEvening = (d, h) => d.getMonth() === 11 && d.getDate() === 8 && h >= 16.5;

const WARM = [1.0, 0.78, 0.5], GOLD = [1.0, 0.66, 0.3], WHITE = [0.95, 0.9, 0.82];
const GLASS = [[1.0, 0.86, 0.62], [1.0, 0.86, 0.62], [1.0, 0.86, 0.62], [0.95, 0.25, 0.12], [1.0, 0.7, 0.12], [0.3, 0.5, 1.0], [0.35, 0.8, 0.3], [0.85, 0.3, 0.7]];

const vert = `attribute vec3 aCol; attribute float aSeed; attribute float aSize;
  uniform float uScale, uSize, uTime, uTwinkle, uFlicker;
  varying vec3 vCol; varying float vA;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float px = uSize * aSize * uScale / max(-mv.z, 0.5);
    // Never under 2 px: the far ones fade instead of flickering away.
    vA = clamp(px * 0.5, 0.0, 1.0);
    gl_PointSize = clamp(px, 2.0, 56.0);
    // A bulb in ten twinkles cold white now and then.
    float tw = uTwinkle * step(0.9, fract(aSeed * 7.13)) * pow(max(0.0, sin(uTime * (1.3 + aSeed * 1.7) + aSeed * 40.0)), 24.0);
    // Candle flames waver.
    float fl = 1.0 - uFlicker * (0.18 + 0.14 * sin(uTime * (7.0 + aSeed * 5.0) + aSeed * 60.0) * sin(uTime * 2.3 + aSeed * 9.0));
    vCol = mix(aCol, vec3(1.1, 1.15, 1.25), tw) * (1.0 + tw * 1.5) * fl;
  }`;
const frag = `uniform float uK, uDay, uGlow;
  varying vec3 vCol; varying float vA;
  void main(){
    vec2 d = gl_PointCoord - 0.5;
    float r2 = dot(d, d) * 4.0;
    if (r2 >= 1.0) discard;
    float core = exp(-r2 * 45.0);
    float glow = exp(-r2 * 6.0) * (1.0 - r2);
    float a = (core * 3.0 + glow * uGlow) * uK + core * uDay;
    gl_FragColor = vec4(vCol * (a * vA), 1.0);
  }`;

export function pointsMaterial(size, twinkle, flicker, glow) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 900 }, uSize: { value: size }, uTime: { value: 0 },
      uK: { value: 0 }, uDay: { value: 0 }, uTwinkle: { value: twinkle }, uFlicker: { value: flicker }, uGlow: { value: glow },
    },
    vertexShader: vert, fragmentShader: frag,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
}

const size2 = new THREE.Vector2();
export function points(pos, col, seed, mat, size = null) {
  // (world positions; raised with the city on the slopes: relief.js)
  for (let i = 0; i + 2 < pos.length; i += 3) pos[i + 1] += reliefAt(pos[i], pos[i + 2]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size || new Float32Array(seed.length).fill(1), 1));
  g.computeBoundingSphere();
  const p = new THREE.Points(g, mat);
  p.renderOrder = 5;
  p.userData.noBatch = true;
  p.userData.noAO = true;
  // Pixels per metre at unit distance, for the render target being drawn.
  p.onBeforeRender = (r, s, cam) => {
    const t = r.getRenderTarget();
    const h = t ? t.height : r.getDrawingBufferSize(size2).y;
    mat.uniforms.uScale.value = h / (2 * Math.tan(((cam.fov || 50) * Math.PI) / 360));
  };
  return p;
}

// Where the strings go: from a street wall of the slice straight across to
// the wall of the building opposite, both tall enough, over a street (not a
// square, the river or a lawn), clear of the plane trees' crowns.
function planSpans(world, walls) {
  const g = world.grid, trees = world.trees || [];
  const runs = walls.filter((w) => w.info.glb);
  const len = (w) => w.segs[w.segs.length - 1].s1;
  const topOf = (w, s) => { const q = w.segs.find((sg) => sg.s0 <= s && sg.s1 >= s); return q ? q.top : 0; };
  // (the runs by the cells their wall crosses, 1 m round, in their order;
  // all of them if one has no finite extent)
  const runCells = new Buckets(16);
  let loose = false;
  for (const w of runs) {
    const L = len(w), x1 = w.x0 + w.nz * L, z1 = w.z0 - w.nx * L;
    const i0 = Math.floor((Math.min(w.x0, x1) - 1) / 16), i1 = Math.floor((Math.max(w.x0, x1) + 1) / 16);
    const j0 = Math.floor((Math.min(w.z0, z1) - 1) / 16), j1 = Math.floor((Math.max(w.z0, z1) + 1) / 16);
    if (!Number.isFinite(i0 + i1 + j0 + j1)) { loose = true; break; }
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) runCells.add(w, i * 16 + 8, j * 16 + 8);
  }
  // The run facing back at (x, z), whose wall the point lies on.
  const facing = (x, z, nx, nz) => {
    for (const w of loose ? runs : runCells.near(x, z, x, z)) {
      if (w.nx * nx + w.nz * nz > -0.94) continue;
      const dx = x - w.x0, dz = z - w.z0;
      if (Math.abs(dx * w.nx + dz * w.nz) > 0.6) continue;
      const s = dx * w.nz - dz * w.nx;
      if (s < 0.4 || s > len(w) - 0.4) continue;
      const top = topOf(w, s);
      if (top) return { top, x: w.x0 + w.nz * s, z: w.z0 - w.nx * s };
    }
    return null;
  };
  const treeCells = new Buckets(16);
  for (const tr of trees) treeCells.add(tr, tr.x, tr.z);
  const cands = [];
  for (const w of runs) {
    const tx = w.nz, tz = -w.nx, L = len(w), a0 = w.x0 * tx + w.z0 * tz;
    // Facade to facade across from s along the wall (0 when it opens onto
    // a square, the river or a lawn, or runs off the wall).
    const across = (s) => {
      if (s < 0 || s > L) return 0;
      const x = w.x0 + tx * s, z = w.z0 + tz * s;
      for (let D = 0.5; D <= MAX_W; D += 0.25) {
        const t = g.type(x + w.nx * D, z + w.nz * D);
        if (t === T.BUILD) return D;
        if (t === T.PLAZA || t === T.WATER || t === T.GRASS) return 0;
      }
      return 0;
    };
    for (let k = Math.ceil((a0 + 1) / SPACING); k * SPACING < a0 + L - 1; k++) {
      const s = k * SPACING - a0;
      if (topOf(w, s) < HANG_Y + 1.5) continue;
      const x = w.x0 + tx * s, z = w.z0 + tz * s;
      const D = across(s);
      if (D < MIN_W) continue;
      // Only along a street, not over a crossing: as wide 4 m either way
      // (where the wall goes on).
      if ([s - 4, s + 4].some((q) => q >= 0 && q <= L && Math.abs(across(q) - D) > 2.5)) continue;
      const o = facing(x + w.nx * D, z + w.nz * D, w.nx, w.nz);
      if (!o || o.top < HANG_Y + 1.5) continue;
      const ax = x + w.nx * 0.05, az = z + w.nz * 0.05, bx = o.x - w.nx * 0.05, bz = o.z - w.nz * 0.05;
      const l = Math.hypot(bx - ax, bz - az);
      // Clear of the crowns (4 m round a trunk).
      const crown = treeCells.near(Math.min(ax, bx) - 4, Math.min(az, bz) - 4, Math.max(ax, bx) + 4, Math.max(az, bz) + 4).some((tr) => {
        const t = Math.max(0, Math.min(1, ((tr.x - ax) * (bx - ax) + (tr.z - az) * (bz - az)) / (l * l)));
        return Math.hypot(ax + (bx - ax) * t - tr.x, az + (bz - az) * t - tr.z) < 4;
      });
      if (crown) continue;
      cands.push({ ax, az, bx, bz, l, nx: w.nx, nz: w.nz, mx: (ax + bx) / 2, mz: (az + bz) / 2 });
    }
  }
  // Each string is found from both sides: keep one, and none crossing or
  // crowding another.
  const seg = (p, a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
  };
  const close = (c, o) => {
    const A = [c.ax, c.az], B = [c.bx, c.bz], C = [o.ax, o.az], D = [o.bx, o.bz];
    return Math.min(seg(A, C, D), seg(B, C, D), seg(C, A, B), seg(D, A, B), seg([c.mx, c.mz], C, D)) < 5;
  };
  cands.sort((a, b) => a.l - b.l);
  const spans = [];
  // (the strings kept, by the cells their ends' box covers)
  const kept = new Buckets(16);
  for (const c of cands) {
    if (kept.near(Math.min(c.ax, c.bx) - 5, Math.min(c.az, c.bz) - 5, Math.max(c.ax, c.bx) + 5, Math.max(c.az, c.bz) + 5).some((o) => close(c, o))) continue;
    spans.push(c);
    for (let i = Math.floor(Math.min(c.ax, c.bx) / 16); i <= Math.floor(Math.max(c.ax, c.bx) / 16); i++) {
      for (let j = Math.floor(Math.min(c.az, c.bz) / 16); j <= Math.floor(Math.max(c.az, c.bz) / 16); j++) kept.add(c, i * 16 + 8, j * 16 + 8);
    }
  }
  return spans;
}

// The motifs, as outlines in the plane of the string: [[u, v], ...] loops,
// u across the street, v up, centred on the hook.
function star(r) {
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, k = i % 2 ? 0.42 : 1;
    pts.push([Math.cos(a) * r * k, Math.sin(a) * r * k]);
  }
  return [pts];
}
function flake(r) {
  const lines = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    lines.push([[0, 0], [c * r, s * r]]);
    for (const f of [0.45, 0.72]) {
      const b = f * r, l = (1 - f) * r * 0.55;
      for (const sd of [-1, 1]) {
        const a2 = a + sd * 0.75;
        lines.push([[c * b, s * b], [c * b + Math.cos(a2) * l, s * b + Math.sin(a2) * l]]);
      }
    }
  }
  return lines;
}
function ring(r, squash) {
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    pts.push([Math.cos(a) * r * squash, Math.sin(a) * r]);
  }
  return pts;
}
const ball = (r) => [ring(r, 1), ring(r, 0.5), ring(r, 0.0001), ring(r, -0.5)];

// fronts: the real fronts, for the fir trees at their doors and the
// festoons under their fascias (sapins.js); others: what already stands on
// the pavement in front of them.
export function buildIlluminations(world, walls, fronts = [], others = []) {
  const spans = planSpans(world, walls);
  const wire = [], bp = [], bc = [], bs = [], bz = [];
  const rngB = makeRng(hashString('ampoules'));
  let bSize = 1;
  const bulb = (x, y, z, col) => { bp.push(x, y, z); bc.push(...col); bs.push(rngB()); bz.push(bSize); };
  // Along a polyline in world space: wire pieces, bulbs every `step`.
  const strand = (P, step, col, first = true) => {
    let acc = first ? 0 : step;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      wire.push(...a, ...b);
      for (; acc <= l; acc += step) {
        const t = acc / l;
        bulb(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, col);
      }
      acc -= l;
    }
  };

  // One kind of lights along a street: keyed by the street's direction and
  // where it lies across that direction.
  const styleOf = (sp) => {
    const ang = Math.round(((Math.atan2(sp.nz, sp.nx) + Math.PI) % Math.PI) / 0.2);
    const off = Math.round((sp.mx * sp.nx + sp.mz * sp.nz) * (Math.sign(sp.nx + sp.nz * 0.01) || 1) / 10);
    return makeRng(hashString(`rue${ang}:${off}`));
  };
  for (const sp of spans) {
    const srng = styleOf(sp);
    const kind = ['stalactites', 'stalactites', 'etoiles', 'flocons', 'boules'][Math.floor(srng() * 5)];
    const col = srng() < 0.7 ? WARM : GOLD;
    const rng = makeRng(hashString('guirlande' + sp.mx.toFixed(1) + sp.mz.toFixed(1)));
    const ux = (sp.bx - sp.ax) / sp.l, uz = (sp.bz - sp.az) / sp.l;
    const sag = 0.25 + 0.025 * sp.l;
    const at = (u) => { const t = u / sp.l; return [sp.ax + ux * u, HANG_Y - sag * 4 * t * (1 - t), sp.az + uz * u]; };
    const line = [];
    for (let u = 0; u < sp.l; u += 0.5) line.push(at(u));
    line.push(at(sp.l));
    if (kind === 'stalactites') {
      strand(line, 0.22, col);
      // Icicles every 30 cm, longer and shorter in turn, a bulb every 14 cm.
      for (let u = 0.6; u < sp.l - 0.6; u += 0.3) {
        const top = at(u), drop = 0.25 + 0.85 * (0.5 + 0.5 * Math.sin(u * 2.1)) * (0.6 + 0.4 * rng());
        strand([top, [top[0], top[1] - drop, top[2]]], 0.14, col, false);
      }
    } else {
      strand(line, 0.3, col);
      // Motifs hung under the string: one in the middle, three on the wide streets.
      const n = sp.l > 16 ? 3 : 1;
      const shape = kind === 'etoiles' ? star : kind === 'flocons' ? flake : ball;
      for (let i = 0; i < n; i++) {
        const u = (sp.l * (i + 1)) / (n + 1), big = i === (n - 1) / 2;
        const r = (kind === 'boules' ? 0.45 : 0.7) * (big ? 1.2 : 1);
        // Their foot 5 m over the road at the lowest.
        const top = at(u), hang = (kind === 'boules' ? 0.2 + rng() * 0.5 : 0.1) + r;
        const cy = top[1] - hang;
        wire.push(...top, top[0], cy + r, top[2]);
        // Motifs turn to the street, square to the string.
        for (const loop of shape(r)) {
          const P = loop.map(([a, b]) => [top[0] + uz * a, cy + b, top[2] - ux * a]);
          // Smaller glows on the motifs, so their shapes read at night.
          bSize = 0.6;
          strand(P, 0.12, kind === 'flocons' ? WHITE : col);
          bSize = 1;
        }
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'illuminations';
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  // Thin and a little soft by day: a fine dark tracery against the sky.
  const wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x242322, transparent: true, opacity: 0.6 }));
  wires.userData.noBatch = true;
  group.add(wires);
  const bulbMat = pointsMaterial(BULB, 1, 0, 0.4);
  const bulbs = points(bp, bc, bs, bulbMat, bz);
  group.add(bulbs);
  // The shops' fir trees and festoons, out in December.
  const sap = buildSapins(world, fronts, others);
  group.add(sap.mesh);
  const sapBulbs = points(sap.bulbs.p, sap.bulbs.c, sap.bulbs.s, bulbMat, sap.bulbs.z);
  sapBulbs.visible = false;
  group.add(sapBulbs);

  // The lumignons, on the sills along the streets (windowRelief.js).
  let lum = null;
  const buildLumignons = () => {
    const sills = (world.windowRelief && world.windowRelief.sills) || [];
    const fp = [], fc = [], fs = [];
    for (const s of sills) {
      const rng = makeRng(hashString('lumignon' + s.x.toFixed(2) + s.z.toFixed(2) + s.y.toFixed(1)));
      if (rng() > 0.22) continue;
      const n = 2 + Math.floor(rng() * 3), colr = GLASS[Math.floor(rng() * GLASS.length)];
      const mixed = rng() < 0.3;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n - 0.5, c = mixed ? GLASS[Math.floor(rng() * GLASS.length)] : colr;
        // A glass a few centimetres across, seen from the street: the flame
        // through the coloured glass is all that shows.
        fp.push(s.x + s.tx * u * (s.w * 0.85) + s.nx * 0.05, s.y + 0.045, s.z + s.tz * u * (s.w * 0.85) + s.nz * 0.05);
        fc.push(c[0] * 0.7 + 0.3, c[1] * 0.7 + 0.22, c[2] * 0.7 + 0.1);
        fs.push(rng());
      }
    }
    // A candle's light spreads in its glass: a wider glow than a bulb's.
    const flameMat = pointsMaterial(FLAME, 0, 1, 0.9);
    const flames = points(fp, fc, fs, flameMat);
    group.add(flames);
    return { flames, flameMat, count: fs.length, at: fp };
  };

  const api = {
    group, spans, bulbs: bs.length, sapins: sap,
    // Other things out in December, as the trees (windowDecor.js).
    seasonal: [],
    get lumignons() { return lum ? lum.count : 0; },
    get lumignonsAt() { return lum ? lum.at : []; },
    update(date, hour, night, time) {
      const season = lightsSeason(date), trees = treeSeason(date);
      wires.visible = bulbs.visible = season;
      sap.setOut(trees);
      for (const m of this.seasonal) m.visible = trees;
      sapBulbs.visible = trees;
      if (season || trees) {
        const lit = lightsHour(hour) ? Math.min(1, night * 1.6) : 0;
        const u = bulbMat.uniforms;
        u.uK.value = lit;
        u.uDay.value = 0.2 * (1 - lit);
        u.uTime.value = time;
      }
      const eve = lumignonsEvening(date, hour) && night > 0.2;
      if (eve && !lum) lum = buildLumignons();
      if (lum) {
        lum.flames.visible = eve;
        if (eve) {
          const k = Math.min(1, night * 1.6);
          lum.flameMat.uniforms.uK.value = k;
          lum.flameMat.uniforms.uTime.value = time;
        }
      }
    },
  };
  return api;
}
