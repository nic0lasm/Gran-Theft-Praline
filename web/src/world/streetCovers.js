// The covers flush with the ground, as the Métropole's road survey measured
// them one by one (pcrsStreet.js): each at its place, its size and its
// heading, in the look of its network: the round sewer manholes, the
// square cast-iron covers, the telecom chambers' double lids, the
// electricity, street lighting and traffic light pits, the small water and
// gas covers, the valve boxes, the fire hydrant pits, the gullies along the
// kerbs and the grates. One mesh (the chunker cuts it in cells; relief.js
// bends it over the slopes), a quad per cover on a drawn atlas.

import * as THREE from 'three';
import { pcrs } from './pcrsStreet.js';

const Y = 0.021; // (over the road paint)
const N = 4, S = 256; // atlas: N × N slots of S pixels
// The slot of each look (tools/city/web_pcrs.py KINDS), and whether it is
// round (cut out of its square).
const SLOT = { sewer: 0, square: 1, telecom: 2, power: 3, 'lid-eau': 4, 'lid-gaz': 5, gully: 6, grate: 7, 'key-eau': 8, 'key-gaz': 9, fire: 10, light: 11, signal: 12 };
const ROUND = new Set(['sewer', 'key-eau', 'key-gaz']);

export function buildStreetCovers(world) {
  const P = pcrs();
  if (!P || !P.covers.length) return null;
  const list = P.covers.filter((c) => world.isPlayLand(c.x, c.z));
  if (!list.length) return null;
  const n = list.length;
  const pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), nor = new Int8Array(n * 12);
  const idx = new Uint32Array(n * 6);
  list.forEach((c, i) => {
    // (a round cover: its square, the length and width one diameter)
    const round = ROUND.has(c.k);
    const l = round ? Math.max(c.l, c.w) : c.l, w = round ? l : c.w;
    const ax = Math.cos(c.h) * l / 2, az = Math.sin(c.h) * l / 2, bx = -Math.sin(c.h) * w / 2, bz = Math.cos(c.h) * w / 2;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const s = SLOT[c.k] ?? 1, u0 = (s % N) / N, v0 = Math.floor(s / N) / N, du = 1 / N, e = 1.5 / (N * S);
    corners.forEach(([p, q], k) => {
      const o = (i * 4 + k) * 3;
      pos[o] = c.x + ax * p + bx * q; pos[o + 1] = Y; pos[o + 2] = c.z + az * p + bz * q;
      nor[o + 1] = 127;
      uv[(i * 4 + k) * 2] = u0 + e + (du - 2 * e) * (p + 1) / 2;
      uv[(i * 4 + k) * 2 + 1] = 1 - (v0 + e + (du - 2 * e) * (q + 1) / 2);
    });
    // (facing up whatever the winding)
    const v = i * 4;
    const up = (pos[(v + 1) * 3 + 2] - pos[v * 3 + 2]) * (pos[(v + 2) * 3] - pos[v * 3]) - (pos[(v + 1) * 3] - pos[v * 3]) * (pos[(v + 2) * 3 + 2] - pos[v * 3 + 2]) >= 0;
    idx.set(up ? [v, v + 1, v + 2, v, v + 2, v + 3] : [v, v + 2, v + 1, v, v + 3, v + 2], i * 6);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  const tex = atlas();
  const mat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 1.4, roughness: 0.55, metalness: 0.2, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'streetCovers';
  m.receiveShadow = true;
  m.userData.noAO = true;
  m.userData.cullAt = 90; // (a few pixels beyond)
  world.scene.add(m);
  world.streetCovers = list;
  return m;
}

// The atlas: every look drawn in its slot, the cast iron's relief lighter
// (the same picture is the bump map).
function atlas() {
  const c = document.createElement('canvas');
  c.width = c.height = N * S;
  const x = c.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const iron = (v) => { v = Math.round(v * 1.45); return `rgb(${v},${v - 4},${v - 9})`; };
  const slot = (k, draw) => {
    const s = SLOT[k];
    x.save();
    x.translate((s % N) * S, Math.floor(s / N) * S);
    x.beginPath(); x.rect(0, 0, S, S); x.clip();
    draw();
    // grime and wear over it
    for (let i = 0; i < 260; i++) { x.fillStyle = rnd() < 0.5 ? 'rgba(20,18,15,0.18)' : 'rgba(150,140,125,0.1)'; x.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 10, 1 + rnd() * 6); }
    x.restore();
  };
  const frame = (w = 12, v = 70) => { x.fillStyle = iron(v); x.fillRect(0, 0, S, S); x.fillStyle = iron(v - 22); x.fillRect(w, w, S - 2 * w, S - 2 * w); };
  const checker = (x0, y0, x1, y1, step, v) => {
    x.fillStyle = iron(v);
    for (let yy = y0; yy < y1; yy += step) for (let xx = x0 + ((yy / step) % 2) * step / 2; xx < x1; xx += step) x.fillRect(xx, yy, step * 0.42, step * 0.42);
  };
  const diamonds = (x0, y0, x1, y1, step, v) => {
    x.strokeStyle = iron(v); x.lineWidth = 3;
    for (let k = -S; k < S * 2; k += step) {
      x.beginPath(); x.moveTo(x0 + k, y0); x.lineTo(x0 + k + (y1 - y0), y1); x.stroke();
      x.beginPath(); x.moveTo(x0 + k, y1); x.lineTo(x0 + k + (y1 - y0), y0); x.stroke();
    }
  };
  const text = (t, size, v, y = S / 2) => { x.fillStyle = iron(v); x.font = `bold ${size}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, S / 2, y); };
  const roundCut = (r) => {
    // (the corners transparent: the cover is round)
    x.globalCompositeOperation = 'destination-in';
    x.beginPath(); x.arc(S / 2, S / 2, r, 0, Math.PI * 2); x.fill();
    x.globalCompositeOperation = 'source-over';
  };
  x.clearRect(0, 0, c.width, c.height);

  // The sewer manhole: a ring, the lid with its radial ribs and studs, the
  // name of the Métropole round it.
  slot('sewer', () => {
    x.fillStyle = iron(64); x.fillRect(0, 0, S, S);
    x.fillStyle = iron(42); x.beginPath(); x.arc(S / 2, S / 2, S * 0.43, 0, Math.PI * 2); x.fill();
    x.fillStyle = iron(56); x.beginPath(); x.arc(S / 2, S / 2, S * 0.41, 0, Math.PI * 2); x.fill();
    for (let a = 0; a < 24; a++) for (let r = 0.12; r < 0.4; r += 0.06) {
      const t = a / 24 * Math.PI * 2 + r * 4;
      x.fillStyle = iron(84); x.fillRect(S / 2 + Math.cos(t) * r * S - 3, S / 2 + Math.sin(t) * r * S - 3, 6, 6);
    }
    x.fillStyle = iron(40); x.beginPath(); x.arc(S / 2, S / 2, S * 0.1, 0, Math.PI * 2); x.fill();
    text('GRAND LYON', 17, 96, S * 0.5);
    x.fillStyle = iron(30); x.fillRect(S * 0.3, S * 0.7, 18, 8); x.fillRect(S * 0.62, S * 0.7, 18, 8); // (lifting holes)
    roundCut(S * 0.47);
  });
  // A square cast-iron cover: frame, checkered lid.
  slot('square', () => { frame(14, 72); checker(18, 18, S - 18, S - 18, 18, 66); x.fillStyle = iron(34); x.fillRect(S / 2 - 10, S / 2 - 4, 20, 8); });
  // A telecom chamber: two lids with diamond plates, a bar between.
  slot('telecom', () => {
    frame(10, 74);
    for (const h of [0, 1]) {
      x.save(); x.beginPath(); x.rect(14 + h * (S / 2 - 8), 14, S / 2 - 20, S - 28); x.clip();
      x.fillStyle = iron(50); x.fillRect(0, 0, S, S); diamonds(0, 0, S, S, 22, 70); x.restore();
    }
    x.fillStyle = iron(78); x.fillRect(S / 2 - 6, 10, 12, S - 20);
  });
  // An electricity pit: a plain steel plate, fine tread.
  slot('power', () => { frame(10, 80); checker(14, 14, S - 14, S - 14, 10, 64); text('ELEC', 26, 92); });
  // Small water and gas covers.
  slot('lid-eau', () => { frame(22, 70); checker(26, 26, S - 26, S - 26, 16, 64); text('EAU', 56, 96); });
  slot('lid-gaz', () => { frame(22, 70); checker(26, 26, S - 26, S - 26, 16, 64); text('GAZ', 56, 96); });
  // A gully along the kerb: its frame and the slots between its bars.
  slot('gully', () => {
    frame(16, 70);
    for (let k = 0; k < 10; k++) { x.fillStyle = '#070605'; x.fillRect(24 + k * 21.5, 26, 11, S - 52); }
  });
  // A grate: square holes.
  slot('grate', () => {
    frame(12, 74);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { x.fillStyle = '#060505'; x.fillRect(20 + i * 27.5, 20 + j * 27.5, 18, 18); }
  });
  // Valve boxes: small round lids.
  for (const [k, t] of [['key-eau', 'EAU'], ['key-gaz', 'GAZ']]) {
    slot(k, () => {
      x.fillStyle = iron(68); x.fillRect(0, 0, S, S);
      x.fillStyle = iron(46); x.beginPath(); x.arc(S / 2, S / 2, S * 0.38, 0, Math.PI * 2); x.fill();
      checker(40, 40, S - 40, S - 40, 20, 60);
      text(t, 64, 100);
      roundCut(S * 0.47);
    });
  }
  // A fire hydrant pit: the lid, the word.
  slot('fire', () => { frame(14, 70); diamonds(0, 0, S, S, 26, 58); x.fillStyle = iron(48); x.fillRect(30, S / 2 - 30, S - 60, 60); text('INCENDIE', 30, 98); });
  // Street lighting and traffic light pits.
  slot('light', () => { frame(14, 74); checker(18, 18, S - 18, S - 18, 16, 64); text('E.P.', 40, 94); });
  slot('signal', () => { frame(14, 74); checker(18, 18, S - 18, S - 18, 16, 64); text('S.L.T.', 34, 94); });

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}
