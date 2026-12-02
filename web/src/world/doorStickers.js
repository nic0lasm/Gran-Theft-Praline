// What is stuck on the shop doors: the opening hours (each shop's own, as
// OpenStreetMap has them, or its trade's usual ones), white vinyl on the
// glass at eye level beside the hinge, under them a sticker saying the card
// is taken, and "Poussez" over the push bar.
//
// One mesh of quads 5 mm outside the door glass (f.panes, the pane that
// starts at the floor), cut from one atlas of white lettering; the atlas
// keeps only its alpha (two bytes a texel), the colour is the material's.

import * as THREE from 'three';
import { Acc, face, frameOf, makeCanvas } from './frontKit.js';
import { parseHours, usualHours } from './openingHours.js';
import { hashString, makeRng } from '../util.js';

const TW = 80, TH = 106, PER_ROW = 25, W = 2048; // sticker tiles, 0.19 x 0.25 m
const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

const hm = (t) => {
  const h = Math.floor(t + 1e-6) % 24, m = Math.round((t - Math.floor(t + 1e-6)) * 60);
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
};

// The week as lines a shop would print: runs of days with the same hours.
export function hoursLines(week) {
  const key = (d) => (week[d].length ? week[d].map(([a, b]) => `${hm(a)}-${hm(b)}`).join(' / ') : 'fermé');
  const lines = [];
  for (let d = 0; d < 7;) {
    let e = d;
    while (e + 1 < 7 && key(e + 1) === key(d)) e++;
    lines.push([e > d ? `${JOURS[d]} - ${JOURS[e]}` : JOURS[d], key(d)]);
    d = e + 1;
  }
  return lines;
}

function paintSticker(g, x, y, lines) {
  g.save();
  g.translate(x, y);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 12px Helvetica, Arial, sans-serif';
  g.fillText('HORAIRES', TW / 2, 11);
  g.lineWidth = 1; g.beginPath(); g.moveTo(14, 20); g.lineTo(TW - 14, 20); g.stroke();
  // Day runs and hours, two lines each while there is room.
  const n = lines.length, step = Math.min(20, (TH - 28) / n);
  lines.forEach(([days, hours], i) => {
    const y0 = 28 + i * step;
    g.font = `${step < 14 ? 8 : 9}px Helvetica, Arial, sans-serif`;
    g.fillText(days, TW / 2, y0 + step * 0.28);
    g.font = `bold ${step < 14 ? 8 : 9}px Helvetica, Arial, sans-serif`;
    let s = hours;
    while (g.measureText(s).width > TW - 6 && s.length > 4) s = s.slice(0, -2);
    g.fillText(s, TW / 2, y0 + step * 0.72);
  });
  g.restore();
}

// "Carte bancaire acceptée" with a card drawn in outline (no brand).
function paintCard(g, x, y) {
  g.save(); g.translate(x, y);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 2;
  g.strokeRect(4, 6, 40, 26); g.fillRect(4, 12, 40, 5); g.fillRect(9, 23, 10, 4);
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = 'bold 13px Helvetica, Arial, sans-serif'; g.fillText('Carte bancaire', 52, 13);
  g.font = '12px Helvetica, Arial, sans-serif'; g.fillText('acceptée', 52, 28);
  g.restore();
}

function paintPush(g, x, y) {
  g.save(); g.translate(x, y);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 17px Helvetica, Arial, sans-serif'; g.fillText('POUSSEZ', 50, 13);
  g.restore();
}

export function buildDoorStickers(fronts) {
  // Which shops carry which hours (the same tile for the same week).
  const tiles = new Map(), picks = [];
  for (const f of fronts) {
    if (f.own || !f.panes) continue;
    const door = f.panes.find((p) => p[2] < 0.1);
    if (!door) continue;
    const rng = makeRng(hashString('horaires' + f.n + f.x.toFixed(1)));
    if (rng() > 0.85) continue;
    const lines = hoursLines(parseHours(f.h) || usualHours(f.g));
    const k = lines.map((l) => l.join(' ')).join('|');
    if (!tiles.has(k)) tiles.set(k, { i: tiles.size, lines });
    picks.push({ f, door, tile: tiles.get(k).i, card: rng() < 0.7, push: rng() < 0.45 });
  }
  const rows = Math.ceil(tiles.size / PER_ROW), H = rows * TH + 48;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  for (const t of tiles.values()) paintSticker(g, (t.i % PER_ROW) * TW, Math.floor(t.i / PER_ROW) * TH, t.lines);
  const cardY = H - 44;
  paintCard(g, 0, cardY);
  paintPush(g, 160, cardY + 6);
  // Keep the alpha only: two channels (alphaMap reads green).
  const img = g.getImageData(0, 0, W, H).data, data = new Uint8Array(W * H * 2);
  for (let i = 0, j = 0; i < img.length; i += 4, j += 2) data[j] = data[j + 1] = img[i + 3];
  const tex = new THREE.DataTexture(data, W, H, THREE.RGFormat, THREE.UnsignedByteType);
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8; tex.needsUpdate = true;
  // (A DataTexture is not flipped: canvas row y is v = y / H.)
  const rect = (x, y, w, h) => [x / W, (y + h) / H, (x + w) / W, y / H];

  const acc = new Acc();
  const spots = [];
  for (const { f, door, tile, card, push } of picks) {
    const F = frameOf(f), d = f.dGlass + 0.005, [a, b] = door;
    spots.push({ n: f.n, g: f.g, p: F.P((a + b) / 2, 1.4, 0), nx: f.nx, nz: f.nz });
    // Beside the hinge, away from the push bar (buildFront puts it at 0.8
    // of the leaf, from 0.85 to 1.75 m).
    const u = a + (b - a) * 0.3, sw = 0.19, sh = (sw * TH) / TW;
    face(acc, F, u - sw / 2, u + sw / 2, 1.3, 1.3 + sh, d, rect((tile % PER_ROW) * TW + 1, Math.floor(tile / PER_ROW) * TH + 1, TW - 2, TH - 2));
    if (card) face(acc, F, u - 0.08, u + 0.08, 1.15, 1.15 + 0.16 * (40 / 150), d, rect(0, cardY, 150, 40));
    if (push) {
      const ub = a + (b - a) * 0.8;
      face(acc, F, ub - 0.1, ub + 0.1, 1.8, 1.8 + 0.2 * (26 / 100), d, rect(160, cardY + 6, 100, 26));
    }
  }
  const geo = acc.geometry();
  geo.deleteAttribute('color');
  const mat = new THREE.MeshStandardMaterial({
    color: 0xf2f2ee, alphaMap: tex, transparent: true, depthWrite: false, roughness: 0.6, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'doorStickers';
  mesh.renderOrder = 3;
  mesh.userData.noBatch = true;
  return { mesh, doors: spots, tiles: tiles.size, tris: geo.attributes.position.count / 3, texBytes: W * H * 2 };
}
