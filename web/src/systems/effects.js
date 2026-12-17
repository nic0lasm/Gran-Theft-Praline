// Visual effects: bullet tracers, impact sparks, smoke, fire, explosions,
// muzzle flashes. Everything is pooled and short-lived.

import * as THREE from 'three';
import { rand } from '../util.js';

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);
const _ember = new THREE.Color(0x7a2a08);
const _q2 = new THREE.Quaternion(), _fwd = new THREE.Vector3(0, 0, 1);
const _e = new THREE.Euler(), _c1 = new THREE.Color(), _c2 = new THREE.Color();
const _bq = new THREE.Quaternion(), _bd = new THREE.Vector3(), _bp = new THREE.Vector3();
const _bq2 = new THREE.Quaternion(), _be = new THREE.Euler();
const _rc = new THREE.Raycaster(), _nm = new THREE.Matrix3(), _inv = new THREE.Matrix4(), _o = new THREE.Vector3(), _n = new THREE.Vector3();
const CAR_HOLES = 140;

// Soft round sprite textures: a glow for flames, a lumpy puff for smoke.
function softTexture(puff) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const blob = (cx, cy, r, a) => {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.45, `rgba(255,255,255,${a * 0.55})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  };
  if (puff) {
    blob(32, 32, 26, 0.6);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; blob(32 + Math.cos(a) * 11, 32 + Math.sin(a) * 11, 13 + (i % 3) * 3, 0.35); }
  } else blob(32, 32, 31, 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.puffGeo = new THREE.IcosahedronGeometry(0.5, 0);
    this.sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    this.flash = new THREE.PointLight(0xffc070, 0, 12, 2);
    scene.add(this.flash);
    this.flashT = 0;
    this.boom = new THREE.PointLight(0xff8030, 0, 40, 2);
    scene.add(this.boom);
    this.boomT = 0;
    this.glowTex = softTexture(false);
    this.puffTex = softTexture(true);
  }

  // A camera-facing soft particle.
  sprite(color, opacity, additive, puff = false) {
    const mat = new THREE.SpriteMaterial({ map: puff ? this.puffTex : this.glowTex, color, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    mat.rotation = rand() * Math.PI * 2;
    return new THREE.Sprite(mat);
  }

  // Tyre marks: a ring buffer of dark strips lying on the road, each one
  // joining a wheel's previous position to its current one.
  skid(x0, z0, x1, z1, strength = 1) {
    if (!this.skids) {
      const geo = new THREE.PlaneGeometry(0.24, 1);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.5, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      this.skids = new THREE.InstancedMesh(geo, mat, 2000);
      this.skids.count = 0;
      this.skids.frustumCulled = false;
      this.skids.receiveShadow = true;
      this.skidI = 0;
      this.scene.add(this.skids);
    }
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05 || len > 4) return;
    _p.set((x0 + x1) / 2, 0.012, (z0 + z1) / 2);
    _q.setFromAxisAngle(_up, Math.atan2(x1 - x0, z1 - z0));
    _s.set(0.7 + strength * 0.3, 1, len + 0.04);
    this.skids.setMatrixAt(this.skidI, _m.compose(_p, _q, _s));
    this.skidI = (this.skidI + 1) % 2000;
    this.skids.count = Math.max(this.skids.count, this.skidI);
    this.skids.instanceMatrix.needsUpdate = true;
  }

  // Light grey tyre smoke.
  tyreSmoke(pos) {
    const m = this.sprite(0xdedede, 0.4, false, true), mat = m.material;
    m.position.copy(pos);
    const vy = rand.range(0.3, 0.8), rot = rand.range(-0.6, 0.6);
    this.add(m, 1.4, (it, k, dt) => {
      m.position.y += vy * dt;
      m.scale.setScalar(0.9 + (1 - k) * 3.6);
      mat.opacity = 0.4 * k;
      mat.rotation += rot * dt;
    });
  }

  // Thick tyre smoke (burnouts, drifts, wheelspin): one instanced mesh of
  // camera-facing puffs that swell to a few metres, rise a little, drift
  // with the wind and linger for seconds, as in the big open-world games.
  // Live puffs are kept packed at the front of the arrays.
  initCloud() {
    const cap = 640;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    const iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const iDat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', iPos); geo.setAttribute('iDat', iDat);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.puffTex }, uColor: { value: new THREE.Color(0.7, 0.7, 0.7) } },
      vertexShader: `attribute vec3 iPos; attribute vec3 iDat; varying vec2 vUv; varying float vA;
        void main() { vUv = uv; vA = iDat.y;
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          float c = cos(iDat.z), s = sin(iDat.z);
          mv.xy += mat2(c, s, -s, c) * position.xy * iDat.x;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uColor; varying vec2 vUv; varying float vA;
        void main() { float a = texture2D(map, vUv).a * vA; if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.renderOrder = 2; m.userData.noBatch = true; m.userData.shared = true;
    m.visible = false;
    this.scene.add(m);
    this.cloud = { m, cap, n: 0, pos: iPos.array, dat: iDat.array, iPos, iDat,
      vel: new Float32Array(cap * 3), age: new Float32Array(cap), life: new Float32Array(cap),
      s0: new Float32Array(cap), s1: new Float32Array(cap), a0: new Float32Array(cap), rv: new Float32Array(cap) };
  }

  // One puff at (x, y, z) thrown with (vx, vz); k 0..1 how thick.
  tyreCloud(x, y, z, vx, vz, k = 1) {
    if (!this.cloud) this.initCloud();
    const C = this.cloud;
    let i = C.n;
    if (i >= C.cap) { // (full: the oldest-looking slot goes)
      let best = 0, ba = -1;
      for (let j = 0; j < C.cap; j += 7) { const a = C.age[j] / C.life[j]; if (a > ba) { ba = a; best = j; } }
      i = best;
    } else C.n++;
    C.pos[i * 3] = x; C.pos[i * 3 + 1] = y; C.pos[i * 3 + 2] = z;
    C.vel[i * 3] = vx + rand.range(-0.6, 0.6); C.vel[i * 3 + 1] = rand.range(0.25, 0.7); C.vel[i * 3 + 2] = vz + rand.range(-0.6, 0.6);
    C.age[i] = 0; C.life[i] = rand.range(2.8, 5.2) * (0.6 + 0.4 * k);
    C.s0[i] = rand.range(0.5, 0.8); C.s1[i] = rand.range(2.6, 4.6) * (0.7 + 0.3 * k);
    C.a0[i] = rand.range(0.22, 0.34) * (0.5 + 0.5 * k);
    C.rv[i] = rand.range(-0.5, 0.5);
    C.dat[i * 3 + 2] = rand() * 6.28;
  }

  // A small puff in the same pool (breath in the cold): own sizes, life
  // and speed, no drift added.
  puff(x, y, z, vx, vy, vz, s0, s1, life, a0) {
    if (!this.cloud) this.initCloud();
    const C = this.cloud;
    if (C.n >= C.cap) return;
    const i = C.n++;
    C.pos[i * 3] = x; C.pos[i * 3 + 1] = y; C.pos[i * 3 + 2] = z;
    C.vel[i * 3] = vx; C.vel[i * 3 + 1] = vy; C.vel[i * 3 + 2] = vz;
    C.age[i] = 0; C.life[i] = life;
    C.s0[i] = s0; C.s1[i] = s1; C.a0[i] = a0;
    C.rv[i] = rand.range(-0.8, 0.8);
    C.dat[i * 3 + 2] = rand() * 6.28;
  }

  updateCloud(dt, g) {
    const C = this.cloud;
    if (!C || (!C.n && !C.m.visible)) return;
    const W = g.weather, wind = W ? (W.state === 'orage' ? 3.5 : 1.2) : 1.2, wa = W ? W.windA || 0 : 0;
    const wx = Math.cos(wa) * wind, wz = Math.sin(wa) * wind;
    const drag = Math.exp(-1.6 * dt);
    const { pos, dat, vel, age, life, s0, s1, a0, rv } = C;
    for (let i = 0; i < C.n; i++) {
      age[i] += dt;
      if (age[i] >= life[i]) {
        // (swap the last live puff into this slot)
        const j = --C.n;
        if (j !== i) {
          for (let c = 0; c < 3; c++) { pos[i * 3 + c] = pos[j * 3 + c]; vel[i * 3 + c] = vel[j * 3 + c]; dat[i * 3 + c] = dat[j * 3 + c]; }
          age[i] = age[j]; life[i] = life[j]; s0[i] = s0[j]; s1[i] = s1[j]; a0[i] = a0[j]; rv[i] = rv[j];
          i--;
        }
        continue;
      }
      const t = age[i] / life[i];
      vel[i * 3] = wx + (vel[i * 3] - wx) * drag; vel[i * 3 + 2] = wz + (vel[i * 3 + 2] - wz) * drag;
      vel[i * 3 + 1] = vel[i * 3 + 1] * drag + 0.12 * dt;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const size = s0[i] + (s1[i] - s0[i]) * (1 - (1 - t) * (1 - t));
      // (the puff's centre stays high enough not to cut a line in the road)
      pos[i * 3 + 1] = Math.max(pos[i * 3 + 1] + vel[i * 3 + 1] * dt, size * 0.38);
      dat[i * 3] = size;
      dat[i * 3 + 1] = a0[i] * Math.min(1, age[i] * 6) * Math.pow(1 - t, 1.6);
      dat[i * 3 + 2] += rv[i] * dt * (1 - t);
    }
    C.m.visible = C.n > 0;
    C.m.geometry.instanceCount = C.n;
    if (!C.n) return;
    C.iPos.needsUpdate = true; C.iDat.needsUpdate = true;
    // Lit like the street: grey-white by day, dim and warm under the lamps.
    const night = g.sky.night || 0, day = 1 - night;
    C.m.material.uniforms.uColor.value.setRGB(0.6 * day + 0.075 * night, 0.6 * day + 0.062 * night, 0.62 * day + 0.05 * night);
  }

  add(obj, life, update) {
    this.scene.add(obj);
    this.items.push({ obj, life, max: life, update });
  }

  tracer(from, to, color = 0xffe9a0) {
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    this.add(line, 0.07, (it, k) => { mat.opacity = k * 0.9; });
  }

  muzzle(pos, intensity = 30) {
    this.flash.position.copy(pos);
    this.flash.intensity = intensity;
    this.flashT = 0.05;
  }

  sparks(pos, color = 0xffd27a, n = 6, speed = 1, size = 1) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.sparkGeo, new THREE.MeshBasicMaterial({ color }));
      m.position.copy(pos);
      const v = new THREE.Vector3(rand.range(-3, 3) * speed, rand.range(1, 4) * speed, rand.range(-3, 3) * speed);
      this.add(m, 0.35, (it, k, dt) => { v.y -= 12 * dt; m.position.addScaledVector(v, dt); m.scale.setScalar(k * size); });
    }
  }

  blood(pos) { this.sparks(pos, 0x8a1010, 5); }

  // Blood on the ground and on walls: spatter behind a hit, a pool that
  // spreads under a body. One instanced mesh, the oldest reused.
  splat(pos, n, size, grow = 0) {
    if (!this.splats) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const x = c.getContext('2d');
      const blob = (cx, cy, r, a) => {
        const gr = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        gr.addColorStop(0, `rgba(70,4,6,${a})`); gr.addColorStop(0.7, `rgba(80,6,8,${a * 0.9})`); gr.addColorStop(1, 'rgba(90,8,10,0)');
        x.fillStyle = gr; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
      };
      blob(64, 64, 40, 0.95);
      for (let i = 0; i < 14; i++) { const a = rand() * 6.28, r = 22 + rand() * 30; blob(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 4 + rand() * 12, 0.9); }
      for (let i = 0; i < 24; i++) { const a = rand() * 6.28, r = 40 + rand() * 22; blob(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 1.5 + rand() * 3, 0.9); }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.25, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      this.splats = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, 160);
      this.splats.count = 0;
      this.splats.frustumCulled = false;
      this.splats.renderOrder = 2;
      this.splatN = 0;
      this.pools = [];
      this.scene.add(this.splats);
    }
    const S = this.splats, i = this.splatN % 160;
    this.splatN++;
    _p.copy(pos).addScaledVector(n, 0.012);
    _q.setFromUnitVectors(_fwd, n);
    _q2.setFromAxisAngle(_fwd, rand() * 6.28);
    _q.multiply(_q2);
    this.pools = this.pools.filter((o) => o.i !== i);
    if (grow > 0) this.pools.push({ i, p: _p.clone(), q: _q.clone(), s0: size * 0.15, s1: size, t: 0, dur: grow });
    _s.setScalar(grow > 0 ? size * 0.15 : size);
    S.setMatrixAt(i, _m.compose(_p, _q, _s));
    S.count = Math.min(160, this.splatN);
    S.instanceMatrix.needsUpdate = true;
  }

  // Bullet holes on walls and the ground: one instanced mesh, the oldest
  // hole reused once there are too many.
  hole(pos, n) {
    if (!this.holes) {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const x = c.getContext('2d');
      const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(10,9,8,1)'); gr.addColorStop(0.35, 'rgba(25,22,20,0.95)');
      gr.addColorStop(0.6, 'rgba(70,64,58,0.5)'); gr.addColorStop(1, 'rgba(90,84,78,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.11, 0.11), mat, 300);
      this.holes.count = 0;
      this.holes.frustumCulled = false;
      this.holes.renderOrder = 2;
      this.holeN = 0;
      this.scene.add(this.holes);
    }
    const H = this.holes, i = this.holeN % 300;
    this.holeN++;
    _p.copy(pos).addScaledVector(n, 0.012);
    _q.setFromUnitVectors(_fwd, n);
    _q2.setFromAxisAngle(_fwd, rand() * 6.28);
    _q.multiply(_q2);
    _s.setScalar(rand.range(0.7, 1.3));
    H.setMatrixAt(i, _m.compose(_p, _q, _s));
    H.count = Math.min(300, this.holeN);
    H.instanceMatrix.needsUpdate = true;
    // (a puff of dust off the wall)
    this.smoke(pos.clone().addScaledVector(n, 0.15), 0.75, 0.25);
  }

  // Bullet holes in a car's bodywork: the shot's ray is found on the paint
  // itself (the car's box only says it was hit), a small hole with bare
  // metal round it, carried with the panel (doors and bonnet too). Holes
  // go when the car is repaired or removed.
  carHole(v, point, dir) {
    if (!v.parts || !v.bodyMat || v.isBoat) return false;
    _o.copy(point).addScaledVector(dir, -1.2);
    _rc.set(_o, dir); _rc.far = 3;
    const hits = [];
    for (const m of v.parts) if (m.isMesh && m.material === v.bodyMat) { m.updateWorldMatrix(true, false); m.raycast(_rc, hits); }
    if (!hits.length) return false;
    let h = hits[0];
    for (const x of hits) if (x.distance < h.distance) h = x;
    if (!h.face) return false;
    if (!this.carHoles) {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const x = c.getContext('2d');
      const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(4,4,4,1)'); gr.addColorStop(0.3, 'rgba(10,10,10,1)');
      gr.addColorStop(0.42, 'rgba(190,192,196,1)'); gr.addColorStop(0.62, 'rgba(120,122,126,0.85)');
      gr.addColorStop(0.8, 'rgba(60,58,56,0.35)'); gr.addColorStop(1, 'rgba(60,58,56,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.4, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      const M = this.carHoles = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.06, 0.06), mat, CAR_HOLES);
      M.count = 0; M.frustumCulled = false; M.renderOrder = 2; M.userData.noBatch = true;
      M.userData.list = []; M.userData.n = 0;
      this.scene.add(M);
    }
    const M = this.carHoles, U = M.userData;
    _n.copy(h.face.normal).applyMatrix3(_nm.getNormalMatrix(h.object.matrixWorld)).normalize();
    if (_n.dot(dir) > 0) _n.negate();
    _p.copy(h.point).addScaledVector(_n, 0.003);
    _q.setFromUnitVectors(_fwd, _n);
    _q2.setFromAxisAngle(_fwd, rand() * 6.28);
    _q.multiply(_q2);
    _s.setScalar(rand.range(0.75, 1.2));
    _m.compose(_p, _q, _s);
    const local = _inv.copy(h.object.matrixWorld).invert().multiply(_m).clone();
    const i = U.n % CAR_HOLES;
    U.n++;
    U.list[i] = { v, obj: h.object, local, gen: v.holeGen || 0 };
    M.count = Math.min(CAR_HOLES, U.n);
    this.placeCarHole(i);
    M.instanceMatrix.needsUpdate = true;
    return true;
  }

  placeCarHole(i) {
    const M = this.carHoles, it = M.userData.list[i];
    if (!it) return;
    if (it.v.removed || (it.v.holeGen || 0) !== it.gen) { M.userData.list[i] = null; M.setMatrixAt(i, _m.makeScale(0, 0, 0)); return; }
    M.setMatrixAt(i, _m.multiplyMatrices(it.obj.matrixWorld, it.local));
  }

  // (the holes follow their cars; still cars' ones stay put)
  updateCarHoles() {
    const M = this.carHoles;
    if (!M) return;
    const L = M.userData.list;
    let moved = false;
    for (let i = 0; i < L.length; i++) {
      const it = L[i];
      if (!it) continue;
      if (it.v.resting && !it.v.removed && (it.v.holeGen || 0) === it.gen) continue;
      this.placeCarHole(i);
      moved = true;
    }
    if (moved) M.instanceMatrix.needsUpdate = true;
  }

  // A spent case thrown out of the gun to the right, bouncing once.
  shell(pos, rx, rz) {
    if (!this.shellGeo) {
      this.shellGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.024, 6);
      this.shellMat = new THREE.MeshStandardMaterial({ color: 0xc9a14a, metalness: 0.9, roughness: 0.35 });
    }
    const m = new THREE.Mesh(this.shellGeo, this.shellMat);
    m.userData.shared = true;
    m.position.copy(pos);
    const v = new THREE.Vector3(rx * rand.range(1.4, 2.4), rand.range(1.6, 2.6), rz * rand.range(1.4, 2.4));
    const spin = new THREE.Vector3(rand.range(-20, 20), rand.range(-20, 20), rand.range(-20, 20));
    const floor = Math.max(0, pos.y - 1.7);
    this.add(m, 1.4, (it, k, dt) => {
      v.y -= 9.8 * dt;
      m.position.addScaledVector(v, dt);
      if (m.position.y < floor + 0.01 && v.y < 0) { m.position.y = floor + 0.01; v.y *= -0.35; v.x *= 0.5; v.z *= 0.5; spin.multiplyScalar(0.5); }
      m.rotation.x += spin.x * dt; m.rotation.y += spin.y * dt; m.rotation.z += spin.z * dt;
    });
  }

  // Crash debris: paint flakes and black plastic off the struck corner,
  // glass crumbs when a window goes, lamp lens bits. They fly, tumble,
  // bounce and settle on the road, and stay there a couple of minutes
  // (one instanced mesh for the bits, one for the glass, oldest reused).
  carDebris(v, x, y, z, ox, oz, k, glass, lamp) {
    if (!this.frag) this.initDebris();
    const n = Math.min(16, Math.round((k - 5) * 0.8));
    const paint = _c1.setHex(v.paint ?? 0x777777);
    const bvx = (v.vx || 0) * 0.55, bvz = (v.vz || 0) * 0.55;
    for (let i = 0; i < n; i++) {
      const plastic = rand() < 0.4;
      this.piece(this.frag, x, y, z, ox, oz, bvx, bvz, k, plastic ? _c2.setHex(0x161616) : paint,
        plastic ? rand.range(0.05, 0.16) : rand.range(0.04, 0.12), plastic ? rand.range(0.02, 0.04) : 0.006);
    }
    if (lamp) for (let i = 0; i < 6; i++) {
      this.piece(this.frag, x, y + 0.1, z, ox, oz, bvx, bvz, k, _c2.setHex(lamp > 0 ? 0xe8eef2 : 0xc01810), rand.range(0.025, 0.06), 0.006);
    }
    if (glass) {
      // A windscreen gives way in a shower of little cubes.
      const gy = (v.y || 0) + v.def.hgt * 0.75;
      for (let i = 0; i < 26; i++) this.piece(this.glassFrag, x, gy, z, ox * 0.6, oz * 0.6, bvx, bvz, k * 0.7, null, rand.range(0.012, 0.03), 0);
    }
  }

  // A side window bursting: a shower of little cubes out of the frame, most
  // of them falling straight down by the door.
  windowShatter(v, x, y, z, ox, oz) {
    if (!this.frag) this.initDebris();
    const bvx = (v.vx || 0) * 0.6, bvz = (v.vz || 0) * 0.6;
    for (let i = 0; i < 34; i++) this.piece(this.glassFrag, x + rand.range(-0.35, 0.35), y + rand.range(-0.12, 0.15), z + rand.range(-0.35, 0.35), ox * 0.5, oz * 0.5, bvx, bvz, rand.range(2, 5), null, rand.range(0.01, 0.025), 0);
  }

  initDebris() {
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.frag = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.35 }), 320);
    this.frag.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(320 * 3).fill(1), 3);
    this.glassFrag = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 0xa8c4c8, roughness: 0.04, metalness: 0.6, transparent: true, opacity: 0.75 }), 480);
    for (const M of [this.frag, this.glassFrag]) {
      M.count = 0; M.frustumCulled = false; M.userData.pieces = []; M.userData.n = 0;
      M.userData.cap = M === this.frag ? 320 : 480;
      M.userData.noLod = true;
      this.scene.add(M);
    }
    this.flying = [];
    this.debrisSweep = 0;
  }

  piece(M, x, y, z, ox, oz, bvx, bvz, k, color, size, thick) {
    const U = M.userData, i = U.n % U.cap;
    U.n++;
    M.count = Math.min(U.cap, U.n);
    const old = U.pieces[i];
    if (old && old.fly) this.flying.splice(this.flying.indexOf(old), 1);
    const out = rand.range(0.6, 1.6) + k * 0.06;
    const p = {
      M, i, fly: true, age: 0,
      p: new THREE.Vector3(x + rand.range(-0.25, 0.25), y + rand.range(-0.15, 0.15), z + rand.range(-0.25, 0.25)),
      v: new THREE.Vector3(bvx + ox * out + rand.range(-1.2, 1.2), rand.range(0.8, 2.6) + k * 0.03, bvz + oz * out + rand.range(-1.2, 1.2)),
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 6.3, rand() * 6.3, rand() * 6.3)),
      w: new THREE.Vector3(rand.range(-14, 14), rand.range(-14, 14), rand.range(-14, 14)),
      s: thick ? new THREE.Vector3(size, thick, size * rand.range(0.5, 1.2)) : new THREE.Vector3(size, size * 0.8, size),
    };
    U.pieces[i] = p;
    if (color) M.setColorAt(i, color), M.instanceColor.needsUpdate = true;
    this.flying.push(p);
    M.setMatrixAt(i, _m.compose(p.p, p.q, p.s));
    M.instanceMatrix.needsUpdate = true;
  }

  updateDebris(dt) {
    if (!this.frag) return;
    const F = this.flying;
    for (let j = F.length - 1; j >= 0; j--) {
      const p = F[j];
      p.age += dt;
      p.v.y -= 9.8 * dt;
      p.p.addScaledVector(p.v, dt);
      _q2.setFromEuler(_e.set(p.w.x * dt, p.w.y * dt, p.w.z * dt));
      p.q.multiply(_q2);
      const floor = Math.min(p.s.x, p.s.y, p.s.z) * 0.5 + 0.004;
      if (p.p.y < floor) {
        p.p.y = floor;
        if (p.v.y < -0.8) { p.v.y *= -0.3; p.v.x *= 0.55; p.v.z *= 0.55; p.w.multiplyScalar(0.5); }
        else {
          // Settled: lying flat on the road, turned at random about the vertical.
          p.v.set(0, 0, 0); p.fly = false; F.splice(j, 1);
          const e = _e.setFromQuaternion(p.q, 'YXZ');
          p.q.setFromEuler(_e.set(rand() < 0.15 ? 0.25 : 0, e.y, 0, 'YXZ'));
        }
      }
      p.M.setMatrixAt(p.i, _m.compose(p.p, p.q, p.s));
      p.M.instanceMatrix.needsUpdate = true;
    }
    // Swept away after a couple of minutes.
    this.debrisSweep -= dt;
    if (this.debrisSweep <= 0) {
      this.debrisSweep = 3;
      for (const M of [this.frag, this.glassFrag]) {
        let any = false;
        for (const p of M.userData.pieces) {
          if (!p || p.gone) continue;
          p.age += 3;
          if (!p.fly && p.age > 150) { p.gone = true; M.setMatrixAt(p.i, _m.makeScale(0, 0, 0)); any = true; }
        }
        if (any) M.instanceMatrix.needsUpdate = true;
      }
    }
  }

  // Spray off the wheels on a wet road: a fine mist thrown up behind the
  // tyres of every fast vehicle near the camera, one pool of soft points.
  wheelSpray(g, dt, wet) {
    const P = this.sprayPts;
    if (!P && wet < 0.15) return;
    if (!P) this.initSpray();
    const S = this.sprayPts, U = S.userData, pos = U.pos, col = U.col, vel = U.vel, life = U.life;
    const day = 0.3 + 0.7 * (1 - g.sky.night);
    if (wet >= 0.15 && !g.interior) {
      const pl = g.player;
      for (const v of g.vehicles) {
        const sp = v.speed;
        if (sp < 7 || v.isBoat || v.dead || Math.abs(v.x - pl.x) > 70 || Math.abs(v.z - pl.z) > 70) continue;
        v.sprayAcc = (v.sprayAcc || 0) + dt * (sp - 6) * wet * (v.def.bike ? 7 : 18);
        if (v.sprayAcc < 1) continue;
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
        const back = v.halfL * 0.62, side = v.def.bike ? 0 : v.halfW * 0.8;
        for (; v.sprayAcc >= 1; v.sprayAcc--) {
          const i = U.n % U.cap; U.n++;
          const sd = v.def.bike ? 0 : (U.n & 1 ? side : -side);
          pos[i * 3] = v.x - fx * back + fz * sd + rand.range(-0.15, 0.15);
          pos[i * 3 + 1] = 0.12 + (v.y || 0);
          pos[i * 3 + 2] = v.z - fz * back - fx * sd + rand.range(-0.15, 0.15);
          vel[i * 3] = v.vx * 0.35 - fx * rand.range(0.5, 2) + rand.range(-0.6, 0.6);
          vel[i * 3 + 1] = rand.range(0.5, 1.5) + sp * 0.03;
          vel[i * 3 + 2] = v.vz * 0.35 - fz * rand.range(0.5, 2) + rand.range(-0.6, 0.6);
          life[i] = rand.range(0.45, 0.85);
        }
      }
    }
    let alive = 0;
    for (let i = 0; i < U.cap; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const k = Math.max(0, life[i]);
      vel[i * 3 + 1] -= 1.6 * dt;
      const drag = 1 - 1.8 * dt;
      vel[i * 3] *= drag; vel[i * 3 + 2] *= drag;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] = Math.max(0.05, pos[i * 3 + 1] + vel[i * 3 + 1] * dt); pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const c = Math.min(1, k * 2) * 0.032 * day;
      col[i * 3] = c; col[i * 3 + 1] = c * 1.03; col[i * 3 + 2] = c * 1.08;
      if (life[i] > 0) alive++;
      else col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0;
    }
    S.visible = alive > 0;
    S.geometry.attributes.position.needsUpdate = true;
    S.geometry.attributes.color.needsUpdate = true;
  }

  // Sparks off a bare rim grinding on the road: short glowing streaks shot
  // back from each burst tyre's contact patch; they fall and skip on the
  // road. Returns how hard the nearest rim (to the player) grinds, for the
  // sound.
  rimSparks(g, dt) {
    const pl = g.player;
    let loud = 0, loudV = 0;
    if (!g.interior) for (const v of g.vehicles) {
      if (v.isBoat) continue;
      if (v.def.bike) {
        // A scooter or a motorbike sliding on its flank (systems/bikeSpills.js):
        // the footrest, the bars, the exhaust grind on the road.
        if (v.def.cycle || v.driver) continue;
        const sp = v.speed;
        if (sp < 2.5) continue;
        let q = v.q;
        if (q) { _bd.set(0, 1, 0).applyQuaternion(q); if (_bd.y > 0.5) continue; }
        else if (Math.abs(v.lean || 0) > 1) q = _bq2.setFromEuler(_be.set(0, v.heading, v.lean, 'YXZ'));
        else continue;
        const d = Math.abs(v.x - pl.x) + Math.abs(v.z - pl.z);
        if (d > 110) continue;
        const l = this.bodySparks(v, sp, dt, q) * Math.max(0, 1 - d / 80);
        if (l > loud) { loud = l; loudV = sp; }
        continue;
      }
      // (a bumper hanging off a corner, dragged along the road: the steel
      // clips and the screws on it strike sparks, fewer than a rim)
      const bd = v.bumpDrag;
      if (bd && bd.sp > 2) {
        const d = Math.abs(bd.x - pl.x) + Math.abs(bd.z - pl.z);
        if (d < 110) {
          const lvl = Math.min(0.7, (bd.sp - 2) / 16) * Math.max(0, 1 - d / 80);
          if (lvl > loud) { loud = lvl; loudV = bd.sp; }
          if (!this.rimPts) this.initRimSparks();
          const U = this.rimPts.userData, pos = U.pos, vel = U.vel, life = U.life;
          v.bumpAcc = (v.bumpAcc || 0) + dt * (bd.sp - 2) * 5;
          const sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
          for (; v.bumpAcc >= 1; v.bumpAcc--) {
            const i = U.n % U.cap; U.n++;
            pos[i * 6] = bd.x + rand.range(-0.1, 0.1); pos[i * 6 + 1] = 0.04; pos[i * 6 + 2] = bd.z + rand.range(-0.1, 0.1);
            const back = rand.range(0.25, 0.7), out = rand.range(-1.8, 1.8);
            vel[i * 3] = v.vx * back + sx * out; vel[i * 3 + 1] = rand.range(0.4, 1.8); vel[i * 3 + 2] = v.vz * back + sz * out;
            life[i] = rand.range(0.12, 0.35);
          }
          this.rimPts.visible = true;
        }
      }
      // (a car sliding on its roof or its side: the metal grinds on the road)
      const top = v.dyn && v.q && v.upY < 0.45;
      if ((!v.flatW || v.dead) && !top) continue;
      const sp = v.speed;
      if (sp < (top ? 2.5 : 4)) continue;
      const d = Math.abs(v.x - pl.x) + Math.abs(v.z - pl.z);
      if (d > 110) continue;
      if (top) { const l = this.bodySparks(v, sp, dt) * Math.max(0, 1 - d / 80); if (l > loud) { loud = l; loudV = sp; } if (!v.flatW || v.dead) continue; }
      const lvl = Math.min(1, (sp - 4) / 14) * Math.max(0, 1 - d / 80);
      if (lvl > loud) { loud = lvl; loudV = sp; }
      if (!this.rimPts) this.initRimSparks();
      const U = this.rimPts.userData, pos = U.pos, vel = U.vel, life = U.life;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
      for (let w = 0; w < 4; w++) {
        if (!v.flatW[w] || !v.wheels[w]) continue;
        v.rimAcc = v.rimAcc || [0, 0, 0, 0];
        v.rimAcc[w] += dt * (sp - 3) * 11;
        if (v.rimAcc[w] < 1) continue;
        const h = v.wheels[w].parent.position;
        const cx = v.x + fx * h.z + sx * h.x, cz = v.z + fz * h.z + sz * h.x;
        for (; v.rimAcc[w] >= 1; v.rimAcc[w]--) {
          const i = U.n % U.cap; U.n++;
          pos[i * 6] = cx + rand.range(-0.12, 0.12); pos[i * 6 + 1] = (v.y || 0) + 0.04; pos[i * 6 + 2] = cz + rand.range(-0.12, 0.12);
          // (thrown back off the turning rim, fanned out)
          const back = rand.range(0.3, 0.75), out = rand.range(-2.5, 2.5);
          vel[i * 3] = v.vx * back + sx * out; vel[i * 3 + 1] = rand.range(0.6, 2.6); vel[i * 3 + 2] = v.vz * back + sz * out;
          life[i] = rand.range(0.18, 0.5);
        }
        this.rimPts.visible = true;
      }
    }
    if (g.audio.scrape) g.audio.scrape(loud, loudV);
    const P = this.rimPts;
    if (!P || !P.visible) return loud;
    const U = P.userData, pos = U.pos, vel = U.vel, life = U.life, col = U.col;
    let alive = 0;
    for (let i = 0; i < U.cap; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const o = i * 6;
      vel[i * 3 + 1] -= 9.8 * dt;
      let x = pos[o] + vel[i * 3] * dt, y = pos[o + 1] + vel[i * 3 + 1] * dt, z = pos[o + 2] + vel[i * 3 + 2] * dt;
      if (y < 0.02) { y = 0.02; vel[i * 3 + 1] *= -0.35; vel[i * 3] *= 0.7; vel[i * 3 + 2] *= 0.7; }
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
      // (the tail: where it was a moment ago)
      pos[o + 3] = x - vel[i * 3] * 0.035; pos[o + 4] = y - vel[i * 3 + 1] * 0.035; pos[o + 5] = z - vel[i * 3 + 2] * 0.035;
      const k = Math.min(1, Math.max(0, life[i]) * 4);
      for (const e of [0, 3]) { col[o + e] = k * 3; col[o + e + 1] = k * 1.6; col[o + e + 2] = k * 0.45; }
      if (life[i] > 0) alive++;
      else for (let e = 0; e < 6; e++) col[o + e] = 0;
    }
    P.visible = alive > 0;
    P.geometry.attributes.position.needsUpdate = true;
    P.geometry.attributes.color.needsUpdate = true;
    return loud;
  }

  // Metal struck by a bullet: a few hot streaks bounced off the panel.
  metalSparks(pos, dir, n = 7) {
    if (!this.rimPts) this.initRimSparks();
    const U = this.rimPts.userData, p = U.pos, vel = U.vel, life = U.life;
    for (let k = 0; k < n; k++) {
      const i = U.n % U.cap; U.n++;
      p[i * 6] = pos.x; p[i * 6 + 1] = pos.y; p[i * 6 + 2] = pos.z;
      const sp = rand.range(3, 7);
      vel[i * 3] = -dir.x * sp * 0.6 + rand.range(-2.5, 2.5); vel[i * 3 + 1] = rand.range(0.5, 3); vel[i * 3 + 2] = -dir.z * sp * 0.6 + rand.range(-2.5, 2.5);
      life[i] = rand.range(0.1, 0.3);
    }
    this.rimPts.visible = true;
  }

  // Sparks off a car lying on its roof or its side as it slides: from the
  // lowest point of its body (the roof, the rail, a flank), while that
  // point is on the road. Returns how hard it grinds.
  bodySparks(v, sp, dt, q = v.q) {
    if (!this.rimPts) this.initRimSparks();
    // (the body's lowest point: down in the car's frame, out to the box)
    _bq.copy(q).invert();
    _bd.set(0, -1, 0).applyQuaternion(_bq);
    const W = v.halfW, Hh = v.def.hgt / 2, L = v.halfL;
    const e = 1 / Math.max(1e-3, Math.abs(_bd.x) / W + Math.abs(_bd.y) / Hh + Math.abs(_bd.z) / L);
    _bp.set(_bd.x * e, Hh + _bd.y * e, _bd.z * e);
    _bp.x = Math.max(-W, Math.min(W, _bp.x)); _bp.z = Math.max(-L, Math.min(L, _bp.z));
    _bp.applyQuaternion(q);
    const cx = v.x + _bp.x, cy = (v.y || 0) + _bp.y, cz = v.z + _bp.z;
    if (cy > 0.3) return 0;
    const U = this.rimPts.userData, pos = U.pos, vel = U.vel, life = U.life;
    v.topAcc = (v.topAcc || 0) + dt * (sp - 2) * 26;
    const sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
    for (; v.topAcc >= 1; v.topAcc--) {
      const i = U.n % U.cap; U.n++;
      // (along the length of the struck panel, fanned out behind)
      const along = (Math.random() - 0.5) * L * 1.2, fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      pos[i * 6] = cx + fx * along + (Math.random() - 0.5) * 0.4; pos[i * 6 + 1] = Math.max(0.03, cy) + 0.03; pos[i * 6 + 2] = cz + fz * along + (Math.random() - 0.5) * 0.4;
      const back = 0.2 + Math.random() * 0.5, out = (Math.random() - 0.5) * 4;
      vel[i * 3] = v.vx * back + sx * out; vel[i * 3 + 1] = 0.5 + Math.random() * 2.5; vel[i * 3 + 2] = v.vz * back + sz * out;
      life[i] = 0.2 + Math.random() * 0.4;
    }
    this.rimPts.visible = true;
    return Math.min(1, (sp - 2) / 10);
  }

  initRimSparks() {
    const cap = 700;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(cap * 6), col = new Float32Array(cap * 6);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const seg = new THREE.LineSegments(geo, mat);
    seg.frustumCulled = false;
    seg.userData = { pos, col, vel: new Float32Array(cap * 3), life: new Float32Array(cap), n: 0, cap, noLod: true };
    this.rimPts = seg;
    this.scene.add(seg);
  }

  // A car through the water at the kerb: a sheet thrown out sideways
  // (side ±1 from the car), on the same mist as the wheel spray.
  splashSheet(v, side, k) {
    if (!this.sprayPts) this.initSpray();
    const U = this.sprayPts.userData, pos = U.pos, vel = U.vel, life = U.life;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = fz * side, rz = -fx * side;
    const n = Math.round(40 * k);
    for (let j = 0; j < n; j++) {
      const i = U.n % U.cap; U.n++;
      const a = rand.range(-0.7, 0.4);
      pos[i * 3] = v.x + fx * v.halfL * a + rx * v.halfW;
      pos[i * 3 + 1] = 0.1 + (v.y || 0);
      pos[i * 3 + 2] = v.z + fz * v.halfL * a + rz * v.halfW;
      const out = rand.range(2.5, 5.5) * k;
      vel[i * 3] = v.vx * 0.3 + rx * out; vel[i * 3 + 1] = rand.range(1.5, 3.2) * k; vel[i * 3 + 2] = v.vz * 0.3 + rz * out;
      life[i] = rand.range(0.5, 0.9);
    }
    this.sprayPts.visible = true;
  }

  initSpray() {
    const cap = 1600;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(cap * 3), col = new Float32Array(cap * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({ map: this.glowTex, size: 1.35, sizeAttenuation: true, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.userData = { pos, col, vel: new Float32Array(cap * 3), life: new Float32Array(cap), n: 0, cap, noLod: true };
    this.sprayPts = pts;
    this.scene.add(pts);
  }

  smoke(pos, dark = 0.4, size = 1) {
    const m = this.sprite(new THREE.Color(dark, dark, dark), 0.6, false, true), mat = m.material;
    m.position.copy(pos);
    const vy = rand.range(1.2, 2.4), drift = new THREE.Vector3(rand.range(-0.4, 0.4), 0, rand.range(-0.4, 0.4)), rot = rand.range(-0.5, 0.5);
    this.add(m, 2.2, (it, k, dt) => {
      m.position.y += vy * dt;
      m.position.addScaledVector(drift, dt);
      m.scale.setScalar(size * (1.1 + (1 - k) * 3.4));
      mat.opacity = 0.6 * Math.min(1, k * 1.5);
      mat.rotation += rot * dt;
    });
  }

  // A bank dye pack going off: thick red smoke billowing out (k 0..1 how
  // much is still coming).
  dye(pos, k = 1) {
    const m = this.sprite(new THREE.Color(0.78, 0.05 + rand() * 0.05, 0.09), 0.5, false, true), mat = m.material;
    m.position.copy(pos);
    const v = new THREE.Vector3(rand.range(-1.4, 1.4), rand.range(0.4, 1.6), rand.range(-1.4, 1.4)), rot = rand.range(-0.8, 0.8);
    const size = 0.4 + k * 0.5;
    this.add(m, 2.2, (it, kk, dt) => {
      v.multiplyScalar(1 - dt * 1.2);
      m.position.addScaledVector(v, dt);
      m.scale.setScalar(size * (0.5 + (1 - kk) * 2.6));
      mat.opacity = 0.5 * Math.min(1, kk * 1.4);
      mat.rotation += rot * dt;
    });
  }

  // A drop of a fire hose's jet: thrown forward along (fx, fz) to land
  // about `reach` metres away, falling apart into spray.
  jet(pos, fx, fz, reach) {
    const m = this.sprite(new THREE.Color(0.92, 0.95, 1), 0.55, false, true), mat = m.material;
    m.position.copy(pos);
    const t = 0.55, sp = reach / t;
    const v = new THREE.Vector3(fx * sp + rand.range(-0.4, 0.4), 9.8 * t / 2 - pos.y / t + 0.6 + rand.range(-0.3, 0.3), fz * sp + rand.range(-0.4, 0.4));
    this.add(m, t + 0.25, (it, k, dt) => {
      v.y -= 9.8 * dt;
      m.position.addScaledVector(v, dt);
      if (m.position.y < 0.1) { m.position.y = 0.1; v.multiplyScalar(0.2); v.y = 0; }
      m.scale.setScalar(0.18 + (1 - k) * 0.9);
      mat.opacity = 0.55 * Math.min(1, k * 2.5);
    });
  }

  // A tongue of flame: additive glow that rises, shrinks and darkens to embers.
  fire(pos) {
    const m = this.sprite(rand() < 0.5 ? 0xff6a12 : 0xffaa2a, 0.95, true), mat = m.material;
    m.position.copy(pos);
    const s0 = rand.range(0.75, 1.25), rot = rand.range(-2, 2), vy = rand.range(1.8, 2.8);
    this.add(m, 0.65, (it, k, dt) => {
      m.position.y += vy * dt;
      m.scale.set(s0 * (0.45 + k * 0.85), s0 * (0.6 + k * 1.1), 1);
      mat.opacity = Math.min(1, k * 1.4) * 0.95;
      mat.rotation += rot * dt;
      mat.color.lerp(_ember, dt * 2);
    });
  }

  explosion(pos) {
    // Fireball: a white-hot core and orange lobes thrown outwards.
    for (let i = 0; i < 16; i++) {
      const core = i < 4;
      const m = this.sprite(core ? 0xfff2c8 : rand() < 0.5 ? 0xff7a1a : 0xffb040, 1, true), mat = m.material;
      const dir = new THREE.Vector3(rand.range(-1, 1), rand.range(0.15, 1), rand.range(-1, 1)).normalize();
      const sp = core ? rand.range(0.5, 1.5) : rand.range(4, 9), s0 = core ? rand.range(5, 7) : rand.range(2.5, 4.5);
      m.position.copy(pos);
      this.add(m, core ? 0.35 : rand.range(0.5, 0.85), (it, k, dt) => {
        m.position.addScaledVector(dir, sp * dt * k);
        m.scale.setScalar(s0 * (0.45 + (1 - k) * 1.1));
        mat.opacity = Math.min(1, k * 1.7);
        mat.color.lerp(_ember, dt * 1.5);
      });
    }
    for (let i = 0; i < 14; i++) this.smoke(pos.clone().add(new THREE.Vector3(rand.range(-2, 2), rand.range(0, 2.5), rand.range(-2, 2))), 0.1, 2.2);
    this.sparks(pos, 0xffb040, 20);
    this.boom.position.copy(pos).setY(3);
    this.boom.intensity = 400;
    this.boomT = 0.6;
  }

  update(dt, g) {
    this.updateDebris(dt);
    if (g) this.updateCloud(dt, g);
    this.updateCarHoles();
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) {
        this.scene.remove(it.obj);
        if (!it.obj.userData.shared) {
          if (it.obj.geometry && !it.obj.isSprite && it.obj.geometry !== this.puffGeo && it.obj.geometry !== this.sparkGeo) it.obj.geometry.dispose();
          if (it.obj.material) it.obj.material.dispose();
        }
        this.items.splice(i, 1);
        continue;
      }
      it.update(it, it.life / it.max, dt);
    }
    if (this.pools && this.pools.length) {
      for (let i = this.pools.length - 1; i >= 0; i--) {
        const o = this.pools[i];
        o.t += dt;
        const k = Math.min(1, o.t / o.dur), e = 1 - (1 - k) * (1 - k);
        _s.setScalar(o.s0 + (o.s1 - o.s0) * e);
        this.splats.setMatrixAt(o.i, _m.compose(o.p, o.q, _s));
        if (k >= 1) this.pools.splice(i, 1);
      }
      this.splats.instanceMatrix.needsUpdate = true;
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.intensity = 0; }
    if (this.boomT > 0) { this.boomT -= dt; this.boom.intensity = Math.max(0, this.boomT / 0.6) * 400; }
    if (this.items.length > 400) {
      const old = this.items.splice(0, this.items.length - 400);
      for (const it of old) this.scene.remove(it.obj);
    }
  }
}
