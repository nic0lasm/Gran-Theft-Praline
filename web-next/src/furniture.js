// Street furniture at its real positions: the Métropole de Lyon inventory
// (mobilier.json: litter bins, bike hoops, Vélo'v stations, bus shelters and
// advertising panels, toilets, drinking fountains, glass silos) and
// OpenStreetMap (osm.json: benches, street lamps, traffic lights, bollards,
// Morris columns). The models are the ones of the first web game
// (web/src/world/streetFurniture.js, the Bellecour candelabra), fed with
// real data only: no procedural filling. Lamps of the streets and the bus
// shelters are new here. Everything stands on the ground raster.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Grid, T } from '../../web/src/world/grid.js';
import { buildStreetFurniture } from '../../web/src/world/streetFurniture.js';
import { lampGeometries } from '../../web/src/world/bellecour.js';
import { benchGeometries, benchMaterials } from './bench.js';

import mobilierUrl from '../../assets/geo/lyon-reel/bellecour/mobilier.json?url';
import osmUrl from '../../assets/geo/lyon-reel/bellecour/osm.json?url';

// Surface codes of sol.png (sol.json) seen as the old game's grid types.
const ROAD = new Set([1, 9, 10, 16, 17]);
const TYPE = (c) => (c === 3 ? T.BUILD : c === 4 ? T.WATER : ROAD.has(c) ? T.ROAD : c === 5 || c === 13 ? T.GRASS : T.OPEN);

// Two-pass chamfer distance (metres) to the cells where seed(i) holds.
function chamfer(w, h, seed) {
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = seed(i) ? 0 : 1e6;
  const D = Math.SQRT2;
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    const i = z * w + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (z > 0) {
      v = Math.min(v, d[i - w] + 1);
      if (x > 0) v = Math.min(v, d[i - w - 1] + D);
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + D);
    }
    d[i] = v;
  }
  for (let z = h - 1; z >= 0; z--) for (let x = w - 1; x >= 0; x--) {
    const i = z * w + x;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
    if (z < h - 1) {
      v = Math.min(v, d[i + w] + 1);
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + D);
      if (x > 0) v = Math.min(v, d[i + w - 1] + D);
    }
    d[i] = v;
  }
  return d;
}

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const part = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz);
  g.translate(x, y, z);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return g;
};
const merge = (parts) => mergeGeometries(parts);

export async function createFurniture(gfx, city, street, facades) {
  const [mob, osm] = await Promise.all([fetch(mobilierUrl).then((r) => r.json()), fetch(osmUrl).then((r) => r.json())]);
  const { codes, meta } = street;
  const { x0, z0, nx, nz } = meta;

  // The old game's world, as much of it as the furniture builder reads.
  const grid = new Grid(x0, z0, nx, nz);
  for (let i = 0; i < codes.length; i++) grid.cells[i] = TYPE(codes[i]);
  grid.distBuild = chamfer(nx, nz, (i) => grid.cells[i] === T.BUILD);
  const distRoad = chamfer(nx, nz, (i) => grid.cells[i] === T.ROAD);
  const group = new THREE.Group();
  group.name = 'mobilier';
  const o = osm.objets || {};
  const pts = (list, extra) => (list || []).map((it) => ({ x: it.x, z: it.z, ry: it.ry, ...(extra ? extra(it) : {}) }));
  const mupi = mob.abris_et_mupi.filter((a) => a.famillemobilier.startsWith('MU'));
  const shelters = mob.abris_et_mupi.filter((a) => !a.famillemobilier.startsWith('MU'));
  const signals = (osm.feux || []).flatMap((f) => f.feux || []);
  const world = {
    grid,
    distRoad,
    scene: group,
    lamps: [],
    trees: [],
    pois: {},
    traboules: [],
    blocks: [],
    shopLayouts: [],
    nightMaterials: [],
    // Headings from the data (towards the nearest carriageway, the lights
    // towards their traffic), else from the road distance field.
    realFurniture: {
      bins: pts(mob.corbeilles),
      bikeRacks: pts(mob.arceaux_velo, (a) => ({ capacity: a.capacite })),
      velov: pts(mob.velov, (v) => ({ capacity: v.nbbornettes })),
      mupi: pts(mupi),
      morris: pts(o.colonnes_morris),
      silos: pts(mob.silos_verre),
      benches: [], // our own model below
      bollards: pts(o.potelets),
      toilets: pts(mob.toilettes),
      fountains: pts(mob.fontaines_eau_potable),
      signals: signals.map((s) => ({ x: s.x, z: s.z, ry: s.ry })),
      signs: [],
      meters: [],
    },
  };
  const kit = buildStreetFurniture(world);
  // Vélo'v terminals are grey kiosks in Lyon, not the old game's blue slab.
  for (const m of kit.meshes) if (m.material.color?.getHex() === 0x1e4fa0) { m.material.color.setHex(0x41464b); m.material.metalness = 0.4; }

  const faceRoad = (x, z) => {
    const ix = grid.ix(x), iz = grid.iz(z);
    if (ix < 1 || iz < 1 || ix >= nx - 1 || iz >= nz - 1) return 0;
    const i = iz * nx + ix;
    const gx = distRoad[i + 1] - distRoad[i - 1], gz = distRoad[i + nx] - distRoad[i - nx];
    return Math.hypot(gx, gz) < 0.1 ? 0 : Math.atan2(-gx, -gz);
  };
  const instanced = (geo, mat, list) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => im.setMatrixAt(i, _m.compose(_p.set(it.x, 0, it.z), _q.setFromAxisAngle(_s.set(0, 1, 0), it.ry || 0), _s.setScalar(1))));
    im.castShadow = im.receiveShadow = true;
    group.add(im);
    return im;
  };

  // Benches at their OpenStreetMap positions, our own model (bench.js).
  {
    const g = benchGeometries(), m = benchMaterials(import.meta.env.BASE_URL);
    // OSM direction: the bearing the sitter faces; two bearings make a
    // double bench, back to back.
    const all = (o.bancs || []).flatMap((b) => {
      const stone = b.backrest !== 'yes' && !/wood/.test(b.material || '');
      const dirs = String(b.direction ?? '').split(';').map(Number).filter(Number.isFinite);
      if (!dirs.length) return [{ x: b.x, z: b.z, ry: Number.isFinite(b.ry) ? b.ry : faceRoad(b.x, b.z), stone }];
      if (stone) return [{ x: b.x, z: b.z, ry: Math.PI - THREE.MathUtils.degToRad(dirs[0]), stone }];
      return dirs.map((d) => {
        const ry = Math.PI - THREE.MathUtils.degToRad(d);
        const off = dirs.length > 1 ? 0.32 : 0;
        return { x: b.x + Math.sin(ry) * off, z: b.z + Math.cos(ry) * off, ry, stone };
      });
    });
    const wooden = all.filter((b) => !b.stone);
    instanced(g.wood, m.wood, wooden);
    instanced(g.iron, m.iron, wooden);
    instanced(g.stone, m.stone, all.filter((b) => b.stone));
  }

  // Street lamps. Lyon's Presqu'île has three families: the cast-iron
  // candelabra of the squares and quays, straight masts with a flat lantern,
  // and bent masts reaching over the carriageway.
  const lampList = (o.lampadaires || []).filter((l) => !/wall/.test(l.support || ''));
  const kind = (l) => (l.lamp_mount === 'straight_mast' ? 'mast' : /bent/.test(l.lamp_mount || '') ? 'bent' : 'candelabra');
  const lamps = { candelabra: [], mast: [], bent: [] };
  for (const l of lampList) lamps[kind(l)].push({ x: l.x, z: l.z, ry: Number.isFinite(l.ry) ? l.ry : faceRoad(l.x, l.z) });
  const lampPaint = new THREE.MeshStandardMaterial({ color: 0x2a2f2c, roughness: 0.5, metalness: 0.6 });
  const lampGlass = new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffc46b, emissiveIntensity: 0.05, roughness: 0.2 });
  const cand = lampGeometries();
  instanced(cand.post, new THREE.MeshStandardMaterial({ color: 0x1f3229, roughness: 0.5, metalness: 0.5 }), lamps.candelabra);
  instanced(cand.glass, lampGlass, lamps.candelabra);
  const mast = merge([
    part(new THREE.CylinderGeometry(0.07, 0.11, 7, 10), 0, 3.5, 0),
    part(new THREE.CylinderGeometry(0.13, 0.13, 0.5, 10), 0, 0.25, 0),
    part(new THREE.BoxGeometry(0.34, 0.1, 0.62), 0, 7.02, 0.18),
  ]);
  instanced(mast, lampPaint, lamps.mast);
  instanced(part(new THREE.BoxGeometry(0.28, 0.03, 0.54), 0, 6.955, 0.18), lampGlass, lamps.mast);
  // Bent mast: up, then a curve towards the road (+z), the lantern at its end.
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 5.6, 0), new THREE.Vector3(0, 7.2, 0.25), new THREE.Vector3(0, 7.7, 1.1), new THREE.Vector3(0, 7.6, 1.9)]);
  const bent = merge([
    part(new THREE.CylinderGeometry(0.075, 0.12, 5.6, 10), 0, 2.8, 0),
    part(new THREE.TubeGeometry(curve, 12, 0.065, 8), 0, 0, 0),
    part(new THREE.CylinderGeometry(0.26, 0.16, 0.22, 12), 0, 7.5, 1.95),
  ]);
  instanced(bent, lampPaint, lamps.bent);
  instanced(part(new THREE.CircleGeometry(0.2, 12), 0, 7.385, 1.95, Math.PI / 2), lampGlass, lamps.bent);

  // Bus shelters (abris publicitaires): glass back and sides under a flat
  // roof, the advertising panel at one end, open towards the road (+z).
  const sh = shelters.map((a) => ({ x: a.x, z: a.z, ry: faceRoad(a.x, a.z) }));
  const shelterFrame = merge([
    ...[-2, 2].flatMap((x) => [part(new THREE.BoxGeometry(0.08, 2.4, 0.08), x, 1.2, -0.65), part(new THREE.BoxGeometry(0.08, 2.4, 0.08), x, 1.2, 0.55)]),
    part(new THREE.BoxGeometry(4.3, 0.12, 1.6), 0, 2.46, -0.05),
    part(new THREE.BoxGeometry(1.3, 2.0, 0.2), 2.0, 1.2, -0.05, 0, Math.PI / 2),
    part(new THREE.BoxGeometry(2.6, 0.05, 0.35), -0.4, 0.45, -0.45),
  ]);
  instanced(shelterFrame, new THREE.MeshStandardMaterial({ color: 0x3c4246, roughness: 0.45, metalness: 0.6 }), sh);
  const glass = new THREE.MeshStandardMaterial({ color: 0xcfe0e6, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false });
  const shelterGlass = merge([part(new THREE.PlaneGeometry(4, 2.1), 0, 1.25, -0.65), part(new THREE.PlaneGeometry(1.15, 2.1), -2, 1.25, -0.05, 0, Math.PI / 2)]);
  const gm = instanced(shelterGlass, glass, sh);
  if (gm) gm.castShadow = false;
  const adFace = new THREE.MeshStandardMaterial({ color: 0xf4efe6, emissive: 0xfff6e8, emissiveIntensity: 0.35, roughness: 0.2 });
  instanced(merge([part(new THREE.PlaneGeometry(1.15, 1.75), 2.105, 1.25, -0.05, 0, Math.PI / 2), part(new THREE.PlaneGeometry(1.15, 1.75), 1.895, 1.25, -0.05, 0, -Math.PI / 2)]), adFace, sh);

  // Café terraces: in front of the cafés, bars and restaurants that have the
  // sidewalk for it, round bistro tables with two chairs, some parasols.
  const TERRACE = new Set(['cafe', 'bar', 'pub', 'restaurant', 'ice_cream', 'fast_food', 'bakery', 'pastry']);
  const walk = (x, z) => {
    const c = codes[Math.floor(z - z0) * nx + Math.floor(x - x0)];
    return c === 2 || c === 7 || c === 12 || c === 14;
  };
  const tables = [], chairs = [], parasols = [];
  let rngT = 7;
  const rnd = () => ((rngT = (rngT * 16807) % 2147483647) / 2147483647);
  const seen = new Set();
  for (const sg of facades?.list || []) {
    for (const b of sg.bays) {
      const sh = b.shop;
      if (!sh || !TERRACE.has(sh.type) || seen.has(sh)) continue;
      seen.add(sh);
      if (rnd() > 0.8) continue; // not every one puts its tables out
      const s0 = Math.min(...sh.bays.map((q) => q.s0)), s1 = Math.max(...sh.bays.map((q) => q.s1));
      const n = Math.max(1, Math.floor((s1 - s0) / 2.2));
      const rows = walk(sg.ax + sg.dx * (s0 + s1) / 2 + sg.nx * 5.2, sg.az + sg.dz * (s0 + s1) / 2 + sg.nz * 5.2) ? 2 : 1;
      const color = [0xf2e6cf, 0x8b1d1d, 0x2f4a35, 0xe8e0d0][Math.floor(rnd() * 4)];
      const shade = rnd() < 0.5;
      for (let r = 0; r < rows; r++) {
        for (let k = 0; k < n; k++) {
          const q = s0 + ((k + 0.5) * (s1 - s0)) / n, d = 2.2 + r * 1.8 + rnd() * 0.3;
          const x = sg.ax + sg.dx * q + sg.nx * d, z = sg.az + sg.dz * q + sg.nz * d;
          // On the sidewalk, and 1.5 m clear of the carriageway.
          if (!walk(x, z) || !walk(x + sg.nx * 1.5, z + sg.nz * 1.5)) continue;
          tables.push({ x, z, ry: rnd() * 6.28 });
          for (const sd of [1, -1]) chairs.push({ x: x + sg.dx * 0.55 * sd, z: z + sg.dz * 0.55 * sd, ry: Math.atan2(-sg.dx * sd, -sg.dz * sd) + (rnd() - 0.5) * 0.5 }); // facing the table
          if (shade && k % 2 === 0) parasols.push({ x, z, ry: 0, color });
        }
      }
    }
  }
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.5 });
  instanced(merge([part(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 18), 0, 0.73, 0), part(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6), 0, 0.37, 0), part(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 12), 0, 0.015, 0)]), new THREE.MeshStandardMaterial({ color: 0x9a9690, roughness: 0.35, metalness: 0.6 }), tables);
  const legs = [[-0.18, 0.18], [0.18, 0.18], [-0.18, -0.18], [0.18, -0.18]].map(([lx, lz]) => part(new THREE.CylinderGeometry(0.015, 0.015, 0.46, 5), lx, 0.23, lz));
  instanced(merge([part(new THREE.BoxGeometry(0.42, 0.04, 0.42), 0, 0.46, 0), part(new THREE.BoxGeometry(0.42, 0.42, 0.04), 0, 0.7, -0.2), part(new THREE.BoxGeometry(0.46, 0.05, 0.05), 0, 0.92, -0.21), ...legs]), new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: 0.7 }), chairs);
  instanced(merge([part(new THREE.CylinderGeometry(0.025, 0.025, 2.3, 6), 0, 1.15, 0)]), white, parasols);
  const canopy = instanced(merge([part(new THREE.ConeGeometry(1.35, 0.45, 8, 1, true), 0, 2.35, 0), part(new THREE.CylinderGeometry(1.35, 1.35, 0.14, 8, 1, true), 0, 2.06, 0)]), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }), parasols);
  if (canopy) { parasols.forEach((pa, i) => canopy.setColorAt(i, new THREE.Color(pa.color))); canopy.instanceColor.needsUpdate = true; }

  // Everything on the ground: the builders put their items at y = 0.
  let count = 0;
  group.traverse((m) => {
    if (!m.isInstancedMesh) return;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, _m);
      _m.decompose(_p, _q, _s);
      if (_s.x === 0) continue;
      _p.y += city.heightAt(_p.x, _p.z);
      m.setMatrixAt(i, _m.compose(_p, _q, _s));
      count++;
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  });
  gfx.scene.add(group);

  return {
    group,
    count,
    counts: { ...kit.counts, lamps: lampList.length, shelters: sh.length, terraces: seen.size, tables: tables.length },
    update: (t) => kit.update(t),
  };
}
