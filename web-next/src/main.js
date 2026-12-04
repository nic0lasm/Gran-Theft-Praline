// Bellecour prototype: the real Lyon (photomesh) with the new engine stack
// (three.js WebGPU, 3d-tiles-renderer, Jolt). Walk, drive, look around.
//
// URL options: ?webgl (force the WebGL 2 backend), ?q=ultra|haute|basse (fixed
// level; by default the level adapts to the machine, adapt.js),
// ?tiles=<url of a tileset.json>, ?cam=x,y,z,yaw,pitch (start in photo mode),
// ?brut (photomesh without the street layer's cut).

import * as THREE from 'three/webgpu';
import { createGraphics } from './render.js';
import { createAutoQuality } from './adapt.js';
import { createTiles, loadCityData } from './city.js';
import { createPhysics } from './physics.js';
import { createCarMesh } from './car.js';
import { createStreet } from './street.js';
import { createFacades } from './facades.js';
import { createFurniture } from './furniture.js';
import { createMarkings } from './markings.js';
import { createUpperFacades } from './upper.js';
import { createPeople } from './people.js';
import { createTraffic } from './traffic.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
// Tiles next to the game (tuiles/<zone>/), served apart from the build.
const TILES_URL = params.get('tiles') || new URL(`${import.meta.env.BASE_URL}tuiles/bellecour/tileset.json`, location.href).href;

// Spawn of the game: rue de la République between the Fnac and the McDonald's,
// looking down the street towards Place Bellecour.
const SPAWN = { x: 85.99, z: 524.43, yaw: 2.84 };

const gfx = await createGraphics($('view'), { forceWebGL: params.has('webgl') });
const city = await loadCityData();
const tiles = createTiles(gfx, TILES_URL);
const auto = createAutoQuality(gfx, { onLevel: () => tiles.applyQuality() });
if (params.get('q')) auto.fix(params.get('q'));
const street = await createStreet(gfx, city);
window.__street = street;
const facades = await createFacades(gfx, city, street);
const furniture = await createFurniture(gfx, city, street, facades);
const markings = await createMarkings(gfx, city, street);
// ?fondu keeps the photomesh's own upper facades.
const upper = params.has('fondu') ? null : createUpperFacades(gfx, city, street, facades, tiles.tiles);
const people = createPeople(gfx, city, street, facades);
// ?brut shows the photomesh as it is, without the street layer's cut.
if (!params.has('brut')) tiles.tiles.addEventListener('load-model', ({ scene }) => street.adopt(scene));
const physics = await createPhysics();
physics.addGround(city.ground, city.heights);
physics.addBuildings(city.buildings);
// ?sansvoitures: no traffic.
const traffic = params.has('sansvoitures') ? null : await createTraffic(gfx, city, physics);

// --- input ------------------------------------------------------------------
const keys = new Set();
const pressed = new Set();
addEventListener('keydown', (e) => {
  if (!keys.has(e.code)) pressed.add(e.code);
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const look = { yaw: SPAWN.yaw, pitch: -0.08 };
const canvas = $('view');
canvas.addEventListener('click', () => canvas.requestPointerLock?.());
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  look.yaw -= e.movementX * 0.0022;
  look.pitch = THREE.MathUtils.clamp(look.pitch - e.movementY * 0.0022, -1.2, 0.9);
});
const down = (...codes) => codes.some((c) => keys.has(c));
const hit = (code) => pressed.has(code);

// --- player -----------------------------------------------------------------
const spawnY = city.heightAt(SPAWN.x, SPAWN.z);
const walker = physics.createCharacter(SPAWN.x, spawnY + 0.05, SPAWN.z);
const body = new THREE.Group();
{
  const cloth = new THREE.MeshStandardMaterial({ color: 0x2c3447, roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9a77f, roughness: 0.6 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.75, 6, 12), cloth);
  torso.position.y = 1.1;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), skin);
  head.position.y = 1.68;
  const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.62, 4, 10), new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.9 }));
  legs.position.y = 0.45;
  for (const m of [torso, head, legs]) {
    m.castShadow = true;
    body.add(m);
  }
}
gfx.scene.add(body);

// --- car --------------------------------------------------------------------
const carSpawn = { x: 78, z: 561 }; // rue Président Édouard Herriot side street
const carSim = physics.createCar(carSpawn.x, city.heightAt(carSpawn.x, carSpawn.z) + 0.8, carSpawn.z, 2.84);
const car = createCarMesh(gfx.scene, carSim);

// --- camera modes -------------------------------------------------------------
let mode = 'walk'; // walk | drive | photo
const photo = { pos: new THREE.Vector3(), yaw: 0, pitch: 0 };
if (params.get('cam')) {
  const [x, y, z, yaw, pitch] = params.get('cam').split(',').map(Number);
  photo.pos.set(x, y, z);
  photo.yaw = yaw || 0;
  photo.pitch = pitch || 0;
  mode = 'photo';
}
const camTarget = new THREE.Vector3();
const camPos = new THREE.Vector3();
const tmp = new THREE.Vector3();
let playerPos = { x: SPAWN.x, y: spawnY, z: SPAWN.z };
let speed = 0;

function update(dt) {
  dt = Math.min(dt, 1 / 20);
  if (hit('KeyP')) {
    mode = mode === 'photo' ? 'walk' : 'photo';
    photo.pos.copy(gfx.camera.position);
    photo.yaw = look.yaw;
    photo.pitch = look.pitch;
  }
  if (hit('F3')) $('stats').hidden = !$('stats').hidden;
  if (hit('KeyE') && mode !== 'photo') {
    if (mode === 'walk') {
      const p = car.pose.body.p;
      if (p && Math.hypot(p[0] - playerPos.x, p[2] - playerPos.z) < 3.5) mode = 'drive';
    } else if (car.pose.speed < 3) {
      const p = car.pose.body.p;
      const side = new THREE.Vector3(-2, 0, 0).applyQuaternion(car.root.quaternion);
      walker.teleport(p[0] + side.x, city.heightAt(p[0] + side.x, p[2] + side.z) + 0.1, p[2] + side.z);
      mode = 'walk';
    }
  }

  // Inputs: physical keys, so ZQSD on AZERTY works like WASD.
  const fwd = (down('KeyW', 'ArrowUp') ? 1 : 0) - (down('KeyS', 'ArrowDown') ? 1 : 0);
  const side = (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0);

  if (mode === 'walk') {
    const run = down('ShiftLeft', 'ShiftRight') ? 6.5 : 2.6;
    const fx = -Math.sin(look.yaw), fz = -Math.cos(look.yaw);
    let vx = (fx * fwd + -fz * side) * run;
    let vz = (fz * fwd + fx * side) * run;
    const len = Math.hypot(vx, vz);
    if (len > run) {
      vx *= run / len;
      vz *= run / len;
    }
    playerPos = walker.update(dt, vx, vz, hit('Space'));
    if (len > 0.1) body.rotation.y = Math.atan2(vx, vz);
    carSim.drive(0, 0, 0, 1);
    speed = len;
  } else if (mode === 'drive') {
    const pose = car.pose;
    let forward = fwd, brake = 0;
    // Brake first when asking to go against the motion.
    const v = pose.speed || 0;
    if (fwd < 0 && v > 1 && pose.movingForward) {
      forward = 0;
      brake = 1;
    }
    carSim.drive(forward, side, brake, down('Space') ? 1 : 0);
  } else {
    carSim.drive(0, 0, 0, 1);
  }

  physics.step(dt);
  const pose = car.sync();
  {
    const q = car.root.quaternion;
    const f = tmp.set(0, 0, 1).applyQuaternion(q);
    const vel = (pose.prev ? [pose.body.p[0] - pose.prev[0], pose.body.p[2] - pose.prev[2]] : [0, 0]);
    pose.movingForward = vel[0] * f.x + vel[1] * f.z >= 0;
    pose.prev = pose.body.p.slice();
  }

  // Camera.
  const cam = gfx.camera;
  if (mode === 'photo') {
    const s = (down('ShiftLeft') ? 40 : 8) * dt;
    const fx = -Math.sin(look.yaw), fz = -Math.cos(look.yaw);
    photo.pos.x += (fx * fwd - fz * side) * s;
    photo.pos.z += (fz * fwd + fx * side) * s;
    photo.pos.y += ((down('KeyE') ? 1 : 0) - (down('KeyQ') ? 1 : 0)) * s;
    if (params.get('cam') && !document.pointerLockElement) {
      look.yaw = photo.yaw;
      look.pitch = photo.pitch;
    }
    cam.position.copy(photo.pos);
    cam.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  } else {
    const anchor = mode === 'drive' ? car.root.position : tmp.set(playerPos.x, playerPos.y, playerPos.z);
    const dist = mode === 'drive' ? 7.5 : 3.6;
    const height = mode === 'drive' ? 1.6 : 1.55;
    if (mode === 'drive' && !document.pointerLockElement) {
      // Chase camera swings behind the car.
      const e = new THREE.Euler().setFromQuaternion(car.root.quaternion, 'YXZ');
      let d = e.y + Math.PI - look.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      look.yaw += d * Math.min(1, dt * 3);
    }
    camTarget.set(anchor.x, anchor.y + height, anchor.z);
    const cp = Math.cos(look.pitch);
    camPos.set(
      camTarget.x + Math.sin(look.yaw) * dist * cp,
      camTarget.y - Math.sin(look.pitch) * dist,
      camTarget.z + Math.cos(look.yaw) * dist * cp,
    );
    const g = city.heightAt(camPos.x, camPos.z) + 0.4;
    if (camPos.y < g) camPos.y = g;
    cam.position.copy(camPos);
    cam.lookAt(camTarget);
    gfx.follow(camTarget);
    speed = mode === 'drive' ? pose.speed : speed;
  }
  body.position.set(playerPos.x, playerPos.y, playerPos.z);
  body.visible = mode === 'walk';

  tiles.update(mode === 'drive' ? pose.speed : 0);
  upper?.update(gfx.camera.position);
  street.trees.update(gfx.camera.position);
  people.update(dt, playerPos);
  traffic?.update(dt, playerPos, performance.now() / 1000, {
    walker: mode === 'walk' ? { x: playerPos.x, z: playerPos.z, r: 1.2, half: 0.4 } : null,
    car: pose.body.p ? { x: pose.body.p[0], z: pose.body.p[2], r: 1.8, half: 2.1 } : null,
  });
  pressed.clear();
}

// --- HUD ----------------------------------------------------------------------
const HINTS = {
  walk: 'ZQSD / WASD : marcher · Maj : courir · Espace : sauter\nE : prendre la voiture · P : mode photo · F3 : mesures · clic : souris',
  drive: 'ZQSD / WASD : conduire · Espace : frein à main · E : descendre',
  photo: 'Mode photo : ZQSD pour voler, A/E pour monter · Maj : vite · P : revenir',
};
let fpsAcc = 0, fpsN = 0, fps = 0;
function hud(dt) {
  $('hint').textContent = HINTS[mode];
  $('speed').textContent = mode === 'drive' ? `${Math.round(speed * 3.6)} km/h` : '';
  fpsAcc += dt;
  fpsN++;
  if (fpsAcc > 0.5) {
    fps = fpsN / fpsAcc;
    fpsAcc = 0;
    fpsN = 0;
    if (!$('stats').hidden) {
      const info = gfx.renderer.info.render;
      const t = tiles.tiles;
      $('stats').textContent =
        `${fps.toFixed(0)} i/s · ${gfx.backend} · qualité ${gfx.quality}` +
        `${auto.enabled ? ` (auto, résolution ${Math.round(auto.scale * 100)} %)` : ''}\n` +
        `appels ${info.drawCalls ?? info.calls} · triangles ${((info.triangles || 0) / 1e6).toFixed(2)} M\n` +
        `tuiles visibles ${t.visibleTiles.size} · chargées ${t.lruCache.itemSet.size} · cache ${(t.lruCache.cachedBytes / 2 ** 20).toFixed(0)} Mo\n` +
        `position ${gfx.camera.position.toArray().map((v) => v.toFixed(1)).join(', ')}`;
    }
  }
}

// --- loop ---------------------------------------------------------------------
let last = performance.now();
let running = true;
function frame() {
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  if (running) update(dt);
  auto.update(dt);
  furniture.update(now / 1000);
  hud(dt);
  gfx.render();
}

// Loading: start once the tiles around the spawn have arrived.
update(1 / 60);
const t0 = performance.now();
await new Promise((resolve) => {
  const wait = () => {
    tiles.update(0);
    gfx.render();
    const p = tiles.tiles.loadProgress;
    $('loading-bar').style.width = `${Math.round(p * 100)}%`;
    if ((p >= 1 && performance.now() - t0 > 1500) || performance.now() - t0 > 45000) resolve();
    else requestAnimationFrame(wait);
  };
  wait();
});
$('loading-text').textContent = `Prêt (${gfx.backend})`;
$('start').hidden = false;
const start = () => {
  $('loading').classList.add('done');
  $('hud').hidden = false;
  canvas.requestPointerLock?.();
  last = performance.now();
};
$('start').addEventListener('click', start, { once: true });
if (params.has('autostart')) start();
gfx.renderer.setAnimationLoop(frame);

// Hooks for the bench and for headless captures.
window.__gtp = {
  THREE,
  renderer: gfx.renderer,
  scene: gfx.scene,
  camera: gfx.camera,
  tiles: tiles.tiles,
  physics,
  gfx,
  facades,
  furniture,
  markings,
  upper,
  people,
  traffic,
  get mode() {
    return mode;
  },
  // Steps the game by dt seconds without waiting for a frame.
  step(dt = 1 / 60) {
    update(dt);
  },
  pause(v = true) {
    running = !v;
  },
  // Photo camera at (x, y, z) looking along yaw / pitch (radians).
  benchPose(x, y, z, yaw = 0, pitch = 0) {
    mode = 'photo';
    photo.pos.set(x, y, z);
    photo.yaw = look.yaw = yaw;
    photo.pitch = look.pitch = pitch;
  },
  player: {
    get position() {
      return playerPos;
    },
  },
};
