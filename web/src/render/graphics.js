// Rendering pipeline: image-based lighting captured from the live sky,
// multisampled HDR render, ambient occlusion (ultra), bloom (lamps, neon
// signs, the big wheel), and a light colour grade with a vignette.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';

const QUALITY_KEY = 'gran-theft-praline-quality-v2';
const LEVELS = ['ultra', 'haute', 'basse'];

// Ground-truth ambient occlusion at half resolution. Leaf cards, glass and
// anything marked noAO stay out of the depth/normal pass (as solid quads
// they would cast square halos).
class CityAOPass extends GTAOPass {
  _overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      if (!o.visible) return;
      const m = o.material;
      const skip = o.isPoints || o.isLine || o.isLine2 || o.isSprite || o.userData.noAO ||
        (m && !Array.isArray(m) && (m.alphaTest > 0 || m.transparent));
      if (skip) { o.visible = false; cache.push(o); }
    });
  }

  setSize(w, h) { super.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); }
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    vignette: { value: 0.28 },
    saturation: { value: 1.12 },
    contrast: { value: 1.06 },
    warm: { value: 0.02 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vignette; uniform float saturation; uniform float contrast; uniform float warm; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.18) * contrast + 0.18;
      col.r += warm * l; col.b -= warm * l * 0.6;
      vec2 d = vUv - 0.5;
      col *= 1.0 - vignette * dot(d, d) * 2.2;
      gl_FragColor = vec4(max(col, 0.0), c.a);
    }`,
};

export class Graphics {
  constructor(renderer, scene, camera, sky) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.sky = sky;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    // A scene holding a copy of the sky dome (same uniforms) for the probe.
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(sky.dome.geometry, sky.dome.material);
    this.envScene.add(this.envDome);
    this.envRT = null;
    this.envT = 0;
    this.lastEnvHour = -10;
    let q = 'ultra';
    try { q = localStorage.getItem(QUALITY_KEY) || 'ultra'; } catch (e) { /* private mode */ }
    this.setQuality(q);
  }

  setQuality(q) {
    this.quality = LEVELS.includes(q) ? q : 'haute';
    try { localStorage.setItem(QUALITY_KEY, this.quality); } catch (e) { /* private mode */ }
    const r = this.renderer;
    const high = this.quality !== 'basse';
    r.setPixelRatio(Math.min(devicePixelRatio, high ? 1.75 : 1));
    const size = high ? 4096 : 2048;
    const sun = this.sky.sun;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = high ? -95 : -70;
    sc.right = sc.top = high ? 95 : 70;
    sc.updateProjectionMatrix();
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    if (high) this.buildComposer();
  }

  buildComposer() {
    const r = this.renderer;
    const w = innerWidth, h = innerHeight;
    const target = new THREE.WebGLRenderTarget(w * r.getPixelRatio(), h * r.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(r, target);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = null;
    if (this.quality === 'ultra') {
      const pr = r.getPixelRatio();
      const ao = new CityAOPass(this.scene, this.camera, Math.ceil(w * pr / 2), Math.ceil(h * pr / 2));
      ao.output = GTAOPass.OUTPUT.Default;
      ao.blendIntensity = 1;
      ao.updateGtaoMaterial({ radius: 2.5, distanceExponent: 1.5, thickness: 5, scale: 2.2, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
      composer.addPass(ao);
      this.ao = ao;
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.35, 0.5, 0.92);
    composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    composer.addPass(this.grade);
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  resize() {
    const r = this.renderer;
    r.setSize(innerWidth, innerHeight);
    if (this.composer) this.composer.setSize(innerWidth, innerHeight);
  }

  // Re-capture the sky into the environment map when the light changed.
  updateEnvironment(dt, force = false) {
    this.envT -= dt;
    const hour = this.sky.time;
    const dh = Math.abs(hour - this.lastEnvHour);
    if (!force && (this.envT > 0 || Math.min(dh, 24 - dh) < 0.15)) return;
    this.envT = 2;
    this.lastEnvHour = hour;
    this.envDome.position.set(0, 0, 0);
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
  }

  render(dt, night = 0, interior = false) {
    this.updateEnvironment(dt);
    this.scene.environmentIntensity = interior === 'dark' ? 0.025 : interior ? 0.2 : 0.25 + (1 - night) * 0.55;
    if (this.composer) {
      this.bloom.strength = interior ? 0.12 : 0.3 + night * 0.55;
      this.bloom.threshold = interior ? 0.98 : night > 0.5 ? 0.75 : 0.92;
      this.grade.uniforms.warm.value = 0.015 + night * 0.02;
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
