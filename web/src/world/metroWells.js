// The metro's stair wells in the rue de la République slice: the accesses
// of Cordeliers (line A) where the Métropole's road survey draws them
// (sliceStreet.json metro, tools/city/web_slice_street.py: the box of each
// well from the top of its stairs, the way down, its stair and escalator
// lanes). Each well is cut out of the ground (world.groundHoles, see
// buildGround): its stairs go down 4.25 m to a lit passage under the
// pavement, the escalators beside them, between low stone walls topped
// with a steel railing; the handrails; the red "M" on its mast by the top
// of the stairs, the station's name under it. The low walls are the
// survey's; their railing, the mast and the passage are the game's own.
// One stone mesh, one steel mesh, one lit mesh (the sign, the passage's
// lights) for all the wells.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';
import { makeCanvas } from './frontKit.js';

const RISE = 0.17, TREAD = 0.3, STEPS = 25, DEPTH = RISE * STEPS;
const CURB = 0.3;     // the stone walls' top over the pavement
const RAIL = 1.1;     // the railing's top
const PASS_H = 2.7;   // the passage's height at the foot of the stairs
const RUN = 4;        // how far the passage goes on under the pavement
const ESC = Math.tan(Math.PI / 6), ESC_FLAT = 0.7;

// A well's plan in its own frame: x across, z down the way, from the top
// of the stairs (the middle of the open end). The lanes' o (from the
// exporter's middle line, to the way's left) are reversed to x. The
// opening runs between the side walls (x0..x1) from the top to the far
// wall (zo).
export function wellPlan(w) {
  const lanes = (w.lanes || []).map((ln) => ({ x0: -ln.o1, x1: -ln.o0, esc: !!ln.e })).sort((a, b) => a.x0 - b.x0);
  const half = w.w / 2;
  const lo = lanes.length ? lanes[0].x0 - (lanes[0].esc ? 0.3 : 0.05) : -half + 0.3;
  const hi = lanes.length ? lanes[lanes.length - 1].x1 + (lanes[lanes.length - 1].esc ? 0.3 : 0.05) : half - 0.3;
  const x0 = Math.max(-half + 0.2, lo), x1 = Math.min(half - 0.2, hi);
  const zo = w.l - 0.3;
  const s = Math.sin(w.r), c = Math.cos(w.r);
  // local (x, z) -> world
  const at = (x, z) => ({ x: w.x + x * c + z * s, z: w.z - x * s + z * c });
  return { lanes, half, x0, x1, zo, l: w.l, at, r: w.r, name: w.name || '' };
}

// The opening of a well on the ground, world corners (for the hole).
export function wellHole(p) {
  return [p.at(p.x0, 0), p.at(p.x1, 0), p.at(p.x1, p.zo), p.at(p.x0, p.zo)];
}

// The cells a well takes (its whole box and the cells it overlaps, but
// for the carriageway's), as obstacles; the ground keeps its paint round
// them (grid.paintAs). The ground just before the top of the stairs is
// pavement (the survey's beds by a well can reach over it).
export function reserveWell(g, p) {
  const saved = [], o = p.at(0, 0), s = Math.sin(p.r), c = Math.cos(p.r);
  const pts = [p.at(-p.half - 1, -2), p.at(p.half + 1, -2), p.at(p.half + 1, p.l + 1), p.at(-p.half - 1, p.l + 1)];
  const xs = pts.map((q) => q.x), zs = pts.map((q) => q.z);
  for (let z = Math.floor(Math.min(...zs)); z <= Math.max(...zs); z++) {
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      // (the cell's middle in the well's frame)
      const dx = x + 0.5 - o.x, dz = z + 0.5 - o.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ix = g.ix(x + 0.5), iz = g.iz(z + 0.5), t = g.typeI(ix, iz);
      if (lz < 0 && lz > -1.6 && Math.abs(lx - (p.x0 + p.x1) / 2) < (p.x1 - p.x0) / 2 + 0.3 && t === T.GRASS) { g.set(ix, iz, T.OPEN); continue; }
      const inBox = Math.abs(lx) <= p.half && lz >= 0 && lz <= p.l;
      if (!inBox && (Math.abs(lx) > p.half + 0.5 || lz < -0.3 || lz > p.l + 0.5 || t === T.ROAD)) continue;
      if (t === T.BUILD || t === T.WATER || t === T.OBST) continue;
      saved.push([iz * g.w + ix, t]);
      g.set(ix, iz, T.OBST);
    }
  }
  g.paintAs = (g.paintAs || []).concat(saved);
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), DOWN = V(0, -1, 0), PX = V(1, 0, 0), NX = V(-1, 0, 0), PZ = V(0, 0, 1), NZ = V(0, 0, -1);

// Non-indexed pieces with a colour per vertex (and uv for the lit ones).
class Acc {
  constructor(uv = false) { this.pos = []; this.nor = []; this.col = []; this.uv = uv ? [] : null; }
  // A quad a b c d (in order round it), facing `want`; col one colour or
  // one per corner; uvs one pair per corner.
  quad(want, a, b, c, d, col, uvs) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    let order = [0, 1, 2, 0, 2, 3];
    if (n.dot(want) < 0) { n.negate(); order = [0, 2, 1, 0, 3, 2]; }
    const vs = [a, b, c, d];
    for (const k of order) {
      const v = vs[k];
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.x, n.y, n.z);
      const cc = Array.isArray(col) ? col[k] : col;
      this.col.push(cc.r, cc.g, cc.b);
      if (this.uv) this.uv.push(...uvs[k]);
    }
  }
  // A box from (x0, y0, z0) to (x1, y1, z1), its bottom left out.
  box(x0, y0, z0, x1, y1, z1, col) {
    this.quad(UP, V(x0, y1, z0), V(x0, y1, z1), V(x1, y1, z1), V(x1, y1, z0), col);
    this.quad(PZ, V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1), col);
    this.quad(NZ, V(x1, y0, z0), V(x0, y0, z0), V(x0, y1, z0), V(x1, y1, z0), col);
    this.quad(NX, V(x0, y0, z0), V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0), col);
    this.quad(PX, V(x1, y0, z1), V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1), col);
  }
  // A bar of square section s along a sloping line from (x, ya, za) to
  // (x, yb, zb) (a handrail).
  rail(x, ya, za, yb, zb, s, col) {
    const h = s / 2;
    this.quad(UP, V(x - h, ya + h, za), V(x - h, yb + h, zb), V(x + h, yb + h, zb), V(x + h, ya + h, za), col);
    this.quad(PX, V(x + h, ya - h, za), V(x + h, ya + h, za), V(x + h, yb + h, zb), V(x + h, yb - h, zb), col);
    this.quad(NX, V(x - h, ya - h, za), V(x - h, yb - h, zb), V(x - h, yb + h, zb), V(x - h, ya + h, za), col);
    this.quad(DOWN, V(x - h, ya - h, za), V(x + h, ya - h, za), V(x + h, yb - h, zb), V(x - h, yb - h, zb), col);
  }
  geometry(m) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g.applyMatrix4(m);
  }
}

// The sign's atlas: the red "M" (left), the stations' name plates
// (right), the passage's light (a white strip at the bottom).
function signAtlas(names) {
  const W = 512, H = 256, c = makeCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#d6001c'; g.fillRect(0, 0, 224, 224);
  g.fillStyle = '#ffffff';
  g.font = 'bold 170px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('M', 112, 120);
  const plates = {};
  // (a plate 264 x 48, as the plate on the mast: 0.8 x 0.145 m)
  names.forEach((name, k) => {
    const y = 8 + k * 56;
    g.fillStyle = '#26292c'; g.fillRect(240, y, 264, 48);
    g.fillStyle = '#ffffff';
    g.textAlign = 'left';
    let px = 30;
    do g.font = `bold ${px--}px system-ui, sans-serif`; while (g.measureText(name).width > 196 && px > 12);
    g.fillText(name, 252, y + 25);
    g.fillStyle = '#d6001c'; g.beginPath(); g.arc(482, y + 24, 15, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.font = 'bold 21px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('A', 482, y + 25);
    plates[name] = [240 / W, 1 - (y + 48) / H, 504 / W, 1 - y / H];
  });
  g.fillStyle = '#fff8ec'; g.fillRect(0, 232, W, 24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, m: [0, 1 - 224 / H, 224 / W, 1], plates, light: [0.02, 1 - 254 / H, 0.98, 1 - 234 / H] };
}

export function buildMetroWells(world, plans) {
  const g = world.grid;
  const parts = { stone: [], steel: [], lit: [] };
  const C = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
  const atlas = signAtlas([...new Set(plans.map((p) => p.name || 'Métro'))]);
  const entrances = [];
  // Darker down the well: the light of the opening, not the sky's, reaches
  // the stairs.
  const shade = (hex, y, k = 1) => C(hex, k * Math.max(0.3, 1 + (y / DEPTH) * 0.7));
  const GRANITE = 0xb4aea4, CONCRETE = 0xaaa59c, STEP = 0x8f8b84, TILE = 0xd8d2c4;
  const ANTH = 0x2c3034, BRUSHED = 0x9fa4a8, BAND = 0x2a2c2e, BLACK = 0x121212;
  const IN = 0.3; // (the passage, lit by its own strips)

  for (const p of plans) {
    const o = p.at(0, 0), m = new THREE.Matrix4().makeRotationY(p.r).setPosition(o.x, 0, o.z);
    const S = new Acc(), M = new Acc(), L = new Acc(true);
    const { x0, x1, zo, half, l } = p;
    const zb = STEPS * TREAD;                      // the foot of the stairs
    const zEnd = Math.max(zo, zb, ESC_FLAT + DEPTH / ESC + 0.8) + RUN;
    const ceil = -DEPTH + PASS_H;

    // The low walls on the pavement: their tops, sides and ends.
    const wallBox = (a, b, za, zc) => {
      S.quad(UP, V(a, CURB, za), V(a, CURB, zc), V(b, CURB, zc), V(b, CURB, za), C(GRANITE, 1.05));
      S.quad(NX, V(a, 0, za), V(a, 0, zc), V(a, CURB, zc), V(a, CURB, za), C(GRANITE));
      S.quad(PX, V(b, 0, za), V(b, 0, zc), V(b, CURB, zc), V(b, CURB, za), C(GRANITE));
      S.quad(NZ, V(a, 0, za), V(b, 0, za), V(b, CURB, za), V(a, CURB, za), C(GRANITE));
      S.quad(PZ, V(a, 0, zc), V(b, 0, zc), V(b, CURB, zc), V(a, CURB, zc), C(GRANITE));
    };
    wallBox(-half, x0, 0, l);
    wallBox(x1, half, 0, l);
    wallBox(x0, x1, zo, l);

    // The well's sides, down past the stairs and on along the passage; its
    // far wall over the passage; the passage's ceiling, end and floor.
    for (const [x, want] of [[x0, PX], [x1, NX]]) {
      const bot = shade(CONCRETE, -DEPTH), top = C(CONCRETE);
      S.quad(want, V(x, -DEPTH - 0.1, 0), V(x, -DEPTH - 0.1, zo), V(x, CURB, zo), V(x, CURB, 0), [bot, bot, top, top]);
      S.quad(want, V(x, -DEPTH - 0.05, zo), V(x, -DEPTH - 0.05, zEnd), V(x, ceil, zEnd), V(x, ceil, zo), C(TILE, IN));
    }
    S.quad(NZ, V(x0, ceil, zo), V(x1, ceil, zo), V(x1, CURB, zo), V(x0, CURB, zo), [shade(CONCRETE, ceil), shade(CONCRETE, ceil), C(CONCRETE), C(CONCRETE)]);
    S.quad(DOWN, V(x0, ceil, zo), V(x0, ceil, zEnd), V(x1, ceil, zEnd), V(x1, ceil, zo), C(TILE, IN));
    S.quad(NZ, V(x0, -DEPTH - 0.05, zEnd), V(x1, -DEPTH - 0.05, zEnd), V(x1, ceil, zEnd), V(x0, ceil, zEnd), C(TILE, IN * 0.85));
    S.quad(UP, V(x0, -DEPTH, zb), V(x0, -DEPTH, zEnd), V(x1, -DEPTH, zEnd), V(x1, -DEPTH, zb), C(STEP, IN));
    // The passage's lights: two strips along its ceiling.
    const [u0, v0, u1, v1] = atlas.light;
    for (const xs of [(x0 + x1) / 2 - 0.5, (x0 + x1) / 2 + 0.5]) {
      L.quad(DOWN, V(xs - 0.06, ceil - 0.02, zo + 0.4), V(xs + 0.06, ceil - 0.02, zo + 0.4), V(xs + 0.06, ceil - 0.02, zEnd - 0.4), V(xs - 0.06, ceil - 0.02, zEnd - 0.4), C(0xffffff),
        [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    }

    // The stairs, between the walls and the escalators' balustrades.
    let spans = [[x0, x1]];
    for (const e of p.lanes.filter((ln) => ln.esc)) {
      const a = e.x0 - 0.16, b = e.x1 + 0.16;
      spans = spans.flatMap(([s0, s1]) => [[s0, Math.min(s1, a)], [Math.max(s0, b), s1]]).filter(([s0, s1]) => s1 - s0 > 0.3);
    }
    for (const [sa, sb] of spans) {
      for (let k = 0; k < STEPS; k++) {
        const za = k * TREAD, zc = za + TREAD, ya = -k * RISE, yb = ya - RISE;
        S.quad(NZ, V(sa, yb, za), V(sb, yb, za), V(sb, ya, za), V(sa, ya, za), shade(STEP, ya, 0.55));
        S.quad(UP, V(sa, yb, za), V(sa, yb, zc), V(sb, yb, zc), V(sb, yb, za), shade(STEP, yb));
        // (the nosing: an aluminium strip, the grooved band behind it)
        S.quad(UP, V(sa, yb + 0.004, za), V(sa, yb + 0.004, za + 0.04), V(sb, yb + 0.004, za + 0.04), V(sb, yb + 0.004, za), shade(0xc9cbc8, yb));
        S.quad(UP, V(sa, yb + 0.004, za + 0.04), V(sa, yb + 0.004, za + 0.07), V(sb, yb + 0.004, za + 0.07), V(sb, yb + 0.004, za + 0.04), shade(0x55524d, yb));
      }
      // The handrails along the stairs' sides, on their brackets.
      for (const x of [sa + 0.07, sb - 0.07]) {
        M.rail(x, 0.9, 0, -DEPTH + 0.9, zb, 0.05, shade(BRUSHED, -DEPTH / 2));
        M.rail(x, -DEPTH + 0.9, zb, -DEPTH + 0.9, zb + 0.6, 0.05, shade(BRUSHED, -DEPTH));
        for (let zz = 0.45; zz < zb; zz += 1.8) {
          const y = -(zz / TREAD) * RISE;
          M.box(x - 0.015, y + 0.35, zz - 0.015, x + 0.015, y + 0.9, zz + 0.015, shade(BRUSHED, y));
        }
      }
    }

    // The escalators: their band of steps (in light and dark bands), the
    // brushed balustrades either side, the black handrails.
    for (const e of p.lanes.filter((ln) => ln.esc)) {
      const zs = ESC_FLAT + DEPTH / ESC, zf = zs + 0.8;
      const yAt = (zz) => (zz <= ESC_FLAT ? 0 : zz >= zs ? -DEPTH : -(zz - ESC_FLAT) * ESC);
      const cuts = [0, ESC_FLAT];
      for (let zz = ESC_FLAT + 0.4; zz < zs - 0.05; zz += 0.4) cuts.push(zz);
      cuts.push(zs, zf);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const za = cuts[k], zc = cuts[k + 1], ya = yAt(za) + 0.005, yc = yAt(zc) + 0.005;
        const col = za < ESC_FLAT || za >= zs ? shade(0x8c9094, ya) : shade(k % 2 ? BAND : 0x3a3c3f, ya);
        M.quad(UP, V(e.x0, ya, za), V(e.x0, yc, zc), V(e.x1, yc, zc), V(e.x1, ya, za), col);
      }
      for (const [xa, xb] of [[e.x0 - 0.14, e.x0], [e.x1, e.x1 + 0.14]]) {
        for (let k = 0; k + 1 < cuts.length; k++) {
          const za = cuts[k], zc = cuts[k + 1], ya = yAt(za), yc = yAt(zc);
          const lo = -0.5, hi = 0.95, ca = shade(BRUSHED, ya), cc = shade(BRUSHED, yc);
          M.quad(PX, V(xb, ya + lo, za), V(xb, yc + lo, zc), V(xb, yc + hi, zc), V(xb, ya + hi, za), [ca, cc, cc, ca]);
          M.quad(NX, V(xa, ya + lo, za), V(xa, yc + lo, zc), V(xa, yc + hi, zc), V(xa, ya + hi, za), [ca, cc, cc, ca]);
          M.quad(UP, V(xa, ya + hi, za), V(xa, yc + hi, zc), V(xb, yc + hi, zc), V(xb, ya + hi, za), [ca, cc, cc, ca]);
          M.rail((xa + xb) / 2, ya + hi + 0.05, za, yc + hi + 0.05, zc, 0.09, shade(BLACK, ya));
        }
        // (the balustrade's end at the top, its rounded newel; the
        // handrail round it)
        const R = 0.27, YC = 0.95 - R, P = (k) => { const a = -Math.PI / 2 + (k * Math.PI) / 8; return [-R * Math.cos(a), YC + R * Math.sin(a)]; };
        M.quad(NZ, V(xa, -0.5, 0), V(xb, -0.5, 0), V(xb, YC - R, 0), V(xa, YC - R, 0), C(BRUSHED));
        for (let k = 0; k < 8; k++) {
          const [ua, ya] = P(k), [ub, yb] = P(k + 1), mid = (ua + ub) / 2, ym = (ya + yb) / 2 - YC, ln = Math.hypot(mid, ym) || 1;
          for (const [x, want] of [[xa, NX], [xb, PX]]) M.quad(want, V(x, YC, 0), V(x, ya, ua), V(x, yb, ub), V(x, YC, 0), C(BRUSHED));
          M.quad(V(0, ym / ln, mid / ln), V(xa - 0.01, ya, ua), V(xb + 0.01, ya, ua), V(xb + 0.01, yb, ub), V(xa - 0.01, yb, ub), C(BLACK));
        }
      }
    }

    // The railing on the low walls: bars, posts, top and bottom rails.
    const railing = (xa, za, xb, zc) => {
      const len = Math.hypot(xb - xa, zc - za), ux = (xb - xa) / len, uz = (zc - za) / len;
      const bar = (t, w, y0, y1) => {
        const x = xa + ux * t, z = za + uz * t;
        M.box(x - w, y0, z - w, x + w, y1, z + w, C(ANTH));
      };
      for (let t = 0.06; t < len; t += 0.125) bar(t, 0.008, CURB, RAIL - 0.04);
      const n = Math.max(1, Math.round(len / 1.6));
      for (let k = 0; k <= n; k++) bar(0.03 + (k * (len - 0.06)) / n, 0.022, CURB, RAIL);
      for (const [y, w] of [[RAIL - 0.02, 0.03], [CURB + 0.08, 0.012]]) {
        const px = -uz * w, pz = ux * w, side = V(px, 0, pz).normalize();
        const a0 = V(xa + px, y, za + pz), a1 = V(xa - px, y, za - pz), b0 = V(xb + px, y, zc + pz), b1 = V(xb - px, y, zc - pz);
        const up = (q) => q.clone().setY(y + w), dn = (q) => q.clone().setY(y - w);
        M.quad(UP, up(a0), up(b0), up(b1), up(a1), C(ANTH));
        M.quad(side, dn(a0), dn(b0), up(b0), up(a0), C(ANTH));
        M.quad(side.clone().negate(), dn(a1), dn(b1), up(b1), up(a1), C(ANTH));
      }
    };
    const xl = x0 - Math.min(0.15, (x0 + half) / 2), xr = x1 + Math.min(0.15, (half - x1) / 2), zr = zo + 0.15;
    railing(xl, 0.04, xl, zr);
    railing(xl, zr, xr, zr);
    railing(xr, zr, xr, 0.04);

    // The mast with the "M" and the station's name, beside the top of the
    // stairs, on the side with the more open pavement; both faces turned
    // along the way down.
    const open = (x, z) => { const q = p.at(x, z), t = g.type(q.x, q.z); return t === T.OPEN || t === T.PLAZA; };
    const score = (sx) => [0.4, 1, 1.6].filter((d) => open(sx * (half + d), 0.3)).length;
    const mx = (score(1) >= score(-1) ? 1 : -1) * (half + 0.35), mz = 0.35;
    M.box(mx - 0.05, 0, mz - 0.05, mx + 0.05, 2.9, mz + 0.05, C(ANTH));
    M.box(mx - 0.38, 2.88, mz - 0.09, mx + 0.38, 3.64, mz + 0.09, C(ANTH));
    M.box(mx - 0.42, 2.36, mz - 0.055, mx + 0.42, 2.545, mz + 0.055, C(ANTH));
    // (u runs to the viewer's right: -x seen from -z, +x seen from +z)
    const face = (y0, y1, w2, z, uv, want) => {
      const [a, b, c2, d] = uv, r = want === NZ ? -1 : 1;
      L.quad(want, V(mx - r * w2, y0, z), V(mx + r * w2, y0, z), V(mx + r * w2, y1, z), V(mx - r * w2, y1, z), C(0xffffff),
        [[a, b], [c2, b], [c2, d], [a, d]]);
    };
    for (const [want, sz] of [[NZ, -1], [PZ, 1]]) {
      face(2.92, 3.6, 0.34, mz + sz * 0.095, atlas.m, want);
      face(2.38, 2.525, 0.4, mz + sz * 0.06, atlas.plates[p.name || 'Métro'], want);
    }

    parts.stone.push(S.geometry(m));
    parts.steel.push(M.geometry(m));
    parts.lit.push(L.geometry(m));
    // Where one goes down: in front of the top of the stairs.
    const e = p.at(0, -1.2);
    entrances.push({ x: e.x, z: e.z, ry: p.r, name: p.name });
  }

  const group = new THREE.Group();
  group.name = 'metroWells';
  const add = (list, mat, shadow) => {
    if (!list.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = mesh.receiveShadow = shadow;
    group.add(mesh);
  };
  add(parts.stone, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), true);
  add(parts.steel, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.4 }), true);
  add(parts.lit, new THREE.MeshBasicMaterial({ map: atlas.tex }), false);
  world.scene.add(group);
  return { group, entrances };
}
