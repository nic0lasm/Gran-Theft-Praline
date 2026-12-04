// Renderer, sky and light. three.js WebGPURenderer (falls back to WebGL 2 when
// the browser has no WebGPU). The photomesh is unlit: its light is the light
// of the aerial photos (late summer 2023), so the sun of the game is set to
// match the shadows baked in them, and only our own objects are shaded.

import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';

// Sun of the photos: direction of the baked shadows (azimuth from north,
// clockwise, and elevation), measured on Place Bellecour.
export const PHOTO_SUN = { azimuth: 200, elevation: 52 };

export const QUALITY = {
  ultra: { pixelRatio: 1, errorTarget: 4, cacheMB: [1100, 1400], shadows: 2048 },
  haute: { pixelRatio: 1, errorTarget: 8, cacheMB: [600, 800], shadows: 2048 },
  basse: { pixelRatio: 0.75, errorTarget: 16, cacheMB: [300, 400], shadows: 1024 },
};

export async function createGraphics(canvas, { forceWebGL = false } = {}) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, powerPreference: 'high-performance' });
  await renderer.init();
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 30000);

  // Sky and haze.
  const sunDir = new THREE.Vector3();
  const az = THREE.MathUtils.degToRad(PHOTO_SUN.azimuth);
  const el = THREE.MathUtils.degToRad(PHOTO_SUN.elevation);
  // x east, y up, z south: north is -z.
  sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  const sky = new SkyMesh();
  sky.scale.setScalar(20000);
  sky.turbidity.value = 3.2;
  sky.rayleigh.value = 1.1;
  sky.mieCoefficient.value = 0.004;
  sky.mieDirectionalG.value = 0.8;
  sky.sunPosition.value.copy(sunDir);
  scene.add(sky);
  scene.fog = new THREE.Fog(0xc9d3dc, 350, 4200);

  // Light for our own objects (cars, people, props); the photomesh ignores it.
  const hemi = new THREE.HemisphereLight(0xcfe0f2, 0x8a7a66, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
  sun.position.copy(sunDir).multiplyScalar(80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -25;
  sun.shadow.camera.right = 25;
  sun.shadow.camera.top = 25;
  sun.shadow.camera.bottom = -25;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 700;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  // Cascaded shadows: sharp near the player, still there across the square
  // (trees, lamps, the buildings of the photomesh on our ground). Started on
  // the main camera, before the facade pictures render with their own.
  const csm = new CSMShadowNode(sun, { cascades: 3, maxFar: 300, mode: 'practical', lightMargin: 160 });
  csm.fade = true;
  csm._init({ camera, renderer });
  sun.shadow.shadowNode = csm;

  // Image-based light from the same sky, so glass and paint reflect it.
  const pmrem = new THREE.PMREMGenerator(renderer);
  {
    const envScene = new THREE.Scene();
    const envSky = new SkyMesh();
    envSky.scale.setScalar(50);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) envSky[k].value = sky[k].value;
    envSky.sunPosition.value.copy(sunDir);
    envScene.add(envSky);
    // The ground of the street, warm grey stone, for the lower half.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6e655a }));
    floor.position.y = -2;
    envScene.add(floor);
    try {
      scene.environment = pmrem.fromScene(envScene, 0, 0.1, 100).texture;
    } catch {
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    }
  }
  scene.environmentIntensity = 0.28;

  let quality = 'ultra';
  // Dynamic resolution (adapt.js): a share of the level's pixel ratio.
  let scale = 1;
  const setSize = () => {
    const q = QUALITY[quality];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * q.pixelRatio * scale);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    csm?.updateFrustums();
  };
  window.addEventListener('resize', setSize);
  setSize();

  return {
    renderer,
    scene,
    camera,
    sun,
    sunDir,
    get backend() {
      return renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
    },
    get quality() {
      return quality;
    },
    setQuality(name) {
      if (!QUALITY[name]) return;
      quality = name;
      sun.shadow.mapSize.setScalar(QUALITY[name].shadows);
      for (const l of csm.lights) l.shadow.mapSize.setScalar(QUALITY[name].shadows);
      setSize();
    },
    get scale() {
      return scale;
    },
    setScale(s) {
      if (s === scale) return;
      scale = s;
      setSize();
    },
    // The cascades follow the camera; the light only gives their direction.
    follow(target) {
      sun.target.position.copy(target);
      sun.position.copy(target).addScaledVector(sunDir, 80);
    },
    render() {
      renderer.render(scene, camera);
    },
  };
}
