// Combat on top of the guns: thrown grenades and Molotov cocktails, blasts
// and fires, the weapon wheel (hold Tab, the world slows down), the sniper
// scope, hit markers, and the police's roadblocks with spike strips.

import * as THREE from 'three';
import { flameTan } from './plumes.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from '../world/grid.js';
import { WATER_Y, isWater } from '../world/riverScene.js';
import { Vehicle, fitsAt } from '../entities/vehicle.js';
import { Ped } from './peds.js';
import { Driver } from './traffic.js';
import { WEAPONS, WEAPON_ORDER } from './weapons.js';
import { rand, dist, clamp } from '../util.js';

// Weapon silhouettes for the wheel and the HUD (viewBox 0 0 48 24, filled).
export const WEAPON_ICONS = {
  fists: 'M13 9h20a4 4 0 0 1 4 4v5a5 5 0 0 1-5 5H17a6 6 0 0 1-6-6v-6a2 2 0 0 1 2-2zM14 8V5a2 2 0 0 1 4 0v3zM19 8V4a2 2 0 0 1 4 0v4zM24 8V4a2 2 0 0 1 4 0v4zM29 8V5a2 2 0 0 1 4 0v3z',
  pistol: 'M8 6h28v5H22l-2 10h-7l2-10H8z',
  smg: 'M4 6h34v5h-9v3h-4v-3h-6l-2 9h-7l2-9H4zM20 11h4v9h-4z',
  shotgun: 'M2 8h44v4H22l-6 8H6l6-8H2zM26 12h10v3H26z',
  rifle: 'M2 7h20l4-2h4v2h16v3H30v2h-4v7h-4v-7h-4l-3 7H8l3-7H2z',
  sniper: 'M2 9h22l3-2h19v3H31v2h-4v7h-4v-7h-4l-3 7H9l3-7H2zM16 2h14v4H16z',
  grenade: 'M24 6a8 9 0 1 1-0.1 0zM21 2h6v4h-6zM27 3h6v2h-6z',
  molotov: 'M21 9h6v3l3 4v8H18v-8l3-4zM22 1c3 2 2 4 0 6c3-1 4-4 0-6z',
  bat: 'M5 19l2 2l23-12c4-2 7-4 6-6s-4-1-8 2z',
  knife: 'M4 13h12v5H4zM16 12h4v7h-4zM20 13h14c6 0 10-3 10-3s-4 8-12 8H20z',
  baton: 'M4 13h36v4H4zM10 11h3v8h-3z',
  taser: 'M8 6h24l4 2v3H22l-2 10h-7l2-10H8zM36 7h4v3h-4z',
  jerrycan: 'M15 7h16l4 4v12H13V9zM18 2h8v3h-8zM31 4l5 3l-2 2l-4-3z',
  c4: 'M6 11h30v10H6zM10 9h4v2h-4zM28 9h4v2h-4zM20 6h11v4H20zM29 1h2v5h-2z',
};

const GRAV = 13;
// The throw arc's dots and landing ring (warmed in render/warmup.js).
export const ARC_MAT = new THREE.MeshBasicMaterial({ color: 0xfff4d6, transparent: true, opacity: 0.75, depthWrite: false });
const ARC_N = 64;
const _td = new THREE.Vector3(), _tp = new THREE.Vector3(), _tv = new THREE.Vector3(), _tm = new THREE.Matrix4();
const _v = new THREE.Vector3();

// Shared meshes for what flies through the air.
let PROJ = null;
export function projectileMeshes() {
  if (PROJ) return PROJ;
  const grenade = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshStandardMaterial({ color: 0x4a5a2a, roughness: 0.6 }));
  grenade.scale.set(1, 1.2, 1);
  const bottleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.045, 0.045, 0.2, 10).translate(0, 0, 0),
    new THREE.CylinderGeometry(0.017, 0.03, 0.08, 8).translate(0, 0.14, 0),
  ]);
  const bottle = new THREE.Mesh(bottleGeo, new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.85 }));
  const rag = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
  rag.position.y = 0.2;
  bottle.add(rag);
  // (a police tear gas canister: same paint, another shape)
  const can = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.15, 10).rotateZ(Math.PI / 2), grenade.material);
  PROJ = { grenade, bottle, can };
  return PROJ;
}

// Scorch mark texture (radial soot).
let SCORCH = null;
function scorchTexture() {
  if (SCORCH) return SCORCH;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(10,8,6,0.95)');
  gr.addColorStop(0.55, 'rgba(20,16,12,0.7)');
  gr.addColorStop(1, 'rgba(20,16,12,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 40; i++) {
    const a = rand() * Math.PI * 2, r = 20 + rand() * 40;
    x.fillStyle = `rgba(8,6,4,${0.2 + rand() * 0.4})`;
    x.beginPath(); x.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2 + rand() * 6, 0, Math.PI * 2); x.fill();
  }
  SCORCH = new THREE.CanvasTexture(c);
  SCORCH.colorSpace = THREE.SRGBColorSpace;
  return SCORCH;
}

// Spike strip: a hinged bar with a row of teeth.
let SPIKE = null;
function spikeGeos() {
  if (SPIKE) return SPIKE;
  const teeth = [];
  for (let i = 0; i < 28; i++) {
    const g = new THREE.ConeGeometry(0.03, 0.09, 5);
    g.translate(-3.4 + i * 0.25, 0.07, (i % 2 ? 0.08 : -0.08));
    teeth.push(g);
  }
  SPIKE = {
    bar: new THREE.BoxGeometry(7, 0.04, 0.4),
    teeth: mergeGeometries(teeth),
    barMat: new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.7, metalness: 0.4 }),
    teethMat: new THREE.MeshStandardMaterial({ color: 0xc8c8c8, roughness: 0.3, metalness: 0.8 }),
  };
  return SPIKE;
}

export class CombatSystem {
  constructor(game) {
    this.game = game;
    this.projectiles = [];
    this.fires = [];
    this.scorches = [];
    this.blocks = [];
    this.timeScale = 1;
    this.wheelOpen = false;
    this.sel = -1;
    this.selV = { x: 0, y: 0 };
    this.hitT = 0;
    this.rbCd = 25;
    this.scoped = false;
    // One light for the nearest fire (created up front: adding lights later
    // recompiles every material).
    this.fireLight = new THREE.PointLight(0xff7a2a, 0, 16, 2);
    game.scene.add(this.fireLight);
    const $ = (id) => document.getElementById(id);
    this.el = { wheel: $('wheel'), hit: $('hitmark'), scope: $('scope') };
    this.slots = [];
    if (this.el.wheel) this.buildWheel();
  }

  reset() {
    for (const p of this.projectiles) p.mesh.removeFromParent();
    for (const f of this.fires) f.done = true;
    for (const b of this.blocks) this.removeBlock(b);
    this.projectiles = []; this.fires = []; this.blocks = [];
    this.fireLight.intensity = 0;
    if (this.wheelOpen) this.closeWheel(false);
  }

  // ---- Weapon wheel ------------------------------------------------------
  // Tab held: only what he carries, always in the same order, each on a
  // sector as wide as the others; the mouse picks by its direction, the
  // wheel and the digits step or jump, letting go takes it.
  buildWheel() {
    const w = this.el.wheel;
    const ns = 'http://www.w3.org/2000/svg';
    this.sector = document.createElement('div');
    this.sector.className = 'sector';
    w.prepend(this.sector);
    WEAPON_ORDER.forEach((id) => {
      const d = document.createElement('div');
      d.className = 'slot';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 48 24');
      svg.setAttribute('width', '60'); svg.setAttribute('height', '30');
      svg.setAttribute('class', 'ic');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', WEAPON_ICONS[id] || WEAPON_ICONS.pistol);
      path.setAttribute('fill', 'currentColor');
      svg.appendChild(path);
      const num = document.createElement('div'); num.className = 'num';
      const ammo = document.createElement('div'); ammo.className = 'am';
      d.append(num, svg, ammo);
      w.appendChild(d);
      this.slots.push({ id, el: d, num, ammo });
    });
    this.hubName = w.querySelector('.hub .name');
    this.hubAmmo = w.querySelector('.hub .ammo');
    this.hubTip = document.createElement('div');
    this.hubTip.className = 'tip';
    this.hubName.parentNode.appendChild(this.hubTip);
  }

  ammoText(id) {
    const w = WEAPONS[id], inv = this.game.player.ammo[id];
    if (w.melee) return '';
    if (!inv) return '—';
    if (w.pour) return `${Math.ceil(inv.clip)} %`;
    return w.throw ? `× ${inv.clip + inv.reserve}` : `${inv.clip} / ${inv.reserve}`;
  }

  openWheel() {
    const g = this.game, pl = g.player, el = this.el.wheel;
    this.wheelOpen = true;
    this.selV = { x: 0, y: 0 };
    this.shown = pl.carriedWeapons();
    this.sel = Math.max(0, this.shown.indexOf(pl.weapon));
    this.moved = false;
    this.drawnSel = -1;
    el.style.display = 'block';
    const n = this.shown.length, W = el.clientWidth || 440, R = W * 0.37;
    el.style.setProperty('--w', `${360 / n}deg`);
    for (const s of this.slots) {
      const i = this.shown.indexOf(s.id);
      s.el.style.display = i < 0 ? 'none' : 'flex';
      if (i < 0) continue;
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      s.el.style.left = `${W / 2 + Math.cos(a) * R}px`;
      s.el.style.top = `${W / 2 + Math.sin(a) * R}px`;
      s.el.classList.toggle('cur', s.id === pl.weapon);
      s.num.textContent = i < 9 ? String(i + 1) : '';
      s.ammo.textContent = this.ammoText(s.id);
    }
    this.hubTip.textContent = n < 2 ? 'Rien d’autre sur vous : L’Arsenal vend des armes' : 'Souris : choisir · relâcher Tab : prendre';
    g.audio.tone(520, 0.05, 0.05);
  }

  closeWheel(apply) {
    const g = this.game;
    this.wheelOpen = false;
    this.el.wheel.style.display = 'none';
    g.input.wheelOpen = false;
    const id = this.shown && this.shown[this.sel];
    if (apply && id) g.player.selectWeapon(id);
  }

  renderWheel() {
    if (this.drawnSel === this.sel) return;
    if (this.drawnSel >= 0) this.game.audio.tone(760, 0.025, 0.03);
    this.drawnSel = this.sel;
    const id = this.shown[this.sel], n = this.shown.length;
    for (const s of this.slots) s.el.classList.toggle('sel', s.id === id);
    this.sector.style.transform = `rotate(${(this.sel * 360) / n}deg)`;
    this.hubName.textContent = WEAPONS[id].name;
    this.hubAmmo.textContent = this.ammoText(id);
  }

  // Can he go through his weapons just now?
  wheelFree() {
    const g = this.game, pl = g.player;
    return !(g.phone && (g.phone.open || g.phone.camera)) && !g.hud.shopOpen && !g.hud.mapOpen && !pl.dead && !pl.rag && !pl.getup && !pl.cuffed && !pl.cuffs && !pl.busy && !pl.sky && !pl.fish && !this.cook
      && !(g.attractions && g.attractions.riding);
  }

  // Called first thing each update: wheel input, slow motion, scope.
  preUpdate() {
    const g = this.game, input = g.input, pl = g.player;
    const free = this.wheelFree(), held = input.key('Tab') || input.key('pad:KeyQwheel');
    // (a fresh press opens it: held through a fall or a fade, it stays shut)
    if (!held) this.wheelArm = true;
    if (!this.wheelOpen && held && free && this.wheelArm) { this.wheelArm = false; this.openWheel(); }
    else if (this.wheelOpen && (!held || !free)) this.closeWheel(free);
    if (this.wheelOpen) {
      const n = this.shown.length;
      this.selV.x += input.mouseDX;
      this.selV.y += input.mouseDY;
      if (input.pad) {
        const ax = input.pad.axes;
        if (Math.hypot(ax[2], ax[3]) > 0.4) { this.selV.x = ax[2] * 100; this.selV.y = ax[3] * 100; }
      }
      // (kept on a short leash: a small move the other way turns it at once)
      const l = Math.hypot(this.selV.x, this.selV.y);
      if (l > 60) { this.selV.x *= 60 / l; this.selV.y *= 60 / l; }
      if (l > 22) {
        const step = (Math.PI * 2) / n, a = Math.atan2(this.selV.y, this.selV.x) + Math.PI / 2;
        // (a hand on the line between two sectors does not make it flicker)
        const off = Math.abs(((a - this.sel * step + Math.PI * 5) % (Math.PI * 2)) - Math.PI);
        if (off > step * 0.58) this.sel = ((Math.round(a / step) % n) + n) % n;
      }
      if (input.wheel) { this.sel = (this.sel + Math.sign(input.wheel) + n) % n; this.selV = { x: 0, y: 0 }; }
      for (let k = 1; k <= 9; k++) if (input.take('Digit' + k) && k <= n) { this.sel = k - 1; this.selV = { x: 0, y: 0 }; }
      input.mouseDX = input.mouseDY = 0;
      input.wheel = 0;
      input.clicked = 0;
      this.renderWheel();
    }
    input.wheelOpen = this.wheelOpen;
    // (the slow motion of a stunt jump: stunts.js)
    this.timeScale = this.wheelOpen ? 0.22 : g.stunts ? g.stunts.slow : 1;
    // Sniper scope.
    this.scoped = !this.wheelOpen && !pl.vehicle && !pl.dead && !g.props.held && !!WEAPONS[pl.weapon].scope && input.aiming();
    if (this.el.scope) this.el.scope.style.display = this.scoped ? 'block' : 'none';
  }

  hitMarker(kill, head) {
    const el = this.el.hit;
    if (!el) return;
    this.hitT = kill ? 0.32 : 0.13;
    el.classList.toggle('kill', !!kill);
    el.style.display = 'block';
    this.game.audio.tone(kill ? (head ? 1250 : 980) : 1700, kill ? 0.08 : 0.03, kill ? 0.07 : 0.045, 'square');
  }

  // ---- Thrown weapons ----------------------------------------------------
  // Where a throw leaves the hand and how fast (the camera's aim, a little
  // lofted; harder when aiming).
  throwStart(start, vel) {
    const g = this.game, pl = g.player;
    g.camera.getWorldDirection(_td);
    const hl = Math.hypot(_td.x, _td.z) || 1;
    const pitch = clamp(Math.atan2(_td.y, hl) + 0.3, -0.4, 1.1);
    const sp = g.input.aiming() ? 17 : 14;
    vel.set((_td.x / hl) * Math.cos(pitch) * sp + pl.vx * 0.6, Math.sin(pitch) * sp, (_td.z / hl) * Math.cos(pitch) * sp + pl.vz * 0.6);
    start.copy(pl.muzzlePoint());
    start.y = pl.y + 1.65;
    // Not through a wall right in front of us.
    if (g.grid.blocked(start.x, start.z)) start.set(pl.x, pl.y + 1.65, pl.z);
  }

  // Aiming with something to throw: its path drawn as a dotted arc, and a
  // ring where it first comes down (a wall, a car, the ground).
  showArc() {
    const g = this.game, grid = g.grid;
    if (!this.arc) {
      const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 6, 4), ARC_MAT, ARC_N);
      dots.frustumCulled = false; dots.castShadow = false;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 24).rotateX(-Math.PI / 2), ARC_MAT);
      ring.castShadow = false;
      this.arc = { dots, ring };
      g.scene.add(dots, ring);
    }
    const A = this.arc, P = _tp, V = _tv;
    this.throwStart(P, V);
    const floor = g.player.y || 0, step = 1 / 30;
    let n = 0, land = false;
    for (let i = 0; i < 90 && n < ARC_N; i++) {
      V.y -= GRAV * step;
      const nx = P.x + V.x * step, ny = P.y + V.y * step, nz = P.z + V.z * step;
      const t = grid.type(nx, nz);
      if (t === T.BUILD || (t === T.OBST && ny < (g.interior ? 0.9 : 1.6))) { land = true; P.y = floor; break; }
      let car = false;
      for (let k = 0; k < g.vehicles.length; k++) {
        const v = g.vehicles[k];
        if (Math.abs(v.x - nx) < 4 && Math.abs(v.z - nz) < 4 && ny < v.def.hgt && v.contains(nx, nz, 0.05)) { car = true; P.set(nx, v.def.hgt, nz); break; }
      }
      if (car) { land = true; break; }
      P.set(nx, ny, nz);
      if (ny <= floor) { P.y = floor; land = true; break; }
      if (i > 0) { _tm.makeTranslation(P.x, P.y, P.z); A.dots.setMatrixAt(n++, _tm); }
    }
    A.dots.count = n; A.dots.instanceMatrix.needsUpdate = true;
    A.dots.visible = true;
    A.ring.visible = land;
    if (land) A.ring.position.set(P.x, P.y + 0.03, P.z);
    this.arcT = g.time;
  }

  // A grenade held with the pin out: the fuse burns in the hand (a tick a
  // half second), let go to throw it with what is left; held too long, it
  // goes off there.
  cookGrenade(w, dt, held) {
    const g = this.game, pl = g.player;
    const C = this.cook;
    if (!C) {
      const inv = pl.ammo[w.id];
      if (!inv || inv.clip + inv.reserve <= 0) { g.audio.click(); return; }
      this.cook = { t: 0, tick: 0 };
      g.audio.tone(2400, 0.03, 0.05, 'square'); // (the pin)
      return;
    }
    C.t += dt;
    if ((C.tick -= dt) <= 0) { C.tick = 0.5; g.audio.tone(C.t > 1.8 ? 1500 : 1100, 0.03, 0.04, 'square'); }
    if (C.t >= 2.5) {
      this.cook = null;
      const inv = pl.ammo[w.id];
      if (inv) { if (inv.clip > 0) inv.clip--; else inv.reserve--; if (inv.clip + inv.reserve <= 0) { delete pl.ammo[w.id]; pl.weapon = 'fists'; } }
      this.blast(new THREE.Vector3(pl.x, (pl.y || 0) + 0.9, pl.z), { from: 'player' });
      return;
    }
    if (!held) { const left = 2.5 - C.t; this.cook = null; this.throwHeld(w, Math.max(0.15, left)); }
  }

  throwHeld(w, fuse = 2.5) {
    const g = this.game, pl = g.player, inv = pl.ammo[w.id];
    if (!inv || inv.clip + inv.reserve <= 0) { g.audio.click(); return; }
    if (inv.clip > 0) inv.clip--; else inv.reserve--;
    if (inv.clip === 0 && inv.reserve > 0) { inv.clip = 1; inv.reserve--; }
    pl.punchT = 0.3;
    const start = new THREE.Vector3(), vel = new THREE.Vector3();
    this.throwStart(start, vel);
    const M = projectileMeshes();
    const mesh = (w.throw === 'grenade' ? M.grenade : M.bottle).clone();
    mesh.position.copy(start);
    mesh.castShadow = true;
    g.scene.add(mesh);
    this.projectiles.push({ kind: w.throw, mesh, pos: start, vel, t: 0, fuse, spin: rand.range(6, 12), from: 'player', ignore: pl });
    g.audio.noiseBurst(0.12, 700, 0.12);
    if (inv.clip + inv.reserve <= 0) { delete pl.ammo[w.id]; pl.weapon = 'fists'; }
  }

  // Someone lobs something at (tx, tz): a cop his tear gas canister, a
  // gunman a bottle on fire.
  npcThrowGas(c, tx, tz) { this.npcThrow('gas', c, tx, tz); }
  npcThrow(kind, c, tx, tz) {
    const g = this.game;
    const sx = c.x + Math.sin(c.heading) * 0.3, sz = c.z + Math.cos(c.heading) * 0.3, sy = 1.75;
    const d = Math.hypot(tx - sx, tz - sz), T = clamp(d / 13, 0.7, 1.6);
    const vel = new THREE.Vector3((tx - sx) / T, (0.1 - sy) / T + 0.5 * GRAV * T, (tz - sz) / T);
    const pos = new THREE.Vector3(sx, sy, sz);
    const M = projectileMeshes(), mesh = (kind === 'gas' ? M.can : M.bottle).clone();
    mesh.position.copy(pos);
    mesh.castShadow = true;
    g.scene.add(mesh);
    this.projectiles.push({ kind, mesh, pos, vel, t: 0, fuse: T + 0.5, spin: rand.range(6, 12), from: kind === 'gas' ? 'police' : 'npc', ignore: c });
    g.audio.noiseBurst(0.08, 900, 0.1);
  }

  updateProjectiles(dt) {
    const g = this.game, grid = g.grid;
    const ceil = g.interior ? g.interior.B.H - 0.1 : 60;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt;
      if (p.sunk) {
        // A grenade at the bottom of the river: a muffled blast and a spout.
        p.fuse -= dt;
        if (p.fuse <= 0) { this.projectiles.splice(i, 1); this.blast(p.pos.clone().setY(WATER_Y + 0.3), { from: p.from }); }
        continue;
      }
      p.vel.y -= GRAV * dt;
      const n = _v.copy(p.pos).addScaledVector(p.vel, dt);
      let hit = null;
      // Walls (and furniture below hip height).
      const wall = (x, z, y) => { const t = grid.type(x, z); return t === T.BUILD || (t === T.OBST && y < (g.interior ? 0.9 : 1.6)); };
      if (wall(n.x, n.z, n.y)) {
        hit = 'wall';
        const bx = wall(n.x, p.pos.z, n.y), bz = wall(p.pos.x, n.z, n.y);
        if (bx || !bz) p.vel.x *= -0.4;
        if (bz || !bx) p.vel.z *= -0.4;
        p.vel.y *= 0.6;
        n.x = p.pos.x; n.z = p.pos.z;
      }
      if (n.y > ceil) { n.y = ceil; p.vel.y = -Math.abs(p.vel.y) * 0.3; hit = hit || 'wall'; }
      // Cars and people.
      if (!hit) {
        for (const v of g.vehicles) {
          if (v.removed || Math.abs(v.x - n.x) > 4 || Math.abs(v.z - n.z) > 4) continue;
          if (n.y < v.def.hgt && v.contains(n.x, n.z, 0.05)) {
            hit = 'car';
            if (n.y > v.def.hgt - 0.35 && p.vel.y < 0) { n.y = v.def.hgt; p.vel.y = -p.vel.y * 0.3; p.vel.x *= 0.7; p.vel.z *= 0.7; }
            else { p.vel.x *= -0.35; p.vel.z *= -0.35; n.x = p.pos.x; n.z = p.pos.z; }
            break;
          }
        }
      }
      // Boats, and the river itself.
      const overWater = !g.interior && g.river && isWater(n.x, n.z);
      if (!hit && overWater) {
        for (const b of g.river.boats) {
          if (b.removed || Math.abs(b.x - n.x) > b.radius + 1 || Math.abs(b.z - n.z) > b.radius + 1) continue;
          const top = b.y + b.def.hgt;
          if (n.y < top && n.y > b.y - 0.3 && b.contains(n.x, n.z, 0.05)) {
            hit = 'car';
            if (n.y > top - 0.4 && p.vel.y < 0) { n.y = top; p.vel.y = -p.vel.y * 0.3; p.vel.x = p.vel.x * 0.7 + b.vx * 0.5; p.vel.z = p.vel.z * 0.7 + b.vz * 0.5; }
            else { p.vel.x *= -0.35; p.vel.z *= -0.35; n.x = p.pos.x; n.z = p.pos.z; }
            break;
          }
        }
      }
      if (overWater && n.y <= WATER_Y) {
        g.river.splash(n.x, n.z, 0.45);
        p.mesh.removeFromParent();
        if (p.kind === 'molotov') { this.projectiles.splice(i, 1); g.audio.noiseBurst(0.3, 300, 0.2); continue; }
        p.sunk = true;
        p.pos.set(n.x, WATER_Y - 1, n.z);
        continue;
      }
      if (!hit && p.kind === 'molotov') {
        for (const q of g.peds.list) {
          if (q.dead || q.inVehicle || q === p.ignore) continue;
          if (Math.abs(q.x - n.x) < 0.45 && Math.abs(q.z - n.z) < 0.45 && n.y < 1.9) { hit = 'ped'; break; }
        }
      }
      if (n.y <= 0.07 && !overWater) {
        n.y = 0.07;
        hit = hit || 'ground';
        if (p.vel.y < -1.5) p.vel.y = -p.vel.y * 0.32; else p.vel.y = 0;
        const k = Math.exp(-6 * dt);
        p.vel.x *= p.vel.y > 0 ? 0.6 : k; p.vel.z *= p.vel.y > 0 ? 0.6 : k;
        p.spin *= 0.9;
      }
      p.pos.copy(n);
      p.mesh.position.copy(n);
      p.mesh.rotation.x += p.spin * dt;
      p.mesh.rotation.z += p.spin * 0.6 * dt;
      if (p.kind === 'molotov') {
        p.flameT = (p.flameT || 0) - dt;
        if (p.flameT <= 0) { p.flameT = 0.06; g.effects.fire(n.clone().add(new THREE.Vector3(0, 0.15, 0)).multiplyScalar(1)); }
        if (hit && p.t > 0.05) { this.shatter(p); this.projectiles.splice(i, 1); }
      } else {
        if (hit && Math.abs(p.vel.y) + Math.abs(p.vel.x) > 2.5 && (p.clinkT || 0) < p.t) { p.clinkT = p.t + 0.12; g.audio.noiseBurst(0.04, 3200, 0.1); }
        p.fuse -= dt;
        if (p.fuse <= 0 && p.kind === 'gas') {
          // (no blast: the canister stays where it lies and hisses)
          this.projectiles.splice(i, 1);
          g.tearGas.start(p.pos.x, p.pos.y, p.pos.z, p.mesh);
        } else if (p.fuse <= 0) {
          p.mesh.removeFromParent();
          this.projectiles.splice(i, 1);
          this.blast(p.pos.clone().setY(Math.max(isWater(p.pos.x, p.pos.z) ? WATER_Y + 0.4 : 0.4, p.pos.y)), { from: p.from });
        }
      }
    }
  }

  shatter(p) {
    const g = this.game;
    p.mesh.removeFromParent();
    g.audio.noiseBurst(0.2, 4200, 0.3, 0.5, 'highpass');
    g.audio.noiseBurst(0.9, 380, 0.45);
    g.effects.sparks(p.pos, 0x7fbf7f, 8);
    this.ignite(p.pos.x, p.pos.z, p.from);
  }

  // ---- Fire ------------------------------------------------------------
  ignite(x, z, from = 'player', r = 2.8) {
    const g = this.game;
    const rain = g.weather && g.weather.rain > 0.3 && !g.interior;
    this.fires.push({ x, z, r, life: rain ? 5 : 10, max: rain ? 5 : 10, puffT: 0, from, interior: g.interior });
    for (let k = 0; k < 14; k++) g.effects.fire(new THREE.Vector3(x + rand.range(-r, r) * 0.6, 0.3 + rand() * 0.8, z + rand.range(-r, r) * 0.6));
    if (from === 'player') g.police.crime(2, x, z, 'arson');
    if (g.interiors && g.interiors.current) g.interiors.alarm(2, 'incendie');
  }

  updateFires(dt) {
    const g = this.game, pl = g.player;
    let near = null, nd = Infinity;
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      if (f.interior !== g.interior) f.done = true;
      f.life -= dt;
      if (f.life <= 0 || f.done) { this.fires.splice(i, 1); continue; }
      const k = Math.min(1, f.life / 2.5);
      const dp = dist(f.x, f.z, pl.x, pl.z);
      if (dp < nd) { nd = dp; near = f; }
      // The flames lie over downwind (plumes.js: flameTan, a petrol pool's
      // u_c ~1.3 m/s): they reach past the pool's edge on that side, where
      // the base is dragged out too.
      if ((f.windT = (f.windT || 0) - dt) <= 0) {
        f.windT = 0.25;
        f.dx = f.dz = f.reach = 0;
        if (g.wind && !f.interior) {
          const a = g.wind.air(f.x, 1, f.z), U = Math.hypot(a.x, a.z);
          if (U > 1e-3) { const tn = flameTan(U, 1.3); f.dx = a.x / U; f.dz = a.z / U; f.reach = Math.min(2.4, 1.6 * tn / Math.sqrt(1 + tn * tn)); }
        }
      }
      const cx = f.x + f.dx * f.reach, cz = f.z + f.dz * f.reach;
      const lit = (x, z, r) => dist(x, z, f.x, f.z) < r || (f.reach > 0.2 && dist(x, z, cx, cz) < r * 0.85);
      f.puffT -= dt;
      if (f.puffT <= 0 && dp < 120) {
        f.puffT = 0.03 / Math.max(0.25, k);
        const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * f.r * 0.85, sh = f.reach * 0.35 * rand();
        g.effects.fire(new THREE.Vector3(f.x + Math.cos(a) * rr + f.dx * sh, 0.15 + rand() * 0.3, f.z + Math.sin(a) * rr + f.dz * sh), 1.3);
        if (rand() < 0.15) g.effects.smoke(new THREE.Vector3(cx + rand.range(-1, 1), 1.6, cz + rand.range(-1, 1)), 0.12, 1.4);
      }
      // People in the flames catch fire.
      const fr = f.r + f.reach;
      for (const q of g.peds.list) {
        if (q.dead || q.inVehicle || q.removed) continue;
        if (Math.abs(q.x - f.x) < fr && Math.abs(q.z - f.z) < fr && lit(q.x, q.z, f.r)) {
          if (!q.burnT) q.burnFrom = f.from;
          q.burnT = Math.max(q.burnT || 0, 4);
        }
      }
      if (!pl.vehicle && lit(pl.x, pl.z, f.r * 0.9) && !(g.hose && g.hose.proof)) pl.burnT = Math.max(pl.burnT || 0, 1.5);
      // Cars parked in the fire end up burning.
      for (const v of g.vehicles) {
        if (v.dead || Math.abs(v.x - f.x) > fr + 3 || Math.abs(v.z - f.z) > fr + 3) continue;
        if (v.contains(f.x, f.z, f.r * 0.7) || (f.reach > 0.2 && v.contains(cx, cz, f.r * 0.6))) {
          v.heat = (v.heat || 0) + dt;
          if (v.heat > 1.6 && !v.burnTimer) { v.burnTimer = 5; if (f.from === 'player') v.lastHitBy = 'player'; }
        }
      }
    }
    // Light from the nearest fire, flickering.
    if (near && nd < 60) {
      this.fireLight.position.set(near.x + (near.dx || 0) * (near.reach || 0) * 0.6, 1.2, near.z + (near.dz || 0) * (near.reach || 0) * 0.6);
      this.fireLight.intensity = (90 + Math.sin(g.time * 23) * 20 + rand() * 25) * Math.min(1, near.life / 2.5);
    } else this.fireLight.intensity = 0;
    // Burning people run, scream and burn.
    for (const q of g.peds.list) {
      if (!q.burnT) continue;
      q.burnT -= dt;
      if (q.dead || q.removed || q.burnT <= 0) { q.burnT = 0; continue; }
      if (rand() < dt * 18) g.effects.fire(new THREE.Vector3(q.x + rand.range(-0.2, 0.2), (q.y || 0) + 0.5 + rand() * 1.2, q.z + rand.range(-0.2, 0.2)));
      q.damage(14 * dt, q.burnFrom || null, 'fire');
      if (!q.dead && !q.cop) { q.state = 'flee'; q.threat = { x: q.x + rand.range(-1, 1), z: q.z + rand.range(-1, 1) }; q.timer = 3; }
    }
    if (pl.burnT > 0) {
      pl.burnT -= dt;
      if (pl.vehicle || (g.hose && g.hose.proof)) pl.burnT = 0;
      else {
        if (rand() < dt * 18) g.effects.fire(new THREE.Vector3(pl.x + rand.range(-0.2, 0.2), pl.y + 0.5 + rand() * 1.1, pl.z + rand.range(-0.2, 0.2)));
        pl.hurt(12 * dt);
        if (!g.hud.helpLocked) g.hud.help('Vous brûlez ! Sortez des flammes.');
      }
    }
  }

  // ---- Explosions --------------------------------------------------------
  blast(pos, { radius = 7.5, dmg = 230, from = 'player' } = {}) {
    if (this.game.fuel && !this.game.interior) this.game.fuel.igniteAt(pos.x, pos.z, radius * 0.7, from);
    const g = this.game, pl = g.player;
    g.effects.explosion(pos);
    g.audio.explosion(pos.x, pos.z);
    const dp = dist(pos.x, pos.z, pl.x, pl.z);
    g.cam.shake = Math.max(g.cam.shake, clamp(1.3 - dp / 28, 0, 1));
    if (!isWater(pos.x, pos.z)) this.scorch(pos.x, pos.z, radius * 0.42);
    // Shop windows round it.
    if (g.shotGlass && !g.interior) g.shotGlass.blast(pos.x, pos.z, radius * 1.3, from);
    // And the street lamps.
    if (g.lampShots && !g.interior) g.lampShots.blast(pos.x, pos.z, radius * 0.9, from);
    // The trees round it: crowns whipped, leaves torn off.
    if (g.treeFall && !g.interior) g.treeFall.blast(pos.x, pos.z, radius);
    // Street furniture torn off and thrown.
    if (g.debris && !g.interior) g.debris.blast(pos.x, pos.y, pos.z, radius);
    // Spent cases, broken glass, bits of cars swept off the ground.
    if (g.bits) g.bits.blast(pos.x, pos.y, pos.z, radius);
    if (g.cctv && !g.interior) g.cctv.blast(pos.x, pos.z, radius * 0.8);
    // The player.
    if (dp < radius) {
      const k = 1 - dp / radius;
      if (pl.vehicle) pl.vehicle.damage(dmg * 2.2 * k);
      else if (!pl.swim) { // swimmers: the river system deals with them
        pl.hurt(dmg * 0.75 * k);
        const nx = (pl.x - pos.x) / (dp || 1), nz = (pl.z - pos.z) / (dp || 1);
        pl.vx += nx * 9 * k; pl.vz += nz * 9 * k; pl.vy = Math.max(pl.vy || 0, 3 * k);
      }
    }
    // People: hurt and thrown.
    for (const q of g.peds.list) {
      if (q.inVehicle || q.removed) continue;
      const dx = q.x - pos.x, dz = q.z - pos.z, d = Math.hypot(dx, dz);
      if (d < radius) {
        const k = 1 - d / radius;
        if (!q.dead) q.damage(dmg * 1.4 * k, from, 'explosion');
        if (q.persistent && !q.dead) continue; // story characters stay on their feet
        const nx = dx / (d || 1), nz = dz / (d || 1), push = 4 + 9 * k;
        q.fly = { vx: nx * push, vz: nz * push, vy: 3 + 6 * k, spin: (rand() < 0.5 ? -1 : 1) * (4 + 7 * k) };
        q.heading = Math.atan2(-nx, -nz);
        if (k > 0.55 && rand() < 0.5) { q.burnT = 3; q.burnFrom = from; }
      } else if (d < 35 && !q.dead && !q.cop) {
        q.state = 'flee'; q.threat = { x: pos.x, z: pos.z }; q.timer = 12;
      }
    }
    // Cars: dented, pushed, set alight (chain reactions).
    for (const v of g.vehicles) {
      if (v.removed) continue;
      const dx = v.x - pos.x, dz = v.z - pos.z, d = Math.hypot(dx, dz);
      if (d > radius + 2) continue;
      const k = clamp(1 - (d - 1) / (radius + 1), 0, 1);
      // A car in the physics engine is thrown: up and away, turning about
      // the side nearest the blast (wrecks too).
      if (v.dyn && g.bodies.dyn) {
        const m = v.dyn.mass, l = d || 1;
        const lift = Math.max(0, 1 - Math.abs(pos.y - 0.5) / 3);
        g.bodies.dyn.push(v, (dx / l) * 6 * k * m, 4.5 * k * lift * m, (dz / l) * 6 * k * m, v.x - (dx / l) * v.halfW * 0.8, 0.25, v.z - (dz / l) * v.halfW * 0.8);
      }
      if (v.dead) continue;
      if (from === 'player') v.lastHitBy = 'player';
      v.damage(1100 * k);
      v.dent(pos.x, pos.z, 6 + 14 * k, true);
      if (!v.dyn) {
        v.vx += (dx / (d || 1)) * 7 * k; v.vz += (dz / (d || 1)) * 7 * k;
        v.spin += rand.range(-2, 2) * k;
      }
      if (k > 0.6 && !v.burnTimer && v !== pl.vehicle) v.burnTimer = rand.range(1.2, 3);
      if (v.ai && v.driver && !v.police) v.ai.mode = 'panic';
    }
    // Boats (and the splash when it goes off over the water).
    if (g.river && !g.interior) g.river.blast(pos, radius, dmg, from);
    // Inside: props fly, shelves spill, the alarm goes off.
    const B = g.interior ? g.interior.B : null;
    if (B) {
      const lx = pos.x - B.ox, lz = pos.z - B.oz;
      for (const p of B.props) {
        if (p.gone || p.held) continue;
        const o = p.obj.position, dx = o.x - lx, dz = o.z - lz, d = Math.hypot(dx, dz);
        if (d > radius) continue;
        const k = 1 - d / radius;
        g.props.wake(p, (dx / (d || 1)) * 9 * k / Math.max(0.5, p.mass * 0.3), 3 + 5 * k, (dz / (d || 1)) * 9 * k / Math.max(0.5, p.mass * 0.3), 10 * k);
      }
      let n = 0;
      for (const pr of B.products || []) {
        if (pr.gone || n > 40) continue;
        const dx = pr.x - lx, dz = pr.z - lz, d = Math.hypot(dx, dz);
        if (d > radius * 0.7) continue;
        const k = 1 - d / (radius * 0.7);
        g.props.detachProduct(B, pr, (dx / (d || 1)) * 7 * k, 2 + 4 * k, (dz / (d || 1)) * 7 * k);
        n++;
      }
      if (g.interiors.current) g.interiors.alarm(2, 'explosion');
    }
    if (g.pigeons) g.pigeons.scare(pos.x, pos.z, 80);
    if (from === 'player') g.police.crime(3, pos.x, pos.z, 'explosion');
    else if (g.traffic) g.traffic.panic(pos.x, pos.z, 50);
    g.events.emit('blast', pos);
  }

  scorch(x, z, r) {
    const g = this.game;
    const mat = new THREE.MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, opacity: 1 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rand() * Math.PI * 2;
    m.position.set(x, 0.03, z);
    m.renderOrder = 1;
    g.scene.add(m);
    this.scorches.push({ m, life: 90, interior: g.interior });
    if (this.scorches.length > 14) this.dropScorch(0);
  }

  dropScorch(i) {
    const s = this.scorches[i];
    s.m.removeFromParent(); s.m.geometry.dispose(); s.m.material.dispose();
    this.scorches.splice(i, 1);
  }

  updateScorches(dt) {
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      const s = this.scorches[i];
      s.life -= dt;
      s.m.visible = s.interior === this.game.interior;
      if (s.life <= 0) this.dropScorch(i);
      else if (s.life < 10) s.m.material.opacity = s.life / 10;
    }
  }

  // ---- Police roadblocks and spike strips ------------------------------
  placeRoadblock() {
    const g = this.game, pl = g.player, grid = g.grid, v = pl.vehicle;
    const h = Math.atan2(v.vx, v.vz);
    for (let tries = 0; tries < 14; tries++) {
      const dd = rand.range(75, 125), a = h + rand.range(-0.2, 0.2);
      const x = pl.x + Math.sin(a) * dd, z = pl.z + Math.cos(a) * dd;
      if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 1.5) continue;
      if (g.vehicles.some((o) => dist(o.x, o.z, x, z) < 10)) continue;
      if (this.blocks.some((b) => dist(b.x, b.z, x, z) < 60)) continue;
      const fx = Math.sin(a), fz = Math.cos(a), sx = Math.cos(a), sz = -Math.sin(a);
      const cars = [];
      for (const k of [-1, 1]) {
        const cx = x + sx * 2.7 * k, cz = z + sz * 2.7 * k;
        if (grid.type(cx, cz) !== T.ROAD) continue;
        const ch = a + (Math.PI / 2) * k + rand.range(-0.35, 0.35);
        if (!fitsAt('police', cx, cz, ch, grid)) continue;
        const car = new Vehicle('police', cx, cz, ch);
        cars.push(car);
      }
      if (!cars.length) continue;
      const pol = g.police;
      for (const car of cars) {
        car.police = true; car.siren = true; car.block = true; car.dismounted = true;
        car.ai = new Driver(car, { mode: 'stop', cruise: 18 + pol.wanted * 4 });
        car.crew = [];
        g.addVehicle(car);
        pol.units.push(car);
        for (let n = 0; n < 2; n++) {
          const px = car.x + fx * 2.2 + sx * rand.range(-1.2, 1.2), pz = car.z + fz * 2.2 + sz * rand.range(-1.2, 1.2);
          const c = new Ped(g, grid.blocked(px, pz) ? car.x + fx * 2.5 : px, grid.blocked(px, pz) ? car.z + fz * 2.5 : pz, { cop: true });
          c.unit = car; c.state = 'chase'; c.heading = a + Math.PI;
          g.peds.list.push(c);
          pol.cops.push(c);
        }
      }
      // Spike strip on the near side of the block.
      let spike = null;
      const kx = x - fx * 9, kz = z - fz * 9;
      if (rand() < 0.75 && grid.type(kx, kz) === T.ROAD) {
        const G = spikeGeos();
        const grp = new THREE.Group();
        const bar = new THREE.Mesh(G.bar, G.barMat), teeth = new THREE.Mesh(G.teeth, G.teethMat);
        bar.position.y = 0.02; bar.receiveShadow = true;
        grp.add(bar, teeth);
        grp.position.set(kx, 0, kz);
        grp.rotation.y = a + Math.PI / 2;
        g.scene.add(grp);
        spike = { x: kx, z: kz, ax: sx, az: sz, fx, fz, grp };
      }
      this.blocks.push({ x, z, cars, spike });
      g.hud.toast(spike ? 'Radio police : « Barrage et herse en place, on l’attend ! »' : 'Radio police : « Barrage en place sur son itinéraire ! »');
      return true;
    }
    return false;
  }

  removeBlock(b) {
    if (b.spike) b.spike.grp.removeFromParent();
    b.spike = null;
  }

  updateRoadblocks(dt) {
    const g = this.game, pol = g.police, pl = g.player;
    this.rbCd -= dt;
    if (pol.wanted >= 3 && pl.vehicle && !pl.vehicle.isBoat && pl.vehicle.speed > 8 && this.rbCd <= 0 && this.blocks.length < 2) {
      this.rbCd = 5;
      if (this.placeRoadblock()) this.rbCd = 46 - pol.wanted * 5;
    }
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i];
      if (pol.wanted === 0 || dist(b.x, b.z, pl.x, pl.z) > 230) { this.removeBlock(b); this.blocks.splice(i, 1); continue; }
      const s = b.spike;
      if (!s) continue;
      for (const v of g.vehicles) {
        if (v.police || v.flat || v.dead || v.speed < 2 || v.def.bike) continue;
        const dx = v.x - s.x, dz = v.z - s.z;
        if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
        const u = dx * s.ax + dz * s.az, w = dx * s.fx + dz * s.fz;
        if (Math.abs(u) < 3.5 + v.halfW * 0.6 && Math.abs(w) < v.halfL * 0.9) {
          v.setFlat(true);
          g.audio.noiseBurst(0.35, 2600, 0.4, 0.6, 'highpass');
          g.effects.sparks(new THREE.Vector3(v.x, 0.3, v.z), 0xffd080, 10);
          if (v === pl.vehicle) g.hud.toast('Herse ! Pneus crevés : la voiture tire sur le côté et ralentit. Un mécano (téléphone) ou un garage la remettra d’aplomb.');
        }
      }
    }
  }

  // Rims grinding on the road.
  updateFlats(dt) {
    const g = this.game, pl = g.player;
    for (const v of g.vehicles) {
      if (!v.flat || v.dead || v.speed < 5 || dist(v.x, v.z, pl.x, pl.z) > 70) continue;
      if (rand() < dt * 14) {
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
        const e = rand() < 0.5 ? 1 : -1, f = rand() < 0.5 ? 1 : -1;
        g.effects.sparks(new THREE.Vector3(v.x + fx * v.halfL * 0.65 * f + sx * v.halfW * e, 0.08, v.z + fz * v.halfL * 0.65 * f + sz * v.halfW * e), 0xffc060, 2);
      }
    }
  }

  update(dt) {
    const g = this.game;
    if (this.hitT > 0) { this.hitT -= dt / Math.max(0.2, this.timeScale); if (this.hitT <= 0 && this.el.hit) this.el.hit.style.display = 'none'; }
    this.updateProjectiles(dt);
    if (this.arc && this.arc.dots.visible && g.time - this.arcT > 0.05) { this.arc.dots.visible = false; this.arc.ring.visible = false; }
    if (this.cook && WEAPONS[g.player.weapon].throw !== 'grenade') this.cook = null;
    this.updateFires(dt);
    this.updateScorches(dt);
    if (!g.interior) { this.updateRoadblocks(dt); this.updateFlats(dt); }
  }
}
