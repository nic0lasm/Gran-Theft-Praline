// Branches of the scene that draw nothing, left out of every view.
//
// A passer-by is a tree of some twenty objects (the rig's joints, the body
// parts) and a car one of ten or more; the batcher draws their parts (they
// keep only a zero layer mask, see batcher.js), so most of these trees hold
// nothing that draws itself any more. three still walks every one of their
// objects in each view it draws (main view, sun's shadow map, probe,
// mirrors): some 6 000 objects a view in a busy street, for nothing.
//
// The largest branches with nothing to draw (no mesh, line, point cloud,
// sprite or light with a layer mask, shown or not) are listed for each of
// the scene's children known to hold such branches; while the renderer
// draws the scene they are hidden, and shown again right after. Their
// matrices stay up to date (matrices.js updates hidden things too) and the
// game never sees them hidden: only the renderer's walks do. Nothing is
// hidden outside Graphics.render (emptyBranchesEnd drops the frame's list).
//
// A tree's list is kept until something is added to it or taken from it
// (Object3D add/remove) or a layer mask changes in it (the batcher and the
// chunker say so: branchTouched); being shown or hidden does not matter,
// since what is hidden in a branch counts as drawing.
//
// Which of the scene's children hold such branches is found by a walk of a
// few of them each frame (a new passer-by is taken in within a second or
// so); those whose branches save less than half the walk stay out.

import { Object3D } from 'three';

const BUDGET = 1500; // objects of the scene walked a frame looking for new trees
const MIN_EMPTY = 4; // objects in empty branches for a tree to be worth it

export const emptyBranches = { on: true, keep: true, unseen: true, roots: 0, hidden: 0, walks: 0, check: null }; // (keep: the children found not worth it left alone, off for comparisons) // (check(list, camera): proofs)

let scene = null, at = 0, live = false;
const roots = new Map(); // scene child -> its empty branches (null: to be walked again)
// Children walked and found not worth it: not walked again until something
// is added to them, taken from them or a layer mask changes in them
// (branchTouched), which alone can change what the walk finds. (They were
// walked over and over, a whole city's worth of objects every few seconds,
// for the same answer.)
const passed = new WeakSet();
const list = []; // this frame's empty branches
const hid = []; // those hidden by the render under way

// (a LOD picks its level while it is walked: kept)
const draws = (o) => ((o.isMesh === true || o.isLine === true || o.isPoints === true || o.isSprite === true || o.isLight === true) && o.layers.mask !== 0) || o.isLOD === true;

// Whether nothing under o draws; else its largest empty branches are added
// to out.
//
// What is hidden draws nothing either (unseen): a passer-by's gun, phone,
// cup or umbrella, put away most of the time, kept the path down to them
// walked in every view, five objects a passer-by. Such a hidden branch
// holding something that draws is noted (watch) and looked at again each
// frame before the views: shown, its tree's list is made again then.
let watch = null, unseenWas = true;
function walk(o, out) {
  const start = out.length;
  let empty = !draws(o);
  const ch = o.children;
  for (let i = 0, l = ch.length; i < l; i++) {
    const c = ch[i];
    if (c.visible === false && watch !== null) {
      // (left as it is: hidden already; watched if it holds anything)
      const n = out.length, w = watch;
      watch = null;
      if (!walk(c, out)) w.push(c);
      watch = w; out.length = n;
      continue;
    }
    if (walk(c, out)) out.push(c);
    else empty = false;
  }
  if (empty) out.length = start; // (the whole branch goes as one)
  return empty;
}

let counted = 0;
function count(o) {
  counted++;
  const ch = o.children;
  for (let i = 0, l = ch.length; i < l; i++) count(ch[i]);
}

// The scene's child o is under (or o itself), null when not in the scene.
function rootOf(o) {
  while (o && o.parent !== scene) o = o.parent;
  return o || null;
}

// Something changed under o (a child added or taken, a layer mask): its
// tree's list is made again before the next view.
export const touchHooks = []; // (noCasters.js: the same changes count there)
export function branchTouched(o) {
  for (let i = 0; i < touchHooks.length; i++) touchHooks[i](o);
  if (!scene) return;
  const r = rootOf(o);
  if (!r) return;
  if (roots.has(r)) roots.set(r, null);
  else passed.delete(r);
}

const scratch = [], watchScratch = [];
// A few more of the scene's children looked at: worth keeping a list for?
function scan() {
  const ch = scene.children;
  let spent = 0;
  for (let n = 0; n < ch.length && spent < BUDGET; n++) {
    if (at >= ch.length) at = 0;
    const c = ch[at++];
    if (roots.has(c) || (emptyBranches.keep && passed.has(c)) || c.visible === false || c.isBatchedMesh || c.isInstancedMesh || c.userData.chunk) continue;
    scratch.length = 0;
    watch = emptyBranches.unseen ? watchScratch : null;
    if (walk(c, scratch)) scratch.push(c);
    watch = null; watchScratch.length = 0;
    let empty = 0;
    for (let k = 0; k < scratch.length; k++) { counted = 0; count(scratch[k]); empty += counted; }
    counted = 0; count(c);
    spent += counted;
    if (empty >= MIN_EMPTY && empty * 2 >= counted) roots.set(c, null); else passed.add(c);
  }
  scratch.length = 0;
}

// Once a frame, before the views are drawn (after the batcher's sync).
export function emptyBranchesFrame() {
  list.length = 0;
  live = false;
  if (!emptyBranches.on || !scene) return;
  // (unseen switched, comparisons: every list made again)
  if (emptyBranches.unseen !== unseenWas) { unseenWas = emptyBranches.unseen; for (const r of roots.keys()) roots.set(r, null); }
  scan();
  for (const [r, b] of roots) {
    if (r.parent !== scene) { roots.delete(r); continue; }
    let br = b;
    // (something hidden in it shown again: its list made again)
    if (br !== null && br.watch !== null) {
      const w = br.watch;
      for (let i = 0; i < w.length; i++) if (w[i].visible === true) { br = null; break; }
    }
    if (br === null) {
      br = [];
      br.watch = null;
      if (emptyBranches.unseen) { watch = []; br.watch = watch; }
      try { if (walk(r, br)) br.push(r); } finally { watch = null; }
      if (br.watch !== null && br.watch.length === 0) br.watch = null;
      emptyBranches.walks++;
      if (!br.length) { roots.delete(r); continue; } // (nothing empty any more: looked at again by scan)
      roots.set(r, br);
    }
    if (r.visible === false) continue;
    for (let i = 0; i < br.length; i++) list.push(br[i]);
  }
  emptyBranches.roots = roots.size;
  emptyBranches.hidden = list.length;
  live = true;
}

// After the frame's views: nothing stays listed.
export function emptyBranchesEnd() {
  list.length = 0;
  live = false;
}

export function installEmptyBranches(renderer, sc) {
  if (scene) return;
  scene = sc;
  // (a child added or taken anywhere: its tree's list is made again)
  const add = Object3D.prototype.add, remove = Object3D.prototype.remove;
  Object3D.prototype.add = function (...a) { const v = add.apply(this, a); branchTouched(this); return v; };
  Object3D.prototype.remove = function (...a) { const v = remove.apply(this, a); branchTouched(this); return v; };
  const render = renderer.render;
  let inside = false;
  renderer.render = function (s, camera) {
    if (s !== scene || inside || !live || !list.length) return render.call(this, s, camera);
    inside = true;
    const from = hid.length;
    for (let i = 0, l = list.length; i < l; i++) { const o = list[i]; if (o.visible) { o.visible = false; hid.push(o); } }
    if (emptyBranches.check) emptyBranches.check(hid.slice(from), camera);
    try {
      return render.call(this, s, camera);
    } finally {
      for (let i = from, l = hid.length; i < l; i++) hid[i].visible = true;
      hid.length = from;
      inside = false;
    }
  };
}
