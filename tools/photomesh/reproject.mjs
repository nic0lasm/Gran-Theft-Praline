// Turns the selected photomesh tiles into game-frame tiles that three.js loads
// with no runtime transform.
//
//   node reproject.mjs --name bellecour [--geoid 49.36] [--jobs 4]
//
// 1. 3d-tiles-tools `upgrade` (CesiumGS, Apache 2.0) converts the glTF 1.0
//    b3dm into glTF 2.0 .glb (CESIUM_RTC becomes a root translation).
// 2. Each .glb is rewritten: vertices go from Earth-centred coordinates to
//    the game frame of frame.mjs (Lambert-93 minus the tools/city origin,
//    NGF altitude), normals and batch ids are dropped, the material becomes
//    unlit (the light is already in the photos), the JPEG is kept as is.
// 3. tileset.json gets boxes in that frame (3D Tiles z-up: east, north, up),
//    each parent box enclosing its children.
//
// Output: assets/geo/processed/photomesh/<name>/tiles/ (tileset.json + t/*.glb).
// Credit: « Métropole de Lyon, photomaillage 2023 » (Licence Ouverte 2.0).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { ecefToGame, GEOID_LYON } from './frame.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const name = args.name || 'bellecour';
const geoid = args.geoid ? Number(args.geoid) : GEOID_LYON;
const REPO = path.resolve(import.meta.dirname, '../..');
const RAW = path.join(REPO, 'assets/geo/raw/photomesh');
const DIR = path.join(REPO, 'assets/geo/processed/photomesh', name);
const STAGE = path.join(DIR, 'stage');
const UP = path.join(DIR, 'upgraded');
const OUT = path.join(DIR, 'tiles');

// --- 1. upgrade (skipped when already done) ---------------------------------
const source = JSON.parse(fs.readFileSync(path.join(DIR, 'source/tileset.json'), 'utf8'));
if (!fs.existsSync(path.join(UP, 'tileset.json'))) {
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  fs.symlinkSync(RAW, path.join(STAGE, 'raw'));
  const restage = (n) => {
    if (n.content) n.content.uri = 'raw/' + path.relative(RAW, path.resolve(DIR, 'source', n.content.uri)).split(path.sep).join('/');
    n.children?.forEach(restage);
  };
  const staged = structuredClone(source);
  restage(staged.root);
  fs.writeFileSync(path.join(STAGE, 'tileset.json'), JSON.stringify(staged));
  console.log('upgrading glTF 1.0 -> 2.0 ...');
  execFileSync(
    'npx',
    ['3d-tiles-tools', 'upgrade', '-f', '--logLevel', 'warn', '--targetVersion', '1.1',
      '-i', path.join(STAGE, 'tileset.json'), '-o', path.join(UP, 'tileset.json')],
    { cwd: import.meta.dirname, stdio: 'inherit' },
  );
}
const upgraded = JSON.parse(fs.readFileSync(path.join(UP, 'tileset.json'), 'utf8'));

// --- 2. reproject every tile ---------------------------------------------------
const io = new NodeIO().registerExtensions([KHRMaterialsUnlit]);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 't'), { recursive: true });

let count = 0;
let tris = 0;
let bytes = 0;

async function convert(uri) {
  const doc = await io.read(path.join(UP, uri));
  const root = doc.getRoot();
  const unlit = doc.createExtension(KHRMaterialsUnlit);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix(); // column-major, glTF y-up, ECEF (X, Z, -Y)
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!prim.getAttribute('TEXCOORD_0')) {
        // The glTF 1.0 upgrade keeps the texture coordinates as an accessor but
        // drops them from the primitive: put them back (one VEC2 per vertex).
        const uv = root.listAccessors().find((a) => a.getType() === 'VEC2' && a.getCount() === pos.getCount());
        if (uv) prim.setAttribute('TEXCOORD_0', uv);
      }
      const src = pos.getArray();
      const dst = new Float32Array(src.length);
      const tmp = [0, 0, 0];
      for (let i = 0; i < src.length; i += 3) {
        const x = src[i], y = src[i + 1], z = src[i + 2];
        const gx = m[0] * x + m[4] * y + m[8] * z + m[12];
        const gy = m[1] * x + m[5] * y + m[9] * z + m[13];
        const gz = m[2] * x + m[6] * y + m[10] * z + m[14];
        ecefToGame(gx, -gz, gy, tmp, 0, geoid);
        for (let k = 0; k < 3; k++) {
          dst[i + k] = tmp[k];
          if (tmp[k] < min[k]) min[k] = tmp[k];
          if (tmp[k] > max[k]) max[k] = tmp[k];
        }
      }
      pos.setArray(dst);
      for (const sem of prim.listSemantics()) if (sem !== 'POSITION' && !sem.startsWith('TEXCOORD')) prim.setAttribute(sem, null);
      const mat = prim.getMaterial();
      if (mat) {
        mat.setExtension('KHR_materials_unlit', unlit.createUnlit());
        mat.setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(false);
      }
      tris += (prim.getIndices()?.getCount() ?? pos.getCount()) / 3;
    }
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  // Flatten the hierarchy: mesh nodes straight under the scene.
  for (const scene of root.listScenes()) {
    for (const child of scene.listChildren()) scene.removeChild(child);
    for (const node of root.listNodes()) if (node.getMesh()) scene.addChild(node);
  }
  for (const node of root.listNodes()) if (!node.getMesh()) node.dispose();
  for (const acc of root.listAccessors()) if (!acc.listParents().some((p) => p.propertyType !== 'Root')) acc.dispose();
  const out = `t/${String(count++).padStart(5, '0')}.glb`;
  await io.write(path.join(OUT, out), doc);
  bytes += fs.statSync(path.join(OUT, out)).size;
  return { uri: out, min, max };
}

// Walk the upgraded tileset in parallel batches, then build boxes bottom-up.
const jobs = [];
const collect = (n) => {
  if (n.content) jobs.push(n);
  n.children?.forEach(collect);
};
collect(upgraded.root);
const width = Number(args.jobs || 4);
let next = 0;
await Promise.all(
  Array.from({ length: width }, async () => {
    while (next < jobs.length) {
      const n = jobs[next++];
      try {
        n._out = n.content.uri.endsWith('.glb') ? await convert(n.content.uri) : null;
      } catch (err) {
        console.warn(`  skipped ${n.content.uri}: ${err.message}`);
        n._out = null;
      }
      if (count % 250 === 0) console.log(`  ${count}/${jobs.length}`);
    }
  }),
);

// game (x, y up, z south) -> 3D Tiles frame (east, north, up)
function box(min, max) {
  const lo = [min[0], -max[2], min[1]];
  const hi = [max[0], -min[2], max[1]];
  const c = lo.map((v, k) => (v + hi[k]) / 2);
  const h = lo.map((v, k) => Math.max((hi[k] - v) / 2, 0.01));
  return [c[0], c[1], c[2], h[0], 0, 0, 0, h[1], 0, 0, 0, h[2]];
}
function build(n) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const grow = (a, b) => {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], a[k]);
      max[k] = Math.max(max[k], b[k]);
    }
  };
  const out = { geometricError: n.geometricError, refine: n.refine || 'REPLACE' };
  if (n._out) {
    out.content = { uri: n._out.uri };
    grow(n._out.min, n._out.max);
  }
  if (n.children?.length) {
    out.children = n.children.map(build);
    for (const c of out.children) if (Number.isFinite(c._min[0]) && !c._empty) grow(c._min, c._max);
  }
  if (!Number.isFinite(min[0])) {
    // Empty tile (the upgrade rejects a few near-empty source tiles): no box to give.
    min.fill(0);
    max.fill(0);
    Object.defineProperty(out, '_empty', { value: true });
  }
  out.boundingVolume = { box: box(min, max) };
  Object.defineProperty(out, '_min', { value: min });
  Object.defineProperty(out, '_max', { value: max });
  return out;
}
const root = build(upgraded.root);
fs.writeFileSync(
  path.join(OUT, 'tileset.json'),
  JSON.stringify({
    asset: { version: '1.1', copyright: 'Métropole de Lyon, photomaillage 2023 (Licence Ouverte 2.0)' },
    geometricError: upgraded.geometricError,
    root,
  }),
);
console.log(`${count} tiles, ${(tris / 1e6).toFixed(1)} M triangles, ${(bytes / 1e6).toFixed(0)} MB -> ${path.relative(REPO, OUT)}`);
