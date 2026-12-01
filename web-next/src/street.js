// The street layer: where the photomesh is poor (ground level, trees seen
// from below), it is cut away in the shader and replaced by our own ground,
// lit by the game sun, and our own trees at their surveyed positions.
//
// Inputs (city pipeline, assets/geo/lyon-reel/<zone>/): the ground raster
// (mnt.f32), the 1 m surface codes (sol.png), the street trees (arbres.json).

import * as THREE from 'three/webgpu';
import { Fn, If, Discard, texture, uv, positionWorld, normalGeometry, vec2, vec3, vec4, float, uniform, normalMap, mix } from 'three/tsl';
import { treeKit } from '../../web/src/world/trees.js';

import solUrl from '../../assets/geo/lyon-reel/bellecour/sol.png?url';
import solMetaUrl from '../../assets/geo/lyon-reel/bellecour/sol.json?url';
import treesUrl from '../../assets/geo/lyon-reel/bellecour/arbres.json?url';

// Ground textures (Poly Haven, CC0) in public/, next to the page.
const TEX = new URL(`${import.meta.env.BASE_URL}textures/ground/`, location.href).href;

// Surface codes of sol.json grouped by the ground material we draw.
const ASPHALT = [1, 9, 16, 17];
const PAVING = [2, 7, 14, 3];
const GRAVEL = [6];
const GRASS = [5, 13];
const BUILDING = 3;
// Height of the photomesh cut above the ground along the facades (m): parked
// cars, people and the blurred ground itself go; the facades stay.
const CUT = 3.0;
const CUT_OPEN = 40.0; // more than 4 m from any building
// Monuments kept whole although they stand on open ground: x, z, radius.
const KEEP = [[-102, 578, 9]]; // Louis XIV, place Bellecour

async function loadCodes() {
  const [blob, meta] = await Promise.all([fetch(solUrl).then((r) => r.blob()), fetch(solMetaUrl).then((r) => r.json())]);
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const cv = new OffscreenCanvas(bmp.width, bmp.height);
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0);
  const rgba = cx.getImageData(0, 0, bmp.width, bmp.height).data;
  const codes = new Uint8Array(bmp.width * bmp.height);
  for (let i = 0; i < codes.length; i++) codes[i] = rgba[i * 4];
  return { codes, meta };
}

export async function createStreet(gfx, city) {
  const { codes, meta } = await loadCodes();
  const trees = await fetch(treesUrl).then((r) => r.json());
  const { x0, z0, step, nx, nz } = meta;
  const W = nx * step, H = nz * step;

  // --- how far the photomesh is cut ------------------------------------------
  // Distance to the nearest building (m, chamfer 3-4, up to 8 m): the facade
  // band is kept whole, the pavement next to it is cut low (shop awnings,
  // balconies stay), open ground is cut high (trees, cars, people, kiosks,
  // lamp posts: our own objects replace them).
  const dist = new Float32Array(nx * nz).fill(8);
  for (let i = 0; i < nx * nz; i++) if (codes[i] === BUILDING) dist[i] = 0;
  const pass = (r0, r1, dr, c0, c1, dc) => {
    for (let r = r0; r !== r1; r += dr) {
      for (let c = c0; c !== c1; c += dc) {
        const i = r * nx + c;
        let d = dist[i];
        const pr = r - dr, pc = c - dc;
        if (pr >= 0 && pr < nz) d = Math.min(d, dist[pr * nx + c] + step);
        if (pc >= 0 && pc < nx) d = Math.min(d, dist[r * nx + pc] + step);
        if (pr >= 0 && pr < nz && pc >= 0 && pc < nx) d = Math.min(d, dist[pr * nx + pc] + step * 1.414);
        if (pr >= 0 && pr < nz && c + dc >= 0 && c + dc < nx) d = Math.min(d, dist[pr * nx + c + dc] + step * 1.414);
        dist[i] = d;
      }
    }
  };
  pass(0, nz, 1, 0, nx, 1);
  pass(nz - 1, -1, -1, nx - 1, -1, -1);
  const open = new Set([...ASPHALT, ...PAVING, ...GRAVEL, ...GRASS].filter((k) => k !== BUILDING));
  const cut = new Float32Array(nx * nz);
  for (let i = 0; i < nx * nz; i++) {
    if (!open.has(codes[i]) || dist[i] < 1.5) continue;
    cut[i] = dist[i] < 4 ? CUT : CUT_OPEN;
  }
  const near = (i) => dist[i] < 1.5;
  // Tree crowns: the blurred trees of the photomesh go, ours replace them.
  for (const t of trees) {
    const rad = Math.max(2.5, (t.couronne || 6) * 0.6);
    const top = (t.hauteur || 10) + 2;
    const c0 = Math.floor((t.x - rad - x0) / step), c1 = Math.ceil((t.x + rad - x0) / step);
    const r0 = Math.floor((t.z - rad - z0) / step), r1 = Math.ceil((t.z + rad - z0) / step);
    for (let r = Math.max(0, r0); r <= Math.min(nz - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(nx - 1, c1); c++) {
        const px = x0 + (c + 0.5) * step, pz = z0 + (r + 0.5) * step;
        const i = r * nx + c;
        if (near(i) || codes[i] === BUILDING) continue;
        if ((px - t.x) ** 2 + (pz - t.z) ** 2 <= rad * rad) cut[i] = Math.max(cut[i], top);
      }
    }
  }
  for (const [kx, kz, kr] of KEEP) {
    for (let r = Math.floor((kz - kr - z0) / step); r <= Math.ceil((kz + kr - z0) / step); r++) {
      for (let c = Math.floor((kx - kr - x0) / step); c <= Math.ceil((kx + kr - x0) / step); c++) {
        if (r >= 0 && r < nz && c >= 0 && c < nx && (c + x0 - kx) ** 2 + (r + z0 - kz) ** 2 <= kr * kr) cut[r * nx + c] = 0;
      }
    }
  }
  // One half-float per metre: the height up to which the photomesh is cut.
  const top = new Uint16Array(nx * nz);
  for (let i = 0; i < nx * nz; i++) top[i] = THREE.DataUtils.toHalfFloat(cut[i] > 0 ? city.heights[i] + cut[i] : -1000);
  const cutTex = new THREE.DataTexture(top, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  cutTex.minFilter = cutTex.magFilter = THREE.NearestFilter;
  cutTex.needsUpdate = true;

  // Shader of every photomesh tile: drop what lies under the cut.
  const area = uniform(new THREE.Vector4(x0, z0, W, H));
  const meshColor = (map) =>
    Fn(() => {
      const p = positionWorld;
      const t = vec2(p.x.sub(area.x).div(area.z), p.z.sub(area.y).div(area.w));
      const inside = t.x.greaterThan(0).and(t.x.lessThan(1)).and(t.y.greaterThan(0)).and(t.y.lessThan(1));
      If(inside.and(p.y.lessThan(texture(cutTex, t).r)), () => {
        Discard();
      });
      return texture(map, uv());
    })();
  const adopt = (scene) => {
    scene.traverse((o) => {
      if (!o.isMesh || !o.material.map || o.material.isNodeMaterial) return;
      const old = o.material;
      const m = new THREE.MeshBasicNodeMaterial();
      m.colorNode = meshColor(old.map);
      m.map = old.map; // so the tiles renderer frees it with the tile
      m.fog = true;
      o.material = m;
      old.dispose();
    });
  };

  // --- our ground ----------------------------------------------------------
  // Material weights per metre (asphalt, paving, gravel, grass), linear
  // filtered so the borders blend over a metre instead of stepping.
  const weights = new Uint8Array(nx * nz * 4);
  for (let i = 0; i < nx * nz; i++) {
    const k = codes[i];
    const ch = ASPHALT.includes(k) ? 0 : PAVING.includes(k) ? 1 : GRAVEL.includes(k) ? 2 : GRASS.includes(k) ? 3 : -1;
    if (ch >= 0) weights[i * 4 + ch] = 255;
  }
  const weightTex = new THREE.DataTexture(weights, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
  weightTex.minFilter = weightTex.magFilter = THREE.LinearFilter;
  weightTex.needsUpdate = true;

  const loader = new THREE.TextureLoader();
  const maxAniso = Math.min(16, gfx.renderer.getMaxAnisotropy?.() ?? 8);
  const load = (name, srgb) => {
    const t = loader.load(TEX + name);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const sets = [
    ['asphalt_02', 4.0, [0.82, 0.8, 0.78]],
    ['concrete_pavers_02', 3.0, [1.12, 1.1, 1.08]],
    ['gravel', 2.0, [1.25, 0.82, 0.66]], // the pinkish red gravel of Bellecour
    ['grass_path_3', 3.0, [0.9, 1.0, 0.85]],
  ].map(([name, size, tint]) => ({ diff: load(`${name}_diff.jpg`, true), nor: load(`${name}_nor.jpg`, false), size, tint }));

  const groundMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const wTex = texture(weightTex, vec2(positionWorld.x.sub(area.x).div(area.z), positionWorld.z.sub(area.y).div(area.w)));
  const sample = (set, which) => texture(set[which], positionWorld.xz.div(set.size));
  const blend = (which, tinted) => {
    let acc = null;
    sets.forEach((set, k) => {
      const w = wTex.element(k);
      let c = sample(set, which).rgb;
      if (tinted) {
        // Desaturated towards the stone of Lyon, and broken up at the scale of
        // a few metres so the repeat does not show.
        const grey = c.dot(vec3(0.299, 0.587, 0.114));
        const macro = texture(set.diff, positionWorld.xz.div(set.size * 13.7)).g.mul(0.9).add(0.62);
        c = mix(vec3(grey), c, float(0.55)).mul(vec3(...set.tint)).mul(macro);
      }
      acc = acc ? acc.add(c.mul(w)) : c.mul(w);
    });
    return acc.div(wTex.r.add(wTex.g).add(wTex.b).add(wTex.a).max(0.001));
  };
  groundMat.colorNode = Fn(() => {
    If(wTex.r.add(wTex.g).add(wTex.b).add(wTex.a).lessThan(0.5), () => {
      Discard(); // water, bridges, quays, courtyards: the photomesh shows them
    });
    return blend('diff', true);
  })();
  groundMat.normalNode = normalMap(blend('nor', false), vec2(0.8, 0.8));
  groundMat.roughnessNode = mix(float(0.92), float(0.7), wTex.r);

  // 2 m grid over the zone, heights from the ground raster.
  const gs = 2;
  const gx = Math.floor(W / gs), gz = Math.floor(H / gs);
  const geo = new THREE.PlaneGeometry(gx * gs, gz * gs, gx, gz).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + x0 + W / 2, z = pos.getZ(i) + z0 + H / 2;
    pos.setXYZ(i, x, city.heightAt(x, z) + 0.02, z);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const ground = new THREE.Mesh(geo, groundMat);
  ground.receiveShadow = true;
  gfx.scene.add(ground);

  // --- our trees (models of the trees module, instanced) ----------------------
  const kit = treeKit();
  const shapes = kit.trunkGeos.length;
  const baseH = kit.foliageGeos.map((g) => {
    g.computeBoundingBox();
    return g.boundingBox.max.y;
  });
  // The leaf cards keep their crown depth in the length of their normal.
  const leaves = new THREE.MeshStandardNodeMaterial({ alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 });
  const leafTex = texture(kit.foliageMat.map);
  leaves.colorNode = vec4(leafTex.rgb.mul(normalGeometry.length().clamp(0, 1)), leafTex.a);
  leaves.map = kit.foliageMat.map;
  const bark = new THREE.MeshStandardNodeMaterial({ map: kit.trunkMat.map, roughness: 0.9 });
  const buckets = Array.from({ length: shapes }, () => []);
  trees.forEach((t, i) => buckets[(t.id ?? i) % shapes].push(t));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  buckets.forEach((list, k) => {
    if (!list.length) return;
    const trunk = new THREE.InstancedMesh(kit.trunkGeos[k], bark, list.length);
    const crown = new THREE.InstancedMesh(kit.foliageGeos[k], leaves, list.length);
    list.forEach((t, i) => {
      const scale = (t.hauteur || 12) / baseH[k];
      q.setFromAxisAngle(yAxis, ((t.id ?? i) * 2.399) % (Math.PI * 2));
      s.setScalar(scale);
      p.set(t.x, city.heightAt(t.x, t.z), t.z);
      m4.compose(p, q, s);
      trunk.setMatrixAt(i, m4);
      crown.setMatrixAt(i, m4);
    });
    for (const mesh of [trunk, crown]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      gfx.scene.add(mesh);
    }
  });

  return { adopt, ground, treeCount: trees.length };
}
