// The city: the Presqu'île as it is, from the north of the Cordeliers to
// Ainay, between the Saône and the Rhône (zone.js). In the middle the IGN
// slice of rue de la République (BD TOPO buildings, from
// assets/geo/processed/rue-republique), whose frame the whole game shares;
// round it every building of the Métropole's roof survey (roofs.js), the
// streets, pavements and squares of its road survey (sliceStreet.json),
// place Bellecour where it is (bellecour.js), the rivers, bridges and far
// banks as they are (farCity.js).

import { addKnock, hideParts } from './knockExtra.js';
import * as THREE from 'three';
import { treeKit, barkOf, bareSeason, evergreen, leafLitter } from './trees.js';
import { applyGroundDetail, GROUND_FX, loadGroundPhotos } from './groundDetail.js';
import { kerbEdge } from './kerbs.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Grid, T } from './grid.js';
import { RoofTops } from './roofTops.js';
import {
  makeGroundTexture, groundTexture, makeSignTexture, deriveNormalMap,
  BAY_W, FLOOR_H, BAYS, FLOORS, GROUND_H, SHOP_BAYS,
} from './textures.js';
import { makeShopfront } from './shopfronts.js';
import { paintOffThread } from './painted.js';
import { displayGoods } from './shopDisplays.js';
import osmShops from './osmShops.json';
import { buildStreetFurniture } from './streetFurniture.js';
import { applyWindowRooms, ROOM_FX } from './windowRooms.js';
import { makeRng, hashString, dist } from '../util.js';
import { buildBellecour, lampGeometries, metroEntrance, metroLift } from './bellecour.js';
import { wellPlan, wellHole, reserveWell, buildMetroWells } from './metroWells.js';
import { deckPaving, buildDeckTops } from './bridgeDecks.js';
import { buildRiverScene, waterGeometry, waterMap, riverAt, WATER_Y, isWater } from './riverScene.js';
import { patchWaterMaterial, WATER_FX } from './water.js';
import { buildFacadeDetail, buildRoadMarkings } from './cityDetail.js';
import { buildRoadPaint } from './roadPaint.js';
import { buildStreetCovers } from './streetCovers.js';
import { buildSliceGround } from './realShops.js';
import { wallEdge } from './glbDetail.js';
import { snowOn } from './snowFx.js';
import { loadSliceRoofs, wallCut, emitRoofs, emitSurveyWalls, emitDormers, findStacks, roofHeightAt, roofHeightIndex, surveyMeshes, podiumTower, PODIUM_H } from './roofs.js';
import { LANDMARK_GLB, buildLandmarks } from './landmarks.js';
import landmarkDefs from '../../../tools/landmarks/landmarks.json';
import { buildBartholdi } from './bartholdi.js';
import { BAKED, PHOTOS, bakedBlock, bakedWall, wallNear, roofNear, holeSplit, windowedWall, buildSliceBlocks, fadeNear, fadeDepth, updateNear, vieuxColour } from './sliceBlocks.js';
import { buildWindowRelief } from './windowRelief.js';
import { buildGrassTufts } from './grassTufts.js';
import { graniteMaterial, graniteUV } from './granite.js';
import glbUrl from '../../../assets/geo/processed/rue-republique/rue-republique.glb?url';
import sliceStreet from './sliceStreet.json';
import streetPlates from './streetPlates.json';
import osmSliceStreet from './osmSliceStreet.json';
import { pcrs } from './pcrsStreet.js';
import { wasteBins, WASTE_OFF } from './wasteBins.js';
import { planVelov } from './bellecourStreet.js';
import { ZONE, inSquare } from './zone.js';
import { buildFarCity } from './farCity.js';
import { buildFarMesh } from './farMesh.js';
import { buildJacobins, BASIN_R } from './jacobins.js';
import { buildSliceMonuments } from './sliceMonuments.js';
import { bendFlatMeshes } from './relief.js';
import { buildSteps } from './steps.js';
import { setOccluders } from '../render/occlusion.js';
import { planTram, buildTramLine } from './tramLine.js';

export const WORLD = ZONE;
// The Fontaine des Jacobins: the centre of its basin's wall (the Métropole's
// survey, a circle of 11.44 m radius; real x 9.67, z 276.17 in the slice's
// frame), its front on the axis of rue Gasparin (heading of the street's
// first stretch south of the square).
const JACOBINS = { x: 9.67 - 166.55, z: 276.17 - 36.35, ry: Math.atan2(-6.96, 86.81) };

// Building tints (sRGB, converted to the linear working space): the cream
// and honey stone of the Presqu'île...
const lin = (hex) => new THREE.Color(hex).toArray();
const TINTS = ['#f4ece0', '#efe2cc', '#e9e2d8', '#f0dfca', '#f3e4c6', '#ebe6de', '#e8d6be', '#f6f0e6'].map(lin);
// ...and the ochres and pinks of the rendered walls in the side streets.
const OCHRES = [
  '#e8c07a', '#e3a98c', '#e8bfae', '#f0d79a', '#d99e6c', '#f2e8d2', '#dcd8d0', '#edb27a', '#e6cfaf', '#d9a58e',
].map(lin);
// Share of the lit windows of the facades still lit at hour h: all of them
// in the evening, fewer and fewer after 22 h, a few insomniacs at 3 h, the
// early risers from 5 h.
function litShare(h) {
  const pts = [[0, 0.62], [2, 0.3], [5, 0.15], [6.5, 0.55], [8, 1], [22, 1], [24, 0.62]];
  for (let i = 1; i < pts.length; i++) {
    const [h0, a] = pts[i - 1], [h1, b] = pts[i];
    if (h <= h1) return a + (b - a) * Math.max(0, (h - h0) / (h1 - h0));
  }
  return 1;
}

// Vertex colour of a building's upper floors.
const wallTint = (info) => info.real || (info.style === 1 ? OCHRES[Math.floor(info.uOff * 7) % OCHRES.length] : info.tint);
// The rendered wall of a house of Vieux Lyon from the colour photographed on
// it (sRGB 0..255): its hue, at the lightness of a fresh render. The bake
// brings every front towards one sunlit stone (tools/landmarks P.target),
// which leaves a third of the saturation (Vieux Lyon's median 0.11 against
// the Presqu'île's 0.06): it is given back.
function renderTint(rgb) {
  const c = new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
  const hsl = c.getHSL({}, THREE.SRGBColorSpace);
  c.setHSL(hsl.h, Math.min(0.55, Math.max(0.12, hsl.s * 3)), 0.78, THREE.SRGBColorSpace);
  return c.toArray();
}
// The two fronts of place Bellecour: a pale, warm limestone.
const BELLECOUR_STONE = lin('#ecdcc0');
const ROOF_TINTS = [[0.64, 0.68, 0.74], [0.9, 0.55, 0.42], [0.84, 0.5, 0.38], [0.62, 0.64, 0.66]];

// Accumulates building triangles into material groups: 0 and 5 shopfronts,
// 1, 2 and 4 upper floors (styles 0, 1, 2), 3 roofs, 6 the plain stone ground
// floor of the IGN slice (its real shops are built in 3D, see realShops.js).
export class BuildingBatch {
  constructor() {
    this.groups = [0, 1, 2, 3, 4, 5, 6].map(() => ({ pos: [], nor: [], uv: [], col: [], nr: [] }));
    this.sliceGround = [];
  }

  // p: array of 3 THREE.Vector3; n: outward normal; info: {style, tint, roof, uOff}
  addTriangle(p, n, info) {
    // (a far building stands on its own ground, info.y0: built from it)
    if (info.y0) p = p.map((v) => new THREE.Vector3(v.x, v.y - info.y0, v.z));
    if (n.y > 0.35) {
      this.emit(3, p, n, info, (v) => [v.x / 4, v.z / 4], info.roof);
      return;
    }
    if (n.y < -0.5) return; // floors under buildings are never seen
    const len = Math.hypot(n.x, n.z) || 1;
    const tx = n.z / len, tz = -n.x / len;
    const along = (v) => v.x * tx + v.z * tz + info.uOff;
    const uFn = (v) => along(v) / (BAY_W * BAYS);
    const uShop = (v) => along(v) / (BAY_W * SHOP_BAYS);
    const below = clipPoly(p, GROUND_H, true);
    const above = clipPoly(p, GROUND_H, false);
    if (below.length >= 3 && info.glb) {
      // The slice's ground floor is kept apart: realShops.js cuts the real
      // shop windows out of it (buildSliceGround).
      this.sliceGround.push({ poly: below, n, info });
    } else if (below.length >= 3) {
      // Two shopfront textures, picked per building.
      const sg = Math.floor(info.uOff * 10) % 2 ? 5 : 0;
      this.emitPoly(sg, below, n, info, (v) => [uShop(v), Math.max(0, v.y) / GROUND_H], [1, 1, 1]);
    }
    if (above.length >= 3) {
      const tint = wallTint(info);
      this.emitPoly(info.style === 2 ? 4 : 1 + info.style, above, n, info, (v) => [uFn(v), (v.y - GROUND_H) / (FLOOR_H * FLOORS)], tint);
    }
  }

  // A wall above the ground floor (the walls of the real roofs, roofs.js),
  // painted like the building's upper floors.
  addWall(poly, n, info) {
    if (poly.length < 3) return;
    const e1 = new THREE.Vector3().subVectors(poly[1], poly[0]), e2 = new THREE.Vector3().subVectors(poly[2], poly[0]);
    if (e1.cross(e2).dot(n) < 0) poly = poly.slice().reverse();
    const len = Math.hypot(n.x, n.z) || 1, tx = n.z / len, tz = -n.x / len;
    const uFn = (v) => (v.x * tx + v.z * tz + info.uOff) / (BAY_W * BAYS);
    this.emitPoly(info.style === 2 ? 4 : 1 + info.style, poly, n, info, (v) => [uFn(v), (v.y - GROUND_H) / (FLOOR_H * FLOORS)], wallTint(info));
  }

  // Sloped roof triangle: tiles run down the slope.
  addRoofTri(p, n, info) {
    const l = Math.hypot(n.x, n.z) || 1;
    const dx = n.x / l, dz = n.z / l;
    this.emit(3, p, n, info, (v) => [(v.z * dx - v.x * dz) / 4, (v.x * dx + v.z * dz) / 4], info.roof);
  }

  emitPoly(g, poly, n, info, uvFn, col) {
    for (let i = 1; i + 1 < poly.length; i++) this.emit(g, [poly[0], poly[i], poly[i + 1]], n, info, uvFn, col);
  }

  emit(g, tri, n, info, uvFn, col) {
    const G = this.groups[g];
    for (const v of tri) {
      G.pos.push(v.x, v.y + ((info && info.y0) || 0) + (info && info.bend ? info.bend(v.x, v.z) : 0), v.z);
      G.nor.push(n.x, n.y, n.z);
      const uv = uvFn(v);
      G.uv.push(uv[0], uv[1]);
      G.col.push(col[0], col[1], col[2]);
      G.nr.push((info && info.near) || 0);
    }
  }

  addBox(x0, z0, x1, z1, h, info, y0 = -0.5) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const quad = (a, b, c, d, n) => {
      this.addTriangle([a, b, c], n, info);
      this.addTriangle([a, c, d], n, info);
    };
    // Walls (counter-clockwise seen from outside).
    quad(V(x0, y0, z1), V(x1, y0, z1), V(x1, h, z1), V(x0, h, z1), new THREE.Vector3(0, 0, 1));
    quad(V(x1, y0, z0), V(x0, y0, z0), V(x0, h, z0), V(x1, h, z0), new THREE.Vector3(0, 0, -1));
    quad(V(x1, y0, z1), V(x1, y0, z0), V(x1, h, z0), V(x1, h, z1), new THREE.Vector3(1, 0, 0));
    quad(V(x0, y0, z0), V(x0, y0, z1), V(x0, h, z1), V(x0, h, z0), new THREE.Vector3(-1, 0, 0));
    quad(V(x0, h, z1), V(x1, h, z1), V(x1, h, z0), V(x0, h, z0), new THREE.Vector3(0, 1, 0));
  }

  build(materials) {
    const geo = new THREE.BufferGeometry();
    const total = this.groups.reduce((s, G) => s + G.pos.length / 3, 0);
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2), col = new Float32Array(total * 3), nr = new Float32Array(total);
    let start = 0;
    this.groups.forEach((G, i) => {
      pos.set(G.pos, start * 3); nor.set(G.nor, start * 3); uv.set(G.uv, start * 2); col.set(G.col, start * 3); nr.set(G.nr, start);
      const count = G.pos.length / 3;
      geo.addGroup(start, count, i);
      start += count;
    });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    // (what the photographed blocks draw further out: sliceBlocks.js)
    if (nr.some((v) => v)) geo.setAttribute('aNear', new THREE.Float32BufferAttribute(nr, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // The lists are copied: let them go (a batch can stay referenced by
    // what was built with it, and they weigh hundreds of megabytes).
    for (const G of this.groups) G.pos = G.nor = G.uv = G.col = G.nr = [];
    return mesh;
  }
}

// The mean colour of a canvas, linear (null if it cannot be read).
function meanColour(img) {
  if (!img || !img.getContext) return null;
  const d = img.getContext('2d').getImageData(0, 0, img.width, img.height).data, s = [0, 0, 0], c = new THREE.Color();
  let n = 0;
  for (let k = 0; k < d.length; k += 4 * 7) {
    c.setRGB(d[k] / 255, d[k + 1] / 255, d[k + 2] / 255, THREE.SRGBColorSpace);
    s[0] += c.r; s[1] += c.g; s[2] += c.b; n++;
  }
  return n ? s.map((v) => v / n) : null;
}

// Sutherland–Hodgman against the plane y = h; keep the part below (or above).
function clipPoly(poly, h, keepBelow) {
  const inside = (v) => (keepBelow ? v.y <= h : v.y >= h);
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const t = (h - a.y) / (b.y - a.y);
      out.push(new THREE.Vector3(a.x + (b.x - a.x) * t, h, a.z + (b.z - a.z) * t));
    }
  }
  return out;
}

// The ground map (textures.js makeGroundTexture) painted in a worker: a
// promise of the texture; painted in place if workers are missing or fail.
// (`w`: the worker, started early so that its code is loaded by then)
function groundMapOffThread(grid, px, w) {
  if (!w) return Promise.resolve(makeGroundTexture(grid, T, px));
  const g = { cells: grid.cells.slice(), distEdge: grid.distEdge.slice(), w: grid.w, h: grid.h, paintAs: grid.paintAs || null, kerbEdge: grid.kerbEdge ? grid.kerbEdge.slice() : null };
  return new Promise((resolve) => {
    const done = (tex) => { w.terminate(); resolve(tex); };
    w.onmessage = (e) => {
      if (e.data.error) { console.warn('ground map in place:', e.data.error); done(makeGroundTexture(grid, T, px)); return; }
      done(groundTexture(e.data.data, e.data.W, e.data.H));
    };
    w.onerror = (e) => { console.warn('ground map in place:', e.message); done(makeGroundTexture(grid, T, px)); };
    w.postMessage({ grid: g, T: { ...T }, px }, [g.cells.buffer, g.distEdge.buffer].concat(g.kerbEdge ? [g.kerbEdge.buffer] : []));
  });
}

// (no loading bar: tools and tests)
const NO_PROGRESS = { step: () => Promise.resolve(), setPart() {} };

// Whether any of the points lies within r of (x, z), by cells of `size` m
// (r at most size).
function cellsOf(list, size) {
  const cells = new Map();
  for (const p of list) { const k = Math.floor(p.x / size) * 65536 + Math.floor(p.z / size); const l = cells.get(k); if (l) l.push(p); else cells.set(k, [p]); }
  return (x, z, r) => {
    for (let a = Math.floor((x - r) / size); a <= Math.floor((x + r) / size); a++) {
      for (let b = Math.floor((z - r) / size); b <= Math.floor((z + r) / size); b++) for (const p of cells.get(a * 65536 + b) || []) if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
    }
    return false;
  };
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.grid = new Grid(WORLD.minX, WORLD.minZ, WORLD.maxX - WORLD.minX, WORLD.maxZ - WORLD.minZ);
    this.rng = makeRng(1789);
    this.materials = [];
    this.lamps = [];
    this.trees = [];
    this.traboules = [];
    this.pois = {};
    this.nightMaterials = [];
  }

  // progress: the loading bar (ui/loadProgress.js): each step drawn before it runs.
  async load(progress = NO_PROGRESS) {
    // (the photographed grain of the ground, in the background)
    const groundPhotos = loadGroundPhotos(this.renderer);
    // (the facades, plinth and roof tiles, painted in workers meanwhile;
    // dealt round in this order: the plinth is the longest)
    const painted = paintOffThread({ plain: ['plinth', 4242], fa: ['facade', 0, 11], fb: ['facade', 1, 23], roof: ['roof', 5], fc: ['facade', 2, 37] });
    // (and the real shops' window displays, wanted last, by the interiors)
    const displays = paintOffThread({ d: ['displays', displayGoods(osmShops.fronts)] });
    // (and the ground map's worker, given its work once the grid is done)
    this.groundWorker = typeof Worker === 'undefined' ? null : new Worker(new URL('./groundWorker.js', import.meta.url), { type: 'module' });
    await progress.step('glb');
    const gltf = await new GLTFLoader().loadAsync(glbUrl);
    gltf.scene.updateMatrixWorld(true);
    const buildings = [];
    let roads = null, ground = null;
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.name.startsWith('B_')) buildings.push(o);
      else if (o.name.startsWith('Roads')) roads = o;
      else if (o.name.startsWith('Ground')) ground = o;
    });
    // The blocks the GLB lacks, raised from the roof survey (roofs.js).
    buildings.push(...surveyMeshes());
    const gb = new THREE.Box3().setFromObject(ground);
    this.core = { x0: gb.min.x, x1: gb.max.x, z0: gb.min.z, z1: gb.max.z };
    this.buildingCount = buildings.length;

    await progress.step('ville');
    const batch = new BuildingBatch();
    this.layout();
    this.addGlbBuildings(buildings, batch);
    this.finishGrid();
    this.addRoofDetail(batch);

    await progress.step('facades');
    // (the shopfronts here meanwhile: they follow the calendar)
    const shops = [makeShopfront(7, ['bouchon', 'grocery']), makeShopfront(1312, ['cafe', 'flowers'])];
    this.buildMaterials(await painted, shops);
    this.buildingMesh = batch.build(this.materials);
    // Near the camera the game's own upper floors and roofs, further out
    // the photographed blocks (sliceBlocks.js).
    if (PHOTOS) {
      for (const i of [1, 2, 3, 4]) fadeNear(this.materials[i], 'near');
      this.buildingMesh.customDepthMaterial = fadeDepth('near');
    }
    // (snow on the game's own roofs, as on the photographed ones: systems/snow.js)
    snowOn(this.materials[3], 'uSnowRoof', 'roof');
    this.buildingMesh.userData.freeCpu = true; // (its arrays go once on the GPU, chunker.js)
    this.scene.add(this.buildingMesh);
    // The Palais de la Bourse and the other great buildings, from the photomesh.
    await progress.step('monuments');
    this.landmarks = await buildLandmarks(this);
    // The upper floors and roofs of the Presqu'île's blocks, from the
    // photomesh, streamed round the camera (first round the title's fly-over).
    await progress.step('photos');
    this.sliceBlocks = await buildSliceBlocks(this, 4000, { x: 10, z: 0 }, (f) => progress.setPart(f));
    this.sliceGround = batch.sliceGround;
    buildSliceGround(this, []);

    await progress.step('corniches');
    this.facadeDetail = buildFacadeDetail(this);
    this.windowRelief = buildWindowRelief(this, this.reliefWalls(), this.facadeWindows);

    await progress.step('sol');
    this.buildGround();
    this.buildWater();
    this.buildBackdrop();

    await progress.step('arbres');
    this.buildProps();
    this.buildJacobins();
    this.sliceMonuments = buildSliceMonuments(this); // busts, the red slab, heritage panels
    this.sliceKit = this.planSliceKit(); // built with the square's (publicKit.js)
    await progress.step('bellecour');
    this.buildBellecour();
    this.roadPaint = buildRoadPaint(this); // the real paint (orthophotographs)
    this.covers = buildStreetCovers(this); // the road survey's manholes, gullies, valve boxes
    this.grid.kerbEdge = null;
    this.roadMarkings = buildRoadMarkings(this); // after the square's real lights
    await progress.step('rues');
    this.buildMetro();
    this.tramLine = buildTramLine(this); // the T1 on the left bank
    // Which free cells join the streets (grid.computeReach): the doors, the
    // traboules and the places of the game go only there.
    this.grid.computeReach([this.bellecourCenter, { x: this.bellecourCenter.x + 16, z: this.bellecourCenter.z + 20 }]);
    this.findTraboules();
    this.placePois();
    this.planSliceStreet();
    this.furniture = buildStreetFurniture(this);
    this.grassTufts = buildGrassTufts(this, this.groundMaterial.userData.detail);
    this.steps = buildSteps(this.scene); // the real steps of the montées
    // On the slopes the city is drawn bent over the relief (relief.js): the
    // flat meshes there are cut fine enough to follow it.
    await progress.step('pentes');
    const tCut = performance.now();
    this.reliefCut = bendFlatMeshes(this.scene);
    this.reliefCut.ms = Math.round(performance.now() - tCut);
    // (a slow network leaves the plain grain a little longer, not the title)
    await progress.step('textures');
    await Promise.race([groundPhotos, new Promise((r) => setTimeout(r, 8000))]);
    const disp = (await displays).d;
    this.displays = { ...disp, c: disp.tex.image };
    return this;
  }

  // ---- The ground -----------------------------------------------------
  // The Métropole's road survey over the whole zone (sliceStreet.json, 1 m
  // cells): carriageways (with their bus and cycle lanes), pavements and
  // pedestrian streets, lawns and beds, place Bellecour's gravel, the
  // rivers; off the playable land (the far banks, the bridges), solid. The
  // buildings are their meshes' (addGlbBuildings). Along the water the
  // quais' parapet.
  layout() {
    const g = this.grid, G = sliceStreet.ground;
    const KIND = { r: T.ROAD, w: T.OPEN, g: T.GRASS, p: T.PLAZA, q: T.WATER, x: T.BUILD, d: T.ROAD, f: T.OPEN };
    g.cells.fill(T.BUILD);
    // (off the playable land: the far banks, drawn by farCity.js)
    this.offLand = new Uint8Array(g.w * g.h);
    // (the decks of the Saône's bridges: riverScene.js draws them, the ground leaves them out)
    this.deckCells = new Uint8Array(g.w * g.h);
    G.rows.forEach((row, j) => {
      const iz = g.iz(G.z0 + j + 0.5);
      if (iz < 0 || iz >= g.h) return;
      let ix = g.ix(G.x0 + 0.5);
      for (const [, code, n] of row.matchAll(/([a-z])(\d+)/g)) {
        const t = KIND[code] ?? T.OPEN;
        for (let k = 0; k < +n; k++, ix++) {
          if (ix < 0 || ix >= g.w) continue;
          const i = iz * g.w + ix;
          g.cells[i] = t;
          if (code === 'x') this.offLand[i] = 1;
          // (1 over the water, where the ground opens onto the deck; 2 on the banks)
          else if (code === 'd' || code === 'f') this.deckCells[i] = isWater(g.minX + ix + 0.5, G.z0 + j + 0.5) ? 1 : 2;
        }
      }
    });
    // The parapets: the land along the water.
    this.parapetCells = [];
    for (let iz = 1; iz < g.h - 1; iz++) {
      for (let ix = 1; ix < g.w - 1; ix++) {
        const i = iz * g.w + ix, t = g.cells[i];
        if (t === T.WATER || t === T.BUILD) continue;
        if (g.cells[i - 1] === T.WATER || g.cells[i + 1] === T.WATER || g.cells[i - g.w] === T.WATER || g.cells[i + g.w] === T.WATER) this.parapetCells.push(i);
      }
    }
    for (const i of this.parapetCells) g.cells[i] = T.OBST;
    this.blocks = [];
    this.roadRects = [];
    this.pavingZones = [];
    this.sliceZone = { x0: ZONE.minX, x1: ZONE.maxX, z0: ZONE.minZ, z1: ZONE.maxZ };
  }

  addGlbBuildings(meshes, batch) {
    const g = this.grid;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
    const vn = new THREE.Vector3();
    this.buildingHeights = [];
    // Wall edges for the relief of the slice (cornices, balconies: glbDetail.js).
    this.glbBottoms = []; this.glbTops = [];
    // The real roofs (roofs.js): pans by building.
    const roofs = loadSliceRoofs();
    this.roofPans = 0;
    this.roofBuildings = [];
    // Footprint triangles by building (x0, z0, x1, z1, x2, z2): for the
    // photomesh bake of the slice (tools/landmarks/dump-slice.cjs).
    this.buildingTops = new Map();
    // Their roofs' lowest edges, for the occlusion of the far city (occlusion.js).
    const occ = [];
    // How high each building stands, for what flies (roofTops.js).
    const tops = this.roofTops = new RoofTops(g);
    for (const m of meshes) {
      const rng = makeRng(hashString(m.name));
      const info = {
        style: rng() < 0.7 ? 0 : 1, // the République is mostly dressed stone
        tint: TINTS[Math.floor(rng() * TINTS.length)],
        roof: ROOF_TINTS[Math.floor(rng() * ROOF_TINTS.length)],
        uOff: rng() * 40,
        glb: true,
        name: m.name,
      };
      // (a house of Vieux Lyon: rendered walls, in their photographed colour where there is one)
      const vc = vieuxColour(m.name);
      if (vc) {
        info.style = 1;
        if (vc.length) info.real = renderTint(vc);
      }
      const geo = m.geometry;
      const pos = geo.attributes.position, nor = geo.attributes.normal;
      const idx = geo.index;
      const count = idx ? idx.count : pos.count;
      let maxY = 0;
      const tris = [];
      for (let i = 0; i < count; i += 3) {
        const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
        c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
        e1.subVectors(b, a); e2.subVectors(c, a);
        n.crossVectors(e1, e2);
        if (n.lengthSq() < 1e-10) continue;
        n.normalize();
        if (nor) {
          vn.fromBufferAttribute(nor, i0);
          if (vn.dot(n) < 0) n.negate();
        }
        maxY = Math.max(maxY, a.y, b.y, c.y);
        tris.push({ tri: [a.clone(), b.clone(), c.clone()], n: n.clone() });
      }
      const r2 = (v) => Math.round(v * 100) / 100;
      this.buildingTops.set(m.name, tris.filter((t) => t.n.y > 0.35).map((t) => t.tri.flatMap((v) => [r2(v.x), r2(v.z)])));
      if (LANDMARK_GLB.has(m.name)) {
        // Drawn by landmarks.js: only its footprint (collisions) and its
        // wall feet (wallAt: plaques, numbers) are kept.
        info.landmark = true;
        for (const t of tris) {
          if (t.n.y > 0.35) { g.fillTriangle(t.tri[0].x, t.tri[0].z, t.tri[1].x, t.tri[1].z, t.tri[2].x, t.tri[2].z, T.BUILD); tops.tri(t.tri[0], t.tri[1], t.tri[2]); }
          else if (Math.abs(t.n.y) <= 0.35) {
            const we = wallEdge(t.tri, t.n);
            if (we && we.bottom) this.glbBottoms.push({ ...we.bottom, info });
          }
        }
        this.buildingHeights.push(maxY);
        continue;
      }
      const pans = roofs.get(m.name);
      // A block baked from the photomesh (sliceBlocks.js) draws, further
      // out, the upper floors of the street walls it photographed well and
      // the roofs: those parts are marked `near` with their block (infoNear)
      // and give way to it when it is far.
      const baked = BAKED.has(m.name);
      const infoNear = baked ? { ...info, near: bakedBlock(m.name) } : info;
      // (its walls the street pictures did not cover, on a block with a sharp model: wallNear)
      const loinNear = baked ? wallNear(m.name, { sharp: false }) : 0;
      const infoLoin = loinNear && loinNear !== infoNear.near ? { ...info, near: loinNear } : infoNear;
      // (its roof: the block's, or with its walls on a sharp block where none of them is sharp)
      const infoRoof = baked && roofNear(m.name) !== infoNear.near ? infoLoin : infoNear;
      // Under a real roof the walls stop at the roof that stands on them
      // and the flat top goes down under it; elsewhere the prism stays.
      let cap = maxY;
      const walls = [];
      if (pans) {
        for (const t of tris) {
          if (Math.abs(t.n.y) > 0.35) continue;
          t.h = wallCut(pans, t.tri, t.n, maxY) ?? maxY;
          cap = Math.min(cap, t.h);
          const l = Math.hypot(t.n.x, t.n.z) || 1, nx = t.n.x / l, nz = t.n.z / l, tx = nz, tz = -nx, d0 = t.tri[0].x * nx + t.tri[0].z * nz;
          let lo = Infinity, hi = -Infinity;
          for (const v of t.tri) { const u = v.x * tx + v.z * tz; lo = Math.min(lo, u); hi = Math.max(hi, u); }
          walls.push({ x0: tx * lo + nx * d0, z0: tz * lo + nz * d0, x1: tx * hi + nx * d0, z1: tz * hi + nz * d0, nx, nz, h: t.h });
        }
      }
      // near: a part the photomesh draws further out (its ground floor
      // stays: BuildingBatch keeps the slice's ground floors apart).
      const add = (tri, nn, near = false) => {
        const inf = near === true ? infoNear : near || info;
        batch.addTriangle(tri, nn.clone(), inf);
        const we = wallEdge(tri, nn);
        if (we && we.bottom) this.glbBottoms.push({ ...we.bottom, info: inf });
        if (we && we.top) this.glbTops.push({ ...we.top, info: inf });
      };
      // (under real pans, the roof drawn: the pans over the flat top they stand on)
      const topAt = pans ? (x, z) => Math.max(cap, roofHeightAt(pans, x, z)) : null;
      for (const t of tris) {
        if (t.n.y > 0.35) {
          g.fillTriangle(t.tri[0].x, t.tri[0].z, t.tri[1].x, t.tri[1].z, t.tri[2].x, t.tri[2].z, T.BUILD);
          tops.tri(t.tri[0], t.tri[1], t.tri[2], topAt);
          occ.push([t.tri[0].x, t.tri[0].z, t.tri[1].x, t.tri[1].z, t.tri[2].x, t.tri[2].z, pans ? cap : Math.min(t.tri[0].y, t.tri[1].y, t.tri[2].y)]);
          add(pans ? t.tri.map((v) => new THREE.Vector3(v.x, cap, v.z)) : t.tri, t.n, baked ? infoRoof : false);
          continue;
        }
        const wall = baked && Math.abs(t.n.y) <= 0.35 ? bakedWall(m.name, t.tri, t.n) : null;
        const near = wall ? (wall.sharp ? true : infoLoin) : false;
        if (t.h != null && t.h < maxY - 0.01) {
          const piece = clipPoly(t.tri, t.h, true);
          for (let k = 1; k + 1 < piece.length; k++) add([piece[0], piece[k], piece[k + 1]], t.n, near);
        } else add(t.tri, t.n, near);
      }
      if (pans) {
        // Zinc where the roof is a mansard (steep pans), else the tiles of Lyon.
        const steep = pans.some((p) => Math.hypot(p.a, p.b) > 0.8);
        const tint = steep ? [0.62, 0.64, 0.66] : ROOF_TINTS[1 + (Math.floor(info.uOff * 3) % 2)];
        const specs = emitRoofs(batch, pans, infoRoof, tint);
        this.roofPans += pans.length;
        this.roofBuildings.push({ pans, walls, info: infoRoof, tint, specs, cap });
        maxY = Math.max(cap, ...pans.map((p) => p.f));
      }
      this.buildingHeights.push(maxY);
    }
    setOccluders(occ);
  }

  // Dormers and chimney stacks on the real roofs (roofs.js), once the grid
  // knows the streets and where the buildings stand against each other.
  addRoofDetail(batch) {
    const g = this.grid, dr = this.distRoad;
    const street = (x, z) => {
      if (g.type(x, z) === T.BUILD) return false;
      const ix = g.ix(x), iz = g.iz(z);
      return g.inside(ix, iz) && dr[iz * g.w + ix] < 14;
    };
    const built = (x, z) => g.type(x, z) === T.BUILD;
    const all = roofHeightIndex(this.roofBuildings.flatMap((b) => b.pans));
    this.roofStacks = [];
    this.blindWalls = [];
    this.dormers = 0;
    for (const b of this.roofBuildings) {
      // (walls over a lower neighbour that have windows all the same)
      const seen = b.info.near ? windowedWall(b.info.name) : null, tower = podiumTower(b.pans);
      const front = seen || tower ? (poly, n, base) => (tower && base <= PODIUM_H) || (!!seen && seen(poly, n)) : null;
      const ctx = { roofAt: all, own: (x, z) => roofHeightAt(b.pans, x, z) > -Infinity, built, front };
      const nb = this.blindWalls.length, ns = this.roofStacks.length;
      // (on a photographed block, the pieces of these walls that stand over a
      // hole of its photograph stay drawn at any distance: holeSplit)
      const split = b.info.near ? holeSplit(b.info, wallTint(b.info)) : null;
      emitSurveyWalls(batch, b.specs, b.info, b.walls, b.cap, ctx, this.blindWalls, wallTint(b.info), split);
      this.dormers += emitDormers(batch, b.pans, b.info, b.tint, wallTint(b.info), street);
      findStacks(b.pans, b.walls, b.info, built, this.roofStacks);
      for (const o of this.blindWalls.slice(nb)) o.name = b.info.name;
      // (on a photographed block, they too give way to it further out)
      if (b.info.near) for (const o of [...this.blindWalls.slice(nb), ...this.roofStacks.slice(ns)]) if (!o.fill) o.near = b.info.near;
    }
  }

  // Straight runs of street wall for the window relief: the walls of the
  // buildings chained end to start along the same line (one building, one
  // texture).
  reliefWalls() {
    const walls = [];
    const edges = (this.glbBottoms || []).filter((e) => !e.info.landmark);
    const key = (x, z) => `${Math.round(x * 20)},${Math.round(z * 20)}`;
    const byStart = new Map();
    for (const e of edges) {
      const k = key(e.x0, e.z0);
      if (!byStart.has(k)) byStart.set(k, []);
      byStart.get(k).push(e);
    }
    const next = new Map(), hasPrev = new Set();
    for (const e of edges) {
      for (const f of byStart.get(key(e.x1, e.z1)) || []) {
        if (f === e || f.info !== e.info || hasPrev.has(f) || e.nx * f.nx + e.nz * f.nz < 0.999) continue;
        next.set(e, f); hasPrev.add(f);
        break;
      }
    }
    for (const e of edges) {
      if (hasPrev.has(e)) continue;
      const tx = e.nz, tz = -e.nx, segs = [];
      for (let f = e, n = 0; f && n < 64; f = next.get(f), n++) {
        // Still on the line of the run's first wall?
        if (Math.abs((f.x1 - e.x0) * e.nx + (f.z1 - e.z0) * e.nz) > 0.08) break;
        segs.push({ s0: (f.x0 - e.x0) * tx + (f.z0 - e.z0) * tz, s1: (f.x1 - e.x0) * tx + (f.z1 - e.z0) * tz, top: f.top });
      }
      walls.push({ x0: e.x0, z0: e.z0, nx: e.nx, nz: e.nz, segs, info: e.info, tint: wallTint(e.info) });
    }
    return walls;
  }

  finishGrid() {
    const g = this.grid;
    this.realSliceGround();
    // The T1's platforms (pavement) and the poles of its wire (tramLine.js).
    planTram(this);
    // Close the world's outer border.
    g.fillRect(WORLD.minX, WORLD.minZ, WORLD.maxX, WORLD.minZ + 1, T.BUILD);
    g.fillRect(WORLD.minX, WORLD.maxZ - 1, WORLD.maxX, WORLD.maxZ, T.BUILD);
    g.fillRect(WORLD.minX, WORLD.minZ, WORLD.minX + 1, WORLD.maxZ, T.BUILD);
    g.fillRect(WORLD.maxX - 1, WORLD.minZ, WORLD.maxX, WORLD.maxZ, T.BUILD);
    g.computeFields();
    this.distRoad = g.distanceField((t) => t === T.ROAD, 40);
  }

  // What stands on the real ground (layout): the street trees' kerb
  // build-outs, the crossings, the Jacobins' basin, the metro's wells.
  realSliceGround() {
    const g = this.grid;
    // The trees of the parking lanes stand on a kerb build-out.
    for (const t of sliceStreet.trees) if (this.inSlice(t.x, t.z) && g.type(t.x, t.z) === T.ROAD) g.fillCircle(t.x, t.z, 1.3, T.OPEN, (q) => q === T.ROAD);
    // The real crossings without lights, for the road markings.
    this.sliceCrossings = (osmSliceStreet.crossings || []).filter((c) => this.inSlice(c.a[0], c.a[1]) && this.inSlice(c.b[0], c.b[1]));
    // The Jacobins' basin: no one walks or drives through it.
    if (this.inSlice(JACOBINS.x, JACOBINS.z)) g.fillCircle(JACOBINS.x, JACOBINS.z, BASIN_R + 0.1, T.OBST);
    // Bartholdi's fountain on place des Terreaux (landmarks.js, bartholdi.js):
    // its basin and rim, the same.
    const BF = landmarkDefs['fontaine-bartholdi'];
    if (BF?.basin && this.inSlice(BF.centre[0] - 166.55, BF.centre[1] - 36.35)) {
      this.bartholdi = buildBartholdi(BF);
      const [a, b] = BF.basin.half, cx = BF.centre[0] - 166.55, cz = BF.centre[1] - 36.35;
      for (let z = Math.floor(cz - b - 1); z <= cz + b + 1; z++) {
        for (let x = Math.floor(cx - a - 1); x <= cx + a + 1; x++) if (this.bartholdi.inside(x + 0.5, z + 0.5, 0.2)) g.fillRect(x, z, x + 1, z + 1, T.OBST);
      }
    }
    // What a landmark stands on beyond the surveyed buildings it replaces
    // (landmarks.json `solid`: rectangles [[e0, e1], [n0, n1]] along its
    // east and north axes, e.g. the Hôtel de Ville's terrace and balustrade on
    // place de la Comédie): no one walks into the photographed stone.
    for (const L of Object.values(landmarkDefs)) {
      if (!L?.solid || !L.centre) continue;
      const nl = Math.hypot(L.north[0], L.north[1]), nx = L.north[0] / nl, nz = L.north[1] / nl, ex = -nz, ez = nx;
      const cx = L.centre[0] - 166.55, cz = L.centre[1] - 36.35;
      if (!this.inSlice(cx, cz)) continue;
      const r = Math.hypot(L.half[0], L.half[1]) + 4;
      for (let z = Math.floor(cz - r); z <= cz + r; z++) {
        for (let x = Math.floor(cx - r); x <= cx + r; x++) {
          const dx = x + 0.5 - cx, dz = z + 0.5 - cz, e = dx * ex + dz * ez, n = dx * nx + dz * nz;
          if (L.solid.some(([[e0, e1], [n0, n1]]) => e >= e0 && e <= e1 && n >= n0 && n <= n1)) g.fillRect(x, z, x + 1, z + 1, T.OBST);
        }
      }
    }
    // The metro's stair wells (metroWells.js): their boxes taken, their
    // openings cut out of the ground (buildGround).
    this.metroWells = (sliceStreet.metro || []).filter((w) => this.inSlice(w.x, w.z)).map(wellPlan);
    for (const p of this.metroWells) reserveWell(g, p);
    this.groundHoles = this.metroWells.map(wellHole);
  }

  buildJacobins() {
    if (this.bartholdi) {
      this.scene.add(this.bartholdi.group);
      this.animated = (this.animated || []).concat([this.bartholdi]);
    }
    if (!this.inSlice(JACOBINS.x, JACOBINS.z)) return;
    const f = buildJacobins(JACOBINS.x, JACOBINS.z, JACOBINS.ry);
    this.scene.add(f.group);
    this.jacobins = f;
    this.sights = (this.sights || []).concat([{ x: JACOBINS.x, z: JACOBINS.z, r: 26, min: 9 }]);
    this.animated = (this.animated || []).concat([f]);
  }

  inSlice(x, z) {
    const S = this.sliceZone;
    return !!S && x > S.x0 && x < S.x1 && z > S.z0 && z < S.z1;
  }

  // Where a real item stands on the game's ground: its own place, or the
  // nearest pavement within r (the slice's walls stand a little off the
  // survey's).
  footing(x, z, r = 1.5) {
    const g = this.grid, ok = (t) => t === T.OPEN || t === T.GRASS || t === T.PLAZA;
    if (ok(g.type(x, z))) return { x, z };
    let best = null, bd = r * r;
    const R = Math.ceil(r);
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const ix = g.ix(x) + dx, iz = g.iz(z) + dz;
        if (!ok(g.typeI(ix, iz))) continue;
        const cx = g.cx(ix), cz = g.cz(iz);
        const px = Math.min(Math.max(x, cx - 0.4), cx + 0.4), pz = Math.min(Math.max(z, cz - 0.4), cz + 0.4);
        const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < bd) { bd = d; best = { x: px, z: pz }; }
      }
    }
    return best;
  }

  // The real street furniture of the slice (sliceStreet.json: the
  // Métropole's furniture inventory; osmSliceStreet.json: OpenStreetMap),
  // each item at its place, for streetFurniture.js to build with its own
  // (which leaves the slice to them), clear of the story doors and the
  // traboules; the Vélo'v stations, their docks in two rows; the cameras on
  // their wall, their lamp post or a mast of their own.
  planSliceStreet() {
    if (!this.sliceZone) return;
    const doors = Object.values(this.pois).concat(this.traboules.flatMap((t) => (t.a ? [t.a, t.b] : [t])));
    const clear = (x, z, r = 0) => doors.some((d) => (d.x - x) ** 2 + (d.z - z) ** 2 < (2.5 + r) ** 2);
    const out = [];
    // The bollards and barriers of the road survey (pcrsStreet.js), on the
    // pavement (a post the game's kerb leaves on the carriageway steps back
    // onto it), clear of the story doors; OpenStreetMap's bollards only
    // where the survey has none.
    const P = pcrs();
    let postNear = null;
    if (P) {
      const walk = (x, z) => { const t = this.grid.type(x, z); return t === T.OPEN || t === T.PLAZA || t === T.GRASS; };
      for (const b of P.posts) {
        if (!this.inSlice(b.x, b.z) || inSquare(b.x, b.z, -3)) continue;
        const p = this.footing(b.x, b.z, 0.7);
        if (p && !clear(p.x, p.z, -1.5)) out.push({ kind: 'bollard', x: p.x, z: p.z, ry: 0 });
      }
      for (const b of P.barriers) {
        const x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2, len = Math.hypot(b.x1 - b.x0, b.z1 - b.z0);
        if (!this.inSlice(x, z) || inSquare(x, z, -3) || !walk(b.x0, b.z0) || !walk(b.x1, b.z1) || !walk(x, z) || clear(x, z, -1)) continue;
        out.push({ kind: 'barrier', x, z, ry: Math.atan2(-(b.z1 - b.z0), b.x1 - b.x0), len });
      }
      postNear = cellsOf(P.posts, 8);
    }
    for (const it of [...sliceStreet.street, ...osmSliceStreet.street]) {
      if (!this.inSlice(it.x, it.z) || it.k === 'board') continue; // (boards: planSliceKit)
      if (it.k === 'bollard' && postNear && postNear(it.x, it.z, 6)) continue;
      if (it.k === 'camera') {
        const w = it.y ? this.wallAt(it.x, it.z, 2.5) : null;
        if (w) { out.push({ kind: 'camera', x: w.x, z: w.z, ry: w.ry, c: it.c || 1, wallY: Math.max(2.6, Math.min(it.y, w.top - 1)) }); continue; }
        const p = this.footing(it.x, it.z, 1);
        if (p) out.push({ kind: 'camera', x: p.x, z: p.z, ry: 0, c: it.c || 1, lamp: !!it.lamp });
        continue;
      }
      const p = this.footing(it.x, it.z);
      if (!p || clear(p.x, p.z)) continue;
      // (the glass silos: the collection's own list, below; each former one
      // keeps its place in the list, empty, for the town's random draws and
      // the Vélo'v stations' room to stay as they were)
      const f = { kind: it.k === 'silo' && !WASTE_OFF ? 'skip' : it.k, x: p.x, z: p.z };
      if (it.k === 'rack') f.n = Math.max(2, Math.min(6, Math.round((it.c || 6) / 2)));
      if (it.name) f.name = it.name;
      out.push(f);
    }
    // (the furniture by 8 m cells, for the stations' thousands of tries)
    const cells = new Map();
    for (const f of out) { const k = Math.floor(f.x / 8) * 65536 + Math.floor(f.z / 8); const l = cells.get(k); if (l) l.push(f); else cells.set(k, [f]); }
    const taken = (x, z, r) => {
      const R = r + 0.6;
      for (let a = Math.floor((x - R) / 8); a <= Math.floor((x + R) / 8); a++) {
        for (let b = Math.floor((z - R) / 8); b <= Math.floor((z + R) / 8); b++) for (const f of cells.get(a * 65536 + b) || []) if ((f.x - x) ** 2 + (f.z - z) ** 2 < R ** 2) return true;
      }
      return false;
    };
    const velov = planVelov(this, (s) => s, sliceStreet.velov.filter((s) => this.inSlice(s.x, s.z)), (x, z, r) => clear(x, z, r) || taken(x, z, r));
    this.extraFurniture = (this.extraFurniture || []).concat(out, velov);
    // The street bins of the waste collection (wasteBins.js): the compost
    // modules and the glass silos, where the Métropole lists them, clear of
    // the story doors; one on the pavement on the game's pavement within
    // 1.5 m, one in the parking lane on the carriageway (streetFurniture.js
    // stands them last, the town's own things where they were).
    this.wasteBinsPlan = [];
    for (const b of wasteBins()) {
      if (!this.inSlice(b.x, b.z) || clear(b.x, b.z, -0.5)) continue;
      const t = this.grid.type(b.x, b.z);
      if (b.road && t === T.ROAD) { this.wasteBinsPlan.push({ kind: b.kind, x: b.x, z: b.z, ry: b.ry, road: true }); continue; }
      const p = this.footing(b.x, b.z);
      if (p) this.wasteBinsPlan.push({ kind: b.kind, x: p.x, z: p.z, ry: b.ry, road: false });
    }
    this.extraSignals = (this.extraSignals || []).concat(this.planSliceSignals());
  }

  // The slice's small public equipment (sliceStreet.json and
  // osmSliceStreet.json kit), for publicKit.js to build with the square's:
  // the defibrillators and post boxes on their building's front (else on a
  // post or a foot), the textile containers, the e-scooter bays, the posts
  // of the motorbike bays and the delivery bays along their kerb, the sign
  // of each behind the kerb at the end the cars drive to (on the right of
  // the road), clear of the crossings; and the motorbike bays, for the
  // traffic to park scooters in (world.motoBays, bellecour.js); the
  // stops' passenger information boards, facing along the pavement, with
  // the name of the nearest named stop (built with the square's,
  // world.sliceBoards).
  planSliceKit() {
    this.sliceMotos = [];
    this.sliceBoards = [];
    if (!this.sliceZone) return [];
    const g = this.grid, dr = this.distRoad, out = [];
    const road = (x, z) => g.type(x, z) === T.ROAD;
    const walk = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA; };
    const faceRoad = (x, z) => {
      const i = g.iz(z) * g.w + g.ix(x), gx = dr[i + 1] - dr[i - 1], gz = dr[i + g.w] - dr[i - g.w];
      return Math.hypot(gx, gz) < 0.1 ? 0 : Math.atan2(-gx, -gz);
    };
    // The kerb by a carriageway point: the way to it and how far.
    const kerbOf = (x, z) => {
      const gx = g.distE(x + 1.5, z) - g.distE(x - 1.5, z), gz = g.distE(x, z + 1.5) - g.distE(x, z - 1.5), l = Math.hypot(gx, gz);
      if (l < 0.3) return null;
      const bx = -gx / l, bz = -gz / l;
      let k = 0;
      while (k < 6 && road(x + bx * (k + 0.05), z + bz * (k + 0.05))) k += 0.1;
      return k < 6 ? { bx, bz, k } : null;
    };
    const nearRoad = (x, z, r) => {
      let best = null;
      for (let dz = -r; dz <= r; dz += 0.5) for (let dx = -r; dx <= r; dx += 0.5) {
        const d = dx * dx + dz * dz;
        if (d <= r * r && road(x + dx, z + dz) && (!best || d < best.d)) best = { x: x + dx, z: z + dz, d };
      }
      return best;
    };
    // (the kerb point and the way to it, from a point on either side)
    const kerbNear = (x, z) => {
      const p = road(x, z) ? { x, z } : nearRoad(x, z, 3);
      const kb = p && kerbOf(p.x, p.z);
      return kb && { x: p.x + kb.bx * kb.k, z: p.z + kb.bz * kb.k, bx: kb.bx, bz: kb.bz };
    };
    const segD = (x, z, a, b) => {
      const ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / l2));
      return Math.hypot(x - a[0] - u * ex, z - a[1] - u * ez);
    };
    const signals = (osmSliceStreet.signals || []).filter((q) => this.inSlice(q.x, q.z));
    const nearCross = (x, z) => (this.sliceCrossings || []).some((c) => segD(x, z, c.a, c.b) < 2.6) || signals.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < 30);
    const items = [...(sliceStreet.kit || []), ...(osmSliceStreet.kit || [])].filter((it) => this.inSlice(it.x, it.z));
    const bays = [];
    for (const it of items) {
      if (it.k === 'delivery') {
        const kb = kerbNear(it.x, it.z);
        if (!kb) continue;
        const cx = kb.x - kb.bx * 1.1, cz = kb.z - kb.bz * 1.1, dx = kb.bz, dz = -kb.bx;
        const ok = (o) => {
          const x = cx + dx * o, z = cz + dz * o;
          if (!road(x + kb.bx * 0.6, z + kb.bz * 0.6) || !road(x - kb.bx * 0.95, z - kb.bz * 0.95) || road(x + kb.bx * 1.9, z + kb.bz * 1.9) || nearCross(x, z)) return false;
          return !bays.some((B) => Math.abs((x - B.x) * B.down.x + (z - B.z) * B.down.z) < B.l / 2 + 1 && Math.abs((x - B.x) * B.back.x + (z - B.z) * B.back.z) < 2);
        };
        if (!ok(0)) continue;
        let a = 0, b = 0;
        while (a < 30 && ok(-(a + 0.5))) a += 0.5;
        while (b < 30 && ok(b + 0.5)) b += 0.5;
        const L = Math.min(it.l || 10, a + b);
        if (L < 5) continue;
        const c = Math.max(-a + L / 2, Math.min(b - L / 2, 0)), x = cx + dx * c, z = cz + dz * c;
        const sx = x + dx * (L / 2 - 0.3) + kb.bx * 1.55, sz = z + dz * (L / 2 - 0.3) + kb.bz * 1.55;
        const f = { kind: 'delivery', x, z, ry: Math.atan2(-kb.bx, -kb.bz), l: L, h: it.h || null, kerb: 1.1, back: { x: kb.bx, z: kb.bz }, down: { x: dx, z: dz }, sign: walk(sx, sz) };
        bays.push(f);
        out.push(f);
      } else if (it.k === 'motoposts' || it.k === 'scooters') {
        // In a row along the kerb: the posts 35 cm out on the carriageway
        // (40 cm in on a pavement); an e-scooter bay painted on the
        // pavement where it has room, else beside the kerb in the parking
        // lane, slid along it to a free stretch.
        const kb = kerbNear(it.x, it.z);
        if (!kb) continue;
        const ry = Math.atan2(-kb.bx, -kb.bz), tx = Math.cos(ry), tz = -Math.sin(ry);
        let f = null;
        if (it.k === 'motoposts') {
          const off = it.w ? 0.4 : -0.35;
          f = { kind: it.k, x: kb.x + kb.bx * off, z: kb.z + kb.bz * off, ry, c: it.c || 2 };
          if (!(off > 0 ? walk : road)(f.x, f.z) || nearCross(f.x, f.z)) continue;
        } else {
          for (const o of [0, 1, -1, 2, -2, 3, -3]) {
            for (const off of [1.2, -0.8]) {
              const x = kb.x + kb.bx * off + tx * o, z = kb.z + kb.bz * off + tz * o, ok = off > 0 ? walk : road;
              if ([-1.6, 0, 1.6].every((a) => [-0.6, 0.6].every((q) => ok(x + tx * a + kb.bx * q, z + tz * a + kb.bz * q))) && !nearCross(x, z)
                && !bays.some((B) => (B.x - x) ** 2 + (B.z - z) ** 2 < (B.l / 2 + 2) ** 2)) { f = { kind: it.k, x, z, ry }; break; }
            }
            if (f) break;
          }
          if (!f) continue;
        }
        out.push(f);
      } else {
        // On its building's front (a defibrillator, a post box), else
        // standing on the pavement: the container's back to the nearest
        // wall within 2 m, the rest facing the street.
        const w = (it.k === 'aed' || it.k === 'postbox') ? this.wallAt(it.x, it.z, it.wall ? 5 : 1.2) : it.k === 'textile' ? this.wallAt(it.x, it.z, 2) : null;
        if (w && it.k !== 'textile') {
          if (!walk(w.x + Math.sin(w.ry) * 0.6, w.z + Math.cos(w.ry) * 0.6)) continue;
          out.push({ kind: it.k, x: w.x, z: w.z, ry: w.ry, wall: true });
          continue;
        }
        let p = this.footing(it.x, it.z, 2);
        if (!p) continue;
        let ry = faceRoad(p.x, p.z);
        if (w && it.k === 'textile') { ry = w.ry; p = { x: w.x + Math.sin(ry) * 0.55, z: w.z + Math.cos(ry) * 0.55 }; }
        if (it.k === 'textile' && !walk(p.x, p.z)) continue;
        out.push({ kind: it.k, x: p.x, z: p.z, ry });
      }
    }
    this.sliceMotos = [...(sliceStreet.motos || []), ...(osmSliceStreet.motos || [])].filter((m) => this.inSlice(m.x, m.z)).map((m) => ({ x: m.x, z: m.z }));
    const stops = sliceStreet.street.filter((s) => s.name && (s.k === 'shelter' || s.k === 'stop'));
    for (const it of osmSliceStreet.street.filter((s) => s.k === 'board' && this.inSlice(s.x, s.z))) {
      const p = this.footing(it.x, it.z);
      if (!p) continue;
      const d = (o) => Math.hypot(o.x - p.x, o.z - p.z), stop = stops.reduce((b, o) => (!b || d(o) < d(b) ? o : b), null);
      this.sliceBoards.push({ x: p.x, z: p.z, ry: faceRoad(p.x, p.z), name: stop && d(stop) < 40 ? stop.name : 'Cordeliers' });
    }
    return out;
  }

  // The slice's real traffic lights (osmSliceStreet.json signals, pole by
  // pole from OpenStreetMap): each on its kerb, facing the cars it stops,
  // the carriageway beside it (a pole whose street the game lacks is left
  // out). The poles of a crossing and of the crossings within 25 m of it
  // share one cycle: the ways along the first pole's go together, the ways
  // across it alternate with them.
  planSliceSignals() {
    const g = this.grid, road = (x, z) => g.type(x, z) === T.ROAD;
    const out = [], groups = [];
    for (const sg of osmSliceStreet.signals || []) {
      if (!this.inSlice(sg.x, sg.z)) continue;
      const p = this.footing(sg.x, sg.z, 1.5);
      if (!p) continue;
      const dx = Math.sin(sg.r), dz = Math.cos(sg.r);
      // Towards the carriageway: the cars' left from the right kerb.
      const sx = sg.l ? -dz : dz, sz = sg.l ? dx : -dx;
      let k = 0.5;
      while (k <= 4 && !road(p.x + sx * k, p.z + sz * k)) k += 0.5;
      if (k > 4) continue;
      const s = { x: p.x, z: p.z, ry: Math.atan2(-dx, -dz), axis: Math.abs(dx) > Math.abs(dz) ? 'x' : 'z', n: 1000 + sg.n, junction: !!sg.j, left: !!sg.l };
      let G = groups.find((o) => o.n === s.n) || groups.find((o) => o.items.some((i) => (i.x - s.x) ** 2 + (i.z - s.z) ** 2 < 25 * 25));
      if (!G) { G = { n: s.n, items: [], dx, dz, off: (groups.length * 19 + 7) % 52 }; groups.push(G); }
      G.items.push(s);
      s.phase = Math.abs(dx * G.dx + dz * G.dz) > 0.6 ? 0 : 1;
      s.off = G.off;
      out.push(s);
    }
    return out;
  }

  // The nearest wall of the slice within r: the foot of it, its outward
  // heading and its height.
  wallAt(x, z, r) {
    let best = null;
    // (the walls by 16 m cells of their extent, made at the first call and
    // again if the list grew; those near (x, z) in the list's order)
    const B = this.glbBottoms || [];
    let W = this.wallCells;
    if (!W || W.n !== B.length) {
      W = this.wallCells = { n: B.length, cells: new Map() };
      B.forEach((e, i) => {
        for (let a = Math.floor(Math.min(e.x0, e.x1) / 16); a <= Math.floor(Math.max(e.x0, e.x1) / 16); a++) {
          for (let b = Math.floor(Math.min(e.z0, e.z1) / 16); b <= Math.floor(Math.max(e.z0, e.z1) / 16); b++) {
            const k = a * 65536 + b;
            const l = W.cells.get(k);
            if (l) l.push(i); else W.cells.set(k, [i]);
          }
        }
      });
    }
    const near = new Set();
    for (let a = Math.floor((x - r) / 16); a <= Math.floor((x + r) / 16); a++) {
      for (let b = Math.floor((z - r) / 16); b <= Math.floor((z + r) / 16); b++) for (const i of W.cells.get(a * 65536 + b) || []) near.add(i);
    }
    for (const i of [...near].sort((p, q) => p - q)) {
      const e = B[i];
      const ex = e.x1 - e.x0, ez = e.z1 - e.z0, l2 = ex * ex + ez * ez;
      if (l2 < 0.25) continue;
      const u = Math.max(0.05, Math.min(0.95, ((x - e.x0) * ex + (z - e.z0) * ez) / l2));
      const px = e.x0 + u * ex, pz = e.z0 + u * ez, d = Math.hypot(x - px, z - pz);
      if (d < r && (!best || d < best.d)) best = { d, x: px + e.nx * 0.02, z: pz + e.nz * 0.02, ry: Math.atan2(e.nx, e.nz), top: e.top - e.y };
    }
    return best;
  }

  // ---- Rendering --------------------------------------------------------
  // p: the textures painted in workers (painted.js); the two shopfronts.
  buildMaterials(p, [shop, shop2]) {
    this.shopLayouts = [shop.layout, shop2.layout];
    const { fa, fb, fc, roof, plain } = p;
    this.facadeWindows = [fa.windows, fb.windows, fc.windows];
    const mk = (t, rough = 0.85) => {
      const m = new THREE.MeshStandardMaterial({
        map: t.map || t, vertexColors: true, roughness: rough, metalness: 0,
      });
      if (t.normal) { m.normalMap = t.normal; m.normalScale.set(0.9, 0.9); }
      // Glass is smooth (it mirrors the sky), stone and render are rough.
      if (t.roughness) { m.roughnessMap = t.roughness; m.roughness = 1; }
      if (t.emissive) {
        m.emissiveMap = t.emissive;
        m.emissive = new THREE.Color(1, 0.9, 0.75);
        m.emissiveIntensity = 0;
        this.nightMaterials.push(m);
      }
      return m;
    };
    // (the plinth's mean colour, linear: what a ground floor under a
    // photographed block is tinted by to show the photographed stone, realShops.js)
    this.plinthMean = meanColour((plain.map || plain).image);
    this.materials = [mk(shop, 0.7), mk(fa), mk(fb), mk(roof, 0.6), mk(fc, 0.8), mk(shop2, 0.7), mk(plain, 0.8)];
    // Dressed shop windows are bright paintings: a softer glow at night.
    this.materials[0].userData.nightK = this.materials[5].userData.nightK = this.materials[6].userData.nightK = 0.6;
    // Rooms behind the upper-floor windows.
    for (const i of [1, 2, 4]) applyWindowRooms(this.materials[i], BAYS, FLOORS);
  }

  buildGround() {
    const g = this.grid;
    // The whole grid; its shader leaves out the rivers and what lies off
    // the playable land (applyGroundDetail's holes): the water, the quai
    // walls and the far ground show there.
    const x0 = g.minX, x1 = g.minX + g.w;
    let geo;
    if (this.groundHoles?.length) {
      // The metro's wells open in it (metroWells.js): the plane as a shape
      // with their openings as holes, its uv as the plane's.
      const shape = new THREE.Shape([new THREE.Vector2(x0, -g.minZ), new THREE.Vector2(x1, -g.minZ), new THREE.Vector2(x1, -g.minZ - g.h), new THREE.Vector2(x0, -g.minZ - g.h)]);
      for (const h of this.groundHoles) shape.holes.push(new THREE.Path(h.map((q) => new THREE.Vector2(q.x, -q.z))));
      geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - g.minX) / g.w, (g.minZ + g.h - pos.getZ(i)) / g.h);
    } else {
      geo = new THREE.PlaneGeometry(x1 - x0, g.h);
      geo.rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, g.minZ + g.h / 2);
    }
    const holes = new Uint8Array(g.w * g.h);
    for (let i = 0; i < holes.length; i++) holes[i] = this.offLand[i] || this.deckCells[i] === 1 || g.cells[i] === T.WATER ? 1 : 0;
    // (its paint and detail maps are made once the square has changed the
    // grid: buildBellecour)
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
    this.groundHolesMask = holes;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.groundMesh = mesh;
    this.groundMaterial = mat;
    // Minimap image (1 px per metre).
    const c = document.createElement('canvas');
    c.width = g.w; c.height = g.h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(g.w, g.h);
    const col = {
      [T.OPEN]: [120, 128, 140], [T.ROAD]: [52, 56, 64], [T.BUILD]: [186, 178, 165],
      [T.WATER]: [64, 116, 150], [T.OBST]: [120, 128, 140], [T.PLAZA]: [168, 112, 92], [T.GRASS]: [90, 130, 80],
    };
    for (let i = 0; i < g.cells.length; i++) {
      const cc = col[g.cells[i]];
      img.data[i * 4] = cc[0]; img.data[i * 4 + 1] = cc[1]; img.data[i * 4 + 2] = cc[2]; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    this.mapImage = c;
  }

  // The playable land: in the grid, neither water nor off it (the far
  // banks, the bridges); the buildings on it count.
  isPlayLand(x, z) {
    const g = this.grid, ix = g.ix(x), iz = g.iz(z);
    if (ix < 0 || iz < 0 || ix >= g.w || iz >= g.h) return false;
    const i = iz * g.w + ix;
    return !this.offLand[i] && g.cells[i] !== T.WATER;
  }

  // On the deck of a bridge one can walk and drive on (the Saône's).
  isPlayDeck(x, z) {
    const g = this.grid, ix = g.ix(x), iz = g.iz(z);
    if (ix < 0 || iz < 0 || ix >= g.w || iz >= g.h) return false;
    return !!this.deckCells[iz * g.w + ix];
  }

  buildWater() {
    // Ripples: a soft noise painted on a canvas, turned into a normal map
    // that scrolls; the sky probe gives the reflections.
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    const wr = makeRng(5);
    for (let i = 0; i < 900; i++) {
      const x = wr() * 256, y = wr() * 256, r = 3 + wr() * 14;
      for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
        const gr = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        const v = wr() < 0.5 ? 255 : 0;
        gr.addColorStop(0, `rgba(${v},${v},${v},0.12)`);
        gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        ctx.fillStyle = gr;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
    const normal = deriveNormalMap(c, 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0x1e3c3a, roughness: 0.07, metalness: 0.05, normalMap: normal });
    mat.normalScale.set(0.5, 0.5);
    // The rivers as they run (their real outlines), with a map of the
    // distance to their banks for the shader (water.js).
    patchWaterMaterial(mat, waterMap());
    this.waterMaterial = mat;
    const m = new THREE.Mesh(waterGeometry(), mat);
    m.receiveShadow = true;
    m.userData.noAO = true;
    this.scene.add(m);
    this.waterMeshes = [m];
    // Quai walls, parapets, bridges, péniches, pontoons (riverScene.js).
    this.river = buildRiverScene(this);
  }

  // Round the playable land: the far banks and hills, the far buildings,
  // Fourvière (farCity.js).
  buildBackdrop() {
    const batch = new BuildingBatch();
    const out = buildFarCity(this, batch);
    const mesh = batch.build(this.materials);
    mesh.castShadow = false;
    mesh.userData.freeCpu = true;
    this.scene.add(mesh);
    this.farMesh = mesh;
    this.backdrop = out;
    // The hill of Fourvière as photographed (farMesh.js), streamed round the camera.
    this.farPhotos = buildFarMesh(this, out.settleAt);
  }

  buildProps() {
    const g = this.grid, rng = this.rng, dr = this.distRoad;
    const trees = [], lamps = [];
    const near = (list, x, z, d) => {
      for (let i = list.length - 1; i >= Math.max(0, list.length - 400); i--) {
        const p = list[i];
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < d * d) return true;
      }
      return false;
    };
    // (Not on place Bellecour and just round it: its real trees and lamps,
    // bellecour.js.)
    const walk = (x, z) => inSquare(x, z, -8);
    // The slice's own (sliceStreet.json, osmSliceStreet.json): the trees of
    // the Métropole's inventory on the trunks the PCRS survey measured, with
    // their genus, height, crown and grate, the surveyed trunks it does not
    // hold, the empty pits; the standing street lamps of OpenStreetMap.
    const realTrees = [], realLamps = [], pcrsWall = [];
    let pcrsAt = null;
    if (this.sliceZone) {
      for (const t of sliceStreet.trees) {
        const p = this.inSlice(t.x, t.z) && this.footing(t.x, t.z, 1);
        if (p) realTrees.push({ x: p.x, z: p.z, height: t.h || 0, crown: t.c || 0, species: t.g || '', pit: t.gr ? 'grate' : 'soil', wood: !!t.w });
      }
      this.treePits = sliceStreet.pits.filter((t) => this.inSlice(t.x, t.z) && g.type(t.x, t.z) === T.OPEN).map((t) => ({ x: t.x, z: t.z, pit: 'soil' }));
      // The supports of the street lighting the Métropole's road survey
      // measured (pcrsStreet.js): a post on the pavement, or a console on
      // the wall when the support stands at a wall (not on place
      // Bellecour: its own, bellecour.js). OpenStreetMap's lamps only where
      // the survey has no support near.
      const P = pcrs();
      if (P) {
        for (const l of P.lamps) {
          if (!this.inSlice(l.x, l.z) || inSquare(l.x, l.z, -3)) continue;
          if (g.distB(l.x, l.z) < 0.9) { pcrsWall.push(l); continue; }
          const p = this.footing(l.x, l.z, 0.8);
          if (p && !realLamps.some((o) => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < 1)) realLamps.push(p);
        }
        pcrsAt = cellsOf(P.lamps, 16);
      }
      for (const l of osmSliceStreet.lamps) {
        if (pcrsAt && pcrsAt(l.x, l.z, 12)) continue;
        const p = this.inSlice(l.x, l.z) && this.footing(l.x, l.z, 1);
        if (p && !realLamps.some((o) => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < 1)) realLamps.push(p);
      }
    }
    const wallLamps = pcrsAt ? osmSliceStreet.wallLamps.filter((l) => !pcrsAt(l.x, l.z, 6)).concat(pcrsWall) : osmSliceStreet.wallLamps;
    const known = realLamps.concat(wallLamps);
    const lit = (x, z, r) => known.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < r * r);
    const shade = (x, z) => realTrees.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 9);
    for (let iz = 2; iz < g.h - 2; iz += 1) {
      for (let ix = 2; ix < g.w - 2; ix += 1) {
        const i = iz * g.w + ix;
        if (g.cells[i] !== T.OPEN) continue;
        const db = g.distBuild[i], d = dr[i];
        const x = g.cx(ix), z = g.cz(iz);
        if (walk(x, z)) continue;
        // (In the slice, its real trees; lamps only where OpenStreetMap
        // knows none within 22 m, standing or on a wall: it misses many.)
        const sl = this.inSlice(x, z);
        // (Most pavement trees of Lyon stand in a pit of bare soil, about
        // one in eight in a cast-iron grate: Métropole tree inventory.)
        if (!sl && d >= 1 && d <= 1.6 && db >= 4.5 && rng() < 0.2 && !near(trees, x, z, 10)) trees.push({ x, z, pit: ((Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) >>> 13) % 8 ? 'soil' : 'grate' });
        // (none where the survey has its supports: it has them all)
        else if (d >= 0.9 && d <= 1.1 && db >= 2.2 && rng() < 0.15 && !near(lamps, x, z, 24) && !near(trees, x, z, 3) && !(sl && (lit(x, z, 22) || shade(x, z))) && !(pcrsAt && pcrsAt(x, z, 40))) lamps.push({ x, z });
      }
    }
    this.addTrees(realTrees.concat(trees));
    this.addLamps(realLamps.concat(lamps));
    this.addWallLanterns(wallLamps.filter((l) => this.inSlice(l.x, l.z)));
    // The slice's benches (OpenStreetMap; those without a heading face away
    // from the nearest wall).
    if (this.sliceZone) {
      const away = (x, z) => {
        const gx = g.distB(x + 1, z) - g.distB(x - 1, z), gz = g.distB(x, z + 1) - g.distB(x, z - 1);
        return Math.hypot(gx, gz) < 0.1 ? 0 : Math.atan2(gx, gz);
      };
      this.addBenches(osmSliceStreet.benches.filter((b) => this.inSlice(b.x, b.z)).map((b) => {
        const p = this.footing(b.x, b.z, 1);
        return p && { x: p.x, z: p.z, ry: Number.isFinite(b.r) ? b.r : away(p.x, p.z), stone: !!b.k };
      }).filter(Boolean));
    }
  }

  addTrees(list) {
    if (!list.length) return;
    const rng = this.rng, g = this.grid;
    const kit = treeKit();
    this.treeWind = kit.wind;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const col = new THREE.Color();
    // Split the trees between the variants of trunk and crown.
    // Trunks also by bark: plane trees, furrowed, smooth (barkOf).
    const nT = kit.trunkGeos.length, nF = kit.foliageGeos.length, nB = kit.trunkMats.length;
    // Crowns by shape, the evergreens apart (they keep their leaves in winter).
    // The trees of the hill (Fourvière's gardens and woods) have buckets of
    // their own, one trunk shape (by bark) and one crown (evergreen or not),
    // chunked in wide cells: a thousand trees seen across the Saône in a few
    // draws.
    const trunkBuckets = Array.from({ length: nT * nB + nB }, () => []), folBuckets = Array.from({ length: nF * 2 + 2 }, () => []);
    const WOOD_T = nT * nB, WOOD_F = nF * 2;
    // Real trees (Grand Lyon) may give a height and a crown diameter in
    // metres and a genus; the model is a 12 m plane tree with a 9 m crown.
    const HUES = { Tilia: 0.2, Acer: 0.23, Celtis: 0.25, Aesculus: 0.26, Quercus: 0.24, Fraxinus: 0.22, Prunus: 0.21, Pinus: 0.31, Cedrus: 0.32 };
    list.forEach((t, i) => {
      const genus = String(t.species || '').split(/\s+/)[0];
      if (genus === 'Tilia') t.lime = true;
      // (A shrub keeps its own small size.)
      const k = t.height > 0 ? Math.min(2, Math.max(t.shrub ? 0.12 : 0.35, t.height / 12)) : rng.range(0.85, 1.2) * (t.lime ? 0.85 : 1);
      const rot = rng() * Math.PI * 2;
      const tall = t.height > 0 && t.crown > 0 ? Math.min(1.6, Math.max(0.6, (k * 9) / t.crown)) : rng.range(0.92, 1.15);
      const v = t.wood ? 0 : (i * 7 + 3) % nF;
      const bark = barkOf(genus);
      trunkBuckets[(t.wood ? WOOD_T : (v % nT) * nB) + bark.bark].push({ t, k, rot, tall, tint: bark.tint });
      const hue = HUES[genus] !== undefined ? HUES[genus] + rng() * 0.03 : t.lime ? 0.2 + rng() * 0.04 : 0.17 + rng() * 0.07;
      const tw = bark.tint || [0.96, 0.94, 0.9], tk = 0.85 + rng() * 0.25;
      folBuckets[(t.wood ? WOOD_F : v * 2) + (evergreen(t.species) ? 1 : 0)].push({ t, k, rot, tall, color: col.clone().setHSL(hue, 0.25 + rng() * 0.15, 0.66 + rng() * 0.12),
        twig: [tw[0] * tk, tw[1] * tk, tw[2] * tk] });
      // (what the trunk's cell was: back when a car snaps it, treeFall.js)
      const was = g.type(t.x, t.z);
      g.fillCircle(t.x, t.z, 0.4, T.OBST, (c) => c === T.OPEN || c === T.PLAZA || c === T.GRASS);
      if (g.type(t.x, t.z) === T.OBST && was !== T.OBST) t.cell0 = was;
      t.k = k; t.tall = tall; t.rot = rot;
      this.trees.push(t);
    });
    trunkBuckets.forEach((b, j) => {
      if (!b.length) return;
      const wood = j >= WOOD_T;
      const im = new THREE.InstancedMesh(kit.trunkGeos[wood ? 0 : Math.floor(j / nB)], kit.trunkMats[j % nB], b.length);
      if (wood) im.userData.cellMin = 192;
      b.forEach((e, i) => {
        m.compose(p.set(e.t.x, 0, e.t.z), q.setFromEuler(new THREE.Euler(0, e.rot, 0)), s.set(e.k, e.k * e.tall, e.k));
        im.setMatrixAt(i, m);
        if (j % nB) im.setColorAt(i, col.setRGB(...e.tint));
        e.t.ti = { im, i }; // (its trunk: shaken, bent or snapped, treeFall.js)
      });
      im.castShadow = im.receiveShadow = true;
      this.scene.add(im);
    });
    // Each crown keeps its leaf colours and its winter twig colours.
    this.treeCrowns = this.treeCrowns || [];
    folBuckets.forEach((b, j) => {
      if (!b.length) return;
      const wood = j >= WOOD_F, shape = wood ? 0 : j >> 1;
      const im = new THREE.InstancedMesh(kit.foliageGeos[shape], kit.foliageMat, b.length);
      if (wood) im.userData.cellMin = 192;
      const leaves = new Float32Array(b.length * 3), twigs = new Float32Array(b.length * 3);
      b.forEach((e, i) => {
        m.compose(p.set(e.t.x, 0, e.t.z), q.setFromEuler(new THREE.Euler(0, e.rot, 0)), s.set(e.k, e.k * e.tall, e.k));
        im.setMatrixAt(i, m);
        im.setColorAt(i, e.color);
        e.color.toArray(leaves, i * 3);
        twigs.set(e.twig, i * 3);
        e.t.fi = { im, i }; // (and its crown)
      });
      im.castShadow = im.receiveShadow = true;
      this.scene.add(im);
      this.treeCrowns.push({ im, ever: j & 1, shape, leaves, twigs });
    });
    this.treesBare = null;
    this.treeSeason();
  }

  // Bare deciduous crowns from December to early April (game calendar).
  treeSeason() {
    const date = (this.sky && this.sky.date) || new Date();
    GROUND_FX.uLitter.value = leafLitter(date);
    const bare = bareSeason(date);
    if (bare === this.treesBare || !this.treeCrowns) return;
    this.treesBare = bare;
    const kit = treeKit();
    for (const c of this.treeCrowns) {
      if (c.ever) continue;
      c.im.material = bare ? kit.twigMat : kit.foliageMat;
      // Winter crowns stand their twig cards on the branches (twigGeometry).
      c.im.geometry = bare ? kit.twigGeos[c.shape] : kit.foliageGeos[c.shape];
      c.im.boundingSphere = c.im.boundingBox = null;
      c.im.instanceColor.array.set(bare ? c.twigs : c.leaves);
      c.im.instanceColor.needsUpdate = true;
    }
  }

  addLamps(list) {
    if (!list.length) return;
    const g = this.grid;
    if (!this.lampGeo) {
      this.lampGeo = lampGeometries();
      this.lampPostMat = new THREE.MeshStandardMaterial({ color: 0x1f3229, roughness: 0.5, metalness: 0.5 });
      this.lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffc46b, emissiveIntensity: 0, roughness: 0.2, transparent: true, opacity: 0.92 });
      this.nightMaterials.push(this.lampHeadMat);
    }
    const poles = new THREE.InstancedMesh(this.lampGeo.post, this.lampPostMat, list.length);
    const heads = new THREE.InstancedMesh(this.lampGeo.glass, this.lampHeadMat, list.length);
    const m = new THREE.Matrix4();
    list.forEach((l, i) => {
      m.makeTranslation(l.x, 0, l.z);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      l.cell0 = g.type(l.x, l.z); // (what was under it: back when a car flattens it)
      g.set(g.ix(l.x), g.iz(l.z), T.OBST);
      l.hm = heads; l.hi = i; // (its glass, put out by a bullet: lampShots.js)
      l.pm = poles; // (its post, bent over by a car)
      this.lamps.push(l);
    });
    poles.castShadow = true;
    // (a post's shaft is under a pixel wide beyond this, chunker.js; its
    // glass a little farther: at night the halos, lampHalos.js, carry every
    // lamp's light to the whole city)
    poles.userData.cullAt = 220;
    heads.userData.cullAt = 400;
    // (some 4,000 of them along every street: in cells of 384 m at least,
    // fewer objects for the views to walk through)
    poles.userData.cellMin = heads.userData.cellMin = 384;
    this.scene.add(poles, heads);
  }

  // Lanterns on the walls (OpenStreetMap: the 19 of the slice, both fronts
  // of rue de la République): a cast-iron console with a scrolled strut, the
  // six-sided lantern of the street lamps hanging under its end, above the
  // shop fronts. Each joins the lamps (night light, halo and pool on the
  // ground under its glass, l.y) without blocking the pavement.
  addWallLanterns(list) {
    const out = [];
    for (const it of list) {
      // (OpenStreetMap's points stand up to 3.5 m off the slice's walls)
      const w = this.wallAt(it.x, it.z, 4);
      if (!w || out.some((o) => (o.x - w.x) ** 2 + (o.z - w.z) ** 2 < 4)) continue;
      out.push({ x: w.x, z: w.z, ry: w.ry });
    }
    if (!out.length) return;
    if (!this.lampPostMat) {
      this.lampGeo = lampGeometries();
      this.lampPostMat = new THREE.MeshStandardMaterial({ color: 0x1f3229, roughness: 0.5, metalness: 0.5 });
      this.lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffc46b, emissiveIntensity: 0, roughness: 0.2, transparent: true, opacity: 0.92 });
      this.nightMaterials.push(this.lampHeadMat);
    }
    const ARM = 0.9, Y = 5.3, GLASS = 4.85;
    const part = (geo, x, y, z, rx = 0) => { geo.rotateX(rx); geo.translate(x, y, z); return geo.toNonIndexed(); };
    const strut = new THREE.CylinderGeometry(0.022, 0.022, Math.hypot(0.55, ARM * 0.75), 6);
    strut.rotateX(Math.atan2(ARM * 0.75, 0.55));
    const scroll = new THREE.TorusGeometry(0.14, 0.014, 4, 12);
    scroll.rotateY(Math.PI / 2);
    const iron = mergeGeometries([
      part(new THREE.BoxGeometry(0.2, 0.46, 0.04), 0, Y - 0.2, 0.02), // wall plate
      part(new THREE.CylinderGeometry(0.03, 0.026, ARM, 6), 0, Y, ARM / 2, Math.PI / 2), // the arm
      part(strut, 0, Y - 0.27, ARM * 0.37), // the strut under it
      part(scroll, 0, Y - 0.15, 0.22), // its scroll
      part(new THREE.SphereGeometry(0.045, 6, 4), 0, Y, ARM), // the knob at the end
      part(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 4), 0, Y - 0.08, ARM - 0.02), // the hook
      part(new THREE.ConeGeometry(0.27, 0.24, 6), 0, GLASS + 0.36, ARM - 0.02), // the lantern's roof
      part(new THREE.CylinderGeometry(0.21, 0.24, 0.05, 6), 0, GLASS + 0.23, ARM - 0.02), // its rim
      part(new THREE.CylinderGeometry(0.06, 0.13, 0.14, 6), 0, GLASS - 0.27, ARM - 0.02), // its foot
    ]);
    // (far off: the plate, the arm and the lantern's roof alone)
    iron.userData.far = mergeGeometries([
      part(new THREE.BoxGeometry(0.2, 0.46, 0.04), 0, Y - 0.2, 0.02),
      part(new THREE.BoxGeometry(0.05, 0.05, ARM), 0, Y, ARM / 2),
      part(new THREE.ConeGeometry(0.27, 0.3, 4), 0, GLASS + 0.33, ARM - 0.02),
    ]);
    const glass = new THREE.CylinderGeometry(0.2, 0.15, 0.44, 6);
    glass.translate(0, GLASS, ARM - 0.02);
    const ironM = new THREE.InstancedMesh(iron, this.lampPostMat, out.length);
    const glassM = new THREE.InstancedMesh(glass, this.lampHeadMat, out.length);
    const m = new THREE.Matrix4();
    out.forEach((l, i) => {
      m.makeRotationY(l.ry).setPosition(l.x, 0, l.z);
      ironM.setMatrixAt(i, m);
      glassM.setMatrixAt(i, m);
      this.lamps.push({ x: l.x + Math.sin(l.ry) * (ARM - 0.02), z: l.z + Math.cos(l.ry) * (ARM - 0.02), y: GLASS, wall: true, hm: glassM, hi: i });
    });
    ironM.castShadow = true;
    ironM.userData.cullAt = 200;
    glassM.userData.cullAt = 300;
    ironM.userData.cellMin = glassM.userData.cellMin = 384;
    this.scene.add(ironM, glassM);
    this.wallLanterns = out.length;
  }

  addBenches(list) {
    if (!list.length) return;
    if (!this.benchGeo) {
      const parts = [];
      const box = (w, h, d, x, y, z, rx = 0) => {
        const b = new THREE.BoxGeometry(w, h, d);
        b.rotateX(rx); b.translate(x, y, z);
        parts.push(b.toNonIndexed());
      };
      for (let k = 0; k < 4; k++) box(1.9, 0.04, 0.1, 0, 0.45, -0.2 + k * 0.13);
      for (let k = 0; k < 3; k++) box(1.9, 0.09, 0.03, 0, 0.62 + k * 0.13, -0.32, -0.25);
      this.benchGeo = mergeGeometries(parts);
      const legs = [];
      for (const x of [-0.8, 0.8]) {
        const l = new THREE.BoxGeometry(0.06, 0.45, 0.5); l.translate(x, 0.22, -0.02); legs.push(l.toNonIndexed());
        const b = new THREE.BoxGeometry(0.06, 0.5, 0.05); b.rotateX(-0.25); b.translate(x, 0.7, -0.3); legs.push(b.toNonIndexed());
      }
      this.benchLegGeo = mergeGeometries(legs);
      this.benchWood = new THREE.MeshStandardMaterial({ color: 0x2f5a3d, roughness: 0.6 });
    }
    // Wooden benches with a backrest, and backless stone blocks (b.stone:
    // a slab over a narrower plinth, as on place Bellecour).
    const woodList = list.filter((b) => !b.stone), stoneList = list.filter((b) => b.stone);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    const place = (b) => m.compose(new THREE.Vector3(b.x, 0, b.z), q.setFromEuler(new THREE.Euler(0, b.ry || 0, 0)), new THREE.Vector3(1, 1, 1));
    if (woodList.length) {
      const wood = new THREE.InstancedMesh(this.benchGeo, this.benchWood, woodList.length);
      const legs = new THREE.InstancedMesh(this.benchLegGeo, this.lampPostMat || new THREE.MeshStandardMaterial({ color: 0x222222 }), woodList.length);
      woodList.forEach((b, i) => { place(b); wood.setMatrixAt(i, m); legs.setMatrixAt(i, m); benchKnock(this, b, 'bench', [{ im: wood, i }, { im: legs, i }]); });
      wood.castShadow = legs.castShadow = true;
      this.scene.add(wood, legs);
    }
    if (stoneList.length) {
      if (!this.stoneBenchGeo) {
        const slab = new RoundedBoxGeometry(2.0, 0.1, 0.52, 2, 0.014); slab.translate(0, 0.45, 0);
        const base = new THREE.BoxGeometry(1.84, 0.4, 0.4); base.translate(0, 0.2, 0);
        // (the speckled stone, its tops worn, grime on its sides: granite.js)
        this.stoneBenchGeo = graniteUV(mergeGeometries([slab.toNonIndexed(), base.toNonIndexed()]));
        this.stoneBenchMat = graniteMaterial();
      }
      const st = new THREE.InstancedMesh(this.stoneBenchGeo, this.stoneBenchMat, stoneList.length);
      stoneList.forEach((b, i) => { place(b); st.setMatrixAt(i, m); benchKnock(this, b, 'stoneBench', [{ im: st, i }]); });
      st.castShadow = st.receiveShadow = true;
      this.scene.add(st);
    }
    this.benches = (this.benches || []).concat(list);
  }

  buildBellecour() {
    const b = buildBellecour(this);
    this.bellecour = b;
    this.animated = (this.animated || []).concat(b.animated);
    // Paint the ground (lawns changed the grid).
    this.groundMaterial.map?.dispose();
    // (a rough one at once, a pixel a metre; the full one, 3 px a metre,
    // painted in a worker from the grid as it stands now and swapped in
    // when it comes: groundMap, a promise of that)
    // (the kerbs drawn on it: the surveyed ones, else the cells' edge
    // straightened, kerbs.js)
    const tk = performance.now();
    kerbEdge(this.grid, T);
    this.kerbMs = Math.round(performance.now() - tk);
    const rough = makeGroundTexture(this.grid, T, 1);
    rough.userData.noCompress = true;
    this.groundMaterial.map = rough;
    // (3 px a metre while the map's longer side fits the GPU's largest
    // texture: the zone down to Perrache is 2,990 m long, 8,970 px, more
    // than the 8,192 of some (software rendering): 2 px a metre there)
    const maxTex = this.renderer?.capabilities?.maxTextureSize || 16384;
    const px = Math.max(1, Math.min(3, Math.floor(maxTex / Math.max(this.grid.w, this.grid.h))));
    this.groundMap = groundMapOffThread(this.grid, px, this.groundWorker).then((tex) => {
      if (this.groundMaterial.map !== rough) { tex.dispose(); return; }
      this.groundMaterial.map = tex;
      rough.dispose();
    });
    this.groundWorker = null;
    this.groundMaterial.userData.detail?.tType.value.dispose();
    this.groundMaterial.userData.detail?.tDist.value.dispose();
    applyGroundDetail(this.groundMaterial, this.grid, T, this.trees, this.pavingZones, this.groundHolesMask, deckPaving(this, T));
    // (the decks of the road bridges in the same ground, bridgeDecks.js)
    if (!this.deckTopMesh) this.deckTopMesh = buildDeckTops(this);
    // (grid.kerbEdge, 25 MB, painted now: freed once the real road paint
    // has been fitted to it, in the constructor)
    this.groundMaterial.needsUpdate = true;
  }

  // Metro lines A, C and D: Bellecour on the square, Cordeliers and
  // Hôtel de Ville – Louis Pradel up the Presqu'île.
  buildMetro() {
    const g = this.grid;
    const stations = [];
    const b = this.bellecour.metro;
    stations.push({ name: 'Bellecour', lines: 'A · D', entrances: b });
    // Cordeliers and Hôtel de Ville – Louis Pradel: their real stair wells
    // (metroWells.js) and TCL lifts, the doors to the more open pavement.
    const real = new Set();
    if (this.metroWells?.length) {
      const mw = buildMetroWells(this, this.metroWells);
      this.metroWellsMesh = mw.group;
      for (const lf of (osmSliceStreet.lifts || []).filter((q) => this.inSlice(q.x, q.z))) {
        const room = (a) => [1.6, 2.4, 3.2].filter((d) => g.type(lf.x + Math.sin(a) * d, lf.z + Math.cos(a) * d) === T.OPEN).length;
        const ry = [0, Math.PI / 2, Math.PI, -Math.PI / 2].reduce((b, a) => (room(a) > room(b) ? a : b));
        metroLift(this, lf.x, lf.z, ry);
      }
      const NAMES = { Cordeliers: ['Cordeliers', 'A'], 'Hôtel de Ville L. Pradel': ['Hôtel de Ville – Louis Pradel', 'A · C'] };
      for (const [key, [name, lines]] of Object.entries(NAMES)) {
        const entrances = mw.entrances.filter((e) => e.name === key);
        if (!entrances.length) continue;
        stations.push({ name, lines, entrances });
        real.add(name);
      }
    }
    for (const [name, x, z] of [['Cordeliers', 60, -150], ['Hôtel de Ville – Louis Pradel', -20, -370]]) {
      if (real.has(name)) continue;
      const p = g.findNearest(x, z, (t, ix, iz) => {
        if (t !== T.OPEN) return false;
        for (let oz = -3; oz <= 3; oz++) for (let ox = -3; ox <= 3; ox++) if (g.typeI(ix + ox, iz + oz) !== T.OPEN) return false;
        return true;
      }, 80);
      if (!p) continue;
      const e = metroEntrance(this, p.x, p.z, 0, name);
      stations.push({ name, lines: 'A', entrances: [e] });
    }
    this.metroStations = stations;
  }

  update(dt, time, night, cam, quality) {
    if (cam) updateNear(cam.position, dt);
    if (this.farPhotos && cam) this.farPhotos.update(cam.position, dt);
    if (this.windowRelief && cam) this.windowRelief.update(cam.position, quality);
    if (this.grassTufts && cam) this.grassTufts.update(cam.position, quality);
    if (this.shopHours && this.sky) this.shopHours.update(this.sky.time, this.sky.weekday);
    if (this.terraces && this.sky) this.terraces.update(this.sky.time, this.sky.weekday);
    if (this.streetBoards && this.sky) this.streetBoards.update(this.sky.time, this.sky.weekday);
    if (this.illuminations && this.sky) this.illuminations.update(this.sky.date, this.sky.time, night, time);
    if (this.shopLamps && this.sky) this.shopLamps.update(this.sky.time, night, time);
    if (this.ledSigns) this.ledSigns.update(night, time);
    for (const a of this.animated || []) a.update(dt, time, night, cam);
    if (this.furniture) this.furniture.update(time);
    if (this.treeWind) this.treeWind.value = performance.now() / 1000;
    this.treeSeason();
    WATER_FX.uWTime.value = time;
    ROOM_FX.uRoomTime.value = time;
    if (this.sky) ROOM_FX.uRoomLit.value = litShare(this.sky.time);
  }

  // Traboules: passages through buildings, the Lyon way to vanish.
  findTraboules() {
    const g = this.grid, rng = makeRng(1543);
    const found = [];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const walk = (t) => t === T.OPEN || t === T.PLAZA;
    for (let tries = 0; tries < 6000 && found.length < 8; tries++) {
      const x = rng.range(this.core.x0 + 10, this.core.x1 - 10);
      const z = rng.range(this.core.z0 + 10, this.core.z1 - 10);
      if (!walk(g.type(x, z))) continue;
      const [dx, dz] = dirs[Math.floor(rng() * 4)];
      if (g.type(x + dx, z + dz) !== T.BUILD) continue;
      let s = 1;
      while (s < 50 && g.type(x + dx * s, z + dz * s) === T.BUILD) s++;
      if (s < 12 || s >= 50) continue;
      const ex = x + dx * (s + 0.5), ez = z + dz * (s + 0.5);
      if (!walk(g.type(ex, ez)) || !walk(g.type(ex + dx, ez + dz))) continue;
      // Both ends on the streets: never into a courtyard shut in by its block.
      if (!g.reachable(x - dx, z - dz) || !g.reachable(ex + dx, ez + dz)) continue;
      if (found.some((t) => dist(t.a.x, t.a.z, x, z) < 60 || dist(t.b.x, t.b.z, ex, ez) < 60)) continue;
      // Snap the doors onto the cell edges.
      const a = { x: Math.floor(x) + 0.5 + dx * 0.45, z: Math.floor(z) + 0.5 + dz * 0.45, nx: -dx, nz: -dz };
      const b = { x: Math.floor(ex) + 0.5 - dx * 0.45, z: Math.floor(ez) + 0.5 - dz * 0.45, nx: dx, nz: dz };
      found.push({ a, b, length: s });
    }
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x2a1c14, roughness: 0.9 });
    const plate = new THREE.MeshStandardMaterial({ map: makeSignTexture('TRABOULE', '#1e2f4a', '#f3e6c8', 256, 64, 'bold 36px Georgia, serif') });
    for (const t of found) {
      for (const d of [t.a, t.b]) {
        const door = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.4), doorMat);
        door.position.set(d.x + d.nx * 0.08, 1.7, d.z + d.nz * 0.08);
        door.lookAt(d.x + d.nx * 2, 1.7, d.z + d.nz * 2);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), plate);
        sign.position.set(d.x + d.nx * 0.1, 3.8, d.z + d.nz * 0.1);
        sign.lookAt(d.x + d.nx * 2, 3.8, d.z + d.nz * 2);
        this.scene.add(door, sign);
      }
    }
    this.traboules = found;
  }

  // Shops and landmarks, snapped to a sidewalk cell against a facade.
  placePois() {
    const g = this.grid;
    const defs = {
      planque: { x: 30, z: -140, name: 'Planque', color: '#2e7d32' },
      comptoir: { x: -40, z: -30, name: 'Le Comptoir du Palais', color: '#c2185b' },
      // (a real gunsmith's, 21 rue Childebert)
      armurerie: { x: 75.4, z: 261.5, nx: 0, nz: 1, exact: true, name: "L'Arsenal du Rhône", color: '#37474f' },
      boulangerie: { x: -30, z: 150, name: 'Boulangerie du Bon Pain', color: '#8d6e63' },
      peinture: { x: -250, z: -120, name: 'Peinture Express', color: '#1565c0', road: true },
      hopital: { x: 110, z: -350, name: 'Hôpital', color: '#c62828' },
      commissariat: { x: -262, z: 770, name: 'Commissariat', color: '#283593' },
      // The real Pralus shop, 32 rue de Brest (OpenStreetMap node 4824836121).
      // Placed on its own front (exact), the sidewalk there is too narrow for the search.
      pralus: { x: -186.4, z: -13.8, nx: 1, nz: 0, exact: true, name: 'Pralus', color: '#4e2a1a' },
      entrepot: { x: 215, z: -300, name: 'Entrepôt du quai', color: '#5d4037' },
      garage: { x: -260, z: 180, name: 'Garage Gerland', color: '#ef6c00', road: true },
      // (an old dragée maker's at the foot of the Croix-Rousse slopes, for sale: fabrique.js)
      fabrique: { x: -356, z: -622, name: 'Dragées Brachet', color: '#ad1457' },
    };
    // Never against a landmark (the Palais de la Bourse is nobody's flat).
    const marks = (this.glbBottoms || []).filter((e) => e.info.landmark);
    const byMark = (x, z) => marks.some((e) => {
      const ex = e.x1 - e.x0, ez = e.z1 - e.z0, l2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - e.x0) * ex + (z - e.z0) * ez) / l2));
      return Math.hypot(x - e.x0 - u * ex, z - e.z0 - u * ez) < 4;
    });
    // Two metres out from the wall (where a respawn sets the player down) is
    // reachable and free too.
    const outside = (ix, iz) => {
      const x = g.cx(ix), z = g.cz(iz);
      const gx = g.distB(x + 1, z) - g.distB(x - 1, z), gz = g.distB(x, z + 1) - g.distB(x, z - 1), l = Math.hypot(gx, gz) || 1;
      return g.standI(g.ix(x + gx / l * 2), g.iz(z + gz / l * 2), 1, true);
    };
    for (const [id, d] of Object.entries(defs)) {
      const p = d.exact ? { x: d.x, z: d.z } : g.findNearest(d.x, d.z, (t, ix, iz) => {
        if (d.road) return t === T.ROAD && g.distEdge[iz * g.w + ix] >= 1.5 && g.distEdge[iz * g.w + ix] <= 2.6;
        // (on a pavement joined to the streets, and with room before it: the
        // player comes out here after the hospital, the police station)
        return t === T.OPEN && g.distBuild[iz * g.w + ix] <= 1.5 && g.distBuild[iz * g.w + ix] >= 1 && !byMark(g.cx(ix), g.cz(iz)) && g.reach[iz * g.w + ix] === 1 && g.standI(ix, iz, 0) && outside(ix, iz);
      }, 160);
      if (!p) continue;
      // Outward direction: up the building-distance gradient.
      const gx = d.exact ? d.nx : g.distB(p.x + 1, p.z) - g.distB(p.x - 1, p.z);
      const gz = d.exact ? d.nz : g.distB(p.x, p.z + 1) - g.distB(p.x, p.z - 1);
      const l = Math.hypot(gx, gz) || 1;
      const poi = { id, ...d, x: p.x, z: p.z, nx: gx / l, nz: gz / l };
      this.pois[id] = poi;
      if (!d.road) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 1.1),
          new THREE.MeshStandardMaterial({ map: makeSignTexture(d.name, d.color), emissive: 0xffffff, emissiveIntensity: 0.25 }));
        sign.material.emissiveMap = sign.material.map;
        // The wall is ~1 m behind the sidewalk cell.
        sign.position.set(p.x - poi.nx * 0.9, 4.6, p.z - poi.nz * 0.9);
        sign.lookAt(sign.position.x + poi.nx, 4.6, sign.position.z + poi.nz);
        this.scene.add(sign);
        poi.sign = sign;
      }
    }
  }

  // Where a point is: the square, a river, or the street whose corner
  // plates (streetPlates.json) line up with it nearest.
  zoneName(x, z) {
    if (inSquare(x, z, -3)) return 'Place Bellecour';
    const r = riverAt(x, z);
    if (r) return r.id === 'rhone' ? 'Le Rhône' : 'La Saône';
    let best = null, bd = 60;
    for (const p of streetPlates.plates) {
      const dx = x - p.x, dz = z - p.z, along = dx * p.ix + dz * p.iz, across = Math.abs(dx * p.iz - dz * p.ix);
      if (Math.abs(along) > 140) continue;
      const d = across + Math.abs(along) * 0.12;
      if (d < bd) { bd = d; best = p.t; }
    }
    return best || 'Presqu’île';
  }

  setNight(n) {
    ROOM_FX.uRoomDay.value = 1 - n;
    for (const m of this.nightMaterials) m.emissiveIntensity = n * (m === this.lampHeadMat ? 6 : m.userData.nightK || 1.1) + (1 - n) * (m.userData.dayGlow || 0);
  }
}

// A bench a car can run into: wooden ones snap off their bolts, granite
// ones stop it (systems/debris.js). Someone sitting there gets up (b.closed).
function benchKnock(world, b, kind, parts) {
  addKnock(world, { x: b.x, z: b.z, ry: b.ry || 0, kind, cy: 0.45, parts, seat: b, setDown(down) { this.down = down; hideParts(this.parts, down); } });
}
