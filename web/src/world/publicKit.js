// Small public equipment of place Bellecour and its pavements, where
// OpenStreetMap maps it (osmBellecourPlace.json): the defibrillators out of
// doors (each a green cabinet on a post), the heritage panel « La statue de Louis
// XIV » with its text and the e-scooter bays painted on the pavements, a
// few scooters parked in them, and the iron guards round the young plane
// trees of the east pavement. All on one atlas: one merged mesh, one for
// the bays' paint.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';
import { makeCanvas, SANS, SERIF } from './frontKit.js';
import { makeRng } from '../util.js';

const W = 1024, H = 512;
// Atlas rectangles [x, y, w, h] (canvas pixels, y down).
const R = { aed: [0, 0, 256, 336], panel: [256, 0, 512, 358] };
// Flat colours, 32 px patches along y 448.
const PATCH = ['#0a8a46', '#2e3135', '#151515', '#9fbccb', '#2b2e31', '#e3e4df'];
const GREEN = 0, ANTH = 1, RUBBER = 2, BLUEGREY = 3, DECK = 4, OFFWHITE = 5;

// Lines of text that fit a width.
function wrap(g, text, width) {
  const lines = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > width && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

function drawAtlas(panelText) {
  const c = makeCanvas(W, H), g = c.getContext('2d'), rng = makeRng(125);
  g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  PATCH.forEach((col, k) => { g.fillStyle = col; g.fillRect(k * 32, 448, 32, 32); });

  // The defibrillator's cabinet: the heart with its flash and the cross,
  // the word, the window over the yellow device, the handle.
  {
    const [x, y, w, h] = R.aed;
    g.fillStyle = '#0a8a46'; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, y + h - 8, w, 8);
    const hx = x + 118, hy = y + 34;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(hx, hy + 30);
    g.bezierCurveTo(hx - 8, hy - 6, hx - 62, hy - 4, hx - 60, hy + 34);
    g.bezierCurveTo(hx - 58, hy + 62, hx - 22, hy + 82, hx, hy + 104);
    g.bezierCurveTo(hx + 22, hy + 82, hx + 58, hy + 62, hx + 60, hy + 34);
    g.bezierCurveTo(hx + 62, hy - 4, hx + 8, hy - 6, hx, hy + 30);
    g.fill();
    g.fillStyle = '#0a8a46';
    g.beginPath();
    g.moveTo(hx + 8, hy + 18); g.lineTo(hx - 20, hy + 60); g.lineTo(hx - 2, hy + 60); g.lineTo(hx - 12, hy + 96);
    g.lineTo(hx + 22, hy + 48); g.lineTo(hx + 4, hy + 48); g.lineTo(hx + 16, hy + 18);
    g.closePath(); g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(x + 192, y + 22, 12, 40); g.fillRect(x + 178, y + 36, 40, 12);
    g.font = `bold 23px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('DÉFIBRILLATEUR', x + w / 2, y + 164);
    g.font = `16px ${SANS}`;
    g.fillText('En cas d\'arrêt cardiaque', x + w / 2, y + 190);
    // The window: dark glass, the device behind it, a reflection.
    const wx = x + 34, wy = y + 208, ww = w - 68, wh = 104;
    g.fillStyle = '#16211d'; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = '#e8a321'; g.fillRect(wx + 40, wy + 16, ww - 80, wh - 26);
    g.fillStyle = '#3a3b3d'; g.fillRect(wx + 56, wy + 28, ww - 112, 30);
    g.fillStyle = '#c62f2a'; g.beginPath(); g.arc(wx + ww / 2, wy + 74, 9, 0, Math.PI * 2); g.fill();
    const gr = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
    gr.addColorStop(0, 'rgba(255,255,255,0.28)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.04)'); gr.addColorStop(1, 'rgba(255,255,255,0.12)');
    g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
    g.strokeStyle = '#d8dcda'; g.lineWidth = 4; g.strokeRect(wx, wy, ww, wh);
    g.fillStyle = '#d8dcda'; g.fillRect(x + w - 22, y + 230, 8, 60);
  }

  // The heritage panel: its title on a dark red band, an engraving of the
  // statue, the text.
  {
    const [x, y, w, h] = R.panel;
    g.fillStyle = '#efe8d8'; g.fillRect(x, y, w, h);
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(90,70,40,${0.02 + rng() * 0.04})`; g.fillRect(x + rng() * w, y + rng() * h, 1 + rng() * 2, 1); }
    g.fillStyle = '#6b1f2a'; g.fillRect(x, y, w, 56);
    g.fillStyle = '#f6efe2'; g.font = `bold 30px ${SERIF}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(panelText.name || '', x + 18, y + 29);
    g.fillStyle = '#6b5a48'; g.font = `italic 17px ${SERIF}`;
    g.fillText('Place Bellecour', x + 18, y + 76);
    // The engraving: the rider on the horse on the high pedestal, hatched.
    const ex = x + 16, ey = y + 96, ew = 170, eh = 244;
    g.fillStyle = '#ddcba6'; g.fillRect(ex, ey, ew, eh);
    g.strokeStyle = 'rgba(92,70,44,0.35)'; g.lineWidth = 1;
    for (let k = 0; k < eh; k += 5) { g.beginPath(); g.moveTo(ex, ey + k); g.lineTo(ex + ew, ey + k + 18); g.stroke(); }
    g.fillStyle = '#5c472f';
    g.fillRect(ex + 46, ey + 148, 80, 84); // pedestal
    g.fillRect(ex + 38, ey + 140, 96, 10); g.fillRect(ex + 34, ey + 226, 104, 10);
    g.fillStyle = '#ddcba6'; g.fillRect(ex + 58, ey + 166, 56, 44);
    g.fillStyle = '#5c472f';
    g.beginPath(); g.ellipse(ex + 86, ey + 104, 34, 15, -0.1, 0, Math.PI * 2); g.fill(); // horse
    g.beginPath(); g.moveTo(ex + 112, ey + 98); g.lineTo(ex + 128, ey + 66); g.lineTo(ex + 140, ey + 70); g.lineTo(ex + 124, ey + 104); g.fill();
    g.beginPath(); g.ellipse(ex + 136, ey + 68, 10, 6, 0.6, 0, Math.PI * 2); g.fill();
    g.lineWidth = 5; g.strokeStyle = '#5c472f';
    for (const [a, b, c2, d] of [[62, 112, 54, 140], [72, 114, 70, 140], [102, 112, 112, 140], [112, 110, 128, 124]]) { g.beginPath(); g.moveTo(ex + a, ey + b); g.lineTo(ex + c2, ey + d); g.stroke(); }
    g.beginPath(); g.moveTo(ex + 54, ey + 100); g.quadraticCurveTo(ex + 36, ey + 110, ex + 40, ey + 128); g.stroke(); // tail
    g.fillRect(ex + 80, ey + 60, 14, 34); // rider
    g.beginPath(); g.arc(ex + 87, ey + 54, 7, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(ex + 92, ey + 68); g.lineTo(ex + 116, ey + 56); g.stroke(); // arm and baton
    g.strokeStyle = '#8a7556'; g.lineWidth = 2; g.strokeRect(ex, ey, ew, eh);
    // The text.
    g.fillStyle = '#2b2520'; g.font = `17px ${SERIF}`; g.textBaseline = 'alphabetic';
    // (OpenStreetMap's copy of the text runs some words together: the
    // spaces back after the commas and before the years)
    const text = (panelText.text || '').replace(/([,;])(?=\S)/g, '$1 ').replace(/([a-zé])(\d)/g, '$1 $2');
    const lines = wrap(g, text, w - ew - 52);
    lines.slice(0, 12).forEach((l, i) => g.fillText(l, ex + ew + 18, ey + 18 + i * 22));
    g.fillStyle = '#6b1f2a'; g.fillRect(x, y + h - 6, w, 6);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// The painted bay: a white frame, a scooter drawn in its middle.
function bayTexture() {
  const c = makeCanvas(512, 196), g = c.getContext('2d'), rng = makeRng(126);
  g.strokeStyle = '#ffffff'; g.lineWidth = 14; g.strokeRect(10, 10, 492, 176);
  g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(200, 128); g.lineTo(300, 128); g.lineTo(318, 54); g.lineTo(334, 54); g.stroke();
  for (const cx of [204, 312]) { g.beginPath(); g.arc(cx, 140, 16, 0, Math.PI * 2); g.stroke(); }
  // Worn paint: specks where it is gone.
  g.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 700; k++) { g.fillStyle = `rgba(0,0,0,${0.3 + rng() * 0.6})`; g.fillRect(rng() * 512, rng() * 196, 1 + rng() * 4, 1 + rng() * 3); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildPublicKit(world, { square = [], street = [], statue, clear = () => false, guards = [] }) {
  const g = world.grid, rng = makeRng(1250);
  const panel = square.find((f) => f.kind === 'panel');
  const atlas = drawAtlas(panel || {});
  const rectUV = (geo, [x, y, w, h]) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / W, 1 - (y + (1 - uv.getY(i)) * h) / H);
    return geo;
  };
  const solid = (geo, k) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (k * 32 + 16) / W, 1 - 464 / H);
    return geo;
  };
  const box = (w, h, d, x, y, z, k) => solid(new THREE.BoxGeometry(w, h, d).translate(x, y, z), k);
  const cyl = (r, h, x, y, z, k, seg = 8) => solid(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z), k);
  const face = (w, h, x, y, z, rect) => rectUV(new THREE.PlaneGeometry(w, h), rect).translate(x, y, z);

  // Models, in their own frame: on the ground at the origin, the front to +z.
  const MODEL = {
    // The cabinet on its post, the post behind it.
    aed: () => [
      box(0.08, 1.12, 0.08, 0, 0.56, 0, ANTH), box(0.22, 0.02, 0.22, 0, 0.01, 0, ANTH),
      box(0.42, 0.56, 0.22, 0, 1.35, 0.15, GREEN), box(0.46, 0.03, 0.26, 0, 1.645, 0.16, GREEN),
      face(0.4, 0.54, 0, 1.35, 0.2605, R.aed),
    ],
    panel: () => [
      box(0.07, 1.8, 0.07, -0.56, 0.9, 0, ANTH), box(0.07, 1.8, 0.07, 0.56, 0.9, 0, ANTH),
      box(1.08, 0.78, 0.05, 0, 1.38, 0, ANTH), box(1.24, 0.04, 0.1, 0, 1.79, 0, ANTH),
      face(1.0, 0.7, 0, 1.38, 0.0255, R.panel),
    ],
    scooter: (body) => {
      const tilt = Math.atan2(0.12, 0.96);
      const stem = cyl(0.024, 1.0, 0, 0, 0, body).rotateX(-tilt).translate(0, 0.66, 0.36);
      const wheel = (z) => solid(new THREE.CylinderGeometry(0.105, 0.105, 0.05, 14).rotateZ(Math.PI / 2).translate(0, 0.105, z), RUBBER);
      return [
        box(0.16, 0.05, 0.64, 0, 0.14, -0.02, DECK), box(0.14, 0.06, 0.5, 0, 0.09, -0.02, body),
        box(0.14, 0.02, 0.22, 0, 0.23, -0.4, body), box(0.12, 0.2, 0.12, 0, 0.22, 0.42, body),
        wheel(0.42), wheel(-0.4), stem,
        cyl(0.016, 0.52, 0, 0, 0, ANTH, 6).rotateZ(Math.PI / 2).translate(0, 1.12, 0.3),
        box(0.12, 0.07, 0.1, 0, 1.08, 0.31, body),
        box(0.02, 0.02, 0.24, 0.07, 0.07, -0.12, ANTH),
      ];
    },
    // A young tree's guard: six round bars about the trunk, held by three
    // rings, 1.8 m high.
    guard: () => {
      const r = 0.38, out = [];
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        out.push(cyl(0.014, 1.8, Math.sin(a) * r, 0.9, Math.cos(a) * r, ANTH, 5));
      }
      for (const y of [0.25, 1.0, 1.76]) out.push(solid(new THREE.TorusGeometry(r, 0.016, 3, 14).rotateX(Math.PI / 2).translate(0, y, 0), ANTH));
      return out;
    },
  };

  const parts = [], bays = [], solids = [], placed = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const place = (geos, x, z, ry, roll = 0, kind = '') => {
    if (kind) placed.push({ kind, x, z, ry });
    m.compose(new THREE.Vector3(x, 0, z), q.setFromEuler(e.set(0, ry, roll, 'YXZ')), one);
    for (const geo of geos) parts.push(geo.applyMatrix4(m));
  };
  const ground = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA; };
  const near = (list, x, z, r) => (list || []).some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < r * r);
  // A free spot by (x, z) on the open ground of the square.
  const freeSpot = (x, z) => {
    for (let r = 0; r <= 6; r += 0.5) {
      for (let a = 0; a < (r ? 12 : 1); a++) {
        const px = x + r * Math.sin((a * Math.PI) / 6), pz = z + r * Math.cos((a * Math.PI) / 6);
        if (!ground(px, pz) || clear(px, pz, 0.7)) continue;
        if (near(world.trees, px, pz, 1.4) || near(world.lamps, px, pz, 1) || near(world.benches, px, pz, 1.3)) continue;
        return { x: px, z: pz };
      }
    }
    return null;
  };
  const block = (x, z) => { if (ground(x, z)) { g.set(g.ix(x), g.iz(z), T.OBST); solids.push({ x, z }); } };

  // In the square: the defibrillators on their posts, facing the statue;
  // the panel by the pavilion, its reader turned to the statue.
  for (const f of square) {
    const p = freeSpot(f.x, f.z);
    if (!p) continue;
    if (f.kind === 'aed') {
      place(MODEL.aed(), p.x, p.z, Math.atan2(statue.x - p.x, statue.z - p.z), 0, 'aed');
      block(p.x, p.z);
    } else if (f.kind === 'panel') {
      // (turned as near that way as leaves room to read it)
      const a0 = Math.atan2(p.x - statue.x, p.z - statue.z);
      const room = (a) => [1.2, 2.4].every((d) => ground(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d) && !clear(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d, 0.3));
      const ry = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.6, -2.6, Math.PI].map((d) => a0 + d).find(room);
      place(MODEL.panel(), p.x, p.z, ry ?? a0, 0, 'panel');
      block(p.x, p.z);
    }
  }
  // By the streets (bellecourStreet.js put them by their kerb, +z to the
  // road): a cabinet on its post, the bays and their scooters.
  for (const f of street) {
    if (f.kind === 'aed') {
      place(MODEL.aed(), f.x, f.z, f.ry, 0, 'aed');
      block(f.x, f.z);
    } else if (f.kind === 'scooters') {
      bays.push(f);
      placed.push({ kind: 'scooters', x: f.x, z: f.z, ry: f.ry });
      const tx = Math.cos(f.ry), tz = -Math.sin(f.ry);
      const slots = [-1.2, -0.6, 0, 0.6, 1.2].filter(() => rng() < 0.55);
      for (const o of slots) {
        const x = f.x + tx * o + Math.sin(f.ry) * (rng() - 0.5) * 0.15, z = f.z + tz * o + Math.cos(f.ry) * (rng() - 0.5) * 0.15;
        place(MODEL.scooter(rng() < 0.5 ? BLUEGREY : OFFWHITE), x, z, f.ry + (rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.2, 0.09);
        block(x, z);
      }
    }
  }

  // The guards round the young trees.
  for (const t of guards) place(MODEL.guard(), t.x, t.z, rng() * Math.PI, 0, 'guard');

  const meshes = [];
  if (parts.length) {
    const mat = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.55, metalness: 0.2 });
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    world.scene.add(mesh);
    meshes.push(mesh);
  }
  if (bays.length) {
    const geos = bays.map((f) => new THREE.PlaneGeometry(3.4, 1.3).rotateX(-Math.PI / 2).rotateY(f.ry).translate(f.x, 0.014, f.z));
    const mat = new THREE.MeshStandardMaterial({ map: bayTexture(), color: 0xdcdcd6, roughness: 0.75, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = -1;
    mesh.userData.noAO = true;
    world.scene.add(mesh);
    meshes.push(mesh);
  }
  return { meshes, solids, placed };
}
