// Weather over Lyon: sunny spells, grey skies, showers and the odd storm.
// Rain soaks the streets (darker, glossier ground, puddles with ripples,
// lamps mirrored on the wet road at night, less grip for the cars), streaks
// past the camera, splashes on the ground and sprays from the tyres; people
// open umbrellas or hurry. The pause menu can pin a weather for testing.

import * as THREE from 'three';
import { clamp, dist, lerp, rand } from '../util.js';
import { GROUND_FX } from '../world/groundDetail.js';
import { SHELTER, SHELTER_GLSL } from '../world/shelterFx.js';
import { reliefUniforms, RELIEF_GLSL } from '../world/relief.js';

// Shared, read by the vehicles and the pedestrians.
export const WEATHER = { rain: 0, wet: 0, overcast: 0, fog: 0 };

const STATES = {
  soleil: { cloud: 0, rain: 0, dur: [150, 360] },
  nuageux: { cloud: 0.6, rain: 0, dur: [80, 200] },
  pluie: { cloud: 0.92, rain: 0.6, dur: [100, 240] },
  orage: { cloud: 1, rain: 1, dur: [70, 160] },
  // Lyon's fog, off the two rivers: no rain, a low grey lid and fifty
  // metres of sight.
  brouillard: { cloud: 0.8, rain: 0, fog: 1, dur: [120, 260] },
  // A winter high: dry cold, a clear sky, little wind; hard frost at night
  // (systems/frost.js), freezing fog when the fog comes in under it.
  gel: { cloud: 0.05, rain: 0, dur: [160, 320] },
  // Snow (systems/snow.js): a closed grey sky, the flakes thickening the
  // air; above ~2 °C of air it falls as rain (sleet in between).
  neige: { cloud: 0.97, rain: 0, snow: 0.75, fog: 0.22, dur: [150, 320] },
};
const NEXT = {
  soleil: [['nuageux', 1], ['gel', 0.45]],
  gel: [['soleil', 0.5], ['nuageux', 0.3], ['brouillard', 0.2], ['neige', 0.12]],
  nuageux: [['soleil', 0.35], ['pluie', 0.4], ['orage', 0.13], ['brouillard', 0.12], ['neige', 0.1]],
  neige: [['nuageux', 0.6], ['gel', 0.25], ['neige', 0.15]],
  brouillard: [['nuageux', 0.7], ['soleil', 0.3]],
  pluie: [['nuageux', 0.65], ['orage', 0.2], ['pluie', 0.15]],
  orage: [['pluie', 0.75], ['nuageux', 0.25]],
};
export const WEATHER_MODES = [['auto', 'Automatique'], ['soleil', 'Soleil'], ['nuageux', 'Nuageux'], ['pluie', 'Pluie'], ['orage', 'Orage'], ['brouillard', 'Brouillard'], ['gel', 'Gel'], ['neige', 'Neige']];
const MODE_KEY = 'gran-theft-praline-weather';

const RAIN_DROPS = 22000, RAIN_BOX = 40, RAIN_H = 24;
const SPLASHES = 1600, SPLASH_BOX = 18;
const SPRAY = 400;

function rainMesh() {
  const seed = new Float32Array(RAIN_DROPS * 4 * 4), corner = new Float32Array(RAIN_DROPS * 4 * 2);
  const index = new Uint32Array(RAIN_DROPS * 6);
  const C = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
  for (let i = 0; i < RAIN_DROPS; i++) {
    const s = [Math.random(), Math.random(), Math.random(), Math.random()];
    for (let k = 0; k < 4; k++) {
      seed.set(s, (i * 4 + k) * 4);
      corner.set(C[k], (i * 4 + k) * 2);
    }
    index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_DROPS * 4 * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uAmount: { value: 0 },
      uWind: { value: new THREE.Vector2() }, uColor: { value: new THREE.Color() }, uOpacity: { value: 0.3 },
      // The street lamps lit for real at night (render/nightLights.js):
      // drops falling through their light shine.
      uLive: GROUND_FX.uLive, uLampK: { value: 0 }, uScale: { value: 500 },
      // What covers the ground (systems/shelter.js): no drop under it.
      ...SHELTER, ...reliefUniforms,
    },
    vertexShader: `attribute vec4 aSeed; attribute vec2 aCorner;
      ${RELIEF_GLSL}
      ${SHELTER_GLSL}
      uniform vec3 uCam; uniform float uTime; uniform float uAmount; uniform vec2 uWind;
      uniform vec3 uLive[4]; uniform float uLampK; uniform float uScale;
      varying float vA; varying float vSide; varying float vLamp;
      void main() {
        float on = step(aSeed.w, uAmount);
        float sp = 8.5 + fract(aSeed.w * 7.31) * 3.5;
        float fall = fract(aSeed.z - uTime * sp / ${RAIN_H.toFixed(1)});
        float y = uCam.y - ${(RAIN_H * 0.3).toFixed(1)} + fall * ${RAIN_H.toFixed(1)};
        vec2 slant = uWind / sp;
        vec2 p = aSeed.xy * ${RAIN_BOX.toFixed(1)} - slant * y;
        p += ${RAIN_BOX.toFixed(1)} * floor((uCam.xz - p) / ${RAIN_BOX.toFixed(1)} + 0.5);
        float len = 0.3 + fract(aSeed.z * 5.7) * 0.3;
        // (stopped by what stands over its way down: an awning, a roof, a car)
        if (on > 0.5 && uShBox.w > 0.5 && fract(aSeed.w * 91.7 + aSeed.x * 13.3) < shOver(p, y - reliefY(p), slant)) on = 0.0;
        vec3 top = vec3(p.x, y, p.y);
        vec3 bot = top + vec3(slant.x * len, -len, slant.y * len);
        vec4 vt = viewMatrix * vec4(top, 1.0), vb = viewMatrix * vec4(bot, 1.0);
        vec4 v = mix(vt, vb, aCorner.y);
        vec2 dir = normalize(vb.xy - vt.xy + vec2(1e-5, 0.0));
        // About 5 mm wide, but never thinner than a pixel (fainter instead).
        float wPx = max(0.005, 1.1 * max(-v.z, 0.1) / uScale);
        v.xy += vec2(-dir.y, dir.x) * aCorner.x * wPx;
        gl_Position = projectionMatrix * v;
        float d = length(p - uCam.xz);
        float lamp = 0.0;
        for (int i = 0; i < 4; i++) {
          vec3 L = uLive[i];
          float r = length(vec3(p.x - L.x, (y - 5.5) * 0.7, p.y - L.y));
          lamp += L.z * pow(max(0.0, 1.0 - r / 8.0), 1.5);
        }
        vLamp = lamp * uLampK;
        vA = mix(1.0, 0.005 / wPx, 0.6) * on * (1.0 - smoothstep(${(RAIN_BOX * 0.3).toFixed(1)}, ${(RAIN_BOX * 0.5).toFixed(1)}, d)) * smoothstep(0.8, 2.2, -v.z) * mix(0.2, 1.0, aCorner.y);
        vSide = aCorner.x;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vA; varying float vSide; varying float vLamp;
      void main() {
        float a = vA * uOpacity * (1.0 - vSide * vSide) * (1.0 + vLamp * 4.0);
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor + vec3(1.0, 0.78, 0.5) * vLamp * 2.6, min(a, 0.9));
      }`,
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  m.userData.noAO = true;
  return m;
}

// Rain further away: drops too far and too thin to draw one by one blur
// into grey curtains. Two open cylinders round the camera (9 and 20 m)
// carry columns of falling streaks; the city in front hides them (depth
// test), so the rain shows between the buildings and in the open.
function rainCurtain(radius, cols) {
  const g = new THREE.CylinderGeometry(radius, radius, 34, 64, 1, true);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uColor: { value: new THREE.Color() }, uOpacity: { value: 0.1 } },
    vertexShader: `varying vec2 vUv; varying float vY;
      void main() {
        vUv = uv; vY = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `uniform float uTime; uniform float uAmount; uniform vec3 uColor; uniform float uOpacity;
      varying vec2 vUv; varying float vY;
      float h(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      void main() {
        float c = vUv.x * ${cols.toFixed(1)};
        float a = 0.0;
        for (int k = 0; k < 2; k++) {
          float cc = c * (k == 0 ? 1.0 : 1.618) + float(k) * 0.37;
          float id = floor(cc), f = fract(cc);
          float sp = 0.9 + h(id + float(k) * 31.0) * 0.5;
          float v = vUv.y * 9.0 + uTime * sp * 2.6 + h(id * 1.7 + float(k)) * 9.0;
          float seg = fract(v), row = floor(v);
          float on = step(h(id * 3.1 + row * 7.7 + float(k) * 5.0), uAmount * 0.85);
          float streak = smoothstep(0.0, 0.08, seg) * smoothstep(0.32, 0.12, seg);
          float w = fwidth(cc);
          float col = smoothstep(0.5 * w + 0.06, 0.0, abs(f - 0.5)) * min(1.0, 0.12 / max(w, 1e-4));
          a += on * streak * col;
        }
        a *= uOpacity * smoothstep(-17.0, -9.0, vY) * smoothstep(17.0, 6.0, vY);
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true, depthWrite: false, fog: false, side: THREE.BackSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  m.userData.noAO = true;
  return m;
}

// Crown splashes on the ground around the player, re-seeded each cycle.
function splashPoints() {
  const seed = new Float32Array(SPLASHES * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPLASHES * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uAmount: { value: 0 },
      uScale: { value: 500 }, uColor: { value: new THREE.Color() },
      // (none where the rain does not reach the ground: uSlant, its mean slant)
      uSlant: { value: new THREE.Vector2() }, ...SHELTER,
    },
    vertexShader: `attribute vec3 aSeed; uniform vec3 uCam; uniform float uTime; uniform float uAmount; uniform float uScale; uniform vec2 uSlant;
      ${SHELTER_GLSL}
      varying float vT; varying float vA;
      void main() {
        float cyc = uTime * (1.3 + aSeed.z * 0.8) + aSeed.z * 10.0;
        float t = fract(cyc), k = floor(cyc);
        vec2 j = vec2(fract(sin(k * 12.9898 + aSeed.z * 78.233) * 43758.5453), fract(sin(k * 39.346 + aSeed.x * 11.135) * 24634.634));
        vec2 p = fract(aSeed.xy + j) * ${SPLASH_BOX.toFixed(1)};
        p += ${SPLASH_BOX.toFixed(1)} * floor((uCam.xz - p) / ${SPLASH_BOX.toFixed(1)} + 0.5);
        vec4 mv = viewMatrix * vec4(p.x, 0.03, p.y, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(72.0, 0.36 * uScale / max(-mv.z, 0.5));
        vT = t;
        vA = step(fract(aSeed.z * 13.1), uAmount) * (1.0 - smoothstep(${(SPLASH_BOX * 0.3).toFixed(1)}, ${(SPLASH_BOX * 0.5).toFixed(1)}, length(p - uCam.xz)));
        if (vA > 0.0 && uShBox.w > 0.5 && fract(aSeed.x * 57.3 + aSeed.y * 7.1) < shOver(p, 0.05, uSlant)) vA = 0.0;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vT; varying float vA;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5, 0.82);
        float r = 0.06 + vT * 0.36;
        float ring = smoothstep(0.045, 0.0, abs(length(uv * vec2(1.0, 3.2)) - r)) * (1.0 - vT);
        float h = 0.75 * vT - 1.1 * vT * vT;
        float drop = smoothstep(0.035, 0.0, length(uv + vec2(0.0, h))) * step(vT, 0.65);
        float a = (ring * 0.9 + drop) * vA * 0.7;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 4;
  return p;
}

// Water thrown up by tyres on a wet road.
function sprayPoints() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPRAY * 3), 3));
  g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(SPRAY), 1));
  g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(SPRAY), 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 500 }, uColor: { value: new THREE.Color() } },
    vertexShader: `attribute float aAlpha; attribute float aSize; uniform float uScale; varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale / max(-mv.z, 0.5);
        vA = aAlpha;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float a = vA * smoothstep(0.25, 0.0, dot(d, d));
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 4;
  return p;
}

export class WeatherSystem {
  constructor(game) {
    this.game = game;
    this.state = 'soleil';
    this.timer = rand.range(120, 240);
    this.overcast = 0; this.rain = 0; this.wet = 0; this.flash = 0; this.fog = 0;
    this.windA = rand() * Math.PI * 2;
    this.boltT = rand.range(5, 12);
    this.thunderT = -1; this.thunderNear = 0;
    this.time = 0;
    this.wasRaining = false;
    let mode = 'auto';
    try { mode = localStorage.getItem(MODE_KEY) || 'auto'; } catch (e) { /* private mode */ }
    this.setMode(mode, true);
    this.rainMesh = rainMesh();
    this.splashes = splashPoints();
    this.spray = sprayPoints();
    this.sprayLife = new Float32Array(SPRAY);
    this.sprayVel = new Float32Array(SPRAY * 3);
    this.sprayI = 0;
    this.curtains = [rainCurtain(9, 900), rainCurtain(20, 1500)];
    game.scene.add(this.rainMesh, this.splashes, this.spray, ...this.curtains);
    this.rainMesh.visible = this.splashes.visible = false;
    for (const c of this.curtains) c.visible = false;
  }

  setMode(mode, quiet = false) {
    this.mode = WEATHER_MODES.some(([k]) => k === mode) ? mode : 'auto';
    try { localStorage.setItem(MODE_KEY, this.mode); } catch (e) { /* private mode */ }
    if (this.mode !== 'auto') this.state = this.mode;
    else if (!quiet) this.timer = Math.min(this.timer, 60);
  }

  label() {
    return { soleil: 'Ensoleillé', nuageux: 'Nuageux', pluie: 'Pluie', orage: 'Orage', brouillard: 'Brouillard', gel: 'Gel', neige: 'Neige' }[this.state];
  }

  pickNext() {
    const opts = NEXT[this.state];
    // Fog mostly in the morning and from dusk on, rarely at midday.
    const h = this.game.sky ? this.game.sky.time : 12;
    const fogW = h >= 5 && h < 11 ? 2.5 : h >= 17 || h < 5 ? 1.6 : 0.35;
    // (a dry cold spell only in winter, November to February)
    const m = this.game.sky && this.game.sky.date ? this.game.sky.date.getMonth() : 11;
    const gelW = m >= 10 || m <= 1 ? 1 : 0;
    // (snow: December to February, now and then in November and March, and
    // only when the air is cold enough to bring it down: about a dozen days
    // of snowfall a year at Lyon-Bron)
    const air = this.game.frost ? this.game.frost.air() : 5;
    const snowW = (m === 11 || m <= 1 ? 1 : m === 10 || m === 2 ? 0.3 : 0) * (air < 2.5 ? 1 : 0.1);
    const wOf = (s, w) => w * (s === 'brouillard' ? fogW : s === 'gel' ? gelW : s === 'neige' ? snowW : 1);
    let sum = 0;
    for (const [s, w] of opts) sum += wOf(s, w);
    let r = rand() * sum;
    for (const [s, w] of opts) { r -= wOf(s, w); if (r <= 0) return s; }
    return opts[0][0];
  }

  update(dt) {
    const g = this.game, sky = g.sky;
    this.time += dt;
    if (this.mode === 'auto') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = this.pickNext();
        const d = STATES[this.state].dur;
        this.timer = rand.range(d[0], d[1]);
      }
    }
    const st = STATES[this.state];
    const fast = this.mode === 'auto' ? 1 : 4;
    const toward = (v, t, rate) => (v < t ? Math.min(t, v + rate * dt) : Math.max(t, v - rate * dt));
    this.overcast = toward(this.overcast, st.cloud, 0.015 * fast);
    // Rain only falls from a sky that has closed up.
    // (a snowy sky in mild air rains instead: snow.js fs, the share that
    // comes down as snow)
    const fs = g.snow ? g.snow.fs : 1;
    const rainTarget = this.overcast > 0.7 ? (st.snow ? st.snow * (1 - fs) : st.rain) : 0;
    this.rain = toward(this.rain, rainTarget, 0.02 * fast);
    if (this.rain > 0.05) this.wet = Math.min(1, this.wet + dt * (0.02 + 0.05 * this.rain) * (fast > 1 ? 2.5 : 1));
    // (water frozen on the ground does not dry: frost.js)
    else this.wet = Math.max(0, this.wet - dt * 0.004 * (1 + 2 * (1 - this.overcast) * (sky.day ?? 1)) * (1 - 0.95 * (this.frozen || 0)));
    // (fog rolls in slowly and lifts slowly)
    this.fog = toward(this.fog, st.fog || 0, 0.012 * fast);
    if (this.fog > 0.05 && this.wet < 0.25) this.wet = Math.min(0.25, this.wet + dt * 0.002); // (damp streets)
    WEATHER.rain = this.rain; WEATHER.wet = this.wet; WEATHER.overcast = this.overcast; WEATHER.fog = this.fog;
    const foggy = this.fog > 0.5;
    if (foggy !== this.wasFoggy && g.hud && g.state === 'play') g.hud.toast(foggy ? 'Brouillard sur Lyon : on n’y voit pas à cinquante mètres.' : 'Le brouillard se lève.');
    this.wasFoggy = foggy;

    const raining = this.rain > 0.15;
    if (raining !== this.wasRaining && g.hud && g.state === 'play') {
      if (raining) g.hud.toast(this.state === 'orage' ? 'Orage sur Lyon : la chaussée devient glissante.' : 'Il pleut sur Lyon : la chaussée devient glissante.');
      else g.hud.toast('La pluie s’arrête, les rues vont sécher.');
    }
    this.wasRaining = raining;

    // Lightning during storms; thunder follows with the distance delay.
    this.flash = Math.max(0, this.flash - dt * 6);
    if (this.state === 'orage' && this.rain > 0.5) {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = rand.range(7, 20);
        this.flash = rand.range(0.6, 1);
        this.flash2 = rand() < 0.6 ? rand.range(0.12, 0.25) : -1;
        const delay = rand.range(0.4, 4);
        this.thunderT = delay; this.thunderNear = 1 - delay / 4;
      }
    }
    if (this.flash2 > 0) { this.flash2 -= dt; if (this.flash2 <= 0) this.flash = Math.max(this.flash, 0.8); }
    if (this.thunderT > 0) { this.thunderT -= dt; if (this.thunderT <= 0) g.audio.thunder(this.thunderNear); }

    sky.overcast = this.overcast; sky.rain = this.rain; sky.flash = g.interior ? 0 : this.flash;
    sky.fogK = g.interior ? 0 : this.fog;

    // Ground and facades.
    GROUND_FX.uWet.value = this.wet;
    GROUND_FX.uRain.value = this.rain;
    GROUND_FX.uFxTime.value = this.time;
    GROUND_FX.uNight.value = sky.night;
    const rm = g.world.roadMarkings && g.world.roadMarkings.material;
    if (rm) { rm.color.setHex(0xd2d2cc).multiplyScalar(1 - 0.3 * this.wet); rm.roughness = 0.7 - 0.4 * this.wet; }
    const rp = g.world.roadPaint && g.world.roadPaint.material;
    if (rp) { rp.color.setHex(0xd2d2cc).multiplyScalar(1 - 0.3 * this.wet); rp.roughness = 0.7 - 0.4 * this.wet; }
    const mats = g.world.materials;
    if (mats && Math.abs((this.lastWet ?? -1) - this.wet) > 0.005) {
      this.lastWet = this.wet;
      mats.forEach((m, i) => {
        if (m.userData.dryRough === undefined) m.userData.dryRough = m.roughness;
        m.roughness = m.userData.dryRough * (1 - (i === 3 ? 0.5 : 0.3) * this.wet);
        m.color.setScalar(1 - (i === 3 ? 0.3 : 0.16) * this.wet);
      });
    }

    // Rain, splashes and tyre spray around the camera.
    const cam = g.camera.position;
    const day = sky.day ?? 1;
    const lit = lerp(0.13, 0.62, day) * (1 - 0.25 * this.overcast) + this.flash * 0.8;
    const show = this.rain > 0.01 && !g.interior;
    this.rainMesh.visible = this.splashes.visible = show;
    // The far curtains are dropped on the lowest quality.
    const curtains = show && g.gfx.quality !== 'basse';
    for (const c of this.curtains) c.visible = curtains;
    const scale = g.renderer.domElement.height / (2 * Math.tan((g.camera.fov * Math.PI) / 360));
    if (show) {
      this.windA += dt * 0.02;
      const wind = (this.state === 'orage' ? 3.5 : 1.2) * (0.7 + 0.3 * Math.sin(this.time * 0.3));
      const u = this.rainMesh.material.uniforms;
      u.uCam.value.copy(cam);
      u.uTime.value = this.time;
      u.uAmount.value = clamp(this.rain * 1.1, 0, 1);
      // (the street's wind slants the drops, systems/wind.js; this one only
      // without it)
      if (!g.wind || !g.wind.on) u.uWind.value.set(Math.cos(this.windA) * wind, Math.sin(this.windA) * wind);
      // Streaks catch the light: a little brighter than what is behind them,
      // and shining where they fall through a street lamp's light.
      u.uColor.value.setRGB(lit * 1.8, lit * 1.9, lit * 2.05);
      u.uOpacity.value = 0.17 + 0.15 * this.rain;
      u.uLampK.value = sky.night;
      u.uScale.value = scale;
      this.curtains.forEach((c, i) => {
        c.position.set(cam.x, cam.y, cam.z);
        const cu = c.material.uniforms;
        cu.uTime.value = this.time;
        cu.uAmount.value = clamp(this.rain * 1.1, 0, 1);
        cu.uColor.value.setRGB(lit * 1.7, lit * 1.8, lit * 1.95);
        cu.uOpacity.value = (i === 0 ? 0.2 : 0.15) * clamp(this.rain * 1.4, 0, 1);
      });
      const s = this.splashes.material.uniforms;
      s.uCam.value.copy(cam);
      s.uTime.value = this.time;
      s.uAmount.value = clamp(this.rain * this.wet * 1.2, 0, 1);
      s.uScale.value = scale;
      s.uColor.value.setRGB(lit * 1.1, lit * 1.15, lit * 1.2);
      s.uSlant.value.copy(u.uWind.value).multiplyScalar(1 / 10.25);
    }
    this.updateSpray(dt, scale, lit);
    g.audio.rain(this.rain, !!g.interior);
  }

  updateSpray(dt, scale, lit) {
    const g = this.game;
    const geo = this.spray.geometry;
    const pos = geo.attributes.position.array, al = geo.attributes.aAlpha.array, sz = geo.attributes.aSize.array;
    const life = this.sprayLife, vel = this.sprayVel;
    if (this.wet > 0.3 && !g.interior) {
      const cam = g.camera.position;
      for (const v of g.vehicles) {
        if (v.speed < 7 || dist(v.x, v.z, cam.x, cam.z) > 70) continue;
        v.sprayAcc = (v.sprayAcc || 0) + dt * v.speed * 3 * this.wet;
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz2 = -Math.sin(v.heading);
        const bz = v.halfL - 0.7, wx = v.halfW - 0.25;
        while (v.sprayAcc >= 1) {
          v.sprayAcc -= 1;
          const i = this.sprayI; this.sprayI = (this.sprayI + 1) % SPRAY;
          const side = rand() < 0.5 ? 1 : -1;
          pos[i * 3] = v.x - fx * bz + sx * wx * side + rand.range(-0.2, 0.2);
          pos[i * 3 + 1] = 0.25;
          pos[i * 3 + 2] = v.z - fz * bz + sz2 * wx * side + rand.range(-0.2, 0.2);
          vel[i * 3] = v.vx * 0.35 + sx * side * rand.range(0.3, 1.2);
          vel[i * 3 + 1] = rand.range(0.8, 2);
          vel[i * 3 + 2] = v.vz * 0.35 + sz2 * side * rand.range(0.3, 1.2);
          life[i] = 1;
          sz[i] = 0.4;
        }
      }
    }
    let any = false;
    for (let i = 0; i < SPRAY; i++) {
      if (life[i] <= 0) { al[i] = 0; continue; }
      any = true;
      life[i] -= dt * 1.4;
      const k = Math.exp(-2.5 * dt);
      vel[i * 3] *= k; vel[i * 3 + 2] *= k; vel[i * 3 + 1] -= 3 * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] = Math.max(0.1, pos[i * 3 + 1] + vel[i * 3 + 1] * dt);
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      sz[i] += dt * 2.2;
      al[i] = Math.max(0, life[i]) * 0.2;
    }
    this.spray.visible = any;
    if (any) {
      geo.attributes.position.needsUpdate = geo.attributes.aAlpha.needsUpdate = geo.attributes.aSize.needsUpdate = true;
      this.spray.material.uniforms.uScale.value = scale;
      this.spray.material.uniforms.uColor.value.setScalar(lit * 1.2);
    }
  }
}
