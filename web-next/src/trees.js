// The surveyed street trees, grown by genus (treegen.js) and instanced: real
// bark per genus, bare crowns of twigs in winter (leaf cards otherwise and on
// evergreens), sized by the survey's height and crown width. The finest order
// of branches is drawn only near the camera.

import * as THREE from 'three/webgpu';
import { texture, uv, vec2, vec3, vec4, attribute, normalMap, mix } from 'three/tsl';
import { growTree, habitOf, evergreen, bare, twigTexture, HABITS } from './treegen.js';

const BARK = new URL(`${import.meta.env.BASE_URL}textures/bark/`, location.href).href;
const BARKS = { platanus: 'bark_platanus', quercus: 'jolcham_oak_bark_01', tilia: 'bark_brown_01', acer: 'trident_maple_bark', prunus: 'sakura_bark' };
// Bark tints towards the greys of city trees in winter light.
const TINT = { platanus: [1.05, 1.02, 0.92], quercus: [0.8, 0.78, 0.76], tilia: [0.72, 0.7, 0.68], acer: [0.95, 0.9, 0.88], prunus: [0.95, 0.85, 0.82] };
const VARIANTS = 3;
const NEAR = 70; // m: the finest twigs within this distance

export function createTrees(gfx, city, trees, { date = new Date(), anisotropy = 8 } = {}) {
  const loader = new THREE.TextureLoader();
  const load = (name, srgb) => {
    const t = loader.load(BARK + name);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const winter = bare(date);

  const barkMats = {};
  const barkMat = (key) => {
    if (barkMats[key]) return barkMats[key];
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
    const d = load(`${BARKS[key]}_diff.jpg`, true), n = load(`${BARKS[key]}_nor_gl.jpg`, false);
    const c = texture(d, uv()).rgb;
    const grey = c.dot(vec3(0.299, 0.587, 0.114));
    m.colorNode = mix(vec3(grey), c, 0.7).mul(vec3(...TINT[key])).mul(attribute('color', 'vec3'));
    m.normalNode = normalMap(texture(n, uv()), vec2(1.2, 1.2));
    m.map = d;
    return (barkMats[key] = m);
  };

  // Twig cards: blended, so the far strokes average into a haze (see
  // twigTexture); one colour throughout, so the order hardly shows.
  const twigTex = twigTexture();
  twigTex.anisotropy = anisotropy;
  const twigs = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 1, metalness: 0, transparent: true, depthWrite: false });
  {
    const t = texture(twigTex, uv());
    twigs.colorNode = vec4(t.rgb.mul(vec3(0.85, 0.8, 0.72)), t.a.mul(1.6).min(1));
    // In the sun's map the cards cast only where the lace is dense.
    twigs.maskShadowNode = t.a.greaterThan(0.3);
  }
  const leafTex = loader.load(`${import.meta.env.BASE_URL}textures/trees/platane_feuilles.png`);
  leafTex.colorSpace = THREE.SRGBColorSpace;
  leafTex.anisotropy = anisotropy;
  const leaves = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.8, metalness: 0, alphaTest: 0.45 });
  leaves.colorNode = vec4(texture(leafTex, uv()).rgb.mul(vec3(0.75, 0.85, 0.7)), texture(leafTex, uv()).a);
  leaves.map = leafTex;

  // Grow the variants that are used.
  const kinds = new Map(); // key habit|leaf → { variants, lists }
  trees.forEach((t, i) => {
    const habit = habitOf(t);
    const leafy = !winter || evergreen(t);
    const key = `${habit}|${leafy ? 1 : 0}`;
    if (!kinds.has(key)) kinds.set(key, { habit, leafy, lists: Array.from({ length: VARIANTS }, () => []) });
    kinds.get(key).lists[(t.id ?? i) % VARIANTS].push(t);
  });

  const group = new THREE.Group();
  const fineSets = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  let tris = 0;
  for (const { habit, leafy, lists } of kinds.values()) {
    lists.forEach((list, v) => {
      if (!list.length) return;
      const g = growTree(habit, v + 1 + habit.length * 31, { leaves: leafy });
      const wood = new THREE.InstancedMesh(g.wood, barkMat(HABITS[habit].bark), list.length);
      const cards = new THREE.InstancedMesh(g.cards, leafy ? leaves : twigs, list.length);
      const fine = new THREE.InstancedMesh(g.fine, wood.material, list.length);
      const mats = list.map((t, i) => {
        const hgt = t.hauteur || (habit === 'Platanus' ? 18 : 9);
        // Crown width from the survey where given, within reason of the habit.
        const want = t.couronne ? t.couronne / hgt : g.crown;
        const xz = hgt * Math.min(1.35, Math.max(0.75, want / g.crown));
        q.setFromAxisAngle(yAxis, ((t.id ?? i) * 2.399) % (Math.PI * 2));
        s.set(xz, hgt, xz);
        p.set(t.x, city.heightAt(t.x, t.z), t.z);
        return m4.compose(p, q, s).clone();
      });
      mats.forEach((m, i) => {
        wood.setMatrixAt(i, m);
        cards.setMatrixAt(i, m);
      });
      fine.count = 0;
      for (const mesh of [wood, cards, fine]) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
      }
      fine.frustumCulled = false;
      fineSets.push({ fine, mats, pos: mats.map((m) => new THREE.Vector3().setFromMatrixPosition(m)) });
      tris += list.length * (g.wood.index.count + g.cards.index.count) / 3;
    });
  }
  gfx.scene.add(group);

  let last = new THREE.Vector3(1e9, 0, 0);
  const update = (cam) => {
    if (cam.distanceToSquared(last) < 16) return;
    last.copy(cam);
    for (const set of fineSets) {
      let n = 0;
      set.pos.forEach((q, i) => {
        if (q.distanceToSquared(cam) < NEAR * NEAR) set.fine.setMatrixAt(n++, set.mats[i]);
      });
      set.fine.count = n;
      set.fine.instanceMatrix.needsUpdate = true;
    }
  };
  return { group, update, winter, tris, count: trees.length };
}
