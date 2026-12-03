// The big wheel of place Bellecour, as it has stood there every winter since
// 2021: 55 m high, 28 closed cabins of six seats, 350 tonnes, brought from
// Italy, its axle east-west and its face to the west (Lyon Capitale and
// LyonMag, 27-28 November 2021); solar panels on the cabins since 2024
// (Lyon Capitale). In 2026-27 it turns from 28 November to 7 March, 11h to
// 22h, 23h on Fridays and Saturdays, 1h during the Fête des Lumières (5-8
// December 2026), 9 € a ride (Citizenkid, 26 November 2026). The game
// follows its calendar (sky.date) and its hours: outside the season the
// square is clear, outside the hours it stands still and dark. Where it
// stands on the square no source says; the colours of its cabins and lights
// neither.
//
// A truss rim on each side, cabins hung on arms outside it so they clear it
// at the top, spokes from the hub's flanges, two A-frame legs a side on a
// ballast frame, a boarding deck. The cabins are instanced and kept level.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { makeSignTexture } from './textures.js';

const N = 28; // cabins
const RIM = 22.2, RIN = 20.8, RP = 25.3; // rim outer and inner rings, cabin pivots
const H = 29.5; // axle height: top of the highest cabin's arm at 55 m
const SIDE = 1.5; // half the distance between the two rims
const FLOOR = 2.95; // a cabin's floor below its pivot

// In the game's calendar: standing from 28 November to 7 March.
export function wheelSeason(date) {
  const m = date.getMonth(), d = date.getDate();
  return (m === 10 && d >= 28) || m === 11 || m === 0 || m === 1 || (m === 2 && d <= 7);
}

// Turning (hour of the day, weekday 0 = Monday).
export function wheelOpen(date, hour, weekday) {
  if (!wheelSeason(date)) return false;
  const m = date.getMonth(), d = date.getDate();
  const fete = m === 11 && d >= 5 && d <= 8;
  if (hour < 1 && m === 11 && d >= 6 && d <= 9) return true; // the festival's late nights
  const close = fete ? 25 : weekday === 4 || weekday === 5 ? 23 : 22;
  return hour >= 11 && hour < close;
}

// A bar between two points.
function bar(a, b, r, seg = 6) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const L = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, L, seg, 1, true);
  g.translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  g.translate(A.x, A.y, A.z);
  return g;
}

function ring(x, r, tube, seg = 160) {
  const g = new THREE.TorusGeometry(r, tube, 6, seg);
  g.rotateY(Math.PI / 2);
  g.translate(x, 0, 0);
  return g;
}

const P = (x, a, r) => [x, Math.sin(a) * r, Math.cos(a) * r];

export function buildWheel(world, x, z, T) {
  const steel = new THREE.MeshStandardMaterial({ color: 0xeeeeea, metalness: 0.45, roughness: 0.38 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3b3e41, metalness: 0.3, roughness: 0.7 });
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  world.scene.add(grp);

  // --- The standing frame: A-frame legs each side, braced, on a ballast
  // frame; the axle, the boarding deck and its stairs.
  const legs = [], base = [];
  const leg = (s, f, y) => { const t = (y - 0.6) / (H - 0.6); return [s * (4.2 - 1.4 * t), y, f * 12 * (1 - t)]; };
  for (const s of [-1, 1]) {
    for (const f of [-1, 1]) legs.push(bar(leg(s, f, 0.6), [s * (SIDE + 1.3), H, 0], 0.48, 10));
    legs.push(bar(leg(s, -1, 9), leg(s, 1, 9), 0.22, 8), bar(leg(s, -1, 18), leg(s, 1, 18), 0.2, 8));
    legs.push(bar(leg(s, -1, 9), leg(s, 1, 18), 0.14, 6), bar(leg(s, 1, 9), leg(s, -1, 18), 0.14, 6));
  }
  legs.push(bar([-(SIDE + 1.6), H, 0], [SIDE + 1.6, H, 0], 0.5, 12)); // axle
  const hub = new THREE.CylinderGeometry(1.3, 1.3, 2 * SIDE + 1.6, 20);
  hub.rotateZ(Math.PI / 2);
  legs.push(hub.translate(0, H, 0));
  for (const s of [-1, 1]) base.push(new THREE.BoxGeometry(1.2, 0.6, 26).translate(s * 4.2, 0.3, 0));
  for (const zz of [-12, -4, 4, 12]) base.push(new THREE.BoxGeometry(9.6, 0.5, 1).translate(0, 0.25, zz));
  // The deck either side of the cabins' path, at the cabins' floor, the
  // walkway across ahead of the cabin, the stairs down to the square.
  const deckY = H - RP - FLOOR;
  for (const s of [-1, 1]) {
    base.push(new THREE.BoxGeometry(2.4, 0.18, 7).translate(s * 2.8, deckY - 0.09, 0));
    for (const zz of [-3.3, 3.3]) base.push(new THREE.BoxGeometry(0.12, deckY, 0.12).translate(s * 3.9, deckY / 2, zz));
    // The rail: posts, a hand rail and a knee rail.
    for (let k = 0; k <= 4; k++) base.push(new THREE.BoxGeometry(0.05, 1, 0.05).translate(s * 3.97, deckY + 0.5, -3.45 + k * 1.725));
    for (const y of [0.5, 1]) base.push(new THREE.BoxGeometry(0.05, 0.05, 6.9).translate(s * 3.97, deckY + y, 0));
  }
  // The stairs off the west deck, down towards the ticket booth.
  const steps = 7, rise = deckY / steps;
  for (let k = 0; k < steps; k++) base.push(new THREE.BoxGeometry(1.4, rise, 0.3).translate(-3.3, (k + 0.5) * rise, 3.5 + (steps - k) * 0.3 - 0.15));
  const frame = new THREE.Mesh(mergeGeometries(legs.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { g.deleteAttribute('uv'); return g; })), steel);
  const ballast = new THREE.Mesh(mergeGeometries(base.map((g) => g.toNonIndexed())), dark);
  frame.castShadow = ballast.castShadow = true;
  frame.receiveShadow = ballast.receiveShadow = true;
  grp.add(frame, ballast);

  // --- The wheel: two truss rims, spokes from the hub's flanges, the arms
  // carrying the cabins' pivots, ties across at each arm.
  const wheel = new THREE.Group();
  wheel.position.y = H;
  grp.add(wheel);
  const parts = [];
  for (const s of [-1, 1]) {
    const sx = s * SIDE;
    parts.push(ring(sx, RIM, 0.2), ring(sx, RIN, 0.16));
    for (let k = 0; k < 2 * N; k++) {
      const a0 = (k / (2 * N)) * Math.PI * 2, a1 = ((k + 1) / (2 * N)) * Math.PI * 2;
      parts.push(bar(P(sx, a0, k % 2 ? RIN : RIM), P(sx, a1, k % 2 ? RIM : RIN), 0.07, 5));
    }
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      // Spokes, crossed: from the flange a little ahead and behind.
      for (const d of [-1, 1]) parts.push(bar(P(s * (SIDE + 0.7), a + d * 0.22, 1.2), P(sx, a, RIN), 0.055, 5));
      // The arm out to the pivot: a triangle off the two rings.
      parts.push(bar(P(sx, a - 0.035, RIM), P(sx, a, RP), 0.1, 6), bar(P(sx, a + 0.035, RIM), P(sx, a, RP), 0.1, 6));
    }
  }
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    // Ties between the rims half-way between the arms (the cabins pass
    // through at the arms), the pivot bar out at each arm.
    parts.push(bar(P(-SIDE, a + Math.PI / N, RIM), P(SIDE, a + Math.PI / N, RIM), 0.09, 5), bar(P(-SIDE - 0.1, a, RP), P(SIDE + 0.1, a, RP), 0.12, 6));
  }
  const rimMesh = new THREE.Mesh(mergeGeometries(parts.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; })), steel);
  rimMesh.castShadow = true;
  wheel.add(rimMesh);

  // LED strips along the rims and the spokes, lit after dark while it turns.
  const strips = [];
  for (const s of [-1, 1]) {
    strips.push(ring(s * (SIDE + 0.24), RIM, 0.07, 224), ring(s * (SIDE + 0.2), RIN, 0.06, 224));
    for (let k = 0; k < N; k++) for (const d of [-1, 1]) {
      const a = (k / N) * Math.PI * 2;
      const A = P(s * (SIDE + 0.7), a + d * 0.22, 1.2), B = P(s * SIDE, a, RIN);
      // Along the spoke, a hand's breadth outside it.
      A[0] += s * 0.12; B[0] += s * 0.12;
      strips.push(bar(A, B, 0.045, 4));
    }
  }
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0 });
  const bulbs = new THREE.Mesh(mergeGeometries(strips.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; })), bulbMat);
  wheel.add(bulbs);

  // --- Cabins: an enclosed six-seat cabin, white, a band of tinted glass, a
  // solar panel on the roof; the hanger up to the pivot bar.
  const body = [], glass = [], solar = [], hang = [];
  body.push(new RoundedBoxGeometry(2.3, 0.42, 1.9, 2, 0.15).translate(0, -FLOOR - 0.19, 0));
  body.push(new RoundedBoxGeometry(2.36, 0.32, 1.96, 2, 0.12).translate(0, -0.9, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.push(new THREE.BoxGeometry(0.1, 1.9, 0.1).translate(sx * 1.1, -2.0, sz * 0.9));
  glass.push(new RoundedBoxGeometry(2.26, 1.92, 1.86, 2, 0.14).translate(0, -2.0, 0));
  solar.push(new THREE.BoxGeometry(1.9, 0.05, 1.5).translate(0, -0.71, 0));
  // Inside: the floor and two benches of three facing each other.
  solar.push(new THREE.BoxGeometry(2.1, 0.02, 1.7).translate(0, -FLOOR + 0.01, 0));
  for (const sz of [-1, 1]) solar.push(new THREE.BoxGeometry(2.0, 0.45, 0.45).translate(0, -FLOOR + 0.225, sz * 0.62));
  hang.push(bar([0, -0.74, 0], [0, 0, 0], 0.08, 6), bar([-0.9, -0.74, 0], [0, -0.05, 0], 0.05, 5), bar([0.9, -0.74, 0], [0, -0.05, 0], 0.05, 5));
  const cabMats = [
    new THREE.MeshStandardMaterial({ color: 0xe6e7e6, metalness: 0.2, roughness: 0.35 }),
    new THREE.MeshStandardMaterial({ color: 0x2c3c46, metalness: 0.45, roughness: 0.06, emissive: 0xffd9a8, emissiveIntensity: 0 }),
    new THREE.MeshStandardMaterial({ color: 0x18202e, metalness: 0.5, roughness: 0.25 }),
    steel,
  ];
  const cabins = [body, glass, solar, hang].map((list, i) => {
    const g = mergeGeometries(list.map((q) => { const n = q.index ? q.toNonIndexed() : q; if (n.attributes.uv) n.deleteAttribute('uv'); return n; }));
    const im = new THREE.InstancedMesh(g, cabMats[i], N);
    im.castShadow = i !== 1;
    im.receiveShadow = true;
    im.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, H, 0), RP + 3);
    im.frustumCulled = true;
    grp.add(im);
    return im;
  });
  // The ride system's handles: each cabin's angle on the wheel.
  const gondolas = [];
  for (let k = 0; k < N; k++) gondolas.push({ userData: { a: (k / N) * Math.PI * 2 } });

  // --- The ticket booth by the stairs.
  const boothAt = { x: x - 6, z: z + 12 };
  const booth = new THREE.Group();
  const bw = new THREE.Mesh(new RoundedBoxGeometry(2.4, 2.6, 2, 2, 0.08), new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.5 }));
  bw.position.y = 1.3;
  const bwin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 0.04), cabMats[1]);
  bwin.position.set(0, 1.5, 1.01);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.5), new THREE.MeshStandardMaterial({ map: makeSignTexture('GRANDE ROUE · 9 €', '#f2f0ea', '#1d3b5c', 512, 116, 'bold 54px Helvetica, Arial, sans-serif'), roughness: 0.6 }));
  sign.position.set(0, 2.25, 1.01);
  booth.add(bw, bwin, sign);
  booth.position.set(boothAt.x, 0, boothAt.z - 2);
  booth.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  world.scene.add(booth);

  // --- Where it stands, a solid obstacle; the ground under it stays gravel.
  const g = world.grid;
  const rects = [
    [x - 4.9, z - 13, x + 4.9, z + 13],
    [boothAt.x - 1.3, boothAt.z - 3.1, boothAt.x + 1.3, boothAt.z - 0.9],
  ];
  const saved = rects.map(([a, b, c, d]) => {
    const cells = [];
    for (let iz = g.iz(b); iz <= g.iz(d); iz++) for (let ix = g.ix(a); ix <= g.ix(c); ix++) if (g.inside(ix, iz)) cells.push([iz * g.w + ix, g.cells[iz * g.w + ix]]);
    return cells;
  });
  g.paintAs = (g.paintAs || []).concat(saved.flat());
  const block = (on) => { for (const cells of saved) for (const [i, t] of cells) g.cells[i] = on ? T.OBST : t; };
  // Reserved while the square is laid out, so nothing else stands there; the
  // first update frees it outside the season.
  block(true);

  const state = {
    R: RP, H, wheel, gondolas, bulbs, bulbMat, angle: 0, x, z, booth: boothAt,
    present: true, open: false,
  };
  state.gondolaWorld = (k, out) => {
    const a = gondolas[k].userData.a + state.angle;
    return out.set(x, H + Math.sin(a) * RP - FLOOR + 1.75, z + Math.cos(a) * RP);
  };
  const q = new THREE.Quaternion(), m = new THREE.Matrix4();
  const s1 = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  let lastAngle = NaN;
  const place = (time) => {
    if (state.angle === lastAngle) return;
    lastAngle = state.angle;
    for (let k = 0; k < N; k++) {
      const a = gondolas[k].userData.a + state.angle;
      // A slight sway as the arm swings it round.
      q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.sin(time * 0.7 + k) * 0.012);
      m.compose(p.set(0, H + Math.sin(a) * RP, Math.cos(a) * RP), q, s1);
      for (const im of cabins) im.setMatrixAt(k, m);
    }
    for (const im of cabins) im.instanceMatrix.needsUpdate = true;
  };
  state.update = (dt, time, night) => {
    const sky = world.sky;
    const present = sky ? wheelSeason(sky.date) : true;
    if (present !== state.present) {
      state.present = present;
      grp.visible = booth.visible = present;
      block(present);
    }
    if (!present) { state.open = false; return; }
    state.open = sky ? wheelOpen(sky.date, sky.time, sky.weekday) : true;
    // About four minutes a turn; slowing to a stop at closing.
    state.speed = THREE.MathUtils.damp(state.speed || 0, state.open ? 0.026 : 0, 0.5, dt);
    state.angle += dt * state.speed;
    wheel.rotation.x = -state.angle;
    place(time);
    bulbMat.emissiveIntensity = state.open ? night * 3 : 0;
    // The cabins lit inside while they carry people.
    cabMats[1].emissiveIntensity = state.open ? night * 0.06 : 0;
    if (night > 0.2) bulbMat.emissive.setHSL((time * 0.03) % 1, 0.7, 0.55);
  };
  return state;
}
