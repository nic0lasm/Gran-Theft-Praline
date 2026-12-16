// The photographed models (the blocks and their sharp and ground-floor
// models, the light squares seen from high up, the far hill, the
// monuments) come by the hundred, each with a material of its own that
// differs from the others by its pictures only. three.js draws its opaque
// meshes sorted by material and, each time the next draw takes another
// material, sends that material's every uniform again: some 100 to 150
// such changes a frame for the photographs alone.
//
// Here the models of one kind share one material (a "family": the same
// shader, the same settings, the same kind of vertices), drawn one after
// the other with nothing sent between them; each mesh keeps its own
// pictures (userData.maps) and binds them itself just before it is drawn
// (bindOwn, onBeforeRender), to the texture unit three gave that sampler
// in the shader: three, seeing the same material again, binds nothing.
// Where three does change material (or shader) before the draw, it binds
// the material's pictures, which bindOwn has just set to the mesh's own.
//
// What differed per material beside the pictures (the block of a
// crossfade) is then read per vertex (sliceBlocks.js fadeNear 'farv',
// aSlot). ?sanspartage: one material each, as before (for comparison).

const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const SHARE = !query.has('sanspartage');

// The pictures a mesh keeps for itself.
const OWN = ['map', 'emissiveMap'];
// Not part of a family's settings: what three never sends (names, ids),
// the pictures, the shader patch (its key is).
const SKIP = new Set(['uuid', 'name', 'id', 'version', 'userData', '_listeners', 'onBeforeCompile', 'customProgramCacheKey', 'onBuild', 'onBeforeRender', ...OWN]);

const one = (v) => {
  if (v === null || v === undefined) return '-';
  if (typeof v === 'function') return null;
  if (typeof v !== 'object') return String(v);
  if (v.isColor) return v.getHexString();
  if (v.isVector2 || v.isVector3 || v.isVector4 || v.isEuler || v.isQuaternion) return v.toArray().join(',');
  if (v.isMatrix3 || v.isMatrix4) return v.elements.join(',');
  if (v.isTexture) return v.uuid; // (another picture: shared only if the very same)
  return JSON.stringify(v);
};

// What makes two materials (on two geometries) draw alike but for their
// pictures; null when it cannot be told (then not shared).
function keyOf(mat, geo) {
  try {
    const parts = [mat.type, Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey() : ''];
    for (const k of Object.keys(mat).sort()) {
      if (SKIP.has(k)) continue;
      const s = one(mat[k]);
      if (s === null) return null;
      parts.push(k + '=' + s);
    }
    parts.push('nightK=' + one(mat.userData.nightK), 'dayGlow=' + one(mat.userData.dayGlow));
    for (const k of OWN) {
      const t = mat[k];
      if (!t) { parts.push(k + ':-'); continue; }
      if (t.matrixAutoUpdate) t.updateMatrix();
      parts.push(`${k}:${t.channel}|${t.colorSpace}|${t.isCompressedTexture ? 1 : 0}|${t.matrix.elements.join(',')}`);
    }
    for (const k of Object.keys(geo.attributes).sort()) {
      const a = geo.attributes[k];
      parts.push(`@${k}${a.itemSize}${a.normalized ? 'n' : ''}`);
    }
    if (Object.keys(geo.morphAttributes).length) return null;
    return parts.join(';');
  } catch (e) {
    return null;
  }
}

// Binds a mesh's own pictures where its shared material reads them.
const _gl = { ctx: null, T2D: 0, T0: 0 };
function bindOwn(renderer, scene, camera, geometry, material) {
  // (only under its own material: not under a material put over the scene)
  if (material !== this.material) return;
  const own = this.userData.maps;
  const props = renderer.properties;
  const prog = props.get(material).currentProgram;
  const us = prog ? prog.getUniforms().map : null;
  for (let k = 0; k < own.length; k += 2) {
    const slot = own[k], tex = own[k + 1];
    material[slot] = tex;
    const u = us && us[slot];
    if (!u || u.cache[0] === undefined) continue; // (three binds it: first draw of the shader)
    let tp = props.get(tex);
    if (tp.__webglTexture === undefined || tp.__version !== tex.version) {
      // Not on the GPU yet (a square sent at its first draw): sent now, the
      // picture three had bound to unit 0 put back (initTexture unbinds it).
      const gl = renderer.getContext(), st = renderer.state;
      st.activeTexture(gl.TEXTURE0);
      const was = gl.getParameter(gl.TEXTURE_BINDING_2D);
      renderer.initTexture(tex);
      st.bindTexture(gl.TEXTURE_2D, was, gl.TEXTURE0);
      tp = props.get(tex);
      if (tp.__webglTexture === undefined) continue;
    }
    if (_gl.ctx !== renderer) {
      const gl = renderer.getContext();
      _gl.ctx = renderer; _gl.T2D = gl.TEXTURE_2D; _gl.T0 = gl.TEXTURE0;
    }
    renderer.state.bindTexture(_gl.T2D, tp.__webglTexture, _gl.T0 + u.cache[0]);
  }
}

const families = new Map();
// (the family of a shared material: not in its userData, which clone() copies as JSON)
const familyOf = new WeakMap();
export const SHARED = { families, familyOf };

// Puts a mesh under the family of its material (its pictures kept on the
// mesh); its own material is let go if another stands for it. Nothing when
// sharing is off or the material cannot be told apart safely.
export function shareMaterial(mesh) {
  if (!SHARE || !mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || mesh.isBatchedMesh || Array.isArray(mesh.material)) return false;
  if (mesh.onBeforeRender !== mesh.constructor.prototype.onBeforeRender) return false;
  const mat = mesh.material;
  const key = keyOf(mat, mesh.geometry);
  if (key === null) return false;
  const own = [];
  for (const s of OWN) if (mat[s]) own.push(s, mat[s]);
  let f = families.get(key);
  if (!f) {
    f = { mat, n: 0, key };
    familyOf.set(mat, f);
    families.set(key, f);
  } else if (f.mat !== mat) {
    mat.dispose();
  }
  f.n++;
  mesh.material = f.mat;
  mesh.userData.maps = own;
  mesh.onBeforeRender = bindOwn;
  return true;
}

// The pictures a mesh draws with (its own, shared or not).
export function ownMaps(mesh) {
  if (mesh.userData.maps) return mesh.userData.maps.filter((t, k) => k % 2 === 1);
  return OWN.map((s) => mesh.material[s]).filter(Boolean);
}

// Lets a mesh's material and pictures go (its family's material once no
// mesh draws with it); a material marked userData.keep stays.
export function releaseMaterial(mesh) {
  for (const t of new Set(ownMaps(mesh))) t.dispose();
  const mat = mesh.material, f = familyOf.get(mat);
  if (f) {
    if (--f.n === 0) {
      families.delete(f.key);
      for (const s of OWN) mat[s] = null;
      mat.dispose();
    }
  } else if (!mat.userData.keep) {
    mat.dispose();
  }
}
