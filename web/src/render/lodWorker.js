// The simplified versions of a batched geometry (batchLod.js), worked out
// off the main thread: welding and simplifying a car body took 50-80 ms,
// a frame lost each time a new shape came into a batch. The same code as
// it ran there, so the same triangles come out.

import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BufferGeometry, BufferAttribute } from 'three';

self.onmessage = async (ev) => {
  const { id, attrs, index, errors } = ev.data;
  try {
    await MeshoptSimplifier.ready;
    const geo = new BufferGeometry();
    for (const name in attrs) {
      const a = attrs[name];
      geo.setAttribute(name, new BufferAttribute(a.array, a.itemSize, a.normalized));
    }
    if (index) geo.setIndex(new BufferAttribute(index, 1));
    const src = geo.index ? geo : mergeVertices(geo);
    const p = src.attributes.position, P = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { P[i * 3] = p.getX(i); P[i * 3 + 1] = p.getY(i); P[i * 3 + 2] = p.getZ(i); }
    const I = new Uint32Array(src.index.count);
    for (let i = 0; i < I.length; i++) I[i] = src.index.getX(i);
    const lods = [];
    let last = I.length;
    for (const e of errors) {
      const [idx] = MeshoptSimplifier.simplify(I, P, 3, 0, e, ['ErrorAbsolute']);
      // (kept only when it really saves triangles over the previous one)
      if (idx.length > 0 && idx.length < last * 0.8) { lods.push({ e, idx }); last = idx.length; }
    }
    // (a geometry without an index gets its triangles spelt out from the
    // welded vertices: those go back too)
    let welded = null;
    const transfer = lods.map((l) => l.idx.buffer);
    if (!index && lods.length) {
      welded = {};
      for (const name in src.attributes) {
        const a = src.attributes[name];
        welded[name] = { array: a.array, itemSize: a.itemSize, normalized: a.normalized };
        transfer.push(a.array.buffer);
      }
    }
    self.postMessage({ id, lods, welded }, transfer);
  } catch (e) {
    self.postMessage({ id, error: String(e && e.message ? e.message : e) });
  }
};
