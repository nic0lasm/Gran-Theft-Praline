// Rebuilds the two faces of a bridge from the photomesh (driven by
// bridges.cjs): its arches, spandrels, cornices and piers as the Métropole
// photographed them in 2023, and the vaults under the arches that no
// aerial picture sees.
//
// Each long side of the bridge is photographed square on (orthographic
// colour and depth, as the landmarks: bake.js). Only what lies close to the
// face is kept: the photomesh drapes a curtain from every arch down to the
// water, which stands back from the face; it goes, and so do the far bank,
// the boats and the trees seen through the openings. Where an opening runs
// down to the water a vault closes it: a soffit across the bridge at the
// height of the arch, and jambs at its ends (the piers' sides). The deck,
// its kerbs and its parapets stay the game's own (riverScene.js).

import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { loadTiles, shoot, balance, median } from './bake.js';

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// Height of the photomesh straight below (x, z) from above: the deck's road
// along the bridge's axis and the water beside it.
function topDepth(B, A, N) {
  const len = B.l1 - B.l0 + 2 * B.margin + 30, wid = B.w1 - B.w0 + 30, top = 40;
  const v = { fwd: v3(0, -1, 0), up: A.clone(), origin: v3(B.cx, top, B.cz).addScaledVector(A, (B.l0 + B.l1) / 2).addScaledVector(N, (B.w0 + B.w1) / 2),
    w: wid, h: len, near: 1, far: 60, pw: Math.round(wid / 0.25), ph: Math.round(len / 0.25) };
  v.right = new THREE.Vector3().crossVectors(v.fwd, v.up).normalize();
  const s = shoot(v);
  // y at (along, across) from the bridge's centre line
  return (l, w) => {
    const i = Math.round((w - (B.w0 + B.w1) / 2 + wid / 2) / 0.25), j = Math.round((len / 2 - (l - (B.l0 + B.l1) / 2)) / 0.25);
    if (i < 0 || j < 0 || i >= v.pw || j >= v.ph) return NaN;
    const d = s.depth[j * v.pw + i];
    return Number.isNaN(d) ? NaN : top - d;
  };
}

window.bakeBridge = async (B, tiles) => {
  await MeshoptSimplifier.ready;
  await loadTiles(tiles);
  const A = v3(B.ax, 0, B.az), N = v3(-B.az, 0, B.ax);
  const mid = (B.l0 + B.l1) / 2, len = B.l1 - B.l0 + 2 * B.margin;
  const report = { id: B.id };

  // The real heights: the road on the deck (median along the middle
  // third), the water (beside the bridge, both sides).
  const yAt = topDepth(B, A, N);
  const road = [], water = [];
  for (let l = B.l0 + (B.l1 - B.l0) / 3; l < B.l1 - (B.l1 - B.l0) / 3; l += 1) {
    const y = yAt(l, (B.w0 + B.w1) / 2);
    if (!Number.isNaN(y)) road.push(y);
    for (const w of [B.w0 - 8, B.w1 + 8]) { const yw = yAt(l, w); if (!Number.isNaN(yw)) water.push(yw); }
  }
  report.profile = [];
  for (let l = B.l0 - 10; l <= B.l1 + 10; l += 10) report.profile.push([Math.round(l), +yAt(l, (B.w0 + B.w1) / 2).toFixed(2)]);
  // The road along the bridge (every metre, median over 5 m): the game
  // lays the faces so that this line meets its own deck.
  const prof = [];
  for (let l = Math.floor(B.l0) - 6; l <= Math.ceil(B.l1) + 6; l++) prof.push(yAt(l, (B.w0 + B.w1) / 2));
  for (let q = 0; q < prof.length; q++) {
    if (!Number.isNaN(prof[q])) continue;
    let a = q, b = q;
    while (a >= 0 && Number.isNaN(prof[a])) a--;
    while (b < prof.length && Number.isNaN(prof[b])) b++;
    prof[q] = a < 0 ? prof[b] : b >= prof.length ? prof[a] : prof[a] + ((prof[b] - prof[a]) * (q - a)) / (b - a);
  }
  const roadAt = (l) => {
    const c = Math.max(0, Math.min(prof.length - 1, Math.round(l) - (Math.floor(B.l0) - 6))), vals = [];
    for (let q = Math.max(0, c - 2); q <= Math.min(prof.length - 1, c + 2); q++) if (!Number.isNaN(prof[q])) vals.push(prof[q]);
    return vals.length ? median(vals) : NaN;
  };
  const deckY = B.deckY ?? median(road), waterY = B.waterY ?? median(water);
  report.deckY = +deckY.toFixed(2);
  report.waterY = +waterY.toFixed(2);
  // The faces run from below the water up to the deck's edge (B.cut above
  // the road: the top of the cornice, under the game's parapet).
  const y0 = waterY - 1, y1 = deckY + B.cut;
  const px = Math.max(B.px, len / 4000), D = 40;
  const sides = [];
  for (const [name, d, w] of [['amont', N.clone(), B.w0], ['aval', N.clone().negate(), B.w1]]) {
    const face = v3(B.cx, (y0 + y1) / 2, B.cz).addScaledVector(A, mid).addScaledVector(N, w);
    const v = { name, fwd: d, up: v3(0, 1, 0), origin: face.clone().addScaledVector(d, -D), w: len, h: y1 - y0,
      near: D - B.front, far: D + B.deep, pw: Math.round(len / px), ph: Math.round((y1 - y0) / px), side: true };
    v.right = new THREE.Vector3().crossVectors(v.fwd, v.up).normalize();
    sides.push({ v, w, shot: shoot(v) });
  }
  // The sunlit face sets the colour of the stone for both.
  const medOf = (shot) => [0, 1, 2].map((ch) => {
    const dd = shot.canvas.getContext('2d').getImageData(0, 0, shot.canvas.width, shot.canvas.height).data, vals = [];
    for (let k = 0; k < shot.depth.length; k += 5) if (!Number.isNaN(shot.depth[k])) vals.push(dd[k * 4 + ch]);
    vals.sort((p, q) => p - q);
    return vals[vals.length >> 1];
  });
  const meds = sides.map((s) => medOf(s.shot));
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const sunny = B.reference ? sides.findIndex((s) => s.v.name === B.reference) : (lum(meds[0]) > lum(meds[1]) ? 0 : 1);
  report.reference = sides[sunny].v.name;
  for (let k = 0; k < 2; k++) if (k !== sunny) report[`gain-${sides[k].v.name}`] = balance(sides[k].shot.canvas, sides[k].shot.depth, meds[sunny]).gain.map((g) => +g.toFixed(2));

  // The stone as the game's parapets wear it: the mean colour of the sunny
  // face's lighter pixels (between the 60th and 90th percentiles of
  // brightness: lit stone, not the shade under the cornices nor glare).
  {
    const shot = sides[sunny].shot, dd = shot.canvas.getContext('2d').getImageData(0, 0, shot.canvas.width, shot.canvas.height).data, px = [];
    for (let k = 0; k < shot.depth.length; k += 3) if (!Number.isNaN(shot.depth[k])) px.push([dd[k * 4], dd[k * 4 + 1], dd[k * 4 + 2]]);
    const ls = px.map(lum).sort((p, q) => p - q), lo = ls[Math.floor(ls.length * 0.6)], hi = ls[Math.floor(ls.length * 0.9)];
    const sel = px.filter((c) => lum(c) >= lo && lum(c) <= hi);
    report.stone = [0, 1, 2].map((ch) => Math.round(sel.reduce((a, c) => a + c[ch], 0) / Math.max(1, sel.length)));
  }

  const root = new THREE.Group();
  root.name = B.id;
  const cellW = B.step;
  for (let k = 0; k < 2; k++) {
    const { v, shot } = sides[k];
    const s = Math.max(1, Math.round(B.step / px)), nx = Math.floor(v.pw / s), ny = Math.floor(v.ph / s);
    const pxh = v.h / v.ph, pxw = v.w / v.pw;
    const rowY = (j) => v.origin.y + v.h / 2 - (j * s + s / 2) * pxh;
    // Raw depth per cell (relative to the face's plane at D).
    const raw = new Float32Array(nx * ny).fill(NaN);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const vals = [];
      for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) {
        const z = shot.depth[(j * s + b) * v.pw + i * s + a];
        if (!Number.isNaN(z)) vals.push(z - D);
      }
      if (vals.length * 2 > s * s) raw[j * nx + i] = median(vals);
    }
    // The face's own plane in each column: the median depth of the band
    // just under the deck (cornice and spandrels), smoothed along the
    // bridge (a curved bridge, a bowed face).
    const band = new Float32Array(nx).fill(NaN);
    for (let i = 0; i < nx; i++) {
      const vals = [];
      for (let j = 0; j < ny; j++) {
        const y = rowY(j), z = raw[j * nx + i];
        if (y < deckY - 0.2 && y > deckY - B.band && !Number.isNaN(z) && z > -B.front && z < B.deep - 1) vals.push(z);
      }
      // (the nearest fifth: the face, not what is seen past its holes)
      if (vals.length >= 3) { vals.sort((p, q) => p - q); band[i] = vals[Math.floor(vals.length * 0.2)]; }
    }
    const plane = new Float32Array(nx);
    const R = Math.round(6 / cellW);
    for (let i = 0; i < nx; i++) {
      const vals = [];
      for (let a = Math.max(0, i - R); a <= Math.min(nx - 1, i + R); a++) if (!Number.isNaN(band[a])) vals.push(band[a]);
      plane[i] = vals.length ? median(vals) : 0;
    }
    // Kept: within B.front in front of that plane (cutwaters, cornices) and
    // B.thick behind it (recessed arcades, the reveals of the arches).
    const grid = new Float32Array(nx * ny).fill(NaN);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const z = raw[j * nx + i] - plane[i];
      if (!Number.isNaN(z) && z > -B.front && z < B.thick) grid[j * nx + i] = raw[j * nx + i];
    }
    // Below the water level of the game nothing matters, but the faces
    // go down to the real water (WATER below): kept as photographed.
    // Islands (a boat, a swimmer, a pontoon seen in an opening) go: only
    // what joins the deck band stays.
    const seen = new Uint8Array(nx * ny), stack = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      if (rowY(j) < deckY - B.band) break;
      if (!Number.isNaN(grid[j * nx + i])) { seen[j * nx + i] = 1; stack.push(j * nx + i); }
    }
    while (stack.length) {
      const c = stack.pop(), i = c % nx, j = (c - i) / nx;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + a, jj = j + b, cc = jj * nx + ii;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny || seen[cc] || Number.isNaN(grid[cc])) continue;
        seen[cc] = 1; stack.push(cc);
      }
    }
    for (let c = 0; c < nx * ny; c++) if (!seen[c]) grid[c] = NaN;
    Object.assign(sides[k], { grid, plane, nx, ny, s, pxh, pxw, rowY });
  }

  // The arches. Under each one the photomesh hangs a curtain from the
  // intrados to the water, dark (in the arch's shadow) and falling back
  // from the face. On the sunlit face each column is scanned up from the
  // water: the opening runs while the cells are empty, stand back more
  // than B.curtain or are darker than B.dark of the face's stone; the
  // first run of three cells of light stone on the face (0.3 m) is the
  // arch. Smoothed along the bridge, that line is the intrados for both
  // faces (a bridge's arches are the same on its two sides). An opening
  // less than B.minOpen above the real water is a pier's foot.
  const ref = sides[sunny];
  const along = (sd, i) => mid + sd.v.right.dot(A) * (-sd.v.w / 2 + (i + 0.5) * sd.s * sd.pxw);
  const colOf = (sd, l) => Math.floor(((l - mid) * sd.v.right.dot(A) + sd.v.w / 2) / (sd.s * sd.pxw));
  const img = ref.shot.canvas.getContext('2d').getImageData(0, 0, ref.v.pw, ref.v.ph).data;
  const lumAt = (i, j) => {
    let t = 0, n = 0;
    for (let b = 0; b < ref.s; b++) for (let a = 0; a < ref.s; a++) {
      const q = ((j * ref.s + b) * ref.v.pw + i * ref.s + a) * 4;
      t += 0.2126 * img[q] + 0.7152 * img[q + 1] + 0.0722 * img[q + 2]; n++;
    }
    return t / n;
  };
  // The stone's brightness: the median of the deck band.
  const bandLum = [];
  for (let i = 0; i < ref.nx; i += 3) for (let j = 0; j < ref.ny; j++) {
    const y = ref.rowY(j);
    if (y < deckY - 0.3 && y > deckY - B.band && !Number.isNaN(ref.grid[j * ref.nx + i])) bandLum.push(lumAt(i, j));
  }
  const stoneLum = median(bandLum);
  report.stoneLum = Math.round(stoneLum);
  const edge = new Float32Array(ref.nx).fill(NaN);
  for (let i = 0; i < ref.nx; i++) {
    let j = ref.ny - 1, run = 0;
    for (; j >= 0; j--) {
      const z = ref.grid[j * ref.nx + i];
      const face = !Number.isNaN(z) && z - ref.plane[i] < B.curtain && lumAt(i, j) > B.dark * stoneLum;
      run = face ? run + 1 : 0;
      if (run >= 3) break;
    }
    if (j < 0) continue;
    edge[i] = ref.rowY(j + 2) - (ref.s * ref.pxh) / 2;
  }
  // Smoothing: a median over B.smoothArch m, then openings are the runs of
  // columns clear of the water by B.minOpen, at least B.minSpan long.
  const Rm = Math.max(1, Math.round(B.smoothArch / 2 / B.step));
  const sm = new Float32Array(ref.nx).fill(NaN);
  for (let i = 0; i < ref.nx; i++) {
    const vals = [];
    for (let a = Math.max(0, i - Rm); a <= Math.min(ref.nx - 1, i + Rm); a++) if (!Number.isNaN(edge[a])) vals.push(edge[a]);
    if (vals.length) sm[i] = median(vals);
  }
  // Over the water only (the river's outline, farCity.json): the ends of
  // a bridge stand over the quais, which are the game's.
  const inRing = (x, z, r) => {
    let c = false;
    for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
      const [ax, az] = r[a], [bx, bz] = r[b];
      if ((az > z) !== (bz > z) && x < ax + ((z - az) * (bx - ax)) / (bz - az)) c = !c;
    }
    return c;
  };
  const wet = (l) => {
    const x = B.cx + A.x * l + N.x * (B.w0 + B.w1) / 2, z = B.cz + A.z * l + N.z * (B.w0 + B.w1) / 2;
    return B.water.some((r) => inRing(x, z, r)) && !B.holes.some((r) => inRing(x, z, r));
  };
  const open = (i) => !Number.isNaN(sm[i]) && sm[i] - waterY >= B.minOpen && wet(along(ref, i));
  const arches = [];
  for (let i = 0; i < ref.nx;) {
    if (!open(i)) { i++; continue; }
    let e = i;
    while (e + 1 < ref.nx && open(e + 1)) e++;
    if ((e - i + 1) * B.step >= B.minSpan) {
      const la = along(ref, i), lb = along(ref, e);
      arches.push({ l0: Math.min(la, lb), l1: Math.max(la, lb), cols: [i, e] });
    }
    i = e + 1;
  }
  // (manual arches, when the pictures mislead: [[l0, l1], ...] along the
  // axis from the centre)
  const spans = B.arches ? B.arches.map(([l0, l1]) => ({ l0, l1 })) : arches;
  // The intrados at l: the smoothed edge, within a span.
  const intrados = (l) => {
    if (!spans.some((sp) => l >= sp.l0 && l <= sp.l1)) return NaN;
    const i = colOf(ref, l);
    return i >= 0 && i < ref.nx ? sm[i] : NaN;
  };
  report.arches = spans.map((sp) => [+sp.l0.toFixed(1), +sp.l1.toFixed(1), +Math.max(...Array.from({ length: 20 }, (_, q) => intrados(sp.l0 + ((q + 0.5) / 20) * (sp.l1 - sp.l0))).filter((y) => !Number.isNaN(y))).toFixed(2)]);
  for (let k = 0; k < 2; k++) {
    const sd = sides[k];
    for (let i = 0; i < sd.nx; i++) {
      const l = along(sd, i);
      if (wet(l)) continue;
      for (let j = 0; j < sd.ny; j++) if (sd.rowY(j) < roadAt(l) - B.landCut) sd.grid[j * sd.nx + i] = NaN;
    }
  }
  const soffitAt = [{}, {}];
  for (let k = 0; k < 2; k++) {
    const sd = sides[k];
    for (let i = 0; i < sd.nx; i++) {
      const l = along(sd, i), y = intrados(l);
      if (Number.isNaN(y)) continue;
      soffitAt[k][Math.round(l / cellW)] = y;
      for (let j = 0; j < sd.ny; j++) if (sd.rowY(j) < y) sd.grid[j * sd.nx + i] = NaN;
    }
  }

  for (let k = 0; k < 2; k++) {
    const { v, shot, grid, plane, nx, ny, s, pxh, pxw, rowY } = sides[k];
    // Plane flattening as for the landmarks (planeTol): the photomesh
    // wobbles; what lies near the plane is laid on it.
    for (let c = 0; c < nx * ny; c++) {
      const i = c % nx, z = grid[c];
      if (Number.isNaN(z)) continue;
      const d = z - plane[i], t = Math.min(1, Math.max(0, (Math.abs(d) - B.planeTol / 2) / (B.planeTol / 2)));
      grid[c] = plane[i] + d * t * t * (3 - 2 * t);
    }
    // Mesh of the face.
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
    const P = new THREE.Vector3();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i, cx = i * s + s / 2, cy = j * s + s / 2;
      P.copy(v.origin).addScaledVector(v.right, -v.w / 2 + cx * pxw).addScaledVector(v.up, v.h / 2 - cy * pxh).addScaledVector(v.fwd, D + (Number.isNaN(grid[c]) ? 0 : grid[c]));
      pos[c * 3] = P.x; pos[c * 3 + 1] = P.y; pos[c * 3 + 2] = P.z;
      uv[c * 2] = cx / v.pw; uv[c * 2 + 1] = cy / v.ph;
    }
    // The lowest cell kept in a column under an arch is laid on the
    // intrados (no stair steps along the arch), its picture with it.
    for (let i = 0; i < nx; i++) {
      const y = intrados(along(sides[k], i));
      if (Number.isNaN(y)) continue;
      let j = ny - 1;
      while (j >= 0 && Number.isNaN(grid[j * nx + i])) j--;
      if (j < 0 || rowY(j) - y > 1.5 * s * pxh) continue;
      const c = j * nx + i;
      pos[c * 3 + 1] = y;
      uv[c * 2 + 1] = (v.origin.y + v.h / 2 - y) / v.h;
    }
    const index = [];
    const tri = (a, b, c) => {
      const za = grid[a], zb = grid[b], zc = grid[c];
      if (Number.isNaN(za) || Number.isNaN(zb) || Number.isNaN(zc)) return;
      if (Math.max(za, zb, zc) - Math.min(za, zb, zc) > B.maxJump) return;
      index.push(a, b, c);
    };
    for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
      const c = j * nx + i;
      tri(c, c + nx, c + 1);
      tri(c + 1, c + nx, c + nx + 1);
    }
    let idx = new Uint32Array(index);
    const before = idx.length / 3;
    if (idx.length) [idx] = MeshoptSimplifier.simplify(idx, pos, 3, 0, B.error, ['ErrorAbsolute', 'LockBorder']);
    const remap = new Int32Array(nx * ny).fill(-1);
    let count = 0;
    for (const i of idx) if (remap[i] < 0) remap[i] = count++;
    const p2 = new Float32Array(count * 3), u2 = new Float32Array(count * 2);
    for (let i = 0; i < nx * ny; i++) {
      if (remap[i] < 0) continue;
      p2.set(pos.subarray(i * 3, i * 3 + 3), remap[i] * 3);
      u2.set(uv.subarray(i * 2, i * 2 + 2), remap[i] * 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(p2, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(u2, 2));
    geo.setIndex(new THREE.BufferAttribute(idx.map((i) => remap[i]), 1));
    geo.computeVertexNormals();
    const tex = new THREE.CanvasTexture(shot.canvas);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.mimeType = 'image/jpeg';
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 });
    mat.name = `${B.id}-${v.name}`;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${B.id}-${v.name}`;
    root.add(mesh);
    report[v.name] = { px: [v.pw, v.ph], tris: [before, idx.length / 3] };
  }

  // The vaults: along the bridge, wherever both faces (or one) open down
  // to the water, a soffit across at the arch's height, and jambs where an
  // opening starts or stops. Positions at the faces' planes.
  const faceAt = (k, u) => {
    const { v, plane, nx, s } = sides[k], pxw = v.w / v.pw;
    const i = Math.max(0, Math.min(nx - 1, Math.floor(((u * cellW - mid) * v.right.dot(A) + v.w / 2) / (s * pxw))));
    return D + plane[i];
  };
  const point = (k, l, y) => {
    const { v } = sides[k];
    // along l from the centre on the bridge's axis; at the face's depth
    const base = v3(B.cx, y, B.cz).addScaledVector(A, l);
    const at = sides[k].w;
    return base.addScaledVector(N, at).addScaledVector(v.fwd, faceAt(k, l / cellW) - D);
  };
  const vp = [];
  const quad = (p, q, r, t) => { for (const x of [p, q, r, p, r, t]) vp.push(x.x, x.y, x.z); };
  const bottom = waterY - 0.8;
  for (const sp of spans) {
    const n = Math.max(2, Math.ceil((sp.l1 - sp.l0) / 0.25));
    const at = (q) => { const l = sp.l0 + ((sp.l1 - sp.l0) * q) / n; return [l, intrados(l)]; };
    let [la, ya] = at(0);
    if (Number.isNaN(ya)) ya = bottom;
    // jamb at the start, soffit strips, jamb at the end (seen from the opening)
    quad(point(0, la, ya), point(1, la, ya), point(1, la, bottom), point(0, la, bottom));
    for (let q = 1; q <= n; q++) {
      let [lb, yb] = at(q);
      if (Number.isNaN(yb)) yb = ya;
      quad(point(0, la, ya), point(1, la, ya), point(1, lb, yb), point(0, lb, yb));
      la = lb; ya = yb;
    }
    quad(point(0, la, ya), point(0, la, bottom), point(1, la, bottom), point(1, la, ya));
  }
  if (vp.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3));
    // (faces made both ways round: the soffit is seen from below, the jambs
    // from the opening; the game draws this mesh double sided)
    g.computeVertexNormals();
    const uvs = new Float32Array((vp.length / 3) * 2);
    for (let i = 0; i < vp.length / 3; i++) { uvs[i * 2] = (vp[i * 3] + vp[i * 3 + 2]) / 4; uvs[i * 2 + 1] = vp[i * 3 + 1] / 4; }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    // The stone of the vault: the faces' median colour, in the shade.
    const c = meds[sunny].map((x) => Math.round(x * 0.62));
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(`rgb(${c[0]},${c[1]},${c[2]})`), roughness: 0.95, side: THREE.DoubleSide });
    mat.name = `${B.id}-voute`;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = `${B.id}-voute`;
    root.add(mesh);
    report.vault = vp.length / 9;
  }
  // Heights from the road above (deck-relative): the game lays the faces
  // under its own deck, level or not (a hump of 2 m on pont Wilson).
  const C = v3(B.cx, 0, B.cz);
  root.traverse((m) => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - roadAt((p.getX(i) - C.x) * A.x + (p.getZ(i) - C.z) * A.z));
    p.needsUpdate = true;
    m.geometry.computeVertexNormals();
    m.geometry.computeBoundingBox();
  });
  report.relative = true;
  report.waterRel = [+(waterY - roadAt(B.l0)).toFixed(2), +(waterY - roadAt((B.l0 + B.l1) / 2)).toFixed(2), +(waterY - roadAt(B.l1)).toFixed(2)];
  report.frame = { cx: +B.cx.toFixed(2), cz: +B.cz.toFixed(2), ax: +B.ax.toFixed(5), az: +B.az.toFixed(5), l0: +B.l0.toFixed(1), l1: +B.l1.toFixed(1), w0: +B.w0.toFixed(2), w1: +B.w1.toFixed(2) };
  report.spans = spans.map((sp) => [+sp.l0.toFixed(1), +sp.l1.toFixed(1)]);
  const glb = await new GLTFExporter().parseAsync(root, { binary: true });
  const bytes = new Uint8Array(glb);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const previews = {};
  for (const sd of sides) previews[sd.v.name] = sd.shot.canvas.toDataURL('image/jpeg', 0.85);
  return { glb: btoa(bin), report, previews };
};

window.ready = true;
