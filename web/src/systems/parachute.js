// Skydiving, as in the series: out of the helicopter in flight (F), a free
// fall, the canopy opened, flown down and landed.
//   Free fall: Z dives (head down, faster, gliding forward), S brakes (flat,
//   arms out), Q/D turn; Espace (or the click) pulls the canopy open.
//   Under the canopy: Q/D pull a toggle and turn that way (the trailing edge
//   comes down on that side), Z speeds up and sinks faster, S brakes; Espace
//   held is the flare, the last metres slowed down to a stand-up landing (it
//   lasts two seconds: flared too early, the wing stalls and drops).
// The sightseeing machine carries a parachute under its seat: anyone in it
// wears one (a pack on the back). Left with nobody at the controls in
// flight, the helicopter falls and blows up where it lands (helis.js).
// Where he comes down: the street (a run-out, a roll if fast, a broken body
// if the canopy never opened), the river (he swims, the canopy sinks), a
// roof (down the stairs: set back in the street, as every landing the game
// makes, through safeGround), a wall on the way down (a blow, and the wing
// collapses if it was hit hard). Peds below stop and watch.
// A landing target on place Bellecour, an orange smoke flare beside it, is
// out for every jump from high enough: a bonus by how close he lands.

import * as THREE from 'three';
import { T } from '../world/grid.js';
import { WATER_Y, riverAt } from '../world/riverScene.js';
import { clamp, lerp, dist, dampAngle, formatMoney, rand } from '../util.js';
import { PAD } from './heli.js';

export const ROOF = 20; // a building's roof where its real height is not known (world.roofTops)
const G = 9.81;
const SPAN = 7.4, CHORD = 2.6, CELLS = 9, SEG_Z = 8, ARC_R = 7.2, LINE_H = 5.0;
const OPEN_T = 1.3; // pulled to flying
const FLARE_S = 2.0; // seconds of flare in a full wing
const PACK_COL = 0x1c2733;
const TARGET_R = 7;
// The canopy's cells across, from the right tip (−x) to the left: the
// sightseeing company's blue and white, a yellow cell in the middle.
const STRIPES = [0x1f6fb8, 0xf1f1ec, 0x1f6fb8, 0xf1f1ec, 0xf2c230, 0xf1f1ec, 0x1f6fb8, 0xf1f1ec, 0x1f6fb8];

const CANOPY_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, side: THREE.DoubleSide, transparent: true, opacity: 1 });
const LINE_MAT = new THREE.LineBasicMaterial({ color: 0x2c2c2c, transparent: true, opacity: 0.85 });
const TARGET_MAT = new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const FLARE_MAT = new THREE.MeshStandardMaterial({ color: 0xd9481c, roughness: 0.5, emissive: 0xff5a1a, emissiveIntensity: 0.6 });

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The wing's section: thickness along the chord (v 0 at the leading edge).
function thick(v) { return 0.34 * Math.sin(Math.PI * Math.pow(clamp(v, 0, 1), 0.6)) * (1 - 0.2 * v) + 0.02; }

// A point of the wing (u −1..1 across, v 0..1 along, w 0 bottom 1 top) with
// the trailing edge pulled down by the toggles (dl left, dr right).
function wingPoint(u, v, w, dl, dr, out) {
  const a = u * (SPAN / 2) / ARC_R;
  const sa = Math.sin(a), ca = Math.cos(a);
  const t = thick(v), off = lerp(-0.28 * t, 0.72 * t, w);
  // (the left of the wing is +x: the body faces +z)
  const pull = (dl * smooth(-0.4, 1, u) + dr * smooth(-0.4, 1, -u)) * Math.pow(clamp((v - 0.55) / 0.45, 0, 1), 2) * 0.75;
  const n = off - pull; // along the arc's normal (outwards = up)
  out.x = ARC_R * sa - sa * n;
  out.y = LINE_H + ARC_R * (ca - 1) + ca * n;
  out.z = CHORD * (0.42 - v);
  return out;
}

function buildCanopy() {
  // Flat-coloured quads (non-indexed): top, bottom, the two tip ribs.
  const params = [], colors = [];
  const nu = CELLS * 2;
  const quad = (p, c) => { for (const i of [0, 1, 2, 0, 2, 3]) { params.push(p[i]); colors.push(c); } };
  for (let iu = 0; iu < nu; iu++) {
    const u0 = -1 + (2 * iu) / nu, u1 = -1 + (2 * (iu + 1)) / nu;
    const col = new THREE.Color(STRIPES[Math.floor(iu / 2)]);
    const under = col.clone().multiplyScalar(0.78);
    for (let iv = 0; iv < SEG_Z; iv++) {
      const v0 = iv / SEG_Z, v1 = (iv + 1) / SEG_Z;
      quad([[u0, v0, 1], [u1, v0, 1], [u1, v1, 1], [u0, v1, 1]], col);
      // (the cell mouths at the front underneath: dark openings)
      quad([[u0, v0, 0], [u0, v1, 0], [u1, v1, 0], [u1, v0, 0]], iv === 0 ? new THREE.Color(0x15181c) : under);
    }
  }
  for (const u of [-1, 1]) for (let iv = 0; iv < SEG_Z; iv++) {
    const v0 = iv / SEG_Z, v1 = (iv + 1) / SEG_Z;
    quad([[u, v0, 0], [u, v0, 1], [u, v1, 1], [u, v1, 0]], new THREE.Color(STRIPES[u < 0 ? 0 : CELLS - 1]).multiplyScalar(0.7));
  }
  const n = params.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([colors[i].r, colors[i].g, colors[i].b], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.userData.params = params;
  // The suspension lines: four rows from the underside down to the risers
  // at his shoulders, the left half of the wing to the left riser.
  const attach = [];
  for (let k = 0; k <= 10; k++) for (const v of [0.06, 0.32, 0.58, 0.86]) attach.push([-1 + k / 5, v]);
  const lpos = new Float32Array(attach.length * 6);
  const lgeo = new THREE.BufferGeometry();
  lgeo.setAttribute('position', new THREE.BufferAttribute(lpos, 3));
  lgeo.userData.attach = attach;
  return { geo, lgeo };
}

const _p = { x: 0, y: 0, z: 0 };
function shapeCanopy(geo, lgeo, dl, dr) {
  const P = geo.attributes.position.array, params = geo.userData.params;
  for (let i = 0; i < params.length; i++) {
    const q = params[i];
    wingPoint(q[0], q[1], q[2], dl, dr, _p);
    P[i * 3] = _p.x; P[i * 3 + 1] = _p.y; P[i * 3 + 2] = _p.z;
  }
  geo.attributes.position.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const L = lgeo.attributes.position.array, at = lgeo.userData.attach;
  for (let i = 0; i < at.length; i++) {
    const [u, v] = at[i];
    wingPoint(u, v, 0, dl, dr, _p);
    L[i * 6] = _p.x; L[i * 6 + 1] = _p.y; L[i * 6 + 2] = _p.z;
    L[i * 6 + 3] = u >= 0 ? 0.17 : -0.17; L[i * 6 + 4] = 0.12; L[i * 6 + 5] = -0.04;
  }
  lgeo.attributes.position.needsUpdate = true;
  lgeo.computeBoundingSphere();
}

function targetTexture() {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d'), m = S / 2;
  const ring = (r, col) => { x.beginPath(); x.arc(m, m, r, 0, Math.PI * 2); x.fillStyle = col; x.fill(); };
  ring(m - 2, 'rgba(250,250,245,0.92)');
  ring(m * 0.84, 'rgba(210,40,28,0.95)');
  ring(m * 0.66, 'rgba(250,250,245,0.95)');
  ring(m * 0.48, 'rgba(210,40,28,0.95)');
  ring(m * 0.3, 'rgba(250,250,245,0.95)');
  ring(m * 0.12, 'rgba(210,40,28,1)');
  x.strokeStyle = 'rgba(30,30,30,0.6)'; x.lineWidth = 2;
  x.beginPath(); x.moveTo(m, 6); x.lineTo(m, S - 6); x.moveTo(6, m); x.lineTo(S - 6, m); x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Hidden copies for the shader warmup (render/warmup.js).
export function paraWarmMeshes() {
  const { geo, lgeo } = buildCanopy();
  shapeCanopy(geo, lgeo, 0, 0);
  return [new THREE.Mesh(geo, CANOPY_MAT), new THREE.LineSegments(lgeo, LINE_MAT), new THREE.Mesh(new THREE.CircleGeometry(1, 8), TARGET_MAT), new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), FLARE_MAT)];
}

export class Parachute {
  constructor(game) {
    this.game = game;
    const { geo, lgeo } = buildCanopy();
    this.geo = geo; this.lgeo = lgeo;
    this.dl = 0; this.dr = 0; this.shaped = null;
    shapeCanopy(geo, lgeo, 0, 0);
    this.wing = new THREE.Mesh(geo, CANOPY_MAT);
    this.wing.castShadow = true;
    this.lines = new THREE.LineSegments(lgeo, LINE_MAT);
    this.rig = new THREE.Group();
    this.rig.add(this.wing, this.lines);
    this.rig.visible = false;
    this.rig.frustumCulled = false;
    game.scene.add(this.rig);
    // The target on Bellecour and its flare (placed on the first jump).
    TARGET_MAT.map = targetTexture();
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(TARGET_R, 40).rotateX(-Math.PI / 2), TARGET_MAT);
    this.disc.receiveShadow = true;
    this.flare = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.32, 8), FLARE_MAT);
    this.flare.rotation.z = 1.2;
    this.disc.visible = this.flare.visible = false;
    game.scene.add(this.disc, this.flare);
    this.target = null;
    this.drop = null; // the canopy left lying after a landing
    this.pack = null; // the container on his back
    this.smokeT = 0;
    this.wasSky = false;
  }

  // Busted, killed, a new game.
  reset() {
    const pl = this.game.player;
    if (pl) { pl.sky = null; pl.chute = false; }
    this.takeOff();
    this.rig.visible = false;
    this.drop = null;
    this.showTarget(false);
    if (this.wasSky) { this.game.hud.progress(null); this.wasSky = false; }
    this.game.audio.wind && this.game.audio.wind(0, 0);
  }

  // ---- The parachute itself --------------------------------------------
  // Into the helicopter: a parachute under the seat, worn.
  equip() {
    const g = this.game, pl = g.player;
    pl.chute = true;
    this.wear();
    if (!g.stats.chuteTold) {
      g.stats.chuteTold = true;
      setTimeout(() => { if (pl.vehicle && pl.vehicle.isHeli) g.hud.toast('Un parachute sous le siège : en vol, F pour sauter, Espace pour l’ouvrir.'); }, 7000);
    }
  }

  wear() {
    const pl = this.game.player;
    if (this.pack || !pl.h || !pl.chute) return;
    if (this.game.bankJob && this.game.bankJob.bag) return; // (the holdall is on his back)
    this.pack = { carry: pl.h.addCarry('back', PACK_COL), h: pl.h };
  }

  takeOff() {
    const P = this.pack;
    if (!P) return;
    const C = P.h && P.h.carry, i = C ? C.indexOf(P.carry) : -1;
    if (i >= 0) C.splice(i, 1);
    P.carry.mesh.removeFromParent();
    this.pack = null;
  }

  // The level he would come down on at (x, z): a roof (at its real height),
  // the river, the street.
  surface(x, z) {
    const w = this.game.world, t = w.grid.type(x, z);
    if (t === T.BUILD) return w.roofTops ? w.roofTops.top(x, z) : ROOF;
    if (t === T.WATER && riverAt(x, z, 0.2)) return WATER_Y;
    return 0;
  }

  // Out of the door in flight (helis.js): a fall, with or without a canopy.
  bail(pl, from) {
    const g = this.game;
    if (this.surface(pl.x, pl.z) > pl.y - 0.3) { pl.x = from.x; pl.z = from.z; }
    pl.sky = { phase: 'free', t: 0, vx: from.vx * 0.9, vz: from.vz * 0.9, vy: Math.max(-2, from.vy) + 1.2, y0: pl.y, roll: 0, pose: 0, flare: FLARE_S, openT: 0, high: pl.y > 80 };
    pl.heading = from.heading;
    pl.prone = null; pl.onCar = null; pl.shield = null;
    pl.h.root.rotation.set(0, pl.heading, 0);
    pl.h.gun.visible = false;
    g.stats.paraJumps = (g.stats.paraJumps || 0) + 1;
    g.audio.noiseBurst(0.4, 900, 0.18);
    this.drop = null;
    this.rig.visible = false;
    if (pl.sky.high) {
      this.placeTarget();
      if (this.target) this.showTarget(true);
    }
    if (!g.stats.skyTold) {
      g.stats.skyTold = true;
      g.hud.toast(pl.chute ? 'Chute libre : Z pour piquer, S pour freiner, Q/D pour tourner, Espace pour ouvrir le parachute.' : 'Pas de parachute !');
    }
    if (pl.sky.high && this.target && !this.toldTarget) {
      this.toldTarget = true;
      setTimeout(() => { if (pl.sky) g.hud.toast('Une cible d’atterrissage vous attend place Bellecour (fumigène orange) : posez-vous dessus pour une prime.'); }, 4500);
    }
  }

  // The player's frame while he is in the air (player.update hands over).
  updatePlayer(pl, dt) {
    const g = this.game, input = g.input, S = pl.sky;
    S.t += dt;
    // (nothing else reacts to the door and action keys up here)
    const space = input.hit('Space') || (input.clicked & 1);
    for (const k of ['KeyE', 'KeyF', 'Enter', 'KeyX', 'KeyC']) input.pressed.delete(k);
    const p = input.throttle(), st = input.steer();
    const W = this.wind();
    if (S.phase === 'free') {
      if (space && pl.chute) this.open(pl);
      // Belly to earth: about 50 m/s at the end; head down 68, flat and
      // braking 43. Tracking forward with Z.
      const vt = 50 + 18 * Math.max(0, p) - 7 * Math.max(0, -p);
      const sv = S.vy / vt;
      S.vy += (-G + G * sv * Math.abs(sv)) * dt;
      pl.heading += st * 1.7 * dt;
      const hs = 3 + 15 * Math.max(0, p);
      this.steerAir(S, pl.heading, hs, W, 0.55, dt);
      S.pose = lerp(S.pose, Math.max(0, p), Math.min(1, dt * 3));
      S.roll = lerp(S.roll, -st * 0.45, Math.min(1, dt * 3));
    } else if (S.phase === 'open') {
      S.openT += dt;
      const k = clamp(S.openT / OPEN_T, 0, 1);
      if (S.openT > 0.45 && !S.snapped) {
        S.snapped = true;
        g.cam.shake = Math.max(g.cam.shake || 0, 0.35);
        g.audio.noiseBurst(0.3, 420, 0.4);
        g.audio.noiseBurst(0.15, 2200, 0.12, 0.7, 'highpass');
      }
      // (the lines stretch, then the wing bites: a hard slow-down)
      const bite = S.openT > 0.45 ? 6 * k * k : 0;
      S.vy = lerp(S.vy, -5, Math.min(1, dt * bite));
      if (S.vy > -5 && bite) S.vy = Math.min(S.vy, -4);
      if (S.openT < 0.45) S.vy -= G * 0.6 * dt;
      pl.heading += st * 0.5 * dt;
      this.steerAir(S, pl.heading, 9, W, bite * 0.4, dt);
      S.pose = lerp(S.pose, 0, Math.min(1, dt * 4));
      S.roll = lerp(S.roll, 0, Math.min(1, dt * 3));
      if (S.openT >= OPEN_T) { S.phase = 'canopy'; S.flare = FLARE_S; this.tellCanopy(); }
    } else {
      // Flying the wing.
      const flaring = input.key('Space') || (input.buttons & 1) !== 0;
      let air = 9 + 3 * Math.max(0, p) - 4 * Math.max(0, -p);
      let sink = 4.6 + 2.6 * Math.max(0, p) - 1.3 * Math.max(0, -p) + 1.7 * Math.abs(st);
      if (flaring && S.flare > 0) { S.flare -= dt; air = 3.2; sink = 1.1; S.flared = (S.flared || 0) + dt; }
      else if (flaring) { air = 2; sink = 7.5; S.stall = true; } // (held too long: the wing stalls)
      else { S.flare = Math.min(FLARE_S, S.flare + dt * 0.35); S.stall = false; if (S.flared) S.flared = Math.max(0, S.flared - dt * 2); }
      pl.heading += st * 0.95 * dt;
      S.vy = lerp(S.vy, -sink, Math.min(1, dt * 2.2));
      this.steerAir(S, pl.heading, air, W, 1.6, dt);
      S.roll = lerp(S.roll, -st * 0.38, Math.min(1, dt * 2.5));
      const fl = flaring && S.flare > 0 ? 1 : flaring ? 1 : 0;
      this.dl = lerp(this.dl, Math.max(fl, st > 0 ? st : 0, p < 0 ? -p * 0.5 : 0), Math.min(1, dt * 6));
      this.dr = lerp(this.dr, Math.max(fl, st < 0 ? -st : 0, p < 0 ? -p * 0.5 : 0), Math.min(1, dt * 6));
    }
    this.move(pl, S, dt);
    if (!pl.sky) return true;
    // The body.
    pl.speed = Math.hypot(S.vx, S.vz);
    pl.vx = S.vx; pl.vz = S.vz; pl.vy = S.vy;
    const h = pl.h;
    h.paraL = this.dl; h.paraR = this.dr;
    h.animate(dt, pl.speed, S.phase === 'free' ? 'skyfall' : 'canopy', S.phase === 'free' ? S.pose : S.phase === 'open' ? clamp(S.openT / OPEN_T, 0, 1) : 1);
    h.root.position.set(pl.x, pl.y, pl.z);
    h.root.rotation.set(0, pl.heading, S.roll, 'YXZ');
    h.gun.visible = false;
    pl.stamina = Math.min(1, pl.stamina + dt * 0.2);
    return true;
  }

  // The air velocity eased towards the heading at that speed, plus the wind.
  steerAir(S, heading, speed, W, rate, dt) {
    const tx = Math.sin(heading) * speed + W.x, tz = Math.cos(heading) * speed + W.z;
    const k = Math.min(1, dt * rate);
    S.vx = lerp(S.vx, tx, k); S.vz = lerp(S.vz, tz, k);
  }

  wind() {
    const w = this.game.weather, a = w ? w.windA || 0 : 0;
    const s = (w && w.state === 'orage' ? 4 : w && w.state === 'pluie' ? 2.4 : 1.3) * (0.8 + 0.2 * Math.sin(this.game.time * 0.21));
    return { x: Math.cos(a) * s, z: Math.sin(a) * s };
  }

  open(pl) {
    const g = this.game, S = pl.sky;
    S.phase = 'open'; S.openT = 0; S.snapped = false;
    pl.chute = false;
    this.dl = this.dr = 0.6;
    this.rig.visible = true;
    this.rig.scale.set(0.1, 0.12, 0.1);
    this.wing.material.opacity = 1; LINE_MAT.opacity = 0.85;
    g.audio.noiseBurst(0.25, 1500, 0.16, 0.6, 'highpass');
    g.stats.chutes = (g.stats.chutes || 0) + 1;
  }

  tellCanopy() {
    const g = this.game;
    if (g.stats.canopyTold) return;
    g.stats.canopyTold = true;
    g.hud.toast('Parachute ouvert : Q/D pour virer, Z pour accélérer, S pour freiner. Espace maintenu juste avant le sol : l’arrondi.');
  }

  // A step of the body through the air: walls, roofs, the river, the street.
  move(pl, S, dt) {
    const g = this.game;
    const nx = pl.x + S.vx * dt, nz = pl.z + S.vz * dt, ny = pl.y + S.vy * dt;
    const here = this.surface(pl.x, pl.z), there = this.surface(nx, nz);
    if (there > ny + 0.05 && there > here + 0.5) {
      // A wall on the way down (a facade, the quay wall from the river).
      const hs = Math.hypot(S.vx, S.vz);
      S.vx *= -0.25; S.vz *= -0.25;
      pl.y = ny;
      if (hs > 4) {
        g.audio.punch && g.audio.punch(pl.x, pl.z);
        g.cam.shake = Math.max(g.cam.shake || 0, 0.3);
        pl.hurt(Math.max(0, hs - 4) * 4);
        if (S.phase !== 'free' && hs > 8.5) this.collapse(pl);
      }
      if (pl.y <= here) this.touch(pl, here);
      return;
    }
    // The big wheel on Bellecour in its season (the rim in the plane x = its
    // centre, the A-frame legs): the body, or the wing over him.
    if (this.wheelHit(nx, ny, nz, S.phase !== 'free')) {
      const hs = Math.hypot(S.vx, S.vz);
      S.vx *= -0.3; S.vz *= -0.3;
      pl.y = ny;
      g.audio.crash && g.audio.crash(Math.min(12, hs + 2), pl.x, pl.z);
      g.cam.shake = Math.max(g.cam.shake || 0, 0.3);
      pl.hurt(4 + hs * 2);
      if (S.phase !== 'free') this.collapse(pl, 'La voile s’est prise dans la grande roue !');
      return;
    }
    pl.x = nx; pl.z = nz; pl.y = ny;
    const fl = this.surface(pl.x, pl.z);
    if (pl.y <= fl) this.touch(pl, fl);
  }

  wheelHit(x, y, z, wing) {
    const W = this.game.world.bellecour && this.game.world.bellecour.wheel;
    if (!W || !W.present) return false;
    const dx = Math.abs(x - W.x);
    if (dx > 6) return false;
    const pts = wing ? [[y + 0.9, 0.8], [y + 1.42 + LINE_H, SPAN / 2]] : [[y + 0.9, 0.8]];
    for (const [py, half] of pts) {
      if (dx > 4.5 + half * 0.5) continue;
      const dz = z - W.z, dy = py - W.H;
      if (Math.hypot(dy, dz) < W.R + 1.4) return true;
      if (py < W.H && Math.abs(dz) < 12 * (1 - py / W.H) + 1.5) return true;
    }
    return false;
  }

  // The wing hit a wall hard: folded, he falls.
  collapse(pl, why = 'La voile s’est repliée contre la façade !') {
    const g = this.game, S = pl.sky;
    S.phase = 'free';
    this.leaveCanopy(pl.x, pl.y, pl.z, true);
    g.hud.toast(why);
  }

  // Down.
  touch(pl, fl) {
    const g = this.game, S = pl.sky;
    const down = Math.max(0, -S.vy), hs = Math.hypot(S.vx, S.vz);
    const wasCanopy = S.phase === 'canopy';
    pl.y = Math.max(fl, 0);
    pl.sky = null;
    pl.vy = 0;
    if (this.wasSky) { g.hud.progress(null); this.wasSky = false; }
    if (g.audio.wind) g.audio.wind(0, 0);
    this.showTarget(false);
    const roof = fl > 0.5;
    // In the river: a swim; the canopy sinks.
    if (fl < 0) {
      pl.y = WATER_Y - 0.3;
      pl.swim = true;
      pl.vx = S.vx * 0.2; pl.vz = S.vz * 0.2;
      if (g.river) g.river.splash(pl.x, pl.z, down > 20 ? 2 : 1.4);
      if (down > 38) pl.hurt(60);
      if (this.rig.visible) this.leaveCanopy(pl.x, WATER_Y + 0.1, pl.z);
      this.takeOff();
      pl.h.root.rotation.set(0, pl.heading, 0);
      g.peds.spectate(pl.x, pl.z, 30, 3);
      return;
    }
    if (this.rig.visible) this.leaveCanopy(pl.x, pl.y, pl.z);
    this.takeOff();
    pl.h.root.rotation.set(0, pl.heading, 0);
    pl.h.body.rotation.set(0, 0, 0); pl.h.body.position.set(0, 0, 0);
    // A fall nothing slowed: past ~21 m/s, the end.
    const fatal = down >= 21;
    if (fatal) {
      if (roof) { const q = g.grid.landing(pl.x, pl.z); if (q) { pl.x = q.x; pl.z = q.z; } pl.y = 0; }
      g.audio.crash(20, pl.x, pl.z);
      g.peds.spectate(pl.x, pl.z, 30, 3);
      pl.hurt(999);
      return;
    }
    let hard = false;
    if (wasCanopy && down < 3.4 && hs < 6.5) {
      // Flared well: a stand-up landing, a couple of steps.
      pl.vx = S.vx * 0.5; pl.vz = S.vz * 0.5; pl.speed = Math.hypot(pl.vx, pl.vz);
      pl.h.land = { t: 0, k: 0.35 };
    } else if (down < 6.5 && hs < 10) {
      pl.vx = S.vx * 0.6; pl.vz = S.vz * 0.6; pl.speed = Math.hypot(pl.vx, pl.vz);
      pl.h.land = { t: 0, k: 0.8 };
      if (down > 4.5) pl.hurt(down * 1.5);
    } else {
      // Too fast: a tumble along the ground.
      hard = true;
      const dmg = Math.max(0, down - 5) * 6.5 + Math.max(0, hs - 8) * 2;
      const kd = !roof && pl.knockDown({ x: S.vx * 0.6, y: 0.6, z: S.vz * 0.6 }, 1);
      if (!kd) pl.h.land = { t: 0, k: 1 };
      pl.hurt(dmg);
    }
    g.audio.tone && g.audio.tone(90, 0.14, 0.08, 'triangle');
    g.peds.spectate(pl.x, pl.z, 26, 3);
    if (pl.dead) return;
    // The bonus on Bellecour.
    if (this.target && S.high && wasCanopy && !roof) this.score(pl, hard);
    // On a roof, or in a closed courtyard: down the stairs, out by the door.
    const q = g.grid.landing(pl.x, pl.z);
    if (roof || (q && q.moved && dist(q.x, q.z, pl.x, pl.z) > 2.5)) {
      this.leaving = true;
      setTimeout(() => g.hud.fade(0.9, () => {
        this.leaving = false;
        if (pl.dead || pl.vehicle || g.interior || pl.sky) return;
        if (pl.rag) { pl.rag.dispose(); pl.rag = null; pl.getup = null; }
        pl.y = 0; pl.vx = pl.vz = 0; pl.speed = 0;
        g.safeGround.land(pl, roof ? 'parachute, toit' : 'parachute, cour');
        if (g.police.wanted > 0) g.police.lastSeen = { x: pl.x, z: pl.z };
        if (roof) g.hud.toast('Vous redescendez du toit par la cage d’escalier.');
      }), 1400);
    } else if (q && q.moved) {
      // (a step off a lamp post, a bench: just moved)
      pl.x = q.x; pl.z = q.z;
    }
  }

  // The canopy let go: it settles where it is, folds and fades.
  leaveCanopy(x, y, z, folded = false) {
    const r = this.rig;
    r.updateMatrixWorld();
    this.drop = { t: 0, y0: r.position.y, y1: y + 0.2, folded, sx: r.scale.x, sy0: r.scale.y, sz0: r.scale.z, rx0: r.rotation.x, water: y < 0 };
    if (folded) { const s = this.surface(x, z); this.drop.y1 = (s > 0.5 ? s : Math.max(s, s < 0 ? s : 0)) + 0.2; }
  }

  score(pl, hard) {
    const g = this.game, T0 = this.target, d = dist(pl.x, pl.z, T0.x, T0.z);
    const best = g.stats.paraBest;
    if (best === undefined || d < best) g.stats.paraBest = Math.round(d * 10) / 10;
    let prize = 0, title = '';
    if (d < 1.5) { prize = 1000; title = 'EN PLEIN CENTRE'; }
    else if (d < 4) { prize = 500; title = 'ATTERRISSAGE PRÉCIS'; }
    else if (d < 8) { prize = 250; title = 'DANS LA CIBLE'; }
    else if (d < 25) { prize = 50; title = 'PRÈS DE LA CIBLE'; }
    if (!prize) return;
    if (hard) prize = Math.round(prize / 2);
    g.money += prize;
    g.audio.cash && g.audio.cash();
    g.hud.big(title, `À ${d.toFixed(1).replace('.', ',')} m du centre · +${formatMoney(prize)}`, 4);
  }

  // ---- The target ------------------------------------------------------
  // A clear disc of the square's gravel, away from the helicopter's pad.
  placeTarget() {
    if (this.target) return this.target;
    const grid = this.game.grid;
    if (!grid) return null;
    const ok = (x, z) => {
      for (let r = 0; r <= TARGET_R; r += 1.5) for (let a = 0; a < Math.PI * 2; a += r ? 0.5 / Math.max(1, r / 3) : 7) {
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, t = grid.type(px, pz);
        if (!(t === T.PLAZA || t === T.OPEN || t === T.GRASS)) return false;
        if (grid.reachable && !grid.reachable(px, pz)) return false;
      }
      return true;
    };
    for (const r of [22, 30, 38, 46, 56]) for (let k = 0; k < 16; k++) {
      const a = 2.6 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
      const x = PAD.x + Math.cos(a) * r, z = PAD.z + Math.sin(a) * r;
      if (ok(x, z)) { this.target = { x, z }; return this.target; }
    }
    return null;
  }

  showTarget(on) {
    const T0 = this.target;
    on = !!(on && T0);
    this.disc.visible = this.flare.visible = on;
    if (!on) return;
    this.disc.position.set(T0.x, 0.035, T0.z);
    this.flare.position.set(T0.x + TARGET_R + 0.8, 0.06, T0.z);
  }

  // ---- Each frame (after the camera) -------------------------------------
  update(dt) {
    const g = this.game, pl = g.player, S = pl.sky;
    // Back in a helicopter with a pack, or a new body (outfit change).
    if (pl.chute && (!this.pack || this.pack.h !== pl.h)) { this.takeOff(); this.wear(); }
    if (!pl.chute && !S && this.pack) this.takeOff();
    this.updateRig(dt, pl, S);
    if (this.disc.visible) this.updateFlare(dt);
    if (!S) return;
    // Height above what is under him, the HUD.
    const alt = Math.max(0, pl.y - Math.max(0, this.surface(pl.x, pl.z)));
    this.wasSky = true;
    g.hud.progress(`Altitude ${Math.round(alt)} m`, clamp(alt / 240, 0, 1));
    if (S.phase === 'free') {
      if (!pl.chute) g.hud.help(alt < 60 ? 'Pas de parachute !' : 'Chute libre — Q/D : tourner · Z : piquer · S : freiner');
      else if (alt < 110 && S.vy < -25) g.hud.help('OUVREZ LE PARACHUTE ! (Espace)');
      else g.hud.help('Espace : ouvrir le parachute · Q/D : tourner · Z : piquer · S : freiner');
    } else if (S.phase === 'open') g.hud.help('');
    else {
      g.hud.help(S.stall ? 'Décrochage ! Relâchez Espace' : alt < 14 ? 'Espace maintenu : arrondi !' : 'Q/D : virer · Z : accélérer · S : freiner · Espace maintenu : arrondi');
    }
    if (g.audio.wind) {
      const sp = Math.hypot(S.vx, S.vz, S.vy);
      g.audio.wind(clamp(sp / 55, 0, 1) * (S.phase === 'free' ? 1 : 0.45), clamp(sp / 60, 0, 1), S.phase === 'free' ? 0 : 1);
    }
  }

  updateRig(dt, pl, S) {
    const r = this.rig;
    if (S && (S.phase === 'open' || S.phase === 'canopy')) {
      // Over his shoulders, banked with him; the wing swings in a turn.
      const k = clamp(S.openT / OPEN_T, 0, 1);
      if (S.phase === 'open') {
        const ly = S.openT < 0.45 ? lerp(0.12, 1, S.openT / 0.45) : 1;
        const kk = clamp((S.openT - 0.35) / (OPEN_T - 0.35), 0, 1);
        const sw = kk < 1 ? 1 + Math.sin(kk * Math.PI * 2.2) * 0.12 * (1 - kk) : 1;
        const sx = lerp(0.1, 1, 1 - Math.pow(1 - kk, 3)) * sw;
        r.scale.set(sx, ly, lerp(0.15, 1, kk));
      } else r.scale.set(1, 1, 1);
      r.position.set(pl.x, pl.y + 1.42, pl.z);
      r.rotation.set(-0.1 * k, pl.heading, S.roll * 0.6, 'YXZ');
      r.visible = true;
      if (Math.abs(this.dl - (this.shaped ? this.shaped[0] : -1)) > 0.02 || Math.abs(this.dr - (this.shaped ? this.shaped[1] : -1)) > 0.02) {
        shapeCanopy(this.geo, this.lgeo, this.dl, this.dr);
        this.shaped = [this.dl, this.dr];
      }
      return;
    }
    const D = this.drop;
    if (D) {
      // Let go: it sinks to the ground (or the water), folds and fades.
      // (it swings down behind him about the risers, the chord flattened
      // on the ground: a crescent lying there with its lines)
      D.t += dt;
      const k = clamp(D.t / 1.8, 0, 1), e = k * k * (3 - 2 * k);
      r.position.y = lerp(D.y0, D.y1, e);
      r.rotation.x = lerp(D.rx0, -Math.PI / 2, k * k);
      r.scale.z = lerp(D.sz0, 0.12, e);
      r.scale.y = lerp(D.sy0, D.folded ? 0.45 : 0.92, e);
      r.scale.x = lerp(D.sx, D.folded ? 0.35 : 0.85, e);
      const fade = clamp((D.t - (D.water ? 2.5 : 5)) / 2, 0, 1);
      this.wing.material.opacity = 1 - fade;
      LINE_MAT.opacity = 0.85 * (1 - fade);
      if (fade >= 1) { this.drop = null; r.visible = false; this.wing.material.opacity = 1; LINE_MAT.opacity = 0.85; }
      return;
    }
    if (r.visible) r.visible = false;
  }

  updateFlare(dt) {
    const g = this.game;
    if ((this.smokeT -= dt) > 0) return;
    this.smokeT = 0.11;
    const fx = g.effects, W = this.wind(), f = this.flare.position;
    const m = fx.sprite(0xff8a3a, 0.7, false, true), mat = m.material;
    m.position.set(f.x, 0.3, f.z);
    const vy = 1.4 + rand() * 0.8, s0 = 0.5 + rand() * 0.3;
    fx.add(m, 4.5, (it, k, dt2) => {
      m.position.y += vy * dt2 * (0.4 + k * 0.6);
      m.position.x += W.x * 0.8 * dt2; m.position.z += W.z * 0.8 * dt2;
      m.scale.setScalar(s0 * (1 + (1 - k) * 6));
      mat.opacity = 0.62 * Math.min(1, k * 1.3);
    });
  }

  drawMinimap(dot, flash) {
    if (!this.disc.visible || !this.target) return;
    dot(this.target.x, this.target.z, flash ? 7 : 5.5, '#ff7a1a', '#ffffff');
  }
}
