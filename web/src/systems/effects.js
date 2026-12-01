// Visual effects: bullet tracers, impact sparks, smoke, fire, explosions,
// muzzle flashes. Everything is pooled and short-lived.

import * as THREE from 'three';
import { rand } from '../util.js';

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);
const _ember = new THREE.Color(0x7a2a08);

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

  muzzle(pos) {
    this.flash.position.copy(pos);
    this.flash.intensity = 30;
    this.flashT = 0.05;
  }

  sparks(pos, color = 0xffd27a, n = 6) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.sparkGeo, new THREE.MeshBasicMaterial({ color }));
      m.position.copy(pos);
      const v = new THREE.Vector3(rand.range(-3, 3), rand.range(1, 4), rand.range(-3, 3));
      this.add(m, 0.35, (it, k, dt) => { v.y -= 12 * dt; m.position.addScaledVector(v, dt); m.scale.setScalar(k); });
    }
  }

  blood(pos) { this.sparks(pos, 0x8a1010, 5); }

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

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      if (it.life <= 0) {
        this.scene.remove(it.obj);
        if (it.obj.geometry && !it.obj.isSprite && it.obj.geometry !== this.puffGeo && it.obj.geometry !== this.sparkGeo) it.obj.geometry.dispose();
        if (it.obj.material) it.obj.material.dispose();
        this.items.splice(i, 1);
        continue;
      }
      it.update(it, it.life / it.max, dt);
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.intensity = 0; }
    if (this.boomT > 0) { this.boomT -= dt; this.boom.intensity = Math.max(0, this.boomT / 0.6) * 400; }
    if (this.items.length > 400) {
      const old = this.items.splice(0, this.items.length - 400);
      for (const it of old) this.scene.remove(it.obj);
    }
  }
}
