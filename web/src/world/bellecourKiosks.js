// The low buildings of place Bellecour besides the tourist office: the
// exhibition hall Le Rectangle, the café kiosks with their glazed rooms, the
// florist, the bike repair shop in the tourist office's annexe, the public
// toilets, and the flag mast by the tourist office. Footprints and heights
// are the Métropole's (bellecourPlace.json buildings, corner by corner),
// names and kinds OpenStreetMap's (osmBellecourPlace.json kiosks, flags).
// Each wall runs along a real footprint edge; Le Rectangle is the tourist
// office's twin (arcadePavilion.js), the look of the others is plain and
// generic (glass and dark green frames for the glazed rooms, dark green
// panels for the kiosks, the pavilion's stone for its annexe).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';
import { makeSignTexture } from './textures.js';
import { buildArcadePavilion } from './arcadePavilion.js';

function inPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

// Distance from (x, z) to the polygon's outline.
function edgeDist(x, z, pts) {
  let d = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j], b = pts[i], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
    const u = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2));
    d = Math.min(d, Math.hypot(x - a.x - u * ex, z - a.z - u * ez));
  }
  return d;
}

// A box from (x0, z0) to (x1, z1) along the ground, thickness th, from y0 to y1.
function wallBox(x0, z0, x1, z1, y0, y1, th, out) {
  const L = Math.hypot(x1 - x0, z1 - z0);
  const g = new THREE.BoxGeometry(L, y1 - y0, th);
  g.rotateY(-Math.atan2(z1 - z0, x1 - x0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  out.push(g.toNonIndexed());
}

// Upright bars every `step` metres along an edge.
function mullions(e, step, y0, y1, w, th, out) {
  const n = Math.max(1, Math.round(e.L / step)), tx = (e.c.x - e.a.x) / e.L, tz = (e.c.z - e.a.z) / e.L;
  for (let k = 0; k <= n; k++) {
    const x = e.a.x + (e.c.x - e.a.x) * (k / n), z = e.a.z + (e.c.z - e.a.z) * (k / n);
    wallBox(x - tx * w / 2, z - tz * w / 2, x + tx * w / 2, z + tz * w / 2, y0, y1, th, out);
  }
}

// The footprint as a flat slab, grown by `grow` metres (a roof's overhang)
// or shrunk around its centre by `scale`.
function slab(pts, y0, y1, grow, out, scale = 1) {
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cz = pts.reduce((a, p) => a + p.z, 0) / pts.length;
  const shape = new THREE.Shape(pts.map((p) => {
    const dx = p.x - cx, dz = p.z - cz, l = Math.hypot(dx, dz) || 1;
    return new THREE.Vector2(cx + dx * scale + (dx / l) * grow, -(cz + dz * scale + (dz / l) * grow));
  }));
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  out.push(g.index ? g.toNonIndexed() : g);
}

// at: square fractions {s, t} -> game {x, z}. pav: the tourist office's
// rectangle in the game {x0, x1, z0, z1} (its annexe is fitted to it).
export function buildKiosks(world, at, { buildings, kiosks, flags, toilets, pav }) {
  const g = world.grid;
  const M = {
    green: new THREE.MeshStandardMaterial({ color: 0x2b4437, roughness: 0.5, metalness: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x5f7780, roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.4, depthWrite: false }),
    stone: new THREE.MeshStandardMaterial({ color: 0xd9cdb4, roughness: 0.8 }),
    panel: new THREE.MeshStandardMaterial({ color: 0xc9c6bf, roughness: 0.7 }),
    wc: new THREE.MeshStandardMaterial({ color: 0x5f6e66, roughness: 0.5, metalness: 0.3 }),
    plinth: new THREE.MeshStandardMaterial({ color: 0x55534f, roughness: 0.8 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x3b3d3e, roughness: 0.75 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x6f6a63, roughness: 0.8 }),
    pane: new THREE.MeshStandardMaterial({ color: 0x2a3236, roughness: 0.12, metalness: 0.5 }),
    inside: new THREE.MeshStandardMaterial({ color: 0xd9d5cc, roughness: 0.85, emissive: 0xffe2b8, emissiveIntensity: 0 }),
  };
  M.inside.userData.nightK = 0.25;
  world.nightMaterials.push(M.inside);
  const geo = Object.fromEntries(Object.keys(M).map((k) => [k, []]));
  const group = new THREE.Group();
  const out = { group, furniture: [], toilets: [], shapes: [], walls: [] };
  const sign = (text, w, h, bg, fg, font, at2, e, off, y) => {
    const tex = makeSignTexture(text, bg, fg, 512, Math.max(64, Math.round((512 * h) / w)), font);
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.6 });
    mat.userData.dayGlow = 0.15;
    mat.userData.nightK = 0.6;
    world.nightMaterials.push(mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(at2.x + e.nx * off, y, at2.z + e.nz * off);
    m.rotation.y = Math.atan2(e.nx, e.nz);
    group.add(m);
  };

  // Footprints in the game.
  const B = buildings.map((b) => {
    const pts = b.ring.map(([s, t]) => at({ s, t }));
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; area += a.x * c.z - c.x * a.z; }
    return { h: b.h, pts, c: at(b), kind: null, area: Math.abs(area) / 2 };
  });
  const near = (p, list) => list.reduce((best, b) => {
    const d = inPoly(p.x, p.z, b.pts) ? -1 : Math.hypot(b.c.x - p.x, b.c.z - p.z);
    return !best || d < best.d ? { b, d } : best;
  }, null);
  // Who is who: an OSM point inside a footprint (or by it) names it, the
  // bigger one where a kiosk stands against its glazed room; the exhibition
  // hall is two blocks side by side.
  for (const k of kiosks) {
    const p = at(k);
    const by = B.filter((b) => inPoly(p.x, p.z, b.pts) || edgeDist(p.x, p.z, b.pts) < 2).sort((a, b) => b.area - a.area)[0];
    const n = by ? { b: by, d: 0 } : near(p, B);
    if (!n || n.d > 6) continue;
    const kind = { museum: 'hall', cafe: 'cafe', florist: 'kiosk', bicycle: 'annex' }[k.type];
    if (!kind) continue;
    const list = k.type === 'museum' ? B.filter((b) => Math.hypot(b.c.x - p.x, b.c.z - p.z) < 14) : [n.b];
    list.forEach((b, i) => Object.assign(b, { kind, name: i ? null : k.name, type: k.type, at: p }));
  }
  for (const t of toilets) {
    const n = near(t, B.filter((b) => !b.kind && b.h >= 2.8));
    if (n && n.d < 6) { Object.assign(n.b, { kind: 'toilets', at: t }); out.toilets.push(t); }
  }
  for (const b of B) if (!b.kind) b.kind = b.h < 2.8 ? 'cafe' : 'kiosk';
  // The annexe's north side meets the pavilion's south wall (the game's
  // pavilion is a rectangle, the real one is not).
  for (const b of B) {
    if (b.kind !== 'annex' || !pav) continue;
    for (const p of b.pts) if (p.z < pav.z1 + 2 && p.x > pav.x0 - 1 && p.x < pav.x1 + 1) p.z = pav.z1;
  }

  for (const b of B) {
    const pts = b.pts, h = b.h, n = pts.length;
    let area = 0;
    for (let i = 0; i < n; i++) { const a = pts[i], c = pts[(i + 1) % n]; area += a.x * c.z - c.x * a.z; }
    const sgn = area > 0 ? 1 : -1;
    const edges = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], c = pts[(i + 1) % n], L = Math.hypot(c.x - a.x, c.z - a.z);
      if (L < 0.25) continue;
      // Outward normal of the edge.
      edges.push({ a, c, L, nx: (sgn * (c.z - a.z)) / L, nz: (-sgn * (c.x - a.x)) / L, mx: (a.x + c.x) / 2, mz: (a.z + c.z) / 2 });
    }
    // The front: the longest edge facing north (the square's middle), else
    // the longest; the toilets' door is on the side of their OSM node.
    const front = edges.reduce((f, e) => {
      const sc = b.kind === 'toilets' ? -Math.hypot(e.mx - b.at.x, e.mz - b.at.z) : e.L * (e.nz < -0.5 ? 3 : 1);
      return !f || sc > f.sc ? { ...e, sc } : f;
    }, null);
    // The bike shop's door: on the annexe's wall nearest its OSM node.
    let door = null;
    if (b.kind === 'annex' && b.at) {
      const e = edges.filter((e) => e.L > 3).reduce((f, e) => (!f || Math.hypot(e.mx - b.at.x, e.mz - b.at.z) < Math.hypot(f.mx - b.at.x, f.mz - b.at.z) ? e : f), null);
      if (e) door = { e, u: Math.max(1.6, Math.min(e.L - 1.6, ((b.at.x - e.a.x) * (e.c.x - e.a.x) + (b.at.z - e.a.z) * (e.c.z - e.a.z)) / e.L)) };
    }
    // Le Rectangle: the tourist office's twin pavilion, arched bays in
    // dressed stone (arcadePavilion.js); its south side meets its annexe.
    const arcade = b.kind === 'hall' && b.name;
    if (arcade) buildArcadePavilion(world, pts, h, { blank: (e) => e.nz > 0.5 });
    for (const e of arcade ? [] : edges) {
      const { a, c } = e;
      // A pane set in the wall from u0 to u1 along the edge.
      const pane = (u0, u1, y0, y1) => wallBox(a.x + (c.x - a.x) * u0 / e.L, a.z + (c.z - a.z) * u0 / e.L, a.x + (c.x - a.x) * u1 / e.L, a.z + (c.z - a.z) * u1 / e.L, y0, y1, 0.34, geo.pane);
      if (b.kind === 'hall') {
        wallBox(a.x, a.z, c.x, c.z, 0, 0.5, 0.3, geo.plinth);
        wallBox(a.x, a.z, c.x, c.z, 0.5, h - 1.3, 0.06, geo.glass);
        wallBox(a.x, a.z, c.x, c.z, h - 1.3, h, 0.3, geo.panel);
        mullions(e, 1.8, 0.5, h - 1.3, 0.12, 0.16, geo.roof);
      } else if (b.kind === 'cafe') {
        wallBox(a.x, a.z, c.x, c.z, 0, 0.35, 0.14, geo.green);
        wallBox(a.x, a.z, c.x, c.z, 0.35, h - 0.4, 0.05, geo.glass);
        wallBox(a.x, a.z, c.x, c.z, h - 0.4, h, 0.16, geo.green);
        mullions(e, 1.25, 0.35, h - 0.4, 0.07, 0.1, geo.green);
      } else if (b.kind === 'annex') {
        wallBox(a.x, a.z, c.x, c.z, 0, h, 0.3, geo.stone);
        // Windows on its free sides (not on the pavilion's side), the door.
        if (door && door.e === e) pane(door.u - 0.9, door.u + 0.9, 0, Math.min(2.3, h - 0.7));
        if (e.L > 3.5 && e.nz > -0.5) {
          const n = Math.floor((e.L - 1) / 3);
          for (let k = 0; k < n; k++) {
            const u = (e.L - (n - 1) * 3) / 2 + k * 3;
            if (door && door.e === e && Math.abs(u - door.u) < 2) continue;
            pane(u - 0.6, u + 0.6, 1, Math.min(2.2, h - 0.6));
          }
        }
      } else {
        // Kiosks and toilets: panels, a light band under the eave, the
        // kiosks' shutter bays.
        wallBox(a.x, a.z, c.x, c.z, 0, h - 0.5, 0.12, b.kind === 'toilets' ? geo.wc : geo.green);
        wallBox(a.x, a.z, c.x, c.z, h - 0.5, h, 0.16, geo.panel);
        if (b.kind === 'kiosk') mullions(e, 1.2, 0.1, h - 0.5, 0.05, 0.16, geo.roof);
        if (b.kind === 'toilets' && front && e.a === front.a) pane(e.L / 2 - 0.5, e.L / 2 + 0.5, 0, 2.1);
      }
    }
    slab(pts, 0, 0.06, 0, geo.floor);
    if (!arcade) slab(pts, h, h + 0.22, b.kind === 'kiosk' || b.kind === 'toilets' ? 0.4 : 0.2, geo.roof);
    // Seen through the glass: the hall's lit exhibition walls, the glazed
    // rooms' tables (street furniture).
    if (b.kind === 'hall' && !arcade) slab(pts, 0, h - 1.6, 0, geo.inside, 0.55);
    if (b.kind === 'cafe') {
      const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z);
      for (let z = Math.min(...zs) + 1; z < Math.max(...zs) - 0.9; z += 1.9) {
        for (let x = Math.min(...xs) + 1; x < Math.max(...xs) - 0.9; x += 1.9) {
          if (!inPoly(x, z, pts) || edgeDist(x, z, pts) < 0.95) continue;
          out.furniture.push({ kind: 'cafeTable', x, z, ry: 0 });
        }
      }
    }
    // Names on the fronts.
    if (b.name && front) {
      if (b.kind === 'hall') out.hallDoor = { x: front.mx + front.nx * 0.6, z: front.mz + front.nz * 0.6, nx: front.nx, nz: front.nz };
      if (b.kind === 'hall') sign(b.name.toUpperCase(), Math.min(front.L * 0.4, 6), 0.4, '#c9c6bf', '#26292b', 'bold 72px system-ui, sans-serif', { x: front.mx, z: front.mz }, front, 0.05, h - 0.4);
      else if (b.kind !== 'annex') sign(b.name, Math.min(front.L * 0.8, 4), 0.34, '#1f3229', '#f3ead6', 'bold 64px Georgia, serif', { x: front.mx, z: front.mz }, front, 0.1, h - 0.21);
    }
    if (b.kind === 'annex' && b.name && door) {
      // The bike shop: its name over its door, bikes set out by it.
      {
        const { e, u } = door;
        const tx = (e.c.x - e.a.x) / e.L, tz = (e.c.z - e.a.z) / e.L, px = e.a.x + tx * u, pz = e.a.z + tz * u;
        sign(b.name, 2.4, 0.45, '#26292b', '#ffffff', 'bold 64px system-ui, sans-serif', { x: px, z: pz }, e, 0.18, Math.min(2.3, h - 0.7) + 0.32);
        for (let k = 0; k < 3; k++) {
          const o = (k - 1) * 0.75 + 2.2;
          out.furniture.push({ kind: 'bike', x: px + tx * o + e.nx * 0.95, z: pz + tz * o + e.nz * 0.95, ry: Math.atan2(-e.nz, e.nx) });
        }
      }
    }
    if (b.kind === 'toilets' && front) sign('Toilettes', 1.5, 0.32, '#f3f1ec', '#26292b', 'bold 64px system-ui, sans-serif', { x: front.mx, z: front.mz }, front, 0.1, h - 0.25);
    // The florist's buckets out in front.
    if (b.type === 'florist' && front) out.furniture.push({ kind: 'flowers', x: front.mx + front.nx * 1.2, z: front.mz + front.nz * 1.2, ry: Math.atan2(front.nx, front.nz) });
    // Solid to walkers and drivers.
    const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z);
    for (let iz = g.iz(Math.min(...zs)); iz <= g.iz(Math.max(...zs)); iz++) {
      for (let ix = g.ix(Math.min(...xs)); ix <= g.ix(Math.max(...xs)); ix++) if (inPoly(g.cx(ix), g.cz(iz), pts)) g.set(ix, iz, T.BUILD);
    }
    out.shapes.push(pts);
    out.walls.push({ pts, h });
  }
  for (const [k, list] of Object.entries(geo)) {
    if (!list.length) continue;
    const m = new THREE.Mesh(mergeGeometries(list), M[k]);
    m.castShadow = k !== 'glass' && k !== 'floor';
    m.receiveShadow = k !== 'glass';
    if (k === 'glass') m.renderOrder = 2;
    group.add(m);
  }

  // The flag mast at the tourist office's north-east corner: the French
  // flag (the other mast's flag is not known).
  for (const f of flags) {
    if (f.subject !== 'France') continue;
    const p = at(f);
    if (pav && p.x > pav.x0 && p.x < pav.x1 && p.z > pav.z0 - 1.2 && p.z < pav.z1) p.z = pav.z0 - 1.2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, 9, 8), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.35, metalness: 0.6 }));
    pole.position.set(p.x, 4.5, p.z);
    pole.castShadow = true;
    group.add(pole);
    const c = document.createElement('canvas');
    c.width = 96; c.height = 64;
    const x = c.getContext('2d');
    ['#002395', '#ffffff', '#ed2939'].forEach((col, i) => { x.fillStyle = col; x.fillRect(i * 32, 0, 32, 64); });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    // The cloth flies downwind from the pole (systems/wind.js turns it):
    // hanging down the pole in a calm, streaming out and rippling, its free
    // end snapping, as the wind gets up.
    const fg = new THREE.PlaneGeometry(1.8, 1.2, 16, 4);
    fg.translate(0.9, 0, 0);
    const uU = { value: 0 }, uT = { value: 0 };
    const fm = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.85 });
    fm.onBeforeCompile = (sh) => {
      sh.uniforms.uFlagU = uU; sh.uniforms.uFlagT = uT;
      sh.vertexShader = 'uniform float uFlagU;\nuniform float uFlagT;\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        {
          float fu = position.x / 1.8, fa = (0.05 + 0.013 * uFlagU) * fu;
          float fk = 7.0 - 0.15 * min(uFlagU, 20.0);
          float slope = fa * fk * cos(fu * fk - uFlagT) + 0.6 * fa * 13.0 * cos(fu * 13.0 - 1.7 * uFlagT + position.y * 1.3);
          objectNormal = normalize(vec3(-slope / 1.8, 0.0, 1.0));
        }`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float fu = position.x / 1.8, fa = (0.05 + 0.013 * uFlagU) * fu;
          float fk = 7.0 - 0.15 * min(uFlagU, 20.0);
          transformed.z += fa * sin(fu * fk - uFlagT) + 0.6 * fa * sin(fu * 13.0 - 1.7 * uFlagT + position.y * 1.3);
          // (it hangs down the pole in a calm, the hoist held along it,
          // lifted out as the wind gets up)
          float droop = 1.3 * clamp(1.0 - uFlagU / 7.0, 0.0, 1.0) * (0.6 + 0.4 * fu);
          transformed.xy = vec2(cos(droop) * transformed.x, transformed.y - sin(droop) * transformed.x);
        }`);
    };
    const flag = new THREE.Mesh(fg, fm);
    flag.position.set(p.x + 0.05, 8.25, p.z);
    flag.rotation.y = -0.25;
    // (a cloth turning in the wind would keep the cached shadows redrawn)
    flag.castShadow = false;
    flag.userData.noBatch = true;
    group.add(flag);
    (world.windFlags || (world.windFlags = [])).push({ mesh: flag, x: p.x, y: 8.25, z: p.z, u: uU, t: uT });
    g.set(g.ix(p.x), g.iz(p.z), T.OBST);
    out.shapes.push([{ x: p.x - 0.2, z: p.z - 0.2 }, { x: p.x + 0.2, z: p.z - 0.2 }, { x: p.x + 0.2, z: p.z + 0.2 }, { x: p.x - 0.2, z: p.z + 0.2 }]);
  }
  world.scene.add(group);
  // Whether (x, z) is within r of one of these buildings.
  out.blocks = (x, z, r) => out.shapes.some((s) => inPoly(x, z, s) || edgeDist(x, z, s) < r);
  return out;
}
