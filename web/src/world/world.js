// The city: the real rue de la République slice (IGN BD TOPO buildings and
// roads, from assets/geo/processed/rue-republique) in the middle, extended by
// procedural Presqu'île blocks out to the Rhône and the Saône, with Place
// Bellecour to the south.

import * as THREE from 'three';
import { treeKit, barkOf, bareSeason, evergreen, leafLitter } from './trees.js';
import { applyGroundDetail, GROUND_FX } from './groundDetail.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Grid, T } from './grid.js';
import {
  makeRoof, makeGroundTexture, makeSignTexture, deriveNormalMap,
  BAY_W, FLOOR_H, BAYS, FLOORS, GROUND_H, SHOP_BAYS,
} from './textures.js';
import { makeShopfront } from './shopfronts.js';
import { makePlinth } from './plinth.js';
import { makeFacade } from './facades.js';
import { buildStreetFurniture } from './streetFurniture.js';
import { applyWindowRooms, ROOM_FX } from './windowRooms.js';
import { makeRng, hashString, dist } from '../util.js';
import { buildBellecour, lampGeometries, metroEntrance, metroLift } from './bellecour.js';
import { wellPlan, wellHole, reserveWell, buildMetroWells } from './metroWells.js';
import { buildBackdrop } from './backdrop.js';
import { buildRiverScene, quaiWallTextures, WATER_Y, WALL_IN, WALL_OUT } from './riverScene.js';
import { patchWaterMaterial, WATER_FX } from './water.js';
import { addRoofs, buildFacadeDetail, buildRoadMarkings } from './cityDetail.js';
import { planLanes, buildLaneMarks } from './bellecourLanes.js';
import { buildSliceGround } from './realShops.js';
import { wallEdge } from './glbDetail.js';
import { loadSliceRoofs, wallCut, emitRoofs, emitSurveyWalls, emitDormers, findStacks, roofHeightAt, surveyMeshes } from './roofs.js';
import { LANDMARK_GLB, buildLandmarks } from './landmarks.js';
import { BAKED, PHOTOS, bakedBlock, bakedWall, buildSliceBlocks, fadeNear, fadeDepth, updateNear, frontNear, frontHeight } from './sliceBlocks.js';
import { buildWindowRelief } from './windowRelief.js';
import { buildGrassTufts } from './grassTufts.js';
import { graniteMaterial, graniteUV } from './granite.js';
import glbUrl from '../../../assets/geo/processed/rue-republique/rue-republique.glb?url';
import sliceStreet from './sliceStreet.json';
import osmSliceStreet from './osmSliceStreet.json';
import { planVelov } from './bellecourStreet.js';
import { buildJacobins, BASIN_R } from './jacobins.js';
import { buildSliceMonuments } from './sliceMonuments.js';

export const WORLD = { minX: -330, maxX: 330, minZ: -410, maxZ: 640 };
// South of this line the slice keeps the game's own ground, trees and
// furniture: the forecourt of the Fnac and the McDo, where the slice's
// buildings stop short of the real block (the rest of the slice has its
// real ground, sliceStreet.json).
const SLICE_BAND = 262;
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
const wallTint = (info) => (info.style === 1 ? OCHRES[Math.floor(info.uOff * 7) % OCHRES.length] : info.tint);
// The two fronts of place Bellecour: a pale, warm limestone.
const BELLECOUR_STONE = lin('#ecdcc0');
const ROOF_TINTS = [[0.64, 0.68, 0.74], [0.9, 0.55, 0.42], [0.84, 0.5, 0.38], [0.62, 0.64, 0.66]];

// Accumulates building triangles into material groups: 0 and 5 shopfronts,
// 1, 2 and 4 upper floors (styles 0, 1, 2), 3 roofs, 6 the plain stone ground
// floor of the IGN slice (its real shops are built in 3D, see realShops.js).
class BuildingBatch {
  constructor() {
    this.groups = [0, 1, 2, 3, 4, 5, 6].map(() => ({ pos: [], nor: [], uv: [], col: [], nr: [] }));
    this.sliceGround = [];
  }

  // p: array of 3 THREE.Vector3; n: outward normal; info: {style, tint, roof, uOff}
  addTriangle(p, n, info) {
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
      G.pos.push(v.x, v.y, v.z);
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
    return mesh;
  }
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

  async load(onProgress = () => {}) {
    onProgress('Chargement de la rue de la République (IGN BD TOPO)…');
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

    onProgress('Rasterisation de la ville…');
    const grid = this.grid;
    const batch = new BuildingBatch();
    this.layout(batch);
    const unitRoofs = this.unitRoofs();
    addRoofs(batch, [...this.blocks.filter((b) => !b.unit), ...unitRoofs]);
    // (the chimneys of each building stand on the run's ridge)
    for (const r of unitRoofs) for (const b of r.members) { b.rise = r.rise; b.ridgeAlongX = r.x1 - r.x0 >= r.z1 - r.z0; }
    this.rasterRoads(roads);
    this.addGlbBuildings(buildings, batch);
    this.finishGrid();
    this.addRoofDetail(batch);

    onProgress('Façades lyonnaises…');
    this.buildMaterials();
    this.buildingMesh = batch.build(this.materials);
    // Near the camera the game's own upper floors and roofs, further out
    // the photographed blocks (sliceBlocks.js).
    if (PHOTOS) {
      for (const i of [1, 2, 3, 4]) fadeNear(this.materials[i], 'near');
      this.buildingMesh.customDepthMaterial = fadeDepth('near');
    }
    this.scene.add(this.buildingMesh);
    // The Palais de la Bourse and the other great buildings, from the photomesh.
    this.landmarks = await buildLandmarks(this);
    // The upper floors and roofs of the slice's blocks, from the photomesh.
    this.sliceBlocks = await buildSliceBlocks(this);
    this.sliceGround = batch.sliceGround;
    buildSliceGround(this, []);

    this.facadeDetail = buildFacadeDetail(this);
    this.windowRelief = buildWindowRelief(this, this.reliefWalls(), this.facadeWindows);

    onProgress('Sol, quais et fleuves…');
    this.buildGround();
    this.buildWater();
    this.buildBackdrop();

    onProgress('Platanes et lampadaires…');
    this.buildProps();
    this.buildJacobins();
    this.sliceMonuments = buildSliceMonuments(this); // busts, the red slab, heritage panels
    this.sliceKit = this.planSliceKit(); // built with the square's (publicKit.js)
    this.buildBellecour();
    planLanes(this); // the real lanes and ways round the square
    this.roadMarkings = buildRoadMarkings(this); // after the square's real lights
    this.laneMarks = buildLaneMarks(this);
    this.buildMetro();
    this.findTraboules();
    this.placePois();
    this.planSliceStreet();
    this.furniture = buildStreetFurniture(this);
    this.grassTufts = buildGrassTufts(this, this.groundMaterial.userData.detail);
    return this;
  }

  // ---- Layout of the procedural extension -------------------------------
  layout(batch) {
    const g = this.grid, c = this.core, rng = this.rng;
    const R = 14; // ring boulevard width
    this.ring = { x0: c.x0 - R, x1: c.x1 + R, z0: c.z0 - R, z1: c.z1 + R };
    const QUAI_IN = 288, QUAI_OUT = 302, NORTH_ROAD = [-395, -381], SOUTH_ROAD = [596, 610];
    this.quai = { inner: QUAI_IN, outer: QUAI_OUT };
    // Place Bellecour at its real size (312 x 200 m), south of the slice:
    // rue de la République reaches its north-east corner, as in Lyon.
    const BZ0 = this.ring.z1 + 1;
    this.plaza = { x0: -250, x1: 62, z0: BZ0, z1: BZ0 + 200 };
    const P = this.plaza;
    // Streets of the Bellecour district (x or z ranges).
    const SOUTH_ST = [P.z1, P.z1 + 14]; // south side of the square
    const WEST_ST = [P.x0 - 14, P.x0], EAST_ST = [P.x1, P.x1 + 14];
    // The pavement in front of the east side, as wide as in Lyon (about
    // 12 m, under its row of plane trees; the others keep 3.5 m).
    const EAST_WALK = 12;
    // Rue de la Barre (east, to pont de la Guillotière) and, west, where rue
    // Paul Lintier leaves the square (towards the pont Bonaparte of the game).
    const BARRE = [P.z0 + 86, P.z0 + 98];
    const HUGO = [-100, -88]; // rue Victor-Hugo (pedestrian)
    // (COMTE stands where the real rue Boissac leaves the square, west of
    // Victor-Hugo; it bears that name)
    const CHARITE = [100, 110], COMTE = [-190, -180];
    this.district = { SOUTH_ST, WEST_ST, EAST_ST, EAST_WALK, BARRE, HUGO, CHARITE, COMTE, SOUTH_ROAD };
    // Pavements poured in asphalt whatever their width (Métropole road
    // data: the east pavement of the square, trottoir « Asphalte »).
    this.pavingZones = [{ x0: EAST_ST[1], x1: EAST_ST[1] + EAST_WALK, z0: this.ring.z1, z1: SOUTH_ST[1], asphalt: true }];
    // Everything starts as sidewalk.
    g.cells.fill(T.OPEN);
    this.roadRects = [];
    const road = (x0, z0, x1, z1) => { g.fillRect(x0, z0, x1, z1, T.ROAD); this.roadRects.push({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) }); };
    // Ring boulevard around the IGN slice, extended to the quais.
    road(-QUAI_IN, this.ring.z0, QUAI_IN, c.z0);
    road(-QUAI_IN, c.z1, QUAI_IN, this.ring.z1);
    road(this.ring.x0, NORTH_ROAD[0], c.x0, this.ring.z1);
    road(c.x1, NORTH_ROAD[0], this.ring.x1, SOUTH_ROAD[1]);
    // Quais along the rivers.
    road(QUAI_IN, NORTH_ROAD[0], QUAI_OUT, SOUTH_ROAD[1]);
    road(-QUAI_OUT, NORTH_ROAD[0], -QUAI_IN, SOUTH_ROAD[1]);
    // Edge roads north and south.
    road(-QUAI_OUT, NORTH_ROAD[0], QUAI_OUT, NORTH_ROAD[1]);
    road(-QUAI_OUT, SOUTH_ROAD[0], QUAI_OUT, SOUTH_ROAD[1]);
    // Around Bellecour.
    road(WEST_ST[0], this.ring.z1, WEST_ST[1], SOUTH_ST[1]);
    road(EAST_ST[0], this.ring.z1, EAST_ST[1], SOUTH_ST[1]);
    road(-QUAI_IN, SOUTH_ST[0], QUAI_IN, SOUTH_ST[1]);
    road(EAST_ST[1], BARRE[0], QUAI_IN, BARRE[1]);
    road(-QUAI_IN, BARRE[0], WEST_ST[0], BARRE[1]);
    road(CHARITE[0], SOUTH_ST[1], CHARITE[1], SOUTH_ROAD[0]);
    road(COMTE[0], SOUTH_ST[1], COMTE[1], SOUTH_ROAD[0]);
    // Parapets and rivers.
    g.fillRect(QUAI_OUT, WORLD.minZ, QUAI_OUT + 1, WORLD.maxZ, T.OBST);
    g.fillRect(-QUAI_OUT - 1, WORLD.minZ, -QUAI_OUT, WORLD.maxZ, T.OBST);
    g.fillRect(QUAI_OUT + 1, WORLD.minZ, WORLD.maxX, WORLD.maxZ, T.WATER);
    g.fillRect(WORLD.minX, WORLD.minZ, -QUAI_OUT - 1, WORLD.maxZ, T.WATER);

    // Cross streets (north of Bellecour).
    const crossZ = [-340, -205, -120, -35, 50, 135, 215];
    for (const zc of crossZ) {
      road(this.ring.x1, zc - 6, QUAI_IN, zc + 6);
      road(-QUAI_IN, zc - 6, this.ring.x0, zc + 6);
    }
    const crossXNorth = [-110, 10, 120];
    for (const xc of crossXNorth) road(xc - 6, NORTH_ROAD[1], xc + 6, this.ring.z0);

    const info = (style) => ({
      style: style ?? (rng() < 0.55 ? 0 : 1),
      tint: rng.pick(TINTS),
      roof: rng.pick(ROOF_TINTS),
      uOff: rng() * 40,
    });
    this.blocks = [];
    const put = (bx0, bz0, bx1, bz1, h, inf, unit) => {
      // (the south side of the square: its real eaves, fronts.cjs)
      h = frontHeight(bz0, bx0, bx1) ?? h;
      batch.addBox(bx0, bz0, bx1, bz1, h, inf);
      g.fillRect(bx0, bz0, bx1, bz1, T.BUILD);
      this.blocks.push({ x0: bx0, z0: bz0, x1: bx1, z1: bz1, h, info: inf, unit });
    };
    // opts.front(x0, z0, x1, z1): whether a building faces the square or one
    // of its streets. Those get the stone ground floor of the slice, with the
    // real shops, doors and windows (info.glb, see realShops.js). With
    // opts.unit ({info, h, depth}), those that opts.unitFront picks out are
    // one front put up as a whole: one look, one height, one depth.
    // opts.close: no gap between the two rows on the front.
    const blockFill = (x0, z0, x1, z1, opts = {}) => {
      const inset = opts.inset ?? 3.5;
      x0 += inset; z0 += inset; x1 -= inset; z1 -= inset;
      if (x1 - x0 < 8 || z1 - z0 < 8) return;
      const alongX = opts.alongX ?? (x1 - x0 >= z1 - z0);
      const depth = alongX ? z1 - z0 : x1 - x0;
      const rows = depth > 34 ? 2 : 1;
      const firsts = [], lasts = [];
      for (let r = 0; r < rows; r++) {
        let a = alongX ? x0 : z0;
        const end = alongX ? x1 : z1;
        while (a < end - 4) {
          let w = rng.range(opts.minW ?? 12, opts.maxW ?? 24);
          if (a === (alongX ? x0 : z0) && opts.unit?.depth) w = opts.unit.depth;
          if (end - (a + w) < 9) w = end - a;
          let h = opts.height ? opts.height + rng.range(-0.6, 0.6) : rng.range(15, 27);
          const rd0 = (alongX ? z0 : x0) + (rows === 2 ? (r * depth) / 2 + (r === 1 ? 4 : 0) : 0);
          const rd1 = rows === 2 ? rd0 + depth / 2 - 4 : (alongX ? z1 : x1);
          const bx0 = alongX ? a : rd0, bx1 = alongX ? a + w : rd1;
          const bz0 = alongX ? rd0 : a, bz1 = alongX ? rd1 : a + w;
          let inf = info(opts.style);
          const onUnit = !!opts.unit && !!opts.unitFront?.(bx0, bz0, bx1, bz1);
          const front = onUnit || !!opts.front?.(bx0, bz0, bx1, bz1);
          if (onUnit) { inf = opts.unit.info; h = opts.unit.h; } else if (front) inf.glb = true;
          if (a === (alongX ? x0 : z0)) firsts[r] = { w, rd0, rd1, h, inf, front };
          if (a + w >= end - 0.01) lasts[r] = { w, rd0, rd1, h, inf, front };
          put(bx0, bz0, bx1, bz1, h, inf, onUnit);
          a += w;
        }
      }
      // A building across the gap between the rows, at either end, where
      // both rows' end buildings are on the front.
      const ends = [[firsts, alongX ? x0 : z0, 1], [lasts, alongX ? x1 : z1, -1]];
      for (const [[f0, f1], a0, dir] of ends) {
        if (!opts.close || !f0?.front || !f1?.front) continue;
        const w = Math.min(f0.w, f1.w), aa = Math.min(a0, a0 + dir * w), ab = Math.max(a0, a0 + dir * w);
        const unitEnd = !!opts.unit && f0.inf === opts.unit.info && f1.inf === opts.unit.info;
        const inf = unitEnd ? opts.unit.info : { ...f0.inf, uOff: (f0.inf.uOff * 7.3) % 40 };
        if (alongX) put(aa, f0.rd1, ab, f1.rd0, unitEnd ? opts.unit.h : f0.h, inf, unitEnd);
        else put(f0.rd1, aa, f1.rd0, ab, unitEnd ? opts.unit.h : f0.h, inf, unitEnd);
      }
    };
    // East and west strips north of Bellecour.
    const allZ = [...crossZ.map((z) => [z - 6, z + 6]), [this.ring.z0, c.z0]].sort((a, b) => a[0] - b[0]);
    let zPrev = NORTH_ROAD[1];
    const zSpans = [];
    for (const [za, zb] of allZ) { if (za > zPrev) zSpans.push([zPrev, za]); zPrev = Math.max(zPrev, zb); }
    zSpans.push([zPrev, c.z1]);
    for (const [za, zb] of zSpans) {
      blockFill(this.ring.x1, za, QUAI_IN, zb);
      blockFill(-QUAI_IN, za, this.ring.x0, zb);
    }
    // North strip between the ring roads.
    const xs = [this.ring.x0 + 14, ...crossXNorth.flatMap((x) => [x - 6, x + 6]), this.ring.x1 - 14];
    for (let i = 0; i + 1 < xs.length; i += 2) blockFill(xs[i], NORTH_ROAD[1], xs[i + 1], this.ring.z0);
    // Bellecour district. The east and west sides of the square are each one
    // monumental front: ten buildings put up as one unit after 1800, on
    // Robert de Cotte's design, about 150 m long with five courtyards
    // behind. One stone, one cornice line (the survey puts the eaves about
    // 21 m up, the ridges 3 to 4 m higher), one roof, the bays running on
    // from one building to the next. Ordinary blocks behind.
    const bell = { style: 2, height: 21, minW: 14, maxW: 18 };
    const unit = (uOff) => ({ info: { style: 2, tint: BELLECOUR_STONE, roof: ROOF_TINTS[1], uOff, glb: true }, h: 21.2, depth: 17 });
    const east = unit(11.3), west = unit(27.9);
    const rz1 = this.ring.z1;
    // The streets whose real shops the game puts up (bellecourFronts.js):
    // the south side of the square, rue de la Barre to the Rhône, and the
    // first block of rue Boissac, Victor-Hugo and la Charité.
    const rect = (x0, x1, z0, z1) => ({ x0, x1, z0, z1 });
    const block = (r) => rect(r[0], r[1], SOUTH_ST[1], SOUTH_ROAD[0]);
    const STREETS = [rect(-QUAI_IN, EAST_ST[1], SOUTH_ST[0], SOUTH_ST[1]), rect(EAST_ST[1], QUAI_IN, BARRE[0], BARRE[1]), block(COMTE), block(HUGO), block(CHARITE)];
    // A building faces one when a point 4.5 m out from one of its sides
    // (past the 3.5 m pavement) stands in it.
    const onStreet = (x0, z0, x1, z1) => {
      const xs = [x0 + 0.5, (x0 + x1) / 2, x1 - 0.5], zs = [z0 + 0.5, (z0 + z1) / 2, z1 - 0.5];
      const pts = [...xs.flatMap((x) => [[x, z0 - 4.5], [x, z1 + 4.5]]), ...zs.flatMap((z) => [[x0 - 4.5, z], [x1 + 4.5, z]])];
      return pts.some(([x, z]) => STREETS.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1));
    };
    const eastFront = (x0) => x0 < EAST_ST[1] + EAST_WALK + 0.1;
    blockFill(EAST_ST[1] + EAST_WALK - 3.5, rz1, c.x1, BARRE[0], { ...bell, unit: east, close: true, unitFront: eastFront, front: onStreet });
    blockFill(EAST_ST[1] + EAST_WALK - 3.5, BARRE[1], c.x1, SOUTH_ST[0], { ...bell, unit: east, close: true, unitFront: eastFront, front: onStreet });
    blockFill(this.ring.x1, rz1, QUAI_IN, BARRE[0], { front: onStreet, close: true });
    blockFill(this.ring.x1, BARRE[1], QUAI_IN, SOUTH_ST[0], { front: onStreet, close: true });
    const westFront = (x0, z0, x1) => x1 > WEST_ST[0] - 3.6;
    blockFill(-QUAI_IN, rz1, WEST_ST[0], BARRE[0], { ...bell, alongX: false, unit: west, unitFront: westFront });
    blockFill(-QUAI_IN, BARRE[1], WEST_ST[0], SOUTH_ST[0], { ...bell, alongX: false, unit: west, unitFront: westFront });
    // South of the square, between rue Boissac (the game's first street
    // west of Victor-Hugo), Victor-Hugo and la Charité: buildings of their own.
    const southXs = [[-QUAI_IN, COMTE[0]], [COMTE[1], HUGO[0]], [HUGO[1], CHARITE[0]], [CHARITE[1], c.x1], [this.ring.x1, QUAI_IN]];
    for (const [xa, xb] of southXs) blockFill(xa, SOUTH_ST[1], xb, SOUTH_ROAD[0], { style: rng() < 0.5 ? 2 : undefined, front: onStreet, close: true });
    // Outer frame of tall buildings (north and south edges).
    for (let x = -QUAI_OUT; x < QUAI_OUT; x += 22) {
      const w = Math.min(22, QUAI_OUT - x);
      const h1 = rng.range(18, 30), h2 = rng.range(18, 30);
      batch.addBox(x, WORLD.minZ - 12, x + w, NORTH_ROAD[0] - 3, h1, info());
      batch.addBox(x, SOUTH_ROAD[1] + 3, x + w, WORLD.maxZ + 12, h2, info());
    }
    g.fillRect(WORLD.minX, WORLD.minZ, WORLD.maxX, NORTH_ROAD[0] - 3, T.BUILD, (t) => t !== T.WATER && t !== T.OBST);
    g.fillRect(WORLD.minX, SOUTH_ROAD[1] + 3, WORLD.maxX, WORLD.maxZ, T.BUILD, (t) => t !== T.WATER && t !== T.OBST);
    // Place Bellecour.
    g.fillRect(P.x0, P.z0, P.x1, P.z1, T.PLAZA);
    // Rue Victor-Hugo is pedestrian: paved, not a road.
    g.fillRect(HUGO[0], SOUTH_ST[1], HUGO[1], SOUTH_ROAD[0], T.OPEN, (t) => t === T.ROAD);
  }

  // One roof over each run of a monumental front: the unit blocks standing
  // end to end, merged.
  unitRoofs() {
    const runs = this.blocks.filter((b) => b.unit).map((b) => ({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1, h: b.h, members: [b], info: { ...b.info, style: 0 } }));
    const near = (a, b) => Math.abs(a - b) < 0.01;
    for (let merged = true; merged;) {
      merged = false;
      for (let i = 0; i < runs.length && !merged; i++) {
        for (let j = i + 1; j < runs.length && !merged; j++) {
          const a = runs[i], b = runs[j];
          const inZ = near(a.x0, b.x0) && near(a.x1, b.x1) && (near(a.z1, b.z0) || near(b.z1, a.z0));
          const inX = near(a.z0, b.z0) && near(a.z1, b.z1) && (near(a.x1, b.x0) || near(b.x1, a.x0));
          if (!inZ && !inX) continue;
          a.x0 = Math.min(a.x0, b.x0); a.z0 = Math.min(a.z0, b.z0); a.x1 = Math.max(a.x1, b.x1); a.z1 = Math.max(a.z1, b.z1);
          a.members.push(...b.members);
          runs.splice(j, 1);
          merged = true;
        }
      }
    }
    return runs;
  }

  rasterRoads(roads) {
    const g = this.grid;
    const geo = roads.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index;
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) {
        v[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(roads.matrixWorld);
      }
      g.fillTriangle(v[0].x, v[0].z, v[1].x, v[1].z, v[2].x, v[2].z, T.ROAD);
    }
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
          if (t.n.y > 0.35) g.fillTriangle(t.tri[0].x, t.tri[0].z, t.tri[1].x, t.tri[1].z, t.tri[2].x, t.tri[2].z, T.BUILD);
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
        const inf = near ? infoNear : info;
        batch.addTriangle(tri, nn.clone(), inf);
        const we = wallEdge(tri, nn);
        if (we && we.bottom) this.glbBottoms.push({ ...we.bottom, info: inf });
        if (we && we.top) this.glbTops.push({ ...we.top, info: inf });
      };
      for (const t of tris) {
        if (t.n.y > 0.35) {
          g.fillTriangle(t.tri[0].x, t.tri[0].z, t.tri[1].x, t.tri[1].z, t.tri[2].x, t.tri[2].z, T.BUILD);
          add(pans ? t.tri.map((v) => new THREE.Vector3(v.x, cap, v.z)) : t.tri, t.n, baked);
          continue;
        }
        const near = baked && Math.abs(t.n.y) <= 0.35 && !!bakedWall(m.name, t.tri, t.n);
        if (t.h != null && t.h < maxY - 0.01) {
          const piece = clipPoly(t.tri, t.h, true);
          for (let k = 1; k + 1 < piece.length; k++) add([piece[0], piece[k], piece[k + 1]], t.n, near);
        } else add(t.tri, t.n, near);
      }
      if (pans) {
        // Zinc where the roof is a mansard (steep pans), else the tiles of Lyon.
        const steep = pans.some((p) => Math.hypot(p.a, p.b) > 0.8);
        const tint = steep ? [0.62, 0.64, 0.66] : ROOF_TINTS[1 + (Math.floor(info.uOff * 3) % 2)];
        const specs = emitRoofs(batch, pans, infoNear, tint);
        this.roofPans += pans.length;
        this.roofBuildings.push({ pans, walls, info: infoNear, tint, specs, cap });
        maxY = Math.max(cap, ...pans.map((p) => p.f));
      }
      this.buildingHeights.push(maxY);
    }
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
    const all = this.roofBuildings.flatMap((b) => b.pans);
    this.roofStacks = [];
    this.blindWalls = [];
    this.dormers = 0;
    for (const b of this.roofBuildings) {
      const ctx = { roofAt: (x, z) => roofHeightAt(all, x, z), own: (x, z) => roofHeightAt(b.pans, x, z) > -Infinity, built };
      const nb = this.blindWalls.length, ns = this.roofStacks.length;
      emitSurveyWalls(batch, b.specs, b.info, b.walls, b.cap, ctx, this.blindWalls, wallTint(b.info));
      this.dormers += emitDormers(batch, b.pans, b.info, b.tint, wallTint(b.info), street);
      findStacks(b.pans, b.walls, b.info, built, this.roofStacks);
      // (on a photographed block, they too give way to it further out)
      if (b.info.near) for (const o of [...this.blindWalls.slice(nb), ...this.roofStacks.slice(ns)]) o.near = b.info.near;
    }
  }

  // Straight runs of street wall for the window relief: the four sides of
  // each procedural block, and the IGN walls of the slice chained end to
  // start along the same line (one building, one texture).
  reliefWalls() {
    const walls = [];
    for (const b of this.blocks) {
      const tint = wallTint(b.info), seg = (l) => [{ s0: 0, s1: l, top: b.h }];
      // (on the square's photographed fronts the reliefs give way to the
      // pictures further out: sliceBlocks.js)
      const inf = (nx, nz, plane, a0, a1) => {
        const near = frontNear(nx, nz, plane, a0, a1);
        return near ? { ...b.info, near } : b.info;
      };
      walls.push(
        { x0: b.x0, z0: b.z1, nx: 0, nz: 1, segs: seg(b.x1 - b.x0), info: inf(0, 1, b.z1, b.x0, b.x1), tint },
        { x0: b.x1, z0: b.z0, nx: 0, nz: -1, segs: seg(b.x1 - b.x0), info: inf(0, -1, b.z0, b.x0, b.x1), tint },
        { x0: b.x1, z0: b.z1, nx: 1, nz: 0, segs: seg(b.z1 - b.z0), info: inf(1, 0, b.x1, b.z0, b.z1), tint },
        { x0: b.x0, z0: b.z0, nx: -1, nz: 0, segs: seg(b.z1 - b.z0), info: inf(-1, 0, b.x0, b.z0, b.z1), tint },
      );
    }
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
    // The IGN road polygons are narrow carriageway axes: widen them across the
    // street space of the slice, keeping a 3 m sidewalk along the facades.
    const db = g.distanceField((t) => t === T.BUILD || t === T.WATER);
    const c = this.core;
    for (let pass = 0; pass < 6; pass++) {
      const grow = [];
      for (let iz = g.iz(c.z0); iz < g.iz(c.z1); iz++) {
        for (let ix = g.ix(c.x0); ix < g.ix(c.x1); ix++) {
          const i = iz * g.w + ix;
          if (g.cells[i] !== T.OPEN || db[i] < 3.2) continue;
          if (g.cells[i - 1] === T.ROAD || g.cells[i + 1] === T.ROAD || g.cells[i - g.w] === T.ROAD || g.cells[i + g.w] === T.ROAD) grow.push(i);
        }
      }
      for (const i of grow) g.cells[i] = T.ROAD;
    }
    this.realSliceGround();
    // Close the world's outer border.
    g.fillRect(WORLD.minX, WORLD.minZ, WORLD.maxX, WORLD.minZ + 1, T.BUILD);
    g.fillRect(WORLD.minX, WORLD.maxZ - 1, WORLD.maxX, WORLD.maxZ, T.BUILD);
    g.computeFields();
    this.distRoad = g.distanceField((t) => t === T.ROAD, 40);
  }

  // The real ground of the slice (the Métropole's road survey,
  // sliceStreet.json) in place of the widened IGN axes: the carriageways
  // with their bus and cycle lanes, the pavements and the pedestrian
  // streets (rue de la République), the beds; the buildings stay the IGN
  // ones (where the survey has a building the slice lacks, the ground stays
  // as it was, a road turned to pavement).
  realSliceGround() {
    const g = this.grid, G = sliceStreet.ground, c = this.core;
    const z1 = Math.min(c.z1, SLICE_BAND);
    this.sliceZone = { x0: c.x0, x1: c.x1, z0: c.z0, z1 };
    const KIND = { r: T.ROAD, w: T.OPEN, g: T.GRASS };
    G.rows.forEach((row, j) => {
      const z = G.z0 + j + 0.5;
      if (z < c.z0 || z > z1) return;
      const iz = g.iz(z);
      let x = G.x0 + 0.5;
      for (const [, code, n] of row.matchAll(/([a-z])(\d+)/g)) {
        for (let k = 0; k < +n; k++, x++) {
          if (x < c.x0 || x > c.x1) continue;
          const i = iz * g.w + g.ix(x), t = g.cells[i];
          if (t === T.BUILD || t === T.WATER || t === T.OBST) continue;
          g.cells[i] = KIND[code] ?? (t === T.ROAD ? T.OPEN : t);
        }
      }
    });
    // The trees of the parking lanes stand on a kerb build-out.
    for (const t of sliceStreet.trees) if (this.inSlice(t.x, t.z) && g.type(t.x, t.z) === T.ROAD) g.fillCircle(t.x, t.z, 1.3, T.OPEN, (q) => q === T.ROAD);
    // The real crossings without lights, for the road markings.
    this.sliceCrossings = (osmSliceStreet.crossings || []).filter((c) => this.inSlice(c.a[0], c.a[1]) && this.inSlice(c.b[0], c.b[1]));
    // The Jacobins' basin: no one walks or drives through it.
    if (this.inSlice(JACOBINS.x, JACOBINS.z)) g.fillCircle(JACOBINS.x, JACOBINS.z, BASIN_R + 0.1, T.OBST);
    // The metro's stair wells (metroWells.js): their boxes taken, their
    // openings cut out of the ground (buildGround).
    this.metroWells = (sliceStreet.metro || []).filter((w) => this.inSlice(w.x, w.z)).map(wellPlan);
    for (const p of this.metroWells) reserveWell(g, p);
    this.groundHoles = this.metroWells.map(wellHole);
  }

  buildJacobins() {
    if (!this.inSlice(JACOBINS.x, JACOBINS.z)) return;
    const f = buildJacobins(JACOBINS.x, JACOBINS.z, JACOBINS.ry);
    this.scene.add(f.group);
    this.jacobins = f;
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
    for (const it of [...sliceStreet.street, ...osmSliceStreet.street]) {
      if (!this.inSlice(it.x, it.z) || it.k === 'board') continue; // (boards: planSliceKit)
      if (it.k === 'camera') {
        const w = it.y ? this.wallAt(it.x, it.z, 2.5) : null;
        if (w) { out.push({ kind: 'camera', x: w.x, z: w.z, ry: w.ry, c: it.c || 1, wallY: Math.max(2.6, Math.min(it.y, w.top - 1)) }); continue; }
        const p = this.footing(it.x, it.z, 1);
        if (p) out.push({ kind: 'camera', x: p.x, z: p.z, ry: 0, c: it.c || 1, lamp: !!it.lamp });
        continue;
      }
      const p = this.footing(it.x, it.z);
      if (!p || clear(p.x, p.z)) continue;
      const f = { kind: it.k, x: p.x, z: p.z };
      if (it.k === 'rack') f.n = Math.max(2, Math.min(6, Math.round((it.c || 6) / 2)));
      if (it.name) f.name = it.name;
      out.push(f);
    }
    const velov = planVelov(this, (s) => s, sliceStreet.velov.filter((s) => this.inSlice(s.x, s.z)),
      (x, z, r) => clear(x, z, r) || out.some((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < (r + 0.6) ** 2));
    this.extraFurniture = (this.extraFurniture || []).concat(out, velov);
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
    for (const e of this.glbBottoms || []) {
      const ex = e.x1 - e.x0, ez = e.z1 - e.z0, l2 = ex * ex + ez * ez;
      if (l2 < 0.25) continue;
      const u = Math.max(0.05, Math.min(0.95, ((x - e.x0) * ex + (z - e.z0) * ez) / l2));
      const px = e.x0 + u * ex, pz = e.z0 + u * ez, d = Math.hypot(x - px, z - pz);
      if (d < r && (!best || d < best.d)) best = { d, x: px + e.nx * 0.02, z: pz + e.nz * 0.02, ry: Math.atan2(e.nx, e.nz), top: e.top - e.y };
    }
    return best;
  }

  // ---- Rendering --------------------------------------------------------
  buildMaterials() {
    const shop = makeShopfront(7, ['bouchon', 'grocery']), shop2 = makeShopfront(1312, ['cafe', 'flowers']);
    this.shopLayouts = [shop.layout, shop2.layout];
    const fa = makeFacade(0, 11);
    const fb = makeFacade(1, 23);
    const fc = makeFacade(2, 37);
    this.facadeWindows = [fa.windows, fb.windows, fc.windows];
    const roof = makeRoof(5);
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
    const plain = makePlinth(4242);
    this.materials = [mk(shop, 0.7), mk(fa), mk(fb), mk(roof, 0.6), mk(fc, 0.8), mk(shop2, 0.7), mk(plain, 0.8)];
    // Dressed shop windows are bright paintings: a softer glow at night.
    this.materials[0].userData.nightK = this.materials[5].userData.nightK = this.materials[6].userData.nightK = 0.6;
    // Rooms behind the upper-floor windows.
    for (const i of [1, 2, 4]) applyWindowRooms(this.materials[i], BAYS, FLOORS);
  }

  buildGround() {
    const g = this.grid;
    const tex = makeGroundTexture(g, T, 3);
    // The street stops at the quai walls: beyond them the rivers run 4 m
    // below, so the plane is cut there (its texture still maps the grid).
    const x0 = Math.max(g.minX, -WALL_IN), x1 = Math.min(g.minX + g.w, WALL_IN);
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
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (x0 - g.minX + uv.getX(i) * (x1 - x0)) / g.w);
      geo.rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, g.minZ + g.h / 2);
    }
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 });
    applyGroundDetail(mat, g, T, [], this.pavingZones);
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

  buildWater() {
    const q = this.quai.outer + 1;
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
    normal.repeat.set(40, 140);
    const mat = new THREE.MeshStandardMaterial({ color: 0x1e3c3a, roughness: 0.07, metalness: 0.05, normalMap: normal });
    mat.normalScale.set(0.5, 0.5);
    patchWaterMaterial(mat);
    this.waterMaterial = mat;
    // The rivers run between the inner and far quai walls, well below the
    // street (the level boats and swimmers live at).
    const wallTex = quaiWallTextures(0.9 - (WATER_Y - 1.5));
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd2c9b6, map: wallTex.map, normalMap: wallTex.normal, roughness: 0.92 });
    const parMat = new THREE.MeshStandardMaterial({ color: 0xcfc4b0, roughness: 0.85 });
    this.waterMeshes = [];
    for (const side of [1, -1]) {
      const geo = new THREE.PlaneGeometry(WALL_OUT - WALL_IN + 2, 2600);
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(side * (WALL_IN + WALL_OUT) / 2, WATER_Y, 0);
      m.receiveShadow = true;
      m.userData.noAO = true;
      this.scene.add(m);
      this.waterMeshes.push(m);
      // Quai wall, facing the water: courses of stone down past the waterline.
      const h = 0.9 - (WATER_Y - 1.5);
      const wg = new THREE.PlaneGeometry(2600, h);
      const uv = wg.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 2600 / 4.8);
      wg.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
      const wall = new THREE.Mesh(wg, wallMat);
      wall.position.set(side * WALL_IN, (0.9 + WATER_Y - 1.5) / 2, 0);
      wall.receiveShadow = true;
      this.scene.add(wall);
      // Parapet with its coping stone.
      const par = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 2600), parMat);
      par.position.set(side * (q - 0.5), 0.45, 0);
      par.castShadow = true;
      par.receiveShadow = true;
      this.scene.add(par);
      const cop = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.12, 2600), parMat);
      cop.position.set(side * (q - 0.5), 0.94, 0);
      cop.receiveShadow = true;
      this.scene.add(cop);
    }
    this.river = buildRiverScene(this);
  }

  // Far banks: Guillotière to the east, Vieux Lyon and the Fourvière hill to the west.
  buildBackdrop() {
    const batch = new BuildingBatch();
    const out = buildBackdrop(this, batch);
    const mesh = batch.build(this.materials);
    mesh.castShadow = false;
    this.scene.add(mesh);
    this.backdrop = out;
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
    // (Not on the east pavement of Bellecour: its real plane trees and
    // lamps, bellecour.js.)
    const D = this.district, walk = (x, z) => D && x > D.EAST_ST[1] && x < D.EAST_ST[1] + D.EAST_WALK + 1 && z > this.ring.z1 && z < D.SOUTH_ST[1];
    // The slice's own (sliceStreet.json, osmSliceStreet.json): the trees of
    // the Métropole's inventory on the trunks the PCRS survey measured, with
    // their genus, height, crown and grate, the surveyed trunks it does not
    // hold, the empty pits; the standing street lamps of OpenStreetMap.
    const realTrees = [], realLamps = [];
    if (this.sliceZone) {
      for (const t of sliceStreet.trees) {
        const p = this.inSlice(t.x, t.z) && this.footing(t.x, t.z, 1);
        if (p) realTrees.push({ x: p.x, z: p.z, height: t.h || 0, crown: t.c || 0, species: t.g || '', pit: t.gr ? 'grate' : 'soil' });
      }
      this.treePits = sliceStreet.pits.filter((t) => this.inSlice(t.x, t.z) && g.type(t.x, t.z) === T.OPEN).map((t) => ({ x: t.x, z: t.z, pit: 'soil' }));
      for (const l of osmSliceStreet.lamps) {
        const p = this.inSlice(l.x, l.z) && this.footing(l.x, l.z, 1);
        if (p && !realLamps.some((o) => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < 1)) realLamps.push(p);
      }
    }
    const known = realLamps.concat(osmSliceStreet.wallLamps);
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
        else if (d >= 0.9 && d <= 1.1 && db >= 2.2 && rng() < 0.15 && !near(lamps, x, z, 24) && !near(trees, x, z, 3) && !(sl && (lit(x, z, 22) || shade(x, z)))) lamps.push({ x, z });
      }
    }
    this.addTrees(realTrees.concat(trees));
    this.addLamps(realLamps.concat(lamps));
    this.addWallLanterns(osmSliceStreet.wallLamps.filter((l) => this.inSlice(l.x, l.z)));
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
    const trunkBuckets = Array.from({ length: nT * nB }, () => []), folBuckets = Array.from({ length: nF * 2 }, () => []);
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
      const v = (i * 7 + 3) % nF;
      const bark = barkOf(genus);
      trunkBuckets[(v % nT) * nB + bark.bark].push({ t, k, rot, tall, tint: bark.tint });
      const hue = HUES[genus] !== undefined ? HUES[genus] + rng() * 0.03 : t.lime ? 0.2 + rng() * 0.04 : 0.17 + rng() * 0.07;
      const tw = bark.tint || [0.96, 0.94, 0.9], tk = 0.85 + rng() * 0.25;
      folBuckets[v * 2 + (evergreen(t.species) ? 1 : 0)].push({ t, k, rot, tall, color: col.clone().setHSL(hue, 0.25 + rng() * 0.15, 0.66 + rng() * 0.12),
        twig: [tw[0] * tk, tw[1] * tk, tw[2] * tk] });
      g.fillCircle(t.x, t.z, 0.4, T.OBST, (c) => c === T.OPEN || c === T.PLAZA || c === T.GRASS);
      this.trees.push(t);
    });
    trunkBuckets.forEach((b, j) => {
      if (!b.length) return;
      const im = new THREE.InstancedMesh(kit.trunkGeos[Math.floor(j / nB)], kit.trunkMats[j % nB], b.length);
      b.forEach((e, i) => {
        m.compose(p.set(e.t.x, 0, e.t.z), q.setFromEuler(new THREE.Euler(0, e.rot, 0)), s.set(e.k, e.k * e.tall, e.k));
        im.setMatrixAt(i, m);
        if (j % nB) im.setColorAt(i, col.setRGB(...e.tint));
      });
      im.castShadow = im.receiveShadow = true;
      this.scene.add(im);
    });
    // Each crown keeps its leaf colours and its winter twig colours.
    this.treeCrowns = this.treeCrowns || [];
    folBuckets.forEach((b, j) => {
      if (!b.length) return;
      const im = new THREE.InstancedMesh(kit.foliageGeos[j >> 1], kit.foliageMat, b.length);
      const leaves = new Float32Array(b.length * 3), twigs = new Float32Array(b.length * 3);
      b.forEach((e, i) => {
        m.compose(p.set(e.t.x, 0, e.t.z), q.setFromEuler(new THREE.Euler(0, e.rot, 0)), s.set(e.k, e.k * e.tall, e.k));
        im.setMatrixAt(i, m);
        im.setColorAt(i, e.color);
        e.color.toArray(leaves, i * 3);
        twigs.set(e.twig, i * 3);
      });
      im.castShadow = im.receiveShadow = true;
      this.scene.add(im);
      this.treeCrowns.push({ im, ever: j & 1, shape: j >> 1, leaves, twigs });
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
      g.set(g.ix(l.x), g.iz(l.z), T.OBST);
      this.lamps.push(l);
    });
    poles.castShadow = true;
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
    const glass = new THREE.CylinderGeometry(0.2, 0.15, 0.44, 6);
    glass.translate(0, GLASS, ARM - 0.02);
    const ironM = new THREE.InstancedMesh(iron, this.lampPostMat, out.length);
    const glassM = new THREE.InstancedMesh(glass, this.lampHeadMat, out.length);
    const m = new THREE.Matrix4();
    out.forEach((l, i) => {
      m.makeRotationY(l.ry).setPosition(l.x, 0, l.z);
      ironM.setMatrixAt(i, m);
      glassM.setMatrixAt(i, m);
      this.lamps.push({ x: l.x + Math.sin(l.ry) * (ARM - 0.02), z: l.z + Math.cos(l.ry) * (ARM - 0.02), y: GLASS, wall: true });
    });
    ironM.castShadow = true;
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
      woodList.forEach((b, i) => { place(b); wood.setMatrixAt(i, m); legs.setMatrixAt(i, m); });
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
      stoneList.forEach((b, i) => { place(b); st.setMatrixAt(i, m); });
      st.castShadow = st.receiveShadow = true;
      this.scene.add(st);
    }
    this.benches = (this.benches || []).concat(list);
  }

  buildBellecour() {
    const b = buildBellecour(this);
    this.bellecour = b;
    this.animated = (this.animated || []).concat(b.animated);
    // Repaint the ground (lawns changed the grid).
    this.groundMaterial.map.dispose();
    this.groundMaterial.map = makeGroundTexture(this.grid, T, 3);
    this.groundMaterial.userData.detail?.tType.value.dispose();
    this.groundMaterial.userData.detail?.tDist.value.dispose();
    applyGroundDetail(this.groundMaterial, this.grid, T, this.trees, this.pavingZones);
  }

  // Metro lines A and D: Bellecour on the square, Cordeliers and
  // Hôtel de Ville – Louis Pradel up the Presqu'île.
  buildMetro() {
    const g = this.grid;
    const stations = [];
    const b = this.bellecour.metro;
    stations.push({ name: 'Bellecour', lines: 'A · D', entrances: b });
    // Cordeliers: its real stair wells in the slice (metroWells.js) and its
    // TCL lift, the doors to the more open pavement.
    if (this.metroWells?.length) {
      const mw = buildMetroWells(this, this.metroWells);
      this.metroWellsMesh = mw.group;
      for (const lf of (osmSliceStreet.lifts || []).filter((q) => this.inSlice(q.x, q.z))) {
        const room = (a) => [1.6, 2.4, 3.2].filter((d) => g.type(lf.x + Math.sin(a) * d, lf.z + Math.cos(a) * d) === T.OPEN).length;
        const ry = [0, Math.PI / 2, Math.PI, -Math.PI / 2].reduce((b, a) => (room(a) > room(b) ? a : b));
        metroLift(this, lf.x, lf.z, ry);
      }
      stations.push({ name: 'Cordeliers', lines: 'A', entrances: mw.entrances });
    }
    for (const [name, x, z] of [['Cordeliers', 60, -150], ['Hôtel de Ville – Louis Pradel', -20, -370]]) {
      if (name === 'Cordeliers' && this.metroWells?.length) continue;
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
      armurerie: { x: 250, z: 80, name: "L'Arsenal du Rhône", color: '#37474f' },
      boulangerie: { x: -30, z: 150, name: 'Boulangerie du Bon Pain', color: '#8d6e63' },
      peinture: { x: -250, z: -120, name: 'Peinture Express', color: '#1565c0', road: true },
      hopital: { x: 110, z: -350, name: 'Hôpital', color: '#c62828' },
      commissariat: { x: -230, z: 570, name: 'Commissariat', color: '#283593' },
      // The real Pralus shop, 32 rue de Brest (OpenStreetMap node 4824836121).
      // Placed on its own front (exact), the sidewalk there is too narrow for the search.
      pralus: { x: -186.4, z: -13.8, nx: 1, nz: 0, exact: true, name: 'Pralus', color: '#4e2a1a' },
      entrepot: { x: 270, z: -300, name: 'Entrepôt du quai', color: '#5d4037' },
      garage: { x: -260, z: 180, name: 'Garage Gerland', color: '#ef6c00', road: true },
    };
    // Never against a landmark (the Palais de la Bourse is nobody's flat).
    const marks = (this.glbBottoms || []).filter((e) => e.info.landmark);
    const byMark = (x, z) => marks.some((e) => {
      const ex = e.x1 - e.x0, ez = e.z1 - e.z0, l2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - e.x0) * ex + (z - e.z0) * ez) / l2));
      return Math.hypot(x - e.x0 - u * ex, z - e.z0 - u * ez) < 4;
    });
    for (const [id, d] of Object.entries(defs)) {
      const p = d.exact ? { x: d.x, z: d.z } : g.findNearest(d.x, d.z, (t, ix, iz) => {
        if (d.road) return t === T.ROAD && g.distEdge[iz * g.w + ix] >= 1.5 && g.distEdge[iz * g.w + ix] <= 2.6;
        return t === T.OPEN && g.distBuild[iz * g.w + ix] <= 1.5 && g.distBuild[iz * g.w + ix] >= 1 && !byMark(g.cx(ix), g.cz(iz));
      }, 80);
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

  zoneName(x, z) {
    if (x > this.quai.inner - 2) return 'Quai Jules-Courmont';
    if (x < -this.quai.inner + 2) return 'Quai Saint-Antoine';
    const p = this.plaza, d = this.district;
    if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return 'Place Bellecour';
    if (z > d.SOUTH_ST[1] && x > d.HUGO[0] - 3 && x < d.HUGO[1] + 3) return 'Rue Victor-Hugo';
    if (z > d.SOUTH_ST[1] && x > d.CHARITE[0] - 3 && x < d.CHARITE[1] + 3) return 'Rue de la Charité';
    if (z > d.SOUTH_ST[1] && x > d.COMTE[0] - 3 && x < d.COMTE[1] + 3) return 'Rue Boissac';
    if (z > d.BARRE[0] - 3 && z < d.BARRE[1] + 3 && x > p.x1) return 'Rue de la Barre';
    if (z > d.BARRE[0] - 3 && z < d.BARRE[1] + 3 && x < p.x0) return 'Rue Paul Lintier';
    if (z > p.z0 - 16 && z < p.z1 + 16 && x > p.x0 - 16 && x < p.x1 + 16) return 'Place Bellecour';
    if (z > d.SOUTH_ST[1]) return 'Ainay';
    if (Math.abs(x - 10) < 12 && z > this.core.z0 && z < this.core.z1) return 'Rue de la République';
    if (z < this.ring.z0) return 'Vers les Terreaux';
    if (z < -120) return 'Cordeliers';
    if (z < 120) return 'Jacobins';
    return 'Bellecour';
  }

  setNight(n) {
    ROOM_FX.uRoomDay.value = 1 - n;
    for (const m of this.nightMaterials) m.emissiveIntensity = n * (m === this.lampHeadMat ? 6 : m.userData.nightK || 1.1) + (1 - n) * (m.userData.dayGlow || 0);
  }
}
