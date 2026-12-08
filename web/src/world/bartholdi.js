// The basin of Bartholdi's fountain on place des Terreaux (1892). The
// sculpture, France's chariot drawn by four horses, comes from the
// Métropole de Lyon's 2023 photomesh (landmarks.js, cut 0.75 m above the
// square); the photomesh melts the low stone rim and the water into the
// paving, so they are drawn here: the basin's outline as the photomesh
// sees it from above (a rounded oval some 17.6 by 20.8 m, landmarks.json
// `basin`), its granite rim and its shallow water.

import * as THREE from 'three';
import { rippleNormals } from './jacobins.js';

const RIM_H = 0.62, WATER = 0.4;

// The outline: a superellipse of half-widths a (x), b (z), n points.
function outline(a, b, p, n, grow = 0) {
  const pts = [];
  for (let k = 0; k < n; k++) {
    const t = (k / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    const x = Math.sign(c) * Math.abs(c) ** (2 / p) * (a + grow), z = Math.sign(s) * Math.abs(s) ** (2 / p) * (b + grow);
    pts.push(new THREE.Vector2(x, z));
  }
  return pts;
}

export function buildBartholdi(def) {
  const B = def.basin;
  const cx = def.centre[0] - 166.55, cz = def.centre[1] - 36.35;
  const [a, b] = B.half, p = B.power || 2.6, w = B.rim || 0.7;
  const grp = new THREE.Group();
  grp.name = 'bartholdi-bassin';
  grp.position.set(cx, 0, cz);

  // The rim: the band between the outer outline and the inner one, raised
  // (shape in x, -z: extruded up after the turn).
  const outer = outline(a, b, p, 128), inner = outline(a, b, p, 128, -w);
  const shape = new THREE.Shape(outer);
  shape.holes.push(new THREE.Path(inner.slice().reverse()));
  const rim = new THREE.ExtrudeGeometry(shape, { depth: RIM_H, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 1 });
  rim.rotateX(-Math.PI / 2);
  const stone = new THREE.MeshStandardMaterial({ color: 0xb9b3a8, roughness: 0.78, metalness: 0 });
  const rimMesh = new THREE.Mesh(rim, stone);
  rimMesh.castShadow = rimMesh.receiveShadow = true;
  grp.add(rimMesh);

  // The basin's floor, a little under the water, and the water.
  const inShape = new THREE.Shape(inner);
  const floor = new THREE.ShapeGeometry(inShape);
  floor.rotateX(-Math.PI / 2);
  floor.translate(0, 0.05, 0);
  grp.add(new THREE.Mesh(floor, new THREE.MeshStandardMaterial({ color: 0x5d6a5a, roughness: 0.9 })));
  const wg = new THREE.ShapeGeometry(inShape);
  wg.rotateX(-Math.PI / 2);
  wg.translate(0, WATER, 0);
  const wp = wg.attributes.position, wuv = wg.attributes.uv;
  for (let i = 0; i < wp.count; i++) wuv.setXY(i, wp.getX(i) / 12, wp.getZ(i) / 12);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x1f2c27, roughness: 0.08, metalness: 0, normalMap: rippleNormals(), normalScale: new THREE.Vector2(0.12, 0.12) });
  const water = new THREE.Mesh(wg, waterMat);
  water.receiveShadow = true;
  water.onBeforeRender = (r, scene) => {
    waterMat.envMap = scene.environment;
    waterMat.envMapIntensity = Math.min(0.9, scene.environmentIntensity * 1.2);
  };
  grp.add(water);
  grp.updateMatrixWorld(true);
  for (const m of grp.children) m.matrixAutoUpdate = false;
  return {
    group: grp,
    // (where no one walks: the basin with its rim)
    inside(x, z, m = 0) {
      const u = Math.abs(x - cx) / (a + m), v = Math.abs(z - cz) / (b + m);
      return u ** p + v ** p <= 1;
    },
    update(dt, time) { if (waterMat.normalMap) waterMat.normalMap.offset.set(time * 0.012, time * 0.009); },
  };
}
