// The frustum tests of the chunker's cells, groups and boxes, on flat arrays.
//
// The city is cut in some thousands of cells (chunker.js), and each view
// (the main one, the sun's map, the river's mirror, the probe) asks about
// them, their groups and their boxes one by one. Asked as three asks it,
// each test goes to the object, its user data, its geometry and its world
// matrix, moves the sphere into the world, and when that is out raises it
// by the relief under it and tries again: from the helicopter a quarter of
// the time of a frame went there, most of it waiting for memory. The cells
// stand still. Here every cell, group and box is a number (its `_ni`), its
// sphere in the world, and the one raised by the relief, are kept side by
// side in one array, and a test is six sums over it.
//
// The numbers are the ones three and relief.js work out, in the same order,
// so the answers are the same. (relief.js first tries the highest relief
// round the sphere to give up early: only a short cut, the sphere raised by
// it always reaches further than the one raised by the relief itself.)
//
// They are worked out again when their source moved or its cells changed:
// each source has a version (touchSource), each number the version it was
// worked out for. occlusion.js keeps the cells' boxes the same way.

import { Frustum, Sphere } from 'three';
import { reliefAt, reliefMaxOver } from '../world/relief.js';

// (check(node, object, answer, frustum): each answer handed over, for proofs)
export const cellTest = { nodes: 0, redo: 0, check: null };

const S = 6; // x, y, z, r; raised by the relief: y, r (r < 0: no relief there)
let cap = 4096, count = 0;
let SPH = new Float64Array(cap * S), VER = new Int32Array(cap).fill(-1), SRC = new Int32Array(cap);
const free = [];
let srcVer = new Int32Array(1024), sources = 0, version = 0; // (no version twice: a number given up is used again)
const srcOf = new WeakMap();

// The number of a source of cells (kept as long as it lives).
export function sourceId(o) {
  let s = srcOf.get(o);
  if (s === undefined) {
    s = sources++;
    if (s >= srcVer.length) { const v = new Int32Array(srcVer.length * 2); v.set(srcVer); srcVer = v; }
    srcOf.set(o, s);
  }
  return s;
}
// Its cells moved, or are not the same any more.
export function touchSource(s) { srcVer[s] = ++version; }

export function newNode(s) {
  let i = free.length ? free.pop() : count++;
  if (i >= cap) {
    cap *= 2;
    const a = new Float64Array(cap * S), v = new Int32Array(cap).fill(-1), b = new Int32Array(cap);
    a.set(SPH); v.set(VER); b.set(SRC);
    SPH = a; VER = v; SRC = b;
  }
  VER[i] = -1; SRC[i] = s;
  cellTest.nodes = count - free.length;
  return i;
}
export function freeNode(i) { VER[i] = -1; free.push(i); cellTest.nodes = count - free.length; }
export function versionOf(i) { return srcVer[SRC[i]]; }

// The matrices of a cell worked out again (its source moved: matrices.js
// comes down to it only then).
export function cellMatrixWorld(force) {
  if (force === true || this.matrixWorldNeedsUpdate === true) srcVer[SRC[this._ni]] = ++version;
  Object.getPrototypeOf(this).updateMatrixWorld.call(this, force);
}

// The frustum asked, copied once per turn (newTurn: a frustum object may be
// filled again for the next view).
let turn = 0, frTurn = -1, frOf = null;
const PL = new Float64Array(24);
export function newTurn() { turn++; }
function take(fr) {
  const p = fr.planes;
  for (let k = 0, o = 0; k < 6; k++, o += 4) { const n = p[k].normal; PL[o] = n.x; PL[o + 1] = n.y; PL[o + 2] = n.z; PL[o + 3] = p[k].constant; }
  frOf = fr; frTurn = turn;
}
function sphereIn(x, y, z, r) {
  for (let o = 0; o < 24; o += 4) if (PL[o] * x + PL[o + 1] * y + PL[o + 2] * z + PL[o + 3] < -r) return false;
  return true;
}

const _s = new Sphere(), _g = new Sphere();
function sphereOf(o) {
  if (o.boundingSphere !== undefined) { if (o.boundingSphere === null) o.computeBoundingSphere(); _s.copy(o.boundingSphere); } else {
    if (o.geometry.boundingSphere === null) o.geometry.computeBoundingSphere();
    _s.copy(o.geometry.boundingSphere);
  }
  return _s.applyMatrix4(o.matrixWorld);
}
function redoCell(i, o) {
  cellTest.redo++;
  const s = sphereOf(o), c = s.center, r = s.radius, a = i * S;
  const h = reliefMaxOver(c.x - r, c.z - r, c.x + r, c.z + r) < 0.05 ? 0
    : Math.max(reliefAt(c.x, c.z), reliefAt(c.x + r, c.z), reliefAt(c.x - r, c.z), reliefAt(c.x, c.z + r), reliefAt(c.x, c.z - r));
  SPH[a] = c.x; SPH[a + 1] = c.y; SPH[a + 2] = c.z; SPH[a + 3] = r;
  SPH[a + 4] = c.y + h * 0.5; SPH[a + 5] = h < 0.05 ? -1 : r + h * 0.5 + 1;
  VER[i] = srcVer[SRC[i]];
}

// Is cell i (object o) in the frustum, as three asks it?
export function cellIn(fr, i, o) {
  if (fr !== frOf || turn !== frTurn) take(fr);
  if (VER[i] !== srcVer[SRC[i]]) redoCell(i, o);
  const a = i * S, x = SPH[a], z = SPH[a + 2];
  const v = sphereIn(x, SPH[a + 1], z, SPH[a + 3]) || (SPH[a + 5] >= 0 && sphereIn(x, SPH[a + 4], z, SPH[a + 5]));
  if (cellTest.check) cellTest.check(i, o, v, fr);
  return v;
}

// A group of cells, or a box of them (object o, its cells in
// userData.leaves), wholly out of the frustum? Its sphere encloses its
// cells' spheres, grown by the highest relief under it (a cell's own is
// raised by at most that): out of one plane, each cell is out of it
// whatever would be asked of it.
export function nodeOut(fr, i, o) {
  if (fr !== frOf || turn !== frTurn) take(fr);
  const a = i * S;
  if (VER[i] !== srcVer[SRC[i]]) {
    cellTest.redo++;
    const leaves = o.userData.leaves;
    for (let k = 0; k < leaves.length; k++) { const s = sphereOf(leaves[k]); if (k === 0) _g.copy(s); else _g.union(s); }
    const p = _g.center, r = _g.radius;
    SPH[a] = p.x; SPH[a + 1] = p.y; SPH[a + 2] = p.z;
    SPH[a + 3] = r + Math.max(0, reliefMaxOver(p.x - r, p.z - r, p.x + r, p.z + r)) + 1;
    VER[i] = srcVer[SRC[i]];
  }
  const out = !sphereIn(SPH[a], SPH[a + 1], SPH[a + 2], SPH[a + 3]);
  if (cellTest.check && out) cellTest.check(-1, o, o.userData.leaves, fr);
  return out;
}

// The cell being asked about, for the tests put one over the other on
// Frustum.intersectsObject (chunker.js, shadowCull.js, occlusion.js): its
// number, -1 for any other object.
export let asked = -1;
const inner0 = Frustum.prototype.intersectsObject;
export function ask(inner, fr, i, o) {
  asked = i;
  const v = inner.call(fr, o);
  asked = -1;
  return v;
}
// (three's own test, for the proofs)
export function threeIn(fr, o) { return inner0.call(fr, o); }
