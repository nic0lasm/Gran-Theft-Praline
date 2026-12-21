// Realistic people: rigged Microsoft Rocketbox avatars (MIT licence, see
// assets/SOURCES.md), converted to glTF with WebP textures and meshopt
// geometry (assets/avatars/). Two sources of motion:
// - motion capture (assets/motions/motions.glb, Rocketbox clips on the same
//   skeleton) for what people do most: standing, walking, strolling,
//   running, sprinting, talking, phoning, sitting, holding an umbrella;
// - everything else (aim, punch, swing, cover, swim, drive, fall...) copies,
//   frame by frame, the pose of the procedural rig in humanoid.js.
// The two mix by body part (legs walking while the arms aim, the upper body
// alive while the legs sit on the bench) and cross-fade when the state
// changes.
//
// Retargeting: each mapped bone takes the rotation its procedural joint has
// gained since rest, measured in character space; arms and thighs are first
// turned from the avatars' T-pose to the rig's rest pose (hanging down).
// Unmapped bones (spine, neck, clavicles, hands, fingers, face) follow
// their parent. Plain MeshStandardMaterial on a SkinnedMesh, no shader
// patch.
//
// The rig's "right" arm, the one holding the gun and the phone, sits on the
// character's left (x > 0 while facing +z). The avatar plays the rig's pose
// mirrored (limbs, hips and torso; not the head, which must keep looking
// where the game turns it): its right arm, on the -x side, does what the
// rig's right arm does on the +x side, so people shoot and call with their
// right hand.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { stainMaterial } from './stains.js';
import { clothMask } from './clothes.js';
import { rigHair, HairSim, HAIR } from './hair.js';

const FILES = import.meta.glob('../../../assets/avatars/*.glb', { query: '?url', import: 'default', eager: true });
const URLS = {};
for (const [path, url] of Object.entries(FILES)) URLS[path.split('/').pop().replace('.glb', '')] = url;
const MOTIONS_URL = Object.values(import.meta.glob('../../../assets/motions/*.glb', { query: '?url', import: 'default', eager: true }))[0];

// Gaits, slowest first: speed (m/s) at which the clip was captured, per sex.
// A cycle is two steps; its length in metres sets the cadence at any speed.
const GAITS = [
  { name: 'stroll', m: 0.69, f: 0.93 },
  { name: 'walk', m: 1.4, f: 1.29 },
  { name: 'run', m: 3.07, f: 3.16 },
  { name: 'sprint', m: 5.84, f: 5.38 },
];
// Speeds between which two gaits blend (stroll-walk, walk-run, run-sprint).
const GAIT_BLEND = [[0.75, 1.15], [1.9, 2.6], [4.4, 5.2]];
const IDLES = ['idle_neutral_01', 'idle_neutral_02', 'idle_look_around_01', 'idle_waiting_01'];
const FADE = 0.25; // cross-fade between motion sources, seconds
let motions = null; // clip name → AnimationClip
let motionsP = null;

// How many people wear an avatar at once, and from how far. The rest keep
// the simple body (batched, one draw for them all). Set by the graphics
// quality each frame (avatarFrame).
export const CFG = { max: 24, near: 30, far: 36, small: false, frame: 0, cam: new THREE.Vector3() };
const live = new Set(); // humanoids wearing one now

// Who wears what: summer clothes for the street, uniforms for the trades.
// LOOK is how each one reads from afar, painted on the simple body that
// stands in for it beyond avatar range (colours, sleeves, legs, hat).
const L = (skin, hair, top, bottom, shoes, more) => ({ skin, hair, top, bottom, shoes, jacket: null, bag: null, hat: null, beard: false, stubble: false, lipstick: null, ...more });
export const LOOK = {
  Male_Adult_01: L(0xf1b091, 0x38261b, 0xd8d8d0, 0xc8b48a, 0xe0e0e0, { sleeves: 'short', legs: 'shorts', hairStyle: 'short' }),
  Male_Adult_06: L(0xc88664, 0x3a281c, 0xc03030, 0x3a4a5e, 0x3a3a3a, { sleeves: 'long', legs: 'pants', hairStyle: 'short' }),
  Male_Adult_08: L(0xd09a78, 0x3c2a1f, 0xa8c8e8, 0x3a4a6a, 0x333333, { sleeves: 'long', legs: 'pants', hairStyle: 'short', neck: 'collar' }),
  Male_Adult_09: L(0xf0b090, 0x423731, 0x2a2a35, 0x5a6e88, 0xdddddd, { sleeves: 'short', legs: 'pants', hairStyle: 'short' }),
  Male_Adult_11: L(0xf1b2a0, 0x6a4a30, 0x3a3a30, 0x5a7890, 0x927552, { sleeves: 'short', legs: 'pants', hairStyle: 'short', neck: 'collar' }),
  Male_Adult_16: L(0xed9f86, 0xc09060, 0x5a7ab0, 0x6a7a90, 0x3c3d37, { sleeves: 'short', legs: 'pants', hairStyle: 'short' }),
  Male_Adult_18: L(0x4e2c1a, 0x1a1a1a, 0xd4558f, 0x252526, 0x383c36, { sleeves: 'long', legs: 'pants', hairStyle: 'buzz', hood: true }),
  Female_Adult_01: L(0xf0b090, 0x9d6d48, 0xe890b0, 0x5a7f97, 0x392b27, { sleeves: 'long', legs: 'pants', hairStyle: 'long', neck: 'collar' }),
  Female_Adult_02: L(0xf0b898, 0x2a1b15, 0xf0f0f0, 0x486172, 0x1b1813, { sleeves: 'long', legs: 'skirt', hairStyle: 'long' }),
  Female_Adult_03: L(0xf0b4a0, 0x211c18, 0xa050b0, 0x272824, 0x2d2c1f, { sleeves: 'short', legs: 'pants', hairStyle: 'long' }),
  Female_Adult_08: L(0xc1846c, 0x33251c, 0x85847e, 0x5c7691, 0x825648, { sleeves: 'short', legs: 'pants', hairStyle: 'ponytail' }),
  Female_Adult_12: L(0x97644c, 0x240d07, 0x2a2a2a, 0x283d48, 0x363032, { sleeves: 'long', legs: 'shorts', hairStyle: 'long' }),
  Female_Adult_17: L(0xf0b88b, 0xc68e61, 0x60c890, 0xa8c0d8, 0x563c31, { sleeves: 'short', legs: 'pants', hairStyle: 'long' }),
  Business_Male_02: L(0xf0c8a0, 0x181410, 0xe8e8e8, 0x2a3048, 0x222222, { jacket: 0x2a3048, sleeves: 'long', legs: 'pants', hairStyle: 'short', neck: 'collar' }),
  Business_Female_02: L(0xecb794, 0x6e523d, 0xf0e8e0, 0x2c251a, 0x2d2b20, { jacket: 0x863f38, sleeves: 'long', legs: 'pants', hairStyle: 'bun' }),
  Police_Male_02: L(0x3e3f3d, 0x202020, 0x262727, 0x242424, 0x1c1c1c, { sleeves: 'long', legs: 'pants', hairStyle: 'buzz', hat: 0x1c1c1c }),
  Police_Male_03: L(0xe0ac87, 0x2b1d14, 0x1f2433, 0x1f2433, 0x111111, { sleeves: 'long', legs: 'pants', hairStyle: 'buzz', hat: 0x1f2433 }),
  Police_Male_07: L(0xab6e5d, 0x25201b, 0x2a3048, 0x1f1f1f, 0x131310, { sleeves: 'long', legs: 'pants', hairStyle: 'buzz' }),
  Medical_Male_03: L(0xf0b090, 0x9a9a9a, 0xf0f0f0, 0x3a3a40, 0x2a2a2a, { sleeves: 'long', legs: 'pants', hairStyle: 'short', jacket: 0xf0f0f0 }),
  Medical_Male_04: L(0xdc9672, 0x2ea888, 0x2ea888, 0x2ea888, 0xf0f0f0, { sleeves: 'short', legs: 'pants', hairStyle: 'buzz', hat: 0x2ea888 }),
  Medical_Female_01: L(0xc49769, 0x211914, 0xf4f4f4, 0xf4f4f4, 0xf4f4f4, { sleeves: 'short', legs: 'pants', hairStyle: 'bun' }),
  Medical_Female_02: L(0xc08168, 0x3d2c26, 0xf0f0f0, 0x27272b, 0x31302a, { sleeves: 'long', legs: 'pants', hairStyle: 'ponytail', jacket: 0xf0f0f0 }),
  Construction_Male_07: L(0xe0ac87, 0x2b1d14, 0xff8030, 0x2060b0, 0x2c2c2d, { sleeves: 'long', legs: 'pants', hairStyle: 'short', hat: 0xff8030 }),
  Construction_Female_01: L(0xe8b090, 0x5a3a22, 0xf0e040, 0x2060b0, 0x5a4a30, { sleeves: 'long', legs: 'pants', hairStyle: 'ponytail', hat: 0xf4f4f4 }),
  Security_Male_01: L(0xe0ac87, 0x2b1d14, 0x6d6d78, 0x202021, 0x212120, { sleeves: 'long', legs: 'pants', hairStyle: 'buzz', hat: 0x2a2a30 }),
  Sports_Male_04: L(0xb68e78, 0x402b21, 0x1b3d76, 0xf0f0f0, 0xf0f0f0, { sleeves: 'short', legs: 'shorts', hairStyle: 'short' }),
  Sports_Female_02: L(0xffd2a9, 0x27201c, 0xdfdfe6, 0x242a30, 0xd3d3d9, { sleeves: 'short', legs: 'pants', hairStyle: 'ponytail' }),
};
const POOL = {
  // (Male_Adult_08 is the hero's own: no double of him in the crowd)
  male: ['Male_Adult_01', 'Male_Adult_06', 'Male_Adult_09', 'Male_Adult_11', 'Male_Adult_16', 'Business_Male_02', 'Male_Adult_18'],
  // (Female_Adult_08 is Jo's, the partner's: systems/partner.js)
  female: ['Female_Adult_01', 'Female_Adult_02', 'Female_Adult_03', 'Female_Adult_12', 'Female_Adult_17', 'Business_Female_02'],
};
// Lighter settings keep a smaller wardrobe in memory (textures are ~15 MB a person).
const POOL_SMALL = { male: POOL.male.slice(0, 4), female: POOL.female.slice(0, 4) };

const colDist = (a, b) => {
  if (a == null || b == null) return 0.5;
  let d = 0;
  for (const s of [16, 8, 0]) d += Math.abs(((a >> s) & 255) - ((b >> s) & 255)) / 255;
  return d;
};

// The avatar an outfit calls for, or null (mannequins keep the simple body).
export function pickAvatar(o, r) {
  if (o.mannequin) return null;
  const F = !!o.female;
  switch (o.role) {
    case 'player': return 'Male_Adult_08';
    case 'swat': return 'Police_Male_02';
    case 'coat': return F ? 'Medical_Female_02' : 'Medical_Male_03';
    case 'scrubs': return F ? 'Medical_Female_01' : 'Medical_Male_04';
    case 'worker': return F ? 'Construction_Female_01' : 'Construction_Male_07';
    case 'guard': return 'Security_Male_01';
    case 'sport': return F ? 'Sports_Female_02' : 'Sports_Male_04';
  }
  if (o.cop) return r < 0.5 ? 'Police_Male_03' : 'Police_Male_07';
  if (o.matchLook) {
    // A uniform: the wearer whose clothes are closest in colour.
    const want = [o.jacket ?? o.top, o.bottom];
    let best = null, bd = Infinity;
    for (const n of POOL[F ? 'female' : 'male']) {
      const lk = LOOK[n];
      if (!o.jacket && lk.jacket) continue; // a suit only over a jacket
      const dd = colDist(want[0], lk.jacket ?? lk.top) * 2 + colDist(want[1], lk.bottom) + r * 0.05;
      if (dd < bd) { bd = dd; best = n; }
    }
    return best;
  }
  const pool = (CFG.small ? POOL_SMALL : POOL)[F ? 'female' : 'male'];
  return pool[Math.floor(r * pool.length) % pool.length];
}

// Procedural joint → bone.
const MAP = {
  Bip01: 'body', Bip01_Pelvis: 'hips', Bip01_Spine: 'torso', Bip01_Head: 'head',
  Bip01_L_Thigh: 'legL', Bip01_L_Calf: 'kneeL', Bip01_R_Thigh: 'legR', Bip01_R_Calf: 'kneeR',
  Bip01_L_UpperArm: 'armL', Bip01_L_Forearm: 'elbowL', Bip01_R_UpperArm: 'armR', Bip01_R_Forearm: 'elbowR',
};
const JOINTS = ['body', 'hips', 'torso', 'head', 'legL', 'legR', 'kneeL', 'kneeR', 'armL', 'armR', 'elbowL', 'elbowR'];
const PARENT = { body: null, hips: 'body', torso: 'hips', head: 'hips', legL: 'hips', legR: 'hips', kneeL: 'legL', kneeR: 'legR', armL: 'hips', armR: 'hips', elbowL: 'armL', elbowR: 'armR' };
const HIPS_REST = 0.95;

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const templates = new Map(); // name → Promise<template> | template

export function avatarUrl(name) { return URLS[name]; }

function buildTemplate(name, gltf) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const bones = [];
  scene.traverse((o) => { if (o.isBone) bones.push(o); });
  const byName = Object.fromEntries(bones.map((b) => [b.name, b]));
  const wpos = (o) => o.getWorldPosition(new THREE.Vector3());
  // Facing: toes ahead of the ankles. The rig faces +z.
  const foot = byName.Bip01_L_Foot, toe = byName.Bip01_L_Toe0;
  const flip = foot && toe && wpos(toe).z < wpos(foot).z;
  const container = new THREE.Group();
  if (flip) container.rotation.y = Math.PI;
  container.add(scene);
  container.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(container.matrixWorld).invert();
  const cq = (o) => { const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); const q = new THREE.Quaternion(); m.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; };
  const cp = (o) => wpos(o).applyMatrix4(inv);
  // Mirror the rig's pose when the avatar's left arm is on the +x side
  // (always, for a person facing +z): see the header.
  const mirror = !!byName.Bip01_L_UpperArm && cp(byName.Bip01_L_UpperArm).x > 0;
  const joint = (b) => MAP[b] || null;
  const index = new Map(bones.map((b, i) => [b, i]));
  const info = bones.map((b) => {
    const parent = b.parent && b.parent.isBone ? index.get(b.parent) : -1;
    return { name: b.name, parent, joint: joint(b.name), rest: cq(b), restLocal: b.quaternion.clone(), restPos: b.position.clone(), align: null };
  });
  // T-pose → hanging arms and straight legs.
  for (const side of ['L', 'R']) {
    for (const [bn, child, out] of [[`Bip01_${side}_UpperArm`, `Bip01_${side}_Forearm`, 0.1], [`Bip01_${side}_Thigh`, `Bip01_${side}_Calf`, 0.02]]) {
      const b = byName[bn], c = byName[child];
      if (!b || !c) continue;
      const d = cp(c).sub(cp(b)).normalize();
      const t = new THREE.Vector3(Math.sign(cp(b).x) * out, -1, 0).normalize();
      info[index.get(b)].align = new THREE.Quaternion().setFromUnitVectors(d, t);
    }
  }
  for (const it of info) if (!it.align) it.align = it.parent >= 0 ? info[it.parent].align : new THREE.Quaternion();
  // Space of the root bone's parent (the glTF nodes above the skeleton).
  const root = bones.find((b) => !(b.parent && b.parent.isBone));
  const rootParentQ = cq(root.parent);
  const rootParentM = new THREE.Matrix4().multiplyMatrices(inv, root.parent.matrixWorld);
  const pelvis = byName.Bip01_Pelvis;
  // Hand props (gun, phone): a frame on the right hand that stands where the
  // rig's right forearm frame would be, wrist on wrist.
  const hand = byName.Bip01_R_Hand;
  const handIndex = hand ? index.get(hand) : -1;
  const handQ = hand ? info[handIndex].align.clone().multiply(info[handIndex].rest).invert() : null;
  const handL = byName.Bip01_L_Hand;
  const handLIndex = handL ? index.get(handL) : -1;
  const handLQ = handL ? info[handLIndex].align.clone().multiply(info[handLIndex].rest).invert() : null;
  // A frame at the middle of the skull, axes as the character's (a helmet).
  const headB = byName.Bip01_Head, headIdx = headB ? index.get(headB) : -1;
  let headQ = null, headOff = null;
  if (headB) {
    headQ = info[headIdx].align.clone().multiply(info[headIdx].rest).invert();
    const nub = byName.Bip01_HeadNub;
    const c = nub ? cp(headB).add(cp(nub)).multiplyScalar(0.5) : cp(headB).add(new THREE.Vector3(0, 0.09, 0.01));
    headOff = c.sub(cp(headB)).applyQuaternion(info[headIdx].rest.clone().invert());
  }
  // Frames with the character's axes on the upper back and the right hip
  // (a slung long gun, a holster), at a point given in character space.
  const frameOn = (b, pt) => {
    if (!b) return null;
    const i = index.get(b);
    return { idx: i, q: info[i].align.clone().multiply(info[i].rest).invert(), off: pt.sub(cp(b)).applyQuaternion(info[i].rest.clone().invert()) };
  };
  const chestB = byName.Bip01_Spine2 || byName.Bip01_Spine1 || byName.Bip01_Spine;
  const backF = frameOn(chestB, chestB ? cp(chestB) : null);
  const thR = byName.Bip01_R_Thigh;
  const hipF = pelvis && thR ? frameOn(pelvis, new THREE.Vector3(cp(thR).x * 1.95, cp(thR).y + 0.07, cp(pelvis).z)) : null;
  // Body parts, for mixing motion capture with the procedural pose. In a
  // biped the thighs may hang from the spine: parts are cut by name.
  const kids = bones.map(() => []);
  info.forEach((it, i) => { if (it.parent >= 0) kids[it.parent].push(i); });
  const sub = (names) => {
    const m = new Uint8Array(bones.length);
    const st = names.map((n) => byName[n]).filter(Boolean).map((b) => index.get(b));
    while (st.length) { const i = st.pop(); m[i] = 1; st.push(...kids[i]); }
    return m;
  };
  const legs = sub(['Bip01_L_Thigh', 'Bip01_R_Thigh']);
  const upper = sub(['Bip01_Spine']).map((v, i) => (v && !legs[i] ? 1 : 0));
  const lower = legs.slice();
  lower[index.get(root)] = 1;
  if (pelvis) lower[index.get(pelvis)] = 1;
  const armR = sub(['Bip01_R_Clavicle']);
  const masks = { upper, lower, armL: sub(['Bip01_L_Clavicle']), armR, lowerArmR: lower.map((v, i) => v | armR[i]) };
  // Legs for the foot IK: the bone path from the root to each foot, and the
  // ankle's height when standing.
  const pathTo = (b) => { const p = []; for (let o = b; o && o.isBone; o = o.parent) p.unshift(index.get(o)); return p; };
  const legIK = [];
  for (const side of ['L', 'R']) {
    const th = byName[`Bip01_${side}_Thigh`], ca = byName[`Bip01_${side}_Calf`], fo = byName[`Bip01_${side}_Foot`];
    if (th && ca && fo) legIK.push({ side, path: pathTo(fo), thigh: index.get(th), calf: index.get(ca), foot: index.get(fo), ankleY: cp(fo).y });
  }
  // Arms the same way (hands on a steering wheel), named like the legs for reach().
  const armIK = [];
  for (const side of ['L', 'R']) {
    const ua = byName[`Bip01_${side}_UpperArm`], fa = byName[`Bip01_${side}_Forearm`], ha = byName[`Bip01_${side}_Hand`];
    const fingers = [];
    for (const f of [1, 2, 3, 4]) for (const j of ['', '1', '2']) { const b = byName[`Bip01_${side}_Finger${f}${j}`]; if (b) fingers.push(index.get(b)); }
    if (ua && fa && ha) armIK.push({ side, path: pathTo(ha), thigh: index.get(ua), calf: index.get(fa), foot: index.get(ha), fingers });
  }
  // Long hair: one more joint that swings it (hair.js).
  const hair = rigHair(scene, bones, byName, inv, cp, info, index);
  const tpl = {
    name, scene, flip, mirror, info, masks, legIK, armIK, hair, rootIndex: index.get(root), rootParentQ, rootParentM: rootParentM.clone(), rootParentInv: rootParentM.clone().invert(),
    rootRestW: cp(root), pelvisRestW: pelvis ? cp(pelvis) : cp(root),
    handIndex, handQ, handLIndex, handLQ, headIdx, headQ, headOff, backF, hipF, boneScale: rootParentM.getMaxScaleOnAxis(),
  };
  container.remove(scene);
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.castShadow = !(o.material.alphaTest > 0); // hair cards and lashes: no shadow draw
    o.receiveShadow = true;
    // (the hero's own: blood and water on his clothes, entities/stains.js)
    if (name === 'Male_Adult_08') {
      stainMaterial(o.material);
      // (and the garments of his clothes: other colours, clothes.js)
      if (o.material.map && /body/.test(o.material.name || '')) clothMask(o);
    }
  });
  return tpl;
}

// Made ready before first shown (set by render/warmup.js).
export const AVATAR_WARM = { fn: null };

export function loadAvatar(name) {
  if (templates.has(name)) return templates.get(name);
  const url = URLS[name];
  if (!url) return null;
  const p = loader.loadAsync(url).then(async (g) => {
    const t = buildTemplate(name, g);
    // (its shaders compiled and its textures sent before anyone wears it:
    // render/warmup.js)
    if (AVATAR_WARM.fn) { try { await AVATAR_WARM.fn(t.scene); } catch (e) { /* drawn as before */ } }
    templates.set(name, t);
    return t;
  }).catch(() => { templates.set(name, null); return null; });
  templates.set(name, p);
  return p;
}

// A template, if it has finished loading.
export function readyAvatar(name) {
  const t = templates.get(name);
  return t && !(t instanceof Promise) ? t : null;
}

export function preloadAvatars(names) { for (const n of names) loadAvatar(n); }

// The motion capture clips (about 1 MB), loaded with the first avatar.
export function loadMotions() {
  if (motionsP || !MOTIONS_URL) return;
  motionsP = loader.loadAsync(MOTIONS_URL).then((g) => {
    motions = {};
    for (const c of g.animations) motions[c.name] = c;
  }).catch(() => { motions = null; });
}

// A template's own copy of a clip: only tracks for bones it has (no
// warnings, no wasted bindings).
function clipFor(tpl, name) {
  const cache = tpl.clips || (tpl.clips = {});
  if (cache[name] !== undefined) return cache[name];
  const c = motions && motions[name];
  if (!c) return (cache[name] = null);
  const has = new Set(tpl.info.map((i) => i.name));
  const tracks = c.tracks.filter((t) => has.has(t.name.split('.')[0]));
  if (!tpl.animated) {
    // Bones the clips move; the others (nubs, face) stay at rest under mocap.
    const moved = new Set(tracks.filter((t) => t.name.endsWith('.quaternion')).map((t) => t.name.split('.')[0]));
    tpl.animated = Uint8Array.from(tpl.info, (i) => (moved.has(i.name) ? 1 : 0));
  }
  return (cache[name] = new THREE.AnimationClip(name, c.duration, tracks));
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3();
const _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion(), _q5 = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _d3 = new THREE.Vector3(), _w3 = new THREE.Vector3(), _s3 = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _gS = new THREE.Vector3();
const _gA = new THREE.Vector3(), _gB = new THREE.Vector3();
const GRIP_CURL = 1.1; // each finger joint, closed round a steering wheel rim
const _gQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), GRIP_CURL);
const _M = new THREE.Matrix4(), _CW = new THREE.Matrix4(), _CWi = new THREE.Matrix4(), _Mc = new THREE.Matrix4(), _Ml = new THREE.Matrix4();
const _P = { thigh: new THREE.Vector3(), calf: new THREE.Vector3(), foot: new THREE.Vector3() };
const _R = { thigh: new THREE.Quaternion(), calf: new THREE.Quaternion(), foot: new THREE.Quaternion(), par: new THREE.Quaternion() };
// Motion sources standing on both feet (foot IK on).
const PROC_FEET = new Set(['atm', 'pocket', 'carry', 'guard', 'reload', 'punch', 'swing', 'stab', 'work', 'photo', 'selfie', 'look', 'hands', 'crouch', 'cover', 'lift', 'box', 'idle', 'walk', 'run', 'aim', 'phone']);
const FEET_MODES = new Set(['loco', 'idle', 'loco/upper', 'idle/upper', 'idle/armR', 'loco/armL', 'loco/armR', 'umbrella', 'phone', 'talk', 'proc']);
const _yaw = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class AvatarRig {
  constructor(tpl, h, k = 1) {
    this.tpl = tpl;
    this.obj = cloneSkinned(tpl.scene);
    this.container = new THREE.Group();
    if (tpl.flip) this.container.rotation.y = Math.PI;
    this.container.add(this.obj);
    // k: the procedural root is scaled by build and sex; the avatar keeps its own size.
    this.container.scale.setScalar(k);
    this.k = k;
    const bones = [];
    this.obj.traverse((o) => { if (o.isBone) bones.push(o); });
    this.bones = bones;
    this.W = bones.map(() => new THREE.Quaternion());
    this.J = {};
    this.meshes = [];
    this.obj.traverse((o) => { if (o.isSkinnedMesh) this.meshes.push(o); });
    // One skeleton for the body, head and hair (they share the bones):
    // the bone matrices are computed and uploaded once.
    const sk = this.meshes[0]?.skeleton;
    for (const m of this.meshes) if (m.skeleton !== sk) { m.skeleton.dispose(); m.skeleton = sk; }
    this.skeleton = sk;
    // Culling sphere, in each mesh's own units: 2.1 m around the waist,
    // enough for any pose, lying down included.
    this.container.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.container.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    for (const m of this.meshes) {
      rel.multiplyMatrices(inv, m.matrixWorld);
      const s = rel.getMaxScaleOnAxis();
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9 / k, 0).applyMatrix4(rel.clone().invert()), 2.1 / (k * s));
    }
    h.root.add(this.container);
    // What the right hand holds hangs from here while the avatar is worn.
    if (tpl.handIndex >= 0) {
      const s = 1 / (k * tpl.boneScale);
      this.holder = new THREE.Group();
      this.holder.quaternion.copy(tpl.handQ);
      this.holder.position.set(0, 0.28 * s, 0).applyQuaternion(tpl.handQ);
      this.holder.scale.setScalar(s);
      bones[tpl.handIndex].add(this.holder);
    }
    if (tpl.handLIndex >= 0) {
      const s = 1 / (k * tpl.boneScale);
      this.leftHolder = new THREE.Group();
      this.leftHolder.quaternion.copy(tpl.handLQ);
      this.leftHolder.position.set(0, 0.28 * s, 0).applyQuaternion(tpl.handLQ);
      this.leftHolder.scale.setScalar(s);
      bones[tpl.handLIndex].add(this.leftHolder);
    }
    if (tpl.headIdx >= 0) {
      const s = 1 / (k * tpl.boneScale);
      this.headHolder = new THREE.Group();
      this.headHolder.quaternion.copy(tpl.headQ);
      this.headHolder.position.copy(tpl.headOff).divideScalar(tpl.boneScale);
      this.headHolder.scale.setScalar(s);
      bones[tpl.headIdx].add(this.headHolder);
    }
    for (const [key, F] of [['backHolder', tpl.backF], ['hipHolder', tpl.hipF]]) {
      if (!F) continue;
      const g = new THREE.Group();
      g.quaternion.copy(F.q);
      g.position.copy(F.off).divideScalar(tpl.boneScale);
      g.scale.setScalar(1 / (k * tpl.boneScale));
      bones[F.idx].add(g);
      this[key] = g;
    }
    this.h = h;
    // Motion capture.
    this.sex = /Female/.test(tpl.name) ? 'f' : 'm';
    this.mixer = new THREE.AnimationMixer(this.obj);
    this.mode = null; // what drives the skeleton now (see pick)
    this.fadeT = 0;
    this.snapQ = bones.map(() => new THREE.Quaternion());
    this.snapRoot = new THREE.Vector3();
    this.F = bones.map(() => new THREE.Quaternion()); // final rotations, character space
    this.procRoot = new THREE.Vector3();
    this.phase = Math.random();
    this.clock = h.animClock || 0;
    this.cur = null; this.curName = null; this.locoOn = false;
    this.legYaw = 0; this.dtLast = 0;
    this.feetS = [{ lock: null, w: 0, lift: 0 }, { lock: null, w: 0, lift: 0 }];
    this.hair = tpl.hair ? new HairSim(this, tpl.hair) : null;
    loadMotions();
  }

  // Gun and phone: into the avatar's hand, or back to the rig's forearm.
  hold(on) {
    const h = this.h, to = on && this.holder ? this.holder : h.elbowR;
    for (const m of [h.gun, h.phoneMesh, h.cigMesh, h.cupMesh, h.pkgMesh]) if (m && m.parent !== to) to.add(m);
    if (h.umbrella) h.umbrella.position.x = on && this.tpl.mirror ? 0.17 : -0.17;
    if (h.helmet) {
      const hh = on && this.headHolder ? this.headHolder : h.head;
      if (h.helmet.parent !== hh) { hh.add(h.helmet); h.helmet.position.set(0, hh === h.head ? 0.085 : -0.012, hh === h.head ? 0.01 : 0); }
    }
    for (const m of [h.mask, h.gear]) {
      if (!m) continue;
      const hm = on && this.headHolder ? this.headHolder : h.head;
      if (m.parent !== hm) { hm.add(m); m.position.set(0, hm === h.head ? 0.085 : -0.012, hm === h.head ? 0.01 : 0); }
    }
    // Bags: on the avatar's back, chest or left hand, or back on the rig.
    for (const c of h.carry || []) {
      // (a slot with no place on the rig, the parachute's pack: off the rig, as carryItem left it)
      const to4 = on ? (c.slot === 'handL' ? this.leftHolder : this.backHolder) : c.at.rig ? c.rigParent : null;
      const m = c.mesh;
      if (!to4) { if (m.parent) m.parent.remove(m); continue; }
      if (m.parent !== to4) {
        to4.add(m);
        const P = on ? c.at.av : c.at.rig;
        m.position.set(P[0] * (on && this.tpl.mirror ? -1 : 1), P[1], P[2]);
        m.scale.x = on && this.tpl.mirror ? -1 : 1;
      }
      m.visible = !h.carryHidden;
    }
    // (rig: on the torso and hips; avatar: on its back and right hip)
    if (h.slung) {
      const to2 = on && this.backHolder ? this.backHolder : h.torso;
      if (h.slung.parent !== to2) { to2.add(h.slung); if (to2 === h.torso) h.slung.position.set(0, 0.3, -0.13); else h.slung.position.set(this.tpl.mirror ? -0.02 : 0.02, -0.12, -0.12); }
      h.slung.rotation.set(Math.PI, 0, on && this.tpl.mirror ? -0.62 : 0.62);
    }
    if (h.holster) {
      const to3 = on && this.hipHolder ? this.hipHolder : h.hips;
      if (h.holster.parent !== to3) { to3.add(h.holster); h.holster.position.set(to3 === h.hips ? 0.19 : 0, -0.02, -0.02); }
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.obj);
    this.hold(false);
    this.container.parent?.remove(this.container);
    this.skeleton?.dispose();
  }

  // What drives the skeleton for the state the game plays: a motion
  // capture base, maybe with one body part left to the procedural pose
  // (proc), or null for the procedural pose alone.
  pick(h) {
    if (!motions) return null;
    const st = h.animState, moving = (h.animSpeed || 0) > 0.15;
    const umb = h.umbrella && h.umbrella.visible;
    switch (st) {
      case 'idle': case 'walk': case 'run':
        if (umb) return moving ? { key: 'loco/armL', base: 'loco', proc: 'armL' } : { key: 'umbrella', base: 'umbrella_idle_01' };
        if (h.pullCase) return moving ? { key: 'loco/armL', base: 'loco', proc: 'armL' } : { key: 'idle/armL', base: 'idle', proc: 'armL' };
        if (h.pushPram) return moving ? { key: 'loco/upper', base: 'loco', proc: 'upper' } : { key: 'idle/upper', base: 'idle', proc: 'upper' };
        if (h.holdK > 0.05) return h.holdSide < 0 ? (moving ? { key: 'loco/armL', base: 'loco', proc: 'armL' } : { key: 'idle/armL', base: 'idle', proc: 'armL' }) : (moving ? { key: 'loco/armR', base: 'loco', proc: 'armR' } : { key: 'idle/armR', base: 'idle', proc: 'armR' });
        return moving ? { key: 'loco', base: 'loco' } : { key: 'idle', base: 'idle' };
      case 'aim': case 'reload': case 'guard': case 'carry': case 'atm': case 'pocket': case 'give': case 'guitar': case 'escorted': case 'pour': case 'fish': return moving ? { key: 'loco/upper', base: 'loco', proc: 'upper' } : { key: 'idle/upper', base: 'idle', proc: 'upper' };
      case 'phone': return moving ? { key: 'loco/armR', base: 'loco', proc: 'armR' } : { key: 'phone', base: 'phone' };
      case 'cup': case 'fist': return moving ? { key: 'loco/armR', base: 'loco', proc: 'armR' } : { key: 'idle/armR', base: 'idle', proc: 'armR' };
      case 'hail': case 'smoke': case 'shake': return { key: 'idle/armR', base: 'idle', proc: 'armR' };
      case 'bise': case 'kiss': case 'throwG': case 'wrest': return { key: 'idle/upper', base: 'idle', proc: 'upper' };
      case 'talk': return { key: 'talk', base: 'talk' };
      case 'sit': return { key: 'sit', base: 'sit_chair_idle_neutral_01', proc: 'lower' };
      case 'sitFeed': return { key: 'sit/feed', base: 'sit_chair_idle_neutral_01', proc: 'lowerArmR' };
      case 'feed': return { key: 'idle/armR', base: 'idle', proc: 'armR' };
    }
    return null;
  }

  // Each frame, just before drawing.
  apply(h) {
    const dt = Math.min(0.1, Math.max(0, (h.animClock || 0) - this.clock));
    this.clock = h.animClock || 0;
    this.dtLast = dt;
    const m = this.pick(h);
    const key = m ? m.key : h.animState === 'ragdoll' ? 'rag' : 'proc';
    if (key !== this.mode) {
      // Fade from the pose as it is now (not from the bind pose at birth).
      if (this.mode !== null) {
        this.bones.forEach((b, i) => this.snapQ[i].copy(b.quaternion));
        this.snapRoot.copy(this.bones[this.tpl.rootIndex].position);
        this.fadeT = FADE;
      }
      this.mode = key;
      this.mixer.stopAllAction();
      this.cur = null; this.curName = null; this.locoOn = false;
    }
    if (!m || !this.motion(m, h, dt)) { this.computeProc(h); this.writeProc(); }
    if (this.fadeT > 0) {
      const k = 1 - this.fadeT / FADE, e = k * k * (3 - 2 * k);
      this.bones.forEach((b, i) => { _q.copy(b.quaternion); b.quaternion.copy(this.snapQ[i]).slerp(_q, e); });
      const r = this.bones[this.tpl.rootIndex].position;
      r.lerpVectors(this.snapRoot, _v.copy(r), e);
      this.fadeT -= dt;
    }
    this.additive(h, key);
    this.feet(h, key, dt);
    if (h.grip) this.hands(h);
    if (this.hair) this.hair.update(this, h, dt);
  }

  // Hands to given world points (h.grip: the steering wheel rim), each arm
  // to the nearer one; the hand keeps the animation's orientation.
  hands(h) {
    const tpl = this.tpl;
    if (tpl.armIK.length !== 2) return;
    h.root.updateWorldMatrix(true, false);
    this.container.updateMatrix();
    _CW.multiplyMatrices(h.root.matrixWorld, this.container.matrix);
    _CWi.copy(_CW).invert();
    const tA = _gA.copy(h.grip[0]).applyMatrix4(_CWi), tB = _gB.copy(h.grip[1]).applyMatrix4(_CWi);
    // (h.gripPair: two different holds, a pool cue's bridge and butt; the
    // pairing that crosses the arms least, by both shoulders)
    let nearA;
    if (h.gripPair) {
      this.chain(tpl.armIK[1]); _gS.copy(_P.thigh);
      this.chain(tpl.armIK[0]);
      nearA = _P.thigh.distanceTo(tA) + _gS.distanceTo(tB) <= _P.thigh.distanceTo(tB) + _gS.distanceTo(tA);
    } else {
      this.chain(tpl.armIK[0]);
      nearA = _P.thigh.distanceToSquared(tA) <= _P.thigh.distanceToSquared(tB);
    }
    for (let k = 0; k < 2; k++) {
      const L = tpl.armIK[k], t = (k === 0) === nearA ? tA : tB;
      if (k) this.chain(L);
      this.reach(L, t);
      // A straight wrist, fingers closed round the rim.
      this.bones[L.foot].quaternion.copy(tpl.info[L.foot].restLocal);
      for (const i of L.fingers) this.bones[i].quaternion.copy(tpl.info[i].restLocal).multiply(_gQ);
    }
  }

  // Layers on top of whatever plays: a flinch bends the spine and snaps the
  // head the way a blow pushes; a landing sinks the hips (the feet stay on
  // the ground, so the knees take it).
  additive(h, key) {
    const tpl = this.tpl, info = tpl.info, bones = this.bones;
    const fk = h.hitAmount ? h.hitAmount() : 0;
    if (fk > 0.001 && key !== 'rag') {
      const hit = h.hit, f = tpl.flip ? -1 : 1;
      // Axis: up × push direction, in the container's frame.
      _w3.set(hit.lz * f, 0, -hit.lx * f).normalize();
      const sp = tpl.spineIdx || (tpl.spineIdx = ['Bip01_Spine1', 'Bip01_Spine2', 'Bip01_Neck', 'Bip01_Head'].map((n) => info.findIndex((i) => i.name === n)));
      const share = hit.part === 'head' ? [0.08, 0.1, 0.25, 0.55] : hit.part === 'legs' ? [0.15, 0.1, 0.05, 0.05] : [0.3, 0.3, 0.12, 0.12];
      for (let j = 0; j < 4; j++) {
        const i = sp[j];
        if (i < 0) continue;
        // Parent's frame in container space.
        _q3.copy(tpl.rootParentQ);
        const path = [];
        for (let p = info[i].parent; p >= 0; p = info[p].parent) path.unshift(p);
        for (const p of path) _q3.multiply(bones[p].quaternion);
        _q4.setFromAxisAngle(_w3, fk * share[j] * 1.1);
        // local' = P⁻¹ · R · P · local
        _q5.copy(_q3).invert().multiply(_q4).multiply(_q3);
        bones[i].quaternion.premultiply(_q5);
      }
    }
    // A limp: the hips drop and the body tips over the bad leg as it takes
    // the weight.
    if (h.limp > 0.01 && this.locoOn && key.startsWith('loco') && (h.animSpeed || 0) > 0.3) {
      const st = Math.max(0, Math.sin(this.phase * Math.PI * 2));
      if (!tpl.down) {
        const m3 = new THREE.Matrix3().setFromMatrix4(tpl.rootParentInv);
        tpl.down = new THREE.Vector3(0, -1, 0).applyMatrix3(m3);
      }
      bones[tpl.rootIndex].position.addScaledVector(tpl.down, (h.limp * 0.07 * st) / this.k);
      const sp = tpl.spineIdx || (tpl.spineIdx = ['Bip01_Spine1', 'Bip01_Spine2', 'Bip01_Neck', 'Bip01_Head'].map((n) => info.findIndex((i) => i.name === n)));
      const i = sp[0];
      if (i >= 0) {
        _q3.copy(tpl.rootParentQ);
        const path = [];
        for (let p = info[i].parent; p >= 0; p = info[p].parent) path.unshift(p);
        for (const p of path) _q3.multiply(bones[p].quaternion);
        _w3.set(0, 0, tpl.flip ? -1 : 1);
        _q4.setFromAxisAngle(_w3, h.limp * 0.24 * st);
        _q5.copy(_q3).invert().multiply(_q4).multiply(_q3);
        bones[i].quaternion.premultiply(_q5);
      }
    }
    // Drunk: the upper body rolls side to side and slumps forward.
    if (h.drunkK > 0.01 && (key.startsWith('loco') || key === 'idle')) {
      const sp = tpl.spineIdx || (tpl.spineIdx = ['Bip01_Spine1', 'Bip01_Spine2', 'Bip01_Neck', 'Bip01_Head'].map((n) => info.findIndex((i) => i.name === n)));
      const i = sp[0];
      if (i >= 0) {
        _q3.copy(tpl.rootParentQ);
        const path = [];
        for (let p = info[i].parent; p >= 0; p = info[p].parent) path.unshift(p);
        for (const p of path) _q3.multiply(bones[p].quaternion);
        const ph = (h.animClock || 0) * 1.55 + (h.drunkPh || 0);
        _w3.set(0, 0, tpl.flip ? -1 : 1);
        _q4.setFromAxisAngle(_w3, h.drunkK * 0.16 * Math.sin(ph));
        _q5.copy(_q3).invert().multiply(_q4).multiply(_q3);
        bones[i].quaternion.premultiply(_q5);
        _w3.set(1, 0, 0);
        _q4.setFromAxisAngle(_w3, h.drunkK * (0.1 + 0.05 * Math.sin(ph * 0.5)));
        _q5.copy(_q3).invert().multiply(_q4).multiply(_q3);
        bones[i].quaternion.premultiply(_q5);
      }
    }
    const L = h.land;
    if (L && FEET_MODES.has(key)) {
      const t = L.t, k = L.k * (t < 0.08 ? t / 0.08 : Math.max(0, 1 - (t - 0.08) / 0.37) ** 2);
      if (!tpl.down) {
        const m3 = new THREE.Matrix3().setFromMatrix4(tpl.rootParentInv);
        tpl.down = new THREE.Vector3(0, -1, 0).applyMatrix3(m3);
      }
      bones[tpl.rootIndex].position.addScaledVector(tpl.down, (k * 0.16) / this.k);
    }
  }

  // Feet on the ground: a foot that touches down is pinned where it landed
  // until it lifts again (no skating through turns, starts and stops, or
  // when the body leans), and is kept above the ground; the leg reaches it
  // with two-bone IK, the knee staying in its plane.
  feet(h, key, dt) {
    const tpl = this.tpl, S = this.feetS;
    const on = FEET_MODES.has(key) && (key !== 'proc' || PROC_FEET.has(h.animState)) && !h.air && h.root.parent && h.root.parent.isScene && tpl.legIK.length === 2;
    if (!on) { S[0].lock = S[1].lock = null; S[0].w = S[1].w = 0; return; }
    const r = h.root;
    _M.compose(r.position, r.quaternion, r.scale);
    this.container.updateMatrix();
    _CW.multiplyMatrices(_M, this.container.matrix);
    _CWi.copy(_CW).invert();
    const g0 = r.position.y;
    const moving = (h.animSpeed || 0) > 0.15;
    for (let li = 0; li < 2; li++) {
      const L = tpl.legIK[li], st = S[li];
      this.chain(L);
      // Animated ankle in the world.
      _a.copy(_P.foot).applyMatrix4(_CW);
      const rest = L.ankleY;
      const contact = _a.y - g0 < rest + 0.035;
      st.cool = Math.max(0, (st.cool || 0) - dt);
      if (contact && !st.lock && !st.cool) {
        // Touchdown: pinned where the foot is shown now (no jump, no glide).
        const at = st.w > 0 && st.hold ? _b.copy(_a).lerp(st.hold, st.w) : _b.copy(_a);
        st.lock = new THREE.Vector3(at.x, g0 + rest, at.z);
        st.w = 1;
      }
      if (!contact) st.lock = null;
      // Too far from where the animation wants it (a turn on the spot, a
      // shove): step - the foot lifts and lands again under the body.
      if (st.lock && Math.hypot(st.lock.x - _a.x, st.lock.z - _a.z) > (moving ? 0.32 : 0.2)) { st.lock = null; st.lift = 1; st.cool = 0.16; }
      // Lifting off: the foot leaves the pin as it rises (toe-off), so any
      // catching up happens in the air, not along the ground.
      if (!st.lock) st.w = Math.max(0, Math.min(st.w - dt / (st.lift > 0 ? 0.2 : 0.3), st.lift > 0 ? 1 : 1 - (_a.y - g0 - rest - 0.035) / 0.05));
      if (st.lock) st.hold = st.hold ? st.hold.copy(st.lock) : st.lock.clone();
      if (st.w <= 0) st.lift = 0;
      // Target: the animated ankle, pulled towards the pin, never in the ground.
      _b.copy(_a);
      if (st.w > 0 && st.hold) _b.lerp(st.hold, st.w);
      if (st.lift > 0 && !st.lock) _b.y += Math.sin(Math.PI * Math.min(1, 1 - st.w)) * 0.07 * Math.min(1, st.w * 4);
      _b.y = Math.max(_b.y, g0 + rest * 0.97);
      if (_b.distanceToSquared(_a) < 1e-6) continue;
      _b.applyMatrix4(_CWi);
      // Out of the leg's reach (the body turned or was pushed away): step.
      if (st.lock && _b.distanceTo(_P.thigh) > 0.95 * (_P.thigh.distanceTo(_P.calf) + _P.calf.distanceTo(_P.foot))) { st.lock = null; st.lift = 1; st.cool = 0.16; }
      this.reach(L, _b);
    }
  }

  // Container-space positions and rotations along the root → foot path.
  chain(L) {
    const tpl = this.tpl, bones = this.bones;
    _Mc.copy(tpl.rootParentM);
    for (const i of L.path) {
      const b = bones[i];
      _Ml.compose(b.position, b.quaternion, _one);
      _Mc.multiply(_Ml);
      if (i === L.thigh) { _Mc.decompose(_P.thigh, _R.thigh, _s3); _R.par.copy(_R.thigh).multiply(_q.copy(b.quaternion).invert()); }
      else if (i === L.calf) _Mc.decompose(_P.calf, _R.calf, _s3);
      else if (i === L.foot) _Mc.decompose(_P.foot, _R.foot, _s3);
    }
  }

  // Two-bone IK in container space: thigh and calf turn so the ankle meets t.
  reach(L, t) {
    const bones = this.bones;
    const A = _P.thigh, B = _P.calf, C = _P.foot;
    const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
    _d1.subVectors(t, A);
    let d = _d1.length();
    if (d < 1e-4) return;
    d = Math.min(d, (l1 + l2) * 0.9995);
    _d1.normalize();
    // Knee direction: the current knee's offset off the hip-ankle line.
    _d2.subVectors(B, A);
    _d2.addScaledVector(_d1, -_d2.dot(_d1));
    if (_d2.lengthSq() < 1e-8) _d2.set(0, 0, this.tpl.flip ? -1 : 1);
    _d2.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const hk = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const nB = _d3.copy(A).addScaledVector(_d1, a).addScaledVector(_d2, hk);
    // Thigh: old knee direction → new.
    _q.setFromUnitVectors(_v.subVectors(B, A).normalize(), _w3.subVectors(nB, A).normalize());
    const thighW = _q3.copy(_q).multiply(_R.thigh);
    // Calf: its direction after the thigh turned → towards the target.
    const calfW0 = _q4.copy(_q).multiply(_R.calf);
    _v.subVectors(C, B).applyQuaternion(_q).normalize();
    _q2.setFromUnitVectors(_v, _w3.subVectors(t, nB).normalize());
    const calfW = _q5.copy(_q2).multiply(calfW0);
    bones[L.thigh].quaternion.copy(_q.copy(_R.par).invert().multiply(thighW));
    bones[L.calf].quaternion.copy(_q.copy(thighW).invert().multiply(calfW));
    // The foot keeps its own orientation.
    bones[L.foot].quaternion.copy(_q.copy(calfW).invert().multiply(_R.foot));
  }

  // Start a clip (cross-fading from the one playing).
  play(name, once) {
    const clip = clipFor(this.tpl, `${this.sex}_${name}`);
    if (!clip) return false;
    const a = this.mixer.clipAction(clip);
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopPingPong, Infinity);
    a.clampWhenFinished = true;
    // People do not all move in step: start somewhere in the clip.
    a.time = Math.random() * Math.max(0, clip.duration - 2.5);
    a.play();
    if (this.cur && this.cur !== a) this.cur.crossFadeTo(a, 0.6, false);
    this.cur = a; this.curName = name;
    return true;
  }

  // Motion capture pose for m. False if its clips are missing.
  motion(m, h, dt) {
    const tpl = this.tpl, S = this.sex, mixer = this.mixer;
    if (m.base === 'loco') {
      // Two neighbouring gaits blended by speed, in step: one phase drives
      // both, advancing by the distance covered over the blended stride.
      const sp = h.animSpeed || 0;
      let i = 0;
      while (i < 3 && sp >= GAIT_BLEND[i][1]) i++;
      const w = i < 3 ? smooth(GAIT_BLEND[i][0], GAIT_BLEND[i][1], sp) : 0;
      const gA = GAITS[i], gB = GAITS[Math.min(3, i + 1)];
      const cA = clipFor(tpl, `${S}_${gA.name}`), cB = clipFor(tpl, `${S}_${gB.name}`);
      if (!cA || !cB) return false;
      const sA = gA[S] * cA.duration, sB = gB[S] * cB.duration;
      // Walking backwards (strafing while aiming): the cycle runs in reverse.
      const back = Math.abs(h.strafeYaw || 0) > 1.92 ? -1 : 1;
      // (a limp: quick off the bad leg, long on the good one)
      const lk = h.limp ? (this.phase < 0.5 ? 1 + 0.7 * h.limp : 1 - 0.35 * h.limp) : 1;
      this.phase = (this.phase + back * lk * (dt * sp) / (sA + (sB - sA) * w) + 1) % 1;
      for (const g of GAITS) {
        const c = clipFor(tpl, `${S}_${g.name}`);
        if (!c) continue;
        const a = mixer.clipAction(c);
        if (!this.locoOn) { a.reset(); a.play(); a.paused = true; }
        const wt = g === gA && g === gB ? 1 : g === gA ? 1 - w : g === gB ? w : 0;
        a.setEffectiveWeight(wt);
        a.time = this.phase * c.duration;
      }
      this.locoOn = true;
      mixer.update(0);
    } else {
      let name = m.base;
      if (name === 'idle') name = IDLES.includes(this.curName) ? this.curName : IDLES[Math.floor(Math.random() * IDLES.length)];
      if (name === 'talk') name = this.curName && this.curName.startsWith('gestic') ? this.curName : 'gestic_talk_neutral_01';
      const variants = m.base === 'idle' ? IDLES : m.base === 'talk' ? ['gestic_talk_neutral_01', 'gestic_listen_neutral_01'] : null;
      if (this.curName !== name && !this.play(name, !!variants)) return false;
      // Near the end of a one-shot: on to another variant (talk, listen,
      // talk; idles in turn).
      const a = this.cur, d = a.getClip().duration;
      if (variants && a.time > d - 0.7) {
        const others = variants.filter((v) => v !== this.curName);
        this.play(others[Math.floor(Math.random() * others.length)], true);
      }
      mixer.update(dt);
    }
    this.compose(m, h);
    return true;
  }

  // Mocap rotations (and procedural ones for the masked part) into the
  // final pose, kept in character space across the seam; head glance.
  compose(m, h) {
    const tpl = this.tpl, info = tpl.info, bones = this.bones, F = this.F, n = bones.length;
    const anim = tpl.animated;
    for (let i = 0; i < n; i++) {
      if (anim && !anim[i]) bones[i].quaternion.copy(info[i].restLocal);
      F[i].multiplyQuaternions(info[i].parent >= 0 ? F[info[i].parent] : tpl.rootParentQ, bones[i].quaternion);
    }
    const ri = tpl.rootIndex, rest = info[ri].restPos;
    // The clip stores the pelvis as an offset from standing (cm): on this
    // avatar's own standing height.
    const root = bones[ri].position;
    root.multiplyScalar(rest.y / (this.sex === 'f' ? 91.9 : 89.5)).add(rest);
    const mask = m.proc ? tpl.masks[m.proc] : null;
    if (mask) {
      this.computeProc(h);
      const W = this.W;
      for (let i = 0; i < n; i++) if (mask[i]) F[i].copy(W[i]);
      if (mask[ri]) root.copy(this.procRoot);
    }
    // Strafing: the hips and legs turn towards the travel direction (or
    // away from it when walking backwards), the aiming upper body does not.
    const sy = m.base === 'loco' && m.proc === 'upper' ? h.strafeYaw || 0 : 0;
    let legYaw = Math.abs(sy) > 1.92 ? sy - Math.sign(sy) * Math.PI : sy;
    legYaw = Math.max(-1.25, Math.min(1.25, legYaw));
    this.legYaw += (legYaw - this.legYaw) * Math.min(1, this.dtLast * 10);
    const yawed = Math.abs(this.legYaw) > 0.01 && mask && !mask[ri];
    if (yawed) {
      _yaw.setFromAxisAngle(_up, this.legYaw);
      // The whole captured body turns (the masked upper part keeps its own
      // character-space rotations).
      for (let i = 0; i < n; i++) if (!mask[i]) F[i].premultiply(_yaw);
      bones[ri].quaternion.copy(_q2.copy(tpl.rootParentQ).invert().multiply(F[ri]));
    }
    // A glance at the player: the head (and a little the neck) turn.
    const look = h.lookY || 0;
    const hi = tpl.headIndex ?? (tpl.headIndex = info.findIndex((i) => i.name === 'Bip01_Head'));
    const ni = tpl.neckIndex ?? (tpl.neckIndex = info.findIndex((i) => i.name === 'Bip01_Neck'));
    const turn = Math.abs(look) > 0.01 && !(mask && hi >= 0 && mask[hi]);
    if (turn && ni >= 0) F[ni].premultiply(_yaw.setFromAxisAngle(_up, look * 0.3));
    if (turn && hi >= 0) F[hi].premultiply(_yaw.setFromAxisAngle(_up, look * (ni >= 0 ? 0.7 : 1)));
    if (mask || turn || yawed) {
      for (let i = 0; i < n; i++) {
        const par = info[i].parent;
        const own = (mask && mask[i]) || (turn && (i === hi || i === ni)) || (yawed && i === ri);
        // Seam: below a part that changed hands, or beside the turned head
        // under the neck (the shoulders), keep the captured rotation.
        const seam = par >= 0 && ((mask && mask[par] && !mask[i]) || (turn && par === ni) || (yawed && par === ri && !mask[i]));
        if (!own && !seam) continue;
        const pw = info[i].parent >= 0 ? F[info[i].parent] : tpl.rootParentQ;
        bones[i].quaternion.copy(_q2.copy(pw).invert().multiply(F[i]));
      }
      // Below a turned head or a masked part, the rest follow their parent
      // as captured: their local rotations were not touched.
    }
  }

  // Copy the procedural pose onto the skeleton.
  computeProc(h) {
    const tpl = this.tpl, J = this.J;
    // Joint rotations in character space (the rig's root frame).
    const M = tpl.mirror;
    for (const j of JOINTS) {
      const q = J[j] || (J[j] = new THREE.Quaternion());
      // Mirrored across the x = 0 plane: (x, y, z, w) → (x, -y, -z, w).
      _q.copy(h[j].quaternion);
      if (M && j !== 'head') { _q.y = -_q.y; _q.z = -_q.z; }
      const p = PARENT[j];
      if (p) q.multiplyQuaternions(J[p], _q);
      else q.copy(_q);
    }
    // The avatar container may be turned round (half a turn about y):
    // express the rig's rotations and offsets in its frame.
    const flip = tpl.flip;
    const fq = (q) => { if (flip) { q.x = -q.x; q.z = -q.z; } return q; };
    const info = tpl.info, W = this.W, RP = this.RP || (this.RP = info.map(() => new THREE.Quaternion())), bones = this.bones;
    for (let i = 0; i < info.length; i++) {
      const it = info[i];
      // Procedural rotation of this bone: its joint's, or its parent's.
      if (it.joint) fq(RP[i].copy(J[it.joint]));
      else if (it.parent >= 0) RP[i].copy(RP[it.parent]);
      else RP[i].identity();
      // Wanted rotation in character space.
      W[i].copy(RP[i]).multiply(it.align).multiply(it.rest);
    }
    // Pelvis: where the rig's hips are, at the avatar's own hip height.
    const body = h.body, hips = h.hips, k = this.k;
    _v.set((M ? -hips.position.x : hips.position.x) / k, (hips.position.y - HIPS_REST) / k, hips.position.z / k);
    if (flip) { _v.x = -_v.x; _v.z = -_v.z; }
    _v.add(tpl.pelvisRestW).applyQuaternion(fq(_q.copy(J.body)));
    _v.x += (flip !== M ? -body.position.x : body.position.x) / k;
    _v.y += body.position.y / k;
    _v.z += (flip ? -body.position.z : body.position.z) / k;
    // The root bone moves with the pelvis (biped skeleton).
    _v.sub(tpl.pelvisRestW).add(tpl.rootRestW);
    this.procRoot.copy(_v.applyMatrix4(tpl.rootParentInv));
  }

  writeProc() {
    const tpl = this.tpl, info = tpl.info, W = this.W, bones = this.bones;
    for (let i = 0; i < info.length; i++) {
      const pw = info[i].parent >= 0 ? W[info[i].parent] : tpl.rootParentQ;
      bones[i].quaternion.copy(_q2.copy(pw).invert().multiply(W[i]));
    }
    bones[tpl.rootIndex].position.copy(this.procRoot);
  }
}

// Called by Humanoid.animate: put an avatar on this person or take it off.
// The pose is copied later, just before drawing (avatarFrame).
export function updateAvatar(h) {
  h.avFrame = CFG.frame;
  const e = h.root.matrixWorld.elements, c = CFG.cam;
  const d = Math.hypot(e[12] - c.x, e[13] - c.y, e[14] - c.z);
  const want = h.hero || h.vip || (h.avatar ? d < CFG.far && CFG.max > 0 : d < CFG.near && live.size < CFG.max);
  if (!want || !h.root.visible) {
    if (h.avatar) releaseAvatar(h);
    return;
  }
  if (!h.avatar) {
    const tpl = readyAvatar(h.avatarName);
    if (!tpl) { loadAvatar(h.avatarName); return; }
    h.avatar = new AvatarRig(tpl, h, h.avatarK);
    live.add(h);
    h.showBody(false);
  }
}

export function releaseAvatar(h) {
  if (!h.avatar) return;
  h.avatar.dispose();
  h.avatar = null;
  live.delete(h);
  h.showBody(true);
}

// Once a frame, before drawing: camera position, budget for the quality
// level, and avatars left on people nobody animates any more (frozen far
// away, removed from the scene).
export function avatarFrame(camera, quality) {
  CFG.frame++;
  HAIR.n = 0;
  camera.getWorldPosition(CFG.cam);
  CFG.max = quality === 'ultra' ? 24 : quality === 'haute' ? 12 : 0;
  CFG.small = quality !== 'ultra';
  for (const h of live) {
    let inScene = false;
    for (let o = h.root; o; o = o.parent) if (o.isScene) { inScene = true; break; }
    if (CFG.frame - h.avFrame > 20 || !inScene) { releaseAvatar(h); continue; }
    // The pose, as the game left it this frame (after animate and any tweak).
    h.avatar.hold(true);
    h.avatar.apply(h);
  }
}
