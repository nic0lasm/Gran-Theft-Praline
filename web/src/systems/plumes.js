// Smoke and flames carried by the air.
//
// Everything that smokes or burns in the street lets go of its smoke into
// the same air as the trees, the rain and the litter (wind.air: the city's
// wind with its gusts, slowed between the fronts, and the wash of a rotor
// near): a burning wreck's black plume rises on its own heat and bends
// over downwind, a tyre's white cloud rolls along the road with it, steam
// and breath are blown off, a column of smoke meets a front and climbs it
// instead of going through. Flames lean with the wind as fires do.
//
// The smoke (one instanced mesh of camera-facing puffs): each puff has its
// own colour and its own heat. A hot puff rises on its buoyancy, which it
// loses as it mixes with cold air (B·e^(−t/τ), faster in a wind blowing
// through it: τ / (1 + 0.3 u)), and is dragged towards the
// air's velocity (k ≈ 1.6/s across, the same up and down), so a plume of
// hot smoke climbs some metres in still air and lies along the wind in a
// gale: its rise over a distance x falls as 1/U (a bent-over plume). The
// gusts tear it about; puffs spread faster in a strong wind (turbulence
// grows with it) and thin out as they spread. Near the ground they never
// cut into it; a puff blown at a building's wall is stopped along that way
// and lifted up the front.
//
// The flames (another instanced mesh, additive, each tongue drawn along
// its own axis): they lean with the wind at their height by the American
// Gas Association correlation for fires in a wind, cos θ = 1 / √u* for
// u* = U / u_c > 1 (upright below), with u_c = (g ṁ″ D / ρ)^⅓, about
// 0.8-1.4 m/s for a car or a pool of petrol: a breeze of 3 m/s lays them
// at 50-55°, the bise at 70°.

import * as THREE from 'three';
import { rand } from '../util.js';
import { T } from '../world/grid.js';
import { reliefAt } from '../world/relief.js';

const _a = { x: 0, y: 0, z: 0, u: 0 }, _d = new THREE.Vector3();
const EMBER = [0x7a / 255, 0x2a / 255, 0x08 / 255];
// (sRGB colours of the flames: orange tongues and yellow ones, in linear)
const _c = new THREE.Color();
const FLAME = [_c.setHex(0xff6a12).toArray(), _c.setHex(0xffaa2a).toArray()];
const EMB = _c.setRGB(EMBER[0], EMBER[1], EMBER[2], THREE.SRGBColorSpace).toArray();

// The lean of a flame in the wind U (m/s) for a fire whose buoyant
// velocity scale is uc: tan θ (AGA: cos θ = 1/√(U/uc) above uc).
export function flameTan(U, uc = 1) {
  const us = U / uc;
  if (us <= 1) return 0;
  const c = 1 / Math.sqrt(us);
  return Math.sqrt(1 - c * c) / c;
}

// The per-puff arrays (all moved together when a puff dies).
const P1 = ['age', 'life', 's0', 's1', 'a0', 'rv', 'b0', 'bk', 'tau', 'kh', 'fp', 'sp', 'gy', 'gl'];
const P3 = ['vel', 'air'];

export class Plumes {
  constructor(scene, puffTex, glowTex) {
    this.scene = scene;
    this.puffTex = puffTex;
    this.glowTex = glowTex;
    this.cloud = null;
    this.flames = null;
    this.frame = 0;
    this.on = true; // (off: the old still air, for A/B)
    this.stats = { puffs: 0, flames: 0, walls: 0 };
  }

  // ---- smoke -----------------------------------------------------------------
  initCloud() {
    const cap = 1100;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    const iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iDat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', iPos); geo.setAttribute('iDat', iDat); geo.setAttribute('iCol', iCol);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.puffTex }, uColor: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `attribute vec3 iPos; attribute vec3 iDat; attribute vec4 iCol; varying vec2 vUv; varying float vA; varying vec4 vC;
        void main() { vUv = uv; vA = iDat.y; vC = iCol;
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          float c = cos(iDat.z), s = sin(iDat.z);
          mv.xy += mat2(c, s, -s, c) * position.xy * iDat.x;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uColor; varying vec2 vUv; varying float vA; varying vec4 vC;
        void main() { float a = texture2D(map, vUv).a * vA; if (a < 0.004) discard;
          // (a glow: the flames' orange under fresh smoke; red, given as a
          // negative glow: tail lights through an exhaust plume)
          vec3 gw = vC.a >= 0.0 ? vC.a * vec3(1.0, 0.42, 0.13) : -vC.a * vec3(1.0, 0.035, 0.02);
          gl_FragColor = vec4(uColor * vC.rgb + gw, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.renderOrder = 2; m.userData.noBatch = true; m.userData.shared = true;
    m.visible = false;
    this.scene.add(m);
    const C = { m, cap, n: 0, pos: iPos.array, dat: iDat.array, col: iCol.array, iPos, iDat, iCol };
    for (const k of P1) C[k] = new Float32Array(cap);
    for (const k of P3) C[k] = new Float32Array(cap * 3);
    this.cloud = C;
  }

  // A slot for a new puff (the oldest-looking one when the pool is full).
  slot() {
    if (!this.cloud) this.initCloud();
    const C = this.cloud;
    if (C.n < C.cap) return C.n++;
    let best = 0, ba = -1;
    for (let j = (this.frame * 3) % 7; j < C.cap; j += 7) { const a = C.age[j] / C.life[j]; if (a > ba) { ba = a; best = j; } }
    return best;
  }

  // One puff. o: { vx, vy, vz, s0, s1, life, a0, r, g, b, b0 (buoyancy
  // m/s²), tau (s it keeps it), kh (1/s: how quickly it takes the air's
  // speed), fp (fade exponent), glow (orange; negative: red) }.
  emit(x, y, z, o) {
    const C = this.cloud || (this.initCloud(), this.cloud);
    const i = this.slot();
    C.pos[i * 3] = x; C.pos[i * 3 + 1] = y; C.pos[i * 3 + 2] = z;
    C.vel[i * 3] = o.vx; C.vel[i * 3 + 1] = o.vy; C.vel[i * 3 + 2] = o.vz;
    C.air[i * 3] = C.air[i * 3 + 1] = C.air[i * 3 + 2] = 0;
    C.age[i] = 0; C.life[i] = o.life;
    C.s0[i] = o.s0; C.s1[i] = o.s1; C.a0[i] = o.a0;
    C.rv[i] = rand.range(-0.5, 0.5);
    C.b0[i] = o.b0 || 0; C.bk[i] = 1; C.tau[i] = o.tau || 1; C.kh[i] = o.kh ?? 1.6; C.fp[i] = o.fp ?? 1.6;
    C.sp[i] = 0; C.gy[i] = -1e9; C.gl[i] = o.glow || 0;
    C.col[i * 4] = o.r; C.col[i * 4 + 1] = o.g; C.col[i * 4 + 2] = o.b; C.col[i * 4 + 3] = 0;
    C.dat[i * 3] = o.s0; C.dat[i * 3 + 1] = 0; C.dat[i * 3 + 2] = rand() * 6.28;
    return i;
  }

  // Thick tyre smoke: one puff at (x, y, z) thrown with (vx, vz); k 0..1
  // how thick. Barely warm: it rolls along with the air.
  tyreCloud(x, y, z, vx, vz, k = 1) {
    const s = 0.7 + 0.3 * k;
    this.emit(x, y, z, {
      vx: vx + rand.range(-0.6, 0.6), vy: rand.range(0.25, 0.7), vz: vz + rand.range(-0.6, 0.6),
      life: rand.range(2.8, 5.2) * (0.6 + 0.4 * k), s0: rand.range(0.5, 0.8), s1: rand.range(2.6, 4.6) * s,
      a0: rand.range(0.22, 0.34) * (0.5 + 0.5 * k), r: 0.6, g: 0.6, b: 0.62, b0: 0.12, tau: 1e9, kh: 1.6, fp: 1.6,
    });
  }

  // A small puff (breath in the cold, chalk, dust): own sizes, life and
  // speed; it drifts with the air a little more slowly than smoke.
  puff(x, y, z, vx, vy, vz, s0, s1, life, a0) {
    if (this.cloud && this.cloud.n >= this.cloud.cap) return;
    this.emit(x, y, z, { vx, vy, vz, life, s0, s1, a0, r: 0.6, g: 0.6, b: 0.62, b0: 0, tau: 1, kh: 0.9, fp: 1.6 });
  }

  // A puff of smoke at pos: dark 0 (black) .. 1 (white steam), size as
  // the old sprites. Black smoke is the smoke of a fire: hot, it climbs
  // and lingers; grey engine smoke is warm; white steam, breath and dust
  // are barely buoyant. o: { r, g, b } a colour of its own (a flare's,
  // a dye pack's), { hot } to say.
  smoke(pos, dark = 0.4, size = 1, o = null) {
    const hot = o && o.hot !== undefined ? o.hot : dark <= 0.3 ? 1 : dark <= 0.75 ? 0.35 : size < 0.2 ? 0.05 : 0.2;
    const r = o && o.r !== undefined ? o.r : dark, gg = o && o.g !== undefined ? o.g : dark, b = o && o.b !== undefined ? o.b : dark;
    const big = hot >= 1 && size >= 1.2;
    this.emit(pos.x, pos.y, pos.z, {
      vx: rand.range(-0.4, 0.4), vy: hot >= 1 ? rand.range(1.2, 2.4) : rand.range(0.5, 1.2) + hot * 1.2, vz: rand.range(-0.4, 0.4),
      life: (big ? rand.range(5, 6.5) : hot >= 1 ? rand.range(3.6, 5) : rand.range(2.2, 2.9)) * (o && o.life ? o.life : 1),
      // (a fire's black smoke is thick: opaque at the source, thinning as it spreads)
      s0: size * 1.1, s1: size * (hot >= 1 ? 5 : 4.5), a0: (big ? 1 : 0.6) * (o && o.a !== undefined ? o.a : 1),
      // (a big fire's smoke: ~3 m/s up in still air, a column of 15-20 m)
      r, g: gg, b, b0: big ? 4.6 : 0.3 + hot * 2.7, tau: big ? 3.2 : 0.8 + hot * 1.6, kh: 1.6, fp: hot >= 1 ? 0.9 : 1.1,
      glow: big ? 0.07 : 0,
    });
  }

  // ---- flames ----------------------------------------------------------------
  initFlames() {
    const cap = 520;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    const iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iAx = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iDat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const iCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', iPos); geo.setAttribute('iAx', iAx); geo.setAttribute('iDat', iDat); geo.setAttribute('iCol', iCol);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.glowTex } },
      // (each tongue's long side along its own axis as seen on the screen)
      vertexShader: `attribute vec3 iPos; attribute vec3 iAx; attribute vec4 iDat; attribute vec3 iCol; varying vec2 vUv; varying float vA; varying vec3 vC;
        void main() { vUv = uv; vA = iDat.z; vC = iCol;
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          vec2 a = (modelViewMatrix * vec4(iAx, 0.0)).xy;
          float l = length(a);
          a = l > 1e-4 ? a / l : vec2(0.0, 1.0);
          float c = cos(iDat.w), s = sin(iDat.w);
          a = vec2(c * a.x - s * a.y, s * a.x + c * a.y);
          mv.xy += vec2(a.y, -a.x) * position.x * iDat.x + a * position.y * iDat.y;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vA; varying vec3 vC;
        void main() { vec4 t = texture2D(map, vUv); float a = t.a * vA; if (a < 0.004) discard;
          gl_FragColor = vec4(vC * t.rgb, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.renderOrder = 3; m.userData.noBatch = true; m.userData.shared = true;
    m.visible = false;
    this.scene.add(m);
    const F = { m, cap, n: 0, pos: iPos.array, ax: iAx.array, dat: iDat.array, col: iCol.array, iPos, iAx, iDat, iCol };
    for (const k of ['age', 'life', 'vy', 's0', 'wob', 'uc', 'kind', 'th']) F[k] = new Float32Array(cap);
    F.vel = new Float32Array(cap * 2); F.wd = new Float32Array(cap * 2);
    this.flames = F;
  }

  // A tongue of flame at pos: rises, shrinks and darkens to embers, leaning
  // with the wind (uc: the fire's buoyant velocity scale, m/s).
  fire(pos, uc = 1) {
    const F = this.flames || (this.initFlames(), this.flames);
    let i = F.n;
    if (i >= F.cap) { let best = 0, ba = -1; for (let j = 0; j < F.cap; j += 5) { const a = F.age[j] / F.life[j]; if (a > ba) { ba = a; best = j; } } i = best; } else F.n++;
    F.pos[i * 3] = pos.x; F.pos[i * 3 + 1] = pos.y; F.pos[i * 3 + 2] = pos.z;
    F.vel[i * 2] = F.vel[i * 2 + 1] = 0;
    F.age[i] = 0; F.life[i] = 0.65;
    F.vy[i] = rand.range(1.8, 2.8); F.s0[i] = rand.range(0.75, 1.25);
    F.wob[i] = rand.range(-0.25, 0.25); F.uc[i] = uc; F.kind[i] = rand() < 0.5 ? 0 : 1; F.th[i] = -1;
    F.dat[i * 4 + 2] = 0;
  }

  // ---- each frame ------------------------------------------------------------
  update(dt, g) {
    this.frame++;
    this.updateCloud(dt, g);
    this.updateFlames(dt, g);
  }

  updateCloud(dt, g) {
    const C = this.cloud;
    if (!C || (!C.n && !C.m.visible)) return;
    const W = this.on && g.wind && !g.interior ? g.wind : null;
    const grid = !g.interior && g.grid, roofs = g.world && g.world.roofTops;
    const half = this.frame & 1;
    const { pos, dat, vel, air, age, life, s0, s1, a0, rv, b0, bk, tau, kh, fp, sp, gy, col } = C;
    for (let i = 0; i < C.n; i++) {
      age[i] += dt;
      if (age[i] >= life[i]) {
        // (swap the last live puff into this slot)
        const j = --C.n;
        if (j !== i) {
          for (let c = 0; c < 3; c++) { pos[i * 3 + c] = pos[j * 3 + c]; dat[i * 3 + c] = dat[j * 3 + c]; }
          for (let c = 0; c < 4; c++) col[i * 4 + c] = col[j * 4 + c];
          for (const k of P3) { const a = C[k]; a[i * 3] = a[j * 3]; a[i * 3 + 1] = a[j * 3 + 1]; a[i * 3 + 2] = a[j * 3 + 2]; }
          for (const k of P1) C[k][i] = C[k][j];
          i--;
        }
        continue;
      }
      const t = age[i] / life[i];
      let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      // The air where it is (half the puffs each frame, and every new one).
      if (W && ((i & 1) === half || gy[i] < -1e8)) {
        W.air(x, y, z, _a);
        air[i * 3] = _a.x; air[i * 3 + 1] = _a.y; air[i * 3 + 2] = _a.z;
        gy[i] = reliefAt(x, z);
      } else if (!W) {
        // (still air but for the old light breeze)
        air[i * 3] = air[i * 3 + 2] = 0; air[i * 3 + 1] = 0;
        if (gy[i] < -1e8) gy[i] = 0;
      }
      const ax = air[i * 3], ay = air[i * 3 + 1], az = air[i * 3 + 2];
      const k = 1 - Math.exp(-kh[i] * dt);
      let vx = vel[i * 3] + (ax - vel[i * 3]) * k, vz = vel[i * 3 + 2] + (az - vel[i * 3 + 2]) * k;
      // Its own heat lifts it, less and less as it mixes with cold air, and
      // quicker in a wind that blows through it (a bent-over plume draws in
      // air several times faster than a rising one); the air drags it.
      const uh = Math.hypot(ax - vel[i * 3], az - vel[i * 3 + 2]) + Math.hypot(ax, az) * 0.5;
      bk[i] *= Math.exp(-dt * (1 + 0.3 * uh) / tau[i]);
      let vy = vel[i * 3 + 1] + (b0[i] * bk[i] - 1.6 * (vel[i * 3 + 1] - ay)) * dt;
      // A wall in its way: stopped along that way, it climbs the front.
      if (grid && y < 60) {
        const nx = x + vx * dt * 4, nz = z + vz * dt * 4;
        if (grid.type(nx, z) === T.BUILD && y < (roofs ? roofs.top(nx, z) : 20) + 0.5) { vy += Math.abs(vx) * 0.5 * dt * 4; vx *= -0.1; this.stats.walls++; }
        if (grid.type(x, nz) === T.BUILD && y < (roofs ? roofs.top(x, nz) : 20) + 0.5) { vy += Math.abs(vz) * 0.5 * dt * 4; vz *= -0.1; this.stats.walls++; }
      }
      vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
      x += vx * dt; z += vz * dt;
      // Torn about and spread by the gusts: faster in a strong wind.
      const u = Math.hypot(ax, az);
      sp[i] += dt * 0.1 * u;
      const base = s0[i] + (s1[i] - s0[i]) * (1 - (1 - t) * (1 - t));
      const size = base + sp[i];
      // (the puff's centre stays high enough not to cut a line in the ground)
      y = Math.max(y + vy * dt, gy[i] + size * 0.38);
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      dat[i * 3] = size;
      dat[i * 3 + 1] = a0[i] * Math.min(1, age[i] * 6) * Math.pow(1 - t, fp[i]) * Math.sqrt(base / size);
      dat[i * 3 + 2] += rv[i] * dt * (1 - t);
      // (the glow of the flames under fresh smoke)
      col[i * 4 + 3] = C.gl[i] * Math.exp(-age[i] / 0.5);
    }
    this.stats.puffs = C.n;
    C.m.visible = C.n > 0;
    C.m.geometry.instanceCount = C.n;
    if (!C.n) return;
    C.iPos.needsUpdate = true; C.iDat.needsUpdate = true; C.iCol.needsUpdate = true;
    // Lit like the street, not glowing: what the sky gives a grey card in
    // the shade (measured against one: 0.16 × the sky light), and the sun
    // through a puff's sunny side; at night a floor of the lamps' warm light.
    const sky = g.sky, sun = sky.sun, hemi = sky.hemi, u = C.m.material.uniforms.uColor.value;
    const A = 0.16 * (hemi ? hemi.intensity : 0.75);
    let S = 0;
    if (sun && sun.intensity > 0) { _d.copy(sun.position).sub(sun.target.position); const l = _d.length(); S = 0.12 * sun.intensity * Math.sqrt(Math.max(0, l > 0 ? _d.y / l : 0)); }
    const night = sky.night || 0;
    u.setRGB(Math.max(A, 0.03 * night) + S * (sun ? sun.color.r : 1), Math.max(A, 0.025 * night) + S * (sun ? sun.color.g : 1), Math.max(A, 0.02 * night) + S * (sun ? sun.color.b : 1));
  }

  updateFlames(dt, g) {
    const F = this.flames;
    if (!F || (!F.n && !F.m.visible)) return;
    const W = this.on && g.wind && !g.interior ? g.wind : null;
    const { pos, ax, dat, col, vel, wd, age, life, vy, s0, wob, uc, kind, th } = F;
    const kk = 1 - Math.exp(-8 * dt);
    for (let i = 0; i < F.n; i++) {
      age[i] += dt;
      if (age[i] >= life[i]) {
        const j = --F.n;
        if (j !== i) {
          for (let c = 0; c < 3; c++) { pos[i * 3 + c] = pos[j * 3 + c]; ax[i * 3 + c] = ax[j * 3 + c]; col[i * 3 + c] = col[j * 3 + c]; }
          for (let c = 0; c < 4; c++) dat[i * 4 + c] = dat[j * 4 + c];
          vel[i * 2] = vel[j * 2]; vel[i * 2 + 1] = vel[j * 2 + 1]; wd[i * 2] = wd[j * 2]; wd[i * 2 + 1] = wd[j * 2 + 1];
          age[i] = age[j]; life[i] = life[j]; vy[i] = vy[j]; s0[i] = s0[j]; wob[i] = wob[j]; uc[i] = uc[j]; kind[i] = kind[j]; th[i] = th[j];
          i--;
        }
        continue;
      }
      // The lean: the wind at the flame (sampled when born, then every
      // fourth frame) sets how far its gas goes sideways as it rises.
      let tx = 0, tz = 0;
      if (W) {
        const first = th[i] < 0;
        if (first || ((this.frame + i) & 3) === 0) {
          W.air(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], _a);
          const U = Math.hypot(_a.x, _a.z);
          th[i] = U > 1e-3 ? flameTan(U, uc[i]) : 0;
          wd[i * 2] = U > 1e-3 ? _a.x / U : 0; wd[i * 2 + 1] = U > 1e-3 ? _a.z / U : 0;
        }
        const s = vy[i] * th[i];
        tx = wd[i * 2] * s; tz = wd[i * 2 + 1] * s;
        if (first) { vel[i * 2] = tx * 0.6; vel[i * 2 + 1] = tz * 0.6; }
      } else th[i] = 0;
      vel[i * 2] += (tx - vel[i * 2]) * kk; vel[i * 2 + 1] += (tz - vel[i * 2 + 1]) * kk;
      pos[i * 3] += vel[i * 2] * dt; pos[i * 3 + 1] += vy[i] * dt; pos[i * 3 + 2] += vel[i * 2 + 1] * dt;
      const k = 1 - age[i] / life[i];
      // (drawn along its motion: upright in still air, laid down in a gale)
      const l = Math.hypot(vel[i * 2], vy[i], vel[i * 2 + 1]);
      ax[i * 3] = vel[i * 2] / l; ax[i * 3 + 1] = vy[i] / l; ax[i * 3 + 2] = vel[i * 2 + 1] / l;
      dat[i * 4] = s0[i] * (0.45 + k * 0.85); dat[i * 4 + 1] = s0[i] * (0.6 + k * 1.1);
      dat[i * 4 + 2] = Math.min(1, k * 1.4) * 0.95;
      dat[i * 4 + 3] = wob[i] / (1 + th[i]);
      const e = 1 - Math.exp(-2 * age[i]), c0 = FLAME[kind[i]];
      col[i * 3] = c0[0] + (EMB[0] - c0[0]) * e; col[i * 3 + 1] = c0[1] + (EMB[1] - c0[1]) * e; col[i * 3 + 2] = c0[2] + (EMB[2] - c0[2]) * e;
    }
    this.stats.flames = F.n;
    F.m.visible = F.n > 0;
    F.m.geometry.instanceCount = F.n;
    if (!F.n) return;
    F.iPos.needsUpdate = true; F.iAx.needsUpdate = true; F.iDat.needsUpdate = true; F.iCol.needsUpdate = true;
  }

  clear() {
    if (this.cloud) { this.cloud.n = 0; this.cloud.m.geometry.instanceCount = 0; this.cloud.m.visible = false; }
    if (this.flames) { this.flames.n = 0; this.flames.m.geometry.instanceCount = 0; this.flames.m.visible = false; }
  }
}
