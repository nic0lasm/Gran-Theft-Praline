// Work done ahead, while the title screen shows, so that it does not land
// on a frame of play: what was paid the first time something showed up
// (a freeze of a tenth of a second to several seconds on a fast PC).
//
// - The bodies of every kind of vehicle (built once per kind, then shared:
//   the first police car or bus built in the street took 100-150 ms), and
//   what their first dent needs.
// - The shader programs of every material in the scene, the city's rooms
//   and the vehicles above included, compiled in the background by the
//   driver (KHR_parallel_shader_compile, through compileAsync) instead of
//   one after the other the first time each is drawn; and those each
//   object is drawn with into the sun's shadow map. So are the people's
//   avatars and the photographed blocks streamed in during play, before
//   they show.
// - The textures sent to the GPU a few at a time, once the big ones are
//   compressed (compress.js), instead of all those of a new street at once.
//
// Nothing here changes what is drawn. Skipped on software rendering (no
// GPU to warm, and the title screen there must stay free).

import * as THREE from 'three';
import { Vehicle, VEHICLE_TYPES } from '../entities/vehicle.js';
import { AVATAR_WARM } from '../entities/avatar.js';
import { Humanoid, randomOutfit } from '../entities/humanoid.js';
import { crumpleReady, CAR_MAT } from '../entities/carModels.js';
import { LEAD } from '../systems/dogs.js';
import { BLOCK_WARM } from '../world/sliceBlocks.js';
import { buildHeli } from '../entities/heliModel.js';
import { paraWarmMeshes } from '../systems/parachute.js';
import { fishWarmMeshes } from '../systems/fishing.js';
import { cashMat } from '../systems/pickups.js';
import { ARC_MAT, projectileMeshes } from '../systems/combat.js';
import { chargeWarmMeshes } from '../systems/charges.js';
import { bannerMaterial, POLE_MAT } from '../systems/protest.js';
import { BIN_MAT, binGeo } from '../systems/garbage.js';
import { CARD_MAT, CUP_MAT, BAG_MAT, signMaterials } from '../systems/beggars.js';
import { buildCart } from '../systems/chestnuts.js';
import { marketWarmMesh } from '../systems/market.js';
import { boxMesh } from '../systems/pizza.js';
import { BOULE_MATS, JACK_MAT, RING_MAT } from '../systems/petanque.js';
import { SKATE_MATS } from '../entities/skateModel.js';
import { sceneMaterials } from '../systems/crimeScene.js';
import { ticketMesh } from '../systems/wardens.js';
import { FUEL_MAT, STREAM_MAT } from '../systems/fuel.js';
import { wireMesh } from '../systems/taser.js';
import { PRAM_MAT, pramGeo } from '../systems/prams.js';
import { CASE_MAT, caseGeo } from '../systems/suitcases.js';
import { tramWarmMeshes } from '../systems/tram.js';
import { bitsWarmMesh } from '../systems/smallBits.js';

const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// The material an object is drawn with into a shadow map, as three's
// WebGLShadowMap (getDepthMaterial) dresses it, for the program it will
// need: its own depth material, else a plain one per set of settings (kept,
// so that the programs compiled for them stay).
const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
const plainDepth = new Map();
function depthOf(o, m) {
  const side = m.shadowSide !== null ? m.shadowSide : SHADOW_SIDE[m.side];
  const alphaTest = m.alphaToCoverage === true ? 0.5 : m.alphaTest;
  let d = o.customDepthMaterial;
  if (!d) {
    const key = `${side}|${!!m.map}|${!!m.alphaMap}|${alphaTest > 0}|${!!m.displacementMap}|${m.wireframe}`;
    d = plainDepth.get(key);
    if (!d) plainDepth.set(key, d = new THREE.MeshDepthMaterial());
  }
  d.side = side;
  d.alphaMap = m.alphaMap; d.alphaTest = alphaTest; d.map = m.map;
  d.clipShadows = m.clipShadows; d.clippingPlanes = m.clippingPlanes; d.clipIntersection = m.clipIntersection;
  d.displacementMap = m.displacementMap; d.displacementScale = m.displacementScale; d.displacementBias = m.displacementBias;
  d.wireframe = m.wireframe;
  return d;
}
const TEX_BUDGET = 24e6; // bytes sent per slice (a slice per frame or so)
const UP_BUDGET = 12e6; // the same while playing

function texturesOf(scene) {
  const out = new Set();
  scene.traverse((o) => {
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      for (const k in m) {
        const t = m[k];
        if (t && t.isTexture && !t.isRenderTargetTexture && !t.isVideoTexture) out.add(t);
      }
      const u = m.uniforms;
      if (u) for (const k in u) { const t = u[k] && u[k].value; if (t && t.isTexture && !t.isRenderTargetTexture) out.add(t); }
    }
  });
  return out;
}

function bytesOf(t) {
  const im = t.image;
  if (t.isCompressedTexture) return (t.mipmaps || []).reduce((s, m) => s + (m.data ? m.data.byteLength : 0), 0);
  if (!im) return 0;
  return (im.width || 0) * (im.height || 0) * (im.depth || 1) * 4;
}

export class Warmup {
  constructor(game) {
    this.game = game;
    this.done = false;
    this.stage = '';
    this.run().catch((e) => console.warn('Préchauffage interrompu :', e && e.message ? e.message : e)).finally(() => { this.done = true; });
  }

  // Compiles the programs of an object's materials as they will be drawn:
  // into the composer's targets when there is one (linear colour, tone
  // mapping left to the last pass), else to the screen.
  compile(root) {
    const g = this.game, r = g.renderer, prev = r.getRenderTarget();
    const rt = g.gfx.composer ? g.gfx.composer.readBuffer : null;
    r.setRenderTarget(rt);
    let p;
    try { p = r.compileAsync(root, g.camera, g.scene); } finally { r.setRenderTarget(prev); }
    return p;
  }

  // The same for the shadow map: every object that casts a shadow given,
  // for the time of the call, the material it is drawn with there.
  compileShadows(root) {
    const g = this.game;
    if (!g.renderer.shadowMap.enabled) return Promise.resolve();
    const swapped = [];
    root.traverse((o) => {
      if (!o.castShadow || !(o.isMesh || o.isLine || o.isPoints) || !o.material) return;
      swapped.push([o, o.material]);
      o.material = Array.isArray(o.material) ? o.material.map((m) => depthOf(o, m)) : depthOf(o, o.material);
    });
    if (!swapped.length) return Promise.resolve();
    // (drawn there without the scene's fog, as three does; only those
    // objects, the others would be compiled without their fog)
    const fog = g.scene.fog;
    g.scene.fog = null;
    const only = { traverse: (f) => { for (const [o] of swapped) f(o); }, traverseVisible() {} };
    try { return this.compile(only); } finally { g.scene.fog = fog; for (const [o, m] of swapped) o.material = m; }
  }

  // Both, then the textures (an object about to show).
  async ready(root) {
    root.updateMatrixWorld(true);
    await Promise.all([this.compile(root), this.compileShadows(root)]);
    await this.upload(root);
  }

  // The textures of an object not yet uploaded, sent now: a few megabytes a
  // frame, in turn with every other object being made ready (an avatar has
  // two dozen 1024 px textures; several often come in on the same frame).
  upload(root) {
    const go = async () => {
      const r = this.game.renderer, props = r.properties;
      for (const t of texturesOf(root)) {
        if (!t.image || props.get(t).__version === t.version) continue;
        try { r.initTexture(t); } catch (e) { /* at its first draw */ }
        this.upSent = (this.upSent || 0) + bytesOf(t);
        if (this.upSent > UP_BUDGET) { this.upSent = 0; await pause(16); }
      }
    };
    return (this.upQueue = (this.upQueue || Promise.resolve()).then(go, go));
  }

  async run() {
    const g = this.game, r = g.renderer;
    // People's avatars, loaded while playing: their shaders and textures
    // made ready before the first one walks into view.
    AVATAR_WARM.fn = BLOCK_WARM.fn = (root) => this.ready(root);
    await pause(300);
    // 1. A vehicle of every kind, built out of sight (shared bodies,
    // liveries), kept in the scene, hidden, while the shaders compile.
    this.stage = 'vehicles';
    const holder = new THREE.Group();
    holder.name = 'warmup';
    holder.visible = false;
    g.scene.add(holder);
    const built = [];
    for (const type of Object.keys(VEHICLE_TYPES)) {
      try {
        const v = new Vehicle(type, 0, -2000, 0);
        holder.add(v.mesh);
        built.push(v);
        // (and what its first dent needs)
        if (v.parts) crumpleReady(v.parts);
      } catch (e) { /* a kind that cannot be built alone: met in the street */ }
      await pause();
    }
    // (and a passer-by, whose body goes into a batch of its own)
    // (wearing a rider's helmet: its shell and visor; and a balaclava)
    try { const hm = new Humanoid(randomOutfit()); hm.setHelmet(true); hm.setMask(true); holder.add(hm.root); } catch (e) { /* met in the street */ }
    // (and the helicopters, police and television: same materials)
    try { holder.add(buildHeli().root); } catch (e) { /* when it comes */ }
    // (the canopy, its lines, the landing target and its flare: parachute.js)
    try { holder.add(...paraWarmMeshes()); } catch (e) { /* when it comes */ }
    try { holder.add(...fishWarmMeshes()); } catch (e) { /* when it comes */ }
    // (and banknotes dropped in the street)
    try { holder.add(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.002, 0.07), cashMat())); } catch (e) { /* when it comes */ }
    // (and a wheelie bin)
    try { holder.add(new THREE.Mesh(binGeo(0x4b5056), BIN_MAT)); } catch (e) { /* when it comes */ }
    // (and a beggar's cardboard, cup, bag and sign)
    try { const gb = new THREE.BoxGeometry(0.2, 0.02, 0.2); holder.add(new THREE.Mesh(gb, CARD_MAT), new THREE.Mesh(gb, CUP_MAT), new THREE.Mesh(gb, BAG_MAT), new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), signMaterials()[0])); } catch (e) { /* when it comes */ }
    // (and a chestnut seller's cart)
    try { holder.add(buildCart()); } catch (e) { /* when it comes */ }
    // (and the market stalls: one vertex-coloured material)
    try { holder.add(marketWarmMesh()); } catch (e) { /* when it comes */ }
    // (and a pizza box)
    try { holder.add(boxMesh()); } catch (e) { /* when it comes */ }
    // (and a crime scene's tape, posts, markers and blanket)
    try { const M = sceneMaterials(), sg = new THREE.BoxGeometry(0.1, 0.1, 0.1); for (const m of [M.tape, M.post, M.base, M.sheet, ...M.marks]) holder.add(new THREE.Mesh(sg, m)); } catch (e) { /* when it comes */ }
    // (and skateboards)
    try { const sg = new THREE.BoxGeometry(0.1, 0.01, 0.1); for (const m of Object.values(SKATE_MATS)) holder.add(new THREE.Mesh(sg, m)); } catch (e) { /* when it comes */ }
    // (and pétanque boules and the jack)
    try { const sg = new THREE.SphereGeometry(0.04, 8, 6); holder.add(new THREE.Mesh(sg, BOULE_MATS[0]), new THREE.Mesh(sg, BOULE_MATS[1]), new THREE.Mesh(sg, JACK_MAT), new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 8), RING_MAT)); } catch (e) { /* when it comes */ }
    // (and petrol on the ground, an instanced mesh with colours, and a jerrycan's stream)
    try { const im = new THREE.InstancedMesh(new THREE.CircleGeometry(0.5, 6), FUEL_MAT, 1); im.setMatrixAt(0, new THREE.Matrix4()); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3); im.receiveShadow = true; holder.add(im, new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 5), STREAM_MAT)); } catch (e) { /* when it comes */ }
    // (and a wheeled suitcase)
    try { const m = new THREE.Mesh(caseGeo(0), CASE_MAT); m.castShadow = m.receiveShadow = true; holder.add(m); } catch (e) { /* when it comes */ }
    // (and a pram)
    try { const m = new THREE.Mesh(pramGeo(0, 0), PRAM_MAT); m.castShadow = m.receiveShadow = true; holder.add(m); } catch (e) { /* when it comes */ }
    // (and a tram: body, glass, lights, door leaves, its destination)
    try { for (const o of tramWarmMeshes()) holder.add(o); } catch (e) { /* when it comes */ }
    // (and a parking ticket)
    try { holder.add(ticketMesh()); } catch (e) { /* when it comes */ }
    // (a spent case: an instanced mesh with its own colours)
    try { holder.add(bitsWarmMesh()); } catch (e) { /* when it comes */ }
    // (the taser's wires)
    try { holder.add(wireMesh()); } catch (e) { /* when it comes */ }
    // (and a march's banner on its poles)
    try { holder.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 0.25), bannerMaterial()), new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 6), POLE_MAT)); } catch (e) { /* when it comes */ }
    // (and the throw arc's dots: an instanced mesh, and its landing ring)
    try { const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 4), ARC_MAT, 1); im.setMatrixAt(0, new THREE.Matrix4()); holder.add(im, new THREE.Mesh(new THREE.RingGeometry(0.3, 0.4, 8), ARC_MAT)); } catch (e) { /* when it comes */ }
    // (and what is thrown: grenade, bottle, tear gas canister; and the
    // smoke puffs of burnouts and tear gas)
    try { const P = projectileMeshes(); holder.add(P.grenade.clone(), P.bottle.clone(), P.can.clone()); } catch (e) { /* when it comes */ }
    // (and a block of plastic, its lamp lit)
    try { for (const o of chargeWarmMeshes()) holder.add(o); } catch (e) { /* when it comes */ }
    try { if (!g.effects.cloud) g.effects.initCloud(); const C = g.effects.cloud.m, F = g.effects.plumes.flames.m; holder.add(new THREE.Mesh(C.geometry, C.material), new THREE.Mesh(F.geometry, F.material)); } catch (e) { /* when it comes */ }
    // (and the water thrown out of the puddles)
    try { if (!g.puddles.pts) g.puddles.init(); const P = g.puddles.pts; holder.add(new THREE.Points(P.geometry, P.material)); } catch (e) { /* when it comes */ }
    // (and the cars' broken glass and lamps, put on at their first crash)
    try { const bg = new THREE.BoxGeometry(0.1, 0.1, 0.1); for (const m of Object.values(CAR_MAT)) if (m && m.isMaterial) { const o = new THREE.Mesh(bg, m); o.castShadow = o.receiveShadow = true; holder.add(o); } } catch (e) { /* when it comes */ }
    // (and a dog's lead; the sprites of speech bubbles (no fog) and of
    // phone calls and smoke (fog); the splats on the ground: blood, paint)
    try {
      const tex = new THREE.CanvasTexture(document.createElement('canvas'));
      tex.colorSpace = THREE.SRGBColorSpace;
      const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]);
      const splat = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.25, metalness: 0 }), 1);
      splat.setMatrixAt(0, new THREE.Matrix4());
      holder.add(new THREE.Line(lg, LEAD), new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false })), new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true })), splat);
    } catch (e) { /* when it comes */ }
    // (and the sky's reflection probe filter, first run in play)
    // (run once on a blank cube like the probe's, the result let go)
    try { const cube = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType }); g.gfx.pmrem.fromCubemap(cube.texture).dispose(); cube.dispose(); } catch (e) { /* at its first run */ }
    // Their batches (render/batcher.js) made too, so that their batched
    // shaders compile below with the rest.
    const B = g.gfx.batcher;
    holder.updateMatrixWorld(true);
    // (and those of the people and the hero, built but not yet shown)
    g.scene.updateMatrixWorld();
    // (a vehicle's own materials get their batch from the first car in the
    // street that shares them: the one built here counts as such)
    const made = B && B.enabled ? [...B.prepare(g.scene), ...B.prepare(holder, 1)] : [];
    // 2. Every material's program, compiled by the driver in the
    // background, a part of the scene at a time (the shader text is made
    // on this thread).
    this.stage = 'shaders';
    holder.updateMatrixWorld(true);
    // (a part holding lights would count them twice: those parts go in
    // one call over the whole scene)
    let withLights = false;
    for (const c of [...g.scene.children]) {
      if (!c.parent) continue;
      let lit = false;
      c.traverse((o) => { if (o.isLight) lit = true; });
      if (lit) { withLights = true; continue; }
      try { await Promise.all([this.compile(c), this.compileShadows(c)]); } catch (e) { /* drawn as before */ }
      await pause();
    }
    if (withLights) { try { await Promise.all([this.compile(g.scene), this.compileShadows(g.scene)]); } catch (e) { /* drawn as before */ } }
    // 2b. The batched program of every kind of mesh that could be batched
    // later (a material shared by fewer than a few meshes today: the
    // people's clothes, things dropped, cars in a street), else compiled on
    // the frame its batch first draws (a dozen at the start of a game).
    if (B && B.enabled) {
      try {
        const props = r.properties;
        const kinds = B.prepareKinds(g.scene, (m) => { const p = props.get(m).currentProgram; return p ? p.cacheKey : null; });
        made.push(...kinds);
        const batches = { traverse: (f) => { for (const k of kinds) { const b = B.batches.get(k); if (b) f(b.mesh); } }, traverseVisible() {} };
        await Promise.all([this.compile(batches), this.compileShadows(batches)]);
      } catch (e) { /* drawn as before */ }
    }
    g.scene.remove(holder);
    built.length = 0;
    if (made.length) B.dropEmpty(made);
    // 3. The textures, once the big ones are compressed (they would be
    // sent twice otherwise).
    this.stage = 'textures';
    if (g.texturesReady) await g.texturesReady;
    const props = r.properties;
    const list = [...texturesOf(g.scene)].filter((t) => t.image && props.get(t).__version !== t.version);
    let sent = 0;
    for (const t of list) {
      if (props.get(t).__version === t.version || !t.image) continue;
      try { r.initTexture(t); } catch (e) { /* left to its first draw */ }
      sent += bytesOf(t);
      if (sent > TEX_BUDGET) { sent = 0; await pause(16); }
    }
    this.stage = 'done';
  }
}
