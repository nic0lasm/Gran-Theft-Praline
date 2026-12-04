// Procedural trees: a trunk and three orders of branches as tapered tubes
// (bark mapped along them), then twig or leaf cards at the tips. Each genus
// has its own habit (where the trunk forks, branch angles, how they bend,
// the outline of the crown); a few seeds per genus give the variants that
// are instanced over the surveyed trees.
//
// Geometry is grown at a reference height in metres, then normalised to a
// height of 1 so an instance is scaled by the surveyed height (and crown).

import * as THREE from 'three/webgpu';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// Habits. fork: share of the height clear of branches; leader: length of the
// trunk through the crown; kids: children per order; angle: branching angle
// (rad) per order; len: child length over parent per order; up: how much a
// branch turns towards the light (negative droops); wob: kinks per segment;
// outline(t): length of a limb by its height in the crown (0 base, 1 top).
export const HABITS = {
  Tilia: { fork: 0.28, leader: 0.82, kids: [9, 7, 7], angle: [0.62, 0.7, 0.75], len: [0.42, 0.5, 0.42], up: [0.05, 0.06, 0.04, 0.02], wob: [0.06, 0.16, 0.22, 0.28], outline: (t) => 0.55 + 0.6 * Math.sin(Math.PI * (0.15 + 0.7 * t)) - 0.35 * t, bark: 'tilia' },
  Quercus: { fork: 0.3, leader: 0.6, kids: [7, 7, 7], angle: [0.85, 0.8, 0.8], len: [0.62, 0.52, 0.42], up: [0.02, 0.02, 0.0, -0.01], wob: [0.1, 0.3, 0.36, 0.36], outline: (t) => 1.0 - 0.45 * t, bark: 'quercus' },
  Platanus: { fork: 0.33, leader: 0.66, kids: [6, 7, 7], angle: [0.58, 0.72, 0.8], len: [0.6, 0.5, 0.42], up: [0.04, 0.03, 0.0, -0.02], wob: [0.05, 0.14, 0.24, 0.3], outline: (t) => 0.95 - 0.4 * t, bark: 'platanus' },
  Acer: { fork: 0.3, leader: 0.6, kids: [7, 7, 7], angle: [0.8, 0.75, 0.75], len: [0.55, 0.5, 0.44], up: [0.03, 0.03, 0.02, 0.0], wob: [0.08, 0.2, 0.26, 0.3], outline: (t) => 1.0 - 0.4 * t, bark: 'acer' },
  Prunus: { fork: 0.26, leader: 0.45, kids: [5, 7, 7], angle: [0.55, 0.7, 0.7], len: [0.72, 0.5, 0.42], up: [0.06, 0.05, 0.03, 0.0], wob: [0.08, 0.2, 0.26, 0.3], outline: (t) => 1.0 - 0.2 * t, bark: 'prunus' },
  Alnus: { fork: 0.18, leader: 0.97, kids: [14, 6, 6], angle: [1.15, 0.8, 0.75], len: [0.34, 0.5, 0.42], up: [0.03, -0.01, 0.0, 0.0], wob: [0.03, 0.12, 0.2, 0.26], outline: (t) => 1.0 - 0.85 * t, bark: 'prunus' },
};

export function habitOf(tree) {
  const g = tree.genre || (tree.espece || '').split(' ')[0];
  if (HABITS[g]) return g;
  if (/Betula|Carpinus|Celtis|Ulmus|Fraxinus|Gleditsia|Sophora|Styphnolobium|Zelkova|Ginkgo/.test(g)) return 'Acer';
  if (/Pyrus|Malus|Cercis|Koelreuteria|Magnolia/.test(g)) return 'Prunus';
  if (/Populus|Liquidambar|Liriodendron|Pinus|Cedrus|Taxus/.test(g)) return 'Alnus';
  return 'Tilia';
}

// Trees still in leaf all winter.
export function evergreen(tree) {
  return /ilex|Pinus|Cedrus|Taxus|grandiflora|Cupressus|Ligustrum|Photinia|Laurus/.test(`${tree.genre} ${tree.espece}`);
}

// Deciduous crowns are bare from December to early April (Lyon).
export function bare(date) {
  const m = date.getMonth(), d = date.getDate();
  return m === 11 || m <= 2 || (m === 3 && d < 10);
}

const REF_H = 12;

export function growTree(habitName, seed, { leaves = false } = {}) {
  const h = HABITS[habitName];
  const r = rng(seed * 7919 + 17);
  const mk = () => ({ pos: [], nor: [], uv: [], col: [], idx: [] });
  const wood = mk(), fine = mk(); // fine: the last order, drawn near the camera only
  const cards = { pos: [], nor: [], uv: [], idx: [] };
  const BARK = 0.7; // metres of bark per texture repeat
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const centre = v3(0, REF_H * 0.62, 0);

  // A tube along points with radii, frames carried along the curve.
  const tube = (pts, rad, radial, shade, wood) => {
    const base = wood.pos.length / 3;
    let n = null;
    let v = 0;
    const uRep = Math.max(1, Math.round((2 * Math.PI * rad[0]) / BARK));
    for (let i = 0; i < pts.length; i++) {
      const t = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
      if (!n) n = Math.abs(t.y) < 0.9 ? v3(0, 1, 0).cross(t).normalize() : v3(1, 0, 0).cross(t).normalize();
      n.sub(t.clone().multiplyScalar(n.dot(t))).normalize();
      const b = t.clone().cross(n);
      if (i > 0) v += pts[i].distanceTo(pts[i - 1]) / BARK;
      // Darker low on the trunk and deep inside the crown.
      const p = pts[i];
      const ao = shade * (0.55 + 0.45 * Math.min(1, p.y / (REF_H * 0.3))) * (0.75 + 0.25 * Math.min(1, p.distanceTo(centre) / (REF_H * 0.35)));
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const dx = n.x * Math.cos(a) + b.x * Math.sin(a), dy = n.y * Math.cos(a) + b.y * Math.sin(a), dz = n.z * Math.cos(a) + b.z * Math.sin(a);
        wood.pos.push(p.x + dx * rad[i], p.y + dy * rad[i], p.z + dz * rad[i]);
        wood.nor.push(dx, dy, dz);
        wood.uv.push((j / radial) * uRep, v);
        wood.col.push(ao, ao, ao);
      }
    }
    const row = radial + 1;
    for (let i = 0; i < pts.length - 1; i++)
      for (let j = 0; j < radial; j++) {
        const a = base + i * row + j, c = a + row;
        wood.idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
  };

  // A card hanging from p along dir, w wide and l long, normal out of the crown.
  const card = (p, dir, l, w) => {
    const side = v3(r() - 0.5, r() - 0.5, r() - 0.5).cross(dir).normalize().multiplyScalar(w / 2);
    const out = p.clone().sub(centre).normalize();
    const fn = side.clone().cross(dir).normalize();
    if (fn.dot(out) < 0) fn.negate();
    const nn = fn.multiplyScalar(0.4).add(out.multiplyScalar(0.6)).normalize();
    const tip = p.clone().addScaledVector(dir, l);
    const base = cards.pos.length / 3;
    for (const [q, u, vv] of [[p.clone().sub(side), 0, 0], [p.clone().add(side), 1, 0], [tip.clone().add(side), 1, 1], [tip.clone().sub(side), 0, 1]]) {
      cards.pos.push(q.x, q.y, q.z);
      cards.nor.push(nn.x, nn.y, nn.z);
      cards.uv.push(u, vv);
    }
    cards.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const RADIAL = [12, 7, 5, 3];
  const SEGS = [12, 8, 6, 3];
  const rotate = (dir, angle) => {
    // A direction at `angle` from dir, around it at a random azimuth.
    const ax = Math.abs(dir.y) < 0.9 ? v3(0, 1, 0).cross(dir).normalize() : v3(1, 0, 0).cross(dir).normalize();
    ax.applyAxisAngle(dir, r() * Math.PI * 2);
    return dir.clone().applyAxisAngle(ax, angle).normalize();
  };

  const branch = (level, start, dir, len, r0, azimuth) => {
    const segs = SEGS[level];
    const pts = [start.clone()];
    const rad = [r0];
    const tipR = level === 3 ? 0.004 : r0 * (level === 0 ? 0.25 : 0.3);
    const d = dir.clone();
    const p = start.clone();
    for (let i = 1; i <= segs; i++) {
      d.x += (r() - 0.5) * h.wob[level];
      d.y += (r() - 0.5) * h.wob[level] * 0.6 + h.up[level];
      d.z += (r() - 0.5) * h.wob[level];
      // Long thin branches sag at their end.
      if (level >= 2) d.y -= (len / REF_H) * 0.12 * (i / segs);
      d.normalize();
      p.addScaledVector(d, len / segs);
      if (p.y < 0.5) p.y = 0.5;
      pts.push(p.clone());
      const t = i / segs;
      rad.push(r0 + (tipR - r0) * Math.pow(t, level === 0 ? 0.8 : 1));
    }
    tube(pts, rad, RADIAL[level], level === 0 ? 1 : 0.95, level === 3 ? fine : wood);

    if (level === 3) {
      // Twigs (or leaves) along the last third and at the tip.
      const n = 3;
      for (let k = 0; k < n; k++) {
        const i = Math.max(1, Math.round(segs * (0.5 + 0.5 * ((k + r() * 0.5) / n))));
        const q = pts[Math.min(i, segs)];
        const dd = rotate(q.clone().sub(pts[i - 1]).normalize(), 0.3 + r() * 0.5);
        if (leaves) card(q, dd, 0.9 + r() * 0.4, 0.9 + r() * 0.3);
        else card(q, dd, 0.75 + r() * 0.4, 0.5 + r() * 0.25);
      }
      return;
    }
    const kids = h.kids[level];
    const from = level === 0 ? h.fork / h.leader : 0.18;
    for (let k = 0; k < kids; k++) {
      const t = from + (1 - from) * Math.min(0.97, (k + 0.3 + r() * 0.5) / kids);
      const i = t * segs, i0 = Math.floor(i), f = i - i0;
      const at = pts[i0].clone().lerp(pts[Math.min(i0 + 1, segs)], f);
      const pd = pts[Math.min(i0 + 1, segs)].clone().sub(pts[i0]).normalize();
      // Spiral around the parent (golden angle) so limbs fill the crown.
      const ax = Math.abs(pd.y) < 0.9 ? v3(0, 1, 0).cross(pd).normalize() : v3(1, 0, 0).cross(pd).normalize();
      ax.applyAxisAngle(pd, azimuth + k * 2.39996 + (r() - 0.5) * 0.6);
      const a = h.angle[level] * (0.75 + r() * 0.5);
      const cd = pd.clone().applyAxisAngle(ax, a).normalize();
      let cl = len * h.len[level] * (0.8 + r() * 0.4);
      if (level === 0) cl = REF_H * h.len[0] * h.outline((t - from) / (1 - from)) * (0.85 + r() * 0.3);
      else cl *= 1 - 0.45 * t;
      const cr = Math.max(0.006, (r0 + (tipR - r0) * t) * (level === 0 ? 0.55 : 0.6));
      branch(level + 1, at, cd, cl, cr, r() * 6.28);
    }
  };

  const lean = v3((r() - 0.5) * 0.06, 1, (r() - 0.5) * 0.06).normalize();
  branch(0, v3(0, 0, 0), lean, REF_H * h.leader, 0.0135 * REF_H, r() * 6.28);

  const geo = (g, withCol) => {
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    if (withCol) out.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
    out.setIndex(g.idx);
    return out;
  };
  const w = geo(wood, true), f = geo(fine, true), c = geo(cards, false);
  // Normalise to a height of 1; report the crown's width at that scale.
  w.computeBoundingBox();
  c.computeBoundingBox();
  const box = w.boundingBox.clone().union(c.boundingBox);
  const s = 1 / box.max.y;
  for (const g of [w, f, c]) g.scale(s, s, s);
  const crown = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * s;
  for (const g of [w, f, c]) g.computeBoundingSphere();
  return { wood: w, fine: f, cards: c, crown };
}

// Bare twigs: brooms forking four times, drawn dark on transparent. The
// mips are box filtered by hand with the colour weighted by alpha (a canvas
// keeps black under transparent texels): far away the strokes average into
// the translucent haze of a winter crown, blended, not alpha tested.
export function twigTexture() {
  const W = 256, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const r = rng(5);
  x.lineCap = 'round';
  const draw = (px, py, a, len, wid, depth) => {
    const ex = px + Math.sin(a) * len, ey = py - Math.cos(a) * len;
    const mx = (px + ex) / 2 + (r() - 0.5) * len * 0.25, my = (py + ey) / 2;
    const l = 20 + depth * 3 + r() * 6;
    x.strokeStyle = `hsl(26, 20%, ${l}%)`;
    x.lineWidth = wid;
    x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(mx, my, ex, ey); x.stroke();
    if (depth >= 4) {
      x.fillStyle = `hsl(24, 24%, ${l - 4}%)`;
      x.beginPath(); x.arc(ex, ey, wid * 0.9, 0, 6.3); x.fill();
      return;
    }
    const n = depth < 2 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const t = 0.35 + 0.6 * ((k + r() * 0.6) / n);
      const sx = px + (ex - px) * t, sy = py + (ey - py) * t;
      draw(sx, sy, a + (k % 2 ? 1 : -1) * (0.3 + r() * 0.5), len * (0.55 + r() * 0.2) * (1.1 - t * 0.4), wid * 0.62, depth + 1);
    }
    draw(ex, ey, a + (r() - 0.5) * 0.4, len * 0.5, wid * 0.65, depth + 1);
  };
  for (let k = 0; k < 3; k++) draw(W / 2 + (k - 1) * 14, H - 2, (k - 1) * 0.25, 190 + r() * 40, 5.5 - k * 0.8, 0);
  const src = x.getImageData(0, 0, W, H).data;
  // Level 0 as floats, premultiplied, rows flipped (v = 0 at the card's foot).
  let w = W, h = H;
  let pm = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let i = 0; i < W; i++) {
      const s0 = ((H - 1 - y) * W + i) * 4, d = (y * W + i) * 4, a = src[s0 + 3] / 255;
      pm[d] = (src[s0] / 255) * a; pm[d + 1] = (src[s0 + 1] / 255) * a; pm[d + 2] = (src[s0 + 2] / 255) * a; pm[d + 3] = a;
    }
  const levels = [];
  const emit = () => {
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const a = pm[i * 4 + 3];
      const k = a > 1e-4 ? 255 / a : 0;
      data[i * 4] = a > 1e-4 ? Math.min(255, pm[i * 4] * k) : 68;
      data[i * 4 + 1] = a > 1e-4 ? Math.min(255, pm[i * 4 + 1] * k) : 61;
      data[i * 4 + 2] = a > 1e-4 ? Math.min(255, pm[i * 4 + 2] * k) : 55;
      data[i * 4 + 3] = Math.round(a * 255);
    }
    levels.push({ data, width: w, height: h });
  };
  emit();
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
    const out = new Float32Array(nw * nh * 4);
    for (let y = 0; y < nh; y++)
      for (let i = 0; i < nw; i++)
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sum += pm[((Math.min(h - 1, y * 2 + dy)) * w + Math.min(w - 1, i * 2 + dx)) * 4 + c];
          out[(y * nw + i) * 4 + c] = sum / 4;
        }
    pm = out; w = nw; h = nh;
    emit();
  }
  const t = new THREE.DataTexture(levels[0].data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.mipmaps = levels;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
