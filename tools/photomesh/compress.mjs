// Compresses the game-frame tiles written by reproject.mjs for the browser:
// textures become KTX2 (Basis Universal), which stay compressed on the GPU,
// and geometry gets meshopt compression. Run after reproject.mjs.
//
//   node compress.mjs --name bellecour [--out bellecour-ktx2] [--mode etc1s|uastc|mixed] [--jobs 4]
//
// Measured on a Bellecour leaf (1024² JPEG, 0.61 MB): ETC1S gives 0.25 MB on
// disk and about 4 times less GPU memory than the decoded JPEG; UASTC keeps
// more detail but weighs 0.86 MB and takes three times longer to encode.
// `mixed` uses UASTC for the finest tiles (the ones seen up close) and ETC1S
// everywhere else.
//
// Input:  assets/geo/processed/photomesh/<name>/tiles/
// Output: assets/geo/processed/photomesh/<out>/tiles/, a zone of its own with
// the same layout and tileset.json (served as /tuiles/<out>/, so the game
// loads either). Files already done are skipped.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const REPO = path.resolve(import.meta.dirname, '../..');

if (isMainThread) {
  const args = Object.fromEntries(
    process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
  );
  const name = args.name || 'bellecour';
  const mode = args.mode || 'etc1s';
  const jobs = Number(args.jobs) || Math.max(1, os.cpus().length);
  const DIR = path.join(REPO, 'assets/geo/processed/photomesh', name);
  const IN = path.join(DIR, 'tiles');
  const OUT = path.join(REPO, 'assets/geo/processed/photomesh', args.out || `${name}-ktx2`, 'tiles');
  const tileset = JSON.parse(fs.readFileSync(path.join(IN, 'tileset.json'), 'utf8'));

  // Finest tiles: no children, or the smallest geometric error around.
  const list = [];
  const walk = (n) => {
    if (n.content?.uri) list.push({ uri: n.content.uri.split('?')[0], leaf: !n.children?.length, error: n.geometricError });
    n.children?.forEach(walk);
  };
  walk(tileset.root);
  const fineError = Math.min(...list.filter((t) => t.leaf).map((t) => t.error)) * 1.5;
  const todo = list
    .map((t) => ({ ...t, uastc: mode === 'uastc' || (mode === 'mixed' && t.leaf && t.error <= fineError) }))
    .filter((t) => {
      const out = path.join(OUT, t.uri);
      return !(fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(path.join(IN, t.uri)).mtimeMs);
    });
  fs.mkdirSync(OUT, { recursive: true });
  console.log(`${list.length} tiles, ${todo.length} to compress (${mode}, ${jobs} workers)`);

  let next = 0, done = 0, bytesIn = 0, bytesOut = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(jobs, todo.length) }, () => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { IN, OUT } });
    const feed = () => {
      if (next >= todo.length) { w.postMessage(null); return; }
      w.postMessage(todo[next++]);
    };
    w.on('message', (m) => {
      if (m.error) console.error(`${m.uri}: ${m.error}`);
      else { bytesIn += m.in; bytesOut += m.out; }
      if (++done % 25 === 0 || done === todo.length) {
        const eta = ((Date.now() - t0) / done) * (todo.length - done) / 60000;
        console.log(`  ${done}/${todo.length}  ${(bytesIn / 1e6).toFixed(0)} MB -> ${(bytesOut / 1e6).toFixed(0)} MB  ~${eta.toFixed(0)} min left`);
      }
      feed();
    });
    w.on('error', reject);
    w.on('exit', resolve);
    feed();
  })));

  // Same tileset: the content files keep their names.
  fs.writeFileSync(path.join(OUT, 'tileset.json'), JSON.stringify(tileset));
  console.log(`done in ${((Date.now() - t0) / 60000).toFixed(1)} min -> ${OUT}`);
} else {
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
  const { meshopt, prune, reorder, quantize } = await import('@gltf-transform/functions');
  const { MeshoptEncoder } = await import('meshoptimizer');
  const { ktx2 } = await import('ktx2-encoder/gltf-transform');
  const sharp = (await import('sharp')).default;
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const imageDecoder = async (buf) => {
    const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(data), width: info.width, height: info.height };
  };
  const { IN, OUT } = workerData;
  // The encoder prints every mip level: keep the log readable.
  console.log = () => {};
  parentPort.on('message', async (t) => {
    if (!t) { process.exit(0); }
    try {
      const src = path.join(IN, t.uri), dst = path.join(OUT, t.uri);
      const doc = await io.read(src);
      doc.setLogger({ debug() {}, info() {}, warn() {}, error() {} });
      await doc.transform(ktx2(t.uastc
        ? { isUASTC: true, needSupercompression: true, enableRDO: true, rdoQualityLevel: 1.5, uastcLDRQualityLevel: 1, generateMipmap: true, isSetKTX2SRGBTransferFunc: true, imageDecoder }
        : { isUASTC: false, qualityLevel: 160, compressionLevel: 2, generateMipmap: true, isSetKTX2SRGBTransferFunc: true, imageDecoder }));
      // prune: reorder and quantize leave the old accessors behind, which would
      // otherwise be written too (the file would grow instead of shrinking).
      await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
      const out = await io.writeBinary(doc);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, out);
      parentPort.postMessage({ uri: t.uri, in: fs.statSync(src).size, out: out.byteLength });
    } catch (e) {
      parentPort.postMessage({ uri: t.uri, error: e.message });
    }
  });
}
