// Branches with nothing that casts a shadow, left out of the sun's map.
//
// three walks the whole scene for the sun's shadow map as it does for the
// view, every object shown, to draw those that cast a shadow. Nearly half
// of what it walks casts none: the far photographed blocks, the cars'
// glass, the shop windows, the blocks' upper photographs... (some two
// thousand objects a frame in a street). Here the largest branches holding
// no caster (no mesh, line or point cloud with castShadow and a layer
// mask; shown or not) are listed for the scene's children, and hidden
// while the sun's map is drawn, shown again right after. Only three's walk
// of that map sees them hidden.
//
// What makes a caster changes rarely: a child added or taken, a layer mask
// (emptyBranches.js branchTouched) drop the tree's list; castShadow, a
// plain field anyone may set, is read again on each listed mesh before the
// map is drawn (a few thousand reads, against the walk of the branches): a
// branch where one casts now is drawn as usual, its tree listed anew.

import { touchHooks } from './emptyBranches.js';

const BUDGET = 1500; // objects of the scene walked a frame looking for new trees
const MIN_NODES = 4; // objects without a caster for a tree to be worth a list

export const noCasters = { on: true, roots: 0, hidden: 0, walks: 0, check: null }; // (check(list): proofs)

let scene = null, at = 0, live = false;
const roots = new Map(); // scene child -> its branches without a caster (null: to be walked again)
const passed = new WeakSet(); // walked, not worth it, until touched
const list = [], meshes = []; // this frame's branches, the meshes in each

const drawn = (o) => o.isMesh === true || o.isLine === true || o.isPoints === true;
const casts = (o) => drawn(o) && o.layers.mask !== 0 && !!o.castShadow;

// Whether nothing under o casts; else its largest such branches go to out.
function walk(o, out) {
  const start = out.length;
  let none = !casts(o);
  const ch = o.children;
  for (let i = 0, l = ch.length; i < l; i++) {
    const c = ch[i];
    if (walk(c, out)) out.push(c);
    else none = false;
  }
  if (none) out.length = start;
  return none;
}
let counted = 0;
function count(o) {
  counted++;
  const ch = o.children;
  for (let i = 0, l = ch.length; i < l; i++) count(ch[i]);
}
function rootOf(o) {
  while (o && o.parent !== scene) o = o.parent;
  return o || null;
}
// (the meshes, lines and point clouds of a branch: castShadow read on them)
function drawnIn(o, out) {
  if (drawn(o)) out.push(o);
  const ch = o.children;
  for (let i = 0, l = ch.length; i < l; i++) drawnIn(ch[i], out);
  return out;
}
function touched(o) {
  if (!scene) return;
  const r = rootOf(o);
  if (!r) return;
  if (roots.has(r)) roots.set(r, null); else passed.delete(r);
}

const scratch = [];
function scan() {
  const ch = scene.children;
  let spent = 0;
  for (let n = 0; n < ch.length && spent < BUDGET; n++) {
    if (at >= ch.length) at = 0;
    const c = ch[at++];
    if (roots.has(c) || passed.has(c) || c.visible === false) continue;
    scratch.length = 0;
    if (walk(c, scratch)) scratch.push(c);
    let none = 0;
    for (let k = 0; k < scratch.length; k++) { counted = 0; count(scratch[k]); none += counted; }
    counted = 0; count(c);
    spent += counted;
    if (none >= MIN_NODES) roots.set(c, null); else passed.add(c);
  }
  scratch.length = 0;
}

// Once a frame, before the views are drawn.
export function noCastersFrame() {
  list.length = 0; meshes.length = 0;
  live = false;
  if (!noCasters.on || !scene) return;
  scan();
  for (const [r, b] of roots) {
    if (r.parent !== scene) { roots.delete(r); continue; }
    let br = b;
    if (br === null) {
      const l = [];
      if (walk(r, l)) l.push(r);
      noCasters.walks++;
      if (!l.length) { roots.delete(r); continue; }
      br = { l, m: l.map((o) => drawnIn(o, [])) };
      roots.set(r, br);
    }
    if (r.visible === false) continue;
    for (let i = 0; i < br.l.length; i++) { list.push(br.l[i]); meshes.push(br.m[i]); }
  }
  noCasters.roots = roots.size;
  noCasters.hidden = list.length;
  live = true;
}
export function noCastersEnd() { list.length = 0; meshes.length = 0; live = false; }

export function installNoCasters(renderer, sc) {
  if (scene) return;
  scene = sc;
  touchHooks.push(touched);
  const sm = renderer.shadowMap, render = sm.render;
  const hid = [];
  sm.render = function (...a) {
    if (!live || !list.length || a[1] !== scene) return render.apply(this, a);
    const from = hid.length;
    for (let i = 0, l = list.length; i < l; i++) {
      const o = list[i];
      if (!o.visible) continue;
      // (one of its meshes casts now: drawn as usual, its tree listed anew)
      const ms = meshes[i];
      let none = true;
      for (let k = 0; k < ms.length; k++) { const m = ms[k]; if (m.castShadow && m.layers.mask !== 0) { none = false; break; } }
      if (!none) { touched(o); continue; }
      o.visible = false; hid.push(o);
    }
    if (noCasters.check) noCasters.check(hid.slice(from));
    try { return render.apply(this, a); } finally {
      for (let i = from, l = hid.length; i < l; i++) hid[i].visible = true;
      hid.length = from;
    }
  };
}
