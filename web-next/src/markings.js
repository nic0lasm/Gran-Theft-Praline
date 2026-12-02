// Road markings painted on our ground: pedestrian crossings (OpenStreetMap
// crossings, osm.json), lane lines along the Métropole's road sections
// (voirie.json: lanes, one-way or not, carriageway width), the separating
// line of the bus lanes and the stop lines at the traffic lights. Only on
// carriageway cells of the surface raster, so nothing spills on sidewalks
// or squares. One merged mesh.

import * as THREE from 'three';
import { float, mix, positionWorld, mx_noise_float, vec3 } from 'three/tsl';

import voirieUrl from '../../assets/geo/lyon-reel/bellecour/voirie.json?url';
import osmUrl from '../../assets/geo/lyon-reel/bellecour/osm.json?url';

const ROAD = new Set([1, 8, 9, 16, 17]);
const LIFT = 0.05; // above the ground mesh (laid at +0.02 on a 2 m grid)

export async function createMarkings(gfx, city, street) {
  const [voirie, osm] = await Promise.all([fetch(voirieUrl).then((r) => r.json()), fetch(osmUrl).then((r) => r.json())]);
  const { codes, meta } = street;
  const code = (x, z) => {
    const i = Math.floor(x - meta.x0), j = Math.floor(z - meta.z0);
    return i < 0 || j < 0 || i >= meta.nx || j >= meta.nz ? 0 : codes[j * meta.nx + i];
  };
  const onRoad = (x, z) => ROAD.has(code(x, z));

  const pos = [];
  // A painted rectangle: centre (x, z), direction (dx, dz) of its length l,
  // width w; split along its length so it follows the ground.
  const rect = (x, z, dx, dz, l, w) => {
    const px = -dz * w / 2, pz = dx * w / 2;
    const n = Math.max(1, Math.ceil(l / 2));
    for (let k = 0; k < n; k++) {
      const a = -l / 2 + (l * k) / n, b = -l / 2 + (l * (k + 1)) / n;
      const c = [
        [x + dx * a - px, z + dz * a - pz], [x + dx * a + px, z + dz * a + pz],
        [x + dx * b + px, z + dz * b + pz], [x + dx * b - px, z + dz * b - pz],
      ].map(([u, v]) => [u, city.heightAt(u, v) + LIFT, v]);
      pos.push(...c[0], ...c[1], ...c[2], ...c[0], ...c[2], ...c[3]);
    }
  };
  const stats = { crossings: 0, stripes: 0, dashes: 0, bus: 0, stops: 0 };

  // Pedestrian crossings: French zebras, 0.5 m bands 0.5 m apart, laid
  // along the traffic, across the whole crossing from a to b.
  for (const c of osm.passages_pietons || []) {
    if (!c.a || !c.b || c.marquage === 'no' || c.marquage === 'separate' && !c.longueur) continue;
    const [ax, az] = c.a, [bx, bz] = c.b;
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 2 || L > 40) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    const n = Math.floor((L + 0.5) / 1.0);
    let any = false;
    for (let k = 0; k < n; k++) {
      const t = (L - (n - 1) * 1.0) / 2 + k * 1.0;
      const x = ax + ux * t, z = az + uz * t;
      if (!onRoad(x, z)) continue;
      rect(x, z, -uz, ux, 3.0, 0.5); // 3 m along the road, 0.5 m across
      stats.stripes++;
      any = true;
    }
    if (any) stats.crossings++;
  }
  // Space kept clear of lane dashes around each crossing.
  const crossings = (osm.passages_pietons || []).filter((c) => c.a && c.b).map((c) => ({ x: c.x, z: c.z, r: 3.5 }));
  const nearCrossing = (x, z) => crossings.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < c.r * c.r);

  // Dashed line along a polyline at a lateral offset (metres, + to the left):
  // dash 3 m, gap 10 m (urban axial line), 0.12 m wide.
  const stops = [];
  // Stop lines: 0.5 m wide, 3.5 m before the lights of an approach (ahead
  // of the crossing), from one light to the other when there are two on
  // either side of the carriageway, else across the lanes of the approach.
  for (const f of osm.feux || []) {
    const lanes = Math.max(1, Number.parseInt(f.voie?.voies, 10) || 1);
    const groups = new Map();
    for (const s of f.feux || []) {
      const k = Math.round(s.ry * 10);
      const g = groups.get(k) || [];
      if (!g.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 1)) g.push(s);
      groups.set(k, g);
    }
    for (const g of groups.values()) {
      // The lights face their traffic: ry points towards the oncoming cars.
      const fx = Math.sin(g[0].ry), fz = Math.cos(g[0].ry);
      const ax = fz, az = -fx; // across the carriageway
      let c0, c1;
      if (g.length >= 2) {
        const t = g.map((s) => s.x * ax + s.z * az);
        const i0 = t.indexOf(Math.min(...t)), i1 = t.indexOf(Math.max(...t));
        const span = t[i1] - t[i0];
        if (span < 2 || span > 16) continue;
        c0 = { x: g[i0].x + ax * 0.6, z: g[i0].z + az * 0.6 };
        c1 = { x: g[i1].x - ax * 0.6, z: g[i1].z - az * 0.6 };
      } else {
        const s = g[0];
        let side = 0;
        for (const sg of [1, -1]) if (!side && onRoad(s.x + ax * sg * 1.5 + fx * 3.5, s.z + az * sg * 1.5 + fz * 3.5)) side = sg;
        if (!side) continue;
        const w = Math.min(lanes * 3.1, 9.5);
        c0 = { x: s.x + ax * side * 0.6, z: s.z + az * side * 0.6 };
        c1 = { x: c0.x + ax * side * w, z: c0.z + az * side * w };
      }
      const L = Math.hypot(c1.x - c0.x, c1.z - c0.z);
      const cx = (c0.x + c1.x) / 2 + fx * 3.5, cz = (c0.z + c1.z) / 2 + fz * 3.5;
      if (!onRoad(cx, cz)) continue;
      stops.push([cx, cz, (c1.x - c0.x) / L, (c1.z - c0.z) / L, L]);
    }
  }

  // Lane lines stop short of the stop lines.
  const nearStop = (x, z) => stops.some(([cx, cz, ux, uz, L]) => {
    const dx = x - cx, dz = z - cz;
    const along = Math.abs(dx * ux + dz * uz), across = Math.abs(-dx * uz + dz * ux);
    return along < L / 2 + 0.5 && across < 3;
  });

  const dashed = (pts, off, dash = 3, gap = 10, w = 0.12, skip = 6) => {
    let total = 0;
    const segs = [];
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
      const l = Math.hypot(x1 - x0, z1 - z0);
      if (l > 0.01) segs.push({ x0, z0, dx: (x1 - x0) / l, dz: (z1 - z0) / l, l, s: total });
      total += l;
    }
    for (let s = skip; s + dash < total - skip; s += dash + gap) {
      const m = s + dash / 2;
      const g = segs.find((q) => m >= q.s && m <= q.s + q.l);
      if (!g) continue;
      const t = m - g.s;
      const x = g.x0 + g.dx * t - g.dz * off, z = g.z0 + g.dz * t + g.dx * off;
      if (!onRoad(x, z) || !onRoad(x + g.dx * dash / 2, z + g.dz * dash / 2) || !onRoad(x - g.dx * dash / 2, z - g.dz * dash / 2)) continue;
      if (nearCrossing(x, z) || nearStop(x, z)) continue;
      rect(x, z, g.dx, g.dz, dash, w);
      stats.dashes++;
    }
  };
  for (const t of voirie.troncons || []) {
    const width = t.largeur_circulee || t.largeur || 0;
    if (width < 5 || !t.pts || t.pts.length < 2) continue;
    const lanes = t.voies || (t.sens === 'Double' ? 2 : 1);
    if (lanes < 2) continue;
    // Lanes share the carriageway evenly; lines between them.
    for (let k = 1; k < lanes; k++) dashed(t.pts, -width / 2 + (width * k) / lanes);
  }

  // Bus lanes: the wide continuous line on the general traffic side.
  for (const b of voirie.couloirs_bus || []) {
    const pts = b.pts;
    if (!pts || pts.length < 2) continue;
    const half = (b.largeur || 3.3) / 2;
    // Which side is the general traffic: the one with carriageway beyond.
    let left = 0, right = 0;
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
      const l = Math.hypot(x1 - x0, z1 - z0);
      if (l < 0.01) continue;
      const nx = -(z1 - z0) / l, nz = (x1 - x0) / l, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (code(mx + nx * (half + 1.5), mz + nz * (half + 1.5)) === 1) left++;
      if (code(mx - nx * (half + 1.5), mz - nz * (half + 1.5)) === 1) right++;
    }
    if (!left && !right) continue;
    const off = left >= right ? half : -half;
    const solid = /continue/i.test(b.separateur || '');
    dashed(pts, off, solid ? 4 : 3, solid ? 0.01 : 3.5, 0.3, 2);
    stats.bus++;
  }

  for (const [cx, cz, ux, uz, L] of stops) {
    rect(cx, cz, ux, uz, L, 0.5);
    stats.stops++;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  // Worn road paint: a little noise on the white, slightly rough.
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.62, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const wear = mx_noise_float(positionWorld.xz.mul(1.7)).mul(0.5).add(0.5);
  mat.colorNode = mix(vec3(0.52, 0.52, 0.5), vec3(0.86, 0.86, 0.83), wear.mul(0.6).add(0.4).clamp(0, 1)).mul(float(0.95));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'marquages';
  gfx.scene.add(mesh);
  return { mesh, stats };
}
