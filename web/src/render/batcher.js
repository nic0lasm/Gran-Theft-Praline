// Draw-call batching for things that move and share a material: people
// (one material for everybody), car parts (glass, trim, chrome, tyres…).
// Their meshes stay in the scene graph, so animation, parenting and game
// logic are untouched, but they are drawn by one BatchedMesh per material:
// a single multi-draw call per pass (main, shadow, reflections) instead of
// one call per mesh.
//
// The source meshes are found by a periodic scan of what is visible, so
// nothing has to register them; until a new mesh is picked up it simply
// draws itself. Batched: materials given to allow(), and any plain opaque
// material shared by several meshes (no shader patch: a patched shader may
// read modelMatrix, which a batch does not set). Materials tagged
// userData.batchGroup share one batch whatever their colour (car paint):
// each instance takes its own material's colour, or with
// userData.batchEmissive its own emissive intensity (car lamps: lit,
// braking or off, one batch for every car). Materials that are only a
// colour, a roughness and a metalness (bumpers, wheels, tools, shoes: some
// fifty of them in a street) share one batch as well (looks, below): a
// draw for all of them, where each was one in every view.
//
// A source is hidden from every camera through its layer mask (its
// `visible` flag keeps its meaning for the game) and comes back on its own
// when it changes material (burnt car, broken glass) or leaves the scene for
// good. Mirrored meshes (wheels on the left) use a mirrored copy of their
// geometry, since a batch cannot flip triangle winding per instance.

import * as THREE from 'three';
import { fastCulling } from './batchCull.js';
import { lodRoom } from './batchLod.js';
import { branchTouched } from './emptyBranches.js';
import { snowOn } from '../world/snowFx.js';

const SCAN_OBJECTS = 600; // objects of the scene walked a frame looking for new meshes (scanSome: the visible scene, some 7 000, in a quarter of a second)
const TRACK_MS = 3; // milliseconds a frame for taking in what a scan found
const DETACHED_FRAMES = 240; // out of the scene this long: give its slot back
const AUTO_MIN = 4; // meshes sharing a plain material before it gets a batch
// A batch grows by doubling, each time copying and sending all it holds
// again: past this size the next meshes of its kind open another batch, so
// no growth costs more than a few milliseconds in play (people's bodies
// alone reached a million vertices, and each doubling froze the frame).
const CAP_VERTS = 1 << 18, CAP_INDICES = 1 << 21;
const _m4 = new THREE.Matrix4(), _flip = new THREE.Matrix4().makeScale(-1, 1, 1), _c = new THREE.Color();

// The batch of an emissive group: the instance colour scales the glow, not
// the surface (which keeps the material's own colour).
function emissiveTemplate(mat) {
  mat.emissiveIntensity = 1;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_BATCHING_COLOR\n  totalEmissiveRadiance *= vColor.r;\n#endif');
  };
  mat.customProgramCacheKey = () => 'batch-emissive';
  return mat;
}
const own = (m, k) => Object.prototype.hasOwnProperty.call(m, k);

// ---- Looks: plain materials drawn together -------------------------------
// A standard material that is nothing but a colour, a roughness and a
// metalness: each instance carries its own in the batch's colour texture,
// the last two packed in its alpha (thousandths and hundredths: a material
// that does not fall on them keeps a batch of its own), and the shader
// reads them back. The rest is three's own, so the picture is the same.
const TEXTURES = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap', 'lightMap', 'displacementMap', 'envMap'];
const LOOK = 'look';
const R_STEPS = 1000, M_STEPS = 100;
const packLook = (m) => Math.round(m.roughness * R_STEPS) + (R_STEPS + 1) * Math.round(m.metalness * M_STEPS);
const whole = (x) => Math.abs(x - Math.round(x)) < 1e-6;
export const looks = { on: true }; // (off for comparisons, before the game starts)
function isLook(m) {
  if (!looks.on || m.type !== 'MeshStandardMaterial' || m.vertexColors || m.transparent || m.side !== THREE.FrontSide || m.flatShading || m.wireframe) return false;
  if (m.emissive.r !== 0 || m.emissive.g !== 0 || m.emissive.b !== 0) return false;
  if (m.opacity !== 1 || m.alphaTest !== 0 || m.alphaHash || m.alphaToCoverage || m.blending !== THREE.NormalBlending || !m.depthWrite || !m.depthTest || m.depthFunc !== THREE.LessEqualDepth || !m.colorWrite) return false;
  if (m.polygonOffset || !m.fog || m.dithering || !m.toneMapped || !m.visible || m.envMapIntensity !== 1 || m.shadowSide !== null || m.stencilWrite || m.clippingPlanes) return false;
  for (let i = 0; i < TEXTURES.length; i++) if (m[TEXTURES[i]]) return false;
  if (own(m, 'onBeforeCompile') || own(m, 'customProgramCacheKey')) return false;
  for (const k in m.userData) return false; // (something else has an eye on it)
  return m.roughness >= 0 && m.roughness <= 1 && m.metalness >= 0 && m.metalness <= 1 && whole(m.roughness * R_STEPS) && whole(m.metalness * M_STEPS);
}
function lookGeometry(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  return !!p && !!n && p.itemSize === 3 && n.itemSize === 3 && !p.normalized && !n.normalized && p.array.constructor === Float32Array && n.array.constructor === Float32Array;
}
function lookTemplate() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });
  mat.name = LOOK;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;')
      .replace('#include <roughnessmap_fragment>', `float lookA = floor( vColor.a + 0.5 ), lookM = floor( lookA / ${R_STEPS + 1}.0 );\nfloat roughnessFactor = ( lookA - lookM * ${R_STEPS + 1}.0 ) / ${R_STEPS}.0;`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = lookM / ${M_STEPS}.0;`);
  };
  mat.customProgramCacheKey = () => 'batch-look';
  return mat;
}
// (what a batch of looks keeps of a geometry: no texture, no uv)
function lookLayout(geo) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', geo.attributes.position);
  g.setAttribute('normal', geo.attributes.normal);
  if (geo.index) g.setIndex(geo.index);
  return g;
}

// x -> -x, with triangles turned back the right way round.
function mirrored(src) {
  const g = src.clone();
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
  if (n) for (let i = 0; i < n.count; i++) n.setX(i, -n.getX(i));
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i + 2 < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
  } else {
    for (const k of Object.keys(g.attributes)) {
      const at = g.attributes[k], s = at.itemSize, arr = at.array;
      for (let i = 0; i + 2 < at.count; i += 3) {
        for (let c = 0; c < s; c++) { const t = arr[(i + 1) * s + c]; arr[(i + 1) * s + c] = arr[(i + 2) * s + c]; arr[(i + 2) * s + c] = t; }
      }
    }
  }
  g.boundingBox = null; g.boundingSphere = null;
  return g;
}

// Slot sizes go by steps of ~19 %, so a freed slot fits the next person.
function bucket(n) {
  let b = 64;
  while (b < n) b = Math.ceil(b * 1.19 / 16) * 16;
  return b;
}

// (vertices and indices a slot keeps: room for the simplified versions
// after it, unless it never gets any)
function room(geo) {
  const n = geo.attributes.position.count, ni = geo.index ? geo.index.count : 0;
  return geo.userData.noLod ? [n, ni] : lodRoom(n, ni);
}

function signature(geo) {
  const names = Object.keys(geo.attributes).sort();
  return names.map((n) => {
    const a = geo.attributes[n];
    return `${n}${a.itemSize}${a.array.constructor.name}${a.normalized ? 'n' : ''}`;
  }).join(',') + (geo.index ? '|i' : '|n');
}

// Whether anything under o draws itself (not through a batch), shown or not.
function drawsItself(o) {
  if ((o.isMesh || o.isLine || o.isPoints || o.isSprite || o.isLight) && o.layers.mask !== 0) return true;
  for (const c of o.children) if (drawsItself(c)) return true;
  return false;
}

class Batch {
  constructor(scene, material, geo, castShadow, receiveShadow, colored, look = false) {
    this.colored = colored;
    this.look = look; // (its instances' colours are written when they come in, and by watchLooks)
    // Small to start with, doubled as needed (there are dozens of batches).
    this.verts = 4096;
    this.indices = geo.index ? 8192 : 0;
    this.instances = 32;
    this.mesh = new THREE.BatchedMesh(this.instances, this.verts, this.indices || undefined, material);
    // Colour texture from the start (white), not at the first setColorAt:
    // the shader a batch is compiled with ahead of time stays its own.
    if (colored || look) this.mesh._initColorsTexture();
    if (look) this.mesh._initializeGeometry(lookLayout(geo));
    fastCulling(this.mesh);
    this.mesh.frustumCulled = false; // its own bounds go stale as people walk: cull per instance
    this.mesh.perObjectFrustumCulled = true;
    this.mesh.castShadow = castShadow;
    this.mesh.receiveShadow = receiveShadow;
    this.mesh.raycast = () => {};
    this.mesh.name = 'batch:' + (material.name || material.type);
    this.mesh.renderOrder = 0;
    this.mesh.userData.batch = true;
    this.mesh.matrixAutoUpdate = false;
    this.used = 0; // vertices reserved so far
    this.usedIdx = 0;
    this.free = []; // geometry ids no longer used, kept as reusable slots
    this.geos = new Map(); // source geometry -> { id, refs, pv, nv, reserved }
    this.live = 0;
    scene.add(this.mesh);
  }

  grow(verts, indices) {
    const m = this.mesh;
    let v = this.verts, i = this.indices;
    while (v < this.used + verts) v *= 2;
    while (this.indices && i < this.usedIdx + indices) i *= 2;
    if (v !== this.verts || i !== this.indices) {
      m.setGeometrySize(v, this.indices ? i : v * 2);
      this.verts = v; this.indices = i;
    }
  }

  // Room left for this geometry here (see CAP_VERTS)?
  fits(geo) {
    if (!this.used || this.geos.has(geo)) return true;
    const n = geo.attributes.position.count, ni = geo.index ? geo.index.count : 0;
    for (const f of this.free) if (f.reserved >= n && f.reservedIdx >= ni) return true;
    const [rn, rni] = room(geo);
    return this.used + bucket(rn) <= CAP_VERTS && (!ni || this.usedIdx + bucket(rni) <= CAP_INDICES);
  }

  // A slot for this geometry: a shared one already in, a free one big
  // enough, or a new one.
  acquire(geo) {
    let rec = this.geos.get(geo);
    if (rec) { rec.refs++; return rec; }
    const n = geo.attributes.position.count, ni = geo.index ? geo.index.count : 0;
    let best = -1;
    for (let k = 0; k < this.free.length; k++) {
      const f = this.free[k];
      if (f.reserved >= n && f.reservedIdx >= ni && (best < 0 || f.reserved < this.free[best].reserved)) best = k;
    }
    if (best >= 0) {
      const f = this.free.splice(best, 1)[0];
      this.mesh.setGeometryAt(f.id, geo);
      rec = { id: f.id, reserved: f.reserved, reservedIdx: f.reservedIdx };
    } else {
      // (with room for its simplified versions after it, batchLod.js)
      const [rn, rni] = room(geo);
      const reserved = bucket(rn), reservedIdx = ni ? bucket(rni) : 0;
      this.grow(reserved, reservedIdx);
      const id = this.mesh.addGeometry(geo, reserved, ni ? reservedIdx : -1);
      this.used += reserved; this.usedIdx += reservedIdx;
      rec = { id, reserved, reservedIdx };
    }
    rec.refs = 1;
    rec.pv = geo.attributes.position.version;
    rec.nv = geo.attributes.normal ? geo.attributes.normal.version : 0;
    rec.geo = geo;
    this.geos.set(geo, rec);
    return rec;
  }

  release(geo) {
    const rec = this.geos.get(geo);
    if (!rec || --rec.refs > 0) return;
    this.geos.delete(geo);
    this.free.push({ id: rec.id, reserved: rec.reserved, reservedIdx: rec.reservedIdx });
  }

  addInstance(geoId) {
    const m = this.mesh;
    if (this.live >= this.instances) {
      this.instances *= 2;
      m.setInstanceCount(this.instances);
    }
    this.live++;
    return m.addInstance(geoId);
  }

  removeInstance(id) {
    this.mesh.deleteInstance(id);
    this.live--;
  }
}

export class Batcher {
  constructor(scene) {
    this.scene = scene;
    this.materials = new Set(); // allowed even with a patched shader
    this.excluded = []; // lists of objects that must keep drawing themselves
    this.batches = new Map();
    this.entries = new Map(); // source mesh -> entry
    this.counts = new Map(); // batchGroup or material -> entries using it
    this.scanAt = 0; // (scanSome: next child of the scene to walk)
    this.bySrc = new Map(); // source geometry -> its entries (for dispose)
    this.list = []; // the same entries, for a fast loop
    this.templates = new Map(); // batchGroup -> white copy of the material
    this.looked = new Map(); // material drawn as a look -> { n: its entries, r, g, b, a: as last written }
    this.mirrors = new WeakMap(); // geometry -> mirrored copy
    this.frame = 0;
    this.todo = []; // meshes a scan found, taken in a few at a time
    this.enabled = true;
    this.sleeping = new Set(); // groups asleep (see sleep)
    this.sleepShown = true; // (false: only groups drawn wholly by batches sleep, as before: comparisons)
    this.sleepOn = true;
    this.toPark = []; // entries taken in under a sleeping group (see park)
    this.parkOn = true; // (false: they stay in the frame's loop, as before: comparisons)
    this.onDispose = (e) => this.dropGeometry(e.target);
  }

  allow(...mats) { for (const m of mats) if (m) this.materials.add(m); }
  exclude(list) { this.excluded.push(list); }

  // A material that can be drawn by a batch at all.
  plain(m) {
    if (!m || Array.isArray(m) || m.transparent || m.isShaderMaterial || !m.isMeshStandardMaterial && !m.isMeshBasicMaterial && !m.isMeshLambertMaterial && !m.isMeshPhongMaterial) return false;
    if (this.materials.has(m)) return true;
    if ((own(m, 'onBeforeCompile') || own(m, 'customProgramCacheKey')) && !m.userData.batchPatch) return false;
    return !(m.transmission > 0);
  }

  meshOk(o) {
    if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh || o.userData.noBatch) return false;
    if (o.renderOrder !== 0 || o.frustumCulled === false || o.customDepthMaterial || o.customDistanceMaterial) return false;
    if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
    const g = o.geometry;
    // (geometry groups only matter under an array of materials, which is
    // never batched: a single material draws the whole geometry anyway)
    if (!g || !g.attributes.position || Object.keys(g.morphAttributes).length) return false;
    if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity || g.attributes.tangent) return false;
    for (const l of this.excluded) if (l.includes(o) || l.includes(o.parent)) return false;
    return this.plain(o.material);
  }

  groupOf(m) { return m.userData.batchGroup || null; }

  // (a look: with a plain geometry, whatever else it carries)
  lookOf(m, geo) { return !this.groupOf(m) && isLook(m) && lookGeometry(geo); }

  keyOf(mesh, geo) {
    const m = mesh.material;
    if (this.lookOf(m, geo)) return `${LOOK}|${geo.index ? 'i' : 'n'}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}`;
    return `${this.groupOf(m) || m.uuid}|${signature(geo)}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}`;
  }

  batchFor(mesh, geo) {
    const m = mesh.material, group = this.groupOf(m);
    const base = this.keyOf(mesh, geo);
    let key = base, b = this.batches.get(key);
    for (let k = 2; b && !b.fits(geo); k++) b = this.batches.get(key = base + '#' + k);
    if (!b) {
      let mat = m;
      const look = this.lookOf(m, geo);
      if (look) {
        mat = this.templates.get(LOOK);
        if (!mat) this.templates.set(LOOK, mat = lookTemplate());
      } else if (group) {
        mat = this.templates.get(group);
        if (!mat) {
          mat = m.clone();
          if (m.userData.batchEmissive) emissiveTemplate(mat); else mat.color.set(0xffffff);
          // (car paint: each car's own snow on its roof, bonnet and boot, in
          // the alpha of its instance colour: systems/snow.js)
          if (m.userData.batchSnow) snowOn(mat, '(1.0 - vColor.a) * 8.0', 'car', 'USE_COLOR_ALPHA', true);
          this.templates.set(group, mat);
        }
      }
      b = new Batch(this.scene, mat, geo, mesh.castShadow, mesh.receiveShadow, !!group, look);
      this.batches.set(key, b);
    }
    return b;
  }

  // What is on screen gets picked up; hidden things (interiors) wait until
  // they show.
  scan() {
    this.scanFrom(0, Infinity);
    this.scanEnd();
  }

  // The same walk, spread over the frames between two scans: a slice of
  // the scene's children a frame, SCAN_OBJECTS objects or so (the whole
  // walk of some 15 000 objects, with the count of every entry, took up to
  // 18 ms in one frame, three times a second).
  scanSome() {
    const ch = this.scene.children;
    if (this.scanAt === 0) { this.found = []; this.foundCount = new Map(); }
    this.scanAt = this.scanFrom(this.scanAt, SCAN_OBJECTS);
    if (this.scanAt >= ch.length) { this.scanEnd(); this.scanAt = 0; }
  }

  scanFrom(at, budget) {
    const ch = this.scene.children, found = this.found || (this.found = []), count = this.foundCount || (this.foundCount = new Map());
    let n = 0;
    const visit = (o) => {
      n++;
      if (this.entries.has(o) || o.layers.mask === 0 || !this.meshOk(o)) return;
      found.push(o);
      const k = this.groupOf(o.material) || o.material;
      count.set(k, (count.get(k) || 0) + 1);
    };
    while (at < ch.length && n < budget) ch[at++].traverseVisible(visit);
    return at;
  }

  scanEnd() {
    const found = this.found || [], count = this.foundCount || new Map(), had = this.counts;
    const users = (k) => (count.get(k) || 0) + (had.get(k) || 0);
    this.todo = found.filter((o) => this.entries.get(o) === undefined && (this.materials.has(o.material) || users(this.groupOf(o.material) || o.material) >= AUTO_MIN));
    this.found = []; this.foundCount = new Map();
  }

  // A new object (a car just built): its meshes go straight into the
  // batches already made for their kind, before it is first drawn. Drawn by
  // itself until the next scan, a car sent its whole shapes to the GPU for
  // a few frames (20 MB and more, a hitch of 100 ms).
  adopt(root) {
    if (!this.enabled) return;
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      if (this.entries.has(o) || o.layers.mask === 0 || !this.meshOk(o)) return;
      if (this.materials.has(o.material) || this.batches.has(this.keyOf(o, o.geometry))) this.track(o);
    });
  }

  // A few milliseconds' worth of them a frame: a new game or a street of
  // parked cars brings a thousand meshes at once (100 ms and more in one
  // frame); until taken in, they draw themselves.
  trackSome() {
    const todo = this.todo, t0 = performance.now();
    while (todo.length && performance.now() - t0 < TRACK_MS) {
      const o = todo.pop();
      if (this.entries.has(o) || o.layers.mask === 0 || !this.meshOk(o)) continue;
      let q = o.parent;
      while (q && q !== this.scene) q = q.parent;
      if (q) this.track(o);
    }
  }

  // The batches the meshes under root would get once shown (as scan()
  // would pick them, shown or not; with min 1, even alone), made now and
  // empty: their shaders can then be compiled ahead (warmup.js). Returns
  // the keys made.
  prepare(root, min = AUTO_MIN) {
    const made = [], count = new Map(), found = [];
    root.traverse((o) => {
      if (o.isBatchedMesh || !this.meshOk(o) || o.matrixWorld.determinant() < 0) return;
      found.push(o);
      const k = this.groupOf(o.material) || o.material;
      count.set(k, (count.get(k) || 0) + 1);
    });
    for (const o of found) {
      const m = o.material;
      if (!(this.materials.has(m) || (count.get(this.groupOf(m) || m) || 0) >= min)) continue;
      const n = this.batches.size;
      let b;
      try { b = this.batchFor(o, o.geometry); } catch (e) { continue; }
      if (this.batches.size === n) continue;
      made.push([...this.batches.keys()].pop());
      // (its attributes laid out now, as by its first mesh: the shader of a
      // batch without them would be another one, flat shaded)
      if (!b.mesh._geometryInitialized) b.mesh._initializeGeometry(o.geometry);
    }
    return made;
  }

  // The batches of every kind of mesh under root that could one day be
  // batched (a material with fewer than AUTO_MIN users today gets a batch
  // when more come: people, parked cars, what the player drops), one per
  // compiled program, geometry layout and shadow flags: its program is the
  // batched one of all of them. Made now, empty, for warmup.js to compile.
  // Returns the keys made.
  prepareKinds(root, programOf) {
    const reps = new Map();
    root.traverse((o) => {
      if (o.isBatchedMesh || !this.meshOk(o) || o.matrixWorld.determinant() < 0) return;
      if (this.batches.has(this.keyOf(o, o.geometry))) return;
      const pr = programOf(o.material);
      const k = this.lookOf(o.material, o.geometry) ? this.keyOf(o, o.geometry) : `${pr || o.material.uuid}|${this.groupOf(o.material) || ''}|${signature(o.geometry)}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}`;
      if (!reps.has(k)) reps.set(k, o);
    });
    return this.prepare({ traverse: (f) => { for (const o of reps.values()) f(o); } }, 1);
  }

  // Those of them still empty, let go (their compiled shaders stay with
  // their materials).
  dropEmpty(keys) {
    for (const k of keys) {
      const b = this.batches.get(k);
      if (!b || b.live > 0 || b.geos.size) continue;
      this.batches.delete(k);
      b.mesh.removeFromParent();
      b.mesh.dispose();
    }
  }

  track(o) {
    const src = o.geometry;
    const flip = o.matrixWorld.determinant() < 0;
    let geo = src;
    if (flip) {
      geo = this.mirrors.get(src);
      if (!geo) { geo = mirrored(src); this.mirrors.set(src, geo); }
    }
    const b = this.batchFor(o, geo);
    let rec;
    try { rec = b.acquire(geo); } catch (e) { o.userData.noBatch = true; return; }
    const inst = b.addInstance(rec.id);
    if (!src.hasEventListener('dispose', this.onDispose)) src.addEventListener('dispose', this.onDispose);
    const e = {
      o, batch: b, geo, src, flip, inst, mat: o.material, cs: o.castShadow, away: 0, mask: o.layers.mask, vis: true,
      pv: src.attributes.position.version, nv: src.attributes.normal ? src.attributes.normal.version : 0,
      last: new Float64Array(16).fill(NaN), at: this.list.length,
    };
    if (b.look) this.wearLook(e);
    this.entries.set(o, e);
    this.list.push(e);
    const ck = this.groupOf(e.mat) || e.mat;
    this.counts.set(ck, (this.counts.get(ck) || 0) + 1);
    let set = this.bySrc.get(src);
    if (!set) this.bySrc.set(src, set = new Set());
    set.add(e);
    o.layers.mask = 0; // drawn by the batch now
    branchTouched(o);
    // (under a group already asleep: it joins the sleepers after its first
    // sync, see park)
    if (this.sleeping.size && this.parkOn) {
      for (let q = o.parent; q; q = q.parent) if (this.sleeping.has(q)) { this.toPark.push(e); break; }
    }
  }

  // An instance's colour, roughness and metalness.
  wearLook(e) {
    let l = this.looked.get(e.mat);
    if (l === undefined) this.looked.set(e.mat, l = { n: 0, r: 0, g: 0, b: 0, a: 0 });
    if (l.n++ === 0) { const c = e.mat.color; l.r = c.r; l.g = c.g; l.b = c.b; l.a = packLook(e.mat); }
    this.writeLook(e, l);
  }
  writeLook(e, l) {
    const t = e.batch.mesh._colorsTexture, d = t.image.data, i = e.inst * 4;
    d[i] = l.r; d[i + 1] = l.g; d[i + 2] = l.b; d[i + 3] = l.a;
    t.needsUpdate = true;
  }

  // Once a frame: a material drawn as a look that changed. Another colour
  // or finish: written to its instances; no longer a look (lit, faded,
  // painted with a picture): they draw themselves until the next scan.
  watchLooks() {
    for (const [m, l] of this.looked) {
      const c = m.color;
      const ok = isLook(m);
      if (ok && c.r === l.r && c.g === l.g && c.b === l.b && packLook(m) === l.a) continue;
      const es = [];
      for (const e of this.entries.values()) if (e.mat === m && e.batch.look) es.push(e);
      if (ok) { l.r = c.r; l.g = c.g; l.b = c.b; l.a = packLook(m); for (const e of es) this.writeLook(e, l); continue; }
      for (const e of es) if (e.asleep) this.wake(e.asleep);
      for (const e of es) if (this.entries.get(e.o) === e) this.untrack(e.o, e);
    }
  }

  untrack(o, e, restore = true) {
    if (e.batch.look) { const l = this.looked.get(e.mat); if (l && --l.n === 0) this.looked.delete(e.mat); }
    e.batch.removeInstance(e.inst);
    e.batch.release(e.geo);
    if (restore) { o.layers.mask = e.mask; branchTouched(o); }
    this.entries.delete(o);
    const ck = this.groupOf(e.mat) || e.mat, cn = (this.counts.get(ck) || 0) - 1;
    if (cn > 0) this.counts.set(ck, cn); else this.counts.delete(ck);
    const set = this.bySrc.get(e.src);
    if (set) { set.delete(e); if (!set.size) this.bySrc.delete(e.src); }
    const l = this.list, last = l.pop();
    if (last !== e) { l[e.at] = last; last.at = e.at; }
  }

  // (by its own entries, not a walk through all of them: people leaving
  // dispose a dozen geometries each, and a walk through thousands of
  // entries for each made a hitch)
  dropGeometry(geo) {
    const set = this.bySrc.get(geo);
    if (set) {
      const es = [...set];
      for (const e of es) if (e.asleep) this.wake(e.asleep);
      for (const e of es) if (this.entries.get(e.o) === e) this.untrack(e.o, e);
    }
    geo.removeEventListener('dispose', this.onDispose);
    const mg = this.mirrors.get(geo);
    if (mg) { mg.dispose(); this.mirrors.delete(geo); }
  }

  // A group whose batched meshes stand still (a parked car: some thirty
  // meshes) can be put to sleep: its instances keep drawing where they are,
  // but the group leaves the frame's work (matrix updates, the renderer's
  // walk through the scene, this sync). When everything it shows is drawn
  // by batches the group is hidden; when a few meshes still draw themselves
  // (a car's contact shadow and tinted glass, transparent) it stays shown
  // for them, frozen where it stands. Its owner wakes it before anything in
  // it changes.
  sleep(root) {
    if (!this.enabled || !this.sleepOn || this.sleeping.has(root) || !root.visible) return false;
    const es = [];
    let ok = true, loose = 0;
    root.traverseVisible((o) => {
      if (!ok || o === root) return;
      const e = this.entries.get(o);
      if (e) { if (!e.vis || e.asleep) ok = false; else es.push(e); } else if ((o.isLine || o.isPoints || o.isSprite || o.isLight) && o.layers.mask !== 0) ok = false;
      else if (o.isMesh && o.layers.mask !== 0) { if (this.sleepShown) loose++; else ok = false; }
    });
    if (!ok || !es.length) return false;
    for (const e of es) {
      const l = this.list, last = l.pop();
      if (last !== e) { l[e.at] = last; last.at = e.at; }
      e.asleep = root;
    }
    root.userData.sleepEntries = es;
    root.userData.sleepShown = loose > 0;
    if (!loose) root.visible = false;
    else {
      // (shown for a few meshes: the branches that only hold batched ones
      // are hidden, the renderer's walks skip them, some fifty objects a car
      // in every pass: main view, shadows, probe, mirrors)
      const hid = [];
      const walk = (o) => {
        for (const c of o.children) {
          if (!c.visible) continue;
          if (drawsItself(c)) walk(c);
          else { c.visible = false; c.userData.sleepHid = true; hid.push(c); }
        }
      };
      walk(root);
      root.userData.sleepHid = hid;
    }
    root.matrixFrozen = true;
    this.sleeping.add(root);
    return true;
  }

  wake(root) {
    if (!this.sleeping.delete(root)) return;
    root.visible = true;
    const hid = root.userData.sleepHid;
    if (hid) {
      for (const c of hid) if (c.userData.sleepHid) { c.visible = true; c.userData.sleepHid = false; }
      root.userData.sleepHid = null;
    }
    root.userData.sleepShown = false;
    root.matrixFrozen = false;
    for (const e of root.userData.sleepEntries) {
      e.asleep = null; e.parked = false;
      if (this.entries.get(e.o) !== e) continue;
      e.at = this.list.length;
      this.list.push(e);
    }
    root.userData.sleepEntries = null;
  }

  // Once per frame, after the scene's matrices were updated.
  sync() {
    if (!this.enabled) return;
    // (a full walk on the first frame: a new game's whole street at once)
    if (this.frame++ === 0) this.scan(); else this.scanSome();
    if (this.todo.length) this.trackSome();
    this.watchLooks();
    const scene = this.scene, list = this.list;
    // (a sleeper taken out of the scene stops drawing)
    for (const r of this.sleeping) {
      let q = r.parent;
      while (q && q !== scene) q = q.parent;
      if (!q) this.wake(r);
    }
    // (whether a parent is in the scene and shown all the way up, worked
    // out once a frame for each: a car's forty parts share theirs)
    const F = this.frame;
    const up = (q) => {
      if (q === scene) return 2;
      if (q._bF === F) return q._bS;
      let s = q.parent ? up(q.parent) : 0;
      if (s === 2 && !q.visible) s = 1;
      q._bF = F; q._bS = s;
      return s;
    };
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i], o = e.o, b = e.batch, m = b.mesh;
      // Changed material, geometry or shadow flag: let it draw itself.
      if (o.material !== e.mat || o.geometry !== e.src || o.castShadow !== e.cs) { this.untrack(o, e); continue; }
      // In the scene and visible all the way up?
      const st = o.parent ? up(o.parent) : 0;
      let vis = o.visible && st === 2;
      const inScene = st !== 0;
      if (!inScene) {
        vis = false;
        if (++e.away > DETACHED_FRAMES) { this.untrack(o, e); continue; }
      } else e.away = 0;
      if (vis !== e.vis) { e.vis = vis; m.setVisibleAt(e.inst, vis); }
      if (!vis) continue;
      // Copy the matrix only when it moved (most of the city stands still).
      const me = o.matrixWorld.elements, last = e.last;
      let moved = false;
      for (let k = 0; k < 16; k++) if (me[k] !== last[k]) { moved = true; break; }
      if (moved) {
        if ((o.matrixWorld.determinant() < 0) !== e.flip) { this.untrack(o, e); continue; } // picked up again next scan
        for (let k = 0; k < 16; k++) last[k] = me[k];
        m.setMatrixAt(e.inst, e.flip ? _m4.multiplyMatrices(o.matrixWorld, _flip) : o.matrixWorld);
      }
      if (b.colored) {
        const c = o.material.userData.batchEmissive ? _c.setRGB(o.material.emissiveIntensity, 0, 0) : o.material.color;
        if (c.r !== e.cr || c.g !== e.cg || c.b !== e.cb) { e.cr = c.r; e.cg = c.g; e.cb = c.b; m.setColorAt(e.inst, c); }
        const sn = o.material.userData.snow || 0;
        if (sn !== e.sn && o.material.userData.batchSnow && m._colorsTexture) {
          e.sn = sn;
          m._colorsTexture.image.data[e.inst * 4 + 3] = 1 - sn / 8;
          m._colorsTexture.needsUpdate = true;
        }
      }
      // Dented bodywork: copy the new shape in.
      const pa = e.src.attributes.position, na = e.src.attributes.normal;
      if (pa.version !== e.pv || (na && na.version !== e.nv)) {
        e.pv = pa.version; e.nv = na ? na.version : 0;
        if (e.flip) { this.mirrors.delete(e.src); this.untrack(o, e); continue; } // re-mirrored at the next scan
        const rec = b.geos.get(e.geo);
        if (rec && pa.count <= rec.reserved) m.setGeometryAt(rec.id, e.geo);
        else { this.untrack(o, e); o.userData.noBatch = true; }
      }
    }
    if (this.toPark.length) this.park();
  }

  // Meshes taken in by a scan after their group fell asleep (a parked car
  // whose glass or trim only got a batch once enough cars shared it): once
  // drawn where they stand by the sync above, they join the group's
  // sleepers and leave the frame's loop, as if they had been there when it
  // fell asleep. Without this, the cars asleep kept some 7 000 of the
  // 9 000 entries in the loop, each looked at every frame for nothing
  // (nothing under a sleeping group moves: its matrices are frozen, and it
  // is woken before anything in it changes).
  park() {
    const l = this.list;
    for (const e of this.toPark) {
      if (this.entries.get(e.o) !== e || e.asleep) continue;
      let root = null;
      for (let q = e.o.parent; q; q = q.parent) if (this.sleeping.has(q)) { root = q; break; }
      if (!root || !root.userData.sleepEntries) continue;
      const last = l.pop();
      if (last !== e) { l[e.at] = last; last.at = e.at; }
      e.asleep = root; e.parked = true;
      root.userData.sleepEntries.push(e);
    }
    this.toPark.length = 0;
  }

  // Everything awake, and nothing falls asleep (comparisons).
  setSleep(on) {
    this.sleepOn = on;
    if (!on) for (const r of [...this.sleeping]) this.wake(r);
  }

  // Back to one draw per mesh (debug / comparison).
  setEnabled(on) {
    for (const r of [...this.sleeping]) this.wake(r);
    this.enabled = on;
    if (!on) { this.todo = []; for (const e of this.list.slice()) this.untrack(e.o, e); }
    for (const b of this.batches.values()) b.mesh.visible = on;
  }

  stats() {
    let inst = 0, verts = 0;
    for (const b of this.batches.values()) { inst += b.live; verts += b.verts; }
    return { batches: this.batches.size, instances: inst, verts };
  }
}
