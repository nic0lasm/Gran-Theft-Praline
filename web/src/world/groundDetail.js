// Close-up detail for the ground: the big ground map (3 px per metre) keeps
// the layout and the road markings, and a world-space detail layer chosen
// per cell (asphalt grain, paving stones, Bellecour gravel, grass) adds
// colour variation and relief near the camera. A signed distance texture
// (walls, curb line) adds grime at the foot of the walls, granite curbs,
// tyre tracks and oil drips, gutters, manholes and drain grates.

import * as THREE from 'three';
import { makeRng } from '../util.js';
import { deriveNormalMap, groundCells } from './textures.js';

const TILE = 512;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Each tile is a modulator around mid grey (0.5 = no change).
// Asphalt: a dark binder with the aggregate showing through, small light
// stones packed side by side (each a little warm or cool, a few white),
// open pores between them, then patched repairs and a few cracks. The
// stones are what catch the light (the normal map is derived from the
// brightness: light = raised), not the pores.
function drawAsphalt(x, ox, oy, r) {
  x.fillStyle = '#646464'; x.fillRect(ox, oy, TILE, TILE);
  for (let k = 0; k < 52000; k++) {
    const v = 112 + r() * 82, t = (r() - 0.5) * 14, w = 1 + r() * 2.2, h = 1 + r() * 2.2;
    x.fillStyle = `rgb(${Math.round(v + t)},${Math.round(v)},${Math.round(v - t * 0.8)})`;
    const px = ox + r() * (TILE - 3), py = oy + r() * (TILE - 3);
    x.fillRect(px, py, w, h);
    if (r() < 0.5) x.fillRect(px + (r() - 0.5) * 2, py + (r() - 0.5) * 2, w * 0.7, h * 0.7);
  }
  for (let k = 0; k < 1800; k++) {
    const v = 200 + r() * 40;
    x.fillStyle = `rgb(${v},${v},${v - 6})`;
    x.fillRect(ox + r() * (TILE - 2), oy + r() * (TILE - 2), 1 + r(), 1 + r());
  }
  for (let k = 0; k < 15000; k++) {
    const v = 44 + Math.floor(r() * 30);
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(ox + r() * (TILE - 2), oy + r() * (TILE - 2), 1 + r() * 1.2, 1 + r() * 1.2);
  }
  // Patches and repairs, a few cracks.
  for (let k = 0; k < 10; k++) {
    x.fillStyle = `rgba(${r() < 0.5 ? 40 : 160},${r() < 0.5 ? 40 : 160},${r() < 0.5 ? 40 : 160},0.06)`;
    x.beginPath(); x.ellipse(ox + r() * TILE, oy + r() * TILE, 30 + r() * 90, 20 + r() * 60, r() * 3, 0, Math.PI * 2); x.fill();
  }
  x.strokeStyle = 'rgba(30,30,30,0.5)'; x.lineWidth = 1.2;
  for (let k = 0; k < 6; k++) {
    let px = ox + r() * TILE, py = oy + r() * TILE;
    x.beginPath(); x.moveTo(px, py);
    for (let i = 0; i < 12; i++) { px += (r() - 0.5) * 30; py += (r() - 0.5) * 30; x.lineTo(Math.min(ox + TILE, Math.max(ox, px)), Math.min(oy + TILE, Math.max(oy, py))); }
    x.stroke();
  }
}

// Granite slabs, as on rue de la République and around Bellecour: courses
// of one width, slabs of two lengths, each course shifted so no joints line
// up (a table the ground shader shares, so its per-slab shade and tilt land
// on the same slabs). Thin joints full of grime, each slab a salt-and-pepper
// stone a shade off its neighbours, faint stains, dirty worn edges, a crack
// here and there. The grains are colour only (grains = false draws the copy
// the relief is derived from), the joints and edges give the relief.
// The shader reads the tile from 2 % to 98 %, so the courses are laid in
// that window and run on into the margins.
export const PAVE_N = [3, 4, 3, 4, 3, 4], PAVE_O = [0.0, 0.62, 0.31, 0.12, 0.79, 0.45];
function drawPaving(x, ox, oy, grains) {
  const r = makeRng(91), g = makeRng(92), q = makeRng(93), rows = PAVE_N.length;
  const P = (t) => TILE * (0.02 + 0.96 * t);
  x.save();
  x.beginPath(); x.rect(ox, oy, TILE, TILE); x.clip();
  // (The relief copy has shallower joints: steep ones catch the sun as a
  // white rim along every slab.)
  x.fillStyle = grains ? '#3d3b38' : '#5f5c58'; x.fillRect(ox, oy, TILE, TILE);
  const ea = grains ? 1 : 0.5;
  const shade = PAVE_N.map((n) => Array.from({ length: n }, () => {
    let v = 121 + r() * 11;
    if (r() < 0.06) v += r() < 0.5 ? -10 : 8; // a replaced slab
    return [v, (r() - 0.5) * 5, r()];
  }));
  for (let jj = -1; jj <= rows; jj++) {
    const j = (jj + rows) % rows, n = PAVE_N[j], o = PAVE_O[j];
    const y0 = oy + P(jj / rows) + 1.1, y1 = oy + P((jj + 1) / rows) - 1.1;
    for (let kk = -1; kk <= n; kk++) {
      const [v, warm, seed] = shade[j][(kk + n) % n];
      const x0 = ox + P((kk + o) / n) + 1.1, x1 = ox + P((kk + 1 + o) / n) - 1.1;
      if (x1 < ox || x0 > ox + TILE) continue;
      const w = x1 - x0, h = y1 - y0;
      x.fillStyle = `rgb(${Math.round(v + warm)},${Math.round(v)},${Math.round(v - 2 - warm)})`;
      x.fillRect(x0, y0, w, h);
      // Faint mottling and the odd stain soaked into the stone.
      for (let k = 0; k < 4; k++) {
        const cx = x0 + g() * w, cy = y0 + g() * h, rr = 12 + g() * 40;
        const dark = g() < 0.6, a = dark ? 0.05 + 0.05 * g() : 0.04;
        const gr = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
        gr.addColorStop(0, dark ? `rgba(60,55,50,${a})` : `rgba(200,198,192,${a})`);
        gr.addColorStop(1, 'rgba(128,128,128,0)');
        x.fillStyle = gr; x.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
      }
      // Flamed surface: a soft grain, part of the relief.
      for (let k = 0; k < w * h * 0.05; k++) {
        const e = v + (g() - 0.5) * 14;
        x.fillStyle = `rgb(${e},${e},${e - 1})`;
        x.fillRect(x0 + g() * w, y0 + g() * h, 2, 2);
      }
      // Black mica, white quartz, warm feldspar: colour only.
      for (let k = 0, nGr = grains ? w * h * 0.16 : 0; k < nGr; k++) {
        const t = q(), px = x0 + q() * w, py = y0 + q() * h;
        const c = t < 0.32 ? v - 34 - q() * 22 : t < 0.62 ? v + 16 + q() * 14 : v + (q() - 0.5) * 12;
        const wm = t >= 0.62 && t < 0.8 ? 7 : 0;
        x.fillStyle = `rgb(${Math.round(c + wm)},${Math.round(c)},${Math.round(c - wm)})`;
        x.fillRect(px, py, 1, 1);
      }
      // Grime in the worn, slightly rounded edges along the joints.
      x.strokeStyle = `rgba(48,45,42,${0.32 * ea})`; x.lineWidth = 2;
      x.strokeRect(x0 + 1, y0 + 1, w - 2, h - 2);
      x.strokeStyle = `rgba(48,45,42,${0.12 * ea})`; x.lineWidth = 2;
      x.strokeRect(x0 + 3, y0 + 3, w - 6, h - 6);
      // A chipped corner, a hairline crack.
      if (seed < 0.18) {
        const cx = seed < 0.09 ? x0 : x1, cy = seed < 0.045 || seed > 0.135 ? y0 : y1, s = 3 + g() * 5;
        x.fillStyle = `rgba(55,52,48,${0.85 * ea})`;
        x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + (cx === x0 ? s : -s), cy); x.lineTo(cx, cy + (cy === y0 ? s : -s)); x.fill();
      }
      if (seed > 0.97) {
        x.strokeStyle = `rgba(50,47,44,${0.5 * ea})`; x.lineWidth = 1;
        x.beginPath(); let cx = x0 + g() * w, cy = y0; x.moveTo(cx, cy);
        while (cy < y1) { cy += 4 + g() * 6; cx += (g() - 0.5) * 6; x.lineTo(cx, Math.min(cy, y1)); }
        x.stroke();
      }
    }
  }
  x.restore();
}

function drawGravel(x, ox, oy, r) {
  // Fine crushed brick (grains of a few millimetres), now and then a paler
  // chip of stone; the 3.5 m tile is also read at 1.15 m near the camera.
  x.fillStyle = '#7c7c7c'; x.fillRect(ox, oy, TILE, TILE);
  for (let k = 0; k < 70000; k++) {
    const v = 104 + Math.floor(r() * 56), s = 1 + r() * 2, hue = r();
    // Brick reds and oranges, browner grains, a few grey ones.
    const [dr, dg, db] = hue < 0.25 ? [12, -4, -12] : hue < 0.4 ? [-8, -7, -5] : hue < 0.5 ? [-8, 6, 10] : [4, 0, -4];
    x.fillStyle = `rgb(${v + dr},${v + dg},${v + db})`;
    x.fillRect(ox + r() * (TILE - 3), oy + r() * (TILE - 3), s, s * (0.6 + r() * 0.4));
  }
  for (let k = 0; k < 2600; k++) {
    const v = 150 + Math.floor(r() * 40), s = 1 + r() * 1.3;
    x.fillStyle = `rgb(${v - 14},${v + 8},${v + 16})`;
    x.beginPath(); x.ellipse(ox + r() * TILE, oy + r() * TILE, s, s * (0.6 + r() * 0.4), r() * 3, 0, Math.PI * 2); x.fill();
  }
}

function drawGrass(x, ox, oy, r) {
  x.fillStyle = '#7a8a70'; x.fillRect(ox, oy, TILE, TILE);
  for (let k = 0; k < 16000; k++) {
    const px = ox + r() * TILE, py = oy + r() * TILE;
    const v = 80 + r() * 100;
    x.strokeStyle = `rgb(${v * 0.85},${v * 1.1},${v * 0.7})`;
    x.lineWidth = 1;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + (r() - 0.5) * 4, py - 3 - r() * 6); x.stroke();
  }
}

let SHARED = null;
function atlas() {
  if (SHARED) return SHARED;
  const c = canvas(TILE * 2, TILE * 2), x = c.getContext('2d'), r = makeRng(77);
  drawAsphalt(x, 0, 0, r);
  drawPaving(x, TILE, 0, true);
  drawGravel(x, 0, TILE, r);
  drawGrass(x, TILE, TILE, r);
  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.NoColorSpace;
  color.generateMipmaps = true;
  color.minFilter = THREE.LinearMipmapLinearFilter;
  color.anisotropy = 8;
  // The relief comes from a copy without the granite grains (colour only:
  // as bumps they read as a pitted render).
  const cn = canvas(TILE * 2, TILE * 2), xn = cn.getContext('2d');
  xn.drawImage(c, 0, 0);
  drawPaving(xn, TILE, 0, false);
  const tb = canvas(TILE, TILE), tbx = tb.getContext('2d');
  tbx.filter = 'blur(1px)';
  tbx.drawImage(cn, TILE, 0, TILE, TILE, 0, 0, TILE, TILE);
  xn.drawImage(tb, TILE, 0);
  const normal = deriveNormalMap(cn, 2.2);
  normal.anisotropy = 8;
  SHARED = { color, normal };
  return SHARED;
}

// Cell type → detail tile: 0 asphalt, 1 paving, 2 gravel, 3 grass (red).
// Green: a pavement poured in asphalt whatever its width, where the road
// data says so (zones: [{x0, x1, z0, z1, asphalt}]).
function typeTexture(grid, T, cells, zones = [], holes = null) {
  const data = new Uint8Array(grid.w * grid.h * 4);
  for (let i = 0; i < cells.length; i++) {
    const t = cells[i];
    const k = t === T.ROAD ? 0 : t === T.PLAZA ? 2 : t === T.GRASS ? 3 : 1;
    data[i * 4] = k * 60;
    // (b: no street there, the rivers and what lies off the playable land)
    if (holes && holes[i]) data[i * 4 + 2] = 255;
    data[i * 4 + 3] = 255;
  }
  for (const zn of zones) {
    if (!zn.asphalt) continue;
    for (let iz = Math.max(0, grid.iz(zn.z0)); iz <= Math.min(grid.h - 1, grid.iz(zn.z1)); iz++) {
      for (let ix = Math.max(0, grid.ix(zn.x0)); ix <= Math.min(grid.w - 1, grid.ix(zn.x1)); ix++) {
        const i = iz * grid.w + ix;
        if (data[i * 4] === 60) data[i * 4 + 1] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(data, grid.w, grid.h, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

// The gravel's edge comes from 1 m cells: along a slanting or curved lawn
// its distance field still steps like a staircase. Blur it near the edge
// (a 1-4-6-4-1 kernel each way, three times, inside the box round the
// gravel): the steps melt into the line they approximate, corners round off
// by a metre or so, as the real lawns' do. The shader resolves the cells the
// new line crosses (gdPeAt).
function roundEdge(d, w, h) {
  let x0 = w, x1 = -1, z0 = h, z1 = -1;
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    if (d[z * w + x] > -7.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  }
  if (x1 < 0) return;
  x0 = Math.max(2, x0 - 2); x1 = Math.min(w - 3, x1 + 2); z0 = Math.max(2, z0 - 2); z1 = Math.min(h - 3, z1 + 2);
  const K = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
  const tmp = new Float32Array(d.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let z = z0 - 2; z <= z1 + 2; z++) for (let x = x0; x <= x1; x++) {
      const i = z * w + x;
      tmp[i] = K[0] * d[i - 2] + K[1] * d[i - 1] + K[2] * d[i] + K[3] * d[i + 1] + K[4] * d[i + 2];
    }
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = z * w + x;
      d[i] = K[0] * tmp[i - 2 * w] + K[1] * tmp[i - w] + K[2] * tmp[i] + K[3] * tmp[i + w] + K[4] * tmp[i + 2 * w];
    }
  }
}

// Signed distances, linearly filtered so they are smooth between cells:
// red = to the nearest building wall (-1..8 m), green = to the curb line
// (negative on the carriageway, positive on the sidewalk, ±8 m), blue = to
// the edge of the gravel (positive inside it, ±8 m), alpha = how many
// leaves fall there (under and round the crowns of the trees).
function distTexture(grid, T, cells, trees) {
  const n = grid.w * grid.h;
  const toRoad = grid.distanceField((t) => t === T.ROAD, 9);
  const painted = Object.create(grid);
  painted.cells = cells;
  const inPl = painted.distanceField((t) => t !== T.PLAZA, 9);
  const outPl = painted.distanceField((t) => t === T.PLAZA, 9);
  const data = new Uint8Array(n * 4);
  const dp = new Float32Array(n);
  for (let i = 0; i < n; i++) dp[i] = cells[i] === T.PLAZA ? inPl[i] - 0.5 : -(outPl[i] - 0.5);
  roundEdge(dp, grid.w, grid.h);
  for (let i = 0; i < n; i++) {
    const t = grid.cells[i];
    const db = t === T.BUILD || t === T.WATER ? -0.5 : grid.distBuild[i] - 0.5;
    const de = t === T.ROAD ? -(grid.distEdge[i] - 0.5) : toRoad[i] - 0.5;
    data[i * 4] = Math.round(Math.max(0, Math.min(1, (db + 1) / 9)) * 255);
    data[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, 0.5 + de / 16)) * 255);
    data[i * 4 + 2] = Math.round(Math.max(0, Math.min(1, 0.5 + dp[i] / 16)) * 255);
  }
  const fall = new Float32Array(n);
  for (const t of trees) {
    const R = (t.crown > 0 ? t.crown / 2 : 4.5) + 1.5, ix = grid.ix(t.x), iz = grid.iz(t.z), r = Math.ceil(R);
    for (let z = Math.max(0, iz - r); z <= Math.min(grid.h - 1, iz + r); z++) {
      for (let x = Math.max(0, ix - r); x <= Math.min(grid.w - 1, ix + r); x++) {
        const d = Math.hypot(grid.cx(x) - t.x, grid.cz(z) - t.z) / R;
        if (d < 1) fall[z * grid.w + x] += Math.pow(1 - d, 1.3) * 0.75;
      }
    }
  }
  for (let i = 0; i < n; i++) data[i * 4 + 3] = Math.round(Math.min(1, fall[i]) * 255);
  const tex = new THREE.DataTexture(data, grid.w, grid.h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Weather and street lighting shared by every ground material: wetness
// (darker, glossier, puddles with rain ripples), night pools of light under
// the lamps and their reflections on wet ground. Driven by the weather
// system and the sky each frame.
export const GROUND_FX = {
  uWet: { value: 0 },
  uRain: { value: 0 },
  uFxTime: { value: 0 },
  uNight: { value: 0 },
  tLamps: { value: null },
  uLampMin: { value: new THREE.Vector2(0, 0) },
  uLampSize: { value: new THREE.Vector2(1, 1) },
  // Night: strength of the lamp pools and of the light from shop windows on
  // the pavement. The nearest lamps are real lights (render/nightLights.js):
  // their painted pools are taken out here (x, z, weight 0-1).
  uLampK: { value: 1.6 },
  uShopK: { value: 0.9 },
  uLive: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1e6, 1e6, 0)) },
  // Planar mirror of the street (rendered by the graphics when wet).
  tRefl: { value: null },
  uReflMat: { value: new THREE.Matrix4() },
  uReflOn: { value: 0 },
  // Fallen leaves on the lawns, the gravel and the pavements (0 in summer;
  // world.treeSeason follows the game calendar).
  uLitter: { value: 0 },
};
{
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  GROUND_FX.tLamps.value = t;
  GROUND_FX.tRefl.value = t;
}

// Lamp map, 1 px per metre over the grid: red = pool of light on the ground,
// green = the lamp head seen from below (sampled along reflected rays),
// blue and alpha = where the nearest street tree stands (see below).
export function buildLampMap(world) {
  const g = world.grid, w = g.w, h = g.h;
  const data = new Uint8Array(w * h * 4);
  const R = 10, B = 2.5;
  for (const l of world.lamps) {
    const cx = l.x - g.minX, cz = l.z - g.minZ;
    for (let z = Math.max(0, Math.floor(cz - R)); z <= Math.min(h - 1, Math.ceil(cz + R)); z++) {
      for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, Math.ceil(cx + R)); x++) {
        const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
        const i = (z * w + x) * 4;
        if (d < R) { const k = 1 - d / R; data[i] = Math.min(255, data[i] + 255 * k * k); }
        if (d < B) data[i + 1] = Math.min(255, data[i + 1] + 255 * Math.exp(-(d * d) / 1.1));
      }
    }
  }
  // Blue and alpha: the street tree nearest each metre, as its offset from
  // the texel centre (±2 m, in steps of 2/63 m across, 1/63 m along; blue
  // 0 = no tree), for the iron grates round the trunks. Odd blue: no grate,
  // the pit of bare soil the tree inventory gives (t.pit 'soil').
  // Read with texelFetch, never filtered.
  for (let i = 3; i < data.length; i += 4) data[i] = 128;
  const best = new Float32Array(w * h).fill(9);
  // (with the empty pits of the slice: world.treePits)
  for (const t of (world.trees || []).concat(world.treePits || [])) {
    const cx = t.x - g.minX, cz = t.z - g.minZ;
    for (let z = Math.max(0, Math.floor(cz - 2)); z <= Math.min(h - 1, Math.ceil(cz + 2)); z++) {
      for (let x = Math.max(0, Math.floor(cx - 2)); x <= Math.min(w - 1, Math.ceil(cx + 2)); x++) {
        const dx = cx - (x + 0.5), dz = cz - (z + 0.5), d = Math.hypot(dx, dz);
        const k = z * w + x;
        if (d < 1.9 && d < best[k]) {
          best[k] = d;
          data[k * 4 + 2] = t.pit === 'soil' ? 129 + 2 * Math.round(dx * 31.5) : 128 + 2 * Math.round(dx * 31.5);
          data[k * 4 + 3] = Math.round(128 + dz * 63);
        }
      }
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  if (GROUND_FX.tLamps.value) GROUND_FX.tLamps.value.dispose();
  GROUND_FX.tLamps.value = tex;
  GROUND_FX.uLampMin.value.set(g.minX, g.minZ);
  GROUND_FX.uLampSize.value.set(w, h);
}

export function applyGroundDetail(material, grid, T, trees = [], zones = [], holes = null) {
  const a = atlas();
  const cells = groundCells(grid, T);
  const uniforms = {
    tDetail: { value: a.color },
    tDetailN: { value: a.normal },
    tType: { value: typeTexture(grid, T, cells, zones, holes) },
    tDist: { value: distTexture(grid, T, cells, trees) },
    uGridMin: { value: new THREE.Vector2(grid.minX, grid.minZ) },
    uGridSize: { value: new THREE.Vector2(grid.w, grid.h) },
  };
  material.userData.detail = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, GROUND_FX);
    shader.vertexShader = 'varying vec3 vGWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vGWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `uniform sampler2D tDetail; uniform sampler2D tDetailN; uniform sampler2D tType; uniform sampler2D tDist;
      uniform vec2 uGridMin; uniform vec2 uGridSize; varying vec3 vGWorld;
      uniform float uWet; uniform float uRain; uniform float uFxTime; uniform float uNight;
      uniform sampler2D tLamps; uniform vec2 uLampMin; uniform vec2 uLampSize;
      uniform float uLampK; uniform float uShopK; uniform vec3 uLive[4];
      uniform sampler2D tRefl; uniform mat4 uReflMat; uniform float uReflOn; uniform float uLitter;
      vec4 gdSample(sampler2D tex, vec2 w, float k, float scale) {
        vec2 uv = w / scale;
        vec2 tile = vec2(mod(k, 2.0), 1.0 - floor(k / 2.0)); // canvas rows are flipped
        vec2 a = (fract(uv) * 0.96 + 0.02 + tile) * 0.5;
        return textureGrad(tex, a, dFdx(uv) * 0.5, dFdy(uv) * 0.5);
      }
      // x: metres to the nearest wall, y: metres to the curb line (< 0 on the road).
      vec2 gdDistAt(vec2 w) { vec2 d = texture2D(tDist, (w - uGridMin) / uGridSize).rg; return vec2(d.x * 9.0 - 1.0, (d.y - 0.5) * 16.0); }
      float gdPeAt(vec2 w) { return (texture2D(tDist, (w - uGridMin) / uGridSize).b - 0.5) * 16.0; }
      float gdType() { return floor(texture2D(tType, (vGWorld.xz - uGridMin) / uGridSize).r * 255.0 / 60.0 + 0.5); }
      // Metres per tile: road asphalt at 2.6 m gives a 5-15 mm aggregate, as a
      // wearing course (at 5 m the stones read as a gravel track up close).
      const float GD_PN[6] = float[6](${PAVE_N.map((v) => v.toFixed(1)).join(', ')});
      const float GD_PO[6] = float[6](${PAVE_O.map((v) => v.toFixed(2)).join(', ')});
      float gdScale(float k) { return k < 0.5 ? 2.6 : k < 1.5 ? 2.2 : k < 2.5 ? 3.5 : 3.0; }
      float gdHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float gdNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(gdHash(i), gdHash(i + vec2(1.0, 0.0)), f.x), mix(gdHash(i + vec2(0.0, 1.0)), gdHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      // Fallen leaves, density k: far, a brown cast; near (fine), leaf by
      // leaf on two staggered grids of 20 cm cells, lobed like the plane's,
      // tan, brown, pale or rotting dark; damp and darker in the grass (dry
      // 0). cover: how much of the pixel they hide (smoother relief there).
      vec3 gdLeaves(vec2 w, vec3 col, float k, float fine, float dry, inout float cover) {
        col = mix(col, col * vec3(0.78, 0.6, 0.42) + vec3(0.03, 0.015, 0.0), 0.5 * k * (1.0 - fine));
        if (fine <= 0.0) return col;
        for (int l = 0; l < 2; l++) {
          vec2 q = w / 0.2 + float(l) * vec2(0.37, 0.71);
          vec2 id = floor(q);
          if (gdHash(id + float(l) * 3.1) > k) continue;
          vec2 c = id + 0.5 + (vec2(gdHash(id + 1.7), gdHash(id + 4.2)) - 0.5) * 0.5;
          float a = gdHash(id + 9.3) * 6.2832, ca = cos(a), sa = sin(a);
          vec2 d = q - c;
          d = vec2(d.x * ca + d.y * sa, d.y * ca - d.x * sa) / (0.7 + 0.6 * gdHash(id + 2.2));
          // A plane leaf: five pointed lobes spread from the stalk.
          float ang = atan(d.y, d.x), lobe = 0.7 + 0.3 * pow(abs(cos(2.5 * ang)), 0.6);
          float e = length(d / vec2(0.5, 0.45)) / lobe;
          float m = (1.0 - smoothstep(0.85, 1.0, e)) * fine;
          // It lies curled, a little raised: a soft shadow on the ground.
          float sh = 1.0 - smoothstep(0.95, 1.25, length((d - vec2(0.05, -0.05)) / vec2(0.5, 0.45)) / lobe);
          col *= 1.0 - 0.22 * sh * fine * (1.0 - m);
          float h = gdHash(id + 6.6);
          // (dry plane leaves: brown, rust and tan, a few beige-grey and dark wet ones)
          vec3 lc = h < 0.3 ? vec3(0.17, 0.075, 0.03) : h < 0.65 ? vec3(0.33, 0.15, 0.045) : h < 0.85 ? vec3(0.47, 0.25, 0.09) : h < 0.93 ? vec3(0.36, 0.27, 0.18) : vec3(0.08, 0.05, 0.035);
          lc *= (0.8 + 0.4 * gdHash(id + 7.7)) * mix(vec3(0.58, 0.6, 0.66), vec3(1.0), dry);
          // lighter where the curled edges rise, pale veins along the lobes
          lc *= 0.82 + 0.3 * smoothstep(0.2, 0.95, e) * (0.6 + 0.4 * gdHash(id + 8.8));
          float vein = (1.0 - smoothstep(0.0, 0.03, abs(sin(2.5 * ang)) * length(d))) * step(length(d), 0.4);
          lc = mix(lc, lc * 1.35 + 0.02, 0.45 * vein);
          col = mix(col, lc, m);
          cover = max(cover, m);
        }
        return col;
      }
      // Rain ripples: expanding rings in two offset grids of cells.
      vec2 gdRipples(vec2 p, float t) {
        vec2 acc = vec2(0.0);
        for (int l = 0; l < 2; l++) {
          vec2 q = p * (l == 0 ? 2.6 : 3.7) + float(l) * 7.31;
          vec2 id = floor(q), f = fract(q) - 0.5;
          float h = gdHash(id + float(l) * 13.7);
          vec2 d = f - (vec2(h, fract(h * 17.13)) - 0.5) * 0.5;
          float ph = fract(t * (0.8 + 0.4 * h) + h * 9.0);
          float r = length(d);
          float x = (r - ph * 0.42) * 40.0;
          acc += d / max(r, 1e-3) * sin(x * 3.0) * exp(-x * x * 0.5) * (1.0 - ph) * (1.0 - ph);
        }
        return acc;
      }
      ` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (texture2D(tType, (vGWorld.xz - uGridMin) / uGridSize).b > 0.5) discard;
        float gdK = gdType();
        vec2 gdD = gdDistAt(vGWorld.xz);
        // The ground map's own footprint, for the samples taken across an
        // edge (their jump in uv would pick a blurred mip level).
        vec2 gdUv = vec2((vGWorld.x - uGridMin.x) / uGridSize.x, 1.0 - (vGWorld.z - uGridMin.y) / uGridSize.y);
        vec2 gdUvX = dFdx(gdUv), gdUvY = dFdy(gdUv);
        // The ground map and the cell types come in 1 m squares, a staircase
        // along slanting streets. The curb line (a smooth distance) decides
        // instead: a point on the wrong side of it takes the ground from
        // across the edge.
        if (abs(gdD.y) < 1.0 && (gdK < 0.5) != (gdD.y < 0.0)) {
          vec2 gx = vec2(gdDistAt(vGWorld.xz + vec2(0.5, 0.0)).y - gdDistAt(vGWorld.xz - vec2(0.5, 0.0)).y,
                         gdDistAt(vGWorld.xz + vec2(0.0, 0.5)).y - gdDistAt(vGWorld.xz - vec2(0.0, 0.5)).y);
          vec2 p = vGWorld.xz + gx / max(length(gx), 1e-4) * (gdD.y < 0.0 ? -0.9 : 0.9);
          diffuseColor.rgb = textureGrad(map, vec2((p.x - uGridMin.x) / uGridSize.x, 1.0 - (p.y - uGridMin.y) / uGridSize.y), gdUvX, gdUvY).rgb * diffuse;
          gdK = floor(texture2D(tType, (p - uGridMin) / uGridSize).r * 255.0 / 60.0 + 0.5);
        }
        // The same along the edge of the gravel (the lawns of the squares):
        // its smooth distance decides between gravel and what borders it.
        // There the 1 m map would blend the two sides along the old
        // staircase: gravel and grass take their own colour instead.
        float gdPe = gdPeAt(vGWorld.xz);
        if (abs(gdPe) < 1.5 && gdK > 0.5) {
          if (abs(gdPe) < 1.0 && (gdK > 1.5 && gdK < 2.5) != (gdPe > 0.0)) {
            vec2 gx = vec2(gdPeAt(vGWorld.xz + vec2(0.5, 0.0)) - gdPeAt(vGWorld.xz - vec2(0.5, 0.0)),
                           gdPeAt(vGWorld.xz + vec2(0.0, 0.5)) - gdPeAt(vGWorld.xz - vec2(0.0, 0.5)));
            vec2 p = vGWorld.xz + gx / max(length(gx), 1e-4) * (gdPe > 0.0 ? 0.9 : -0.9);
            float k = floor(texture2D(tType, (p - uGridMin) / uGridSize).r * 255.0 / 60.0 + 0.5);
            if (k > 1.5) gdK = k;
          }
          // (sRGB 186 128 104 and 86 118 62, as in textures.js)
          if (gdK > 1.5) diffuseColor.rgb = (gdK > 2.5 ? vec3(0.0931, 0.1812, 0.0482) : vec3(0.491, 0.2159, 0.1384)) * diffuse;
        }
        float gdFade = 1.0 - smoothstep(45.0, 140.0, distance(cameraPosition, vGWorld));
        vec3 gdC = gdSample(tDetail, vGWorld.xz, gdK, gdScale(gdK)).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), gdC * 2.0, gdFade * 0.9);
        // Wear and grime, near and far: no two metres of street alike.
        float gdMacro = gdNoise(vGWorld.xz * 0.045) * 0.5 + gdNoise(vGWorld.xz * 0.16 + 5.0) * 0.3 + gdNoise(vGWorld.xz * 0.7 + 9.0) * 0.2;
        diffuseColor.rgb *= mix(0.84, 1.1, gdMacro) * mix(vec3(1.025, 1.0, 0.955), vec3(0.97, 0.99, 1.03), gdNoise(vGWorld.xz * 0.03 + 21.0));
        float gdRough = 0.0, gdIron = 0.0, gdFine = 0.0, gdGN = 1.0, gdAsph = 0.0;
        vec2 gdTilt = vec2(0.0);
        if (gdK > 0.5 && gdK < 1.5) {
          // Lyon's ordinary sidewalks (under ~5 m from wall to curb) are
          // poured asphalt with patched repairs; pedestrian streets and
          // squares keep their stone slabs, each its own shade and set a
          // little out of level (the tile repeats, the slabs do not).
          // (and the wider ones the road data gives as asphalt)
          float gdAsphZ = step(0.5, texture2D(tType, (vGWorld.xz - uGridMin) / uGridSize).g);
          gdAsph = max(1.0 - smoothstep(4.6, 5.8, gdD.x + gdD.y), gdAsphZ) * step(-0.3, gdD.x);
          if (gdAsph > 0.0) {
            vec3 ac = gdSample(tDetail, vGWorld.xz, 0.0, 2.2).rgb;
            float rep = smoothstep(0.6, 0.62, gdNoise(vGWorld.xz * 0.3 + 77.0)) - 0.6 * smoothstep(0.66, 0.68, gdNoise(vGWorld.xz * 0.21 + 31.0));
            vec3 asph = vec3(0.1, 0.099, 0.096) * mix(vec3(1.0), ac * 2.0, gdFade * 0.85) * mix(0.86, 1.08, gdMacro) * (1.0 + 0.12 * rep);
            diffuseColor.rgb = mix(diffuseColor.rgb, asph, gdAsph);
          }
          if (gdAsph < 1.0) {
            // The slab under this point, in the courses of drawPaving.
            vec2 uv = vGWorld.xz / 2.2;
            int j = min(int(floor((1.0 - fract(uv.y)) * 6.0)), 5);
            vec2 sid = vec2(floor(uv.x * GD_PN[j] - GD_PO[j]), floor(uv.y) * 6.0 - float(j)) * 1.37;
            float sh = gdHash(sid + 0.5), sw = gdHash(sid + 7.1);
            diffuseColor.rgb *= mix(vec3(1.0), (0.94 + 0.12 * sh) * mix(vec3(1.025, 1.0, 0.97), vec3(0.97, 0.99, 1.03), sw), (1.0 - gdAsph) * gdFade);
            gdTilt = (vec2(gdHash(sid + 3.3), gdHash(sid + 4.4)) - 0.5) * 0.08 * (1.0 - gdAsph);
            gdRough += (sh - 0.5) * 0.08 * (1.0 - gdAsph);
          }
          // Rain-splashed grime along the walls, chewing gum, stains.
          diffuseColor.rgb *= mix(0.86, 1.0, gdAsph);
          float base = smoothstep(1.6, 0.05, gdD.x) * (0.55 + 0.45 * gdNoise(vGWorld.xz * 1.3));
          diffuseColor.rgb *= 1.0 - 0.3 * base;
          float gum = step(0.988, gdHash(floor(vGWorld.xz * 7.0))) * gdFade;
          diffuseColor.rgb *= 1.0 - 0.4 * gum;
          float stain = smoothstep(0.7, 0.8, gdNoise(vGWorld.xz * 0.33 + 3.3));
          diffuseColor.rgb *= 1.0 - 0.16 * stain;
          gdRough -= 0.12 * stain;
          // The granite curb: grey, smooth, a dark joint every metre or so.
          float curb = smoothstep(0.27, 0.21, gdD.y) * step(0.0, gdD.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.23, 0.226, 0.215) * (0.85 + 0.3 * gdMacro) * (fract(dot(vGWorld.xz, vec2(1.0)) / 1.2) < 0.02 ? 0.6 : 1.0), curb * 0.85);
          // Red grit kicked out of the gravel onto the paving next to it.
          float pe = (texture2D(tDist, (vGWorld.xz - uGridMin) / uGridSize).b - 0.5) * 16.0;
          if (pe > -1.5) {
            diffuseColor.rgb *= mix(vec3(1.0), vec3(1.05, 0.96, 0.92), smoothstep(-1.5, 0.0, pe));
            vec2 sc = floor(vGWorld.xz * 45.0);
            float sp = step(1.0 - 0.45 * smoothstep(-1.2, 0.0, pe), gdHash(sc));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.13, 0.085) * (0.7 + 0.6 * gdHash(sc + 1.0)), sp * 0.8 * (1.0 - smoothstep(6.0, 18.0, distance(cameraPosition, vGWorld))));
          }
        } else if (gdK < 0.5) {
          float de = -gdD.y; // metres from the curb, on the carriageway
          gdGN = 0.6; // (rolled flat: the stones show, they do not stand up)
          // Trench repairs: rectangles of newer, darker asphalt (or older,
          // greyer), sealed at the edge by a line of black tar; sealed
          // cracks meandering across the lanes. (Lines widened to the pixel
          // and dimmed as much: no shimmer far away.)
          {
            vec2 rc = floor(vGWorld.xz / 11.0);
            float rh = gdHash(rc + 5.7);
            if (rh < 0.4) {
              vec2 c0 = (rc + 0.15 + 0.7 * vec2(gdHash(rc + 6.1), gdHash(rc + 6.9))) * 11.0;
              vec2 hs = mix(vec2(0.6, 1.0), vec2(1.8, 4.5), vec2(gdHash(rc + 7.3), gdHash(rc + 8.1)));
              if (gdHash(rc + 9.7) < 0.5) hs = hs.yx;
              vec2 q = abs(vGWorld.xz - c0) - hs;
              float d = max(q.x, q.y), w = fwidth(d);
              diffuseColor.rgb *= mix(1.0, rh < 0.25 ? 0.82 : 1.1, 1.0 - smoothstep(-w, w, d));
              float edge = (1.0 - smoothstep(0.0, 0.045 + w, abs(d))) * 0.045 / (0.045 + w);
              diffuseColor.rgb *= 1.0 - 0.5 * edge;
              gdRough -= 0.15 * edge;
            }
            vec2 cp = vGWorld.xz * 0.55 + 13.0 + 2.5 * vec2(gdNoise(vGWorld.xz * 0.21 + 3.0), gdNoise(vGWorld.xz * 0.21 + 17.0));
            float cr = abs(gdNoise(cp) - 0.5), cw = fwidth(cr);
            float seal = (1.0 - smoothstep(0.0, 0.009 + cw, cr)) * 0.009 / (0.009 + cw) * smoothstep(0.6, 0.68, gdNoise(vGWorld.xz * 0.08 + 61.0))
              * smoothstep(0.3, 0.42, gdNoise(vGWorld.xz * 0.9 + 29.0));
            diffuseColor.rgb *= 1.0 - 0.55 * seal;
            gdRough -= 0.2 * seal;
          }
          // Gutter: dirt, a darker band of paving setts along the curb.
          float gut = smoothstep(0.55, 0.15, de);
          diffuseColor.rgb *= 1.0 - 0.22 * gut * (0.6 + 0.4 * gdNoise(vGWorld.xz * 2.1));
          // Tyre tracks polished into the asphalt, oil drips between them.
          float tr = 0.0;
          // (Only the lane along each curb: wider areas are crossings and squares.)
          for (int k = 0; k < 2; k++) tr += 1.0 - smoothstep(0.18, 0.5, abs(de - (1.05 + float(k) * 1.6)));
          tr = min(tr, 1.0) * (0.7 + 0.3 * gdNoise(vGWorld.xz * 0.9 + 2.0));
          diffuseColor.rgb *= (1.06 - 0.24 * tr) * (1.0 + 0.08 * smoothstep(0.6, 1.4, de) * (1.0 - tr));
          gdRough -= 0.14 * tr;
          float oil = (1.0 - smoothstep(0.15, 0.45, abs(de - 1.85))) * smoothstep(0.58, 0.72, gdNoise(vGWorld.xz * vec2(1.4, 1.4) + 41.0));
          diffuseColor.rgb *= 1.0 - 0.3 * oil;
          gdRough -= 0.25 * oil;
          // Manholes, away from the curb.
          vec2 mc = floor(vGWorld.xz / 9.0);
          if (gdHash(mc + 0.37) < 0.5) {
            vec2 mp = (mc + 0.2 + 0.6 * vec2(gdHash(mc + 1.1), gdHash(mc + 2.3))) * 9.0;
            float md = length(vGWorld.xz - mp);
            if (md < 0.4 && -gdDistAt(mp).y > 1.4) {
              vec2 q = vGWorld.xz - mp;
              float pat = step(0.5, fract((q.x + q.y) * 9.0)) * 0.5 + step(0.5, fract((q.x - q.y) * 9.0)) * 0.5;
              vec3 iron = vec3(0.13, 0.125, 0.12) * (0.85 + 0.5 * pat * step(md, 0.3));
              iron *= md > 0.34 ? 0.55 : 1.0;
              diffuseColor.rgb = iron * (0.9 + 0.2 * gdMacro);
              gdIron = 1.0;
            }
          }
          // Drain grates in the gutter every 20 m or so.
          if (de < 0.6 && de > -0.05) {
            vec2 gx = vec2(gdDistAt(vGWorld.xz + vec2(0.5, 0.0)).y - gdDistAt(vGWorld.xz - vec2(0.5, 0.0)).y,
                           gdDistAt(vGWorld.xz + vec2(0.0, 0.5)).y - gdDistAt(vGWorld.xz - vec2(0.0, 0.5)).y);
            if (dot(gx, gx) > 0.01) {
              // The curb's face, about 12 cm high, seen from above as a band
              // on the road side of the line, turned towards the road: lit
              // when the sun comes from the street, dark when it does not.
              vec2 cn = -normalize(gx);
              float face = smoothstep(0.13, 0.09, de) * smoothstep(-0.01, 0.015, de);
              gdTilt = mix(gdTilt, vec2(cn.x, -cn.y) * 2.2, face);
              gdGN *= 1.0 - 0.8 * face;
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.186, 0.178) * (0.8 + 0.3 * gdMacro), face * 0.9);
              vec2 tn = normalize(vec2(gx.y, -gx.x));
              float along = dot(vGWorld.xz, tn);
              float slot = fract(along / 21.0);
              if (slot < 0.035 && de > 0.08 && de < 0.5) {
                float bar = step(0.45, fract(along / 0.055));
                diffuseColor.rgb = vec3(0.1, 0.095, 0.09) * (bar > 0.5 ? 1.0 : 0.25);
                gdIron = 1.0;
              }
            }
          }
        } else if (gdK < 2.5) {
          // Red gravel (Bellecour): a finer grain near the camera; paths
          // packed by walkers along the edges and across the square (darker,
          // browner, smoother), loose dusty gravel between them, fresher
          // redder patches, footprints, pale pebbles, a stone edging.
          vec2 w = vGWorld.xz;
          float pe = (texture2D(tDist, (w - uGridMin) / uGridSize).b - 0.5) * 16.0;
          gdFine = 1.0 - smoothstep(10.0, 32.0, distance(cameraPosition, vGWorld));
          float fine = gdSample(tDetail, w + vec2(13.7, 5.1), 2.0, 1.15).r;
          diffuseColor.rgb *= mix(1.0, fine * 2.0, 0.6 * gdFine);
          float ta = gdNoise(w * vec2(0.006, 0.026) + 3.0) * 0.72 + gdNoise(w * 0.05 + 8.0) * 0.28;
          float tb = gdNoise(w * vec2(0.026, 0.006) + 17.0) * 0.72 + gdNoise(w * 0.05 + 29.0) * 0.28;
          float trail = max(1.0 - smoothstep(0.005, 0.03, abs(ta - 0.5)), 1.0 - smoothstep(0.005, 0.03, abs(tb - 0.5)));
          trail *= smoothstep(0.3, 0.5, gdNoise(w * 0.011 + 90.0));
          trail = max(trail, 0.8 * smoothstep(4.5, 1.2, pe));
          trail *= 0.65 + 0.35 * gdNoise(w * 0.7 + 4.0);
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(lum) * vec3(1.06, 0.97, 0.88), 0.45) * 0.82, trail);
          float dust = smoothstep(0.5, 0.78, gdNoise(w * 0.08 + 50.0)) * (1.0 - trail);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(lum), 0.4) * 1.15, 0.6 * dust);
          float fresh = smoothstep(0.62, 0.85, gdNoise(w * 0.021 + 70.0)) * (1.0 - trail);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(1.07, 0.93, 0.88), fresh);
          gdGN = mix(0.42, 0.2, trail) * mix(1.0, 1.3, dust);
          gdRough -= 0.06 * trail;
          if (gdFine > 0.0) {
            // Footprints on the paths.
            vec2 fc = floor(w / 0.45);
            if (gdHash(fc + 7.7) < 0.06 + 0.4 * trail) {
              vec2 fp = (fc + 0.25 + 0.5 * vec2(gdHash(fc + 1.3), gdHash(fc + 2.9))) * 0.45;
              float a = gdHash(fc + 5.1) * 6.2832, ca = cos(a), sa = sin(a);
              vec2 q = w - fp;
              q = vec2(q.x * ca + q.y * sa, q.y * ca - q.x * sa);
              float e = length(q / vec2(0.055, 0.135));
              diffuseColor.rgb *= 1.0 - 0.3 * gdFine * (1.0 - smoothstep(0.75, 1.0, e)) * (0.55 + 0.45 * step(0.5, fract(q.y * 18.0)));
            }
            // Pale pebbles.
            vec2 pc = floor(w / 0.12);
            if (gdHash(pc + 3.3) > 0.965) {
              vec2 pp = (pc + 0.3 + 0.4 * vec2(gdHash(pc + 4.4), gdHash(pc + 5.5))) * 0.12;
              float pr = length(w - pp) / (0.012 + 0.012 * gdHash(pc + 6.6));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.33, 0.3) * (0.75 + 0.5 * gdHash(pc)), (1.0 - smoothstep(0.7, 1.0, pr)) * smoothstep(0.3, 0.8, gdFine));
            }
          }
          if (uLitter > 0.0) {
            // (fewer on the paths the walkers pack and the sweepers clear)
            float lf = texture2D(tDist, (w - uGridMin) / uGridSize).a * uLitter * 0.22 * smoothstep(0.3, 0.75, gdNoise(w * 0.4 + 83.0)) * (1.0 - 0.75 * trail);
            float lcov = 0.0;
            diffuseColor.rgb = gdLeaves(w, diffuseColor.rgb, lf, gdFine, 1.0, lcov);
            gdGN *= 1.0 - 0.6 * lcov;
          }
          // Granite edging where the gravel meets the paving, a curb along the road.
          float edging = step(0.0, pe) * smoothstep(0.17, 0.13, pe);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.255, 0.245) * (0.85 + 0.3 * gdMacro), edging * 0.9);
          float curb = smoothstep(0.27, 0.21, gdD.y) * step(0.0, gdD.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.23, 0.226, 0.215) * (0.85 + 0.3 * gdMacro) * (fract(dot(w, vec2(1.0)) / 1.2) < 0.02 ? 0.6 : 1.0), curb * 0.85);
          gdGN *= 1.0 - max(edging, curb) * 0.7;
        } else {
          // Lawns: the blades again at a finer scale near the camera (no
          // repeat), lusher and duller patches, yellowed ones, a worn margin
          // along the gravel where walkers cut across, bare spots.
          vec2 w = vGWorld.xz;
          gdFine = 1.0 - smoothstep(8.0, 30.0, distance(cameraPosition, vGWorld));
          float fine = gdSample(tDetail, w + vec2(5.3, 11.9), 3.0, 0.85).g;
          // (darker where the blades of grassTufts.js stand: the lawn's depth)
          diffuseColor.rgb *= mix(1.0, fine * 1.9, 0.6 * gdFine) * mix(1.0, 0.82, gdFine);
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          // A December lawn: duller than the painted green.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(1.05, 1.12, 0.72), 0.38);
          float lush = gdNoise(w * 0.09 + 31.0) * 0.55 + gdNoise(w * 0.37 + 7.0) * 0.3 + gdNoise(w * 1.9 + 2.0) * 0.15;
          diffuseColor.rgb *= mix(vec3(0.78, 0.84, 0.8), vec3(1.1, 1.08, 0.96), lush);
          float dry = smoothstep(0.6, 0.82, gdNoise(w * 0.05 + 61.0) * 0.65 + gdNoise(w * 0.45 + 3.0) * 0.35);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(1.4, 1.18, 0.62), 0.5 * dry);
          float wear = (1.0 - smoothstep(0.0, 0.7, -gdPe + 0.6 * (gdNoise(w * 1.3 + 12.0) - 0.5))) * step(gdPe, 0.5)
            * smoothstep(0.3, 0.7, gdNoise(w * 0.35 + 27.0));
          wear = max(wear, smoothstep(0.8, 0.9, gdNoise(w * 0.12 + 44.0)) * smoothstep(0.35, 0.75, gdNoise(w * 1.7 + 8.0)));
          float bare = wear * smoothstep(0.25, 0.75, gdNoise(w * 3.1 + 19.0) * 0.6 + gdNoise(w * 9.0) * 0.4 + wear * 0.35);
          vec3 soil = vec3(0.105, 0.078, 0.055) * (0.8 + 0.4 * gdNoise(w * 6.0 + 3.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(1.3, 1.15, 0.7) * 0.9, 0.5 * wear);
          diffuseColor.rgb = mix(diffuseColor.rgb, soil, 0.85 * bare);
          gdGN = mix(1.25, 0.5, bare);
          gdRough += 0.03 * bare;
          if (uLitter > 0.0) {
            float lf = texture2D(tDist, (w - uGridMin) / uGridSize).a * uLitter * (0.4 + 0.6 * smoothstep(0.25, 0.7, gdNoise(w * 0.5 + 81.0)));
            float lcov = 0.0;
            diffuseColor.rgb = gdLeaves(w, diffuseColor.rgb, lf, gdFine, 0.2, lcov);
            gdGN *= 1.0 - 0.6 * lcov;
          }
        }
        // Cast-iron grate round each street tree (sidewalks and squares).
        float gdGrate = 0.0;
        if (gdK > 0.5 && gdK < 2.5 && gdFade > 0.0) {
          vec2 tl = vGWorld.xz - uLampMin;
          if (tl.x >= 0.0 && tl.y >= 0.0 && tl.x < uLampSize.x && tl.y < uLampSize.y) {
            ivec2 ti = ivec2(floor(tl));
            vec4 tv = texelFetch(tLamps, ti, 0);
            if (tv.b > 0.005) {
              float tb = floor(tv.b * 255.0 + 0.5), tpit = mod(tb, 2.0);
              vec2 q = tl - (vec2(ti) + 0.5 + (vec2(tb - tpit, tv.a * 255.0) - 128.0) / 63.0);
              float r = length(q);
              float rs = max(abs(q.x), abs(q.y));
              if (gdK > 1.5 && tpit > 0.5) {
                // In the gravel without a grate: a ring of damp soil and roots.
                float soil = smoothstep(0.85, 0.35, r + 0.12 * gdNoise(q * 6.0 + tl));
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.1, 0.07) * (0.8 + 0.4 * gdNoise(q * 15.0)), soil * 0.75);
              } else if (gdK < 1.5 && tpit > 0.5 && rs < 0.92) {
                // A square pit of bare soil (about 1.7 m), a granite edging.
                vec3 soil = vec3(0.16, 0.12, 0.085) * (0.7 + 0.5 * gdNoise(q * 13.0 + tl));
                soil = mix(soil, vec3(0.3, 0.27, 0.22), 0.35 * smoothstep(0.6, 0.85, gdNoise(q * 5.0 + tl * 0.7)));
                if (uLitter > 0.0) {
                  // (plane leaves caught in it in autumn and winter)
                  float lcov = 0.0;
                  soil = gdLeaves(vGWorld.xz, soil, uLitter * 0.55, 1.0 - smoothstep(10.0, 32.0, distance(cameraPosition, vGWorld)), 0.4, lcov);
                }
                vec3 edge = vec3(0.2, 0.198, 0.19) * (0.85 + 0.25 * gdNoise(q * 20.0));
                diffuseColor.rgb = rs < 0.82 ? soil : edge;
                gdGrate = rs < 0.82 ? 1.0 : 0.0;
              } else if (tpit < 0.5 && r < 0.8) {
                float ang = atan(q.y, q.x) / 6.2832;
                float slot = step(0.45, fract(ang * 40.0)) * step(0.33, r) * step(r, 0.71) * step(0.03, abs(r - 0.52));
                vec3 iron = vec3(0.11, 0.1, 0.094) * (0.85 + 0.3 * gdMacro);
                iron = mix(iron, vec3(0.22, 0.13, 0.07), 0.35 * smoothstep(0.55, 0.8, gdNoise(q * 9.0 + tl)));
                vec3 soil = vec3(0.15, 0.115, 0.085) * (0.75 + 0.5 * gdNoise(q * 14.0));
                vec3 col = r < 0.3 ? soil : mix(iron, vec3(0.025, 0.022, 0.02), slot);
                col *= r > 0.75 ? 0.75 : 1.0;
                diffuseColor.rgb = col;
                gdGrate = r < 0.3 ? 0.0 : 1.0;
                gdIron = max(gdIron, gdGrate);
              }
            }
          }
        }
        float gdW = uWet * (gdK > 2.5 ? 0.35 : 1.0);
        float gdPud = 0.0;
        vec2 gdRipV = vec2(0.0);
        if (gdK < 2.5 && uWet > 0.3) {
          float n = gdNoise(vGWorld.xz * 0.13) * 0.6 + gdNoise(vGWorld.xz * 0.41 + 11.0) * 0.3 + (gdC.r - 0.5) * 0.35;
          n += 0.22 * smoothstep(0.9, 0.1, abs(gdD.y + 0.3)) * step(gdD.y, 0.0);
          float th = 0.74 - 0.12 * uWet;
          gdPud = smoothstep(th, th + 0.025, n) * smoothstep(0.3, 0.75, uWet);
        }
        diffuseColor.rgb *= mix(1.0, 0.6, gdW) * mix(1.0, 0.6, gdPud);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 gdN = gdSample(tDetailN, vGWorld.xz, gdK, gdScale(gdK)).xyz * 2.0 - 1.0;
          if (gdFine > 0.0) gdN.xy += (gdK > 2.5 ? gdSample(tDetailN, vGWorld.xz + vec2(5.3, 11.9), 3.0, 0.85).xy * 2.0 - 1.0
            : gdSample(tDetailN, vGWorld.xz + vec2(13.7, 5.1), 2.0, 1.15).xy * 2.0 - 1.0) * gdFine * 1.2;
          if (gdAsph > 0.0) gdN = mix(gdN, gdSample(tDetailN, vGWorld.xz, 0.0, 2.2).xyz * 2.0 - 1.0, gdAsph * 0.8);
          gdN.xy *= gdFade * (1.0 - 0.45 * gdW) * (1.0 - gdPud) * (1.0 - gdGrate) * gdGN * (1.0 - 0.75 * gdIron);
          gdN.xy += gdTilt * gdFade * (1.0 - gdPud) * (1.0 - gdGrate);
          vec3 nW = normalize(vec3(gdN.x, gdN.z, -gdN.y));
          if (uRain > 0.01 && gdW > 0.05) {
            vec2 rip = gdRipples(vGWorld.xz, uFxTime) * uRain * gdFade;
            gdRipV = rip * (0.2 + 0.8 * gdPud);
            nW = normalize(nW + vec3(rip.x, 0.0, rip.y) * (0.12 + 0.5 * gdPud) * gdW);
          }
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gdK < 0.5 ? 0.82 : gdK < 1.5 ? mix(0.72, 0.86, gdAsph) : 0.95;
        roughnessFactor += (gdC.r - 0.5) * 0.3 * gdFade + gdRough;
        roughnessFactor = mix(roughnessFactor, 0.62, gdIron);
        roughnessFactor = mix(roughnessFactor, gdK > 2.5 ? 0.7 : 0.3 + (gdC.r - 0.5) * 0.2, gdW);
        roughnessFactor = mix(roughnessFactor, uReflOn > 0.5 ? 0.3 : 0.05, gdPud);`)
      .replace('#include <opaque_fragment>', `
        if (uReflOn > 0.5 && gdW > 0.02) {
          // Wet street as a blurred mirror: sharper in puddles, streaked
          // vertically like light on wet asphalt, Fresnel-weighted.
          vec4 rc = uReflMat * vec4(vGWorld, 1.0);
          vec2 ruv = rc.xy / rc.w + gdRipV * 0.015;
          float rb = mix(2.2, 0.2, gdPud);
          float st = mix(0.018, 0.004, gdPud);
          vec3 rcol = texture2D(tRefl, ruv, rb).rgb * 0.36
            + (texture2D(tRefl, ruv + vec2(0.0, st), rb).rgb + texture2D(tRefl, ruv - vec2(0.0, st), rb).rgb) * 0.22
            + (texture2D(tRefl, ruv + vec2(0.0, st * 2.4), rb).rgb + texture2D(tRefl, ruv - vec2(0.0, st * 2.4), rb).rgb) * 0.1;
          float cosT = clamp(normalize(cameraPosition - vGWorld).y, 0.0, 1.0);
          float fr = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
          float edge = smoothstep(0.0, 0.05, ruv.x) * smoothstep(1.0, 0.95, ruv.x) * smoothstep(0.0, 0.05, ruv.y) * smoothstep(1.0, 0.95, ruv.y);
          // Gravel and grass only mirror in their puddles.
          float rk = clamp(fr * gdW * mix(gdK > 1.5 ? 0.25 : 0.75, 1.0, gdPud) * edge, 0.0, 0.92);
          outgoingLight = mix(outgoingLight, rcol, rk);
        }
        #include <opaque_fragment>`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uNight > 0.02) {
          vec2 gdLuv = (vGWorld.xz - uLampMin) / uLampSize;
          vec3 gdLamp = vec3(1.0, 0.74, 0.42);
          // Painted pools (10 m radius), minus those of the lamps that are
          // real lights right now.
          float gdPool = texture2D(tLamps, gdLuv).r;
          for (int i = 0; i < 4; i++) {
            float k = max(0.0, 1.0 - distance(vGWorld.xz, uLive[i].xy) / 10.0);
            gdPool -= uLive[i].z * k * k;
          }
          totalEmissiveRadiance += diffuseColor.rgb * max(gdPool, 0.0) * uNight * gdLamp * uLampK;
          // Lit shop windows spill onto the pavement in front of them (some
          // shops are closed: soft gaps along the street).
          float gdShop = exp(-max(gdD.x, 0.0) / 1.7) * step(-0.2, gdD.x) * smoothstep(0.3, 0.6, gdNoise(vGWorld.xz * 0.22 + 40.0));
          totalEmissiveRadiance += diffuseColor.rgb * gdShop * uNight * uShopK * vec3(1.0, 0.88, 0.7);
          if (gdW > 0.05 && uReflOn < 0.5) {
            // Lamp heads mirrored by the wet ground: follow the reflected
            // view ray up to lamp height; the rougher the surface, the
            // longer the streak (several heights averaged).
            vec3 v = normalize(vGWorld - cameraPosition);
            vec3 r = vec3(v.x, max(-v.y, 0.012), v.z);
            float spread = mix(0.4, 0.1, gdPud);
            float refl = 0.0;
            for (int k = 0; k < 8; k++) {
              float hk = 5.8 * exp(spread * (float(k) - 3.5) / 3.5);
              vec2 hit = vGWorld.xz + r.xz * (hk / r.y);
              refl += texture2D(tLamps, (hit - uLampMin) / uLampSize, 1.5).g;
            }
            float fres = 0.35 + 0.65 * pow(1.0 - r.y, 4.0);
            totalEmissiveRadiance += gdLamp * refl * 0.15 * fres * uNight * gdW * mix(1.4, 3.2, gdPud);
          }
        }`);
  };
  material.needsUpdate = true;
}
