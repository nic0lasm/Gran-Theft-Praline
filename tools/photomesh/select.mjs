// Picks the photomesh tiles needed around a play area and downloads them.
//
// The Métropole de Lyon 2023 photomesh (3D Tiles 1.0, b3dm with glTF 1.0,
// Licence Ouverte 2.0) is a pyramid of coarse tiles over the whole metropole
// that points to ~35 000 external tilesets of ~150 m blocks. Inside the play
// area every level is kept; around it, each tile whose parent touches the
// area is kept as a leaf, so the rest of the city stays visible at a coarse
// level without holes.
//
//   node select.mjs --name bellecour --bbox -400,300,200,900
//
// bbox = x0,z0,x1,z1 in the game frame (x = E - 842498, z = -(N - 6519809),
// Lambert-93 metres, origin of tools/city). Writes
// assets/geo/processed/photomesh/<name>/source/tileset.json (one flat tileset
// with relative content paths) and caches every file under
// assets/geo/raw/photomesh/.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import proj4 from 'proj4';
import { ORIGIN, L93 } from './frame.mjs';

const run = promisify(execFile);
const BASE = 'https://data.grandlyon.com/files/grandlyon/2023/mesh/';
const REPO = path.resolve(import.meta.dirname, '../..');
const RAW = path.join(REPO, 'assets/geo/raw/photomesh');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const name = args.name || 'bellecour';
const [x0, z0, x1, z1] = (args.bbox || '-400,300,200,900').split(',').map(Number);
const OUT = path.join(REPO, 'assets/geo/processed/photomesh', name, 'source');

// Play area as a lon/lat box in radians (corners projected back from Lambert-93).
const corners = [[x0, z0], [x0, z1], [x1, z0], [x1, z1]].map(([x, z]) =>
  proj4(L93, 'EPSG:4326', [x + ORIGIN.e, ORIGIN.n - z]).map((d) => (d * Math.PI) / 180),
);
const area = {
  w: Math.min(...corners.map((c) => c[0])),
  e: Math.max(...corners.map((c) => c[0])),
  s: Math.min(...corners.map((c) => c[1])),
  n: Math.max(...corners.map((c) => c[1])),
};
const touches = (node) => {
  const r = node.boundingVolume.region;
  return r && r[0] <= area.e && r[2] >= area.w && r[1] <= area.n && r[3] >= area.s;
};

async function fetchFile(rel) {
  const file = path.join(RAW, rel);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await run('curl', ['-sSf', '--retry', '3', '-m', '120', '-o', file + '.part', BASE + rel]);
      fs.renameSync(file + '.part', file);
      return file;
    } catch (err) {
      if (attempt === 3) throw new Error(`download failed: ${rel}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}
const readJson = async (rel) => JSON.parse(fs.readFileSync(await fetchFile(rel), 'utf8'));

const contents = new Set();

// Returns the flattened copy of `node`, whose content paths are relative to the
// photomesh root. `dir` is the folder of the tileset that holds `node`.
async function visit(node, dir, deep) {
  let uri = node.content?.uri;
  if (uri && uri.endsWith('.json')) {
    const rel = path.posix.normalize(path.posix.join(dir, uri));
    const ext = await readJson(rel);
    return visit(ext.root, path.posix.dirname(rel), deep);
  }
  const out = {
    boundingVolume: node.boundingVolume,
    geometricError: node.geometricError,
    refine: node.refine || 'REPLACE',
  };
  if (uri) {
    const rel = path.posix.normalize(path.posix.join(dir, uri));
    contents.add(rel);
    out.content = { uri: rel };
  }
  if (deep && node.children?.length) {
    out.children = [];
    for (const child of node.children) out.children.push(await visit(child, dir, touches(child)));
  }
  return out;
}

const pyramid = await readJson('pyramid/tileset.json');
const root = await visit(pyramid.root, 'pyramid', true);
console.log(`${contents.size} tiles to fetch`);

const list = [...contents];
let done = 0;
const worker = async () => {
  while (list.length) {
    await fetchFile(list.pop());
    if (++done % 100 === 0) console.log(`  ${done}/${contents.size}`);
  }
};
await Promise.all(Array.from({ length: 12 }, worker));

// Flat tileset whose contents point into the raw cache.
fs.mkdirSync(OUT, { recursive: true });
const rewrite = (n) => {
  if (n.content) n.content.uri = path.relative(OUT, path.join(RAW, n.content.uri)).split(path.sep).join('/');
  n.children?.forEach(rewrite);
};
rewrite(root);
fs.writeFileSync(
  path.join(OUT, 'tileset.json'),
  JSON.stringify({ asset: { version: '1.0' }, geometricError: pyramid.geometricError ?? root.geometricError * 2, root }),
);
const bytes = [...contents].reduce((s, rel) => s + fs.statSync(path.join(RAW, rel)).size, 0);
console.log(`tileset: ${path.relative(REPO, OUT)}/tileset.json, ${contents.size} tiles, ${(bytes / 1e6).toFixed(0)} MB`);
