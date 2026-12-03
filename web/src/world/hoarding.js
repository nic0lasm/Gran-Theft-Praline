// Site hoardings: the steel sheets that fence off a building site or a
// damaged building, as Lyon puts them up. Galvanised trapezoidal sheets
// 1.1 m wide and 3.3 m high, standing just off the ground, the ribs drawn in
// the colour and normal maps (light on one flank, shade on the other), a
// splash of dirt at the foot, rust run from a few fixings; the usual
// "Chantier interdit au public" panel. One mesh for the whole run.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../util.js';

const SHEET = 1.1, H = 3.3;
let MATS = null;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// The trapezoid's profile across one sheet: u 0..1 -> (height, slope).
// Five ribs; the crests a third of the pitch, the flanks short.
function profile(u) {
  const p = (u * 5) % 1;
  if (p < 0.12) return { h: 1, s: 0 };
  if (p < 0.22) return { h: 1 - (p - 0.12) / 0.1, s: -1 };
  if (p < 0.9) return { h: 0, s: 0 };
  return { h: (p - 0.9) / 0.1, s: 1 };
}

function materials() {
  if (MATS) return MATS;
  const W = 256, HH = 768, r = makeRng(3307);
  const c = canvas(W, HH), x = c.getContext('2d');
  x.fillStyle = '#bfc2c0'; x.fillRect(0, 0, W, HH);
  // Spangle: the zinc's soft crystal patches.
  for (let k = 0; k < 900; k++) {
    const v = 170 + r() * 50;
    x.fillStyle = `rgba(${v},${v + 2},${v + 1},${0.08 + r() * 0.1})`;
    x.fillRect(r() * W, r() * HH, 3 + r() * 9, 3 + r() * 9);
  }
  // Ribs: crests a little paler, one flank lit, the other in shade.
  for (let px = 0; px < W; px++) {
    const { h, s } = profile(px / W);
    x.fillStyle = s > 0 ? 'rgba(255,255,255,0.18)' : s < 0 ? 'rgba(0,0,0,0.22)' : h > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)';
    x.fillRect(px, 0, 1, HH);
  }
  // The overlap with the next sheet.
  x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(W - 2, 0, 2, HH);
  // Dirt splashed up from the ground, rain streaks from the top edge.
  const dirt = x.createLinearGradient(0, HH, 0, HH * 0.8);
  dirt.addColorStop(0, 'rgba(92,80,62,0.55)'); dirt.addColorStop(1, 'rgba(92,80,62,0)');
  x.fillStyle = dirt; x.fillRect(0, HH * 0.8, W, HH * 0.2);
  for (let k = 0; k < 14; k++) {
    const sx = r() * W, len = 60 + r() * 300;
    const g = x.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, 'rgba(70,72,72,0.22)'); g.addColorStop(1, 'rgba(70,72,72,0)');
    x.fillStyle = g; x.fillRect(sx, 0, 1 + r() * 3, len);
  }
  // Fixings at the rails (0.3 m and 3 m up), a few weeping rust.
  for (const fy of [0.09, 0.9]) {
    for (let k = 0; k < 5; k++) {
      const fx = ((k + 0.05) / 5) * W + 2, fyp = fy * HH;
      x.fillStyle = 'rgba(60,60,58,0.8)'; x.beginPath(); x.arc(fx, fyp, 2.2, 0, Math.PI * 2); x.fill();
      if (r() < 0.35) {
        const g = x.createLinearGradient(0, fyp, 0, fyp + 40 + r() * 60);
        g.addColorStop(0, 'rgba(140,80,40,0.45)'); g.addColorStop(1, 'rgba(140,80,40,0)');
        x.fillStyle = g; x.fillRect(fx - 1, fyp, 2.5, 100);
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;
  // Normal map from the profile's slope (tangent space, x across).
  const n = canvas(W, 4), nx = n.getContext('2d');
  for (let px = 0; px < W; px++) {
    const { s } = profile(px / W), a = Math.atan(s * 1.6);
    nx.fillStyle = `rgb(${Math.round((Math.sin(-a) * 0.5 + 0.5) * 255)},128,${Math.round((Math.cos(a) * 0.5 + 0.5) * 255)})`;
    nx.fillRect(px, 0, 1, 4);
  }
  const normalMap = new THREE.CanvasTexture(n);
  normalMap.wrapS = THREE.RepeatWrapping;
  const sheet = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(1, 1), metalness: 0.3, roughness: 0.42, side: THREE.DoubleSide });
  // The panel: white, red border, black capitals.
  const p = canvas(512, 320), px = p.getContext('2d');
  px.fillStyle = '#f4f3ef'; px.fillRect(0, 0, 512, 320);
  px.strokeStyle = '#d0021b'; px.lineWidth = 22; px.strokeRect(11, 11, 490, 298);
  px.fillStyle = '#111'; px.textAlign = 'center'; px.textBaseline = 'middle';
  px.font = 'bold 76px system-ui, sans-serif'; px.fillText('CHANTIER', 256, 110);
  px.font = 'bold 50px system-ui, sans-serif'; px.fillText('INTERDIT', 256, 190); px.fillText('AU PUBLIC', 256, 248);
  const ptex = new THREE.CanvasTexture(p);
  ptex.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.6 });
  MATS = { sheet, panel };
  return MATS;
}

// A hoarding along the closed or open path [{x, z}…]; `panels` are the
// indices of the segments that carry the warning panel (at their middle, on
// the side facing away from `inside`). Returns a group, hidden or shown as a
// whole.
export function buildHoarding(path, { closed = false, panels = [], inside = null } = {}) {
  const { sheet, panel } = materials();
  const pos = [], nor = [], uv = [];
  const pGeos = [];
  const segs = closed ? path.length : path.length - 1;
  let run = 0;
  for (let i = 0; i < segs; i++) {
    const a = path[i], b = path[(i + 1) % path.length];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 0.05) continue;
    const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L;
    let nx = tz, nz = -tx;
    if (inside && (inside.x - a.x) * nx + (inside.z - a.z) * nz > 0) { nx = -nx; nz = -nz; }
    const u0 = run / SHEET, u1 = (run + L) / SHEET;
    const quad = [[a, 0.06, u0, 0], [b, 0.06, u1, 0], [b, H, u1, 1], [a, 0.06, u0, 0], [b, H, u1, 1], [a, H, u0, 1]];
    for (const [p, y, u, v] of quad) {
      pos.push(p.x, y, p.z); nor.push(nx, 0, nz); uv.push(u, v);
    }
    run += L;
    if (panels.includes(i)) {
      const g = new THREE.PlaneGeometry(1.2, 0.75);
      g.rotateY(Math.atan2(nx, nz));
      g.translate((a.x + b.x) / 2 + nx * 0.06, 1.7, (a.z + b.z) / 2 + nz * 0.06);
      pGeos.push(g);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const grp = new THREE.Group();
  const m = new THREE.Mesh(geo, sheet);
  m.castShadow = m.receiveShadow = true;
  grp.add(m);
  if (pGeos.length) grp.add(new THREE.Mesh(mergeGeometries(pGeos), panel));
  return grp;
}
