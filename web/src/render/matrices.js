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

// (Calling updateMatrix() by hand still works: it sets
// matrixWorldNeedsUpdate, which is honoured below as before.) Off: three's
// own again (comparisons).
const threes = Object3D.prototype.updateMatrixWorld;
export function installMatrixUpdate(on = true) {
  Object3D.prototype.updateMatrixWorld = on ? updateMatrixWorld : threes;
}
