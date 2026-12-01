// People: rounded bodies (lathe torso, capsule limbs with elbows and knees,
// a face with eyes, brows, nose, mouth and ears, several hairstyles and
// clothes), coloured per vertex so that every person shares one material.
// One mesh per bone, animated by a procedural walk/run/aim/fall rig.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rand } from '../util.js';

// One material for everybody: colours live in the vertices.
const BODY_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _c = new THREE.Color();

// Base shapes, built once.
const BASE = {
  sphere: new THREE.SphereGeometry(1, 16, 12),
  sphereLo: new THREE.SphereGeometry(1, 10, 8),
  cap: new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
  capBack: new THREE.SphereGeometry(1, 16, 10, Math.PI * 0.15, Math.PI * 1.7, 0, Math.PI * 0.62),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cone: new THREE.CylinderGeometry(0.55, 1, 1, 16, 1, true),
  box: new THREE.BoxGeometry(1, 1, 1),
};
for (const k of Object.keys(BASE)) { BASE[k].deleteAttribute('uv'); }

function lathe(points, segs = 16) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  g.deleteAttribute('uv');
  return g;
}

// A part: base geometry, colour, position, rotation, scale. Indexed and
// non-indexed parts are normalised so they can be merged.
function part(geo, color, px = 0, py = 0, pz = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  let g = geo.clone();
  if (g.index) g = g.toNonIndexed();
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _m.compose(_p.set(px, py, pz), _q, _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  _c.set(color);
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Capsule from y=0 down to y=-len, radius r.
const capCache = new Map();
function limbPart(len, r, color, flatZ = 1) {
  const k = `${len}|${r}`;
  let g = capCache.get(k);
  if (!g) {
    g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 4, 12);
    g.deleteAttribute('uv');
    capCache.set(k, g);
  }
  return part(g, color, 0, -len / 2, 0, 1, 1, flatZ);
}

function mesh(parts) {
  const m = new THREE.Mesh(mergeGeometries(parts.filter(Boolean)), BODY_MAT);
  m.castShadow = true;
  m.receiveShadow = true;
  for (const p of parts) p && p.dispose();
  return m;
}

const SKIN = [0xf1c9a5, 0xe0ac87, 0xc68c64, 0x8d5a3b, 0x5d3a26, 0xf5d6bd, 0xd9a27e, 0xb07850];
const HAIR = [0x2b1d14, 0x4a2f1c, 0x8a6a3c, 0xc9a86a, 0x151515, 0x777777, 0x6b3a1e, 0xb8b2a8];
const TOPS = [0x2e4a7a, 0x7a2e2e, 0x3d6b45, 0xd0c8b8, 0x222222, 0x8a6aa8, 0xc98a2e, 0x4f8fa8, 0xa83f6b, 0x666e73, 0xf0ede6, 0x1f3b4d, 0xb5651d];
const JACKETS = [0x1b1f2a, 0x3b2f2a, 0x5b4a3a, 0x24364f, 0x4a4f3a, 0x111111, 0x7a6a58, 0x8a2f2f];
const BOTTOMS = [0x1f2a44, 0x2b2b2b, 0x4a3f35, 0x6b6f75, 0x334455, 0x8a7a60, 0x2a3550, 0xc8b48a];
const SHOES = [0x111111, 0xf0f0f0, 0x5d4037, 0x2a2a2a, 0x8a2f2f, 0x1f3b6b];

export function randomOutfit() {
  const female = rand() < 0.5;
  const legs = female ? rand.pick(['pants', 'pants', 'skirt', 'shorts']) : rand.pick(['pants', 'pants', 'pants', 'shorts']);
  return {
    female,
    skin: rand.pick(SKIN), hair: rand.pick(HAIR), top: rand.pick(TOPS), bottom: rand.pick(BOTTOMS),
    shoes: rand.pick(SHOES),
    hat: rand() < 0.1 ? rand.pick(TOPS) : null,
    hairStyle: female ? rand.pick(['long', 'long', 'bun', 'short']) : rand.pick(['short', 'short', 'buzz', 'bald', 'long']),
    beard: !female && rand() < 0.3,
    sleeves: rand() < 0.45 ? 'short' : 'long',
    jacket: rand() < 0.4 ? rand.pick(JACKETS) : null,
    legs,
    bag: rand() < 0.2 ? rand.pick(JACKETS) : null,
    build: rand.range(0.94, 1.06),
  };
}

export const PLAYER_OUTFIT = { skin: 0xe8b996, hair: 0x2b1d14, top: 0xe0559a, bottom: 0x2a3550, shoes: 0xf2f2f2, hat: null, hairStyle: 'short', sleeves: 'long', hood: true, legs: 'pants' };
export const COP_OUTFIT = { skin: 0xe0ac87, hair: 0x2b1d14, top: 0x1d2d5c, bottom: 0x16203f, shoes: 0x111111, hat: 0x0f1834, cop: true, hairStyle: 'buzz', sleeves: 'long', legs: 'pants' };

function shade(hex, k) {
  _c.set(hex);
  _c.multiplyScalar(k);
  return _c.getHex();
}

export class Humanoid {
  constructor(outfit, scale = 1) {
    const o = { hairStyle: 'short', sleeves: 'long', legs: 'pants', ...outfit };
    this.outfit = outfit;
    const F = !!o.female;
    const root = new THREE.Group();
    const body = new THREE.Group(); // tilts when falling
    root.add(body);
    const skin = o.skin, top = o.top, bot = o.bottom, hairC = o.hair;
    const coat = o.jacket ?? null;
    const sleeveC = coat ?? top;

    // Hips at y=0.95.
    const hips = new THREE.Group();
    hips.position.y = 0.95;
    body.add(hips);

    // Torso: lathe, elliptical section. Narrow waist, chest, shoulders.
    const sw = F ? 0.88 : 1;
    const torsoProfile = F
      ? [[0.0, -0.02], [0.15, -0.02], [0.155, 0.06], [0.13, 0.2], [0.15, 0.34], [0.16, 0.44], [0.155, 0.52], [0.11, 0.58], [0.05, 0.62], [0.0, 0.62]]
      : [[0.0, -0.02], [0.155, -0.02], [0.16, 0.08], [0.155, 0.22], [0.175, 0.36], [0.19, 0.47], [0.18, 0.54], [0.12, 0.6], [0.05, 0.63], [0.0, 0.63]];
    const torsoParts = [part(lathe(torsoProfile), top, 0, 0.02, 0, 1, 1, 0.62)];
    if (coat) {
      // Open jacket: a slightly larger shell, the shirt shows in front.
      const shell = torsoProfile.map(([r, y]) => [r ? r + 0.014 : 0, y]);
      torsoParts.push(part(lathe(shell), coat, 0, 0.02, -0.004, 1, 1, 0.62));
      torsoParts.push(part(BASE.box, top, 0, 0.32, 0.098, 0.09, 0.5, 0.012));
      torsoParts.push(part(BASE.box, shade(coat, 0.8), -0.05, 0.53, 0.09, 0.05, 0.08, 0.02, 0, 0, 0.5));
      torsoParts.push(part(BASE.box, shade(coat, 0.8), 0.05, 0.53, 0.09, 0.05, 0.08, 0.02, 0, 0, -0.5));
    }
    if (o.hood) {
      torsoParts.push(part(BASE.sphereLo, shade(top, 0.9), 0, 0.6, -0.08, 0.13, 0.08, 0.09));
      torsoParts.push(part(BASE.box, 0xf0f0f0, -0.035, 0.42, 0.1, 0.008, 0.16, 0.008));
      torsoParts.push(part(BASE.box, 0xf0f0f0, 0.035, 0.42, 0.1, 0.008, 0.16, 0.008));
      torsoParts.push(part(BASE.box, shade(top, 0.85), 0, 0.2, 0.1, 0.2, 0.1, 0.01));
    }
    // Neck.
    torsoParts.push(part(BASE.cyl, skin, 0, 0.66, 0.005, 0.048, 0.1, 0.05));
    // Pelvis and belt.
    torsoParts.push(part(BASE.sphere, bot, 0, 0.0, 0, F ? 0.17 : 0.16, 0.11, 0.105));
    torsoParts.push(part(BASE.cyl, o.cop ? 0x111111 : shade(bot, 0.6), 0, 0.06, 0, 0.158, 0.04, 0.1));
    if (o.legs === 'skirt') torsoParts.push(part(BASE.cone, bot, 0, -0.14, 0, 0.24, 0.3, 0.16));
    if (o.cop) {
      torsoParts.push(part(BASE.box, 0xd9c36a, 0.08, 0.44, 0.105, 0.05, 0.06, 0.01));
      torsoParts.push(part(BASE.box, 0xd8d8d8, -0.12, 0.47, 0.09, 0.06, 0.02, 0.01));
      torsoParts.push(part(BASE.box, 0x111111, 0.15, 0.02, 0.05, 0.05, 0.12, 0.09));
    }
    if (o.bag) {
      torsoParts.push(part(BASE.box, o.bag, 0, 0.32, -0.15, 0.24, 0.3, 0.1));
      torsoParts.push(part(BASE.box, shade(o.bag, 0.7), -0.1, 0.4, 0.0, 0.025, 0.3, 0.22, 0.2, 0, 0));
      torsoParts.push(part(BASE.box, shade(o.bag, 0.7), 0.1, 0.4, 0.0, 0.025, 0.3, 0.22, 0.2, 0, 0));
    }
    const torso = mesh(torsoParts);
    torso.scale.x = sw;
    hips.add(torso);

    // Head.
    const head = new THREE.Group();
    head.position.y = 0.66;
    hips.add(head);
    const lip = shade(skin, 0.72);
    const hp = [
      part(BASE.sphere, skin, 0, 0.135, 0, 0.105, 0.125, 0.115),
      part(BASE.sphere, skin, 0, 0.075, 0.02, 0.085, 0.075, 0.09),
      part(BASE.sphere, shade(skin, 0.95), 0, 0.12, 0.112, 0.016, 0.026, 0.022),
      part(BASE.sphereLo, shade(skin, 0.95), -0.103, 0.125, -0.005, 0.014, 0.03, 0.022),
      part(BASE.sphereLo, shade(skin, 0.95), 0.103, 0.125, -0.005, 0.014, 0.03, 0.022),
      part(BASE.box, lip, 0, 0.078, 0.104, 0.036, 0.008, 0.01),
    ];
    if (o.mannequin) hp.length = 2; // faceless
    else for (const sx of [-1, 1]) {
      hp.push(part(BASE.sphereLo, 0xf4f1ea, sx * 0.037, 0.148, 0.094, 0.018, 0.012, 0.01));
      hp.push(part(BASE.sphereLo, 0x2a2018, sx * 0.037, 0.148, 0.103, 0.008, 0.008, 0.004));
      hp.push(part(BASE.box, hairC, sx * 0.038, 0.172, 0.1, 0.034, 0.008, 0.012, 0, 0, -sx * 0.12));
    }
    const hs = o.hairStyle;
    if (hs !== 'bald' && !o.hat && !o.cop) {
      const k = hs === 'buzz' ? 1.02 : 1.1;
      hp.push(part(BASE.cap, hairC, 0, 0.13, -0.008, 0.105 * k, 0.13 * k, 0.118 * k, -0.25, 0, 0));
      if (hs !== 'buzz') hp.push(part(BASE.capBack, hairC, 0, 0.14, -0.012, 0.112, 0.135, 0.12, 0, Math.PI, 0));
      if (hs === 'long') {
        hp.push(part(BASE.sphere, hairC, 0, 0.04, -0.075, 0.115, 0.16, 0.06));
        hp.push(part(BASE.sphere, hairC, -0.09, 0.07, -0.02, 0.035, 0.11, 0.06));
        hp.push(part(BASE.sphere, hairC, 0.09, 0.07, -0.02, 0.035, 0.11, 0.06));
      }
      if (hs === 'bun') hp.push(part(BASE.sphere, hairC, 0, 0.225, -0.09, 0.05, 0.045, 0.05));
    }
    if (o.beard) {
      hp.push(part(BASE.sphere, hairC, 0, 0.065, 0.03, 0.09, 0.07, 0.085));
      // Mouth back in front of the beard.
      hp.push(part(BASE.box, lip, 0, 0.082, 0.112, 0.034, 0.008, 0.01));
    }
    if (o.hat || o.cop) {
      const hc = o.hat || 0x0f1834;
      hp.push(part(BASE.cap, hc, 0, 0.14, -0.004, 0.118, 0.12, 0.128, -0.15, 0, 0));
      hp.push(part(BASE.cyl, hc, 0, 0.17, 0, 0.118, 0.05, 0.126));
      hp.push(part(BASE.box, o.cop ? 0x111111 : shade(hc, 0.8), 0, 0.165, 0.13, 0.13, 0.015, 0.09, 0.12, 0, 0));
      if (o.cop) hp.push(part(BASE.box, 0xd9c36a, 0, 0.2, 0.122, 0.03, 0.03, 0.01));
    }
    const headMesh = mesh(hp);
    head.add(headMesh);

    // Limbs. Each joint is a group; meshes hang along -y.
    const arm = (side) => {
      const sh = new THREE.Group();
      sh.position.set(side * (F ? 0.18 : 0.2), 0.535, 0);
      const upperC = o.sleeves === 'short' && !coat ? top : sleeveC;
      const ua = [part(BASE.sphere, upperC, 0, -0.025, 0, 0.062, 0.064, 0.062), limbPart(0.29, F ? 0.046 : 0.053, upperC)];
      if (o.cop) ua.push(part(BASE.box, 0xd9c36a, side * 0.05, -0.08, 0, 0.005, 0.05, 0.05));
      sh.add(mesh(ua));
      const el = new THREE.Group();
      el.position.y = -0.28;
      sh.add(el);
      const foreC = o.sleeves === 'short' && !coat ? skin : sleeveC;
      const fa = [limbPart(0.25, F ? 0.036 : 0.041, foreC)];
      if (foreC !== skin) fa.push(part(BASE.cyl, shade(foreC, 0.85), 0, -0.225, 0, 0.042, 0.03, 0.042));
      // Hand: palm and thumb.
      fa.push(part(BASE.sphere, skin, 0, -0.29, 0.005, 0.036, 0.058, 0.022));
      fa.push(part(BASE.sphereLo, skin, side * -0.028, -0.27, 0.02, 0.012, 0.03, 0.012, 0.3, 0, side * 0.4));
      el.add(mesh(fa));
      hips.add(sh);
      return [sh, el];
    };
    const leg = (side) => {
      const hp2 = new THREE.Group();
      hp2.position.set(side * (F ? 0.092 : 0.09), -0.04, 0);
      const thighC = o.legs === 'skirt' ? skin : bot;
      hp2.add(mesh([limbPart(0.45, F ? 0.07 : 0.075, thighC)]));
      const kn = new THREE.Group();
      kn.position.y = -0.43;
      hp2.add(kn);
      const shinC = o.legs === 'pants' ? bot : skin;
      const sp = [limbPart(0.42, 0.055, shinC)];
      if (o.legs === 'pants') sp.push(part(BASE.cyl, shade(bot, 0.85), 0, -0.37, 0, 0.058, 0.03, 0.06));
      // Shoe: rounded upper and a sole.
      sp.push(part(BASE.sphere, o.shoes, 0, -0.405, 0.04, 0.055, 0.045, 0.12));
      sp.push(part(BASE.box, shade(o.shoes, o.shoes === 0x111111 ? 2.2 : 0.75), 0, -0.44, 0.035, 0.1, 0.02, 0.24));
      kn.add(mesh(sp));
      hips.add(hp2);
      return [hp2, kn];
    };
    [this.armL, this.elbowL] = arm(-1);
    [this.armR, this.elbowR] = arm(1);
    [this.legL, this.kneeL] = leg(-1);
    [this.legR, this.kneeR] = leg(1);

    // Pistol in the right hand (hidden unless armed), pointing along the forearm.
    this.gun = gunMesh();
    this.gun.position.set(0, -0.3, 0.03);
    this.gun.visible = false;
    this.elbowR.add(this.gun);

    root.scale.setScalar(scale * (o.build || 1) * (F ? 0.95 : 1));
    this.root = root;
    this.body = body;
    this.hips = hips;
    this.head = head;
    this.torso = torso;
    this.phase = rand() * 10;
    this.breath = rand() * 10;
    this.fall = 0; // 0 standing → 1 lying
  }

  dispose() {
    this.root.traverse((m) => { if (m.isMesh && m.geometry !== GUN_GEO && !m.userData.shared) m.geometry.dispose(); });
  }

  // Umbrella held in the left hand, canopy kept level over the head.
  setUmbrella(on) {
    if (!on) { if (this.umbrella) this.umbrella.visible = false; return; }
    if (!this.umbrella) {
      const m = new THREE.Mesh(umbrellaGeo(rand.pick(UMB_COLORS)), UMB_MAT);
      m.userData.shared = true;
      m.castShadow = true;
      m.position.set(-0.17, 0.19, 0.34);
      this.hips.add(m);
      this.umbrella = m;
    }
    this.umbrella.visible = true;
  }

  // speed m/s; state: 'idle' | 'walk' | 'run' | 'aim' | 'hands' | 'dead' | 'punch' | 'phone' | 'sit' | 'work' | 'crouch'
  animate(dt, speed, state, punchT = 0) {
    const run = speed > 3.2;
    this.phase += dt * (run ? 11 : 7.5) * Math.min(1.4, Math.max(speed, 0.0) / (run ? 5.5 : 1.5));
    this.breath += dt * 1.6;
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    const amp = speed < 0.1 ? 0 : run ? 0.85 : 0.5;
    if (state === 'dead') this.fall = Math.min(1, this.fall + dt * 3);
    else this.fall = Math.max(0, this.fall - dt * 3);
    this.body.rotation.x = -this.fall * Math.PI / 2;
    this.body.position.y = this.fall * 0.15;
    // Legs: hip swing, knee flex during the swing phase.
    this.legL.rotation.x = s * amp;
    this.legR.rotation.x = -s * amp;
    const kf = run ? 1.5 : 0.9;
    this.kneeL.rotation.x = amp ? 0.08 + Math.max(0, -c) * amp * kf : 0.03;
    this.kneeR.rotation.x = amp ? 0.08 + Math.max(0, c) * amp * kf : 0.03;
    this.legL.rotation.z = this.legR.rotation.z = 0;
    this.hips.position.y = 0.95 + Math.abs(c) * amp * 0.05 - (amp ? 0.02 : 0);
    this.hips.rotation.x = run ? 0.14 : 0;
    this.hips.rotation.y = s * amp * 0.12;
    this.torso.rotation.y = -s * amp * 0.1;
    this.head.rotation.y = s * amp * 0.06;
    this.head.rotation.x = 0;
    this.torso.scale.y = 1 + (amp ? 0 : Math.sin(this.breath) * 0.006);
    this.torso.rotation.x = 0;
    let al = -s * amp * 0.75, ar = s * amp * 0.75, alz = 0.08, arz = -0.08;
    let el = -(0.18 + (run ? 0.95 : 0.25) * (amp ? 1 : 0.4)), er = el;
    if (state === 'aim') { ar = -Math.PI / 2; arz = 0; er = 0; al = -Math.PI / 2.4; alz = -0.45; el = -0.5; }
    else if (state === 'hands') { al = ar = Math.PI * 0.92; alz = 0.3; arz = -0.3; el = er = -0.5; }
    else if (state === 'punch') { const k = Math.sin(Math.min(1, punchT) * Math.PI); ar = -Math.PI / 2 * k - 0.2; er = -(1 - k) * 1.6; al = -0.5; el = -1.8; }
    else if (state === 'phone') { ar = -0.35; arz = -0.35; er = -2.4; }
    else if (state === 'talk') {
      // Conversation: hands move with the words, a nod now and then.
      const t = this.breath * 2.2;
      ar = -0.35 + Math.sin(t) * 0.25; er = -1.2 + Math.sin(t * 1.7) * 0.35; arz = -0.15;
      al = -0.15 + Math.sin(t * 0.8 + 1) * 0.15; el = -0.6 + Math.cos(t * 1.3) * 0.3;
      this.head.rotation.x = Math.max(0, Math.sin(t * 0.9)) * 0.12;
      this.head.rotation.y = Math.sin(t * 0.5) * 0.15;
    } else if (state === 'look') {
      // Window shopping: hands behind the back, head tilted.
      al = ar = 0.4; alz = 0.22; arz = -0.22; el = er = -0.15;
      this.head.rotation.x = 0.12;
      this.head.rotation.y = Math.sin(this.breath * 0.4) * 0.35;
    }
    else if (state === 'dead') { al = -2.8; ar = -2.6; el = er = -0.2; this.legL.rotation.x = 0.1; this.legR.rotation.x = -0.15; this.kneeL.rotation.x = 0.2; this.kneeR.rotation.x = 0.05; }
    if (state === 'drive') {
      // Seated at the wheel: legs forward, hands on the rim, turning with it.
      const st = this.steer || 0;
      this.hips.position.y = 0.5; this.hips.rotation.x = 0; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.torso.rotation.x = -0.12;
      this.legL.rotation.x = this.legR.rotation.x = -Math.PI / 2 + 0.25;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 0.9;
      al = -1.05 - st * 0.5; ar = -1.05 + st * 0.5; alz = -0.18; arz = 0.18; el = er = -0.55;
      this.head.rotation.y = st * 0.4;
    } else if (state === 'sit') {
      this.hips.position.y = 0.5; this.hips.rotation.x = 0; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.legL.rotation.x = this.legR.rotation.x = -Math.PI / 2 + 0.1;
      this.kneeL.rotation.x = this.kneeR.rotation.x = Math.PI / 2 - 0.1;
      al = ar = -0.5; alz = 0.12; arz = -0.12; el = er = -0.9;
    } else if (state === 'work') {
      const w = Math.sin(this.phase * 0.7 + performance.now() * 0.006) * 0.25;
      al = -0.6 + w; ar = -0.6 - w; alz = 0.2; arz = -0.2; el = er = -0.9;
      this.head.rotation.x = 0.35;
    } else if (state === 'crouch') {
      this.hips.position.y = 0.55;
      this.legL.rotation.x = this.legR.rotation.x = -1.3;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 2.1;
      this.hips.rotation.x = 0.45;
      al = ar = Math.PI * 0.9; alz = 0.35; arz = -0.35; el = er = -1.1;
    }
    if (this.umbrella && this.umbrella.visible) {
      if (state === 'walk' || state === 'idle' || state === 'run' || state === 'phone') {
        al = -0.3; alz = 0.1; el = -1.0;
        this.umbrella.rotation.x = -this.hips.rotation.x;
      } else this.umbrella.visible = false;
    }
    this.armL.rotation.x = al; this.armR.rotation.x = ar;
    this.armL.rotation.z = alz; this.armR.rotation.z = arz;
    this.elbowL.rotation.x = el; this.elbowR.rotation.x = er;
  }
}

const UMB_COLORS = [0x15161a, 0x15161a, 0x15161a, 0x1d2b4d, 0x5a1622, 0xa8222a, 0x24452f, 0xc9b48a, 0x3a3f46, 0x6b2a5e];
const UMB_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0, side: THREE.DoubleSide });
const UMB_GEO = {};
function umbrellaGeo(color) {
  if (UMB_GEO[color]) return UMB_GEO[color];
  // Eight flat panels, a shaft, a wooden handle and the ferrule on top.
  const canopy = lathe([[0.001, 0.2], [0.17, 0.185], [0.33, 0.13], [0.47, 0.04], [0.52, -0.02]], 8);
  const parts = [
    part(canopy, color, 0, 0.78, 0),
    part(BASE.cyl, 0x2a2a2a, 0, 0.46, 0, 0.011, 0.86, 0.011),
    part(BASE.cyl, 0x3a2414, 0, -0.03, 0, 0.02, 0.13, 0.02),
    part(BASE.cyl, 0x9a9a9a, 0, 1.0, 0, 0.008, 0.06, 0.008),
  ];
  canopy.dispose();
  UMB_GEO[color] = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return UMB_GEO[color];
}

let GUN_GEO = null;
function gunMesh() {
  if (!GUN_GEO) {
    // Grip in the hand, slide and barrel along the forearm (−y), so the
    // pistol points forward when the arm is raised.
    GUN_GEO = mergeGeometries([
      part(BASE.box, 0x1a1a1a, 0, -0.02, 0.0, 0.03, 0.05, 0.1),
      part(BASE.box, 0x232323, 0, -0.1, 0.04, 0.032, 0.2, 0.045),
      part(BASE.cyl, 0x0d0d0d, 0, -0.21, 0.045, 0.008, 0.02, 0.008),
    ]);
  }
  const m = new THREE.Mesh(GUN_GEO, BODY_MAT);
  m.castShadow = true;
  return m;
}
