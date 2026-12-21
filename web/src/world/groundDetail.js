// Close-up detail for the ground: the big ground map (3 px per metre) keeps
// the layout and the road markings, and a world-space detail layer chosen
// per cell (road asphalt, pavement asphalt or granite slabs, Bellecour's
// red gravel, grass) adds the grain, the relief and the gloss of the real
// surfaces near the camera. A signed distance texture (walls, curb line)
// adds grime at the foot of the walls, granite curbs, tyre tracks and oil
// drips, gutters, manholes and drain grates.
//
// The grain is photographed: scans of real surfaces (Poly Haven, CC0),
// baked by tools/ground into two KTX2 atlases of six slots (colour as a
// modulator round mid grey; relief = normal and roughness). Each slot is a
// clean piece of the scan (no big crack, no joint), laid on the ground in
// hexagonal patches, each shifted and turned at random and blended into its
// neighbours (hex-tiling, Mikkelsen 2022): no tile repeats. The slabs'
// joints, the curbs and the wear are drawn by the shader.
//
// The lanes of Vieux Lyon (vieuxPaving.json, tools/city/web_paving.py) are
// granite setts, as the pictures taken there on foot show: two scans of
// setts, each hexagonal patch turned square to the nearest wall (the rows
// run along the lane), a band of slabs along the walls.

import * as THREE from 'three';
import { SHELTER, SHELTER_N } from './shelterFx.js';
import { pcrs } from './pcrsStreet.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { groundCells } from './textures.js';
import colourUrl from '../../../assets/textures/ground/sol-couleur.ktx2?url';
import reliefUrl from '../../../assets/textures/ground/sol-relief.ktx2?url';
import groundMeta from '../../../assets/textures/ground/ground.json';
import vieuxPaving from './vieuxPaving.json';

// Slots of the atlases (tools/ground/bake.py, 4 x 2): 0 road asphalt,
// 1 granite, 2 red gravel, 3 grass, 4 pavement asphalt, 5 slab stone, 6 and
// 7 granite setts; the metres one slot covers on the ground, the mean
// roughness of its scan.
const SLOTS_X = 4, SLOTS_Y = 2;
const SLOT_M = groundMeta.slots.map((s) => s.metres);
const SLOT_R = groundMeta.slots.map((s) => s.rough);

// Granite slabs, as on rue de la République and around Bellecour: courses
// of one width (6 in 2.2 m), slabs of two lengths (3 or 4 in 2.2 m), each
// course shifted so no joints line up.
export const PAVE_N = [3, 4, 3, 4, 3, 4], PAVE_O = [0.0, 0.62, 0.31, 0.12, 0.79, 0.45];

// The atlases, shared by every ground material; mid grey (no change) and a
// flat, middling relief until they are loaded.
const PHOTO = {
  tPhoto: { value: null },
  tPhotoN: { value: null },
};
{
  const c = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
  c.needsUpdate = true;
  const n = new THREE.DataTexture(new Uint8Array([128, 128, 200, 255]), 1, 1, THREE.RGBAFormat);
  n.needsUpdate = true;
  PHOTO.tPhoto.value = c;
  PHOTO.tPhotoN.value = n;
}
// The hex-tiled sampler of the atlases (shared with the road paint).
const PHOTO_GLSL = `
      float gpHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      // The photographed slots: metres each covers, mean roughness of its scan.
      const float GP_M[${SLOT_M.length}] = float[${SLOT_M.length}](${SLOT_M.map((v) => v.toFixed(4)).join(', ')});
      const float GP_R[${SLOT_R.length}] = float[${SLOT_R.length}](${SLOT_R.map((v) => v.toFixed(3)).join(', ')});
      const vec2 GP_N = vec2(${SLOTS_X.toFixed(1)}, ${SLOTS_Y.toFixed(1)});
      vec2 gpRot(vec2 v, float c, float s) { return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
      // Slot k of the atlases at the world point w, hex-tiled: a triangle grid
      // (edges of 0.3 slot), each vertex a patch of the slot shifted and turned
      // at random, the three round the point blended with sharpened weights.
      // col: colour modulator (1 = no change); rel: the normal's tilt along
      // world x and z, and the roughness.
      void gpHex(float k, vec2 w, out vec3 col, out vec3 rel) {
        int ki = int(k + 0.5);
        vec2 st = w / GP_M[ki];
        vec2 dx = dFdx(st), dy = dFdy(st);
        // (footprint capped: far away the coarse mips would mix the slots)
        dx *= min(1.0, 0.04 / max(length(dx), 1e-6)); dy *= min(1.0, 0.04 / max(length(dy), 1e-6));
        vec2 g = st / 0.3;
        vec2 sk = vec2(g.x - g.y * 0.57735027, g.y * 1.15470054);
        vec2 b = floor(sk), f = fract(sk);
        float z = 1.0 - f.x - f.y;
        vec3 wt; vec2 vv[3];
        if (z > 0.0) { wt = vec3(z, f.y, f.x); vv[0] = b; vv[1] = b + vec2(0.0, 1.0); vv[2] = b + vec2(1.0, 0.0); }
        else { wt = vec3(-z, 1.0 - f.y, 1.0 - f.x); vv[0] = b + 1.0; vv[1] = b + vec2(1.0, 0.0); vv[2] = b + vec2(0.0, 1.0); }
        wt = wt * wt; wt = wt * wt * wt; // (^6: one patch at a time, narrow blends)
        wt /= wt.x + wt.y + wt.z;
        // (most of the ground lies inside one patch: the others, under 2 %,
        // are not read, a third of the texture reads where nothing shows)
        wt *= step(0.02, wt);
        wt /= wt.x + wt.y + wt.z;
        vec2 slot = vec2(mod(k, GP_N.x), floor(k / GP_N.x));
        col = vec3(0.0); rel = vec3(0.0);
        for (int i = 0; i < 3; i++) {
          vec2 v = vv[i];
          float wi = wt[i];
          if (wi == 0.0) continue;
          vec2 c = vec2(v.x + 0.5 * v.y, v.y * 0.8660254) * 0.3;
          float a = gpHash(v + 0.37) * 6.2831853, ca = cos(a), sa = sin(a);
          vec2 t = 0.5 + (vec2(gpHash(v + 1.91), gpHash(v + 3.13)) - 0.5) * 0.36 + gpRot(st - c, ca, sa);
          vec2 uv = (slot + t) / GP_N;
          vec2 gx = gpRot(dx, ca, sa) / GP_N, gy = gpRot(dy, ca, sa) / GP_N;
          col += textureGrad(tPhoto, uv, gx, gy).rgb * wi;
          vec3 r = textureGrad(tPhotoN, uv, gx, gy).rgb;
          rel += vec3(gpRot(r.xy * 2.0 - 1.0, ca, -sa), r.z) * wi;
        }
        col *= 2.0;
      }`;
let photoLoad = null;
// Loads them once (the KTX2 decoder works in a worker; on GPUs that read
// BC7 they stay compressed: a byte a texel). Resolves when they are in,
// or when they failed (the ground keeps its plain grain then).
export function loadGroundPhotos(renderer) {
  if (photoLoad) return photoLoad;
  const ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).setWorkerLimit(1);
  if (renderer) ktx2.detectSupport(renderer);
  const one = (url, slot) => ktx2.loadAsync(url).then((t) => {
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = t.mipmaps && t.mipmaps.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.anisotropy = 8;
    t.needsUpdate = true;
    PHOTO[slot].value = t;
  });
  photoLoad = Promise.all([one(colourUrl, 'tPhoto'), one(reliefUrl, 'tPhotoN')])
    .catch((e) => console.warn('Sol photographié indisponible :', e && e.message ? e.message : e))
    .finally(() => ktx2.dispose());
  return photoLoad;
}

// Cell type → detail tile: 0 asphalt, 1 paving, 2 gravel, 3 grass (red).
// Green: a pavement poured in asphalt whatever its width, where the road
// data says so (zones: [{x0, x1, z0, z1, asphalt}]).
// (paving: the footways of the bridges' decks, 1 asphalt, 2 exposed
// aggregate concrete: green 255 / 128, bridgeDecks.js)
function typeTexture(grid, T, cells, zones = [], holes = null, paving = null) {
  const data = new Uint8Array(grid.w * grid.h * 4);
  for (let i = 0; i < cells.length; i++) {
    const t = cells[i];
    const k = t === T.ROAD ? 0 : t === T.PLAZA ? 2 : t === T.GRASS ? 3 : 1;
    data[i * 4] = k * 60;
    // (b: no street there, the rivers and what lies off the playable land)
    if (holes && holes[i]) data[i * 4 + 2] = 255;
    if (paving && paving[i]) data[i * 4 + 1] = paving[i] === 2 ? 128 : 255;
    data[i * 4 + 3] = 255;
  }
  // (alpha 128: the setts of Vieux Lyon's lanes, on its paving cells)
  const P = vieuxPaving;
  P.rows.forEach((row, j) => {
    const iz = grid.iz(P.z0 + j + 0.5);
    if (iz < 0 || iz >= grid.h) return;
    for (const [s, n] of row) {
      for (let x = s; x < s + n; x++) {
        const ix = grid.ix(P.x0 + x + 0.5);
        if (ix >= 0 && ix < grid.w && data[(iz * grid.w + ix) * 4] === 60) data[(iz * grid.w + ix) * 4 + 3] = 128;
      }
    }
  });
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
// (negative on the carriageway, positive on the sidewalk, ±8 m; the
// surveyed kerbs where there are some, kerbs.js), blue = to
// the edge of the gravel (positive inside it, ±8 m), alpha = how many
// leaves fall there (under and round the crowns of the trees).
function distTexture(grid, T, cells, trees) {
  const n = grid.w * grid.h;
  const ke = grid.kerbEdge;
  const toRoad = ke ? null : grid.distanceField((t) => t === T.ROAD, 9);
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
    // (the kerb's line where there is one: kerbs.js)
    const de = ke ? ke[i] : t === T.ROAD ? -(grid.distEdge[i] - 0.5) : toRoad[i] - 0.5;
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
// In the sun's light (1) or the shade (0) from its shadow map, after
// three's shadow chunk (the frost picks its state by it; the lighting does
// its own later).
export const SUN_LIT_GLSL = `#include <shadowmap_pars_fragment>
float gdSunLit() {
  #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )
    DirectionalLightShadow s = directionalLightShadows[0];
    return getShadow(directionalShadowMap[0], s.shadowMapSize, 1.0, s.shadowBias, s.shadowRadius, vDirectionalShadowCoord[0]);
  #else
    return 1.0;
  #endif
}`;

export const GROUND_FX = {
  uWet: { value: 0 },
  // Water run out over the street (systems/geyser.js: a broken hydrant):
  // up to four patches, x, z, radius (m), how wet (0-1).
  uSpill: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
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
  // Lamps shot out (systems/lampShots.js): their pools and wet reflections
  // taken out too (x, z, 1), the uDeadN nearest the camera.
  uDead: { value: [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Vector3(1e6, 1e6, 0)) },
  uDeadN: { value: 0 },
  // Planar mirror of the street (rendered by the graphics when wet).
  tRefl: { value: null },
  uReflMat: { value: new THREE.Matrix4() },
  uReflOn: { value: 0 },
  // Fallen leaves on the lawns, the gravel and the pavements (0 in summer;
  // world.treeSeason follows the game calendar).
  uLitter: { value: 0 },
  // Ice and hoarfrost (systems/frost.js): x the film frozen into black ice,
  // y the puddles frozen, z hoarfrost on the paving, w on the lawns (0-1);
  // uFrostB the same on the bridge decks (they freeze first).
  // uFrostS in the sun: the ground picks between them by the sun's shadow
  // map where they differ (frost stays in the shade, melts in the sun).
  uFrost: { value: new THREE.Vector4() },
  uFrostS: { value: new THREE.Vector4() },
  uFrostB: { value: new THREE.Vector4() },
  // Snow (systems/snow.js): x cm on the pavements, y on the lawns, z on
  // the carriageway, w its wear (0-0.5 packed into tracks by the traffic,
  // 0.5-1 slush in them); in the shade, uSnowS in the sun, uSnowB on the
  // bridge decks. uSnowX: x, y, z the pavements trampled (shade, sun,
  // decks), w how hard it snows now.
  uSnow: { value: new THREE.Vector4() },
  uSnowS: { value: new THREE.Vector4() },
  uSnowB: { value: new THREE.Vector4() },
  uSnowX: { value: new THREE.Vector4() },
  // What the sky reaches (systems/shelter.js, world/shelterFx.js): the
  // ground under an awning, a car, a crown is only as wet, as white, as
  // frosted as the rain, the snow and the night sky made it there.
  tShelter: SHELTER.tShelter,
  uShBox: SHELTER.uShBox,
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

export function applyGroundDetail(material, grid, T, trees = [], zones = [], holes = null, paving = null) {
  if (pcrs()) material.defines = { ...(material.defines || {}), GD_PCRS_COVERS: '' };
  const cells = groundCells(grid, T);
  const uniforms = {
    tType: { value: typeTexture(grid, T, cells, zones, holes, paving) },
    tDist: { value: distTexture(grid, T, cells, trees) },
    uGridMin: { value: new THREE.Vector2(grid.minX, grid.minZ) },
    uGridSize: { value: new THREE.Vector2(grid.w, grid.h) },
  };
  material.userData.detail = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, GROUND_FX, PHOTO);
    shader.vertexShader = 'varying vec3 vGWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vGWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `uniform sampler2D tPhoto; uniform sampler2D tPhotoN; uniform sampler2D tType; uniform sampler2D tDist;
      uniform vec2 uGridMin; uniform vec2 uGridSize; varying vec3 vGWorld;
      uniform float uWet; uniform float uRain; uniform float uFxTime; uniform float uNight; uniform vec4 uSpill[4];
      uniform sampler2D tLamps; uniform vec2 uLampMin; uniform vec2 uLampSize;
      uniform float uLampK; uniform float uShopK; uniform vec3 uLive[4]; uniform vec3 uDead[8]; uniform int uDeadN;
      uniform sampler2D tRefl; uniform mat4 uReflMat; uniform float uReflOn; uniform float uLitter;
      uniform vec4 uFrost; uniform vec4 uFrostS; uniform vec4 uFrostB;
      uniform vec4 uSnow; uniform vec4 uSnowS; uniform vec4 uSnowB; uniform vec4 uSnowX;
      uniform sampler2D tShelter; uniform vec4 uShBox;
      // x: metres to the nearest wall, y: metres to the curb line (< 0 on the road).
      vec2 gdDistAt(vec2 w) { vec2 d = texture2D(tDist, (w - uGridMin) / uGridSize).rg; return vec2(d.x * 9.0 - 1.0, (d.y - 0.5) * 16.0); }
      float gdPeAt(vec2 w) { return (texture2D(tDist, (w - uGridMin) / uGridSize).b - 0.5) * 16.0; }
      float gdType() { return floor(texture2D(tType, (vGWorld.xz - uGridMin) / uGridSize).r * 255.0 / 60.0 + 0.5); }
      const float GD_PN[6] = float[6](${PAVE_N.map((v) => v.toFixed(1)).join(', ')});
      const float GD_PO[6] = float[6](${PAVE_O.map((v) => v.toFixed(2)).join(', ')});
      float gdHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      ${PHOTO_GLSL}
      float gdNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(gdHash(i), gdHash(i + vec2(1.0, 0.0)), f.x), mix(gdHash(i + vec2(0.0, 1.0)), gdHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      // The puddles' noise: an integer hash, which the CPU reproduces bit for
      // bit (systems/puddles.js reads the water under the tyres from it).
      float gdPHash(vec2 p) {
        uvec2 q = uvec2(ivec2(p) + 32768);
        uint h = (q.x * 1597334677u) ^ (q.y * 3812015801u);
        h ^= h >> 16u; h *= 2246822519u; h ^= h >> 13u; h *= 3266489917u; h ^= h >> 16u;
        return float(h >> 8u) / 16777216.0;
      }
      float gdPNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(gdPHash(i), gdPHash(i + vec2(1.0, 0.0)), f.x), mix(gdPHash(i + vec2(0.0, 1.0)), gdPHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      // Granite setts (slots 6 and 7) at the world point w, hex-tiled as in
      // gpHex, but each patch turned so that its courses run square to the
      // nearest wall (across the lane: the gradient of the wall distance at
      // the patch's centre), or the other way round; which scan by broad
      // stretches (relaid ones). col, rel as gpHex's.
      void gdSetts(vec2 w, out vec3 col, out vec3 rel) {
        float M = GP_M[6];
        vec2 st = w / M;
        vec2 dx = dFdx(st), dy = dFdy(st);
        dx *= min(1.0, 0.04 / max(length(dx), 1e-6)); dy *= min(1.0, 0.04 / max(length(dy), 1e-6));
        vec2 g = st / 0.3;
        vec2 sk = vec2(g.x - g.y * 0.57735027, g.y * 1.15470054);
        vec2 b = floor(sk), f = fract(sk);
        float z = 1.0 - f.x - f.y;
        vec3 wt; vec2 vv[3];
        if (z > 0.0) { wt = vec3(z, f.y, f.x); vv[0] = b; vv[1] = b + vec2(0.0, 1.0); vv[2] = b + vec2(1.0, 0.0); }
        else { wt = vec3(-z, 1.0 - f.y, 1.0 - f.x); vv[0] = b + 1.0; vv[1] = b + vec2(1.0, 0.0); vv[2] = b + vec2(0.0, 1.0); }
        wt = wt * wt; wt = wt * wt * wt;
        wt /= wt.x + wt.y + wt.z;
        col = vec3(0.0); rel = vec3(0.0);
        for (int i = 0; i < 3; i++) {
          vec2 v = vv[i];
          float wi = wt[i];
          if (wi == 0.0) continue;
          vec2 c = vec2(v.x + 0.5 * v.y, v.y * 0.8660254) * 0.3;
          vec2 cw = c * M;
          vec2 gw = vec2(gdDistAt(cw + vec2(0.7, 0.0)).x - gdDistAt(cw - vec2(0.7, 0.0)).x,
                         gdDistAt(cw + vec2(0.0, 0.7)).x - gdDistAt(cw - vec2(0.0, 0.7)).x);
          float a = (length(gw) > 0.05 ? -atan(gw.y, gw.x) : 0.0) + floor(gpHash(v + 0.37) * 2.0) * 3.1415927;
          float ca = cos(a), sa = sin(a);
          float k = gdNoise(cw * 0.09 + 41.0) > 0.58 ? 7.0 : 6.0;
          float sc = M / GP_M[int(k)];
          vec2 slot = vec2(mod(k, GP_N.x), floor(k / GP_N.x));
          vec2 t = 0.5 + (vec2(gpHash(v + 1.91), gpHash(v + 3.13)) - 0.5) * 0.36 + gpRot(st - c, ca, sa) * sc;
          vec2 uv = (slot + t) / GP_N;
          vec2 gx = gpRot(dx, ca, sa) * sc / GP_N, gy = gpRot(dy, ca, sa) * sc / GP_N;
          col += textureGrad(tPhoto, uv, gx, gy).rgb * wi;
          vec3 r = textureGrad(tPhotoN, uv, gx, gy).rgb;
          rel += vec3(gpRot(r.xy * 2.0 - 1.0, ca, -sa), r.z) * wi;
        }
        col *= 2.0;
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
      .replace('#include <shadowmap_pars_fragment>', SUN_LIT_GLSL)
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
        float gdFade = 1.0 - smoothstep(35.0, 100.0, distance(cameraPosition, vGWorld));
        // The photographed grain: road asphalt, gravel, grass here (the
        // pavements choose theirs below). gdC: the modulator round 0.5,
        // gdRel: tilt and roughness, gdRM: the mean roughness of the scan.
        vec3 gdC = vec3(0.5), gdRel = vec3(0.0, 0.0, 0.75);
        float gdRM = 0.75;
        float gdSlot = gdK < 0.5 ? 0.0 : gdK < 1.5 ? -1.0 : gdK < 2.5 ? 2.0 : 3.0;
        if (gdSlot >= 0.0) {
          gdRM = GP_R[int(gdSlot)]; gdRel.z = gdRM;
          if (gdFade > 0.0) {
            vec3 c;
            gpHex(gdSlot, vGWorld.xz, c, gdRel);
            if (gdSlot < 0.5) c = 1.0 + (c - 1.0) * 1.25; // (the chips in the sun)
            gdC = c * 0.5;
            diffuseColor.rgb *= mix(vec3(1.0), c, gdFade);
          }
        }
        // Wear and grime, near and far: no two metres of street alike.
        float gdMacro = gdNoise(vGWorld.xz * 0.045) * 0.5 + gdNoise(vGWorld.xz * 0.16 + 5.0) * 0.3 + gdNoise(vGWorld.xz * 0.7 + 9.0) * 0.2;
        diffuseColor.rgb *= mix(0.84, 1.1, gdMacro) * mix(vec3(1.025, 1.0, 0.955), vec3(0.97, 0.99, 1.03), gdNoise(vGWorld.xz * 0.03 + 21.0));
        float gdRough = 0.0, gdIron = 0.0, gdFine = 0.0, gdGN = 1.0, gdAsph = 0.0, gdFaceK = 0.0;
        vec2 gdTilt = vec2(0.0), gdFaceN = vec2(0.0);
        if (gdK > 0.5 && gdK < 1.5) {
          // Lyon's ordinary sidewalks (under ~5 m from wall to curb) are
          // poured asphalt with patched repairs; pedestrian streets and
          // squares keep their stone slabs, each its own shade and set a
          // little out of level (the tile repeats, the slabs do not).
          // (and the wider ones the road data gives as asphalt)
          float gdAsphG = texture2D(tType, (vGWorld.xz - uGridMin) / uGridSize).g;
          float gdAsphZ = step(0.3, gdAsphG);
          // (a bridge's footway in exposed aggregate concrete, bridgeDecks.js)
          float gdConc = gdAsphZ * step(gdAsphG, 0.75);
          gdAsph = max(1.0 - smoothstep(4.6, 5.8, gdD.x + gdD.y), gdAsphZ) * step(-0.3, gdD.x);
          // The lanes of Vieux Lyon: setts, a band of slabs along the walls.
          float gdCob = step(texture2D(tType, (vGWorld.xz - uGridMin) / uGridSize).a, 0.75);
          gdAsph *= 1.0 - gdCob;
          gdCob *= smoothstep(0.8, 0.87, gdD.x);
          // The curb stands about 13 cm above the road. Seen from the road,
          // its face hides the first strip of pavement behind the curb line:
          // that strip is the face (lit as a wall turned to the road), and
          // the curb's top and the pavement come after it. (The ground is
          // flat: the strip's width is where the view ray would meet the
          // face, h·d/(H − h), so it holds still as the camera moves.)
          float gdY = gdD.y;
          float gdCamD = gdDistAt(cameraPosition.xz).y;
          if (gdCamD < -0.2 && gdD.y > -0.05 && gdD.y < 3.5) {
            float hw = clamp(0.13 * distance(cameraPosition.xz, vGWorld.xz) / max(cameraPosition.y - vGWorld.y - 0.13, 0.15), 0.0, 3.0);
            float fwy = fwidth(gdD.y);
            gdFaceK = step(-0.01, gdD.y) * (1.0 - smoothstep(hw - fwy, hw + fwy, gdD.y)) * smoothstep(0.004, 0.02, hw);
            gdY = gdD.y - hw;
            if (gdFaceK > 0.0) {
              vec2 gx = vec2(gdDistAt(vGWorld.xz + vec2(0.5, 0.0)).y - gdDistAt(vGWorld.xz - vec2(0.5, 0.0)).y,
                             gdDistAt(vGWorld.xz + vec2(0.0, 0.5)).y - gdDistAt(vGWorld.xz - vec2(0.0, 0.5)).y);
              gdFaceN = -gx / max(length(gx), 1e-4);
            }
          }
          // The curb, and the slabs where there are some, are granite.
          float gdCurbK = max(smoothstep(0.3, 0.2, gdY) * step(-0.05, gdY), gdFaceK);
          vec3 sc = vec3(1.0), sr = vec3(0.0, 0.0, GP_R[1]);
          float srm = GP_R[1];
          vec2 sid = vec2(0.0);
          if (gdAsph < 1.0 || gdCurbK > 0.0) {
            // The slab under this point: its course j (6 in 2.2 m), its
            // place along the course, a stone a shade off its neighbours
            // (now and then a replaced one, of another stone).
            vec2 uv = vGWorld.xz / 2.2;
            int j = min(int(floor((1.0 - fract(uv.y)) * 6.0)), 5);
            sid = vec2(floor(uv.x * GD_PN[j] - GD_PO[j]), floor(uv.y) * 6.0 - float(j)) * 1.37;
            float other = step(gdHash(sid + 9.9), 0.04) * (1.0 - gdAsph) * (1.0 - gdCurbK);
            srm = GP_R[other > 0.5 ? 5 : 1]; sr.z = srm;
            if (gdFade > 0.0) gpHex(other > 0.5 ? 5.0 : 1.0, vGWorld.xz + sid * 3.7, sc, sr);
            if (gdAsph < 1.0) {
              float sh = gdHash(sid + 0.5), sw = gdHash(sid + 7.1);
              vec3 slab = mix(vec3(1.0), sc, gdFade) * (0.94 + 0.12 * sh) * mix(vec3(1.025, 1.0, 0.97), vec3(0.97, 0.99, 1.03), sw);
              if (other > 0.5) slab *= vec3(0.93, 0.95, 0.98);
              // Joints of 5 mm full of grime, worn rounded edges (energy kept
              // as they shrink under the pixel: no shimmer, no dark grid far).
              float fy = (1.0 - fract(uv.y)) * 6.0 - float(j);
              float fx = fract(uv.x * GD_PN[j] - GD_PO[j]);
              vec2 e = vec2(min(fx, 1.0 - fx) * 2.2 / GD_PN[j], min(fy, 1.0 - fy) * 2.2 / 6.0);
              float ed = min(e.x, e.y), fw = fwidth(ed);
              float joint = (1.0 - smoothstep(0.0022, 0.0042 + fw, ed)) * 0.005 / (0.005 + fw);
              float worn = (1.0 - smoothstep(0.004, 0.018 + fw, ed)) * 0.015 / (0.015 + fw);
              slab *= 1.0 - 0.12 * worn;
              slab = mix(slab, vec3(0.42, 0.4, 0.37), joint);
              if (gdCob > 0.0) {
                vec3 cc = vec3(1.0), cr = vec3(0.0, 0.0, GP_R[6]);
                if (gdFade > 0.0) gdSetts(vGWorld.xz, cc, cr);
                // (granite of the Alps and the Lyonnais, beige and grey, warmer than the slabs)
                slab = mix(slab, mix(vec3(1.0), cc, gdFade) * vec3(1.05, 1.0, 0.92), gdCob);
                sc = mix(sc, cc, gdCob); sr = mix(sr, cr, gdCob); srm = mix(srm, GP_R[6], gdCob);
              }
              diffuseColor.rgb *= mix(vec3(1.0), slab, 1.0 - gdAsph);
              vec2 out2 = e.x < e.y ? vec2(fx < 0.5 ? -1.0 : 1.0, 0.0) : vec2(0.0, fy < 0.5 ? 1.0 : -1.0);
              float bev = (1.0 - smoothstep(0.0, 0.007 + fw, ed)) * 0.007 / (0.007 + fw);
              gdTilt = ((vec2(gdHash(sid + 3.3), gdHash(sid + 4.4)) - 0.5) * 0.06 + out2 * 0.7 * bev) * (1.0 - gdAsph) * (1.0 - gdCob);
              gdRough += (sh - 0.5) * 0.08 * (1.0 - gdAsph) + 0.1 * joint;
            }
          }
          vec3 ac = vec3(1.0), ar = vec3(0.0, 0.0, GP_R[4]);
          if (gdAsph > 0.0 && gdConc > 0.5) {
            // Exposed aggregate: the pebbles of the gravel scan, greyed, in a
            // pale cement, poured in bays with sawn joints every 3 m.
            if (gdFade > 0.0) { gpHex(2.0, vGWorld.xz * 0.7, ac, ar); ac = mix(vec3(dot(ac, vec3(0.33))), ac, 0.3); ac = 1.0 + (ac - 1.0) * 1.3; }
            vec2 bay = abs(fract(vGWorld.xz / 3.0 + 0.5) - 0.5) * 3.0;
            float joint = 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.012, min(bay.x, bay.y))) * gdFade;
            vec3 conc = vec3(0.34, 0.33, 0.31) * mix(vec3(1.0), ac, gdFade) * mix(0.9, 1.06, gdMacro) * joint;
            diffuseColor.rgb = mix(diffuseColor.rgb, conc, gdAsph);
          } else if (gdAsph > 0.0) {
            if (gdFade > 0.0) { gpHex(4.0, vGWorld.xz, ac, ar); ac = 1.0 + (ac - 1.0) * 1.5; }
            float rep = smoothstep(0.6, 0.62, gdNoise(vGWorld.xz * 0.3 + 77.0)) - 0.6 * smoothstep(0.66, 0.68, gdNoise(vGWorld.xz * 0.21 + 31.0));
            vec3 asph = vec3(0.1, 0.099, 0.096) * mix(vec3(1.0), ac, gdFade) * mix(0.86, 1.08, gdMacro) * (1.0 + 0.12 * rep);
            diffuseColor.rgb = mix(diffuseColor.rgb, asph, gdAsph);
          }
          gdC = mix(sc, ac, gdAsph) * 0.5;
          gdRel = mix(sr, ar, gdAsph);
          gdRM = mix(srm, gdConc > 0.5 ? GP_R[2] : GP_R[4], gdAsph);
          // Rain-splashed grime along the walls, chewing gum, stains.
          diffuseColor.rgb *= mix(0.86, 1.0, gdAsph);
          float base = smoothstep(1.6, 0.05, gdD.x) * (0.55 + 0.45 * gdNoise(vGWorld.xz * 1.3));
          diffuseColor.rgb *= 1.0 - 0.3 * base;
          float gum = step(0.988, gdHash(floor(vGWorld.xz * 7.0))) * gdFade;
          diffuseColor.rgb *= 1.0 - 0.4 * gum;
          float stain = smoothstep(0.7, 0.8, gdNoise(vGWorld.xz * 0.33 + 3.3));
          diffuseColor.rgb *= 1.0 - 0.16 * stain;
          gdRough -= 0.12 * stain;
          // The granite curb: grey, a joint every metre or so.
          float curb = smoothstep(0.27, 0.21, gdY) * step(0.0, gdY);
          {
            float cj = abs(fract(dot(vGWorld.xz, vec2(1.0)) / 1.2 + 0.5) - 0.5) * 1.2, cw = fwidth(cj);
            float cjoint = (1.0 - smoothstep(0.004, 0.008 + cw, cj)) * 0.008 / (0.008 + cw);
            vec3 cc = vec3(0.23, 0.226, 0.215) * mix(vec3(1.0), sc, gdFade) * (0.85 + 0.3 * gdMacro);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(cc, vec3(0.06, 0.057, 0.053), cjoint * 0.8), curb * 0.9);
            gdRel = mix(gdRel, sr, curb);
            gdRM = mix(gdRM, srm, curb);
            // The face: sawn granite, darker at its foot (road grime).
            vec3 fc = vec3(0.2, 0.196, 0.188) * mix(vec3(1.0), sc, gdFade) * (0.8 + 0.3 * gdMacro);
            diffuseColor.rgb = mix(diffuseColor.rgb, fc * mix(0.55, 1.0, smoothstep(-0.01, 0.6, gdD.y / max(gdD.y - gdY, 0.02))), gdFaceK);
            gdRel = mix(gdRel, sr * vec3(0.5, 0.5, 1.0), gdFaceK);
          }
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
          gdGN = 0.85; // (rolled: the stones show, they hardly stand up)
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
              float inP = 1.0 - smoothstep(-w, w, d);
              diffuseColor.rgb *= mix(1.0, rh < 0.25 ? 0.82 : 1.1, inP);
              if (rh < 0.25 && inP > 0.0 && gdFade > 0.0) {
                // (the newer ones laid in a finer mix)
                vec3 pc, pr;
                gpHex(4.0, vGWorld.xz, pc, pr);
                diffuseColor.rgb *= mix(vec3(1.0), pc / max(gdC * 2.0, vec3(0.05)), inP * gdFade);
                gdRel = mix(gdRel, pr, inP); gdRM = mix(gdRM, GP_R[4], inP);
              }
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
          // Manholes, away from the curb (unless the road survey's own
          // covers lie on the ground, streetCovers.js: the drain grates too).
          #ifndef GD_PCRS_COVERS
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
              // (the curb's face: the pavement branch, seen from the road)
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
          #endif
        } else if (gdK < 2.5) {
          // Red gravel (Bellecour): a finer grain near the camera; paths
          // packed by walkers along the edges and across the square (darker,
          // browner, smoother), loose dusty gravel between them, fresher
          // redder patches, footprints, pale pebbles, a stone edging.
          vec2 w = vGWorld.xz;
          float pe = (texture2D(tDist, (w - uGridMin) / uGridSize).b - 0.5) * 16.0;
          gdFine = 1.0 - smoothstep(10.0, 32.0, distance(cameraPosition, vGWorld));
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
          gdGN = mix(1.0, 0.55, trail) * mix(1.0, 1.15, dust);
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
          // (darker where the blades of grassTufts.js stand: the lawn's depth)
          diffuseColor.rgb *= mix(1.0, 0.82, gdFine);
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
          gdGN = mix(1.0, 0.5, bare);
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
        // Under a cover: as wet, as snowy as the sky made it there, and the
        // hoarfrost thin where the night sky is hidden (systems/shelter.js).
        float gdShW = 1.0, gdShS = 1.0, gdShSky = 1.0;
        if (uShBox.w > 0.5) {
          vec2 sg = (vGWorld.xz - uShBox.xy) * (uShBox.z / ${SHELTER_N.toFixed(1)});
          float se = max(abs(sg.x - 0.5), abs(sg.y - 0.5));
          if (se < 0.5) {
            vec4 st = texture2D(tShelter, sg);
            // (its border fades out: beyond it, the open street)
            float edge = smoothstep(0.5, 0.42, se);
            gdShW = mix(1.0, st.b, edge); gdShS = mix(1.0, st.a, edge); gdShSky = mix(1.0, 1.0 - st.g, edge);
          }
        }
        float gdWet = uWet * gdShW;
        float gdW = gdWet * (gdK > 2.5 ? 0.35 : 1.0);
        float gdPud = 0.0, gdPn = -1.0;
        vec2 gdRipV = vec2(0.0);
        if (gdK < 2.5 && gdWet > 0.3) {
          float n = gdPNoise(vGWorld.xz * 0.13) * 0.6 + gdPNoise(vGWorld.xz * 0.41 + 11.0) * 0.3 + (gdC.r - 0.5) * 0.35;
          n += 0.22 * smoothstep(0.9, 0.1, abs(gdD.y + 0.3)) * step(gdD.y, 0.0);
          float th = 0.74 - 0.12 * gdWet;
          gdPud = smoothstep(th, th + 0.025, n) * smoothstep(0.3, 0.75, gdWet);
          gdPn = n - th;
        }
        #ifdef GD_DECK
        vec4 gdFr = uFrostB;
        #else
        vec4 gdFr = uFrost;
        if (any(notEqual(uFrost, uFrostS))) gdFr = mix(uFrost, uFrostS, gdSunLit());
        #endif
        // (the hydrant's run-off below stays liquid: its puddles are not ice)
        float gdIceP = gdPud * gdFr.y;
        // Water run out of a broken hydrant: a wet sheet round it with a
        // ragged edge, further along the gutter, a film of water where it
        // falls and in the low spots.
        for (int i = 0; i < 4; i++) {
          if (uSpill[i].z <= 0.0) continue;
          float sd = distance(vGWorld.xz, uSpill[i].xy);
          if (sd > uSpill[i].z * 2.6) continue;
          float gut = smoothstep(1.1, 0.0, abs(gdD.y + 0.3)) * step(gdD.y, 0.4);
          sd *= mix(1.0, 0.42, gut);
          float sr = uSpill[i].z * (0.78 + 0.4 * gdPNoise(vGWorld.xz * 0.55 + float(i) * 7.3));
          float sk = smoothstep(sr, sr * 0.72, sd) * uSpill[i].w * (gdK > 2.5 ? 0.6 : 1.0);
          gdW = max(gdW, sk);
          float sn = gdPNoise(vGWorld.xz * 0.9 + 3.0) * 0.6 + (gdC.r - 0.5) * 0.5 + smoothstep(sr * 0.5, 0.0, sd) * 0.6 + gut * 0.25;
          gdPud = max(gdPud, sk * smoothstep(0.42, 0.62, sn) * (gdK < 2.5 ? 1.0 : 0.4));
        }
        diffuseColor.rgb *= mix(1.0, 0.6, gdW) * mix(1.0, 0.6, gdPud - 0.6 * gdIceP);
        // Ice and frost (systems/frost.js reads the same patches).
        float gdIceF = 0.0, gdRime = 0.0, gdCrack = 0.0;
        if (gdFr.x + gdFr.y + gdFr.z + gdFr.w > 0.0) {
          vec2 w = vGWorld.xz;
          if (gdFr.x > 0.0 && gdK < 1.5) {
            // Black ice: the film frozen, thicker in its patches (frost.js
            // blackPatch): darker and glassier, no grain showing through.
            float bp = smoothstep(0.38, 0.58, gdPNoise(w * 0.23 + 5.0) * 0.7 + gdPNoise(w * 0.9 + 17.0) * 0.3);
            gdIceF = gdFr.x * (0.35 + 0.65 * bp) * (1.0 - gdPud);
            diffuseColor.rgb *= 1.0 - 0.14 * gdIceF * bp;
          }
          if (gdIceP > 0.0) {
            // A frozen puddle: a plate of clear ice over the dark ground,
            // milky white at its rim (thin ice the water drained from) and
            // in its trapped bubbles, cracks near the camera.
            float rim = 1.0 - smoothstep(0.0, 0.05, gdPn);
            float bub = smoothstep(0.62, 0.8, gdNoise(w * 7.0 + 13.0)) * (0.4 + 0.6 * gdFade);
            float milky = clamp(0.12 + 0.75 * rim + 0.35 * bub + 0.2 * gdNoise(w * 1.7 + 3.0), 0.0, 1.0);
            if (gdFade > 0.0) {
              // (hair-thin, and only in the plates a heel or a tyre has
              // struck: most frozen puddles stay whole)
              float n1 = gdNoise(w * 2.2 + 51.0) - 0.5, n2 = gdNoise(w * 5.3 + 77.0) - 0.5;
              float c1 = 1.0 - smoothstep(0.0, fwidth(n1) * 0.9 + 0.002, abs(n1));
              float c2 = 1.0 - smoothstep(0.0, fwidth(n2) * 0.9 + 0.002, abs(n2));
              float hit = smoothstep(0.58, 0.72, gdNoise(w * 0.45 + 9.0));
              gdCrack = max(c1, c2 * 0.6) * hit * gdFade * smoothstep(0.01, 0.06, gdPn);
            }
            vec3 ice = mix(diffuseColor.rgb * 0.85, vec3(0.46, 0.49, 0.52), milky * 0.85);
            ice = mix(ice, vec3(0.58, 0.61, 0.64), gdCrack * 0.4);
            diffuseColor.rgb = mix(diffuseColor.rgb, ice, gdIceP);
          }
          if (gdFr.z + gdFr.w > 0.0) {
            // Hoarfrost: white needles on the blades and the soil of the
            // lawns, a dusting over the paving, thinner on the carriageway
            // (the traffic keeps it clearer, the gutters hold it) and on
            // ice; the iron of the grates frosts too.
            float rn = gdNoise(w * 0.6 + 91.0) * 0.55 + gdNoise(w * 3.1 + 7.0) * 0.3 + gdNoise(w * 19.0) * 0.15;
            if (gdK > 2.5) gdRime = gdFr.w * smoothstep(0.1, 0.6, rn + 0.35 * gdFr.w - 0.15);
            else {
              float car = gdK < 0.5 ? 0.3 + 0.7 * smoothstep(-1.2, 0.0, gdD.y) : 1.0;
              gdRime = gdFr.z * smoothstep(0.25, 0.7, rn + 0.3 * gdFr.z - 0.15) * car;
            }
            gdRime *= (1.0 - 0.6 * gdIceP) * mix(0.15, 1.0, gdShSky);
            // (a silvery coat: the blades' green and the paving's grain show
            // through it, the needles catch the light in specks up close)
            float spk = smoothstep(0.55, 0.95, gdNoise(w * 37.0) * 0.6 + gdNoise(w * 83.0) * 0.4);
            vec3 rc = vec3(0.6, 0.63, 0.66) * (0.85 + 0.3 * spk * (0.4 + 0.6 * gdFade));
            // (frost whitens: it never darkens a white line or a pale slab)
            if (gdK > 2.5) diffuseColor.rgb = max(diffuseColor.rgb, mix(diffuseColor.rgb, rc, gdRime * (0.35 + 0.25 * spk)));
            else diffuseColor.rgb = max(diffuseColor.rgb, mix(diffuseColor.rgb, rc * 1.12, gdRime * (gdK > 1.5 ? 0.42 : 0.3) * (0.75 + 0.5 * spk)));
          }
        }
        // Snow (systems/snow.js reads the same tracks and the same cover):
        // white on the lawns first, then the pavements (trampled grey along
        // their middle), on the carriageway two packed tracks a lane that
        // the salt turns to slush, loose snow heaped in the gutters; thin
        // snow lies in patches, thinner under the eaves along the walls.
        float gdSnow = 0.0, gdSlush = 0.0;
        {
          #ifdef GD_DECK
          vec4 gdSn = uSnowB; float gdTrod = uSnowX.z;
          #else
          vec4 gdSn = uSnow; float gdTrod = uSnowX.x;
          if (any(notEqual(uSnow, uSnowS))) { float gsl = gdSunLit(); gdSn = mix(uSnow, uSnowS, gsl); gdTrod = mix(uSnowX.x, uSnowX.y, gsl); }
          #endif
          if (gdSn.x + gdSn.y + gdSn.z > 0.0) {
            vec2 w = vGWorld.xz;
            float sn = gdNoise(w * 0.45 + 23.0) * 0.55 + gdNoise(w * 2.3 + 5.0) * 0.3 + gdNoise(w * 11.0) * 0.15;
            float d = gdK > 2.5 ? gdSn.y : gdSn.x, pack = 0.0, sl = 0.0;
            if (gdK < 0.5) {
              float y = -gdD.y;
              float ph = mod(y + (gdNoise(w * 0.04 + 3.0) - 0.5) * 0.6, 3.2);
              float ta = (ph - 1.0) / 0.3, tb = (ph - 2.6) / 0.3;
              float pk = min(1.0, gdSn.w * 2.0), sh = max(0.0, gdSn.w * 2.0 - 1.0);
              float tr = max(exp(-ta * ta), exp(-tb * tb)) * smoothstep(0.5, 0.9, y) * pk;
              d = gdSn.z * (1.0 - 0.75 * tr) * (y < 0.6 ? 1.3 : 1.0);
              pack = tr * (1.0 - sh / max(pk, 1e-3));
              sl = tr * sh / max(pk, 1e-3);
            } else if (gdK < 2.5) {
              pack = gdTrod * 0.7 * smoothstep(0.5, 1.3, gdD.x) * smoothstep(0.4, 1.0, gdD.y);
            }
            d *= mix(0.3, 1.0, smoothstep(0.15, 1.1, gdD.x)) * gdShS;
            pack *= gdShS; sl *= gdShS;
            gdSnow = smoothstep(0.08, 0.9, d * (0.55 + 0.9 * sn) + 0.6 * (pack + sl));
            gdSlush = sl * gdSnow;
            vec3 sc = vec3(0.8, 0.82, 0.86) * (0.93 + 0.1 * sn);
            sc = mix(sc, vec3(0.5, 0.5, 0.52) * (0.85 + 0.25 * gdNoise(w * 3.0)), pack);
            sc = mix(sc, mix(diffuseColor.rgb * 0.55, vec3(0.2, 0.19, 0.17), 0.45), sl);
            diffuseColor.rgb = mix(diffuseColor.rgb, sc, gdSnow);
            // (slush is wet and glossy; under the white the puddles, the ice
            // and the hoarfrost no longer show)
            float hid = gdSnow * (1.0 - sl);
            gdW = max(gdW * (1.0 - hid), gdSlush);
            gdPud *= 1.0 - hid; gdIceP *= 1.0 - hid; gdIceF *= 1.0 - hid; gdRime *= 1.0 - hid; gdCrack *= 1.0 - hid;
          }
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // (the scans' tilt along world x and z; up is y)
          vec2 gdN = gdRel.xy * gdFade * (1.0 - 0.45 * gdW) * (1.0 - gdPud) * (1.0 - gdGrate) * gdGN * (1.0 - 0.75 * gdIron);
          gdN += gdTilt * gdFade * (1.0 - gdPud) * (1.0 - gdGrate);
          // (the ice's cracks catch the light)
          if (gdCrack > 0.0) gdN += vec2(gdNoise(vGWorld.xz * 9.0) - 0.5, gdNoise(vGWorld.xz * 9.0 + 5.0) - 0.5) * 0.5 * gdCrack;
          // (snow smooths the paving's relief away into soft drifts)
          if (gdSnow > 0.0) gdN = gdN * (1.0 - 0.85 * gdSnow) + (vec2(gdNoise(vGWorld.xz * 1.3 + 7.0), gdNoise(vGWorld.xz * 1.3 + 19.0)) - 0.5) * 0.16 * gdSnow * (1.0 - gdSlush) * gdFade;
          vec3 nW = normalize(vec3(gdN.x, sqrt(max(1.0 - dot(gdN, gdN), 0.04)), gdN.y));
          if (gdFaceK > 0.0) nW = normalize(mix(nW, vec3(gdFaceN.x + gdN.x * 0.3, 0.06, gdFaceN.y + gdN.y * 0.3), gdFaceK));
          if (uRain > 0.01 && gdW > 0.05) {
            // (no rings on ice: the rain freezes where it lands)
            vec2 rip = gdRipples(vGWorld.xz, uFxTime) * uRain * gdShW * gdFade * (1.0 - max(gdIceP, gdIceF));
            gdRipV = rip * (0.2 + 0.8 * gdPud);
            nW = normalize(nW + vec3(rip.x, 0.0, rip.y) * (0.12 + 0.5 * gdPud) * gdW);
          }
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gdK < 0.5 ? 0.82 : gdK < 1.5 ? mix(0.72, 0.86, gdAsph) : 0.95;
        roughnessFactor += (gdRel.z - gdRM) * gdFade + gdRough;
        roughnessFactor = mix(roughnessFactor, 0.62, gdIron);
        roughnessFactor = mix(roughnessFactor, gdK > 2.5 ? 0.7 : 0.3 + (gdC.r - 0.5) * 0.2, gdW);
        roughnessFactor = mix(roughnessFactor, uReflOn > 0.5 ? 0.3 : 0.05, gdPud);
        // (ice: glassy but crazed; hoarfrost: matt, it kills the wet sheen)
        roughnessFactor = mix(roughnessFactor, 0.16 + 0.5 * gdCrack, gdIceP * 0.8);
        roughnessFactor -= 0.08 * gdIceF;
        roughnessFactor = mix(roughnessFactor, 0.92, gdRime);
        roughnessFactor = mix(roughnessFactor, 0.78, gdSnow * (1.0 - gdSlush));`)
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
          float rk = clamp(fr * gdW * mix(gdK > 1.5 ? 0.25 : 0.75, 1.0, gdPud - 0.45 * gdIceP) * edge * (1.0 - gdRime), 0.0, 0.92);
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
          for (int i = 0; i < 8; i++) {
            if (i >= uDeadN) break;
            float k = max(0.0, 1.0 - distance(vGWorld.xz, uDead[i].xy) / 10.0);
            gdPool -= uDead[i].z * k * k;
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
              float rg = texture2D(tLamps, (hit - uLampMin) / uLampSize, 1.5).g;
              for (int j = 0; j < 8; j++) {
                if (j >= uDeadN) break;
                vec2 dd = hit - uDead[j].xy;
                rg -= uDead[j].z * exp(-dot(dd, dd) / 1.1);
              }
              refl += max(rg, 0.0);
            }
            float fres = 0.35 + 0.65 * pow(1.0 - r.y, 4.0);
            totalEmissiveRadiance += gdLamp * refl * 0.15 * fres * uNight * gdW * mix(1.4, 3.2, gdPud) * (1.0 - gdRime);
          }
        }`);
  };
  material.needsUpdate = true;
}

// Road paint (lines, zebras, cycle-lane signs) laid on the asphalt: a thin
// coat that shows the grain and the relief of the road under it, a little
// worn where it is thickest.
export function applyPaintGrain(material) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, PHOTO);
    shader.vertexShader = 'varying vec3 vPWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vPWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = 'uniform sampler2D tPhoto; uniform sampler2D tPhotoN; varying vec3 vPWorld;\n' + PHOTO_GLSL + '\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float gpFade = 1.0 - smoothstep(30.0, 90.0, distance(cameraPosition, vPWorld));
        vec3 gpC = vec3(1.0), gpRel = vec3(0.0, 0.0, 0.7);
        if (gpFade > 0.0) gpHex(0.0, vPWorld.xz, gpC, gpRel);
        // (the binder's dark pores stay dark, the stones take the paint)
        diffuseColor.rgb *= mix(vec3(1.0), sqrt(gpC), 0.8 * gpFade);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 gpN = gpRel.xy * 0.7 * gpFade;
          vec3 nW = normalize(vec3(gpN.x, sqrt(max(1.0 - dot(gpN, gpN), 0.04)), gpN.y));
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`);
  };
  material.needsUpdate = true;
}
