// The scene's matrices, updated once a frame, without redoing the work for
// what stands still.
//
// three's updateMatrixWorld recomposes every object's local matrix from its
// position, rotation and scale each frame, then multiplies it into the
// world matrix of everything below: some 20 000 objects in the city, of
// which only a few hundred move (people, cars, doors). Here a local matrix
// is recomposed only when its position, quaternion or scale changed since
// it was last composed; when it did not, and the parent's world matrix did
// not change either, the world matrix stays as it is. The arithmetic is
// three's own, so the matrices are the same to the bit; only the repeated
// work goes. (A matrix written by hand while matrixAutoUpdate is on would
// survive here until the object moves, where three would overwrite it the
// next frame: nothing in the game does that.) Hidden things are kept up to
// date too: game code reads their matrices (raycasts, boxes).

import { Object3D } from 'three';

function updateMatrixWorld(force) {
  // (A sleeping group, see Batcher.sleep: nothing in it moves.)
  if (this.matrixFrozen === true) return;
  // (a box of the chunker's cells, see chunker.js binTree: nothing in it
  // moves on its own, it follows its source; brought up to date when
  // built and whenever the source moves)
  if (this.matrixStatic === true && force !== true && this.matrixWorldNeedsUpdate !== true) return;
  // A group marked freezeHidden (an interior nobody is in: thousands of
  // objects) is brought up to date once after it is hidden, then left as
  // it is until it shows again or its parent moves.
  if (this.freezeHidden === true) {
    if (this.visible) this._hiddenDone = false;
    else if (this._hiddenDone === true && !force) return;
    else { this._hiddenDone = true; force = true; }
  }
  if (this.matrixAutoUpdate) {
    const p = this.position, q = this.quaternion, s = this.scale;
    let c = this._lastTRS;
    if (c === undefined) c = this._lastTRS = new Float64Array(10).fill(NaN);
    if (this.pivot !== null || c[0] !== p.x || c[1] !== p.y || c[2] !== p.z || c[3] !== q._x || c[4] !== q._y || c[5] !== q._z || c[6] !== q._w || c[7] !== s.x || c[8] !== s.y || c[9] !== s.z) {
      c[0] = p.x; c[1] = p.y; c[2] = p.z; c[3] = q._x; c[4] = q._y; c[5] = q._z; c[6] = q._w; c[7] = s.x; c[8] = s.y; c[9] = s.z;
      this.updateMatrix();
    }
  }
  if (this.matrixWorldNeedsUpdate || force) {
    if (this.matrixWorldAutoUpdate === true) {
      if (this.parent === null) this.matrixWorld.copy(this.matrix);
      else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    }
    this.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const children = this.children;
  for (let i = 0, l = children.length; i < l; i++) children[i].updateMatrixWorld(force);
}

// ---- Whole trees left alone ------------------------------------------------
// The walk above still visits every object of the scene each frame to find
// out that nothing moved: some 7 000 of them, each a handful of reads
// scattered in memory (its position, rotation and scale, the copy they are
// compared with, its children), about half a microsecond apiece once the
// game's update has gone through the caches. Two kinds of the scene's
// children are known not to have changed, and their trees are passed over:
//
// - the photographed city (stillTree: the far blocks, the Presqu'île's
//   blocks and their tops, the window reliefs, the landmarks). Nothing in
//   them moves once they are in place: things are set where they go before
//   being added. The tree is walked again, as before, when its own place
//   changed or something was added to it or taken from it anywhere inside
//   (Object3D add/remove, see emptyBranches.js touchHooks).
// - a passer-by the game did not touch this frame (see peds.js: out of the
//   view, posed one frame in four, the other three neither posed nor
//   placed: stillAt(root)). Anything added to or taken from the tree
//   afterwards, or a matrix to be redone at its root, cancels it.
//
// Only in the frame's walk of the whole scene (sceneMatrices); a walk of
// such a tree asked for anywhere else goes through it as before. The
// matrices are the ones the full walk would leave, to the bit (proof:
// matrixStill.check compares them each frame).
export const matrixStill = { on: true, frame: 1, trees: 0, peds: 0, check: null }; // (check(tree): proofs)

// (the passer-by's tree, whose matrices stand as the full walk would leave
// them, untouched since by the game this frame)
export function stillAt(root) { root._stillF = matrixStill.frame; }
export function stillTree(root) { root.stillTree = true; root._stillDirty = true; }
// (something added or taken under o: its tree walked again)
export function stillTouched(o) {
  while (o.parent !== null && o.parent.isScene !== true) o = o.parent;
  if (o._stillF !== undefined && o._stillF !== 0) o._stillF = 0;
  if (o.stillTree === true) o._stillDirty = true;
}

// Its own place, scale and turn as last composed, its matrix not to be redone?
function placed(o) {
  if (o.matrixWorldNeedsUpdate === true || o.matrixAutoUpdate !== true || o.pivot !== null) return false;
  const p = o.position, q = o.quaternion, s = o.scale, c = o._lastTRS;
  return c !== undefined && c[0] === p.x && c[1] === p.y && c[2] === p.z && c[3] === q._x && c[4] === q._y && c[5] === q._z && c[6] === q._w && c[7] === s.x && c[8] === s.y && c[9] === s.z;
}

// The frame's walk of the scene (Graphics.render).
export function sceneMatrices(scene) {
  const S = matrixStill;
  if (!S.on || Object3D.prototype.updateMatrixWorld !== updateMatrixWorld || !placed(scene)) { scene.updateMatrixWorld(); S.frame++; return; }
  const f = S.frame, ch = scene.children, check = S.check;
  S.trees = S.peds = 0;
  try {
    for (let i = 0, l = ch.length; i < l; i++) {
      const c = ch[i];
      if (c._stillF === f && placed(c)) { S.peds++; if (check) check(c); continue; }
      if (c.stillTree === true) {
        if (c._stillDirty !== true && placed(c)) { S.trees++; if (check) check(c); continue; }
        c._stillDirty = false;
      }
      c.updateMatrixWorld(false);
    }
  } finally { S.frame++; }
}

// (Calling updateMatrix() by hand still works: it sets
// matrixWorldNeedsUpdate, which is honoured below as before.) Off: three's
// own again (comparisons).
const threes = Object3D.prototype.updateMatrixWorld;
export function installMatrixUpdate(on = true) {
  Object3D.prototype.updateMatrixWorld = on ? updateMatrixWorld : threes;
}
