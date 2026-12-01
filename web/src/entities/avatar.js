// Realistic people: rigged Microsoft Rocketbox avatars (MIT licence, see
// assets/SOURCES.md), converted to glTF with WebP textures and meshopt
// geometry (assets/avatars/). They are not animated by clips: their
// skeleton copies, frame by frame, the pose of the procedural rig in
// humanoid.js (hips, torso, head, arms, legs), so every state the game
// already plays (walk, run, aim, drive, swim, fall...) drives them as is.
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

const FILES = import.meta.glob('../../../assets/avatars/*.glb', { query: '?url', import: 'default', eager: true });
const URLS = {};
for (const [path, url] of Object.entries(FILES)) URLS[path.split('/').pop().replace('.glb', '')] = url;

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
  male: ['Male_Adult_01', 'Male_Adult_06', 'Male_Adult_08', 'Male_Adult_09', 'Male_Adult_11', 'Male_Adult_16', 'Business_Male_02'],
  female: ['Female_Adult_01', 'Female_Adult_02', 'Female_Adult_03', 'Female_Adult_08', 'Female_Adult_12', 'Female_Adult_17', 'Business_Female_02'],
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
    case 'player': return 'Male_Adult_18';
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
  const tpl = {
    name, scene, flip, mirror, info, rootIndex: index.get(root), rootParentQ, rootParentInv: rootParentM.clone().invert(),
    rootRestW: cp(root), pelvisRestW: pelvis ? cp(pelvis) : cp(root),
    handIndex, handQ, boneScale: rootParentM.getMaxScaleOnAxis(),
  };
  container.remove(scene);
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.castShadow = !(o.material.alphaTest > 0); // hair cards and lashes: no shadow draw
    o.receiveShadow = true;
  });
  return tpl;
}

export function loadAvatar(name) {
  if (templates.has(name)) return templates.get(name);
  const url = URLS[name];
  if (!url) return null;
  const p = loader.loadAsync(url).then((g) => { const t = buildTemplate(name, g); templates.set(name, t); return t; }).catch(() => { templates.set(name, null); return null; });
  templates.set(name, p);
  return p;
}

// A template, if it has finished loading.
export function readyAvatar(name) {
  const t = templates.get(name);
  return t && !(t instanceof Promise) ? t : null;
}

export function preloadAvatars(names) { for (const n of names) loadAvatar(n); }

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3();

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
    this.h = h;
  }

  // Gun and phone: into the avatar's hand, or back to the rig's forearm.
  hold(on) {
    const h = this.h, to = on && this.holder ? this.holder : h.elbowR;
    for (const m of [h.gun, h.phoneMesh]) if (m && m.parent !== to) to.add(m);
    if (h.umbrella) h.umbrella.position.x = on && this.tpl.mirror ? 0.17 : -0.17;
  }

  dispose() {
    this.hold(false);
    this.container.parent?.remove(this.container);
    this.skeleton?.dispose();
  }

  // Copy the procedural pose onto the skeleton.
  apply(h) {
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
      // Wanted rotation in character space, then local to the parent bone.
      W[i].copy(RP[i]).multiply(it.align).multiply(it.rest);
      const pw = it.parent >= 0 ? W[it.parent] : tpl.rootParentQ;
      bones[i].quaternion.copy(_q2.copy(pw).invert().multiply(W[i]));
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
    bones[tpl.rootIndex].position.copy(_v.applyMatrix4(tpl.rootParentInv));
  }
}

// Called by Humanoid.animate: put an avatar on this person or take it off.
// The pose is copied later, just before drawing (avatarFrame).
export function updateAvatar(h) {
  h.avFrame = CFG.frame;
  const e = h.root.matrixWorld.elements, c = CFG.cam;
  const d = Math.hypot(e[12] - c.x, e[13] - c.y, e[14] - c.z);
  const want = h.hero || (h.avatar ? d < CFG.far && CFG.max > 0 : d < CFG.near && live.size < CFG.max);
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
