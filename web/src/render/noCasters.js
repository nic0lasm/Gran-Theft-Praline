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
// What makes a caster changes rarely, and is watched: a child added or
// taken, a layer mask (emptyBranches.js branchTouched), and castShadow
// itself, an accessor here: turned on inside a listed branch, it drops that
// tree's list. (An object made before this was installed keeps castShadow
// as a field of its own that no one watches: it counts as a caster.)

import { Object3D } from 'three';
import { touchHooks } from './emptyBranches.js';

const BUDGET = 1500; // objects of the scene walked a frame looking for new trees
const MIN_NODES = 4; // objects without a caster for a tree to be worth a list

export const noCasters = { on: true, roots: 0, hidden: 0, walks: 0, check: null }; // (check(list): proofs)

let scene = null, at = 0, live = false;
const roots = new Map(); // scene child -> its branches without a caster (null: to be walked again)
const passed = new WeakSet(); // walked, not worth it, until touched
const list = []; // this frame's branches
const has = Object.prototype.hasOwnProperty;

const casts = (o) => (o.isMesh === true || o.isLine === true || o.isPoints === true) && o.layers.mask !== 0 && (o.castShadow || has.call(o, 'castShadow'));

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
function mark(br, on) { for (let i = 0; i < br.length; i++) br[i]._ncb = on; }
function touched(o) {
  if (!scene) return;
  const r = rootOf(o);
  if (!r) return;
  const b = roots.get(r);
  if (b !== undefined) { if (b) mark(b, false); roots.set(r, null); } else passed.delete(r);
}
// (castShadow turned on: only a listed branch's tree has to be walked again)
function castOn(o) {
  for (let p = o; p; p = p.parent) if (p._ncb === true) { touched(p); return; }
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
  list.length = 0;
  live = false;
  if (!noCasters.on || !scene) return;
  scan();
  for (const [r, b] of roots) {
    if (r.parent !== scene) { if (b) mark(b, false); roots.delete(r); continue; }
    let br = b;
    if (br === null) {
      br = [];
      if (walk(r, br)) br.push(r);
      noCasters.walks++;
      if (!br.length) { roots.delete(r); continue; }
      mark(br, true);
      roots.set(r, br);
    }
    if (r.visible === false) continue;
    for (let i = 0; i < br.length; i++) list.push(br[i]);
  }
  noCasters.roots = roots.size;
  noCasters.hidden = list.length;
  live = true;
}
export function noCastersEnd() { list.length = 0; live = false; }

export function installNoCasters(renderer, sc) {
  if (scene) return;
  scene = sc;
  // castShadow watched (an accessor over a field: the same values read back)
  Object.defineProperty(Object3D.prototype, 'castShadow', {
    configurable: true,
    get() { return this._cs; },
    set(v) { const was = this._cs; this._cs = v; if (v && !was && scene) castOn(this); },
  });
  touchHooks.push(touched);
  const sm = renderer.shadowMap, render = sm.render;
  const hid = [];
  sm.render = function (...a) {
    if (!live || !list.length || a[1] !== scene) return render.apply(this, a);
    const from = hid.length;
    for (let i = 0, l = list.length; i < l; i++) { const o = list[i]; if (o.visible) { o.visible = false; hid.push(o); } }
    if (noCasters.check) noCasters.check(hid.slice(from));
    try { return render.apply(this, a); } finally {
      for (let i = from, l = hid.length; i < l; i++) hid[i].visible = true;
      hid.length = from;
    }
  };
}
