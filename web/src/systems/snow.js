// Snow on Lyon. It snows on a dozen days a year at Lyon-Bron (Météo-France
// normals), mostly from December to February, a few centimetres at a time;
// what it does to the streets depends on how cold what it lands on is.
//
// - Falling: the « neige » weather (winter only, under a closed sky) brings
//   flakes down at about a metre a second, drifting with the street's wind
//   (systems/wind.js) and swaying as they fall; heavy snow is ~3 cm an hour.
//   Above ~2 °C of air it comes down as rain instead (sleet in between).
// - Settling: a flake landing on a surface above freezing melts (the cold
//   it brings cools the surface: heavy snow ends up settling on a road that
//   began at 2-3 °C); one landing below it stays. So the lawns go white
//   first (the blades insulated from the warm soil, frost.js), then the car
//   roofs and the bridge decks (no ground under them), then the pavements,
//   last the carriageway. Each follows frost.js's own surface temperature
//   (in the shade, in the sun, on the decks). Snow lying holds the surface
//   under it at 0 °C.
// - Melting: by degree-hours of air above 0 °C (~2.5 mm an hour per °C),
//   by the low December sun where it reaches (frost.js sunlit), by rain;
//   the city's ground gives a little heat from below.
// - Traffic and salt: the Métropole salts its roads as soon as snow comes
//   (viabilité hivernale): the wheels pack the snow of the carriageway into
//   two grey tracks a lane, which the salt turns into a brown slush, while
//   the gutters and the middle keep their loose white. Below about -8 °C
//   salt no longer works and the tracks stay packed. Pavements are trampled
//   grey along their middle.
// - Grip (car tyres, summer tyres as most Lyon cars have; shoes): loose
//   fresh snow ~0.3 (a shoe bites into it: 0.45), packed snow ~0.18 (0.25),
//   slush ~0.38 and a wet drag; thin snow in patches over the bare ground
//   (road friction surveys, VTI/PIARC). Through frost.js at(): the wheels
//   (surfaces.js), the feet of the player and of the passers-by.
// - Ploughing: a tyre pushing through loose snow meets a rolling resistance
//   rising with the depth (~0.03 at 5 cm, ~0.15 at 20 cm: Bekker's soft
//   ground), and walking through it is slower (wading).
// - Traces: every tyre near the camera presses its track in the snow (the
//   tread's blocks printed in it, the snow heaped beside), dark down to the
//   road where it is thin or slushy; every walker leaves footprints. A ring
//   of 6,000 pieces drawn as a multiplier of the ground (as surfaces.js's
//   ruts), gone as the snow goes.
// - Thrown: wheels in loose snow throw up a powder; a car driven fast loses
//   the snow on its roof in puffs.
// - On things: car roofs, bonnets and boots (each car its own: parked ones
//   load up, a car driven fast is blown clean, a running engine melts its
//   bonnet), roofs, ledges and kerb tops, the trees' twigs and limbs (which
//   the wind and the sun shake and melt clean first): world/snowFx.js.

import * as THREE from 'three';
import { clamp, makeRng } from '../util.js';
import { WEATHER } from './weather.js';
import { GROUND_FX } from '../world/groundDetail.js';
import { SNOW_FX } from '../world/snowFx.js';
import { reliefUniforms, RELIEF_GLSL } from '../world/relief.js';
import { SHELTER, SHELTER_GLSL } from '../world/shelterFx.js';

const rnd = makeRng(0x5a0f1e);
const RATE = 3.0; // cm of fresh snow a game hour at full fall
const FLAKES = 14000, FBOX = 34, FH = 22;
const TRACKS = 6000;
const POWDER = 700;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
// How much of a flake landing on a surface at t °C stays.
const stick = (t) => smooth(1.6, -0.3, t);
// Grip: [tyre, shoe] on loose snow, packed snow, slush.
const MU_LOOSE = [0.3, 0.5], MU_PACK = [0.18, 0.25], MU_SLUSH = [0.38, 0.4];
// Where the wheels run in a lane, measured from the kerb (m): two tracks
// a lane of 3.2 m, a little wander (as the ground shader draws it).
export function trackBand(y, wx, wz) {
  const ly = y + (vnoise(wx * 0.04 + 3, wz * 0.04 + 3) - 0.5) * 0.6;
  const ph = ((ly % 3.2) + 3.2) % 3.2;
  const a = (ph - 1.0) / 0.3, b = (ph - 2.6) / 0.3;
  return Math.max(Math.exp(-a * a), Math.exp(-b * b)) * smooth(0.5, 0.9, y);
}
// The ground shader's value noise (gdHash/gdNoise in groundDetail.js;
// float sin hash: close enough on the CPU for where the tracks run).
function vhash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = vhash(ix, iy), b = vhash(ix + 1, iy), c = vhash(ix, iy + 1), d = vhash(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

// One kind of place's snow: cm on the pavements, the lawns, the
// carriageway; wear of the carriageway (0-0.5 packed into tracks, 0.5-1
// slush in them) and of the pavements (0-1 trampled).
const site = () => ({ pave: 0, grass: 0, road: 0, wear: 0, pack: 0, slush: 0, trod: 0 });

// The falling flakes: quads round the camera, each falling at its own speed,
// drifting with the wind (uDrift: the wind integrated on the CPU, so a
// change of wind never makes them jump) and swaying.
function flakeMesh() {
  const seed = new Float32Array(FLAKES * 4 * 4), corner = new Float32Array(FLAKES * 4 * 2);
  const index = new Uint32Array(FLAKES * 6);
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < FLAKES; i++) {
    const s = [Math.random(), Math.random(), Math.random(), Math.random()];
    for (let k = 0; k < 4; k++) { seed.set(s, (i * 4 + k) * 4); corner.set(C[k], (i * 4 + k) * 2); }
    index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLAKES * 4 * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uAmount: { value: 0 }, uDrift: { value: new THREE.Vector2() },
      uColor: { value: new THREE.Color() }, uScale: { value: 500 }, uSize: { value: 1 },
      uLive: GROUND_FX.uLive, uLampK: { value: 0 },
      // What covers the ground (systems/shelter.js): no flake under it.
      // uWindF: the wind carrying them (m/s).
      uWindF: { value: new THREE.Vector2() }, ...SHELTER, ...reliefUniforms,
    },
    vertexShader: /* glsl */ `attribute vec4 aSeed; attribute vec2 aCorner;
      ${RELIEF_GLSL}
      ${SHELTER_GLSL}
      uniform vec2 uWindF;
      uniform vec3 uCam; uniform float uTime; uniform float uAmount; uniform vec2 uDrift; uniform float uScale; uniform float uSize;
      uniform vec3 uLive[4]; uniform float uLampK;
      varying float vA; varying vec2 vC; varying float vLamp;
      void main() {
        float on = step(aSeed.w, uAmount);
        float sp = 0.75 + fract(aSeed.w * 7.31) * 0.6;
        float fall = fract(aSeed.z - uTime * sp / ${FH.toFixed(1)});
        float y = uCam.y - ${(FH * 0.35).toFixed(1)} + fall * ${FH.toFixed(1)};
        // (each flake sways on its own little helix as it falls)
        float ph = uTime * (1.2 + fract(aSeed.x * 13.7) * 1.6) + aSeed.y * 40.0;
        float sw = 0.12 + 0.25 * fract(aSeed.z * 3.3);
        vec2 p = aSeed.xy * ${FBOX.toFixed(1)} + uDrift + vec2(cos(ph), sin(ph)) * sw;
        p += ${FBOX.toFixed(1)} * floor((uCam.xz - p) / ${FBOX.toFixed(1)} + 0.5);
        // (stopped by what stands over its way down, up the wind)
        if (on > 0.5 && uShBox.w > 0.5 && fract(aSeed.w * 91.7 + aSeed.x * 13.3) < shOver(p, y - reliefY(p), uWindF / sp)) on = 0.0;
        vec4 mv = viewMatrix * vec4(p.x, y, p.y, 1.0);
        // About a centimetre across (wet snow near 0 °C in bigger flakes),
        // never under a pixel and a half (fainter instead).
        float s = (0.006 + 0.012 * fract(aSeed.x * 5.9)) * uSize;
        float px = s * uScale / max(-mv.z, 0.1);
        float sMin = 0.75 * max(-mv.z, 0.1) / uScale;
        mv.xy += aCorner * max(s, sMin);
        gl_Position = projectionMatrix * mv;
        float d = length(p - uCam.xz);
        float lamp = 0.0;
        for (int i = 0; i < 4; i++) {
          vec3 L = uLive[i];
          float r = length(vec3(p.x - L.x, (y - 5.5) * 0.7, p.y - L.y));
          lamp += L.z * pow(max(0.0, 1.0 - r / 8.0), 1.5);
        }
        vLamp = lamp * uLampK;
        vA = on * min(1.0, px / 0.75 + 0.15) * (1.0 - smoothstep(${(FBOX * 0.32).toFixed(1)}, ${(FBOX * 0.5).toFixed(1)}, d)) * smoothstep(0.25, 1.0, -mv.z);
        vC = aCorner;
      }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vA; varying vec2 vC; varying float vLamp;
      void main() {
        float a = vA * smoothstep(1.0, 0.35, length(vC)) * 0.85;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor * (1.0 + vLamp * 2.5) + vec3(1.0, 0.78, 0.5) * vLamp * 1.5, min(a, 0.95));
      }`,
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  m.userData.noAO = true;
  m.name = 'flocons';
  return m;
}

// Tracks and footprints: a quad from (x0, z0) to (x1, z1), w wide, as a
// multiplier of the ground (surfaces.js's ruts). iDat: width, strength,
// type (0 a tyre in snow, 1 a footprint, 2 a tyre down to the wet road),
// tread phase.
const TRACK_VERT = /* glsl */ `
attribute vec4 iSeg; attribute vec4 iDat;
varying vec2 vUv; varying vec4 vDat; varying float vFade; varying float vAlong;
uniform float uHead; uniform float uCap; uniform vec3 uCam;
${RELIEF_GLSL}
void main() {
  vec2 a = iSeg.xy, b = iSeg.zw, d = b - a;
  float L = max(length(d), 1e-4);
  vec2 f = d / L, s = vec2(-f.y, f.x);
  float w = iDat.x, print = step(0.5, iDat.z) * step(iDat.z, 1.5);
  float ext = print > 0.5 ? 0.0 : min(0.5 * w, 0.12);
  float wide = print > 0.5 ? 1.15 : 1.9;
  vec2 p = a + f * (position.y * (L + 2.0 * ext) - ext) + s * position.x * w * wide;
  vec3 wp = vec3(p.x, reliefY(p) + 0.02, p.y);
  vUv = vec2(position.x * wide, position.y);
  vAlong = position.y * L;
  vDat = iDat;
  float age = mod(uHead - float(gl_InstanceID) + uCap, uCap);
  vFade = smoothstep(uCap, uCap * 0.85, age) * (1.0 - smoothstep(60.0, 85.0, distance(wp, uCam)));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const TRACK_FRAG = /* glsl */ `
varying vec2 vUv; varying vec4 vDat; varying float vFade; varying float vAlong;
uniform float uSnowK;
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float u = abs(vUv.x), k = clamp(vDat.y, 0.0, 1.0) * vFade * uSnowK, type = vDat.z;
  if (k < 0.004 || u > 0.98) discard;
  vec3 m = vec3(1.0);
  if (type > 0.5 && type < 1.5) {
    // A shoe: the sole and the heel pressed in, the lugs printed, the
    // snow pushed up round the edge.
    float y = vUv.y;
    float sole = length(vec2(u / 0.95, (y - 0.68) / 0.33));
    float heel = length(vec2(u / 0.85, (y - 0.17) / 0.17));
    float e = min(sole, heel);
    if (e > 1.25) discard;
    float in1 = 1.0 - smoothstep(0.85, 1.0, e);
    float rim = smoothstep(0.9, 1.0, e) * (1.0 - smoothstep(1.05, 1.25, e));
    float lug = step(0.5, fract(y * 9.0 + step(0.5, fract(vUv.x * 2.0)) * 0.5)) - 0.5;
    m = mix(vec3(1.0), vec3(0.78, 0.8, 0.86) * (1.0 + 0.1 * lug), in1) * mix(vec3(1.0), vec3(1.06), rim);
  } else {
    float band = 1.0 - smoothstep(0.42, 0.55, u);
    float ridge = smoothstep(0.45, 0.6, u) * (1.0 - smoothstep(0.72, 0.95, u));
    float along = vAlong + vDat.w;
    float fw = fwidth(along);
    // (the tread's blocks, sharp in snow: a chevron every 3-4 cm)
    float tr = (step(0.5, fract(along / 0.034 + abs(vUv.x) * 0.9 + h1(floor(vUv.x * 4.0)) * 0.3)) - 0.5) * (1.0 - smoothstep(0.01, 0.03, fw));
    vec3 bed = type < 0.5 ? vec3(0.8, 0.81, 0.86) * (1.0 + 0.14 * tr) : vec3(0.42, 0.41, 0.42) * (1.0 + 0.08 * tr);
    m = mix(vec3(1.0), bed, band) * mix(vec3(1.0), vec3(1.06), ridge);
  }
  m = mix(vec3(1.0), m, k);
  gl_FragColor = vec4(m * 0.5, 1.0);
}`;

// Powder thrown up by the wheels, blown off the roofs.
const POW_VERT = /* glsl */ `
attribute float aA; attribute float aS;
uniform float uScale;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aS * uScale / max(-mv.z, 0.5), 1.0, 90.0);
  vA = aA;
}`;
const POW_FRAG = /* glsl */ `
uniform vec3 uColor; varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = vA * smoothstep(0.25, 0.0, dot(d, d));
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
}`;

export class Snow {
  constructor(game) {
    this.game = game;
    this.fall = 0; // 0-1: how hard it snows (whatever the air)
    this.fs = 1; // share of the precipitation that comes down as snow
    this.sh = site(); this.lt = site(); this.dk = site();
    this.roof = 0; this.tree = 0; this.car = 0; this.ledge = 0;
    this.on = false;
    this.split = false;
    this.forced = null; // tests: set({ ... })
    this.test = null; // tests: rectangles { x0, x1, z0, z1, d, pack, slush }
    this.slick = 0; // how slippery the roads are on the whole (traffic.js through frost.icy)
    this.drift = new THREE.Vector2();
    this.time = 0;
    this.told = 0;
    this.flakes = null; this.tracks = null; this.powder = null;
    this.ti = 0; this.tN = 0;
    this.pi = 0; this.pAlive = 0;
    this.stats = { tracks: 0, prints: 0, puffs: 0, cars: 0 };
    this.carsLeft = 0; // cars still carrying snow (cars() runs while any do)
    this._o = { mu: 0, black: 0, plate: 0, rime: 0, t: 0, snow: 0, cover: 0, pack: 0, slush: 0 };
  }

  // Pinned by a test: { fall, pave, grass, road, wear, trod, roof, tree,
  // car } (cm; wear and trod 0-1), held; null frees them.
  set(o) {
    this.forced = o || null;
    if (o) {
      for (const S of [this.sh, this.lt, this.dk]) {
        for (const k of ['pave', 'grass', 'road', 'trod']) if (o[k] !== undefined) S[k] = o[k];
        if (o.wear !== undefined) { S.wear = o.wear; S.pack = Math.min(1, o.wear * 2); S.slush = Math.max(0, o.wear * 2 - 1); }
      }
      for (const k of ['fall', 'roof', 'tree', 'car']) if (o[k] !== undefined) this[k] = o[k];
      this.update(0);
    }
  }

  reset() {
    for (const S of [this.sh, this.lt, this.dk]) Object.assign(S, site());
    this.roof = this.tree = this.car = this.ledge = 0;
    this.tN = 0; this.ti = 0;
    if (this.tracks) { this.tracks.geometry.instanceCount = 0; this.tracks.visible = false; }
    for (const v of this.game.vehicles) v.snowC = undefined;
  }

  // The air's snow: the weather's, the air from frost.js.
  update(dt) {
    const g = this.game, W = g.weather, fr = g.frost;
    if (!W || !g.sky || !fr) return;
    this.time += dt;
    const F = this.forced;
    const st = W.state === 'neige' && W.overcast > 0.7 ? 0.75 : 0;
    const fast = W.mode === 'neige' ? 4 : 1;
    if (!(F && F.fall !== undefined)) this.fall += (st - this.fall) * Math.min(1, dt * 0.02 * fast);
    const ta = fr.air();
    this.fs = smooth(2.2, 0.4, ta);
    const h = dt * 24 / g.sky.dayLength; // game hours
    const add = RATE * this.fall * this.fs * h;
    const oc = WEATHER.overcast, rain = WEATHER.rain;
    let sun = 0;
    const sk = g.sky;
    if (sk.sun && sk.sun.intensity > 0) {
      const p = sk.sun.position, t = sk.sun.target.position, l = Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z) || 1;
      sun = Math.max(0, (p.y - t.y) / l) * (1 - 0.85 * oc);
    }
    const warm = Math.max(0, ta);
    const salt = ta > -8 ? 1 : 0.25;
    const wind = g.wind ? g.wind.here || 0 : 2;
    for (const key of ['sh', 'lt', 'dk']) {
      const S = this[key], T = fr[key];
      // (melt in cm a game hour: air, sun where it reaches, rain, the
      // city's ground from below — none under a deck)
      const m0 = 0.25 * warm + (key === 'lt' ? 2.2 * sun : 0.12 * sun) + 1.5 * rain;
      const ground = key === 'dk' ? 0 : 0.05;
      if (!(F && F.pave !== undefined)) S.pave = Math.max(0, S.pave + add * stick(T.road) - (m0 + ground) * h);
      if (!(F && F.grass !== undefined)) S.grass = Math.max(0, S.grass + add * stick(T.grass) - (m0 + 0.02) * h);
      if (!(F && F.road !== undefined)) {
        // (the carriageway: salted and driven on, it goes faster)
        S.road = Math.max(0, S.road + add * stick(T.road) - (m0 + ground + 1.0 * salt * S.slush) * h);
      }
      if (!(F && F.wear !== undefined)) {
        if (S.road > 0.15) {
          S.pack = Math.min(1, S.pack + h * 1.6 * (1 - S.pack));
          // (salt turns the packed tracks into slush; hard cold freezes it back)
          S.slush = clamp(S.slush + h * (ta > -8 ? 0.8 * salt * S.pack : -0.5), 0, S.pack);
        } else { S.pack = Math.max(0, S.pack - h * 2); S.slush = Math.max(0, S.slush - h * 2); }
        S.wear = clamp(0.5 * S.pack + 0.5 * S.slush, 0, 1);
      }
      if (!(F && F.trod !== undefined)) S.trod = S.pave > 0.2 ? Math.min(1, S.trod + h * 0.5 * (1 - S.trod)) : Math.max(0, S.trod - h * 2);
      // Snow falling on a surface above 0 °C cools it as it melts; lying,
      // it holds it at 0 °C (frost.js's surface temperatures).
      if (!(fr.forced && fr.forced.road !== undefined)) {
        const cool = Math.min(1, dt * (0.03 * this.fall * this.fs + (S.pave > 0.5 ? 0.04 : 0)));
        if (T.road > 0) T.road += (0 - T.road) * cool;
        const coolG = Math.min(1, dt * (0.03 * this.fall * this.fs + (S.grass > 0.5 ? 0.04 : 0)));
        if (T.grass > 0) T.grass += (0 - T.grass) * coolG;
      }
    }
    // Roofs (over heated rooms), ledges and kerbs (the pavements' stone),
    // the trees' twigs (shaken by the wind, warmed by the sun), the cars'
    // roofs out in the street (metal radiating to the sky: colder than the
    // air at night).
    const night = sk.night ?? 0;
    if (!(F && F.roof !== undefined)) this.roof = Math.max(0, this.roof + add * stick(fr.sh.grass + 0.6) - (0.25 * warm + 1.2 * sun + 1.5 * rain + 0.04) * h);
    this.ledge = this.sh.pave;
    if (!(F && F.tree !== undefined)) this.tree = clamp(this.tree + add * 0.22 * stick(ta - 0.3) - (0.35 * warm + 0.9 * sun + 0.5 * rain + 0.05 * Math.max(0, wind - 4)) * h, 0, 1);
    if (!(F && F.car !== undefined)) this.car = Math.max(0, this.car + add * stick(ta - 1.2 * night * (1 - oc)) - (0.25 * warm + 1.2 * sun + 1.5 * rain) * h);
    // (as frost.js: the shade and the sun differ once the sun has worked)
    const a = this.sh, b = this.lt;
    this.split = Math.abs(a.pave - b.pave) + Math.abs(a.grass - b.grass) + Math.abs(a.road - b.road) > 0.05;
    if (this.split) fr.split = true;
    const any = (S) => S.pave > 0.02 || S.grass > 0.02 || S.road > 0.02;
    this.on = !!this.test || any(this.sh) || any(this.lt) || any(this.dk);
    if (this.on) fr.on = true;
    // How slippery the roads are, for the traffic (frost.icy).
    const r = this.sh;
    this.slick = smooth(0.2, 2, r.road) * (0.5 + 0.3 * r.pack - 0.15 * r.slush);
    fr.icy = Math.max(fr.icy, this.slick);
    // Meltwater wets the streets.
    if (dt > 0 && W && (r.pave > 0.1 || r.road > 0.1) && warm > 0) W.wet = Math.min(1, W.wet + dt * 0.004 * Math.min(1, warm));
    this.publish();
    if (dt <= 0) return;
    if (g.interior) { this.hide(); return; }
    if (this.car > 0.01 || this.carsLeft > 0) this.cars(dt, h, add, ta);
    this.drawFlakes(dt);
    this.walkers(dt);
    if (this.pAlive || (this.powder && this.powder.visible)) this.puffs(dt);
    if (this.tracks) {
      this.tracks.visible = this.tN > 0 && this.cover() > 0.01;
      const u = this.tracks.material.uniforms;
      u.uCam.value.copy(g.camera.position);
      u.uSnowK.value = this.cover();
    }
    this.tell();
  }

  // How white the street is on the whole (0-1): tracks fade with it.
  cover() { return smooth(0.1, 1.2, Math.max(this.sh.pave, this.sh.road, this.lt.pave)); }

  publish() {
    const put = (u, S) => u.value.set(S.pave, S.grass, S.road, S.wear);
    put(GROUND_FX.uSnow, this.sh);
    put(GROUND_FX.uSnowS, this.lt);
    put(GROUND_FX.uSnowB, this.dk);
    GROUND_FX.uSnowX.value.set(this.sh.trod, this.lt.trod, this.dk.trod, this.fall * this.fs);
    SNOW_FX.uSnowRoof.value = this.roof;
    SNOW_FX.uSnowLedge.value = this.ledge;
    SNOW_FX.uSnowTree.value = this.tree;
  }

  hide() {
    if (this.flakes) this.flakes.visible = false;
    if (this.tracks) this.tracks.visible = false;
    if (this.powder) this.powder.visible = false;
  }

  tell() {
    const g = this.game;
    if (!g.hud || g.state !== 'play') return;
    const falling = this.fall * this.fs > 0.25;
    if (falling && this.told === 0) { this.told = 1; g.hud.toast('Il neige sur Lyon : les pelouses et les toits blanchissent, la chaussée devient glissante.'); }
    else if (this.told === 1 && this.sh.road > 1 && this.sh.pack > 0.3) { this.told = 2; g.hud.toast('La neige tient : freinez tôt, les pneus ne tiennent plus qu’un tiers de leur prise.'); }
    else if (this.told > 0 && !falling && !this.on) this.told = 0;
  }

  // Snow at (x, z) on top of what frost.js found there (o: its result for
  // a tyre or a shoe, kind 0 paving or road, 2 gravel, 3 grass): the cover,
  // its depth, and the grip it leaves.
  at(x, z, kind, foot, o) {
    o.snow = 0; o.cover = 0; o.pack = 0; o.slush = 0;
    if (!this.on || this.game.interior) return o;
    let d = 0, pack = 0, slush = 0;
    let hit = false;
    if (this.test) {
      for (const r of this.test) {
        if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue;
        d = r.d ?? 3; pack = r.pack ?? 0; slush = r.slush ?? 0; hit = true;
        break;
      }
    }
    if (!hit) {
      const fr = this.game.frost, pz = this.game.puddles;
      const S = fr.deck(x, z) ? this.dk : fr.split && fr.sunlit(x, z) ? this.lt : this.sh;
      const k = kind === 3 ? 3 : pz ? pz.kind(x, z) : 1;
      if (k === 3) d = S.grass;
      else if (k === 0) {
        // The carriageway: tracks packed (slushy) by the traffic, loose
        // snow heaped in the gutter and between them.
        const y = -pz.kerb(x, z);
        const tr = trackBand(y, x, z) * S.pack;
        d = S.road * (1 - 0.75 * tr) * (y < 0.6 ? 1.3 : 1);
        pack = tr * (1 - S.slush / Math.max(S.pack, 1e-3));
        slush = tr * S.slush / Math.max(S.pack, 1e-3);
      } else {
        d = S.pave;
        // (trampled along the middle of the pavement)
        pack = S.trod * 0.7;
      }
      // (under an awning, a parked car, a crown: what reached the ground there)
      const sh = this.game.shelter;
      if (sh && sh.on) { const k = sh.snowAt(x, z); d *= k; pack *= k; slush *= k; }
      if (d <= 0.02) return o;
    }
    const f = foot ? 1 : 0;
    const cover = smooth(0.05, 0.8, d + 0.5 * (pack + slush));
    let mu = MU_LOOSE[f];
    if (kind === 3 && !foot) mu = 0.25;
    mu += (MU_PACK[f] - mu) * pack;
    mu += (MU_SLUSH[f] - mu) * slush;
    // (over whatever lies under it: ice, hoarfrost, the bare ground)
    o.mu = o.mu + (mu - o.mu) * cover;
    o.snow = d * (1 - pack - slush) + 0; o.cover = cover; o.pack = pack; o.slush = slush;
    return o;
  }

  // Extra rolling resistance of a tyre in d cm of loose snow (ploughing).
  crr(d) { return d > 0.3 ? 0.0045 * d + 0.00015 * d * d : 0; }

  // Walking pace kept through d cm of snow: wading, as a share.
  wade(d) { return d > 2 ? 1 / (1 + (d - 2) / 18) : 1; }

  // A tyre near the camera rolling on snow (surfaces.js, per wheel): its
  // track from where it was, and a powder off the tread.
  wheel(v, i, wx, wz, w, rub, o) {
    const L0 = v.snLast || (v.snLast = new Float32Array(8).fill(NaN)), D = v.snDist || (v.snDist = new Float32Array(4));
    const lx = L0[i * 2], lz = L0[i * 2 + 1];
    if (Number.isNaN(lx)) { L0[i * 2] = wx; L0[i * 2 + 1] = wz; return; }
    const L = Math.hypot(wx - lx, wz - lz);
    if (L < 0.3) return;
    if (L > 3) { L0[i * 2] = wx; L0[i * 2 + 1] = wz; return; }
    // (down to the dark, wet road where the snow is thin or slushy)
    const dark = o.slush > 0.4 || o.snow < 1.2;
    const k = dark ? 0.6 + 0.4 * Math.max(o.slush, 1 - o.snow / 1.2) : clamp(0.45 + o.snow / 6, 0.45, 1);
    this.lay(lx, lz, wx, wz, w, k, dark ? 2 : 0, D[i]);
    this.stats.tracks++;
    D[i] = (D[i] + L) % 100;
    L0[i * 2] = wx; L0[i * 2 + 1] = wz;
    // Powder off a tread spinning or running fast through loose snow.
    const sp = v.speed || 0;
    if (o.snow > 1 && (sp > 5 || rub > 2) && rnd() < Math.min(1, (sp + rub * 2) / 25) * Math.min(1, o.snow / 4)) {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      this.puff(wx - fx * 0.3, 0.15, wz - fz * 0.3, (v.vx || 0) * 0.3 - fx * rub * 0.3, 0.6 + rnd() * 0.8, (v.vz || 0) * 0.3 - fz * rub * 0.3, 0.25 + 0.2 * rnd(), 0.35);
    }
  }

  lay(x0, z0, x1, z1, w, k, type, along) {
    if (!this.tracks) this.initTracks();
    const R = this.tracks, i = this.ti;
    R.seg[i * 4] = x0; R.seg[i * 4 + 1] = z0; R.seg[i * 4 + 2] = x1; R.seg[i * 4 + 3] = z1;
    R.dat[i * 4] = w; R.dat[i * 4 + 1] = k; R.dat[i * 4 + 2] = type; R.dat[i * 4 + 3] = along;
    R.iSeg.addUpdateRange(i * 4, 4); R.iSeg.needsUpdate = true;
    R.iDat.addUpdateRange(i * 4, 4); R.iDat.needsUpdate = true;
    this.ti = (i + 1) % TRACKS;
    this.tN = Math.min(TRACKS, this.tN + 1);
    R.geometry.instanceCount = this.tN;
    R.material.uniforms.uHead.value = this.ti - 1;
  }

  initTracks() {
    const geo = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1, 1, 1);
    q.translate(0, 0.5, 0);
    geo.index = q.index;
    geo.setAttribute('position', q.attributes.position);
    const seg = new Float32Array(TRACKS * 4), dat = new Float32Array(TRACKS * 4);
    const iSeg = new THREE.InstancedBufferAttribute(seg, 4), iDat = new THREE.InstancedBufferAttribute(dat, 4);
    iSeg.setUsage(THREE.DynamicDrawUsage); iDat.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iSeg', iSeg); geo.setAttribute('iDat', iDat);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      vertexShader: TRACK_VERT, fragmentShader: TRACK_FRAG,
      uniforms: { ...reliefUniforms, uHead: { value: 0 }, uCap: { value: TRACKS }, uSnowK: { value: 0 }, uCam: { value: new THREE.Vector3() } },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 1;
    m.userData.noAO = true;
    m.name = 'traces-neige';
    m.seg = seg; m.dat = dat; m.iSeg = iSeg; m.iDat = iDat;
    this.game.scene.add(m);
    this.tracks = m;
  }

  // Footprints: the player and the passers-by near the camera, a print
  // each step (alternate feet) where the snow takes one.
  walkers(dt) {
    const g = this.game;
    if (this.cover() < 0.05 && !this.test) return;
    const cam = g.camera.position;
    const step = (o, run) => {
      const I = o.ice;
      if (!I || !I.d || !(I.d.snow > 0.3 || (I.d.cover > 0.4 && I.d.pack < 0.8))) { o.snP = null; return; }
      const P = o.snP || (o.snP = { x: o.x, z: o.z, s: 1, d: 0 });
      const dx = o.x - P.x, dz = o.z - P.z, L = Math.hypot(dx, dz);
      if (L > 4) { P.x = o.x; P.z = o.z; return; }
      const stride = run ? 0.95 : 0.68;
      if (L < stride) return;
      const fx = dx / L, fz = dz / L, sx = fz, sz = -fx;
      const s = P.s;
      const cx = o.x + sx * 0.1 * s, cz = o.z + sz * 0.1 * s;
      // (heel behind, toe ahead: 27 cm)
      this.lay(cx - fx * 0.13, cz - fz * 0.13, cx + fx * 0.14, cz + fz * 0.14, 0.055, Math.min(1, 0.5 + I.d.snow / 4), 1, 0);
      this.stats.prints++;
      P.x = o.x; P.z = o.z; P.s = -s;
    };
    const pl = g.player;
    if (pl && !pl.vehicle && !pl.rag && (pl.y || 0) <= 0.05) step(pl, Math.hypot(pl.vx || 0, pl.vz || 0) > 3.2);
    const list = g.peds && g.peds.list;
    if (list) {
      for (const p of list) {
        if (p.dead || p.inVehicle || p.fly || !p.ice) continue;
        if (Math.abs(p.x - cam.x) > 35 || Math.abs(p.z - cam.z) > 35) { p.snP = null; continue; }
        step(p, (p.vs || 0) > 3.2);
      }
    }
  }

  // The cars' own snow (cm on the roof): parked ones load up like the
  // street, a car driven fast is blown clean (in puffs), a running engine
  // melts it slowly. bodyMat.userData.snow, drawn through the batcher.
  cars(dt, h, add, ta) {
    const g = this.game, cam = g.camera.position;
    const warm = Math.max(0, ta);
    let n = 0, left = 0;
    for (const v of g.vehicles) {
      if (v.isBoat || v.removed || !v.bodyMat || (v.def && (v.def.bike || v.def.tram))) continue;
      if (Math.abs(v.x - cam.x) > 160 || Math.abs(v.z - cam.z) > 160) continue;
      if (v.snowC === undefined) {
        // (met for the first time: as the street's parked cars, less if it
        // came from a garage or has been driven a while)
        const parked = !v.driver && !v.ai;
        v.snowC = this.car * (parked ? 0.85 + 0.3 * rnd() : rnd() < 0.3 ? 0 : 0.3 + 0.6 * rnd());
      }
      const sp = v.speed || 0;
      let c = v.snowC;
      const running = !!(v.driver || v.ai) && !v.dead;
      c += add * (sp < 1 ? 1 : 0.4) * stick(ta - 1) - (0.25 * warm + (running ? 0.35 : 0)) * h;
      if (v.burnTimer > 0 || v.dead) c -= dt * 2;
      if (sp > 9 && c > 0.2) {
        // Blown off the roof: a few percent a second past ~30 km/h.
        const loss = c * Math.min(0.5, (sp - 9) * 0.012 * dt);
        c -= loss;
        if (rnd() < loss * 4 && Math.abs(v.x - cam.x) < 60 && Math.abs(v.z - cam.z) < 60) {
          const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
          this.puff(v.x - fx * v.halfL * 0.4, (v.def.hgt || 1.4) + 0.05, v.z - fz * v.halfL * 0.4, (v.vx || 0) * 0.55, 0.4 + rnd() * 0.6, (v.vz || 0) * 0.55, 0.5 + 0.4 * rnd(), 0.5);
        }
      }
      c = clamp(c, 0, 12);
      v.snowC = c;
      if (c > 0.01) left++;
      // (in steps of half a millimetre: the batcher sends a car's colour
      // again only when it changes)
      const s = Math.round(clamp(c, 0, 8) * 20) / 20;
      if (v.bodyMat.userData.snow !== s) v.bodyMat.userData.snow = s;
      n++;
    }
    this.stats.cars = n;
    this.carsLeft = left;
  }

  puff(x, y, z, vx, vy, vz, size, a) {
    if (!this.powder) this.initPowder();
    const P = this.powder, i = this.pi;
    this.pi = (i + 1) % POWDER;
    P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
    P.vel[i * 3] = vx; P.vel[i * 3 + 1] = vy; P.vel[i * 3 + 2] = vz;
    P.life[i] = 1; P.a0[i] = a; P.sz[i] = size;
    this.pAlive = Math.min(POWDER, this.pAlive + 1);
    this.stats.puffs++;
  }

  initPowder() {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(POWDER * 3), al = new Float32Array(POWDER), sz = new Float32Array(POWDER);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aA', new THREE.BufferAttribute(al, 1));
    g.setAttribute('aS', new THREE.BufferAttribute(sz, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: POW_VERT, fragmentShader: POW_FRAG,
      uniforms: { uScale: { value: 500 }, uColor: { value: new THREE.Color() } },
      transparent: true, depthWrite: false, fog: false,
    });
    const p = new THREE.Points(g, mat);
    p.frustumCulled = false;
    p.renderOrder = 4;
    p.userData.noAO = true;
    p.name = 'poudreuse';
    p.pos = pos; p.al = al; p.sz = sz;
    p.vel = new Float32Array(POWDER * 3); p.life = new Float32Array(POWDER); p.a0 = new Float32Array(POWDER);
    this.game.scene.add(p);
    this.powder = p;
  }

  puffs(dt) {
    const P = this.powder;
    if (!P) return;
    const g = this.game;
    let any = 0;
    for (let i = 0; i < POWDER; i++) {
      if (P.life[i] <= 0) { P.al[i] = 0; continue; }
      any++;
      P.life[i] -= dt * 1.1;
      const k = Math.exp(-3 * dt);
      P.vel[i * 3] *= k; P.vel[i * 3 + 2] *= k; P.vel[i * 3 + 1] = P.vel[i * 3 + 1] * k - 1.2 * dt;
      P.pos[i * 3] += P.vel[i * 3] * dt;
      P.pos[i * 3 + 1] = Math.max(0.05, P.pos[i * 3 + 1] + P.vel[i * 3 + 1] * dt);
      P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
      P.sz[i] += dt * 1.6;
      P.al[i] = Math.max(0, P.life[i]) * P.a0[i];
    }
    this.pAlive = any;
    P.visible = any > 0;
    if (!any) return;
    const geo = P.geometry;
    geo.attributes.position.needsUpdate = geo.attributes.aA.needsUpdate = geo.attributes.aS.needsUpdate = true;
    const sk = g.sky, day = sk.day ?? 1;
    const lit = (0.13 + (0.62 - 0.13) * day) * (1 - 0.25 * WEATHER.overcast);
    P.material.uniforms.uColor.value.setScalar(lit * 1.9);
    P.material.uniforms.uScale.value = g.renderer.domElement.height / (2 * Math.tan((g.camera.fov * Math.PI) / 360));
  }

  drawFlakes(dt) {
    const g = this.game, amt = this.fall * this.fs;
    if (amt < 0.01) { if (this.flakes) this.flakes.visible = false; return; }
    if (!this.flakes) { this.flakes = flakeMesh(); g.scene.add(this.flakes); }
    const f = this.flakes, u = f.material.uniforms, cam = g.camera.position;
    f.visible = true;
    // (the flakes go with the street's wind at the camera, slower near the ground)
    const W = g.wind;
    if (W && W.on && W.at) {
      const w = W.at(cam.x, Math.max(2, cam.y), cam.z);
      if (w) { this.drift.x += (w.x || 0) * 0.8 * dt; this.drift.y += (w.z || 0) * 0.8 * dt; u.uWindF.value.set((w.x || 0) * 0.8, (w.z || 0) * 0.8); }
    } else { this.drift.x += 0.4 * dt; this.drift.y += 0.25 * dt; u.uWindF.value.set(0.4, 0.25); }
    this.drift.x %= FBOX * 1000; this.drift.y %= FBOX * 1000;
    u.uDrift.value.copy(this.drift);
    u.uCam.value.copy(cam);
    u.uTime.value = this.time;
    const low = g.gfx && g.gfx.quality === 'basse';
    u.uAmount.value = clamp(amt * 1.25, 0, 1) * (low ? 0.4 : 1);
    // (bigger, wetter flakes near 0 °C)
    u.uSize.value = 1 + 1.2 * smooth(-3, 0.5, g.frost.air());
    const sk = g.sky, day = sk.day ?? 1;
    const lit = (0.13 + (0.62 - 0.13) * day) * (1 - 0.25 * WEATHER.overcast);
    u.uColor.value.setRGB(lit * 1.95, lit * 2.0, lit * 2.1);
    u.uLampK.value = sk.night ?? 0;
    u.uScale.value = g.renderer.domElement.height / (2 * Math.tan((g.camera.fov * Math.PI) / 360));
  }
}
