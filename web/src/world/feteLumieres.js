// The Fête des Lumières on place Bellecour, 5 to 8 December 2026, as the
// programme gives it (La Clé publique, 21 November; Lyon Poche, 2 December;
// Lyon Secret, 30 November; Light ZOOM Lumière, 2 December 2026): the
// installations lit from 19h to 23h on the 5th, 7th and 8th, from 18h to
// 22h on Sunday the 6th.
//
// - "Twist & Shine" (Kaleider, produced by AADN): about a hundred luminous
//   prisms, linked to one another, that the public moves and assembles; the
//   small ones one person can carry, the big ones take several; never quite
//   the same from one evening to the next. Their size, colours and material
//   are nowhere given: frosted white prisms lit from within, the light
//   passing from one to the next where they touch.
// - "Mission Lumignons, destination NGC2392" (Ville de Lyon): an inflatable
//   solar system after the planetary nebula NGC 2392, the "Clown Face",
//   bodies up to ten metres across, and more than 5,000 tea lights that
//   visitors light each evening, drawing constellations; the Lumignons du
//   Cœur sold there, 2 € each, for the charity Vivre aux Éclats.
//
// Where on the square each stands, no source says: the game puts them on
// the open gravel, the prisms west of the statue, the solar system in the
// middle of the east half.

import * as THREE from 'three';
import { hashString, makeRng } from '../util.js';
import { dateKey } from './sky.js';
import { pointsMaterial, points } from './illuminations.js';

export const feteDays = (d) => d.getMonth() === 11 && d.getDate() >= 5 && d.getDate() <= 8;
export function feteOpen(d, hour) {
  if (!feteDays(d)) return false;
  return d.getDate() === 6 ? hour >= 18 && hour < 22 : hour >= 19 && hour < 23;
}
const feteStart = (d) => (d.getDate() === 6 ? 18 : 19);

// ---- Twist & Shine ----------------------------------------------------------

// A unit prism: an equilateral triangle of side 1, flat face on y = 0, run
// along z from -0.5 to 0.5, its edges eased.
function prismGeometry() {
  const h = Math.sqrt(3) / 2, b = 0.03;
  const sh = new THREE.Shape();
  sh.moveTo(-0.5 + b, b * 0.6);
  sh.lineTo(0.5 - b, b * 0.6);
  sh.lineTo(0, h - b);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 1 - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.6, bevelSegments: 1 });
  g.translate(0, 0, -0.5 + b);
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  // Lit from within, a frosted prism glows brighter at its ends and along
  // its edges than across its faces: baked in, as it shows unlit at night.
  const n = g.attributes.normal, c = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i), nz = Math.abs(n.getZ(i)), nx = n.getX(i);
    const edge = 1 - Math.max(Math.abs(nx), Math.abs(ny), nz);
    const v = 0.72 + 0.12 * ny + 0.1 * nx + 0.45 * nz * nz + 1.4 * edge;
    c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// The sizes: [side, length, needs several people].
const KINDS = [[0.32, 0.9, false], [0.5, 1.4, false], [0.8, 2.2, true], [1.1, 3, true]];

// This evening's arrangement: groups the public left behind, a different
// one each night (seeded by the date).
function arrange(key, cx, cz, ok) {
  const rng = makeRng(hashString('twist' + key));
  const list = [];
  const add = (x, z, kind, upright, yaw) => {
    if (list.length >= 100 || !ok(x, z)) return;
    list.push({ x, z, kind, upright, yaw, hue: rng() });
  };
  let guard = 0;
  while (list.length < 100 && guard++ < 60) {
    const a = rng() * Math.PI * 2, r = 4 + Math.sqrt(rng()) * 20;
    const gx = cx + Math.cos(a) * r, gz = cz + Math.sin(a) * r * 0.8;
    const t = rng(), yaw0 = rng() * Math.PI;
    if (t < 0.3) {
      // A row of prisms lying side by side.
      const n = 4 + Math.floor(rng() * 6), kind = rng() < 0.7 ? 0 : 1;
      const dx = Math.cos(yaw0), dz = Math.sin(yaw0), step = KINDS[kind][0] * 1.05;
      for (let i = 0; i < n; i++) add(gx + dx * i * step, gz + dz * i * step, kind, false, -yaw0 + (rng() - 0.5) * 0.1);
    } else if (t < 0.55) {
      // A star: prisms lying out from a centre.
      const n = 5 + Math.floor(rng() * 4), kind = rng() < 0.5 ? 1 : 0;
      for (let i = 0; i < n; i++) {
        const b = yaw0 + (i / n) * Math.PI * 2, rr = KINDS[kind][1] * 0.6 + 0.3;
        add(gx + Math.cos(b) * rr, gz + Math.sin(b) * rr, kind, false, Math.PI / 2 - b);
      }
    } else if (t < 0.75) {
      // A ring of standing prisms.
      const n = 4 + Math.floor(rng() * 5), kind = rng() < 0.6 ? 1 : 2, rr = 0.9 + n * 0.25;
      for (let i = 0; i < n; i++) {
        const b = yaw0 + (i / n) * Math.PI * 2;
        add(gx + Math.cos(b) * rr, gz + Math.sin(b) * rr, kind, true, -b);
      }
    } else if (t < 0.88) {
      // The big ones, where a crew left them.
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) add(gx + (rng() - 0.5) * 5, gz + (rng() - 0.5) * 5, 2 + (rng() < 0.4 ? 1 : 0), rng() < 0.3, rng() * Math.PI);
    } else {
      // Scattered, carried off alone.
      const n = 3 + Math.floor(rng() * 5);
      for (let i = 0; i < n; i++) add(gx + (rng() - 0.5) * 8, gz + (rng() - 0.5) * 8, rng() < 0.6 ? 0 : 1, rng() < 0.25, rng() * Math.PI);
    }
  }
  return list;
}

function buildPrisms(group, cx, cz, ok) {
  const geo = prismGeometry();
  const dayMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0 });
  const nightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
  const mesh = new THREE.InstancedMesh(geo, dayMat, 100);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false; // a hundred small ones, carried about
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(300), 3);
  mesh.count = 0;
  group.add(mesh);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  let list = [], key = null;
  const st = {
    mesh, get list() { return list; }, carried: -1, ripple: { x: cx, z: cz, t: -99 },
    place(k) {
      const o = list[k], [side, len] = KINDS[o.kind];
      if (o.upright) {
        e.set(-Math.PI / 2, o.yaw, 0, 'YXZ');
        p.set(o.x, len / 2 + (o.y || 0), o.z);
      } else {
        e.set(0, o.yaw, 0, 'YXZ');
        p.set(o.x, o.y || 0, o.z);
      }
      q.setFromEuler(e);
      mesh.setMatrixAt(k, m.compose(p, q, s.set(side, side, len)));
      mesh.instanceMatrix.needsUpdate = true;
    },
    // A new arrangement for the evening of this date.
    setDate(d) {
      const k = dateKey(d);
      if (k === key) return;
      key = k;
      list = arrange(k, cx, cz, ok);
      st.carried = -1;
      mesh.count = list.length;
      list.forEach((o, i) => st.place(i));
    },
    // Lit from within: each prism glows its colour, which runs from one to
    // the next across the groups (the prisms are linked), and a ripple from
    // the last one put down.
    colour(time, lit) {
      const c = mesh.instanceColor.array;
      const r = st.ripple;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (lit <= 0) { c[i * 3] = 0.92; c[i * 3 + 1] = 0.94; c[i * 3 + 2] = 0.96; continue; }
        const d = Math.hypot(o.x - cx, o.z - cz);
        let h = (o.hue * 0.35 + time * 0.025 - d * 0.03) % 1;
        let v = 1.4 + 0.5 * Math.sin(time * 1.3 - d * 0.35);
        const rd = Math.hypot(o.x - r.x, o.z - r.z), w = (time - r.t) * 6 - rd;
        if (w > 0 && w < 3) { v += 2.5 * (1 - w / 3); h = (h + 0.5 * (1 - w / 3)) % 1; }
        if (i === st.carried) v += 1;
        col.setHSL(h < 0 ? h + 1 : h, 0.85, 0.55);
        c[i * 3] = col.r * v * lit; c[i * 3 + 1] = col.g * v * lit; c[i * 3 + 2] = col.b * v * lit;
      }
      mesh.instanceColor.needsUpdate = true;
      mesh.material = lit > 0 ? nightMat : dayMat;
    },
  };
  return st;
}

// ---- Mission Lumignons ------------------------------------------------------

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// The nebula's print, wrapped round the big inflatable: the turquoise inner
// bubble mottled with blue, the orange filaments of the "hood" streaming
// from it, dark gaps between.
function nebulaTexture() {
  return canvasTex(1024, 512, (x, w, h) => {
    const rng = makeRng(2392);
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2a1a3a'); g.addColorStop(0.3, '#3b6f8c'); g.addColorStop(0.5, '#8fe0e8'); g.addColorStop(0.7, '#3b6f8c'); g.addColorStop(1, '#2a1a3a');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      x.globalAlpha = 0.08 + rng() * 0.15;
      x.fillStyle = rng() < 0.5 ? '#bff6ff' : '#4a8fd0';
      x.beginPath(); x.arc(rng() * w, h * (0.25 + rng() * 0.5), 10 + rng() * 50, 0, Math.PI * 2); x.fill();
    }
    x.lineCap = 'round';
    for (let i = 0; i < 520; i++) {
      const up = rng() < 0.5, x0 = rng() * w, y0 = up ? h * (0.3 - rng() * 0.05) : h * (0.7 + rng() * 0.05);
      const len = 30 + rng() * 120;
      x.globalAlpha = 0.25 + rng() * 0.45;
      x.strokeStyle = rng() < 0.75 ? '#ff9a3c' : '#ffd27a';
      x.lineWidth = 1 + rng() * 4;
      x.beginPath(); x.moveTo(x0, y0);
      x.quadraticCurveTo(x0 + (rng() - 0.5) * 40, y0 + (up ? -len / 2 : len / 2), x0 + (rng() - 0.5) * 60, y0 + (up ? -len : len));
      x.stroke();
    }
    x.globalAlpha = 1;
    // The seams of the fabric.
    x.strokeStyle = 'rgba(0,0,0,0.12)'; x.lineWidth = 2;
    for (let i = 0; i < 16; i++) { x.beginPath(); x.moveTo((i / 16) * w, 0); x.lineTo((i / 16) * w, h); x.stroke(); }
  });
}

function planetTexture(seed, colours, bands) {
  return canvasTex(512, 256, (x, w, h) => {
    const rng = makeRng(seed);
    x.fillStyle = colours[0]; x.fillRect(0, 0, w, h);
    for (let i = 0; i < bands; i++) {
      x.globalAlpha = 0.3 + rng() * 0.5;
      x.fillStyle = colours[1 + Math.floor(rng() * (colours.length - 1))];
      const y = rng() * h, hh = 6 + rng() * h * 0.12;
      x.fillRect(0, y, w, hh);
    }
    x.globalAlpha = 0.15;
    for (let i = 0; i < 120; i++) { x.fillStyle = rng() < 0.5 ? '#ffffff' : '#000000'; x.beginPath(); x.arc(rng() * w, rng() * h, 2 + rng() * 14, 0, Math.PI * 2); x.fill(); }
    x.globalAlpha = 1;
  });
}

const PLANETS = [
  // [orbit radius, angle, radius, colours, bands, ring]
  [9, 0.6, 1.1, ['#c96a3a', '#e8a06a', '#7a3a22'], 10, false],
  [12.5, 2.4, 1.6, ['#4a7fd0', '#9fd0ff', '#2a4a8a', '#ffffff'], 14, false],
  [15.5, 4.1, 2.6, ['#d8b884', '#a8784a', '#f0dcb0', '#8a5a3a'], 22, false],
  [18.5, 5.5, 2.1, ['#e8d49a', '#c0a060', '#fff0c8'], 16, true],
  [21, 1.5, 1.4, ['#7fd8d0', '#4aa8b0', '#c8fff8'], 8, false],
  [19.5, 3.2, 0.8, ['#b0b0b8', '#808088', '#e0e0e8'], 6, false],
];

function buildSystem(group, cx, cz) {
  const parts = [];
  const sphere = (r, map, x, z, sq = 0.94) => {
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.75, metalness: 0, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0 });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, r > 3 ? 56 : 32, r > 3 ? 36 : 20), mat);
    // Inflated on the ground: a little flattened where it sits.
    mesh.scale.set(1, sq, 1);
    mesh.position.set(x, r * sq - 0.05, z);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    parts.push({ mesh, mat, r, x, z });
    return mesh;
  };
  sphere(5, nebulaTexture(), cx, cz, 0.92);
  PLANETS.forEach(([R, a, r, cols, bands, ring], i) => {
    const x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
    const s = sphere(r, planetTexture(70 + i, cols, bands), x, z);
    if (ring) {
      const rg = new THREE.Mesh(new THREE.TorusGeometry(r * 1.6, r * 0.12, 8, 64), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.7, emissive: 0xffe8b0, emissiveIntensity: 0 }));
      rg.scale.set(1, 1, 0.25);
      rg.rotation.set(Math.PI / 2 - 0.35, 0, 0.3);
      rg.position.copy(s.position);
      rg.castShadow = true;
      group.add(rg);
      parts.push({ mesh: rg, mat: rg.material, r: r * 1.75, x, z, ring: true });
    }
    // The blower's hose and the guy ropes' pegs.
    const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, r + 0.8, 8), new THREE.MeshStandardMaterial({ color: 0x202224, roughness: 0.8 }));
    hose.rotation.z = Math.PI / 2;
    hose.position.set(x + r * 0.5 + 0.4, 0.12, z);
    group.add(hose);
  });
  return parts;
}

// The tea lights: the orbits round the nebula, and constellations between
// them, more than 5,000 flames; a stand selling the Lumignons du Cœur.
function teaLights(cx, cz, ok) {
  const rng = makeRng(hashString('ngc2392'));
  const pos = [], col = [], seed = [];
  const put = (x, z) => {
    if (!ok(x, z)) return;
    pos.push(x, 0.06, z);
    const t = rng();
    // Most in plain glass, some in the coloured ones of the 8th.
    const c = t < 0.8 ? [1.0, 0.8, 0.5] : t < 0.88 ? [1.0, 0.45, 0.2] : t < 0.94 ? [0.45, 0.6, 1.0] : [0.9, 0.35, 0.7];
    col.push(...c);
    seed.push(rng());
  };
  for (const R of [7, 9, 12.5, 15.5, 18.5, 21, 23.5]) {
    const n = Math.round((2 * Math.PI * R) / 0.24);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      put(cx + Math.cos(a) * R, cz + Math.sin(a) * R);
    }
  }
  // Rays from the nebula, as its filaments.
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2 + 0.07;
    for (let r = 5.6; r < 7; r += 0.28) put(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
  }
  // Constellations: stars joined by lines of flames, out in the corners.
  for (let c = 0; c < 22; c++) {
    const a = rng() * Math.PI * 2, r = 25 + rng() * 14;
    let px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r * 0.6;
    const n = 4 + Math.floor(rng() * 4);
    for (let s = 0; s < n; s++) {
      const b = rng() * Math.PI * 2, L = 3 + rng() * 6;
      const qx = px + Math.cos(b) * L, qz = pz + Math.sin(b) * L;
      const m = Math.round(L / 0.3);
      for (let i = 0; i <= m; i++) put(px + (qx - px) * (i / m), pz + (qz - pz) * (i / m));
      // The star: a little cluster.
      for (let i = 0; i < 9; i++) { const d = rng() * 0.5, e = rng() * Math.PI * 2; put(qx + Math.cos(e) * d, qz + Math.sin(e) * d); }
      px = qx; pz = qz;
    }
  }
  // Shuffled, so that the lit ones spread over the evening as people come.
  const n = seed.length, order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n);
  order.forEach((o, i) => { P.set(pos.slice(o * 3, o * 3 + 3), i * 3); C.set(col.slice(o * 3, o * 3 + 3), i * 3); S[i] = seed[o]; });
  return { P, C, S, n };
}

// ---- La Pause Bellecour, the info point, Handi-Accueil -------------------
// The food area of local products opens an hour before each evening; the
// info point hands out the paper programme until 20h; one of the three
// Handi-Accueil points is on Bellecour (Light ZOOM Lumière, 2 December 2026).
// Their look and place on the square are not given: white market tents.

const STALLS = [
  ['Vin chaud', 'Marrons chauds'],
  ['Saucisson brioché', 'Sandwichs'],
  ['Papillotes', 'Tarte aux pralines'],
  ['Gratin de cardons', 'Quenelles'],
  ['Gaufres', 'Chocolat chaud'],
  ['Fromages', 'Cervelle de canut'],
];

function boardTexture(lines, bg, fg, w = 512, h = 160) {
  return canvasTex(w, h, (x) => {
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    const n = lines.length;
    lines.forEach((t, i) => {
      // As large as the line allows, within the board's width.
      let size = Math.round(h / (n + 0.9));
      const font = (px) => (i === 0 ? 'bold ' : '') + px + 'px Helvetica, Arial, sans-serif';
      x.font = font(size);
      const tw = x.measureText(t).width;
      if (tw > w * 0.9) { size = Math.floor((size * w * 0.9) / tw); x.font = font(size); }
      x.fillText(t, w / 2, (h * (i + 0.75)) / (n + 0.5));
    });
  });
}

// A white market tent 3 m square, open on its front (+z), a counter.
function tent(mats, front, signMat) {
  const t = new THREE.Group();
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.25, 0.9, 4, 1, true), mats.white);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 2.75;
  t.add(roof);
  const back = new THREE.Mesh(new THREE.BoxGeometry(3, 2.3, 0.04), mats.white);
  back.position.set(0, 1.15, -1.5);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.2), mats.glow);
  glow.position.set(0, 1.7, -1.47);
  t.add(back, glow);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.3, 3), mats.white);
    side.position.set(sx * 1.5, 1.15, 0);
    t.add(side);
  }
  const counter = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.05, 0.55), front);
  counter.position.set(0, 0.525, 1.2);
  t.add(counter);
  const valance = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.42), signMat);
  valance.position.set(0, 2.08, 1.52);
  t.add(valance);
  t.traverse((o) => { if (o.isMesh && o !== glow && o !== valance) o.castShadow = o.receiveShadow = true; });
  return t;
}

function buildVillage(group, pauseAt, infoAt) {
  const mats = {
    white: new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.75, side: THREE.DoubleSide }),
    glow: new THREE.MeshStandardMaterial({ color: 0x2a2018, emissive: 0xffc890, emissiveIntensity: 0 }),
  };
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.85 });
  const signs = [];
  const sign = (lines, bg, fg) => {
    const m = new THREE.MeshStandardMaterial({ map: boardTexture(lines, bg, fg), roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0 });
    m.emissiveMap = m.map;
    signs.push(m);
    return m;
  };
  const stalls = [];
  // Two rows facing each other across a lane of standing tables.
  STALLS.forEach((lines, i) => {
    const row = i < 3 ? -1 : 1, k = i % 3;
    const t = tent(mats, wood, sign(lines, '#2b2622', '#f4e6c8'));
    const x = pauseAt.x - 3.4 + k * 3.4, z = pauseAt.z + row * 6;
    t.position.set(x, 0, z);
    t.rotation.y = row < 0 ? 0 : Math.PI;
    group.add(t);
    stalls.push({ x, z: z - row * 2.2, items: lines, look: { x, z } });
  });
  const tables = new THREE.Group();
  const pole = new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8), top = new THREE.CylinderGeometry(0.4, 0.4, 0.04, 20);
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8e92, metalness: 0.6, roughness: 0.4 });
  for (let i = 0; i < 6; i++) {
    const x = pauseAt.x - 5 + i * 2, z = pauseAt.z + (i % 2 ? 0.8 : -0.8);
    const p = new THREE.Mesh(pole, steel), tp = new THREE.Mesh(top, wood);
    p.position.set(x, 0.55, z); tp.position.set(x, 1.1, z);
    p.castShadow = tp.castShadow = true;
    tables.add(p, tp);
  }
  group.add(tables);
  // The banner at the lane's west end.
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.7), sign(['LA PAUSE BELLECOUR'], '#1d2f5c', '#ffd98a'));
  banner.position.set(pauseAt.x - 7.2, 3.1, pauseAt.z);
  banner.rotation.y = -Math.PI / 2;
  group.add(banner);
  for (const dz of [-2.3, 2.3]) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.5, 8), steel);
    m.position.set(pauseAt.x - 7.2, 1.75, pauseAt.z + dz);
    group.add(m);
  }
  // String lights over the lane, between the rows.
  const lp = [], lc = [], ls = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i <= 40; i++) {
    const u = i / 40, x = pauseAt.x - 5.2 + u * 10.4, z = pauseAt.z - 3.6 + j * 2.4;
    lp.push(x, 2.7 - 0.35 * Math.sin(u * Math.PI), z);
    lc.push(1.0, 0.78, 0.48);
    ls.push((i * 0.37 + j * 0.11) % 1);
  }
  const bulbMat = pointsMaterial(0.2, 0.3, 0, 0.6);
  const bulbs = points(lp, lc, ls, bulbMat);
  group.add(bulbs);
  // The info point and Handi-Accueil, side by side.
  const info = tent(mats, new THREE.MeshStandardMaterial({ color: 0xd6001c, roughness: 0.7 }), sign(['Point info', 'Fête des Lumières'], '#d6001c', '#ffffff'));
  info.position.set(infoAt.x, 0, infoAt.z);
  info.rotation.y = Math.PI / 2;
  const handi = tent(mats, new THREE.MeshStandardMaterial({ color: 0x1f4fa0, roughness: 0.7 }), sign(['Handi-Accueil'], '#1f4fa0', '#ffffff'));
  handi.position.set(infoAt.x, 0, infoAt.z + 3.6);
  handi.rotation.y = Math.PI / 2;
  group.add(info, handi);
  return {
    stalls, info: { x: infoAt.x + 2.2, z: infoAt.z, look: { x: infoAt.x, z: infoAt.z } },
    rects: [[pauseAt.x - 5.3, pauseAt.z - 7.6, pauseAt.x + 5.3, pauseAt.z - 4.4], [pauseAt.x - 5.3, pauseAt.z + 4.4, pauseAt.x + 5.3, pauseAt.z + 7.6], [infoAt.x - 1.6, infoAt.z - 1.6, infoAt.x + 1.6, infoAt.z + 5.2]],
    light(k, lit, time) {
      mats.glow.emissiveIntensity = k * 1.6;
      for (const m of signs) m.emissiveIntensity = k * 0.5;
      bulbs.visible = k > 0;
      bulbMat.uniforms.uK.value = lit;
      bulbMat.uniforms.uTime.value = time;
    },
  };
}

export function buildFete(world, T, { prismsAt, systemAt, standAt, pauseAt, infoAt }) {
  const g = world.grid;
  const plaza = (x, z) => {
    const ix = g.ix(x), iz = g.iz(z);
    if (!g.inside(ix, iz)) return false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (g.cells[(iz + dz) * g.w + ix + dx] !== T.PLAZA) return false;
    return true;
  };
  const group = new THREE.Group();
  group.visible = false;
  world.scene.add(group);

  // The prisms keep clear of the solar system and the stand.
  const okPrism = (x, z) => plaza(x, z) && Math.hypot(x - systemAt.x, z - systemAt.z) > 26 && Math.hypot(x - standAt.x, z - standAt.z) > 3;
  const prisms = buildPrisms(group, prismsAt.x, prismsAt.z, okPrism);
  const system = buildSystem(group, systemAt.x, systemAt.z);
  const okLight = (x, z) => {
    if (!plaza(x, z) || Math.hypot(x - standAt.x, z - standAt.z) < 2.5) return false;
    for (const p of system) if (!p.ring && Math.hypot(x - p.x, z - p.z) < p.r + 0.4) return false;
    return true;
  };
  const tl = teaLights(systemAt.x, systemAt.z, okLight);
  const flameMat = pointsMaterial(0.34, 0, 1, 0.8);
  const flames = points(tl.P, tl.C, tl.S, flameMat);
  flames.geometry.setDrawRange(0, 0);
  group.add(flames);
  // The ones the player lights, apart.
  const mine = points(new Float32Array(64 * 3), new Float32Array(64 * 3), new Float32Array(64).map((_, i) => (i * 0.618) % 1), flameMat);
  mine.frustumCulled = false;
  mine.geometry.setDrawRange(0, 0);
  group.add(mine);
  let bought = 0;

  // The Lumignons du Cœur stand: a trestle table under a white canopy.
  const stand = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.7 });
  const leg = new THREE.MeshStandardMaterial({ color: 0x9a9ea2, metalness: 0.5, roughness: 0.4 });
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 0.9, 4, 1, true), white);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 2.55;
  stand.add(roof);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.1, 6), leg);
    post.position.set(sx * 1.5, 1.05, sz * 1.5);
    stand.add(post);
  }
  const table = new THREE.Mesh(new THREE.BoxGeometry(2, 0.75, 0.7), new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.8 }));
  table.position.set(0, 0.375, 0.4);
  stand.add(table);
  stand.position.set(standAt.x, 0, standAt.z);
  stand.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  group.add(stand);

  const village = buildVillage(group, pauseAt, infoAt);

  // The inflatables and the tents block the way; the gravel stays under them.
  const saved = [];
  for (const [x0, z0, x1, z1] of village.rects) {
    for (let iz = g.iz(z0); iz <= g.iz(z1); iz++) for (let ix = g.ix(x0); ix <= g.ix(x1); ix++) if (g.inside(ix, iz)) saved.push([iz * g.w + ix, g.cells[iz * g.w + ix]]);
  }
  for (const p of system) {
    if (p.ring) continue;
    for (let iz = g.iz(p.z - p.r); iz <= g.iz(p.z + p.r); iz++) for (let ix = g.ix(p.x - p.r); ix <= g.ix(p.x + p.r); ix++) {
      if (!g.inside(ix, iz) || Math.hypot(ix + g.minX + 0.5 - p.x, iz + g.minZ + 0.5 - p.z) > p.r * 0.9) continue;
      saved.push([iz * g.w + ix, g.cells[iz * g.w + ix]]);
    }
  }
  g.paintAs = (g.paintAs || []).concat(saved);
  const block = (on) => { for (const [i, t] of saved) g.cells[i] = on ? T.OBST : t; };
  // Reserved while the square is laid out; the first update frees it
  // outside the festival.
  block(true);
  group.visible = true;

  const state = {
    group, prisms, system, flames, stand: standAt, present: true, open: false, pauseOpen: false, village,
    hour: 0,
    // Somewhere to go and look, for the crowd of the festival evenings.
    spot(rnd) {
      const r = rnd();
      let x, z, look;
      if (r < 0.4 && prisms.list.length) {
        const o = prisms.list[Math.floor(rnd() * prisms.list.length)], a = rnd() * Math.PI * 2, d = 1.4 + rnd() * 2;
        x = o.x + Math.cos(a) * d; z = o.z + Math.sin(a) * d; look = o;
      } else if (r < 0.8) {
        const a = rnd() * Math.PI * 2, d = 7.5 + rnd() * 16;
        x = systemAt.x + Math.cos(a) * d; z = systemAt.z + Math.sin(a) * d; look = systemAt;
      } else {
        const st = village.stalls[Math.floor(rnd() * village.stalls.length)];
        x = st.x + (rnd() - 0.5) * 2; z = st.z + (st.z > st.look.z ? 0.4 : -0.4) + (rnd() - 0.5); look = st.look;
      }
      return g.type(x, z) === T.PLAZA ? { x, z, look: { x: look.x, z: look.z } } : null;
    },
    get lumignons() { return flames.geometry.drawRange.count; },
    // The nearest prism within reach of a point.
    nearest(x, z, reach = 1.6) {
      let best = -1, bd = reach;
      prisms.list.forEach((o, i) => {
        if (i === prisms.carried) return;
        const d = Math.hypot(o.x - x, o.z - z) - KINDS[o.kind][0] * 0.5;
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    },
    heavy: (i) => KINDS[prisms.list[i].kind][2],
    pickUp(i) { prisms.carried = i; },
    // Held in front of the player, at the waist.
    carry(x, z, heading) {
      const o = prisms.list[prisms.carried];
      if (!o) return;
      o.x = x + Math.sin(heading) * 0.7; o.z = z + Math.cos(heading) * 0.7; o.y = 0.75; o.yaw = heading + Math.PI / 2; o.upright = false;
      prisms.place(prisms.carried);
    },
    drop(time) {
      const o = prisms.list[prisms.carried];
      if (!o) return;
      o.y = 0;
      prisms.place(prisms.carried);
      prisms.ripple = { x: o.x, z: o.z, t: time };
      prisms.carried = -1;
    },
    // One more flame, where the player sets it down.
    light(x, z, heading) {
      const geo = mine.geometry, i = bought % 64;
      const pa = geo.attributes.position;
      pa.setXYZ(i, x + Math.sin(heading) * 0.6, 0.06, z + Math.cos(heading) * 0.6);
      pa.needsUpdate = true;
      geo.attributes.aCol.setXYZ(i, 1.0, 0.45, 0.35);
      geo.attributes.aCol.needsUpdate = true;
      bought++;
      geo.setDrawRange(0, Math.min(bought, 64));
    },
    update(dt, time, night) {
      const sky = world.sky, d = sky ? sky.date : new Date(), hour = sky ? sky.time : 20;
      const present = feteDays(d);
      if (present !== state.present) {
        state.present = present;
        group.visible = present;
        block(present);
      }
      if (!present) { state.open = state.pauseOpen = false; return; }
      state.hour = hour;
      const start = feteStart(d);
      state.pauseOpen = hour >= start - 1 && hour < start + 4;
      prisms.setDate(d);
      state.open = feteOpen(d, hour);
      const lit = state.open ? Math.min(1, night * 1.6) : 0;
      prisms.colour(time, lit);
      for (const p of system) p.mat.emissiveIntensity = lit * (p.ring ? 0.6 : 0.9);
      // The tea lights, lit one by one over the first hour and a half.
      const k = state.open ? Math.min(1, (hour - feteStart(d)) / 1.5 + 0.08) : 0;
      flames.geometry.setDrawRange(0, Math.round(tl.n * k));
      flames.visible = mine.visible = k > 0;
      flameMat.uniforms.uK.value = Math.min(1, night * 1.6);
      flameMat.uniforms.uTime.value = time;
      village.light(state.pauseOpen ? 1 : 0, state.pauseOpen ? Math.min(1, night * 1.6) : 0, time);
    },
  };
  return state;
}
