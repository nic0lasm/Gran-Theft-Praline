// Christmas on the shop windows: through December many shops of the
// Presqu'île spray snow into the corners of their panes, stick white
// snowflakes on the glass and write "Joyeuses fêtes" across it.
//
// One mesh of quads on the outer face of the glass (the panes buildFront
// records in f.panes), cut from one painted atlas; shown in season by
// illuminations.js.

import * as THREE from 'three';
import { Acc, face, frameOf, makeCanvas } from './frontKit.js';
import { hashString, makeRng } from '../util.js';

const DECOR_P = {
  chocolate: 0.6, bread: 0.5, deco: 0.45, perfume: 0.4, jewels: 0.4, clothes: 0.3, shoes: 0.3, bouchon: 0.35, cafe: 0.35,
  flowers: 0.5, books: 0.4, glasses: 0.3, salon: 0.3, grocery: 0.3, cheese: 0.4, wine: 0.4, fastfood: 0.2,
};
const W = 1024, H = 512;
const TEXTS = ['Joyeuses fêtes', 'Joyeux Noël', 'Bonnes fêtes'];

// Canvas rectangle to [u0, v0, u1, v1] (v up).
const rect = (x, y, w, h) => [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H];

function atlas() {
  const c = makeCanvas(W, H), g = c.getContext('2d');
  const rng = makeRng(hashString('givre'));
  // Snow sprayed into a lower left corner (512 x 256): dense in the corner,
  // thinning out along a soft wave, speckled at its edge.
  const snow = (x0, y0, w, h) => {
    // A soft drift first, packed in the corner.
    for (const [r, a] of [[1, 0.35], [0.7, 0.45], [0.45, 0.55]]) {
      const gr = g.createRadialGradient(x0, y0 + h, 0, x0, y0 + h, h * 1.6 * r);
      gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.55, `rgba(255,255,255,${a * 0.5})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.save(); g.translate(x0, y0 + h); g.scale(w / h / 1.6, 1); g.translate(-x0, -(y0 + h));
      g.fillStyle = gr; g.fillRect(x0, y0, w * 1.6, h);
      g.restore();
    }
    for (let i = 0; i < 4200; i++) {
      const t = rng();
      const u = rng() ** 1.6, crest = 0.25 + 0.5 * (1 - u) ** 1.4 + 0.08 * Math.sin(u * 17);
      const v = rng() ** 1.2 * crest * (0.7 + 0.6 * rng());
      const x = x0 + u * w, y = y0 + h - v * h;
      const r = 1 + rng() * (t < 0.1 ? 9 : 3.5);
      g.fillStyle = `rgba(255,255,255,${0.12 + 0.35 * (1 - v / Math.max(crest, 0.01)) * rng()})`;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  };
  snow(0, 0, 512, 256);
  // Snowflakes: six arms with side branches, two designs, and a star.
  const flake = (cx, cy, r, kind) => {
    g.strokeStyle = '#fff'; g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      g.lineWidth = r * 0.09;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + ca * r, cy + sa * r); g.stroke();
      const forks = kind ? [0.38, 0.62, 0.82] : [0.5, 0.75];
      for (const f of forks) {
        const l = r * (kind ? 0.26 * (1.1 - f) + 0.1 : 0.22), bx = cx + ca * r * f, by = cy + sa * r * f;
        g.lineWidth = r * 0.06;
        for (const sd of [-1, 1]) {
          const b = a + sd * 0.8;
          g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(b) * l, by + Math.sin(b) * l); g.stroke();
        }
      }
    }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, r * 0.12, 0, Math.PI * 2); g.fill();
  };
  flake(640, 128, 112, 0);
  flake(896, 128, 112, 1);
  // The greetings, white on clear (1024 x 85 each).
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'italic 600 66px Georgia, "Times New Roman", serif';
  const tw = TEXTS.map((t) => Math.min(1000, g.measureText(t).width + 24));
  TEXTS.forEach((t, i) => g.fillText(t, 512, 256 + 44 + i * 85));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return {
    tex,
    snow: rect(0, 0, 512, 256),
    flakes: [rect(528, 16, 224, 224), rect(784, 16, 224, 224)],
    texts: TEXTS.map((_, i) => ({ r: rect(512 - tw[i] / 2, 256 + i * 85 + 4, tw[i], 78), aspect: tw[i] / 78 })),
  };
}

export function buildWindowDecor(fronts) {
  const A = atlas(), acc = new Acc();
  const WHITE = [0.92, 0.92, 0.92], GOLD = [0.69, 0.46, 0.12], RED = [0.55, 0.04, 0.04];
  const at = [];
  for (const f of fronts) {
    if (f.own || !f.panes || !f.panes.length) continue;
    const rng = makeRng(hashString('vitrine-noel' + f.n + f.x.toFixed(1)));
    if (rng() > (DECOR_P[f.g] ?? 0.1)) continue;
    at.push({ x: f.x, z: f.z, nx: f.nx, nz: f.nz, w: f.w, n: f.n });
    const F = frameOf(f), d = f.dGlass + 0.006;
    const corners = rng() < 0.75, top = corners && rng() < 0.35, text = rng() < 0.55;
    const ink = rng() < 0.75 ? WHITE : rng() < 0.6 ? GOLD : RED;
    // The greeting across the widest pane, at eye level and a little over.
    let band = null;
    // (each pane's vertices, so that a broken one loses its decor:
    // systems/shotGlass.js)
    const vi = (f.decorVi = f.panes.map(() => []));
    const vn = () => acc.p.length / 3;
    if (text) {
      const wide = f.panes.reduce((m, p) => (p[1] - p[0] > m[1] - m[0] ? p : m));
      const [a, b, v0, v1] = wide;
      const s0 = vn();
      const T = A.texts[Math.floor(rng() * TEXTS.length)];
      const th = Math.min(0.26, ((b - a) * 0.88) / T.aspect), tw = th * T.aspect, c = (a + b) / 2, v = Math.min(v1 - 0.3, Math.max(v0 + 0.5, 2.05));
      face(acc, F, c - tw / 2, c + tw / 2, v - th / 2, v + th / 2, d, T.r, ink);
      band = [c - tw / 2, c + tw / 2, v - th / 2, v + th / 2];
      vi[f.panes.indexOf(wide)].push(s0, vn());
    }
    f.panes.forEach(([a, b, v0, v1], pi) => {
      const pw = b - a, s0 = vn();
      if (corners) {
        const cw = Math.min(0.75, pw * 0.42), ch = cw * 0.5;
        const s = A.snow;
        face(acc, F, a, a + cw, v0, v0 + ch, d, s, WHITE);
        face(acc, F, b - cw, b, v0, v0 + ch, d, [s[2], s[1], s[0], s[3]], WHITE);
        if (top) {
          face(acc, F, a, a + cw * 0.7, v1 - ch * 0.7, v1, d, [s[0], s[3], s[2], s[1]], WHITE);
          face(acc, F, b - cw * 0.7, b, v1 - ch * 0.7, v1, d, [s[2], s[3], s[0], s[1]], WHITE);
        }
      }
      // Flakes up the pane, clear of the corners and of one another.
      const k = Math.round(pw * (0.6 + rng() * 0.8)), put = [];
      for (let i = 0; i < k * 3 && put.length < k; i++) {
        // (On the door, over the hours and the push sign, doorStickers.js.)
        const lo = v0 < 0.1 ? 2.0 : Math.max(v0 + 0.8, 1.35);
        const r = 0.09 + rng() * 0.14, u = a + 0.15 + r + rng() * Math.max(0, pw - 0.3 - 2 * r), v = lo + rng() * Math.max(0.1, v1 - 0.25 - r - lo);
        if (put.some(([pu, pv, pr]) => Math.hypot(pu - u, pv - v) < pr + r + 0.06)) continue;
        if (band && u + r > band[0] - 0.05 && u - r < band[1] + 0.05 && v + r > band[2] - 0.05 && v - r < band[3] + 0.05) continue;
        put.push([u, v, r]);
        face(acc, F, u - r, u + r, v - r, v + r, d, A.flakes[Math.floor(rng() * 2)], ink === RED ? WHITE : ink);
      }
      vi[pi].push(s0, vn());
    });
  }
  const geo = acc.geometry ? acc.geometry() : null;
  const mat = new THREE.MeshStandardMaterial({
    map: A.tex, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.8, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'windowDecor';
  mesh.renderOrder = 3;
  mesh.visible = false;
  mesh.userData.noBatch = true;
  return { mesh, fronts: at, tris: geo ? geo.attributes.position.count / 3 : 0 };
}
