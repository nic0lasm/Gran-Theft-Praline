// Shop interiors around Place Bellecour. Each shop has a door on the street;
// E opens it, the screen fades and the player is inside a fitted-out room
// built far from the city (with its own collision grid). Inside: staff,
// customers and a guard, things to do (E), tills to rob, shelves to lift
// from, and the police waiting outside if it goes wrong.

import * as THREE from 'three';
import { Grid, T } from '../world/grid.js';
import { Ped } from './peds.js';
import { randomOutfit, COP_OUTFIT } from '../entities/humanoid.js';
import { BRANDS, signTexture, shopfrontTexture, streetViewTexture, posterTexture, tex } from '../world/brands.js';
import { treeKit } from '../world/trees.js';
import { makeProp } from './props.js';
import { INTERIORS } from './interiorDefs.js';
import { GENERIC, BOUCHON_NAMES, carriageDoor, bistroFront } from './homeDefs.js';
import { QUARTIER, QUARTIER_NAMES } from './quartierDefs.js';
import { APPARTS } from './appartDefs.js';
import { LIEUX } from './lieuxDefs.js';
import { LIEUX_VILLE, shutterTexture } from './lieuxVilleDefs.js';
import { FNAC } from './fnacDefs.js';
import { VOISINS } from './voisinsDefs.js';
import { CLUB } from './clubDefs.js';
import { BANK } from './bankDefs.js';
import { JEWEL } from './jewelDefs.js';
import { CLOTHES } from './clothesDefs.js';
import { FABRIQUE } from './fabriqueDefs.js';
import { BURGLE } from './burgleDefs.js';
import { shopKind } from './wardrobe.js';
import { parseHours, usualHours, isOpen } from '../world/openingHours.js';
import { makeSignTexture } from '../world/textures.js';
import { buildRealShops, sliceWallAt } from '../world/realShops.js';
import { BRAND_GOODS } from '../world/shopfronts.js';
import { rand, dist, dampAngle, formatMoney, clamp, makeRng } from '../util.js';

const BASE_X = 4000, STEP_X = 90;

// ---- Room builder (local coordinates: x across, z from the door inwards) ----
class RoomBuilder {
  constructor(sys, def, index) {
    this.sys = sys;
    this.def = def;
    this.W = def.size[0];
    this.D = def.size[1];
    this.H = def.height || 4;
    this.ox = BASE_X + index * STEP_X;
    this.oz = 0;
    this.group = new THREE.Group();
    this.group.position.set(this.ox, 0, this.oz);
    this.group.visible = false;
    // (shut, its matrices are worked out once and left: see matrices.js)
    this.group.freezeHidden = true;
    this.grid = new Grid(this.ox - this.W / 2 - 2, this.oz - 3, this.W + 4, this.D + 5);
    this.grid.cells.fill(T.BUILD);
    this.grid.fillRect(this.ox - this.W / 2, this.oz, this.ox + this.W / 2, this.oz + this.D, T.OPEN);
    this.lights = [];
    this.acts = [];
    this.npcs = [];
    this.tills = [];
    this.seats = [];
    this.spots = [];
    this.mats = {};
    this.statics = []; // collision volumes for loose objects
    this.props = [];
    this.products = [];
    this.cameras = [];
    this.zones = [];
  }

  // A big store on several floors: each floor is a strip of the room (z0..z1)
  // behind full-height walls, with its own three lights, the spot where people
  // arrive (entry) and the way down (exit). Only the floor the player is on
  // is drawn. Everything built inside `build` belongs to that floor.
  zone(name, z0, z1, opts, build) {
    const z = { name, z0, z1, entry: opts.entry || null, exit: opts.exit || null, lights: [], group: new THREE.Group() };
    const group = this.group, lights = this.lights;
    group.add(z.group);
    this.group = z.group; this.lights = z.lights;
    try { build(this, z); } finally { this.group = group; this.lights = lights; }
    this.zones.push(z);
    return z;
  }

  zoneAt(lz) { return this.zones.find((z) => lz >= z.z0 && lz < z.z1) || null; }

  mat(color, opts = {}) {
    const k = color + JSON.stringify(opts);
    if (!this.mats[k]) this.mats[k] = new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...opts });
    return this.mats[k];
  }

  // Axis-aligned box from (x0,z0) to (x1,z1), y0..y1. solid: 'obst' | 'wall' | null.
  box(x0, z0, x1, z1, y0, y1, mat, solid = null, cast = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0)), mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = cast; m.receiveShadow = true;
    this.group.add(m);
    if (solid) this.solid(x0, z0, x1, z1, solid);
    this.statics.push({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), y0, y1 });
    return m;
  }

  solid(x0, z0, x1, z1, kind = 'obst') {
    this.grid.fillRect(this.ox + Math.min(x0, x1), this.oz + Math.min(z0, z1), this.ox + Math.max(x0, x1), this.oz + Math.max(z0, z1), kind === 'wall' ? T.BUILD : T.OBST);
  }

  // Partition walls fill whole grid cells: wallX occupies [x0,x1) x [z,z+1),
  // wallZ occupies [x,x+1) x [z0,z1); the visible wall is a thin slab in the
  // middle of the cells. gaps: [[a, b], ...] openings (doors), h: height.
  wallX(z, x0, x1, mat, gaps = [], h = this.H) {
    let a = x0;
    for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) {
      if (g0 > a) { this.box(a, z + 0.4, g0, z + 0.6, 0, h, mat); this.solid(a, z, g0, z + 1, 'wall'); }
      if (h >= this.H - 0.01) this.box(g0, z + 0.4, g1, z + 0.6, 2.5, h, mat);
      a = g1;
    }
    if (x1 > a) { this.box(a, z + 0.4, x1, z + 0.6, 0, h, mat); this.solid(a, z, x1, z + 1, 'wall'); }
  }

  wallZ(x, z0, z1, mat, gaps = [], h = this.H) {
    let a = z0;
    for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) {
      if (g0 > a) { this.box(x + 0.4, a, x + 0.6, g0, 0, h, mat); this.solid(x, a, x + 1, g0, 'wall'); }
      if (h >= this.H - 0.01) this.box(x + 0.4, g0, x + 0.6, g1, 2.5, h, mat);
      a = g1;
    }
    if (z1 > a) { this.box(x + 0.4, a, x + 0.6, z1, 0, h, mat); this.solid(x, a, x + 1, z1, 'wall'); }
  }

  open(x0, z0, x1, z1) {
    this.grid.fillRect(this.ox + x0, this.oz + z0, this.ox + x1, this.oz + z1, T.OPEN);
  }

  plane(x, y, z, w, h, rotY, mat) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    this.group.add(m);
    return m;
  }

  cyl(x, z, r, y0, y1, mat, solid = null, seg = 16) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, y1 - y0, seg), mat);
    m.position.set(x, (y0 + y1) / 2, z);
    m.castShadow = true; m.receiveShadow = true;
    this.group.add(m);
    if (solid) this.solid(x - r, z - r, x + r, z + r, solid);
    if (r > 0.02) this.statics.push({ x0: x - r * 0.8, z0: z - r * 0.8, x1: x + r * 0.8, z1: z + r * 0.8, y0, y1 });
    return m;
  }

  // A loose object (origin at the centre of its box).
  prop(obj, opts) {
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(obj);
    const p = makeProp(obj, opts);
    this.props.push(p);
    return p;
  }

  light(x, z, color = 0xfff2dd, intensity = 30) { this.lights.push({ x, z, color, intensity }); }
  act(a) { this.acts.push(a); return a; }
  npc(role, x, z, heading = 0, opts = {}) { this.npcs.push({ role, x, z, heading, ...opts }); }
  till(t) { this.tills.push(t); return t; }
  seat(x, z, heading) { this.seats.push({ x, z, heading }); }
  spot(x, z) { this.spots.push({ x, z }); }

  // Shell: floor, walls, ceiling with light panels, shop window and door.
  shell(o) {
    const { W, D, H } = this;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: o.floor, roughness: o.floorRough ?? 0.35 }));
    if (o.floor) o.floor.repeat.set(W / (o.floorTile || 4), D / (o.floorTile || 4));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.002, D / 2);
    floor.receiveShadow = true;
    this.group.add(floor);
    const wall = o.wallMat || this.mat(o.wall || 0xf2eee6, { roughness: 0.85 });
    this.box(-W / 2 - 0.3, 0, -W / 2, D, 0, H, o.sideWallMat || wall);
    this.box(W / 2, 0, W / 2 + 0.3, D, 0, H, o.sideWallMat || wall);
    this.box(-W / 2 - 0.3, D, W / 2 + 0.3, D + 0.3, 0, H, o.backWallMat || wall);
    // Ceiling (also keeps the sun out).
    this.box(-W / 2 - 0.3, -0.4, W / 2 + 0.3, D + 0.3, H, H + 0.3, this.mat(o.ceiling || 0xf4f4f2, { roughness: 0.9 }), null, true);
    const panel = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff8ee, emissiveIntensity: 0.9 });
    this.panelMat = panel;
    for (let x = -W / 2 + 3; o.panels !== false && x < W / 2 - 1; x += 5) {
      for (let z = 3; z < D - 1; z += 5) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), panel);
        p.rotation.x = Math.PI / 2;
        p.position.set(x, H - 0.01, z);
        this.group.add(p);
      }
    }
    // Front: plinth, glass, transom; the door in the middle.
    const frame = this.mat(o.frame || 0x2b2b2b, { metalness: 0.5, roughness: 0.4 });
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfd8e6, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.18, depthWrite: false });
    this.box(-W / 2 - 0.3, -0.3, W / 2 + 0.3, 0, 0, 0.5, frame);
    this.box(-W / 2 - 0.3, -0.3, W / 2 + 0.3, 0, 3.1, H, frame);
    for (let x = -W / 2; x <= W / 2; x += W / 6) this.box(x - 0.06, -0.3, x + 0.06, 0, 0.5, 3.1, frame);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(W, 2.6), glass);
    gl.position.set(0, 1.8, -0.12);
    this.group.add(gl);
    // The street outside (painted).
    const street = new THREE.Mesh(new THREE.PlaneGeometry(W + 30, 9), new THREE.MeshBasicMaterial({ map: this.sys.streetTex, fog: false }));
    street.position.set(0, 2.6, -6);
    this.group.add(street);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 30, 6), new THREE.MeshBasicMaterial({ color: 0x9a948a }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.02, -3.2);
    this.group.add(ground);
    // Door mat and exit.
    this.box(-1, 0, 1, 1.2, 0, 0.02, this.mat(0x333333, { roughness: 1 }), null, false);
    this.act({ x: 0, z: 0.7, r: 1.4, label: () => 'Sortir', act: (sys) => sys.leave() });
    // Brand sign inside, above the door.
    if (o.signInside !== false) this.plane(0, 3.55, 0.02, 3.6, 0.68, 0, new THREE.MeshStandardMaterial({ map: signTexture(this.def.brand), emissive: 0xffffff, emissiveMap: signTexture(this.def.brand), emissiveIntensity: 0.4 }));
  }
}

// ---- Shared decor: what every shop has once the fit-out is done -----------
const POSTERS = {
  mcdo: [['Venez comme vous êtes', 'Menus Best Of'], ['McFlurry', 'Nouveau parfum'], ['Happy Meal', 'Un jouet offert'], ['McCafé', 'Le matin aussi']],
  starbucks: [['Cold Brew', 'Infusé pendant 20 h'], ['Pumpkin Spice', 'C’est la saison'], ['Ethiopia', 'Notes florales'], ['Rewards', 'Une boisson offerte']],
  fnac: [['Rentrée littéraire', 'Nos coups de cœur'], ['Son & Image', '-20 % sur les casques'], ['Jeux vidéo', 'Précommandez'], ['Billetterie', 'Concerts à Lyon']],
  hm: [['Collection Hiver', 'Nouveautés'], ['Denim', 'à partir de 19,99 €'], ['Basics', '3 pour 2'], ['Conscious', 'Coton recyclé']],
  monoprix: [['Fait maison', 'Rayon frais'], ['Bio', 'Les essentiels'], ['Fromages', 'De nos régions'], ['Livraison', 'En 2 heures']],
  tourisme: [['Fourvière', 'Visites guidées'], ['Fête des Lumières', 'Le 8 décembre'], ['Traboules', 'Le Vieux Lyon secret'], ['Les Bouchons', 'Saveurs lyonnaises']],
};

function exitSignTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = '#0a8f3c'; x.fillRect(0, 0, 256, 96);
  x.strokeStyle = '#fff'; x.lineWidth = 7; x.lineCap = 'round';
  // Running figure.
  x.beginPath(); x.arc(48, 22, 8, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
  x.beginPath(); x.moveTo(44, 34); x.lineTo(38, 58); x.lineTo(24, 78); x.moveTo(38, 58); x.lineTo(56, 70); x.lineTo(54, 86);
  x.moveTo(44, 36); x.lineTo(60, 48); x.moveTo(44, 36); x.lineTo(28, 44); x.stroke();
  x.fillStyle = '#fff'; x.font = 'bold 44px Helvetica, Arial, sans-serif'; x.textBaseline = 'middle';
  x.fillText('SORTIE', 82, 52);
  return tex(c);
}

function clockTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#fafafa'; x.beginPath(); x.arc(64, 64, 62, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#222'; x.lineWidth = 5; x.stroke();
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    x.lineWidth = k % 3 ? 2 : 4;
    x.beginPath(); x.moveTo(64 + Math.sin(a) * 50, 64 - Math.cos(a) * 50); x.lineTo(64 + Math.sin(a) * 58, 64 - Math.cos(a) * 58); x.stroke();
  }
  x.lineWidth = 5; x.beginPath(); x.moveTo(64, 64); x.lineTo(64 + Math.sin(4.9) * 30, 64 - Math.cos(4.9) * 30); x.stroke();
  x.lineWidth = 3; x.beginPath(); x.moveTo(64, 64); x.lineTo(64 + Math.sin(3.1) * 46, 64 - Math.cos(3.1) * 46); x.stroke();
  return tex(c);
}

function grilleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#d8d8d8'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#6b6b6b';
  for (let k = 6; k < 60; k += 6) x.fillRect(6, k, 52, 3);
  return tex(c);
}

let DECOR = null;
function decorKit() {
  if (DECOR) return DECOR;
  const exitTex = exitSignTexture();
  DECOR = {
    exit: new THREE.MeshStandardMaterial({ map: exitTex, emissive: 0xffffff, emissiveMap: exitTex, emissiveIntensity: 0.8 }),
    clock: new THREE.MeshStandardMaterial({ map: clockTexture(), roughness: 0.4 }),
    grille: new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.6, metalness: 0.3 }),
    dome: new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.08, metalness: 0.4 }),
    domeGeo: new THREE.SphereGeometry(0.1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    potGeo: new THREE.CylinderGeometry(0.28, 0.2, 0.55, 18),
    leafGeo: (() => {
      // A bushy indoor plant: leaf cards around a short stem.
      const parts = [], q = new THREE.Quaternion(), e = new THREE.Euler();
      for (let k = 0; k < 14; k++) {
        const g = new THREE.PlaneGeometry(0.62, 0.62);
        e.set(Math.random() * Math.PI, (k / 14) * Math.PI * 2, Math.random() * 0.8);
        g.applyQuaternion(q.setFromEuler(e));
        const a = (k / 14) * Math.PI * 2, r = 0.12 + Math.random() * 0.12;
        g.translate(Math.cos(a) * r, 0.95 + Math.random() * 0.55, Math.sin(a) * r);
        parts.push(g);
      }
      const g = new THREE.BufferGeometry();
      const pos = [], nor = [], uv = [];
      for (const p of parts) {
        const ng = p.toNonIndexed();
        pos.push(...ng.attributes.position.array);
        uv.push(...ng.attributes.uv.array);
        for (let i = 0; i < ng.attributes.position.count; i++) {
          const x = ng.attributes.position.getX(i), y = ng.attributes.position.getY(i) - 1.1, z = ng.attributes.position.getZ(i);
          const l = Math.hypot(x, y * 0.6 + 0.3, z) || 1;
          nor.push(x / l, (y * 0.6 + 0.3) / l, z / l);
        }
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return g;
    })(),
  };
  return DECOR;
}

RoomBuilder.prototype.dress = function dress() {
  const { W, D, H } = this;
  const K = decorKit();
  const id = this.def.brand;
  const cell = (x, z) => this.grid.type(this.ox + x, this.oz + z);
  const free = (x, z, r = 0.4) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => cell(x + dx, z + dz) === T.OPEN);
  const wallClear = (side, z) => cell(side * (W / 2 - 0.25), z) !== T.BUILD;
  // Skirting boards.
  const skirt = this.mat(0x3b3b3b, { roughness: 0.6 });
  this.box(-W / 2, 0.3, -W / 2 + 0.025, D, 0, 0.1, skirt, null, false);
  this.box(W / 2 - 0.025, 0.3, W / 2, D, 0, 0.1, skirt, null, false);
  this.box(-W / 2, D - 0.025, W / 2, D, 0, 0.1, skirt, null, false);
  // Brand posters, high on the side walls.
  const posters = this.def.posters || POSTERS[id] || [];
  const color = (BRANDS[id] && BRANDS[id].color) || '#444';
  let pi = 0;
  for (const side of [-1, 1]) {
    for (const f of [0.34, 0.66]) {
      const z = D * f;
      if (!wallClear(side, z) || pi >= posters.length) continue;
      const [title, sub] = posters[pi++];
      const x = side * (W / 2 - 0.03);
      this.box(x - side * 0.03, z - 0.42, x, z + 0.42, H - 1.95, H - 0.75, this.mat(0x1c1c1c, { roughness: 0.4 }), null, false);
      const pt = posterTexture(title, sub, color);
      this.plane(x - side * 0.035, H - 1.35, z, 0.78, 1.08, -side * Math.PI / 2, new THREE.MeshStandardMaterial({ map: pt, roughness: 0.35, emissive: 0xffffff, emissiveMap: pt, emissiveIntensity: 0.12 }));
    }
  }
  // Clock on the left wall near the door.
  if (wallClear(-1, 1.6)) {
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.24, 32), K.clock);
    c.position.set(-W / 2 + 0.04, H - 1.1, 1.6);
    c.rotation.y = Math.PI / 2;
    this.group.add(c);
    this.cyl(-W / 2 + 0.02, 1.6, 0.26, H - 1.1 - 0.02, H - 1.1 + 0.02, this.mat(0x222222)).rotation.z = Math.PI / 2;
  }
  // Exit sign over the door, on the transom (not at home).
  const home = !!this.def.home;
  if (!home) this.plane(W / 2 - 3, 3.38, 0.03, 0.66, 0.25, 0, K.exit);
  // Security cameras in three corners (they can be shot out), and air vents.
  for (const [x, z] of home ? [] : [[-W / 2 + 0.6, D - 0.6], [W / 2 - 0.6, D - 0.6], [W / 2 - 0.6, 0.9]]) {
    this.cyl(x, z, 0.13, H - 0.04, H, this.mat(0xeeeeee), null, 20);
    const d = new THREE.Mesh(K.domeGeo, K.dome);
    d.position.set(x, H - 0.04, z);
    this.group.add(d);
    this.cameras.push({ mesh: d, x, y: H - 0.1, z, alive: true });
  }
  for (const [x, z] of home ? [] : [[-W / 4, D * 0.5], [W / 4, D * 0.5], [0, D * 0.8]]) {
    const v = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), K.grille);
    v.rotation.x = Math.PI / 2;
    v.position.set(x, H - 0.012, z);
    this.group.add(v);
  }
  // The shop window stops thrown things.
  this.statics.push({ x0: -W / 2 - 0.3, z0: -0.4, x1: W / 2 + 0.3, z1: 0, y0: 0, y1: H });
  // Light switch by the door: lights off, the staff see much less.
  this.plane(-W / 2 + 0.02, 1.25, 0.9, 0.09, 0.13, Math.PI / 2, this.mat(0xf5f5f5, { roughness: 0.4 }));
  this.act({ x: -W / 2 + 0.6, z: 0.9, r: 0.9, label: () => (this.lightsOff ? 'Rallumer la lumière' : 'Éteindre la lumière'), act: (sys) => sys.setLights(this.lightsOff) });
  // Read the posters, look at the clock.
  pi = 0;
  for (const side of [-1, 1]) {
    for (const f of [0.34, 0.66]) {
      const z = D * f;
      if (!wallClear(side, z) || pi >= posters.length) continue;
      const [title, sub] = posters[pi++];
      if (free(side * (W / 2 - 0.9), z, 0.2)) this.act({ x: side * (W / 2 - 0.9), z, r: 1.0, label: 'Lire l’affiche', act: (sys) => sys.game.hud.toast(`Affiche : « ${title} » — ${sub}.`) });
    }
  }
  if (wallClear(-1, 1.6)) this.act({ x: -W / 2 + 0.8, z: 1.7, r: 0.8, label: 'Regarder l’heure', act: (sys) => {
    const t = sys.game.sky.time;
    const h = Math.floor(t), m = Math.floor((t - h) * 60);
    sys.game.hud.toast(`L’horloge indique ${h} h ${String(m).padStart(2, '0')}.`);
  } });
  // Fire extinguisher on a free stretch of wall: spray it, throw it, shoot it.
  for (const [side, z] of this.def.noKit ? [] : [[-1, 2.4], [1, 2.4], [-1, D * 0.5], [1, D * 0.5]]) {
    if (!free(side * (W / 2 - 0.45), z, 0.25)) continue;
    const x = side * (W / 2 - 0.12);
    this.box(x - 0.03, z - 0.06, x + 0.03, z + 0.06, 0.72, 0.8, this.mat(0x222222), null, false);
    this.plane(side * (W / 2 - 0.02), 1.15, z, 0.22, 0.22, -side * Math.PI / 2, this.mat(0xd32f2f, { emissive: 0x330000 }));
    this.prop(extinguisher(this), { half: [0.09, 0.3, 0.09], mass: 4, name: 'l’extincteur', color: 0xc62828, data: { hp: 18 },
      use: { label: 'Vider l’extincteur', cond: (ps, p) => !p.data.empty, act: (sys, p) => sprayExtinguisher(sys, p) },
      onBreak: (ps, p, wp) => extinguisherBurst(ps.game, wp) }).obj.position.set(x, 0.6, z);
    break;
  }
  // Potted plants in the free corners (heavy, but they fall over).
  const kit = treeKit();
  let plants = 0;
  for (const [x, z] of [[-W / 2 + 0.7, 1.0], [W / 2 - 0.7, 1.0], ...(home ? [] : [[-W / 2 + 0.7, D - 0.8], [W / 2 - 0.7, D - 0.8]])]) {
    if (plants >= 3 || !free(x, z, 0.45)) continue;
    plants++;
    const g = new THREE.Group();
    const pot = new THREE.Mesh(K.potGeo, this.mat(0x2e2e2e, { roughness: 0.5 }));
    pot.position.y = 0.275 - 0.8;
    g.add(pot);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 16), this.mat(0x3e2b1e, { roughness: 1 }));
    soil.position.y = 0.52 - 0.8;
    g.add(soil);
    const leaves = new THREE.Mesh(K.leafGeo, kit.foliageMat);
    leaves.position.y = -0.2 - 0.8;
    leaves.rotation.y = x + z;
    g.add(leaves);
    g.position.set(x, 0.8, z);
    this.prop(g, { half: [0.3, 0.8, 0.3], mass: 8, name: 'la plante', color: 0x4e7d2f,
      use: { label: 'Fouiller le pot de fleurs', cond: (ps, p) => !p.data.searched, act: (sys, p) => {
        p.data.searched = true;
        if (rand() < 0.35) { const e = rand.int(2, 12); sys.game.addMoney(e); sys.game.audio.cash(); sys.game.hud.toast(`Quelqu’un avait caché ${e} € dans le pot !`); }
        else sys.game.hud.toast('Juste de la terre… et un vieux mégot.');
      } } });
  }
  // Bins: search them, kick them over.
  let bins = 0;
  for (const [x, z] of this.def.noKit ? [] : [[-W / 2 + 0.45, 3.2], [W / 2 - 0.45, 3.2], [-W / 2 + 0.45, D * 0.45], [W / 2 - 0.45, D * 0.45], [-W / 2 + 0.45, D * 0.7]]) {
    if (bins >= 2 || !free(x, z, 0.35)) continue;
    bins++;
    this.prop(trashBin(this), { half: [0.21, 0.33, 0.21], mass: 3, name: 'la poubelle', color: 0x37474f,
      use: { label: 'Fouiller la poubelle', cond: (ps, p) => !p.data.searched, act: (sys, p) => searchBin(sys, p) },
      onWake: (ps, p) => { if (!p.data.spilled && p.vel.length() > 2.5) spillBin(ps, this, p); } }).obj.position.set(x, 0.33, z);
  }
};

// ---- Loose decor pieces ----------------------------------------------------
function extinguisher(B) {
  const g = new THREE.Group();
  const red = B.mat(0xc62828, { roughness: 0.3, metalness: 0.2 }), black = B.mat(0x1a1a1a, { roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.46, 18), red);
  body.position.y = -0.04;
  g.add(body);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.08, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), red);
  top.position.y = 0.19;
  g.add(top);
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.08, 10), black);
  valve.position.y = 0.27;
  g.add(valve);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.015, 0.12), black);
  handle.position.set(0, 0.29, 0.04);
  g.add(handle);
  const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6), black);
  hose.position.set(0.075, 0.08, 0.02);
  hose.rotation.z = 0.15;
  g.add(hose);
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.081, 0.081, 0.12, 18, 1, true), B.mat(0xf2f2f2));
  label.position.y = -0.02;
  g.add(label);
  return g;
}

function trashBin(B) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.18, 0.62, 20, 1, true), B.mat(0x37474f, { roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide }));
  body.position.y = -0.02;
  g.add(body);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.18, 20), B.mat(0x263238));
  bottom.rotation.x = -Math.PI / 2;
  bottom.position.y = -0.32;
  g.add(bottom);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.015, 6, 24), B.mat(0x263238, { metalness: 0.5, roughness: 0.3 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.29;
  g.add(rim);
  const bag = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), B.mat(0x1a1a1a, { roughness: 0.3 }));
  bag.position.y = 0.22;
  bag.scale.y = 0.35;
  g.add(bag);
  return g;
}

const PAPER_GEO = new THREE.IcosahedronGeometry(0.05, 0);
function spillBin(ps, B, bin) {
  bin.data.spilled = true;
  const pos = bin.obj.position;
  const junk = [[0xf2f2f2, 'un papier froissé'], [0xda291c, 'un gobelet vide'], [0xd8c8a8, 'un sachet'], [0xf2f2f2, 'un papier froissé'], [0x8d6e63, 'un trognon']];
  for (const [c, name] of junk) {
    const m = new THREE.Mesh(PAPER_GEO, B.mat(c, { roughness: 0.9 }));
    m.position.set(pos.x + rand.range(-0.1, 0.1), pos.y + 0.2, pos.z + rand.range(-0.1, 0.1));
    m.scale.set(rand.range(0.8, 1.4), rand.range(0.6, 1), rand.range(0.8, 1.4));
    const p = B.prop(m, { half: [0.05, 0.04, 0.05], mass: 0.1, name, color: c });
    ps.wake(p, bin.vel.x * 0.8 + rand.range(-1, 1), 1 + rand(), bin.vel.z * 0.8 + rand.range(-1, 1), 6);
  }
}

function searchBin(sys, p) {
  const g = sys.game;
  p.data.searched = true;
  sys.doAction('Vous fouillez la poubelle…', 1.8, () => {
    const r = rand();
    if (r < 0.3) { const e = rand.int(1, 9); g.addMoney(e); g.audio.cash(); g.hud.toast(`Des pièces au fond : +${e} €.`); }
    else if (r < 0.5) { sys.flags.receipt = true; g.hud.toast('Un ticket de caisse froissé… avec le code des toilettes !'); }
    else if (r < 0.7) sys.heal(4, 'Des frites encore tièdes. Pas très classe, mais +4 santé.');
    else if (r < 0.85) g.hud.toast('Un rat vous saute dessus et file sous le comptoir !');
    else g.hud.toast('Rien qu’un vieux chewing-gum collé.');
  }, { anim: 'crouch' });
}

function sprayExtinguisher(sys, p) {
  const g = sys.game, pl = g.player, B = sys.current.B;
  p.data.empty = true;
  g.audio.noiseBurst(2.6, 4000, 0.25, 0.4, 'highpass');
  sys.doAction('Pschhhhhh !', 2.6, () => g.hud.toast('L’extincteur est vide. Tout le monde tousse.'), {
    anim: 'aim',
    tick: (dt) => {
      if (rand() > dt * 30) return;
      const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
      const s = rand.range(0.6, 3.2);
      g.effects.tyreSmoke(new THREE.Vector3(pl.x + fx * s + rand.range(-0.3, 0.3), 0.6 + rand() * 0.8, pl.z + fz * s + rand.range(-0.3, 0.3)));
      for (const n of sys.npcs) {
        if (n.ped.dead || n.role === 'cop') continue;
        const dx = n.ped.x - pl.x, dz = n.ped.z - pl.z, d = Math.hypot(dx, dz);
        if (d < 4 && (dx * fx + dz * fz) / (d || 1) > 0.6 && n.state !== 'flee' && n.state !== 'cower') {
          if (n.role === 'customer') { n.state = 'flee'; n.ped.state = 'flee'; } else n.state = 'cower';
        }
      }
    },
  });
  p.obj.visible = true;
  void B;
}

function extinguisherBurst(g, wp) {
  g.audio.explosion();
  for (let k = 0; k < 18; k++) g.effects.tyreSmoke(new THREE.Vector3(wp.x + rand.range(-1.5, 1.5), 0.3 + rand() * 1.8, wp.z + rand.range(-1.5, 1.5)));
  g.hud.toast('L’extincteur explose dans un nuage blanc !');
  if (g.interiors.current) g.interiors.alarm(2, 'explosion');
}

// ---- The system -----------------------------------------------------------
export class InteriorSystem {
  constructor(game) {
    this.game = game;
    this.shops = [];
    this.current = null;
    this.streetTex = streetViewTexture();
    this.lightPool = [];
    for (let i = 0; i < 3; i++) {
      // (always in the scene and visible, unlit outdoors: a light that
      // shows or hides makes every material recompile its shaders)
      const l = new THREE.PointLight(0xffffff, 0, 30, 1.2);
      l.position.set(0, -50, 0);
      game.scene.add(l);
      this.lightPool.push(l);
    }
    this.action = null; // timed action in progress
    this.meter = null; // timing mini-game in progress
    this.flags = { receipt: false, uniform: false, washed: true, cityCard: false };
    this.stolen = [];
    this.orders = [];
    const world = game.world;
    // Brand shops, then the places of the story (one door each).
    this.lieux = new Set(); // POIs whose shop is now inside
    const own = [...INTERIORS, FNAC, ...VOISINS, ...LIEUX, ...LIEUX_VILLE, FABRIQUE];
    this.ownCount = own.length;
    this.ownFronts = []; // brand shops on the real walls of the slice, built in 3D (realShops.js)
    // Where they will stand, for the real shops round Bellecour to make room
    // (bellecourFronts.js).
    world.storySpots = own.map((d) => {
      const at = d.street?.x != null ? d.street : world.pois[d.street?.poi];
      return at && { x: at.x, z: at.z, w: d.street.width || 9 };
    }).filter(Boolean);
    own.forEach((def, i) => {
      const B = new RoomBuilder(this, def, i);
      def.build(B, this);
      B.dress();
      game.scene.add(B.group);
      const door = this.placeDoor(def);
      if (!door) return;
      this.shops.push({ def, B, door, index: i });
      if (def.street.poi) {
        // The place's marker, name sign, map label and missions move to its door.
        const poi = world.pois[def.street.poi];
        this.lieux.add(def.street.poi);
        Object.assign(poi, { x: door.x, z: door.z, nx: door.nx, nz: door.nz });
        this.moveSign(def.street.poi, def.street.facade === 'door' ? 4.6 : 5.05);
      }
    });
  }

  // The rest, after the shops of the game (Game.init, the loading bar's
  // steps between its long stretches).
  async buildStreets(progress) {
    const game = this.game, world = game.world, nOwn = this.ownCount;
    await progress.step('vitrines');
    // The real shops of the République, except where a shop of the game
    // already has its door (they stand on the same walls).
    world.realShops = await buildRealShops(world, this.shops.map((s) => s.door), this.ownFronts, (id) => progress.step(id));
    await progress.step('appartements');
    // Ordinary buildings: many street doors share a few interiors.
    const rooms = [...GENERIC, ...QUARTIER, ...APPARTS].map((def, k) => {
      const B = new RoomBuilder(this, def, nOwn + k);
      def.build(B, this);
      B.dress();
      game.scene.add(B.group);
      return { def, B, index: nOwn + k };
    });
    this.placeGenericDoors(rooms);
    // The real night clubs (nightlife.js): one room for them all, a door on
    // each one's real front.
    const club = new RoomBuilder(this, CLUB, nOwn + rooms.length);
    CLUB.build(club, this);
    club.dress();
    game.scene.add(club.group);
    this.placeClubs({ def: CLUB, B: club, index: nOwn + rooms.length });
    // The real bank branches (bankDefs.js): one room, a door on each one's
    // real front, open at its real hours; the strongroom at the back.
    const bankRoom = new RoomBuilder(this, BANK, nOwn + rooms.length + 1);
    BANK.build(bankRoom, this);
    bankRoom.dress();
    game.scene.add(bankRoom.group);
    this.placeBanks({ def: BANK, B: bankRoom, index: nOwn + rooms.length + 1 });
    // The real jewellers and watchmakers (jewelDefs.js): one room, a door
    // on each one's real front, open at its real hours.
    const jewelRoom = new RoomBuilder(this, JEWEL, nOwn + rooms.length + 2);
    JEWEL.build(jewelRoom, this);
    jewelRoom.dress();
    game.scene.add(jewelRoom.group);
    this.placeJewellers({ def: JEWEL, B: jewelRoom, index: nOwn + rooms.length + 2 });
    // The real clothes and shoe shops (clothesDefs.js, wardrobe.js): one
    // room, a door on each men's or mixed shop's real front, its real hours.
    const clothesRoom = new RoomBuilder(this, CLOTHES, nOwn + rooms.length + 3);
    CLOTHES.build(clothesRoom, this);
    clothesRoom.dress();
    game.scene.add(clothesRoom.group);
    this.placeClothes({ def: CLOTHES, B: clothesRoom, index: nOwn + rooms.length + 3 });
    // The flat burgled at night behind any building's door (burglary.js):
    // one room, no door of its own.
    const burgleRoom = new RoomBuilder(this, BURGLE, nOwn + rooms.length + 4);
    BURGLE.build(burgleRoom, this);
    burgleRoom.dress();
    game.scene.add(burgleRoom.group);
    this.burgleRoom = { def: BURGLE, B: burgleRoom, index: nOwn + rooms.length + 4 };
    // (the clothes shops, hundreds: no dot on the maps, a ring at the door)
    world.shopDoors = this.shops.filter((s) => !s.def.home && !s.clothes).map((s) => ({ id: s.def.id, x: s.door.x, z: s.door.z, brand: s.def.brand }));
    // The doors are placed: let the city's triangles cut for the rays go
    // (built again if a ray is ever wanted later).
    this.facadeMeshes = this.facadeCache = this.facadeTris = null;
  }

  // Street doors of apartment buildings, bouchons and neighbourhood shops
  // (bakeries, pharmacies, bar-tabacs, gyms), on plain facades around
  // Bellecour (away from the brand shops, traboules and the metro).
  // The walls with their real ground floor (the République slice and
  // Bellecour, realShops.js) take no painted front: there a flat opens by a
  // building's own door, with its real number, and the neighbourhood shops
  // go to the other streets.
  placeGenericDoors(rooms) {
    const g = this.game.grid, world = this.game.world, rng = makeRng(8137);
    const bc = world.bellecourCenter;
    const taken = [...this.shops.map((s) => s.door), ...(world.traboules || []).flatMap((t) => [t.a, t.b]), ...(world.metroStations || []).flatMap((st) => st.entrances)];
    const realWalls = world.reliefWalls().filter((w) => w.info?.glb);
    // (bucketed by 16 m cells: the whole city's walls, thousands of tries)
    const C = 16, wallCells = new Map();
    for (const w of realWalls) {
      let s0 = Infinity, s1 = -Infinity;
      for (const sg of w.segs) { s0 = Math.min(s0, sg.s0); s1 = Math.max(s1, sg.s1); }
      const xs = [w.x0 + w.nz * s0, w.x0 + w.nz * s1], zs = [w.z0 - w.nx * s0, w.z0 - w.nx * s1];
      for (let i = Math.floor((Math.min(...xs) - 3) / C); i <= Math.floor((Math.max(...xs) + 3) / C); i++) {
        for (let j = Math.floor((Math.min(...zs) - 3) / C); j <= Math.floor((Math.max(...zs) + 3) / C); j++) {
          const k = i * 65536 + j;
          if (!wallCells.has(k)) wallCells.set(k, []);
          wallCells.get(k).push(w);
        }
      }
    }
    const onRealWall = (x, z, nx, nz) => (wallCells.get(Math.floor(x / C) * 65536 + Math.floor(z / C)) || []).some((w) => {
      if (w.nx * nx + w.nz * nz < 0.99) return false;
      const d = (x - w.x0) * w.nx + (z - w.z0) * w.nz;
      if (d < -0.5 || d > 2.6) return false;
      const s = (x - w.x0) * w.nz - (z - w.z0) * w.nx;
      return w.segs.some((sg) => s > sg.s0 - 0.5 && s < sg.s1 + 0.5);
    });
    const freeDoors = (world.entranceDoors || []).filter((d) => d.num && !taken.some((t) => dist(t.x, t.z, d.x, d.z) < 6));
    const byId = Object.fromEntries(rooms.map((r) => [r.def.id, r]));
    const doorTex = [];
    const ringMat = {};
    let bouchons = 0;
    const counts = { boulange: 0, pharmacie: 0, tabac: 0, fitness: 0 };
    const caps = { boulange: 8, pharmacie: 5, tabac: 7, fitness: 4 };
    const fronts = {};
    const base = this.shops.length;
    for (let tries = 0; tries < 20000 && this.shops.length < base + 70; tries++) {
      const a = rng() * Math.PI * 2, r = 20 + Math.sqrt(rng()) * 430;
      const ix = g.ix(bc.x + Math.cos(a) * r), iz = g.iz(bc.z + Math.sin(a) * r);
      if (g.typeI(ix, iz) !== T.OPEN) continue;
      // Not in a courtyard shut in by its block: the player comes out here.
      if (g.reach && g.reach[iz * g.w + ix] !== 1) continue;
      const db = g.distBuild[iz * g.w + ix];
      if (db < 1 || db > 1.5) continue;
      let nx = 0, nz = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (g.typeI(ix - dx, iz - dz) === T.BUILD) { nx = dx; nz = dz; break; }
      if (!nx && !nz) continue;
      // A straight facade at least 5 m wide, a pavement in front, no road right there.
      let ok = true;
      for (let k = -2; k <= 2 && ok; k++) {
        if (g.typeI(ix - nx + nz * k, iz - nz - nx * k) !== T.BUILD || g.typeI(ix - nx * 3 + nz * k, iz - nz * 3 - nx * k) !== T.BUILD) ok = false;
        if (Grid.blocks(g.typeI(ix + nz * k, iz - nx * k)) && Math.abs(k) <= 1) ok = false;
      }
      if (!ok || g.typeI(ix + nx, iz + nz) === T.ROAD || Grid.blocks(g.typeI(ix + nx, iz + nz)) || Grid.blocks(g.typeI(ix + nx * 2, iz + nz * 2))) continue;
      const x = g.cx(ix), z = g.cz(iz);
      if (taken.some((d) => dist(d.x, d.z, x, z) < 24)) continue;
      // Not in front of a real shop of the République (realShops.js).
      if ((world.realFronts || []).some((f) => Math.abs((x - f.x) * f.nz - (z - f.z) * f.nx) < f.w / 2 + 2 && Math.abs((x - f.x) * f.nx + (z - f.z) * f.nz) < 3)) continue;
      const roll = rng();
      const ap = rng();
      let kind = ap < 0.28 ? 'appart1' : ap < 0.46 ? 'appart2' : ap < 0.64 ? 'loft' : ap < 0.82 ? 'haussmann' : 'studio';
      if (roll < 0.17 && bouchons < 12) kind = 'bouchon';
      else if (roll < 0.29 && counts.boulange < caps.boulange) kind = 'boulange';
      else if (roll < 0.36 && counts.pharmacie < caps.pharmacie) kind = 'pharmacie';
      else if (roll < 0.46 && counts.tabac < caps.tabac) kind = 'tabac';
      else if (roll < 0.52 && counts.fitness < caps.fitness) kind = 'fitness';
      const room = byId[kind];
      let house = null;
      if (onRealWall(x, z, nx, nz)) {
        if (kind === 'bouchon' || counts[kind] !== undefined) continue;
        let best = 9;
        for (const d of freeDoors) {
          const dd = dist(d.x, d.z, x, z);
          if (dd < best && d.nx * nx + d.nz * nz > 0.99) { best = dd; house = d; }
        }
        if (!house) continue;
        if (!this.exitOk(house.x + nx * 3, house.z + nz * 3)) continue; // (its way out, see leave)
        freeDoors.splice(freeDoors.indexOf(house), 1);
        const door = { x: house.x + nx * 1.6, z: house.z + nz * 1.6, nx, nz, label: `Immeuble, n° ${house.num}`, generic: true };
        if (taken.some((d) => dist(d.x, d.z, door.x, door.z) < 24)) continue;
        door.ring = this.genericRing(room, ringMat, door);
        taken.push(door);
        this.shops.push({ def: room.def, B: room.B, door, index: room.index });
        continue;
      }
      if (!this.exitOk(x + nx * 1.8, z + nz * 1.8)) continue; // (its way out, see leave)
      // Facade dressing: carriage door or bistro front.
      const wallD = Math.max(0.3, g.rayDistance(x, z, -nx, -nz, 4, 0.05, (t) => t === T.BUILD) + 0.03);
      const fx = x - nx * (wallD - 0.05), fz = z - nz * (wallD - 0.05);
      const face = (mesh, y) => { mesh.position.set(fx, y, fz); mesh.lookAt(fx + nx, y, fz + nz); this.game.scene.add(mesh); return mesh; };
      let label;
      if (kind === 'bouchon') {
        label = BOUCHON_NAMES[bouchons++ % BOUCHON_NAMES.length];
        const mat = new THREE.MeshStandardMaterial({ ...bistroFront(), roughness: 0.35, emissive: 0xffffff, emissiveIntensity: 0.1 });
        mat.userData.nightK = 1.0;
        world.nightMaterials.push(mat);
        face(new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.3), mat), 1.65);
        const sm = new THREE.MeshStandardMaterial({ map: makeSignTexture(label, '#6d0f0f', '#ffe9a8', 512, 96, 'bold 50px Georgia, serif'), emissive: 0xffffff, emissiveIntensity: 0.15 });
        sm.emissiveMap = sm.map; sm.userData.nightK = 0.7;
        world.nightMaterials.push(sm);
        const sign = face(new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.85), sm), 3.85);
        sign.position.x += nx * 0.04; sign.position.z += nz * 0.04;
      } else if (counts[kind] !== undefined) {
        label = QUARTIER_NAMES[kind][counts[kind]++ % QUARTIER_NAMES[kind].length];
        if (!fronts[kind]) {
          const sf = shopfrontTexture(kind, kind.length * 11);
          fronts[kind] = new THREE.MeshStandardMaterial({ map: sf.map, emissiveMap: sf.emissive, emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.3 });
          fronts[kind].userData.nightK = 0.6;
          world.nightMaterials.push(fronts[kind]);
        }
        face(new THREE.Mesh(new THREE.PlaneGeometry(5.4, 3.9), fronts[kind]), 1.95);
        const b = BRANDS[kind];
        const sm = new THREE.MeshStandardMaterial({ map: makeSignTexture(label, b.signBg, b.signFg, 512, 96, b.signFont), emissive: 0xffffff, emissiveIntensity: 0.15 });
        sm.emissiveMap = sm.map; sm.userData.nightK = 0.7;
        world.nightMaterials.push(sm);
        const sign = face(new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.75), sm), 4.35);
        sign.position.x += nx * 0.04; sign.position.z += nz * 0.04;
        this.facadeExtras(kind, fx, fz, nx, nz);
      } else {
        const v = Math.floor(rng() * 6);
        if (!doorTex[v]) doorTex[v] = new THREE.MeshStandardMaterial({ map: carriageDoor(v), roughness: 0.6 });
        face(new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.6), doorTex[v]), 1.8);
        label = `Immeuble, n° ${2 + Math.floor(rng() * 60)}`;
      }
      const door = { x: x + nx * 0.4, z: z + nz * 0.4, nx, nz, label, generic: true };
      door.ring = this.genericRing(room, ringMat, door);
      taken.push(door);
      this.shops.push({ def: room.def, B: room.B, door, index: room.index });
    }
  }

  // A door on the front of each real night club of the city (OSM, the
  // fronts of realShops.js), on to the club room; its hours, its bouncer and
  // its queue are nightlife.js's.
  placeClubs(room) {
    const g = this.game.grid, world = this.game.world, list = [];
    const ringMat = {};
    for (const f of world.realFronts || []) {
      if (f.kind !== 'nightclub') continue;
      const tx = f.nz, tz = -f.nx, e = Math.max(-f.w / 2 + 0.7, Math.min(f.w / 2 - 0.7, f.door || 0));
      const wx = f.x + tx * e, wz = f.z + tz * e;
      const door = { x: wx + f.nx * 1.3, z: wz + f.nz * 1.3, nx: f.nx, nz: f.nz, label: f.name, generic: true, club: true };
      // Out on the street (leave() sets him down 1.4 m out), clear of the
      // other doors.
      if (!this.exitOk(door.x + f.nx * 1.4, door.z + f.nz * 1.4)) continue;
      if (this.shops.some((s) => dist(s.door.x, s.door.z, door.x, door.z) < 4)) continue;
      door.ring = this.genericRing(room, ringMat, door);
      if (world.furniture) world.furniture.clearAround(door.x + f.nx * 1.2, door.z + f.nz * 1.2, 2.2);
      const shop = { def: room.def, B: room.B, door, index: room.index, club: { name: f.name, hours: f.hours || null, wx, wz, tx, tz, nx: f.nx, nz: f.nz, open: false } };
      this.shops.push(shop);
      list.push(shop);
    }
    world.clubs = list;
    if (this.game.nightlife) this.game.nightlife.setup(list);
  }

  // A door on the front of each real bank branch of the city (OSM fronts of
  // kind bank), on to the shared branch room; its real hours keep it shut
  // at night, on Sundays and Mondays.
  placeBanks(room) {
    const g = this.game.grid, world = this.game.world, list = [];
    const ringMat = {};
    for (const f of world.realFronts || []) {
      if (f.kind !== 'bank' || f.goods !== 'bank') continue;
      const tx = f.nz, tz = -f.nx, e = Math.max(-f.w / 2 + 0.7, Math.min(f.w / 2 - 0.7, f.door || 0));
      const wx = f.x + tx * e, wz = f.z + tz * e;
      const door = { x: wx + f.nx * 1.3, z: wz + f.nz * 1.3, nx: f.nx, nz: f.nz, label: f.name, generic: true };
      // Out on the street (leave() sets him down 1.4 m out), clear of the
      // other doors.
      if (!this.exitOk(door.x + f.nx * 1.4, door.z + f.nz * 1.4)) continue;
      if (this.shops.some((s) => dist(s.door.x, s.door.z, door.x, door.z) < 4)) continue;
      door.ring = this.genericRing(room, ringMat, door);
      const shop = { def: room.def, B: room.B, door, index: room.index, bank: { name: f.name, week: parseHours(f.hours) || usualHours('bank') } };
      this.shops.push(shop);
      list.push(shop);
    }
    world.banks = list;
  }

  // A door on the front of each real jeweller and watchmaker of the city
  // (OSM fronts of kind jewelry or watches; gold buyers left out), on to the
  // shared shop room; shut outside its real hours, like the banks.
  placeJewellers(room) {
    const g = this.game.grid, world = this.game.world, list = [];
    const ringMat = {};
    for (const f of world.realFronts || []) {
      if (f.goods !== 'jewels' || !/^(jewelry|watches)/.test(f.kind || '')) continue;
      const tx = f.nz, tz = -f.nx, e = Math.max(-f.w / 2 + 0.7, Math.min(f.w / 2 - 0.7, f.door || 0));
      const wx = f.x + tx * e, wz = f.z + tz * e;
      const door = { x: wx + f.nx * 1.3, z: wz + f.nz * 1.3, nx: f.nx, nz: f.nz, label: f.name, generic: true };
      if (!this.exitOk(door.x + f.nx * 1.4, door.z + f.nz * 1.4)) continue;
      if (this.shops.some((s) => dist(s.door.x, s.door.z, door.x, door.z) < 4)) continue;
      door.ring = this.genericRing(room, ringMat, door);
      const shop = { def: room.def, B: room.B, door, index: room.index, jewel: { name: f.name, week: parseHours(f.hours) || usualHours('jewels') } };
      this.shops.push(shop);
      list.push(shop);
    }
    world.jewellers = list;
  }

  // A door on the front of each real clothes or shoe shop where a man finds
  // something to wear (wardrobe.js shopKind: chain, designer, thrift,
  // surplus, shoes, hatter), on to the shared shop room; its real hours.
  placeClothes(room) {
    const g = this.game.grid, world = this.game.world, list = [];
    const ringMat = {};
    for (const f of world.realFronts || []) {
      if (f.kind !== 'clothes' && f.kind !== 'shoes') continue;
      const kind = shopKind(f.name, f.kind);
      if (!kind) continue;
      const tx = f.nz, tz = -f.nx, e = Math.max(-f.w / 2 + 0.7, Math.min(f.w / 2 - 0.7, f.door || 0));
      const wx = f.x + tx * e, wz = f.z + tz * e;
      const door = { x: wx + f.nx * 1.3, z: wz + f.nz * 1.3, nx: f.nx, nz: f.nz, label: f.name, generic: true };
      if (!this.exitOk(door.x + f.nx * 1.4, door.z + f.nz * 1.4)) continue;
      if (this.shops.some((s) => dist(s.door.x, s.door.z, door.x, door.z) < 4)) continue;
      door.ring = this.genericRing(room, ringMat, door);
      const shop = { def: room.def, B: room.B, door, index: room.index, clothes: { name: f.name, kind, week: parseHours(f.hours) || usualHours('clothes') } };
      this.shops.push(shop);
      list.push(shop);
    }
    world.clothesShops = list;
  }

  // Once the town stands (stalls, street furniture: game.js), the clothes
  // shops whose way out is not fit ground (safeGround audit's rule: the
  // point itself, or fit ground within 3 m) lose their door: there are
  // hundreds, the street keeps its front.
  pruneClothes() {
    const grid = this.game.world.grid, world = this.game.world, T0 = [];
    // Every terrace table, pavement board and December fir tree out (they
    // come and go by the shops' hours and the season: the check must hold
    // at any time), the market's stalls kept off: a door by them goes.
    const block = (ix, iz) => { const t = grid.typeI(ix, iz); if (t === 0 || t === 5) { T0.push([ix, iz, t]); grid.set(ix, iz, 4); } };
    for (const t of (world.terraces && world.terraces.terraces) || []) for (const [ix, iz] of t.cells) block(ix, iz);
    for (const b of (world.streetBoards && world.streetBoards.boards) || []) block(grid.ix(b.x), grid.iz(b.z));
    const sap = world.illuminations && world.illuminations.sapins;
    for (const t of (sap && sap.trees) || []) block(grid.ix(t.x), grid.iz(t.z));
    const mk = this.game.market, stalls = mk && mk.places ? mk.places() : [];
    const bad = new Set();
    for (const s of world.clothesShops || []) {
      const d = s.door, x = d.x + d.nx * 1.4, z = d.z + d.nz * 1.4;
      let ok = !stalls.some((S) => Math.abs(S.x - x) < 5 && Math.abs(S.z - z) < 5);
      if (ok && !grid.standI(grid.ix(x), grid.iz(z), 1, true)) {
        const p = grid.landing(x, z);
        ok = !!p && Math.hypot(p.x - x, p.z - z) <= 2;
      }
      if (ok) continue;
      bad.add(s);
      if (d.ring) d.ring.removeFromParent();
    }
    for (let i = T0.length - 1; i >= 0; i--) grid.set(T0[i][0], T0[i][1], T0[i][2]);
    if (!bad.size) return 0;
    this.shops = this.shops.filter((s) => !bad.has(s));
    world.clothesShops = world.clothesShops.filter((s) => !bad.has(s));
    return bad.size;
  }

  // A bank's (or a jeweller's, or a clothes shop's) door: open now (its
  // real hours, the game's calendar)?
  bankOpen(shop) {
    const sky = this.game.sky, h = shop.bank || shop.jewel || shop.clothes, R = this.game.racket;
    // (the rivals are in there, the owner has called him: past closing time too)
    if (R && R.V && R.V.k === R.key(shop)) return true;
    return isOpen(h.week, sky.weekday, sky.time);
  }

  bankHelp(shop) {
    const h = shop.bank || shop.jewel || shop.clothes;
    if (this.bankOpen(shop)) return `E : entrer — ${h.name}`;
    const s = this.game.sky, w = h.week;
    const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
    for (let k = 0; k < 8; k++) {
      const d = (s.weekday + k) % 7;
      for (const [a] of w[d]) {
        if (k === 0 && a <= s.time) continue;
        const hh = Math.floor(a), mm = Math.round((a - hh) * 60);
        const at = `${hh} h${mm ? String(mm).padStart(2, '0') : ''}`;
        return `${h.name} — ${shop.bank ? 'agence fermée' : 'boutique fermée'}, ouvre ${k === 0 ? `à ${at}` : k === 1 ? `demain à ${at}` : `${DAYS[d]} à ${at}`}`;
      }
    }
    return `${h.name} — ${shop.bank ? 'agence fermée' : 'boutique fermée'}`;
  }

  // The marker ring on the pavement before a generic door (hidden until near).
  // (Flat, so drawn in one pass: three draws a see-through two-sided material
  // twice, picking its program again each time.)
  // A door's way out (x, z) joins the streets: no street bin stands on it
  // or by it (the bins give way to the doors), and it is reachable.
  exitOk(x, z) {
    const f = this.game.world.furniture;
    if (f && f.clearBinsAt) f.clearBinsAt(x, z);
    return this.game.grid.reachable(x, z);
  }

  genericRing(room, ringMat, door) {
    // (no street bin standing where its exit sets the player down, nor
    // beside it: the player is set down with a free cell all round)
    if (this.game.world.furniture) this.game.world.furniture.clearAround(door.x + door.nx * 1.4, door.z + door.nz * 1.4, 2.4, true);
    if (!ringMat[room.def.brand]) ringMat[room.def.brand] = new THREE.MeshBasicMaterial({ color: BRANDS[room.def.brand].color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, forceSinglePass: true });
    const ring = new THREE.Mesh(this.ringGeo || (this.ringGeo = new THREE.RingGeometry(0.75, 0.95, 32)), ringMat[room.def.brand]);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(door.x, 0.04, door.z);
    ring.visible = false;
    this.game.scene.add(ring);
    return ring;
  }

  // Street furniture of the neighbourhood shops: the pharmacy's green cross,
  // the bar-tabac's red "carotte", striped awnings over bakeries and bars.
  facadeExtras(kind, fx, fz, nx, nz) {
    const g = new THREE.Group();
    g.position.set(fx, 0, fz);
    g.rotation.y = Math.atan2(nx, nz); // local +z: out to the street, local x: along the facade
    const bracket = (x, y) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.62), this.signMats.bracket);
      b.position.set(x, y, 0.31);
      g.add(b);
    };
    if (kind === 'pharmacie') {
      const cross = new THREE.Group();
      for (const [w, h] of [[0.72, 0.24], [0.24, 0.72]]) cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, h, w), this.signMats.cross));
      cross.position.set(2.15, 3.75, 0.62);
      g.add(cross);
      bracket(2.15, 4.15);
    } else if (kind === 'tabac') {
      const car = new THREE.Group();
      for (const s of [1, -1]) {
        const c = new THREE.Mesh(this.signMats.coneGeo, this.signMats.carotte);
        c.position.y = s * 0.2; c.rotation.z = s > 0 ? 0 : Math.PI;
        car.add(c);
      }
      car.scale.set(1, 1, 0.45);
      car.position.set(2.15, 3.7, 0.62);
      g.add(car);
      bracket(2.15, 4.15);
    }
    if (kind === 'boulange' || kind === 'tabac') {
      const mat = kind === 'boulange' ? this.signMats.awningB : this.signMats.awningT;
      const aw = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.25), mat);
      aw.position.set(0, 2.8, 0.55);
      aw.rotation.x = -Math.PI / 2 + 0.42;
      g.add(aw);
      const val = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.22), mat);
      val.position.set(0, 2.43, 1.12);
      g.add(val);
    }
    if (kind === 'fitness') {
      const n = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.32), this.signMats.open247);
      n.position.set(1.95, 2.55, 0.05);
      g.add(n);
    }
    this.game.scene.add(g);
  }

  get signMats() {
    if (this._signMats) return this._signMats;
    const stripes = (a, b) => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const x = c.getContext('2d');
      for (let k = 0; k < 16; k++) { x.fillStyle = k % 2 ? a : b; x.fillRect(k * 16, 0, 16, 64); }
      x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(0, 56, 256, 8);
      const t = tex(c);
      t.wrapS = THREE.RepeatWrapping; t.repeat.set(2, 1);
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide });
    };
    const open = document.createElement('canvas');
    open.width = 256; open.height = 72;
    const o = open.getContext('2d');
    o.fillStyle = '#111'; o.fillRect(0, 0, 256, 72);
    o.fillStyle = '#ff6d00'; o.font = 'bold 36px Helvetica, Arial'; o.textAlign = 'center'; o.fillText('OUVERT 24/7', 128, 48);
    const ot = tex(open);
    this._signMats = {
      bracket: new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.6, roughness: 0.4 }),
      cross: new THREE.MeshStandardMaterial({ color: 0x00c853, emissive: 0x00e676, emissiveIntensity: 1.2, roughness: 0.4 }),
      carotte: new THREE.MeshStandardMaterial({ color: 0xd50000, emissive: 0xff1744, emissiveIntensity: 0.5, roughness: 0.4 }),
      coneGeo: new THREE.ConeGeometry(0.22, 0.4, 4),
      awningB: stripes('#6d4c41', '#f3e5c8'),
      awningT: stripes('#b71c1c', '#f5f5f5'),
      open247: new THREE.MeshStandardMaterial({ map: ot, emissive: 0xffffff, emissiveMap: ot, emissiveIntensity: 0.9 }),
    };
    this._signMats.carotte.userData.nightK = 1.5;
    this.game.world.nightMaterials.push(this._signMats.carotte);
    return this._signMats;
  }

  // Find the street door of a shop and dress the facade with its brand.
  placeDoor(def) {
    const g = this.game.grid, world = this.game.world;
    let p, nx, nz, label;
    if (def.street.at === 'pavilion') {
      const pv = world.bellecour.pavilion;
      p = { x: pv.x, z: pv.z }; nx = pv.nx; nz = pv.nz;
    } else {
      const fw = def.street.facade === 'door' ? 2.3 : def.street.width || 9;
      const pavement = (t, ix, iz) => {
        const db = g.distBuild[iz * g.w + ix];
        // (joined to the streets: the player comes out here, grid.computeReach)
        return t === T.OPEN && db >= 1 && db <= 1.5 && g.typeI(ix + 1, iz) !== T.ROAD && g.typeI(ix - 1, iz) !== T.ROAD && (!g.reach || g.reach[iz * g.w + ix] === 1);
      };
      // Outward normal from the building-distance gradient (the real
      // streets run every way), over a few metres to smooth the cells' steps.
      const normal = (q) => {
        const gx = g.distB(q.x + 2, q.z) - g.distB(q.x - 2, q.z);
        const gz = g.distB(q.x, q.z + 2) - g.distB(q.x, q.z - 2);
        const l = Math.hypot(gx, gz);
        return l < 1e-3 ? [0, 1] : [gx / l, gz / l];
      };
      let f = null;
      if (def.street.poi) {
        // Next to a place of the story: on its facade, slid along it by
        // `shift`, then a little further until the wall behind is flat. The
        // facade meshes do not follow the 1 m grid and have ground-floor
        // relief, so the visible wall is found with rays (facadeDistance).
        const poi = world.pois[def.street.poi];
        if (!poi) return null;
        label = poi.name;
        const [ax, az] = [poi.nx, poi.nz];
        const sh = def.street.shift || 0;
        let best = null;
        // `exact`: the door stays on the POI's own front (a real shop).
        for (const extra of def.street.exact ? [0, 1, -1] : [0, 1, -1, 2, -2, 3, -3, 4, 5, 6]) {
          const k = sh + Math.sign(sh || 1) * extra;
          if (sh && Math.abs(k) < 4.6) continue; // keep clear of the mission marker
          const q = g.findNearest(poi.x - az * k, poi.z + ax * k, pavement, 4);
          if (!q) continue;
          const [qx, qz] = normal(q);
          const fd = this.facadeDistance(q.x, q.z, qx, qz, fw / 2 - 0.15);
          if (!fd) { if (def.street.exact && !best) best = { q, qx, qz, fd: null, score: 99 }; continue; }
          const score = fd.spread + (9 - fd.hits) * 0.5;
          if (!best || score < best.score) best = { q, qx, qz, fd, score };
          if (score < 0.3) break;
        }
        if (!best) return null;
        p = best.q; nx = best.qx; nz = best.qz; f = best.fd;
      } else if (def.street.nx !== undefined) {
        // A real shop's own door (OpenStreetMap, osm_lieux.json): on its
        // front, facing its street, the ring on the pavement before it.
        const l = Math.hypot(def.street.nx, def.street.nz) || 1;
        nx = def.street.nx / l; nz = def.street.nz / l;
        p = { x: def.street.x + nx * 1.2, z: def.street.z + nz * 1.2 };
      } else {
        p = g.findNearest(def.street.x, def.street.z, pavement, 40);
        if (!p) return null;
        [nx, nz] = normal(p);
      }
      let wallD = Math.max(0.3, g.rayDistance(p.x, p.z, -nx, -nz, 4, 0.05, (t) => t === T.BUILD) + 0.03);
      let frontD = wallD - 0.04;
      // On the real walls of the slice, a shop (a place of the story too)
      // gets a front built like its neighbours' (realShops.js): stone
      // surround, glazing set back, the shop seen behind it, the brand's
      // fascia.
      const wall = !def.street.facade && sliceWallAt(world, p.x, p.z, nx, nz, fw, this.ownFronts);
      if (def.street.poi && !wall) {
        // Elsewhere, a shopfront box (a Lyon "devanture") standing out from the wall.
        if (f) {
          frontD = f.min - 0.04;
          wallD = f.max;
          this.devanture(p, nx, nz, frontD, f.max - f.min + 0.1, fw, def.street.facade === 'door' ? 3.75 : def.street.facade === 'warehouse' ? 4.6 : 4.3, BRANDS[def.brand].window.frame);
        }
      }
      if (def.street.facade === 'warehouse') {
        // A loading bay: a rolling shutter with a wicket door, the company sign above.
        const sh = new THREE.Mesh(new THREE.PlaneGeometry(fw, 3.3), new THREE.MeshStandardMaterial({ map: shutterTexture({ door: true, tag: 'Gones' }), roughness: 0.5, metalness: 0.3 }));
        sh.position.set(p.x - nx * frontD, 1.65, p.z - nz * frontD);
        sh.lookAt(sh.position.x + nx, 1.65, sh.position.z + nz);
        this.game.scene.add(sh);
        const st = signTexture(def.brand);
        const sg = new THREE.Mesh(new THREE.PlaneGeometry(fw, fw / 5.33), new THREE.MeshStandardMaterial({ map: st, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 0.3 }));
        sg.position.set(p.x - nx * (frontD - 0.02), 3.3 + fw / 10.6 + 0.05, p.z - nz * (frontD - 0.02));
        sg.lookAt(sg.position.x + nx, sg.position.y, sg.position.z + nz);
        this.game.scene.add(sg);
        p = { x: p.x - nx * Math.max(0, wallD - 1.1), z: p.z - nz * Math.max(0, wallD - 1.1) };
        return this.doorRing(def, p, nx, nz, label);
      }
      if (def.street.facade === 'door') {
        // A plain carriage door (the hideout): no shop window, no sign.
        const door = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.6), new THREE.MeshStandardMaterial({ map: carriageDoor(2), roughness: 0.6 }));
        door.position.set(p.x - nx * frontD, 1.8, p.z - nz * frontD);
        door.lookAt(door.position.x + nx, 1.8, door.position.z + nz);
        this.game.scene.add(door);
        p = { x: p.x - nx * Math.max(0, wallD - 1.1), z: p.z - nz * Math.max(0, wallD - 1.1) };
        return this.doorRing(def, p, nx, nz, label);
      }
      if (wall) {
        const brand = BRANDS[def.brand];
        this.ownFronts.push({ n: brand.name, k: def.brand, g: BRAND_GOODS[def.brand] || 'clothes', b: brand.sign ? def.brand : '', x: wall.x, z: wall.z, nx: wall.nx, nz: wall.nz, w: wall.w, e: wall.e });
        frontD = wall.d;
      } else {
        if (!def.street.poi) {
          // The ground floor of the building may stand out from the wall (its
          // own shopfronts): put this one in front of it, in a frame.
          const f2 = this.facadeDistance(p.x, p.z, nx, nz, fw / 2 - 0.15);
          if (f2 && f2.min < frontD - 0.05) {
            frontD = f2.min - 0.04;
            this.devanture(p, nx, nz, frontD, Math.max(0.12, Math.min(0.8, wallD - frontD)), fw, 4.3, BRANDS[def.brand].window.frame);
          }
        }
        const sf = shopfrontTexture(def.brand, def.id.length * 7);
        const mat = new THREE.MeshStandardMaterial({ map: sf.map, emissiveMap: sf.emissive, emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.3 });
        mat.userData.nightK = 0.6;
        this.game.world.nightMaterials.push(mat);
        const front = new THREE.Mesh(new THREE.PlaneGeometry(fw, 4.2), mat);
        front.position.set(p.x - nx * frontD, 2.1, p.z - nz * frontD);
        front.lookAt(front.position.x + nx, 2.1, front.position.z + nz);
        this.game.scene.add(front);
        // A projecting blade sign, lit.
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: BRANDS[def.brand].color, emissive: BRANDS[def.brand].color, emissiveIntensity: 0.35 }));
        const side = (def.street.width || 9) / 2 + 0.3;
        blade.position.set(p.x - nx * (frontD - 0.46) + nz * side, 4.9, p.z - nz * (frontD - 0.46) - nx * side);
        blade.lookAt(blade.position.x + nz, 4.9, blade.position.z - nx);
        blade.rotation.y += Math.PI / 2;
        this.game.scene.add(blade);
      }
      // A big square logo on the first floor (the Fnac); on the slice, over
      // the noble floor's balcony.
      if (def.street.logo && BRANDS[def.brand].logo) {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        BRANDS[def.brand].logo(c.getContext('2d'), 256);
        const lt = tex(c);
        const L = def.street.logo, off = fw / 2 - L / 2 - 0.4;
        const lg = new THREE.Mesh(new THREE.BoxGeometry(L, L, 0.12), [0, 0, 0, 0, 0, 0].map((_, i) => (i === 4 ? new THREE.MeshStandardMaterial({ map: lt, emissive: 0xffffff, emissiveMap: lt, emissiveIntensity: 0.35 }) : new THREE.MeshStandardMaterial({ color: 0xe1a925 }))));
        if (wall) {
          // Square to the real wall, at the end of the front.
          const tx = wall.nz, tz = -wall.nx, u = wall.w / 2 - L / 2 - 0.4;
          lg.position.set(wall.x + tx * u + wall.nx * 0.06, 6 + L / 2, wall.z + tz * u + wall.nz * 0.06);
          lg.lookAt(lg.position.x + wall.nx, lg.position.y, lg.position.z + wall.nz);
        } else {
          lg.position.set(p.x - nx * (frontD - 0.1) + nz * off, 4.6 + L / 2, p.z - nz * (frontD - 0.1) - nx * off);
          lg.lookAt(lg.position.x + nx, lg.position.y, lg.position.z + nz);
        }
        this.game.scene.add(lg);
      }
      p = { x: p.x - nx * Math.max(0, wallD - 1.1), z: p.z - nz * Math.max(0, wallD - 1.1) };
    }
    return this.doorRing(def, p, nx, nz, label);
  }

  // Distance from a pavement point to the visible facade behind it (rays at
  // three heights across the width): nearest and farthest surface.
  facadeDistance(x, z, nx, nz, half) {
    const rc = new THREE.Raycaster();
    rc.far = 5;
    // Rays start a metre out in the street, in case the wall steps forward.
    const o = new THREE.Vector3(), d = new THREE.Vector3(-nx, 0, -nz);
    // (only what the nine rays' box meets: the same hits, far fewer tests)
    const box = new THREE.Box3();
    for (const s of [-half, half]) {
      for (const y of [0.8, 3.4]) {
        o.set(x + nx - nz * s, y, z + nz + nx * s);
        box.expandByPoint(o).expandByPoint(o.addScaledVector(d, rc.far));
      }
    }
    const targets = this.raysNear(this.nearFacade(x, z), box.expandByScalar(0.01));
    let min = Infinity, max = 0, hits = 0;
    for (const s of [-half, 0, half]) {
      for (const y of [0.8, 2.0, 3.4]) {
        rc.set(o.set(x + nx - nz * s, y, z + nz + nx * s), d);
        const hit = rc.intersectObjects(targets, false)[0];
        if (hit) { hits++; min = Math.min(min, hit.distance - 1); max = Math.max(max, hit.distance - 1); }
      }
    }
    return hits ? { min, max: Math.min(max, min + 0.8), spread: max - min, hits } : null;
  }

  // Of the targets round a point, those a box meets: small meshes by their
  // world box, the cut-out triangles of the big ones (world space) one by one.
  raysNear(targets, box) {
    const out = [], bb = new THREE.Box3();
    for (const m of targets) {
      if (m.isInstancedMesh) { out.push(m); continue; }
      const P = this.facadeCuts.get(m);
      if (!P) {
        let wb = this.facadeBoxes.get(m);
        if (!wb) {
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          this.facadeBoxes.set(m, (wb = bb.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).clone()));
        }
        if (wb.intersectsBox(box)) out.push(m);
        continue;
      }
      const keep = [];
      const x0 = box.min.x, x1 = box.max.x, y0 = box.min.y, y1 = box.max.y, z0 = box.min.z, z1 = box.max.z;
      for (let o = 0; o < P.length; o += 9) {
        if (Math.max(P[o], P[o + 3], P[o + 6]) < x0 || Math.min(P[o], P[o + 3], P[o + 6]) > x1) continue;
        if (Math.max(P[o + 2], P[o + 5], P[o + 8]) < z0 || Math.min(P[o + 2], P[o + 5], P[o + 8]) > z1) continue;
        if (Math.max(P[o + 1], P[o + 4], P[o + 7]) < y0 || Math.min(P[o + 1], P[o + 4], P[o + 7]) > y1) continue;
        for (let k = 0; k < 9; k++) keep.push(P[o + k]);
      }
      if (!keep.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
      out.push(new THREE.Mesh(g, m.material));
    }
    return out;
  }

  // Everything solid in the city around (x, z): small meshes as they are,
  // and the triangles of the big merged ones (buildings) cut out to a box,
  // so that a few rays do not walk the whole city.
  nearFacade(x, z, R = 16) {
    if (!this.facadeMeshes) {
      this.game.scene.updateMatrixWorld(true);
      this.facadeMeshes = [];
      this.game.scene.traverse((o) => { if (o.isMesh && !o.isSprite && o.material && !o.material.transparent) this.facadeMeshes.push(o); });
      this.facadeCache = new Map();
      this.facadeTris = new Map();
      this.facadeCuts = new WeakMap(); // (cut-out mesh -> its world triangles)
      this.facadeBoxes = new WeakMap();
      this.facadeMat = new THREE.MeshBasicMaterial();
    }
    const key = `${Math.round(x / 8)},${Math.round(z / 8)}`;
    if (this.facadeCache.has(key)) return this.facadeCache.get(key);
    const area = new THREE.Box3(new THREE.Vector3(x - R, -1, z - R), new THREE.Vector3(x + R, 40, z + R));
    const bb = new THREE.Box3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    // (instances: those within twice the reach, more than any ray goes)
    const wide = area.clone().expandByVector(new THREE.Vector3(R, 0, R));
    const out = [];
    for (const m of this.facadeMeshes) {
      const geo = m.geometry;
      if (!geo || !geo.attributes.position) continue;
      if (m.isInstancedMesh) { const px = this.instancesNear(m, wide); if (px) out.push(px); continue; }
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (!bb.copy(geo.boundingBox).applyMatrix4(m.matrixWorld).intersectsBox(area)) continue;
      const pos = geo.attributes.position, idx = geo.index;
      const n = (idx ? idx.count : pos.count) / 3;
      if (n < 3000) { out.push(m); continue; }
      // (the big meshes' triangles bucketed once by 32 m cells: the merged
      // meshes now span the whole city. Compact: per cell a run of triangle
      // numbers in one Int32Array, the world positions worked out only for
      // the triangles a query keeps.)
      let T = this.facadeTris.get(m);
      const raw = pos.isBufferAttribute && !pos.normalized && pos.itemSize === 3 ? pos.array : null;
      const I = idx && idx.isBufferAttribute ? idx.array : null, e = m.matrixWorld.elements;
      const vid = (t, k) => (idx ? (I ? I[t * 3 + k] : idx.getX(t * 3 + k)) : t * 3 + k);
      const put = (v, i) => {
        if (!raw) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); return; }
        const x = raw[i * 3], y = raw[i * 3 + 1], z = raw[i * 3 + 2];
        const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
        v.x = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
        v.y = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
        v.z = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      };
      const tri = (t) => { put(a, vid(t, 0)); put(b, vid(t, 1)); put(c, vid(t, 2)); };
      if (!T) {
        const C = 32, slot = new Map(), counts = [], big = [];
        // (two passes: count per cell, then fill)
        const each = (fn) => {
          for (let t = 0; t < n; t++) {
            tri(t);
            const i0x = Math.floor(Math.min(a.x, b.x, c.x) / C), i1x = Math.floor(Math.max(a.x, b.x, c.x) / C);
            const j0 = Math.floor(Math.min(a.z, b.z, c.z) / C), j1 = Math.floor(Math.max(a.z, b.z, c.z) / C);
            if ((i1x - i0x + 1) * (j1 - j0 + 1) > 64) { if (fn === count) big.push(t); continue; }
            for (let i = i0x; i <= i1x; i++) for (let j = j0; j <= j1; j++) fn(i * 65536 + j, t);
          }
        };
        const count = (k) => { let s = slot.get(k); if (s === undefined) { s = counts.length; slot.set(k, s); counts.push(0); } counts[s]++; };
        each(count);
        const start = new Int32Array(counts.length + 1);
        for (let s = 0; s < counts.length; s++) start[s + 1] = start[s] + counts[s];
        const items = new Int32Array(start[counts.length]), fill = start.slice(0, counts.length);
        each((k, t) => { items[fill[slot.get(k)]++] = t; });
        T = { slot, start, items, big, C };
        this.facadeTris.set(m, T);
      }
      const seen = new Set(), keep = [];
      const cand = [...T.big];
      for (let i = Math.floor(area.min.x / T.C); i <= Math.floor(area.max.x / T.C); i++) {
        for (let j = Math.floor(area.min.z / T.C); j <= Math.floor(area.max.z / T.C); j++) {
          const s = T.slot.get(i * 65536 + j);
          if (s !== undefined) for (let q = T.start[s]; q < T.start[s + 1]; q++) cand.push(T.items[q]);
        }
      }
      cand.sort((p, q) => p - q);
      for (const t of cand) {
        if (seen.has(t)) continue;
        seen.add(t);
        tri(t);
        if (Math.max(a.x, b.x, c.x) < area.min.x || Math.min(a.x, b.x, c.x) > area.max.x) continue;
        if (Math.max(a.z, b.z, c.z) < area.min.z || Math.min(a.z, b.z, c.z) > area.max.z) continue;
        keep.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      }
      if (!keep.length) continue;
      const g = new THREE.BufferGeometry();
      const kept = new THREE.Float32BufferAttribute(keep, 3);
      g.setAttribute('position', kept);
      const cut = new THREE.Mesh(g, m.material.side === THREE.DoubleSide ? new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }) : this.facadeMat);
      this.facadeCuts.set(cut, kept.array);
      out.push(cut);
    }
    this.facadeCache.set(key, out);
    return out;
  }

  // The instances of an instanced mesh (trees, street furniture: the whole
  // city in one mesh) whose boxes meet the area, as a mesh of their own,
  // so that a ray tests a few instead of thousands (same hits).
  instancesNear(m, area) {
    let B = this.facadeTris.get(m);
    if (!B) {
      const geo = m.geometry, n = m.count, box = new THREE.Box3(), M = new THREE.Matrix4();
      if (!geo.boundingBox) geo.computeBoundingBox();
      B = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        m.getMatrixAt(i, M);
        box.copy(geo.boundingBox).applyMatrix4(M.premultiply(m.matrixWorld));
        box.min.toArray(B, i * 6); box.max.toArray(B, i * 6 + 3);
      }
      this.facadeTris.set(m, B);
    }
    const keep = [];
    for (let i = 0, n = B.length / 6; i < n; i++) {
      const o = i * 6;
      if (B[o + 3] < area.min.x || B[o] > area.max.x || B[o + 4] < area.min.y || B[o + 1] > area.max.y || B[o + 5] < area.min.z || B[o + 2] > area.max.z) continue;
      keep.push(i);
    }
    if (!keep.length) return null;
    if (keep.length === m.count) return m;
    const px = new THREE.InstancedMesh(m.geometry, m.material, keep.length), M = new THREE.Matrix4();
    keep.forEach((i, k) => { m.getMatrixAt(i, M); px.setMatrixAt(k, M); });
    px.matrixAutoUpdate = false;
    px.matrix.copy(m.matrixWorld);
    px.matrixWorld.copy(m.matrixWorld);
    return px;
  }

  // The returns and cornice of a shopfront standing out from the wall.
  devanture(p, nx, nz, frontD, depth, w, h, color) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.45 });
    const cx = p.x - nx * (frontD + depth / 2), cz = p.z - nz * (frontD + depth / 2);
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = Math.atan2(nx, nz); // local z: out to the street, local x: along the facade
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, depth), m);
      r.position.set(s * (w / 2 + 0.06), h / 2, 0);
      g.add(r);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.36, 0.16, depth + 0.14), m);
    top.position.set(0, h + 0.02, 0.07);
    g.add(top);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.game.scene.add(g);
  }

  // Put the POI's name sign on the visible facade (see facadeDistance).
  moveSign(id, y) {
    const poi = this.game.world.pois[id];
    if (!poi || !poi.sign) return;
    const nx = poi.nx, nz = poi.nz;
    const f = this.facadeDistance(poi.x, poi.z, nx, nz, 1.8);
    let d = f ? f.min - 0.22 : 0.9;
    // A balcony at sign height: hang the sign on its railing instead.
    const rc = new THREE.Raycaster(), o = new THREE.Vector3(), dir = new THREE.Vector3(-nx, 0, -nz);
    rc.far = 6;
    const targets = this.nearFacade(poi.x, poi.z);
    for (const s of [-2, 0, 2]) {
      for (const dy of [-0.45, 0, 0.45]) {
        rc.set(o.set(poi.x + nx * 3 - nz * s, y + dy, poi.z + nz * 3 + nx * s), dir);
        const hit = rc.intersectObjects(targets, false)[0];
        if (hit) d = Math.min(d, hit.distance - 3 - 0.22);
      }
    }
    poi.sign.position.set(poi.x - nx * d, y, poi.z - nz * d);
    poi.sign.lookAt(poi.sign.position.x + nx, poi.sign.position.y, poi.sign.position.z + nz);
  }

  // Door mat ring in the brand colour.
  doorRing(def, p, nx, nz, label) {
    // Nothing of the street furniture stands in front of a door.
    if (this.game.world.furniture) this.game.world.furniture.clearAround(p.x + nx * 1.5, p.z + nz * 1.5, 3.2);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 32), new THREE.MeshBasicMaterial({ color: BRANDS[def.brand].color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, forceSinglePass: true }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, 0.04, p.z);
    this.game.scene.add(ring);
    return { x: p.x, z: p.z, nx, nz, ring, label };
  }

  get inside() { return !!this.current; }

  nearDoor() {
    const pl = this.game.player;
    for (const s of this.shops) if (dist(pl.x, pl.z, s.door.x, s.door.z) < 1.9) return s;
    return null;
  }

  // ---- Enter / leave -------------------------------------------------
  enter(shop) {
    const g = this.game, pl = g.player;
    if (this.current || this.fading) return;
    // (a club: the bouncer at the door has his say, nightlife.js)
    if (shop.club && !g.nightlife.admit(shop)) return;
    // (a bank: shut outside its hours, the grille down)
    if ((shop.bank || shop.jewel || shop.clothes) && !this.bankOpen(shop)) { g.hud.toast(this.bankHelp(shop)); g.audio.click(); return; }
    this.fading = true;
    g.audio.door();
    g.hud.fade(0.9, () => { this.fading = false; this.enterNow(shop); });
  }

  // In at once, the screen already black (the fade's middle; systems/custody.js
  // brings him in under arrest: opts.quiet, no welcome, Jo left outside).
  enterNow(shop, opts = {}) {
    const g = this.game, pl = g.player;
    {
      const B = shop.B;
      this.current = shop;
      this.visit = (this.visit || 0) + 1;
      this.cityGrid = g.grid;
      g.grid = B.grid;
      g.interior = shop;
      B.group.visible = true;
      pl.comeThrough();
      pl.x = B.ox; pl.z = B.oz + 1.6; pl.y = 0; pl.vx = pl.vz = 0;
      pl.heading = 0;
      g.cam.yaw = Math.PI;
      g.cam.pitch = 0.2;
      this.alarmed = false;
      this.alarmLevel = 0;
      this.witnessT = -1;
      this.copsT = 0;
      this.copWaves = 0;
      this.robT = 0;
      this.time = 0;
      this.pendingOutfit = null;
      this.zoneNow = null;
      if (B.zones.length) this.showZone(B, pl.z - B.oz);
      else this.placeLights(B, B.lights);
      // (the till's room is shared by many doors: the pump gun and the nerve
      // are the man's of this visit)
      for (const t of B.tills) { t.robbed = t.robbed && t.robbedAt > g.time - 300; t.armed = false; t.bold = undefined; }
      this.spawnNpcs(shop);
      // (Jo, his partner, in with him: she takes the door)
      if (g.partner && !opts.quiet) g.partner.enterShop(shop);
      // (the racket: the owner who pays, the rivals waiting at the counter)
      if (g.racket) g.racket.onEnter(shop);
      if (shop.def.onEnter) shop.def.onEnter(this);
      if (!opts.quiet) g.hud.toast(shop.door.label && !shop.def.home ? `${shop.door.label} — ${shop.def.welcome}` : shop.def.welcome || `Bienvenue chez ${BRANDS[shop.def.brand].name}`);
    }
  }

  // The three lights of the room (or of the floor the player is on).
  placeLights(B, list) {
    this.lit = list;
    this.lightPool.forEach((l, i) => {
      const L = list[i];
      if (!L) { l.intensity = 0; return; }
      l.position.set(B.ox + L.x, B.H - 0.5, B.oz + L.z);
      l.color.set(L.color);
      l.intensity = L.intensity * 0.3 * (B.lightsOff ? 0.04 : 1);
    });
  }

  // Several floors: draw and light only the one the player is on.
  showZone(B, lz) {
    const z = B.zoneAt(lz);
    if (!z || z === this.zoneNow) return;
    this.zoneNow = z;
    for (const k of B.zones) k.group.visible = k === z;
    this.placeLights(B, z.lights.length ? z.lights : B.lights);
  }

  setLights(on) {
    const B = this.current && this.current.B;
    if (!B) return;
    B.lightsOff = !on;
    B.panelMat.emissiveIntensity = on ? 0.9 : 0;
    (this.lit || B.lights).slice(0, this.lightPool.length).forEach((L, i) => { this.lightPool[i].intensity = L.intensity * 0.3 * (on ? 1 : 0.04); });
    this.game.audio.click();
    this.game.hud.toast(on ? 'Lumière !' : 'Noir complet. Le personnel ne voit plus grand-chose…');
  }

  // Sit on a chair (prop): E again to stand up.
  sitOn(p) {
    const B = this.current.B, pl = this.game.player;
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(p.obj.quaternion);
    pl.x = B.ox + p.obj.position.x; pl.z = B.oz + p.obj.position.z;
    pl.busy = true; pl.busyAnim = 'sit'; pl.busyY = 0;
    pl.busyHeading = p.data.stool ? pl.heading : Math.atan2(f.x, f.z);
    this.sitting = p;
    this.game.hud.toast('Vous vous asseyez. On souffle un peu (la santé remonte).');
  }

  // Sit on a fixed seat (sofa, bench) at local (lx, lz).
  sitAt(lx, lz, heading) {
    const B = this.current.B, pl = this.game.player;
    pl.x = B.ox + lx; pl.z = B.oz + lz;
    pl.heading = heading;
    pl.busy = true; pl.busyAnim = 'sit'; pl.busyY = 0; pl.busyHeading = heading;
    this.sitting = { spot: true };
    this.game.hud.toast('Vous vous installez confortablement (la santé remonte).');
  }

  standUp() {
    const pl = this.game.player, p = this.sitting;
    this.sitting = null;
    pl.busy = false;
    const k = p && p.spot ? 0.95 : 0.55;
    if (p) { pl.x += Math.sin(pl.heading) * k; pl.z += Math.cos(pl.heading) * k; }
  }

  leave(force = false) {
    const g = this.game, pl = g.player, shop = this.current;
    if (!shop || (this.fading && !force)) return;
    if (this.sitting) this.standUp();
    if (g.props.held) g.props.drop();
    if (this.basket && this.basket.length) { this.stolen.push(...this.basket); this.basket = []; }
    // Anti-theft gates (also for clothes worn out with the tags on,
    // systems/wardrobe.js).
    const tags = g.wardrobe ? g.wardrobe.unpaid.size : 0;
    if (!force && shop.def.gates && (this.stolen.length || tags) && !this.gatesRang) {
      this.gatesRang = true;
      g.audio.alarm();
      g.hud.toast(tags && !this.stolen.length ? 'BIIIP BIIIP ! Les antivols de vos vêtements font sonner les portiques !' : 'BIIIP BIIIP ! Les portiques antivol sonnent !');
      this.alarm(1, 'antivol');
      for (const n of this.npcs) if (n.role === 'guard' && !n.ped.dead) n.state = 'hostile';
      g.police.setWanted(Math.max(g.police.wanted, 1), shop.door.x, shop.door.z);
    }
    const visit = this.visit;
    const finish = () => {
      if (this.current !== shop || this.visit !== visit) return; // already left (forced exit during the fade)
      this.cancelAction();
      if (shop.def.onLeave) shop.def.onLeave(this);
      if (g.racket) g.racket.onLeave(shop);
      this.removeNpcs();
      shop.B.group.visible = false;
      for (const l of this.lightPool) { l.intensity = 0; l.position.set(0, -50, 0); }
      g.grid = this.cityGrid;
      g.interior = null;
      this.current = null;
      pl.comeThrough();
      pl.x = shop.door.x + shop.door.nx * 1.4;
      pl.z = shop.door.z + shop.door.nz * 1.4;
      g.safeGround.land(pl, 'sortie ' + shop.def.id);
      pl.y = 0; pl.vx = pl.vz = 0;
      pl.heading = Math.atan2(shop.door.nx, shop.door.nz);
      g.cam.yaw = pl.heading + Math.PI;
      if (g.partner) g.partner.leaveShop(shop);
      // Witnesses Jo kept off their phones call once he is gone.
      if (this.alarmed && this.witnessT > 0 && g.police.wanted < this.alarmLevel) this.lateCall = { t: rand.range(7, 11), lvl: this.alarmLevel, x: shop.door.x, z: shop.door.z };
      if (g.police.wanted > 0) g.police.lastSeen = { x: pl.x, z: pl.z };
      // Fence what was lifted.
      if (this.stolen.length) {
        const total = Math.round(this.stolen.reduce((s, it) => s + it.value, 0) * 0.4);
        g.addMoney(total);
        g.hud.toast(`Recel : ${this.stolen.map((s) => s.name).join(', ')} revendu(s) ${formatMoney(total)}`);
        this.stolen = [];
      }
      if (!this.flags.washed) { g.hud.toast('Vous êtes sorti sans vous laver les mains…'); this.flags.washed = true; }
      this.gatesRang = false;
    };
    if (force) { finish(); return; }
    this.fading = true;
    g.audio.door();
    g.hud.fade(0.9, () => { this.fading = false; finish(); });
  }

  // ---- People inside --------------------------------------------------
  spawnNpcs(shop) {
    const g = this.game, B = shop.B;
    this.npcs = [];
    const night = g.sky.night;
    for (const d of B.npcs) {
      if (d.role === 'customer' && !d.dance && !shop.def.club && rand() < night * 0.5) continue;
      // A given outfit is a uniform: the avatar chosen is the closest in colour.
      const outfit = d.outfit ? { ...randomOutfit(), ...d.outfit, matchLook: true } : randomOutfit();
      if (d.role === 'guard' && !outfit.cop && !outfit.role) outfit.role = 'guard';
      if (d.role === 'cashier' && g.racket) g.racket.dressOwner(shop, outfit);
      let px = B.ox + d.x, pz = B.oz + d.z;
      if (B.grid.blocked(px, pz) && B.spots.length) { const sp = rand.pick(B.spots); px = B.ox + sp.x; pz = B.oz + sp.z; }
      const p = new Ped(g, px, pz, { outfit, persistent: true });
      p.managed = true;
      p.heading = d.heading;
      p.state = d.role === 'customer' ? (d.sit ? 'sit' : d.dance ? 'dance' : 'browse') : 'post';
      if (d.dance || d.anim === 'dance') { p.h.danceStyle = d.style ?? rand.int(0, 3); p.h.danceOff = rand.range(-0.08, 0.08); }
      p.health = d.role === 'guard' ? 110 : 60;
      g.peds.list.push(p);
      const n = { ped: p, role: d.role, home: { x: B.ox + d.x, z: B.oz + d.z, heading: d.heading }, name: d.name, state: p.state, timer: rand.range(2, 6), till: d.till, anim: d.anim, y: d.y || 0, fixed: !!d.y || ['bench', 'sit', 'lift', 'box', 'work', 'pullup'].includes(d.anim), zone: B.zones.length ? B.zoneAt(pz - B.oz) : null, data: d.data };
      p.h.gun.visible = false;
      this.npcs.push(n);
      if (d.till) d.till.cashier = n;
    }
  }

  removeNpcs() {
    for (const n of this.npcs) n.ped.remove();
    this.npcs = [];
  }

  spawnCops(k) {
    const g = this.game, B = this.current.B;
    // In a store on several floors they come up to the player's floor.
    const fl = B.zones.length ? B.zoneAt(g.player.z - B.oz) : null;
    const at = fl && fl.entry && fl !== B.zones[0] ? fl.entry : { x: 0, z: 0.6 };
    for (let i = 0; i < k; i++) {
      let cx = B.ox + at.x - 0.8 + i * 1.6, cz = B.oz + at.z;
      if (B.grid.blocked(cx, cz)) cx = B.ox + at.x;
      const p = new Ped(g, cx, cz, { cop: true, outfit: COP_OUTFIT, persistent: true });
      p.managed = true;
      p.heading = 0;
      g.peds.list.push(p);
      this.npcs.push({ ped: p, role: 'cop', state: 'hostile', timer: 0, shootCd: rand.range(0.6, 1.4), home: { x: p.x, z: p.z, heading: 0 }, zone: fl });
    }
    g.audio.siren(0.6, g.time);
    g.hud.toast('La police entre dans la boutique !');
  }

  // Something bad happened inside: customers flee, staff take cover,
  // the guard steps in, and someone calls the police.
  alarm(level, reason = '') {
    const g = this.game;
    if (level > this.alarmLevel) this.alarmLevel = level;
    if (!this.alarmed) {
      this.alarmed = true;
      this.witnessT = 3.5;
      for (const n of this.npcs) {
        if (n.ped.dead || n.think) continue;
        if (n.role === 'customer') { n.state = 'flee'; n.ped.state = 'flee'; }
        else if (n.role === 'guard') n.state = 'hostile';
        else if (n.state !== 'hands') { n.state = 'cower'; }
      }
    }
    void reason; void g;
  }

  // Can a member of staff (or the guard) see the player right now?
  watched() {
    const pl = this.game.player, g = this.game.grid;
    for (const n of this.npcs) {
      if (n.ped.dead || n.role === 'customer' || n.role === 'cop' || n.role === 'rider') continue;
      if (n.zone && this.current.B.zoneAt(pl.z - this.current.B.oz) !== n.zone) continue;
      const d = dist(n.ped.x, n.ped.z, pl.x, pl.z);
      if (d > (this.current && this.current.B.lightsOff ? 3.5 : 9)) continue;
      const a = Math.atan2(pl.x - n.ped.x, pl.z - n.ped.z);
      const facing = Math.cos(a - n.ped.heading) > 0.2;
      if (facing && g.lineOfSight(n.ped.x, n.ped.z, pl.x, pl.z)) return n;
    }
    return null;
  }

  moveNpc(n, tx, tz, speed, dt) {
    const p = n.ped, g = this.game.grid;
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    if (d < 0.15) { p.speed = 0; return true; }
    const want = Math.atan2(dx, dz);
    for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
      const a = want + off;
      const step = Math.min(d, speed * dt);
      const nx = p.x + Math.sin(a) * step, nz = p.z + Math.cos(a) * step;
      const lx = p.x + Math.sin(a) * 0.45, lz = p.z + Math.cos(a) * 0.45;
      if (!g.blocked(nx, nz) && !g.blocked(lx, lz)) {
        p.x = nx; p.z = nz;
        p.heading = dampAngle(p.heading, a, 10, dt);
        p.speed = speed;
        return d < 0.4;
      }
    }
    p.speed = 0;
    return false;
  }

  updateNpcs(dt) {
    const g = this.game, pl = g.player, B = this.current.B;
    const exit = { x: B.ox, z: B.oz + 0.6 };
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const n = this.npcs[i], p = n.ped;
      if (p.removed) { this.npcs.splice(i, 1); continue; }
      // (the body faces where they face: no gait runs indoors to turn it,
      // and Ped.sync places the body by the gait's facing)
      p.vh = p.heading;
      if (p.dead) {
        p.deadTime += dt;
        p.h.animate(dt, 0, 'dead');
        p.sync();
        if (!this.alarmed) this.alarm(2, 'meurtre');
        continue;
      }
      // Hands up when aimed at (set by the player's aim), or shot at.
      // (not the owner the racket's deal is put to, nor a rival's man: racket.js)
      if (p.state === 'hands' && n.role !== 'guard' && n.role !== 'cop' && !n.pitch && !n.thug && !n.resident) {
        p.timer -= dt;
        if (!this.alarmed) this.alarm(1, 'menace');
        p.speed = 0;
        p.h.animate(dt, 0, 'hands');
        p.sync();
        if (p.timer <= 0) { p.state = n.role === 'customer' ? 'flee' : 'cower'; n.state = p.state; }
        continue;
      }
      if ((p.state === 'flee' || p.state === 'phone') && n.state !== 'flee' && n.role !== 'guard' && n.role !== 'cop') {
        if (!this.alarmed) this.alarm(1, 'panique');
        n.state = n.role === 'customer' ? 'flee' : 'cower';
      }
      let anim = 'idle';
      n.timer -= dt;
      const dp = dist(p.x, p.z, pl.x, pl.z);
      switch (n.state) {
        case 'post': {
          this.moveNpc(n, n.home.x, n.home.z, 1.4, dt);
          if (p.speed === 0) p.heading = dampAngle(p.heading, n.home.heading, 6, dt);
          anim = p.speed > 0 ? 'walk' : n.anim || 'idle';
          // Staff look at the player when close.
          if (dp < 4 && p.speed === 0 && n.role !== 'cook' && !n.fixed) p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 3, dt);
          break;
        }
        case 'browse': {
          if (!n.target || n.timer <= 0) {
            const pool = n.zone ? B.spots.filter((q) => q.z >= n.zone.z0 && q.z < n.zone.z1) : B.spots;
            const s = pool.length ? rand.pick(pool) : { x: rand.range(-B.W / 2 + 1, B.W / 2 - 1), z: n.zone ? rand.range(n.zone.z0 + 2, n.zone.z1 - 2) : rand.range(2, B.D - 2) };
            n.target = { x: B.ox + s.x + rand.range(-0.5, 0.5), z: B.oz + s.z + rand.range(-0.5, 0.5) };
            n.timer = rand.range(6, 14);
          }
          const arrived = this.moveNpc(n, n.target.x, n.target.z, 1.2, dt);
          anim = p.speed > 0 ? 'walk' : 'idle';
          if (arrived && rand() < dt * 0.2) n.timer = 0;
          break;
        }
        case 'dance': {
          // On the dance floor: a step or two round their place, on the
          // beat; facing the DJ, a friend, or the player dancing close by.
          const a = this.time * 0.35 + (n.ph ??= rand() * 6.28);
          this.moveNpc(n, n.home.x + Math.sin(a) * 0.3, n.home.z + Math.cos(a * 0.8) * 0.3, 0.5, dt);
          p.speed = 0;
          const f = n.face || n.home;
          const want = n.face ? Math.atan2(f.x - p.x, f.z - p.z) : n.home.heading;
          p.heading = dampAngle(p.heading, want + Math.sin(a * 1.7) * 0.35, 2.5, dt);
          anim = 'dance';
          break;
        }
        case 'sit': {
          p.x = n.home.x; p.z = n.home.z; p.heading = n.home.heading; p.speed = 0;
          anim = n.anim || 'sit';
          break;
        }
        case 'flee': {
          anim = 'run';
          const ex = n.zone && n.zone.exit ? { x: B.ox + n.zone.exit.x, z: B.oz + n.zone.exit.z } : exit;
          if (this.moveNpc(n, ex.x, ex.z, 4.5, dt) || dist(p.x, p.z, ex.x, ex.z) < 0.8) {
            // Out of the shop (and on the phone to the police).
            p.remove();
            this.npcs.splice(i, 1);
            continue;
          }
          break;
        }
        case 'cower': {
          p.speed = 0; anim = 'crouch';
          break;
        }
        case 'floor': {
          // On the knees, hands on the head, while Jo holds the room; up and
          // away (or back to cowering) a moment after she no longer does.
          p.speed = 0; anim = 'cuffed';
          n.floorK = Math.min(1, (n.floorK || 0) + dt / 0.6);
          if (!(g.partner && g.partner.holdsRoom())) {
            if (!n.loose) n.loose = rand.range(0.8, 2.5);
            if ((n.loose -= dt) <= 0) { n.loose = 0; n.state = n.role === 'customer' ? 'flee' : 'cower'; p.state = n.state; }
          } else n.loose = 0;
          break;
        }
        case 'armed': {
          // Behind the counter with the pump gun: shoots while he sees the
          // player; a gun held on him for a moment makes him drop it.
          p.speed = 0; anim = 'aim';
          p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 8, dt);
          if (p.disarmT > 0) { p.disarmT = 0; n.state = 'cower'; p.h.gun.visible = false; p.armedClerk = false; break; }
          // (Jo's gun on him counts too)
          const held = (g.input.aiming() && pl.weapon !== 'fists' && pl.aimTarget && pl.aimTarget.target === p) || n.joAim > g.time - 0.2;
          n.giveT = held ? (n.giveT || 0) + dt : Math.max(0, (n.giveT || 0) - dt * 0.5);
          if (n.giveT > 1.3) {
            p.h.gun.visible = false;
            g.pickups.dropCash(p.x, p.z, 0, 'shotgun', 0, 6);
            p.state = 'hands'; p.timer = 4; n.state = 'hands'; p.armedClerk = false;
            if (g.speech) g.speech.say(p, 'clerkGiveUp', { cd: 2, force: true });
            break;
          }
          n.shootCd -= dt;
          if (n.shootCd <= 0 && !pl.dead && dp < 12 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) {
            n.shootCd = rand.range(1.1, 1.7);
            g.weapons.npcShoot(p, pl, 0.4);
          }
          break;
        }
        case 'hostile': {
          // The player went to another floor: they take the escalator too.
          const pz = B.zones.length ? B.zoneAt(pl.z - B.oz) : null;
          if (pz && n.zone && pz !== n.zone) {
            n.chaseT = (n.chaseT || 0) + dt;
            if (n.chaseT > 2.5) {
              n.chaseT = 0;
              n.zone = pz;
              const e = pz.entry || { x: 0, z: 0.6 };
              p.x = B.ox + e.x; p.z = B.oz + e.z;
              if (n.role === 'guard') g.hud.toast('Le vigile monte quatre à quatre les marches de l’escalator…');
            }
          }
          if (n.role === 'cop') {
            const see = g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
            if (dp > 4 || !see) { this.moveNpc(n, pl.x, pl.z, 3.6, dt); anim = 'run'; }
            else { p.speed = 0; anim = 'aim'; p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 10, dt); }
            p.h.gun.visible = true;
            n.shootCd -= dt;
            if (see && dp < 16 && n.shootCd <= 0 && !pl.dead) {
              n.shootCd = rand.range(0.8, 1.5);
              // (Jo at the door draws some of the fire)
              const jo = g.partner && g.partner.indoorTarget(p);
              g.weapons.npcShoot({ x: p.x, z: p.z, y: 1.45 }, jo || pl, 0.32);
            }
            if (dp < 1.8 && !g.input.aiming()) { this.arrestT = (this.arrestT || 0) + dt; if (this.arrestT > 1.8 && !pl.dead) { this.arrestT = 0; g.busted(); } }
            if (dp < 1.8 && p.speed === 0) anim = 'aim';
          } else {
            // The guard: runs at the player and punches.
            if (dp > 1.1) { this.moveNpc(n, pl.x, pl.z, 4.6, dt); anim = 'run'; }
            else {
              p.speed = 0;
              p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 12, dt);
              n.punchCd = (n.punchCd || 0) - dt;
              if (n.punchCd <= 0 && !pl.dead) { n.punchCd = 0.9; p.punchT = 0.3; if (pl.takeBlow(9, p)) { g.audio.punch(); g.cam.shake = 0.15; } }
              anim = 'punch';
            }
          }
          break;
        }
        // (led by a part of the room's own: the bank manager to his keypad)
        default: anim = (n.think && n.think(this, n, dt)) || 'idle';
      }
      if (p.punchT > 0) { p.punchT = Math.max(0, p.punchT - dt); anim = 'punch'; }
      p.vh = p.heading;
      p.h.animate(dt, p.speed, anim, p.punchT > 0 ? 1 - p.punchT / 0.3 : anim === 'cuffed' ? n.floorK : anim === 'cue' ? p.cueK || 0 : 0);
      p.sync();
      // Regulars posed on equipment (a bench, a stool) sit higher than the floor.
      if (n.y && (n.state === 'post' || n.state === 'sit') && p.speed === 0) p.h.root.position.y = n.y;
    }
    // Several floors: people on the other floors are not drawn.
    if (B.zones.length) for (const n of this.npcs) if (n.zone && !n.ped.dead) n.ped.h.root.visible = n.zone === this.zoneNow;
    // Keep people apart.
    for (let i = 0; i < this.npcs.length; i++) {
      const a = this.npcs[i].ped;
      if (a.dead || this.npcs[i].state === 'sit') continue;
      const dx = a.x - pl.x, dz = a.z - pl.z, d = Math.hypot(dx, dz);
      if (d < 0.6 && d > 1e-4) { const k = (0.6 - d) / d; if (!g.grid.blocked(a.x + dx * k, a.z + dz * k)) { a.x += dx * k; a.z += dz * k; } }
    }
  }

  // ---- Timed actions and the timing mini-game ---------------------------
  // A timed action: the player is busy, a bar fills, then `done` runs.
  doAction(label, dur, done, opts = {}) {
    const pl = this.game.player;
    this.action = { label, dur, t: 0, done, ...opts };
    pl.busy = true;
    pl.busyAnim = opts.anim || 'work';
    pl.busyHeading = opts.heading;
    pl.busyY = opts.y || 0;
    pl.busySpeed = opts.speed || 0;
    if (opts.sound) opts.sound();
  }

  // A cursor runs along a bar; press E inside the green zone.
  doMeter(label, speed, zone, done, opts = {}) {
    const pl = this.game.player;
    this.meter = { label, k: 0, speed, zone, done, quit: opts.quit || null };
    pl.busy = true;
    pl.busyAnim = opts.anim || 'work';
    if (opts.heading !== undefined) pl.busyHeading = opts.heading;
    pl.busyY = opts.y || 0;
  }

  cancelAction() {
    const pl = this.game.player;
    this.action = null;
    this.meter = null;
    pl.busy = false;
    pl.busyHeading = undefined;
    pl.busyY = 0;
    pl.busySpeed = 0;
    pl.busyK = 0;
    pl.busyGun = false;
    this.game.hud.progress(null);
    this.game.hud.meter(null);
  }

  updateAction(dt) {
    const g = this.game;
    if (this.action) {
      const a = this.action;
      a.t += dt;
      g.hud.progress(a.label, a.t / a.dur);
      if (a.tick) a.tick(dt, a.t / a.dur);
      if (a.t >= a.dur) { const done = a.done; this.cancelAction(); done(this); }
      return true;
    }
    if (this.meter) {
      const m = this.meter;
      if (m.quit && g.input.take('KeyF')) { this.cancelAction(); m.quit(this); return true; }
      m.k += dt * m.speed;
      g.hud.meter(m.label, m.k, m.zone);
      if (g.input.take('KeyE') || m.k >= 1.08) {
        const k = m.k, done = m.done;
        const res = k >= m.zone[0] && k <= m.zone[1] ? 'parfait' : k < m.zone[0] ? 'tôt' : 'tard';
        this.cancelAction();
        done(res, this);
      }
      return true;
    }
    return false;
  }

  // ---- Helpers used by the shop definitions -----------------------------
  buy(price, fn) {
    const g = this.game;
    return () => {
      if (g.money < price) { g.hud.toast('Pas assez d’argent.'); g.audio.fail(); return false; }
      g.addMoney(-price);
      g.audio.cash();
      this.flags.receipt = true;
      fn();
      return true;
    };
  }

  heal(n, msg) {
    const pl = this.game.player;
    pl.health = Math.min(100, pl.health + n);
    if (msg) this.game.hud.toast(msg);
  }

  steal(item) {
    const g = this.game;
    const w = this.watched();
    g.audio.click();
    if (w) {
      g.hud.toast(w.role === 'guard' ? 'Le vigile vous a vu ! Il arrive…' : `${w.name || 'Un vendeur'} vous a vu voler !`);
      for (const n of this.npcs) if (n.role === 'guard' && !n.ped.dead && n.state !== 'floor') n.state = 'hostile';
      this.alarm(1, 'vol');
      g.police.setWanted(Math.max(g.police.wanted, 1), this.current.door.x, this.current.door.z);
    } else g.hud.toast(`${item.name} : dans la poche, personne n’a rien vu.`);
    this.stolen.push(item);
  }

  updateTills(dt) {
    const g = this.game, pl = g.player, B = this.current.B;
    let robbing = null;
    const armed = g.input.aiming() && pl.weapon !== 'fists' && !pl.busy;
    if (armed) {
      // Aiming a gun roughly at a cashier (within ~14°, 7 m) is a hold-up.
      const fwd = new THREE.Vector3();
      g.camera.getWorldDirection(fwd);
      const fl = Math.hypot(fwd.x, fwd.z) || 1;
      for (const t of B.tills) {
        const c = t.cashier;
        if (t.robbed || t.armed || !c || c.ped.dead || c.ped.removed || c.pitch || c.grace > g.time) continue;
        const dx = c.ped.x - pl.x, dz = c.ped.z - pl.z, d = Math.hypot(dx, dz);
        if (d > 7) continue;
        const cos = (dx * fwd.x + dz * fwd.z) / (d * fl);
        if (cos > 0.97 || (pl.aimTarget && pl.aimTarget.target === c.ped)) { robbing = t; break; }
      }
    }
    // Some cashiers keep a pump gun under the counter: the moment the gun
    // is off them, mid hold-up or just after, they come up with it.
    for (const t of B.tills) {
      const c = t.cashier;
      if (!t.bold || t.armed || !c || c.ped.dead || c.ped.removed) continue;
      // (Jo has him covered: his hands stay where she sees them)
      if (c.joAim > g.time - 0.3) { t.lapse = 0; continue; }
      const hot = (this.robTill === t && this.robT > 0.3) || (t.robbedAt !== undefined && g.time - t.robbedAt < 8);
      if (hot && robbing !== t && dist(c.ped.x, c.ped.z, pl.x, pl.z) < 10) {
        if ((t.lapse = (t.lapse || 0) + dt) > 0.7) this.armClerk(t);
      } else t.lapse = 0;
    }
    if (robbing) {
      const t = robbing;
      if (this.robTill !== t) { this.robTill = t; if (t.bold === undefined) t.bold = rand() < 0.25; }
      this.robT += dt;
      t.cashier.ped.state = 'hands';
      t.cashier.ped.timer = 3;
      g.hud.progress(`Braquage : ${t.cashier.name || 'le caissier'} vide la caisse…`, this.robT / 4);
      if (this.robT > 0.2 && !this.alarmed) this.alarm(2, 'braquage');
      if (this.robT >= 4) {
        t.robbed = true;
        t.robbedAt = g.time;
        this.robT = 0;
        g.hud.progress(null);
        const amount = Math.round(rand.range(t.cash[0], t.cash[1]));
        const cx = B.ox + t.x, cz = B.oz + t.z;
        for (let k = 0; k < 4; k++) g.pickups.spawn('cash', cx + rand.range(-0.6, 0.6), cz + rand.range(-0.3, 0.3), { amount: Math.round(amount / 4), ttl: 60 });
        g.police.setWanted(Math.max(g.police.wanted, 2), this.current.door.x, this.current.door.z);
        g.stats.robberies = (g.stats.robberies || 0) + 1;
        if (g.racket) g.racket.robbed(this.current);
        if (g.stocks) g.stocks.shopHit(this.current);
        g.hud.toast(`Caisse vidée : ${formatMoney(amount)} sur le comptoir. L’alarme silencieuse est partie !`);
        g.audio.cash();
      }
    } else if (this.robT > 0) {
      this.robT = Math.max(0, this.robT - dt * 0.5);
      if (this.robT === 0) g.hud.progress(null);
      else g.hud.progress('Braquage interrompu…', this.robT / 4);
    }
  }

  armClerk(t) {
    const g = this.game, n = t.cashier, p = n.ped;
    t.armed = true;
    p.state = 'post'; n.state = 'armed'; n.shootCd = 0.7; n.giveT = 0;
    p.gunSound = 'shotgun'; p.h.setGun('long'); p.h.gun.visible = true; p.armedClerk = true;
    if (g.speech) g.speech.say(p, 'clerkGun', { cd: 2, force: true });
    g.hud.toast(`${n.name || 'Le caissier'} sort un fusil de sous le comptoir !`);
    g.audio.noiseBurst(0.08, 900, 0.2); // (the pump racked)
  }

  // ---- Frame ----------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player, input = g.input;
    if (!this.current) {
      const lc = this.lateCall;
      if (lc && (lc.t -= dt) <= 0) {
        this.lateCall = null;
        if (g.police.wanted < lc.lvl && !pl.dead) { g.police.setWanted(lc.lvl, lc.x, lc.z); g.hud.toast('Les clients de la boutique ont appelé la police.'); }
      }
      if (pl.vehicle || pl.dead || pl.sky) return;
      const s = (g.bounty && g.bounty.blockDoor()) || (g.burglary && (g.burglary.carry || g.burglary.pick)) ? null : this.nearDoor();
      if (s) {
        g.hud.help(s.club ? g.nightlife.doorHelp(s) : s.bank || s.jewel || s.clothes ? this.bankHelp(s) : (g.burglary && g.burglary.doorHelp(s)) || `E : entrer — ${s.door.label || BRANDS[s.def.brand].name}`);
        if (input.take('KeyE')) this.enter(s);
      }
      if (this._signMats) this._signMats.cross.emissiveIntensity = 0.9 + Math.max(0, Math.sin(g.time * 2.5)) * 0.9;
      const op = 0.35 + Math.sin(g.time * 3) * 0.15;
      for (const sh of this.shops) {
        sh.door.ring.material.opacity = op;
        if (sh.door.generic) sh.door.ring.visible = Math.abs(pl.x - sh.door.x) < 12 && Math.abs(pl.z - sh.door.z) < 12 && (!sh.club || sh.club.open);
      }
      return;
    }
    const shop = this.current, B = shop.B;
    this.time += dt;
    this.updateNpcs(dt);
    if (pl.dead) { this.cancelAction(); return; }
    const busy = this.updateAction(dt);
    if (!this.current) return; // an action took us outside (a getaway)
    this.updateTills(dt);
    if (g.racket) g.racket.indoor(dt);
    if (!this.current) return;
    if (B.zones.length) this.showZone(B, pl.z - B.oz);
    if (shop.def.update) shop.def.update(this, dt);
    // A witness calls the police a few seconds after trouble.
    // (not while Jo holds the room: the phones are on the floor)
    if (this.witnessT > 0 && !(g.partner && g.partner.holdsRoom())) {
      this.witnessT -= dt;
      if (this.witnessT <= 0 && this.npcs.some((n) => !n.ped.dead && n.role !== 'cop' && !n.fab && !(g.racket && g.racket.silent(n))) && g.police.wanted < this.alarmLevel) {
        const lvl = Math.max(1, this.alarmLevel - (B.camerasDown ? 1 : 0));
        if (g.police.wanted < lvl) g.police.setWanted(lvl, shop.door.x, shop.door.z);
        g.hud.toast(B.camerasDown ? 'Quelqu’un a appelé la police (sans images des caméras).' : 'Quelqu’un a appelé la police.');
      }
    }
    // Shots fired inside.
    if (this.lastShots !== undefined && g.stats.shots > this.lastShots) this.alarm(2, 'coups de feu');
    this.lastShots = g.stats.shots;
    // Police: they come in if you stay too long while wanted.
    if (g.police.wanted > 0) {
      this.copsT += dt;
      if (this.copsT > 18 && this.copWaves < 3) { this.copsT = 0; this.copWaves++; this.spawnCops(Math.min(3, g.police.wanted)); }
    }
    if (this.sitting) {
      pl.health = Math.min(pl.maxHealth || 100, pl.health + dt * 2);
      g.hud.help('E : se lever');
      if (input.take('KeyE')) this.standUp();
      return;
    }
    if (busy || (g.pool && g.pool.on)) return;
    // (held at the commissariat and led about: systems/custody.js)
    if (g.custody && g.custody.blocksActs()) return;
    // Interactions: fitted-out spots, then loose objects (E use, G carry).
    const props = g.props;
    let best = null, bd = Infinity;
    for (const a of B.acts) {
      if (a.cond && !a.cond(this)) continue;
      const d = dist(pl.x, pl.z, B.ox + a.x, B.oz + a.z);
      if (d < (a.r || 1.3) && d < bd) { bd = d; best = a; }
    }
    const lx = pl.x - B.ox, lz = pl.z - B.oz;
    const usable = props.held ? null : props.nearestUsable(B, lx, lz);
    if (usable && usable.d < bd) { bd = usable.d; best = { prop: usable.prop }; }
    const pick = props.held ? null : props.nearestPickable(B, lx, lz);
    let help = '';
    if (props.held) help = `Clic : lancer ${props.held.name} · G : poser`;
    if (input.take('KeyG') && !(g.burglary && g.burglary.carry)) {
      if (props.held) props.drop();
      else if (pick) { props.pickUp(pick); g.hud.toast(`Vous prenez ${pick.name}. Clic pour le lancer, G pour le poser.`); }
    }
    if (best) {
      const label = best.prop ? (typeof best.prop.use.label === 'function' ? best.prop.use.label(props, best.prop) : best.prop.use.label) : (typeof best.label === 'function' ? best.label(this) : best.label);
      help = `E : ${label}` + (pick ? ` · G : prendre ${pick.name}` : '');
      g.hud.help(help);
      if (input.take('KeyE')) {
        if (best.prop) best.prop.use.act(this, best.prop);
        else best.act(this, best);
      }
    } else if (help || pick) {
      g.hud.help(help || `G : prendre ${pick.name}`);
    } else if (pl.aimTarget && pl.aimTarget.kind === 'ped' && B.tills.some((t) => t.cashier && t.cashier.ped === pl.aimTarget.target && !t.robbed)) {
      g.hud.help('Gardez la cible pour braquer la caisse');
    }
    if (g.racket) g.racket.showHelp();
    void clamp;
  }
}
