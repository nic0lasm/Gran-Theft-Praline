// The cars' glass in the weather. Until now every window stayed the same
// clean dark pane whatever fell on it or froze on it.
//
// - Hoarfrost: a parked car's glass looks at the night sky through nothing
//   (frost.js: 3-4 °C under the air on a clear calm night, colder than the
//   road), so on a December morning the windscreens are white where the
//   street is not. Each car its own share (how long it has stood, a tree
//   or an arcade over it), in the sun gone first. Feathery crystals, milky,
//   the view through them lost.
// - Defrosting: with the engine running the heater blows on the bottom of
//   the windscreen; it clears from the base up as the engine warms (from a
//   cold engine a few minutes in life, kept to under a minute of play), a
//   band of melt water at the front; the rear window's heating lines clear
//   in stripes; the side windows last. Wipers do nothing on frost.
// - Snow: what lies on the roof (snow.js, each car's own) lies on the
//   windscreen and the rear window too. The wipers sweep it off their fan
//   and heap it at its edges; a blade under heavy snow (past ~4 cm) cannot
//   finish its stroke and sweeps a shorter arc; the heater melts it from
//   the base, a fast drive blows it off with the roof's.
// - Rain: drops land on the glass at the rain's rate, more the faster the
//   car goes into it, more again in the spray of the wet road. The blades
//   clear their fan at each stroke and the drops come back between two
//   (each point of the fan knows when a blade last crossed it); beyond the
//   fan they stay. Past ~50 km/h the air pushes the drops up the
//   windscreen and streams them back along the side windows; parked, they
//   hang where they fell and dry slowly after the rain.
// - Wipers: on in the rain, in falling snow, in the spray of the road and
//   for melt water; for the cars near the camera this decides (vehicle.js
//   wipeWant, wipeAmp).
//
// Drawn: the car's own copy of its glass material while something lies on
// it and it is near the camera (the cabin's glass is drawn car by car
// anyway: see-through), the state in its uniforms; in first person the
// windscreen is seen from inside.

import * as THREE from 'three';
import { clamp, makeRng } from '../util.js';
import { WEATHER } from './weather.js';
import { CAR_MAT } from '../entities/carModels.js';

const rnd = makeRng(0x91a2e5);
const NEAR = 75; // m: cars whose glass is drawn weathered (frost, snow)
const NEAR_DROPS = 40; // (drops alone: too small to see further)
const FAR = 90; // (hysteresis)
const STATE = 150; // m: cars whose glass is kept up
const ENG_WARM = 50; // s for a cold engine to give its full heat
const DEF_T = 25; // s of full heat to clear the windscreen to the top (~50 s from a cold engine)
const REAR_T = 24; // s for the heated rear window
const SIDE_T = 70; // s for the side windows
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// The state every car's glass starts from (unchanged = nothing drawn).
const fresh = () => ({ rime: 0, snow: 0, snowR: 0, water: 0, def: 1.3, rear: 1, side: 1, eng: 0, wiped: 0, ridge: 0, since: 99, k: 1, mat: null, on: false, told: false });

export class Glazing {
  constructor(game) {
    this.game = game;
    this.time = 0;
    this.forced = null; // tests: { rime, snow, water, rain } on every car
    this.stats = { cars: 0, drawn: 0, frosted: 0, snowy: 0, wet: 0 };
    this.mats = new Set(); // cars drawn with their own glass material
    this.held = new Set(); // cars that have one (disposed when they go)
  }

  reset() {
    for (const v of this.game.vehicles) if (v.gz) { this.drop(v); v.wipeWant = undefined; v.wipeAmp = undefined; }
  }

  // Pinned by a test: { rime, snow, water } held on every car met (null
  // frees them).
  set(o) { this.forced = o || null; }

  // A car's glass state, made when the car is first met: parked, it has
  // stood there through the night (frost.js's glass where it stands, each
  // car a little more or less: a tree over it, how long it stood); driven,
  // its heater has kept it clear.
  meet(v) {
    const g = this.game, fr = g.frost, s = fresh();
    s.k = 0.7 + 0.6 * rnd();
    const parked = !v.driver && !v.ai;
    if (parked && fr) {
      const S = fr.split && fr.sunlit(v.x, v.z) ? fr.lt : fr.sh;
      s.rime = clamp(S.rimeV * s.k, 0, 1);
      // (cold glass: what lands on it stays)
      s.def = 0; s.rear = s.side = 0;
      s.water = WEATHER.rain > 0.02 ? 1 : WEATHER.wet * 0.7;
    } else {
      s.eng = 1;
      s.water = WEATHER.rain > 0.02 ? 1 : 0;
    }
    v.gz = s;
    return s;
  }

  update(dt) {
    const g = this.game;
    this.time += dt;
    const cam = g.camera.position, fr = g.frost, sn = g.snow;
    const h = dt * 24 / g.sky.dayLength; // game hours
    const rain = WEATHER.rain, wet = WEATHER.wet;
    const fall = sn ? sn.fall * sn.fs : 0;
    const ta = fr ? fr.air() : 8;
    const F = this.forced;
    let n = 0, drawn = 0, frosted = 0, snowy = 0, wetN = 0;
    const pl = g.player;
    for (const v of this.held) if (v.removed) this.drop(v);
    for (const v of g.vehicles) {
      if (!v.wipers || (!v.screenMesh && !v.glassMesh) || v.isBoat || v.isHeli || (v.def && (v.def.bike || v.def.tram))) continue;
      const dx = v.x - cam.x, dz = v.z - cam.z;
      if (Math.abs(dx) > STATE || Math.abs(dz) > STATE) {
        if (v.gz) { this.drop(v); v.wipeWant = undefined; v.wipeAmp = undefined; }
        continue;
      }
      const s = v.gz || this.meet(v);
      n++;
      const running = !!(v.driver || v.ai) && !v.dead && !v.stalled;
      const sp = v.speed || 0;
      // The engine warms while it runs (real seconds: the player waits on
      // it), cools in game time once off (cold again within the hour).
      s.eng = running ? Math.min(1, s.eng + dt / ENG_WARM) : Math.max(0, s.eng - h / 0.75);
      const heat = running ? 0.3 + 0.7 * s.eng : 0;
      if (running) {
        s.def = Math.min(1.3, s.def + dt * heat / DEF_T);
        s.rear = Math.min(1, s.rear + dt / REAR_T);
        s.side = Math.min(1, s.side + dt * heat / SIDE_T);
        // (cleared to the top, what was left goes to water and runs off)
        if (s.def >= 1.25 && s.rime > 0) { s.water = Math.max(s.water, Math.min(1, s.rime)); s.rime = Math.max(0, s.rime - dt * 0.2); }
      } else if (fr) {
        // Standing: the glass goes the way of the street's parked glass.
        const S = fr.split && fr.sunlit(v.x, v.z) ? fr.lt : fr.sh;
        const target = clamp(S.rimeV * s.k, 0, 1);
        const kk = Math.min(1, h / 0.6);
        s.rime += (target - s.rime) * kk;
        // (the heater off, the glass is cold again within half an hour:
        // what lands on it stays)
        s.def = Math.max(0, s.def - h * 2); s.rear = Math.max(0, s.rear - h * 2); s.side = Math.max(0, s.side - h * 2);
      }
      // Snow: the roof's (snow.js keeps each car's), less on the steeper
      // glass; the heater melts it from the base (the shader), the blades
      // sweep their fan.
      const roof = v.snowC || 0;
      // (a windscreen warmed to the top melts what lands on it)
      s.snow = roof * 0.85 * (1 - smooth(0.9, 1.3, s.def));
      s.snowR = roof * 0.7 * (1 - smooth(0.6, 1, s.rear));
      if (s.snow > 0.2) {
        if (v.wipeHz > 0) s.wiped = Math.min(1, s.wiped + dt * v.wipeHz * 0.6 * clamp(1.3 - s.snow / 8, 0.2, 1));
        // (fresh snow fills the fan again between strokes: falling on a
        // standing car it soon hides it)
        if (!(v.wipeHz > 0)) s.wiped = Math.max(0, s.wiped - (sn ? sn.fall * sn.fs : 0) * h * 2.2);
        s.ridge = Math.max(s.ridge, s.wiped);
      } else { s.wiped = 0; s.ridge = Math.max(0, s.ridge - h * 2); }
      // Water: drops while it rains (the shader times them), left on the
      // glass after it, drying in an hour or so (faster in the sun or the
      // wind of driving); melt water from the frost and snow the heater
      // works on; falling snow melting on a warm windscreen.
      if (rain > 0.02) s.water = 1;
      else {
        if (running && s.def < 1.25 && (s.rime > 0.05 || s.snow > 0.2)) s.water = Math.max(s.water, 0.6 * s.def);
        if (running && fall > 0.1 && heat > 0.5) s.water = Math.max(s.water, 0.5);
        if (wet > 0.4 && sp > 8) s.water = Math.max(s.water, 0.35 * wet);
        s.water = Math.max(0, s.water - h * (0.8 + (running ? sp * 0.04 : 0)));
      }
      if (F) {
        if (F.rime !== undefined) s.rime = F.rime;
        if (F.snow !== undefined) { s.snow = F.snow; s.snowR = F.snow * 0.8; }
        if (F.water !== undefined) s.water = F.water;
      }
      // The wipers: on in the rain, in falling snow, in the road's spray,
      // for melt water; a blade under heavy snow sweeps a shorter arc.
      if (running && v.wipers.length) {
        const spray = wet > 0.4 && sp > 8 ? 0.45 : 0;
        let want = rain > 0.08 ? 0.55 + 0.9 * rain : fall > 0.12 ? 0.75 : s.snow > 0.3 && s.def < 1.25 ? 0.5 : spray > 0 ? 0.42 : s.water > 0.3 && s.def > 0.4 ? 0.5 : 0;
        if (F && F.wipe !== undefined) want = F.wipe;
        v.wipeWant = want;
        v.wipeAmp = 1.75 * clamp(1.25 - Math.max(0, s.snow - 2) / 6, 0.3, 1);
        if (want > 0) s.since = 0;
      } else { v.wipeWant = undefined; v.wipeAmp = undefined; }
      if (!(v.wipeHz > 0)) s.since = Math.min(999, s.since + dt);
      // Told once, as he gets in.
      if (pl && pl.vehicle === v && !s.told && s.rime > 0.35 && s.def < 0.3 && g.hud && g.state === 'play') {
        s.told = true;
        g.hud.toast('Pare-brise givré : le dégivrage le dégage par le bas dès que le moteur chauffe. Les essuie-glaces n’y peuvent rien.');
      }
      const white = s.rime > 0.02 || s.snow > 0.1 || s.snowR > 0.1, drops = s.water > 0.02 || rain > 0.02;
      const d2 = dx * dx + dz * dz, r = white ? NEAR : drops ? NEAR_DROPS : 0, r2 = (s.on ? r + FAR - NEAR : r) ** 2;
      if (r > 0 && d2 < r2 && v.mesh && v.mesh.visible) { this.apply(v, s, sp, rain, wet); drawn++; }
      else if (s.on) this.restore(v);
      if (s.rime > 0.3) frosted++;
      if (s.snow > 0.5) snowy++;
      if (s.water > 0.3) wetN++;
    }
    const st = this.stats;
    st.cars = n; st.drawn = drawn; st.frosted = frosted; st.snowy = snowy; st.wet = wetN;
  }

  // The glass of v drawn with its state: the car's own material on every
  // pane still whole (a cracked one keeps its cracks).
  apply(v, s, sp, rain, wet) {
    if (!s.mat) { s.mat = this.material(v); if (s.mat) this.held.add(v); }
    if (!s.mat) return;
    const m = s.mat, u = m.userData.gz, base = v.glassMat0;
    if (!s.on) { s.on = true; this.mats.add(v); }
    const swap = (o) => { if (o && o.material === base) o.material = m; };
    swap(v.screenMesh); swap(v.glassMesh);
    for (const d of v.doors) swap(d.glass);
    // (drops a second per cell: the rain, the car going into it, the spray)
    const rate = rain * (0.5 + sp / 9) + (wet > 0.4 ? wet * Math.max(0, sp - 6) * 0.03 : 0);
    u.uGzA.value.set(s.rime, s.snow, s.snowR, s.water);
    u.uGzB.value.set(s.def, s.rear, s.side, s.wiped);
    u.uGzW.value.set(v.wipeT || 0, Math.max(0.05, v.wipeHz || (0.55 + 0.9 * Math.max(rain, 0.3)) * (v.wipeRate || 1)), s.since, v.wipeAmp ?? 1.75);
    u.uGzR.value.set(rate, Math.abs(v.forwardSpeed || 0), this.time, s.ridge);
  }

  restore(v) {
    const s = v.gz;
    if (!s || !s.on) return;
    s.on = false;
    this.mats.delete(v);
    const m = s.mat, base = v.glassMat0;
    const back = (o) => { if (o && o.material === m) o.material = base; };
    back(v.screenMesh); back(v.glassMesh);
    for (const d of v.doors) back(d.glass);
  }

  drop(v) {
    this.restore(v);
    if (v.gz && v.gz.mat) v.gz.mat.dispose();
    this.held.delete(v); this.mats.delete(v);
    v.gz = null;
  }

  // v's own copy of its glass: the uniforms its state goes in, the frame
  // of its windscreen and wipers.
  material(v) {
    const base = v.glassMat0;
    if (!base) return null;
    const see = base === CAR_MAT.glassSee;
    const m = base.clone();
    m.side = THREE.DoubleSide; // (seen from inside too: first person, the far windows)
    m.forceSinglePass = true; // (one draw, not a back pass and a front pass)
    const u = {
      uGzA: { value: new THREE.Vector4() }, uGzB: { value: new THREE.Vector4() },
      uGzW: { value: new THREE.Vector4() }, uGzR: { value: new THREE.Vector4() },
      uGzP0: { value: new THREE.Vector3(9, 9, 9) }, uGzP1: { value: new THREE.Vector3(9, 9, 9) },
      uGzU: { value: new THREE.Vector3(0, 1, 0) }, uGzY: { value: new THREE.Vector4(0, 1, 0, 1) }, uGzL: { value: 0.5 },
    };
    // Wipers: pivots at the base of the screen, the blade along x at rest
    // turning up the glass (u: the screen's up, in its plane).
    const arms = v.wipers || [];
    if (arms.length) {
      const p0 = arms[0].parent, p1 = arms[1] ? arms[1].parent : null;
      u.uGzP0.value.copy(p0.position);
      if (p1) u.uGzP1.value.copy(p1.position);
      u.uGzU.value.set(0, 0, -1).applyQuaternion(p0.quaternion);
      u.uGzL.value = (v.def.wid || 1.8) * 0.36;
    }
    // The windscreen's height (its base, its top), the belt and the roof.
    const sg = v.screenMesh && v.screenMesh.geometry;
    if (sg) { if (!sg.boundingBox) sg.computeBoundingBox(); u.uGzY.value.x = sg.boundingBox.min.y; u.uGzY.value.y = sg.boundingBox.max.y; }
    else { u.uGzY.value.x = v.beltY || 0.9; u.uGzY.value.y = v.def.hgt || 1.4; }
    u.uGzY.value.z = v.beltY || 0.9; u.uGzY.value.w = v.def.hgt || 1.4;
    m.userData.gz = u;
    const prev = base.onBeforeCompile;
    m.onBeforeCompile = function (shader, r) {
      if (see && prev) prev.call(this, shader, r);
      Object.assign(shader.uniforms, u);
      shader.vertexShader = 'varying vec3 vGzP;\nvarying vec3 vGzN;\nvarying vec3 vGzT1;\nvarying vec3 vGzT2;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vGzP = position; vGzN = normal;
        {
          vec3 t1 = abs(normal.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), normal));
          vec3 t2 = cross(normal, t1);
          vGzT1 = normalize(normalMatrix * t1); vGzT2 = normalize(normalMatrix * t2);
        }`);
      shader.fragmentShader = GZ_HEAD + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 gz = gzGlass();
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.9), gz.x * 0.94);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.8, 0.84), gz.y);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.62, gz.x);
        roughnessFactor = mix(roughnessFactor, 0.85, gz.y);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor *= 1.0 - max(gz.x, gz.y);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal + (vGzT1 * gzTilt.x + vGzT2 * gzTilt.y) * (gl_FrontFacing ? 1.0 : -1.0));
        // (frost and snow seen from inside glow with the daylight through
        // them: lit as their outer face)
        if (!gl_FrontFacing && max(gz.x, gz.y) > 0.5) normal = -normal;`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - max(gz.x, gz.y);
        #endif`)
        .replace('#include <opaque_fragment>', `diffuseColor.a = mix(diffuseColor.a, 0.94, gz.x);
        diffuseColor.a = mix(diffuseColor.a, 1.0, gz.y);
        diffuseColor.a = min(1.0, diffuseColor.a + gz.z * 0.14);
        #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'carGlassWeather-' + (see ? 1 : 0);
    m.needsUpdate = true;
    return m;
  }
}

// The glass's weather, per fragment: x frost cover, y snow cover, z drop
// (0-1), and gzTilt the slope of a drop's dome (in the pane's tangents).
const GZ_HEAD = /* glsl */ `
uniform vec4 uGzA; // rime (0-1), snow on the screen (cm), on the rear window, water (0-1)
uniform vec4 uGzB; // defrost front (0-1.3 of the screen), rear heat, side windows, wiped share
uniform vec4 uGzW; // wipe phase, strokes a second, seconds since the blades stopped, arc (rad)
uniform vec4 uGzR; // drops a second per cell, forward speed (m/s), time (s), snow heaped by the blades
uniform vec3 uGzP0;
uniform vec3 uGzP1;
uniform vec3 uGzU;
uniform vec4 uGzY; // screen base y, screen top y, belt, roof
uniform float uGzL;
varying vec3 vGzP;
varying vec3 vGzN;
varying vec3 vGzT1;
varying vec3 vGzT2;
vec2 gzTilt = vec2(0.0);
float gzH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gzN(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gzH(i), gzH(i + vec2(1.0, 0.0)), f.x), mix(gzH(i + vec2(0.0, 1.0)), gzH(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Hoarfrost: feathers of crystals grown from seeds, denser where thick.
float gzFrost(vec2 p, float r) {
  float n1 = gzN(p * 3.0), n2 = gzN(p * 8.0 + 5.0), n3 = gzN(p * 21.0 + 11.0);
  float n = n1 * 0.55 + n2 * 0.3 + n3 * 0.15;
  // (veins where the crystals grew long, the ferns: each patch of glass
  // its own way, bent by the slow noise)
  vec2 c = floor(p * 3.5 + n1 * 1.5);
  float a0 = gzH(c) * 3.1416, a1 = a0 + 0.9 + gzH(c + 2.7) * 1.2;
  float fa = 1.0 - abs(sin(dot(p, vec2(cos(a0), sin(a0))) * (34.0 + 20.0 * gzH(c + 5.1)) + n2 * 12.0));
  float fb = 1.0 - abs(sin(dot(p, vec2(cos(a1), sin(a1))) * (46.0 + 24.0 * gzH(c + 8.3)) + n3 * 9.0));
  float fern = pow(max(fa, fb), 12.0) * smoothstep(0.4, 0.75, n2);
  float base = smoothstep(0.1, 0.6, r * (0.6 + 0.8 * n));
  return clamp(base * (0.8 + 0.2 * n3) + fern * 0.18 * base, 0.0, 1.0);
}
// Seconds since a blade last crossed the angle phi of its fan (1e4: not in it).
float gzSince(float phi) {
  float amp = uGzW.w;
  if (phi < 0.0 || phi > amp) return 1e4;
  float w0 = acos(clamp(1.0 - 2.0 * phi / max(amp, 0.01), -1.0, 1.0)) / 6.2831853;
  float w = fract(uGzW.x);
  float d = w >= w0 ? (w < 1.0 - w0 ? w - w0 : w - (1.0 - w0)) : w + w0;
  return d / uGzW.y + uGzW.z;
}
// The fan of one blade about its pivot c: x seconds since it passed, y
// snow heaped at the fan's edges (0-1).
vec2 gzFan(vec3 p, vec3 c) {
  vec3 d = p - c;
  float dx = d.x, du = dot(d, uGzU);
  float r = length(vec2(dx, du)), phi = atan(du, dx);
  float L = uGzL;
  float inR = step(0.13 * L, r) * step(r, 0.97 * L);
  float t = inR > 0.5 ? gzSince(phi) : 1e4;
  float edge = 0.0;
  if (phi > -0.15 && phi < uGzW.w + 0.18) edge = max(edge, smoothstep(0.9, 0.98, r / L) * smoothstep(1.12, 1.0, r / L));
  if (r > 0.13 * L && r < 1.0 * L) edge = max(edge, smoothstep(uGzW.w - 0.02, uGzW.w + 0.06, phi) * smoothstep(uGzW.w + 0.22, uGzW.w + 0.08, phi));
  return vec2(t, edge);
}
// A drop in the cell grid of the pane coordinates q (m) with cover share
// cov: its height (0-1), its dome slope into gzTilt.
float gzDrop(vec2 q, float cov, float cell) {
  vec2 c = q / cell, id = floor(c), f = fract(c) - 0.5;
  float h = gzH(id);
  if (h > cov) return 0.0;
  vec2 o = vec2(gzH(id + 3.1), gzH(id + 7.7)) - 0.5;
  float r = 0.16 + 0.24 * gzH(id + 17.3);
  vec2 d = (f - o * (1.0 - 2.0 * r)) / r;
  float l = dot(d, d);
  if (l > 1.0) return 0.0;
  gzTilt += d * 0.55;
  return 1.0 - l;
}
vec4 gzGlass() {
  vec3 p = vGzP, n = normalize(vGzN);
  bool screen = n.z > 0.3 && p.z > 0.0, rear = n.z < -0.3;
  float rime = uGzA.x, water = uGzA.w, sp = uGzR.y, T = uGzR.z;
  // the pane's own coordinates (m) and its height share for the heater
  vec2 q = screen ? vec2(p.x, dot(p, uGzU)) : rear ? vec2(p.x, p.y) : vec2(p.z, p.y);
  float hf = screen ? (p.y - uGzY.x) / max(0.05, uGzY.y - uGzY.x) : (p.y - uGzY.z) / max(0.05, uGzY.w - uGzY.z);
  float nz = gzN(q * 9.0);
  // Frost, cleared by the warm air from the base (screen), in stripes on
  // the heating lines (rear), from the lower front corner (sides).
  float clear = 0.0, melt = 0.0;
  if (screen) { float e = uGzB.x * 1.08 - hf - 0.14 * nz; clear = smoothstep(0.0, 0.05, e); melt = smoothstep(-0.06, 0.0, e) * (1.0 - smoothstep(0.05, 0.16, e)); }
  else if (rear) { float lines = abs(fract(p.y / 0.026) - 0.5); clear = uGzB.y > 0.98 ? 1.0 : step(lines, uGzB.y * 0.5 + 0.04 * nz); }
  else if (uGzB.z > 0.001) { float e = uGzB.z * 1.6 - clamp(hf, 0.0, 1.0) - 0.3 * nz; clear = smoothstep(0.0, 0.08, e); }
  float fc = rime > 0.0 ? gzFrost(q, rime) * (1.0 - clear) : 0.0;
  // Snow on the screen and the rear window (none stays on the sides).
  float s = screen ? uGzA.y : rear ? uGzA.z : 0.0;
  float since = 1e4, heap = 0.0;
  if (screen && uGzW.w > 0.0) {
    vec2 a = gzFan(p, uGzP0), b = gzFan(p, uGzP1);
    since = min(a.x, b.x); heap = max(a.y, b.y);
  }
  if (s > 0.0) {
    if (since < 1e3) s *= 1.0 - uGzB.w * 0.96;
    s += heap * uGzR.w * min(4.0, uGzA.y + 1.0) * (1.0 - step(since, 1e3));
    if (screen) s *= 1.0 - smoothstep(0.0, 0.08, uGzB.x * 1.08 - hf - 0.1 * nz);
    if (rear) s *= 1.0 - smoothstep(0.85, 1.0, uGzB.y) * 0.8;
  }
  float sc = s > 0.0 ? smoothstep(0.05, 0.6, s * (0.45 + 0.9 * gzN(q * 4.0 + 7.0))) : 0.0;
  // Drops: in the blades' fan they came back since the last stroke; out of
  // it (and on standing cars) as many as the glass holds. Driven fast the
  // air pushes them up the screen and back along the sides.
  float cov = water * 0.5;
  if (since < 1e3) cov = 0.5 * (1.0 - exp(-since * uGzR.x * 0.5));
  vec2 dq = q;
  float cell = 0.017;
  // (along the sides they run back, drawn out into streaks)
  if (!screen && !rear && sp > 3.0) dq.x = (q.x + T * min(sp, 30.0) * 0.06) * 0.45;
  if (screen && sp > 13.0) dq.y -= T * (sp - 13.0) * 0.012;
  float drop = cov > 0.002 ? gzDrop(dq, cov, cell) : 0.0;
  // (melt water at the heater's front)
  drop = max(drop, melt * step(0.02, rime + s) * 0.6 * (0.5 + 0.5 * nz));
  float dry = (1.0 - fc) * (1.0 - sc);
  gzTilt *= dry;
  return vec4(fc, sc, drop * dry, 0.0);
}
`;
