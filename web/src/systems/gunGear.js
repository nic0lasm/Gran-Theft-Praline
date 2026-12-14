// The gear on his guns (systems/gunMods.js), in play:
// - GunLight: the tactical light (L): a real spot from the lens where the
//   barrel points, a faint beam in the night air; it lights a dark room,
//   dazzles who it lands on and tells the police where he is.
// - GunBench: Marcel's bench at the Arsenal, GTA style: the gun laid on
//   the bench under the camera, turning slowly, the accessories and the
//   finish bought, screwed on and seen at once.

import * as THREE from 'three';
import { clamp } from '../util.js';
import { WEATHER } from './weather.js';
import { CALM } from './peds.js';
import { WEAPONS, WEAPON_ORDER, gunKind } from './weapons.js';
import { MODS, TINTS, moddable, fits, clipOf, modKey, modLabel } from './gunMods.js';
import { gunGeo, BODY_MAT } from '../entities/humanoid.js';

// Lens of the light on each gun (same axes as entities/humanoid.js MOD_AT:
// barrel along −y, top +z).
const LENS = { pistol: [-0.21, 0.0], smg: [-0.234, 0.005], long: [-0.404, 0.022] };
const BEAM_LEN = 16;
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();

export class GunLight {
  constructor(game) {
    this.game = game;
    this.on = false; // lit right now (gun out, light switched on)
    // (one spot from the start, switched by its intensity: a light added in
    // play would recompile every lit program)
    this.light = new THREE.SpotLight(0xf3f6ff, 0, 38, 0.3, 0.42, 1.5);
    this.light.position.set(0, -60, 0);
    this.light.target.position.set(0, -61, 0);
    game.scene.add(this.light, this.light.target);
    const geo = new THREE.CylinderGeometry(0.02, 2.4, BEAM_LEN, 20, 1, true);
    geo.translate(0, -BEAM_LEN / 2, 0);
    // (bright at the lens, fading to nothing at the far end: added light)
    const P = geo.attributes.position, col = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { const k = Math.pow(1 + P.getY(i) / BEAM_LEN, 1.6); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.beam = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xf3f6ff, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    game.scene.add(this.beam);
    this.dazzleT = 0;
    this.told = false;
  }

  reset() { this.on = false; this.light.intensity = 0; this.beam.visible = false; }

  // The record of the gun in his hand, if it carries a light.
  rec() {
    const pl = this.game.player, r = pl.ammo[pl.weapon];
    return r && r.light && fits('light', pl.weapon) ? r : null;
  }

  update(dt) {
    const g = this.game, pl = g.player, input = g.input;
    const r = this.rec();
    const out = !!(r && pl.h && pl.h.gun.visible && !pl.dead && !pl.rag && !pl.swim && !pl.dive && !pl.cuffed && !(pl.vehicle && pl.driveAim === null));
    if (r && input.hit('KeyL') && !g.hud.shopOpen) {
      r.lightOn = !r.lightOn;
      g.audio.click ? g.audio.click() : g.audio.pickup();
      if (!out) g.hud.toast(r.lightOn ? 'Lampe allumée : elle s’éclairera arme en main.' : 'Lampe éteinte.');
    }
    this.on = !!(out && r.lightOn);
    const L = this.light;
    if (!this.on) {
      this.dir = null;
      if (L.intensity) L.intensity = 0;
      this.beam.visible = false;
      return;
    }
    // From the lens; aimed, along the line of sight; held low, ahead of
    // him on the ground a few metres off (low ready), whatever the arm does.
    const gun = pl.h.gun, base = (WEAPONS[pl.weapon].gun || 'pistol').split(':')[0];
    const [ly, lz] = LENS[base] || LENS.pistol;
    gun.updateWorldMatrix(true, false);
    gun.localToWorld(_v.set(0, ly, lz));
    if (input.aiming() || pl.driveAim !== null) g.camera.getWorldDirection(_d);
    else {
      const h = pl.heading, p = pl.prone ? 0.04 : pl.speed > 3 ? 0.3 : 0.17;
      _d.set(Math.sin(h) * Math.cos(p), -Math.sin(p), Math.cos(h) * Math.cos(p));
    }
    // (smoothed: the beam sweeps, it does not jump)
    if (this.dir) _d.copy(this.dir.lerp(_d, Math.min(1, dt * 14)).normalize());
    else this.dir = _d.clone();
    L.position.copy(_v);
    L.target.position.copy(_v).addScaledVector(_d, 10);
    const night = g.sky.night, dark = g.interior ? (g.interior.B.lightsOff ? 1 : 0.35) : clamp((night - 0.2) / 0.5, 0, 1);
    L.intensity = 160;
    // The beam in the air: at night, thicker in rain or fog.
    const a = dark * (0.06 + 0.06 * (WEATHER.rain || 0) + 0.08 * (WEATHER.fog || 0));
    this.beam.visible = a > 0.002;
    if (this.beam.visible) {
      this.beam.position.copy(_v);
      _q.setFromUnitVectors(_down, _d);
      this.beam.quaternion.copy(_q);
      this.beam.material.opacity = a;
    }
    if (!this.told && dark > 0.5) { this.told = true; g.hud.toast('Lampe : on y voit clair… et on vous voit venir. L pour l’éteindre.'); }
    // Who it lands on in the dark: they turn, shield their eyes, complain.
    if (dark > 0.4 && (this.dazzleT -= dt) <= 0) { this.dazzleT = 0.4; this.dazzle(_v, _d); }
  }

  dazzle(o, d) {
    const g = this.game;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || p.removed || p.rag || p.fly || p.cop || p.persistent || p.brain || p.managed || p.hostage || !CALM.has(p.state)) continue;
      const dx = p.x - o.x, dz = p.z - o.z;
      if (Math.abs(dx) > 11 || Math.abs(dz) > 11) continue;
      const dd = Math.hypot(dx, dz);
      if (dd < 1 || dd > 11) continue;
      const cos = (dx * d.x + (1.6 - o.y + (p.y || 0)) * d.y + dz * d.z) / Math.hypot(dd, 1.6 - o.y);
      if (cos < 0.96 || !g.grid.lineOfSight(p.x, p.z, o.x, o.z)) continue;
      if (p.dazzledAt && g.time - p.dazzledAt < 12) continue;
      p.dazzledAt = g.time;
      p.releaseActivity();
      if (p.state === 'sit' && p.seatAX !== undefined) { p.x = p.seatAX; p.z = p.seatAZ; }
      p.state = 'watch'; p.timer = 1.8; p.faceP = g.player; p.speed = 0;
      if (g.speech) g.speech.say(p, 'torchFace', { cd: 10 });
    }
  }
}
const _v2 = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);

// ---- Marcel's bench -------------------------------------------------------

// Where the gun lies on the bench and where the eye stands (Arsenal room
// coordinates, systems/lieuxDefs.js arsenal()).
const LAY = { x: -6.0, y: 0.92, z: 7.3 };
// Per gun shape: c = the middle of the gun along its barrel axis, d = how
// far the eye stands.
const FRAME = { pistol: { c: -0.09, d: 0.55 }, smg: { c: -0.12, d: 0.7 }, long: { c: -0.24, d: 1.45 }, sniper: { c: -0.3, d: 1.7 } };

export class GunBench {
  constructor(game) {
    this.game = game;
    this.view = null;
  }

  // The guns he has on him that Marcel can work on.
  guns() {
    const pl = this.game.player;
    return WEAPON_ORDER.filter((id) => pl.ammo[id] && moddable(id));
  }

  open(id) {
    const g = this.game, pl = g.player, s = g.interior;
    if (!s || s.def.id !== 'arsenal') return false;
    const ids = this.guns();
    if (!ids.length) { g.hud.toast('Marcel : « Apporte-moi une arme d’abord. Je ne bricole pas dans le vide. »'); return false; }
    this.id = id && ids.includes(id) ? id : ids.includes(pl.weapon) ? pl.weapon : ids[0];
    const B = s.B;
    const mesh = new THREE.Mesh(gunGeo('pistol'), BODY_MAT);
    mesh.castShadow = true;
    mesh.userData.shared = true;
    B.group.add(mesh);
    this.view = { mesh, B, t: 0 };
    // (he stands where the eye goes: out of the picture while it lasts)
    pl.h.root.visible = false;
    this.show();
    g.hud.shop('L’établi de Marcel', '', () => this.items(), { side: true, desc: () => this.desc(), onClose: () => this.close() });
    if (!g.stats.benchTold) { g.stats.benchTold = 1; g.hud.toast('Marcel : « Pose-la là. Lampe, viseur, chargeur, poignée, silencieux, et une peinture si t’as les moyens. »'); }
    return true;
  }

  close() {
    const V = this.view;
    if (!V) return;
    V.mesh.removeFromParent();
    this.view = null;
    const pl = this.game.player;
    if (pl && pl.h) pl.h.root.visible = true;
  }

  // The gun on the bench as it is now.
  show() {
    const V = this.view, g = this.game, pl = g.player, id = this.id;
    const mk = modKey(id, pl.ammo[id]);
    V.mesh.geometry = gunGeo((WEAPONS[id].gun || 'pistol') + (mk ? ':' + mk : ''));
    this.base = WEAPONS[id].gun || 'pistol';
    // (and the one in his hand, if it is this one)
    if (pl.weapon === id) pl.h.setGun(gunKind(pl, WEAPONS[id]));
  }

  // Each frame while the menu is open (the game itself is paused): the gun
  // stands in profile over the bench, turning slowly under the eye.
  frame(dt) {
    const V = this.view, g = this.game;
    if (!V || !g.interior || g.interior.B !== V.B) { this.close(); return; }
    V.t += dt;
    const m = V.mesh, F = FRAME[this.base] || FRAME.pistol;
    // (barrel −y along the bench, top +z up, its side to the eye; rocking)
    _m.makeBasis(_bx.set(0, 0, 1), _by.set(1, 0, 0), _bz.set(0, 1, 0));
    m.quaternion.setFromRotationMatrix(_m).premultiply(_q.setFromAxisAngle(_up, Math.sin(V.t * 0.5) * 0.45 + 0.2));
    _v.set(0, F.c, 0.01).applyQuaternion(m.quaternion);
    m.position.set(LAY.x - _v.x, LAY.y + 0.14 - _v.y, LAY.z - _v.z);
    const grp = V.B.group;
    grp.updateMatrixWorld();
    const cam = g.camera;
    cam.position.set(LAY.x - F.d * 0.12, LAY.y + 0.14 + F.d * 0.32, LAY.z - F.d);
    grp.localToWorld(cam.position);
    // (the gun a little left of the middle: the menu stands on the right)
    _v.set(LAY.x - F.d * 0.18, LAY.y + 0.14, LAY.z);
    grp.localToWorld(_v);
    cam.up.set(0, 1, 0);
    cam.lookAt(_v);
    if (Math.abs(cam.fov - 38) > 0.05) { cam.fov = 38; cam.updateProjectionMatrix(); }
    if (g.cam) g.cam.fov = 38;
  }

  desc() {
    const pl = this.game.player, id = this.id, r = pl.ammo[id];
    const ml = r ? modLabel(id, r) : '';
    return `${WEAPONS[id].name} : ${ml || 'd’origine'}. Chargeur ${clipOf(id, r)} coups.`;
  }

  items() {
    const g = this.game, pl = g.player, hud = g.hud, id = this.id, r = pl.ammo[id];
    if (!r) return [];
    const out = [];
    const pay = (price) => {
      if (g.money < price) { hud.toast('Marcel : « Reviens avec de quoi payer. »'); g.audio.fail(); return false; }
      g.addMoney(-price); g.audio.cash();
      return true;
    };
    for (const [k, M] of Object.entries(MODS)) {
      if (!fits(k, id)) continue;
      if (r[k]) {
        out.push({ label: `${M.name} ✓`, tag: 'Retirer', action: () => { this.set(k, false); } });
      } else {
        out.push({ label: M.desc ? `${M.name} · ${M.desc}` : M.name, price: M.guns[id], action: () => { if (!pay(M.guns[id])) return false; this.set(k, true); } });
      }
    }
    TINTS.forEach((T, i) => {
      if ((r.tint || 0) === i) out.push({ label: `Finition : ${T.name}`, tag: 'Actuelle', action: () => false });
      else out.push({ label: `Finition : ${T.name}`, price: T.price, action: () => { if (T.price && !pay(T.price)) return false; this.set('tint', i); } });
    });
    for (const o of this.guns()) if (o !== id) out.push({ label: `Poser ${WEAPONS[o].name} sur l’établi`, tag: 'Voir', action: () => { this.id = o; this.show(); } });
    return out;
  }

  // Screw it on (or off), with what it changes at once.
  set(k, val) {
    const g = this.game, pl = g.player, id = this.id, r = pl.ammo[id];
    if (k === 'tint') { if (val) r.tint = val; else delete r.tint; }
    else if (val) r[k] = true;
    else delete r[k];
    if (k === 'mag') {
      // (the long one comes loaded from his spare rounds; off, the extra
      // rounds go back with them)
      const cap = clipOf(id, r);
      if (r.clip > cap) { r.reserve += r.clip - cap; r.clip = cap; }
      else { const t = Math.min(cap - r.clip, r.reserve); r.clip += t; r.reserve -= t; }
    }
    if (val) {
      g.stats.gunMods = (g.stats.gunMods || 0) + 1;
      if (k === 'sup') g.stats.suppressors = (g.stats.suppressors || 0) + 1;
      g.audio.reload();
      if (k === 'light') g.hud.toast('Lampe vissée : L pour l’allumer, arme en main.');
    }
    this.show();
  }
}
const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3();
