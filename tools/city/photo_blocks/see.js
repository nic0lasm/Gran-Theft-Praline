// In the page: the numbers of the triangles seen from a list of places, each drawn in a colour of its own.
import * as THREE from 'three';

const SIZE = 1536;
let renderer, target, scene, camera, buffer;

window.open3d = (url, triangles) => fetch(url).then((r) => r.arrayBuffer()).then((b) => {
  renderer = new THREE.WebGLRenderer();
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  target = new THREE.WebGLRenderTarget(SIZE, SIZE);
  const colour = new Uint8Array(triangles * 9);
  for (let i = 0; i < triangles; i++) {
    for (let k = 0; k < 3; k++) colour.set([(i + 1) & 255, ((i + 1) >> 8) & 255, ((i + 1) >> 16) & 255], i * 9 + k * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b), 3));
  g.setAttribute('tint', new THREE.BufferAttribute(colour, 3, true));
  scene = new THREE.Scene();
  scene.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 tint; flat varying vec3 v; void main() { v = tint; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'flat varying vec3 v; void main() { gl_FragColor = vec4(v, 1.0); }' })));
  scene.children[0].frustumCulled = false;
  camera = new THREE.PerspectiveCamera(94, 1, 0.3, 1500);
  buffer = new Uint8Array(SIZE * SIZE * 4);
});

window.look = (eyes) => {
  const seen = new Set();
  for (const [x, y, z] of eyes) {
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      camera.position.set(x, y, z);
      camera.lookAt(x + Math.cos(a), y + 0.45, z + Math.sin(a));   // up: the roofs of the near houses
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, buffer);
      let last = 0;
      for (let i = 0; i < buffer.length; i += 4) {
        const n = buffer[i] | (buffer[i + 1] << 8) | (buffer[i + 2] << 16);
        if (n !== last) { last = n; if (n) seen.add(n - 1); }
      }
    }
  }
  return [...seen];
};
