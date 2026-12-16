// Street items built outside streetFurniture.js that a car can knock over
// or snap off all the same (systems/debris.js): the benches, the café
// terraces' tables, chairs, parasols and windbreaks. Each registers an
// item { x, z, ry, kind, cy, parts: [{ im, i }], down, setDown(down) } and
// the grid cell it stands in (the physics engine gives it a shape of its
// own there). `version` moves when items are set out or taken in, so that
// the engine builds its walls round them again.

import * as THREE from 'three';

const _m = new THREE.Matrix4();

export function knockExtra(world) {
  return world.knockExtra || (world.knockExtra = { items: [], cells: new Set(), version: 0 });
}

export function addKnock(world, it) {
  const ex = knockExtra(world), g = world.grid;
  it.down = false;
  ex.items.push(it);
  ex.cells.add(g.iz(it.z) * g.w + g.ix(it.x));
  return it;
}

// Its instances hidden in place (shrunk to nothing where they stand: the
// chunker copies them into the cells they had, chunker.js), or back.
export function hideParts(parts, down) {
  for (const e of parts) {
    if (down) {
      e.m0 = e.m0 || new THREE.Matrix4();
      e.im.getMatrixAt(e.i, e.m0);
      e.im.setMatrixAt(e.i, _m.makeScale(0, 0, 0).copyPosition(e.m0));
    } else if (e.m0) e.im.setMatrixAt(e.i, e.m0);
    e.im.instanceMatrix.needsUpdate = true;
  }
}
