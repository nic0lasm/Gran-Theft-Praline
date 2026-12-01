// Placeholder car body for the prototype: a hatchback in painted metal and
// glass, driven by the Jolt vehicle of physics.js. The real car models come
// with the vehicle port.

import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function createCarMesh(scene, sim, color = 0x8c1d24) {
  const root = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.08 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1218, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.82 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
  const light = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 0.6 });
  const rear = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xaa0000, emissiveIntensity: 0.4 });

  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };
  add(new RoundedBoxGeometry(1.78, 0.62, 4.05, 4, 0.18), paint, 0, 0.02, 0);
  add(new RoundedBoxGeometry(1.6, 0.58, 2.3, 4, 0.22), glass, 0, 0.55, -0.25);
  add(new RoundedBoxGeometry(1.62, 0.08, 2.0, 2, 0.04), paint, 0, 0.86, -0.3);
  add(new THREE.BoxGeometry(1.84, 0.16, 0.12), trim, 0, -0.18, 2.02);
  add(new THREE.BoxGeometry(1.84, 0.16, 0.12), trim, 0, -0.18, -2.02);
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.34, 0.1, 0.05), light, s * 0.62, 0.12, 2.03);
    add(new THREE.BoxGeometry(0.3, 0.12, 0.05), rear, s * 0.64, 0.14, -2.03);
  }
  scene.add(root);

  const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  const rim = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.3, metalness: 0.9 });
  const wheelGeo = new THREE.CylinderGeometry(sim.wheelRadius, sim.wheelRadius, sim.wheelWidth, 24).rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(sim.wheelRadius * 0.62, sim.wheelRadius * 0.62, sim.wheelWidth + 0.01, 16).rotateZ(Math.PI / 2);
  const wheels = sim.wheelOffsets.map(() => {
    const w = new THREE.Group();
    const t = new THREE.Mesh(wheelGeo, tyre);
    t.castShadow = true;
    w.add(t, new THREE.Mesh(rimGeo, rim));
    scene.add(w);
    return w;
  });

  const pose = { body: {}, wheels: [{}, {}, {}, {}], speed: 0 };
  return {
    root,
    pose,
    sync() {
      sim.read(pose);
      root.position.fromArray(pose.body.p);
      root.quaternion.fromArray(pose.body.q);
      pose.wheels.forEach((w, i) => {
        wheels[i].position.fromArray(w.p);
        wheels[i].quaternion.fromArray(w.q); // axle along x, as asked of Jolt
      });
      return pose;
    },
  };
}
