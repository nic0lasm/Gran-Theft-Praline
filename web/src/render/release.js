// The copy of a texture's pixels that the page keeps once they are on the
// GPU, let go: three.js holds on to them in case it has to send them
// again, which these textures never ask for (the ground map is painted
// once; a photographed block's textures are thrown away with the block and
// loaded afresh if it comes back). Some 150 MB for the ground map at 3 px a
// metre, as much again for the blocks near the camera.
//
// Only for a texture nothing changes after it is sent (no needsUpdate
// later, no clone with other settings): it would be sent empty.

const release = (t) => {
  t.onUpdate = null;
  if (t.isCompressedTexture) {
    for (const m of t.mipmaps || []) m.data = null;
  } else if (t.image && t.image.data) {
    t.image = { width: t.image.width, height: t.image.height, data: null };
  }
};

// Let t's pixels go once sent (now, if they already are).
export function releaseAfterUpload(t, renderer = null) {
  if (!t) return;
  if (renderer && t.version > 0 && renderer.properties.get(t).__version === t.version) { release(t); return; }
  t.onUpdate = release;
}

// The same for a mesh's vertices: an attribute (or index) of a mesh that
// never changes, its array let go once on the GPU (an empty one of the
// same kind in its place; `count` stays). Nothing may read it on the CPU
// afterwards (rays, bounds: compute them before), nor change it.
const freeArray = function () {
  this.array = new this.array.constructor(0);
  this.onUploadCallback = () => {};
};
export function freeAfterUpload(a) {
  if (!a || a.isInterleavedBufferAttribute || a.onUploadCallback === freeArray) return;
  a.onUpload(freeArray);
}

// Sends a geometry's attributes and index to the GPU now (a draw of one
// triangle into a 1×1 target), for one that may not be drawn for a while
// but whose arrays should go (freeAfterUpload).
let _up = null;
export function uploadNow(renderer, THREE, geo) {
  if (!_up) {
    const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera();
    const mesh = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial());
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    scene.add(mesh); scene.matrixWorldAutoUpdate = false;
    _up = { scene, cam, mesh, rt: new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }) };
  }
  // (a geometry of its own each time: three sends a geometry once a frame)
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setIndex(geo.index);
  g.setDrawRange(0, 3);
  g.boundingSphere = new THREE.Sphere(); // (not computed: the arrays may be gone already)
  _up.mesh.geometry = g;
  const prev = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(_up.rt);
  renderer.render(_up.scene, _up.cam);
  renderer.setRenderTarget(prev);
  renderer.shadowMap.autoUpdate = auto;
  // (emptied before dispose, which would delete the buffers it names)
  for (const k of Object.keys(g.attributes)) g.deleteAttribute(k);
  g.setIndex(null);
  g.dispose();
}
