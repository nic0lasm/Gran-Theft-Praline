// The stone of place Bellecour's benches and of the blocks that bar cars: a
// speckled, warm grey stone painted on one canvas at 2 mm a pixel. The
// canvas's upper half is the top faces' (worn paler where people sit, a few
// spots of chewing gum), its lower half the sides' (grime and rain streaks
// rising from the ground); graniteUV gives a block's faces their uv in
// metres on it.

import * as THREE from 'three';
import { makeRng } from '../util.js';

let MAT = null;

export function graniteMaterial() {
  if (MAT) return MAT;
  const W = 1024, H = 512, rng = makeRng(7151);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#c4bcaa'; g.fillRect(0, 0, W, H);
  // Broad, soft clouds of tone, then the grains: dark mica, pale feldspar.
  for (let k = 0; k < 260; k++) {
    const x = rng() * W, y = rng() * H, r = 20 + rng() * 70, v = rng() < 0.5 ? 0 : 255;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${v},${v},${v},0.05)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let k = 0; k < 60000; k++) {
    const d = rng();
    g.fillStyle = d < 0.45 ? `rgba(70,66,60,${0.35 + rng() * 0.45})` : d < 0.8 ? `rgba(240,236,226,${0.3 + rng() * 0.5})` : `rgba(150,138,118,${0.3 + rng() * 0.4})`;
    const s = rng() < 0.85 ? 1 : 2;
    g.fillRect(rng() * W, rng() * H, s, s);
  }
  // Top faces: a paler, smoother band where people sit, the edges' wear,
  // gum.
  const sit = g.createLinearGradient(0, 0, 0, H / 2);
  sit.addColorStop(0, 'rgba(255,255,250,0)'); sit.addColorStop(0.5, 'rgba(255,255,250,0.1)'); sit.addColorStop(1, 'rgba(255,255,250,0)');
  g.fillStyle = sit; g.fillRect(0, 0, W, H / 2);
  for (let k = 0; k < 9; k++) {
    g.fillStyle = `rgba(${90 + rng() * 30},${86 + rng() * 25},${80 + rng() * 20},${0.35 + rng() * 0.2})`;
    g.beginPath(); g.arc(rng() * W, 30 + rng() * (H / 2 - 60), 2 + rng() * 3, 0, Math.PI * 2); g.fill();
  }
  // Sides: grime from the ground, rain streaks down from the top.
  const grime = g.createLinearGradient(0, H / 2, 0, H);
  grime.addColorStop(0, 'rgba(70,60,48,0)'); grime.addColorStop(0.7, 'rgba(70,60,48,0.12)'); grime.addColorStop(1, 'rgba(60,50,40,0.42)');
  g.fillStyle = grime; g.fillRect(0, H / 2, W, H / 2);
  for (let k = 0; k < 90; k++) {
    const x = rng() * W, len = 20 + rng() * 120;
    const st = g.createLinearGradient(0, H / 2, 0, H / 2 + len);
    st.addColorStop(0, 'rgba(60,55,48,0.18)'); st.addColorStop(1, 'rgba(60,55,48,0)');
    g.fillStyle = st; g.fillRect(x, H / 2, 1 + rng() * 4, len);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  MAT = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82 });
  return MAT;
}

// uv in metres for a block-shaped geometry (non-indexed, its long side
// along x, standing on y = 0): tops on the canvas's upper half (u along x,
// v across z), sides on its lower half (v up to the height h).
export function graniteUV(geo, h = 0.5) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = n.getY(i), nx = n.getX(i);
    let u, v;
    if (Math.abs(ny) > 0.5) { u = x / 2 + 0.5; v = 0.75 + z / 1.04; }
    else if (Math.abs(nx) > 0.5) { u = z / 2 + 0.3; v = Math.min(0.5, (y / h) * 0.5); }
    else { u = x / 2 + 0.5 + (n.getZ(i) > 0 ? 0 : 0.37); v = Math.min(0.5, (y / h) * 0.5); }
    uv[i * 2] = u; uv[i * 2 + 1] = Math.max(0, v);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}
