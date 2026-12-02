// Ground-floor shopfronts of the Presqu'île, painted on canvas. Two kinds of
// fronts: painted wooden "devantures en applique" (bakeries, chocolatiers,
// bouchons, wine cellars) and modern aluminium fronts set in the stone
// (pharmacies, opticians, fashion, estate agents). Each shop has a lettered
// fascia, a dressed window behind the glass, a glazed door, sometimes an
// awning; between them, carriage doors and closed roller shutters.
// Four maps: colour, night emissive (dressed windows and lit signs), relief
// (normal) and roughness (the glass is smooth and mirrors the sky).

import * as THREE from 'three';
import { makeRng } from '../util.js';
import { canvas, toTexture, noise, deriveNormalMap, SHOP_BAYS } from './textures.js';
import { onSale } from './openingHours.js';

const PX = 176; // pixels per bay (3.3 m)
const H = 224; // 4.2 m
const Y_FASCIA = [12, 50];
const Y_GLASS = 56;
const Y_SILL = 184; // bottom of the shop windows
const Y_FLOOR = 212; // threshold
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";

// Trades: names, front style, colours, what the window shows.
const TRADES = [
  { goods: 'bread', short: 'Boulangerie', style: 'applique', names: ['Boulangerie Saint-Nizier', 'Au Pain des Canuts', 'Boulangerie Mercière'], sub: 'Pain · Viennoiseries · Pâtisseries', frame: ['#4a2f1f', '#2f3d2b', '#5a1e22'], letters: '#e8c67a', inside: '#ead2a6', awning: ['#6d4c41', '#f3e5c8'] },
  { goods: 'pharma', short: 'Pharmacie', style: 'moderne', names: ['Pharmacie des Jacobins', 'Pharmacie de la République', 'Grande Pharmacie Lyonnaise'], fascia: '#f7f7f4', letters: '#0b8a3e', inside: '#f1f5f2', cross: true, night: '#eafff2' },
  { goods: 'glasses', short: 'Optique', style: 'moderne', names: ['Optique Grôlée', 'Lunetterie du Rhône', 'Atelier Optique'], fascia: '#22262b', letters: '#ffffff', inside: '#f3f1ec' },
  { goods: 'flowers', short: 'Fleuriste', style: 'applique', names: ['Fleurs de Saône', 'Le Jardin des Cordeliers', 'Au Bouquet Lyonnais'], sub: 'Fleuriste', frame: ['#2f4a35', '#3d5a4a'], letters: '#f1ead2', inside: '#dfe6d0' },
  { goods: 'books', short: 'Librairie', style: 'applique', names: ['Librairie de la Presqu’île', 'Les Mots Canuts', 'Librairie du Rhône'], sub: 'Livres · Papeterie', frame: ['#6b1f1f', '#1f3550'], letters: '#f0d48a', inside: '#d8c4a0' },
  { goods: 'press', short: 'Tabac Presse', style: 'moderne', names: ['Tabac Presse Le Lys', 'Le Balto', 'Tabac des Jacobins'], fascia: '#b3151b', letters: '#ffffff', inside: '#ece7df', carotte: true },
  { goods: 'chocolate', short: 'Chocolatier', style: 'applique', names: ['Chocolats Guignol', 'Maison Pralinée', 'Le Coussin d’Or'], sub: 'Chocolatier · Confiseur', frame: ['#3a2418', '#1f1a17'], letters: '#e3be6e', inside: '#6a4630', awning: ['#3a2418', '#c9a35a'], night: '#ffcf8a' },
  { goods: 'clothes', short: 'Mode', style: 'moderne', names: ['Maison Lumière', 'Atelier Soierie', 'Ma Jolie Chemise', 'Canut & Fils'], fascia: '#151515', letters: '#f4efe6', inside: '#efebe4', lettersOnStone: true },
  { goods: 'shoes', short: 'Chaussures', style: 'moderne', names: ['Chaussures Brotteaux', 'Le Soulier Lyonnais'], fascia: '#2b2b2b', letters: '#e8e0cf', inside: '#ece6dc' },
  { goods: 'jewels', short: 'Bijouterie', style: 'applique', names: ['Bijouterie des Célestins', 'Maison Orfèvre'], sub: 'Joaillier', frame: ['#1c1c22', '#24324a'], letters: '#d9bf78', inside: '#2c2329', night: '#fff0d0' },
  { goods: 'wine', short: 'Cave à vins', style: 'applique', names: ['Cave des Canuts', 'La Cave de Bellecour', 'Côtes & Coteaux'], sub: 'Vins · Spiritueux', frame: ['#5a1e22', '#2d2a26'], letters: '#e8d3a0', inside: '#6b4a32', night: '#ffcf90' },
  { goods: 'listings', short: 'Immobilier', style: 'moderne', names: ['Agence du Confluent', 'Presqu’île Immobilier', 'Cabinet Ainay'], fascia: '#0f3b5f', letters: '#ffffff', inside: '#f4f6f8', night: '#eef6ff' },
  { goods: 'salon', short: 'Coiffure', style: 'moderne', names: ['Coiffure Émile', 'Salon Hortense', 'L’Atelier du Cheveu'], fascia: '#e9e2d6', letters: '#3a3a3a', inside: '#f0e9e0' },
  { goods: 'grocery', short: 'Épicerie fine', style: 'applique', names: ['Épicerie Fine Grôlée', 'Comptoir des Halles', 'Épicerie de la Croix-Rousse'], sub: 'Produits du terroir', frame: ['#2f4a35', '#4a2f1f'], letters: '#efe1b5', inside: '#e3d2b0', awning: ['#2e5a3a', '#f1ead2'] },
  { goods: 'bouchon', short: 'Bouchon', style: 'applique', names: ['Le Bouchon des Cordeliers', 'Le Petit Tablier', 'Chez Paulette'], sub: 'Bouchon lyonnais', frame: ['#7a1f2b', '#2f3d2b'], letters: '#f3e2b3', inside: '#d9b98a', awning: ['#7a1f2b', '#f3e2b3'], night: '#ffc98a' },
  { goods: 'cafe', short: 'Café', style: 'applique', names: ['Café du Commerce', 'Le Grand Café Lyonnais', 'Brasserie de la Saône'], sub: 'Bar · Brasserie', frame: ['#1f1f1f', '#2b3a4a'], letters: '#e9cf8a', inside: '#c9a072', awning: ['#8b1d1d', '#f2e6cf'], night: '#ffcf8a' },
  { goods: 'cheese', short: 'Fromagerie', style: 'applique', names: ['Fromagerie d’Ainay', 'Crèmerie de la Martinière'], sub: 'Fromages affinés', frame: ['#3d5a80', '#5d6b3a'], letters: '#f4ecd6', inside: '#efe5cd' },
  { goods: 'laundry', short: 'Laverie', style: 'moderne', names: ['Laverie du Port', 'Lav’Express'], fascia: '#1e88e5', letters: '#ffffff', inside: '#eef3f7', night: '#e8f4ff' },
  { goods: 'bank', short: 'Banque', style: 'moderne', names: ['Banque Rhône-Saône', 'Caisse des Canuts'], fascia: '#123a6b', letters: '#ffffff', inside: '#e9eef4', atm: true, night: '#eef4ff' },
  { goods: 'phones', short: 'Téléphonie', style: 'moderne', names: ['Phone Gone', 'Mobile Express'], fascia: '#f2f2f2', letters: '#e4572e', inside: '#ffffff', night: '#ffffff' },
];

const gray = (v) => { const k = Math.round(Math.max(0, Math.min(1, v)) * 255); return `rgb(${k},${k},${k})`; };

function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
// A colour varied by ±k (0..1) in brightness.
function jit(hex, rng, k = 0.12) {
  const f = 1 + (rng() * 2 - 1) * k;
  const [r, g, b] = hexRgb(hex);
  return `rgb(${Math.min(255, r * f) | 0},${Math.min(255, g * f) | 0},${Math.min(255, b * f) | 0})`;
}
function shadeHex(hex, f) {
  const [r, g, b] = hexRgb(hex);
  return `rgb(${Math.min(255, r * f) | 0},${Math.min(255, g * f) | 0},${Math.min(255, b * f) | 0})`;
}
function ell(g, x, y, rx, ry, col) {
  g.fillStyle = col;
  g.beginPath(); g.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2); g.fill();
}
function fitFont(g, text, maxW, tpl, size, min = 7) {
  let s = size;
  g.font = tpl.replace('#', s);
  while (g.measureText(text).width > maxW && s > min) { s -= 1; g.font = tpl.replace('#', s); }
  return s;
}
function lines(g, x, y, w, n, step, col, rng) {
  g.fillStyle = col;
  for (let i = 0; i < n; i++) g.fillRect(x, y + i * step, w * (0.55 + rng() * 0.45), 1.2);
}
function shelves(g, x, y, w, h, n, col) {
  const ys = [];
  for (let i = 1; i <= n; i++) {
    const sy = Math.round(y + (h * i) / (n + 0.4));
    g.fillStyle = col; g.fillRect(x, sy, w, 2.5);
    g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x, sy + 2.5, w, 4);
    ys.push(sy);
  }
  return ys;
}
const PALETTE = ['#c0392b', '#2c3e50', '#16a085', '#8e44ad', '#d35400', '#f1c40f', '#7f8c8d', '#e8e0d0', '#1f3a5f', '#6d4c41', '#e91e63', '#2e7d32'];

// ---- Window dressing, one painter per trade -----------------------------------
const GOODS = {
  bread(g, x, y, w, h, r) {
    for (const sy of shelves(g, x + 3, y + 4, w - 6, h * 0.5, 2, '#8a6a48')) {
      for (let k = x + 8; k < x + w - 12; k += 9 + r() * 6) {
        if (r() < 0.55) {
          g.save(); g.translate(k, sy); g.rotate(-0.3 + r() * 0.25);
          g.fillStyle = jit('#c8893f', r); g.fillRect(-2.5, -24, 5, 24);
          g.fillStyle = 'rgba(255,230,170,0.5)'; for (let s = -20; s < -2; s += 5) g.fillRect(-1.5, s, 3, 1.2);
          g.restore();
        } else { ell(g, k + 4, sy - 5, 7, 5, jit('#9c5f2a', r)); ell(g, k + 3, sy - 7, 3, 1.2, 'rgba(255,220,160,0.5)'); }
      }
    }
    // Glass counter with the pastries (pink praline tarts first of all).
    const cy = y + h * 0.6;
    g.fillStyle = '#5b3e2a'; g.fillRect(x + 2, y + h - 10, w - 4, 10);
    g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 2, cy, w - 4, h * 0.4 - 10);
    const tarts = ['#e86a92', '#e86a92', '#5a3220', '#f2c14e', '#efe6d6', '#c0392b', '#7b4b2a'];
    for (let row = 0; row < 2; row++) {
      for (let k = x + 8; k < x + w - 8; k += 11) {
        const c = r.pick(tarts);
        const yy = cy + 10 + row * 18;
        ell(g, k, yy + 3, 5, 2.4, '#c9934f');
        ell(g, k, yy + 1, 4.4, 2, c);
        if (c === '#5a3220' && r() < 0.5) g.fillRect(k - 6, yy - 1, 12, 3);
      }
    }
  },
  pharma(g, x, y, w, h, r) {
    for (const sy of shelves(g, x + 3, y + 2, w - 6, h * 0.8, 4, '#ffffff')) {
      for (let k = x + 6; k < x + w - 8; k += 5 + r() * 3) {
        const bh = 7 + r() * 9;
        g.fillStyle = r.pick(['#ffffff', '#dfefff', '#d9f2e2', '#ffe0ea', '#1e6fbf', '#20a060', '#f5f5f5']);
        g.fillRect(k, sy - bh, 4 + r() * 2, bh);
      }
    }
    // Advertising panel of the season: flu jabs from October to January,
    // allergies in the spring, sun cream in the summer.
    const m = new Date().getMonth();
    const [c0, c1, t1, t2] = m >= 9 || m === 0 ? ['#4f8fe0', '#1f4e9c', 'VACCINATION', 'GRIPPE']
      : m <= 4 ? ['#8fd16a', '#2e8b57', 'ALLERGIES', 'CONSEILS'] : ['#ffcc33', '#ff7a3d', 'SOLAIRES', '-20 %'];
    const pw = Math.min(54, w * 0.32), px = x + w - pw - 6;
    const gr = g.createLinearGradient(px, y, px, y + h * 0.7);
    gr.addColorStop(0, c0); gr.addColorStop(1, c1);
    g.fillStyle = gr; g.fillRect(px, y + 6, pw, h * 0.7);
    ell(g, px + pw / 2, y + 26, 10, 10, 'rgba(255,255,255,0.75)');
    g.fillStyle = '#ffffff'; fitFont(g, t1, pw - 6, `bold #px ${SANS}`, 11, 5);
    g.textAlign = 'center'; g.fillText(t1, px + pw / 2, y + h * 0.52);
    g.fillText(t2, px + pw / 2, y + h * 0.64);
  },
  glasses(g, x, y, w, h, r) {
    const rows = 5;
    for (let i = 0; i < rows; i++) {
      const yy = y + 12 + i * (h * 0.62 / rows);
      g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(x + 6, yy + 6, w - 12, 1.5);
      for (let k = x + 12; k < x + w - 14; k += 17) {
        g.strokeStyle = r.pick(['#111', '#111', '#5a3a1e', '#8a1f2b', '#1f3a5f', '#c9a35a']);
        g.lineWidth = 1.4;
        g.beginPath(); g.ellipse(k, yy, 3.6, 2.8, 0, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.ellipse(k + 9, yy, 3.6, 2.8, 0, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(k + 3.6, yy - 1); g.lineTo(k + 5.4, yy - 1); g.stroke();
      }
    }
    // Display table and a poster.
    g.fillStyle = '#ffffff'; g.fillRect(x + w * 0.2, y + h * 0.78, w * 0.6, h * 0.22);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + w * 0.2, y + h * 0.78, w * 0.6, 2);
    const gr = g.createLinearGradient(x, y, x + 40, y + 60);
    gr.addColorStop(0, '#2b4a6b'); gr.addColorStop(1, '#88a8c8');
    g.fillStyle = gr; g.fillRect(x + 4, y + h * 0.7, 30, h * 0.28);
    g.fillStyle = '#fff'; g.font = `bold 8px ${SANS}`; g.textAlign = 'center'; g.fillText('2e paire', x + 19, y + h * 0.84); g.fillText('offerte', x + 19, y + h * 0.92);
  },
  flowers(g, x, y, w, h, r) {
    // Hanging plants, shelves of pots, buckets of cut flowers in front.
    for (let k = x + 14; k < x + w - 10; k += 34) {
      g.strokeStyle = 'rgba(60,50,40,0.6)'; g.beginPath(); g.moveTo(k, y); g.lineTo(k, y + 14); g.stroke();
      for (let i = 0; i < 9; i++) ell(g, k + (r() - 0.5) * 16, y + 18 + r() * 10, 3 + r() * 3, 2 + r() * 3, jit('#3f7a3a', r, 0.25));
    }
    for (const sy of shelves(g, x + 3, y + 30, w - 6, h * 0.35, 1, '#7a5a3a')) {
      for (let k = x + 8; k < x + w - 10; k += 12 + r() * 6) {
        g.fillStyle = '#b5603a'; g.fillRect(k, sy - 7, 8, 7);
        for (let i = 0; i < 6; i++) ell(g, k + 4 + (r() - 0.5) * 10, sy - 10 - r() * 8, 2.5 + r() * 2, 2 + r() * 2, jit('#4a8a3e', r, 0.25));
      }
    }
    const blooms = ['#e53935', '#f06292', '#fdd835', '#ffffff', '#8e24aa', '#ff7043', '#f8bbd0', '#5c6bc0'];
    for (let row = 0; row < 2; row++) {
      for (let k = x + 6 + row * 8; k < x + w - 8; k += 15) {
        const by = y + h - 8 - row * 20;
        g.fillStyle = row ? '#9aa1a6' : '#b8bec2'; g.fillRect(k - 6, by - 14, 12, 14);
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(k - 5, by - 14, 2, 14);
        const c = r.pick(blooms);
        g.strokeStyle = '#3f6e2f'; g.lineWidth = 1;
        for (let i = 0; i < 7; i++) {
          const tx = k + (r() - 0.5) * 14, ty = by - 22 - r() * 16;
          g.beginPath(); g.moveTo(k + (r() - 0.5) * 6, by - 12); g.lineTo(tx, ty); g.stroke();
          ell(g, tx, ty, 2.6, 2.4, c);
          ell(g, tx - 0.6, ty - 0.6, 1, 1, 'rgba(255,255,255,0.4)');
        }
      }
    }
  },
  books(g, x, y, w, h, r) {
    for (const sy of shelves(g, x + 3, y, w - 6, h * 0.62, 3, '#6b4a2e')) {
      let k = x + 5;
      while (k < x + w - 8) {
        const bw = 2 + r() * 3, bh = 12 + r() * 9;
        g.fillStyle = jit(r.pick(PALETTE), r, 0.2); g.fillRect(k, sy - bh, bw, bh);
        g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(k, sy - bh + 3, bw, 1);
        k += bw + 0.6;
        if (r() < 0.04) k += 8;
      }
    }
    // Table with stacks and books standing face out.
    const ty = y + h * 0.74;
    g.fillStyle = '#5b3e2a'; g.fillRect(x + w * 0.1, ty, w * 0.8, 4);
    g.fillRect(x + w * 0.12, ty + 4, 3, h * 0.26 - 4); g.fillRect(x + w * 0.88 - 3, ty + 4, 3, h * 0.26 - 4);
    for (let k = x + w * 0.12; k < x + w * 0.86; k += 16) {
      if (r() < 0.5) {
        for (let i = 0; i < 4 + r() * 5; i++) { g.fillStyle = jit(r.pick(PALETTE), r); g.fillRect(k, ty - 3 - i * 3, 13, 3); }
      } else {
        g.fillStyle = r.pick(['#f4efe4', '#1f3a5f', '#c0392b', '#e8e0d0', '#222']); g.fillRect(k, ty - 20, 12, 20);
        g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(k + 2, ty - 16, 8, 1.5); g.fillRect(k + 2, ty - 13, 6, 1.2);
        if (r() < 0.4) { g.fillStyle = '#c62828'; g.fillRect(k, ty - 7, 12, 3); }
      }
    }
  },
  press(g, x, y, w, h, r) {
    // Magazine rack: rows of covers with a title band.
    for (let row = 0; row < 4; row++) {
      const yy = y + 4 + row * 24;
      for (let k = x + 4; k < x + w - 16; k += 16) {
        const c = r.pick(PALETTE);
        g.fillStyle = jit(c, r); g.fillRect(k, yy, 14, 20);
        g.fillStyle = r() < 0.5 ? '#ffffff' : '#111'; g.fillRect(k + 1, yy + 1, 12, 4);
        ell(g, k + 7, yy + 13, 4, 5, `rgba(255,${190 + r() * 50 | 0},${150 + r() * 60 | 0},0.7)`);
      }
    }
    // Counter, scratch cards, the newspaper board.
    g.fillStyle = '#3a3330'; g.fillRect(x + 4, y + h - 26, w * 0.6, 26);
    for (let k = x + 8; k < x + w * 0.6; k += 9) { g.fillStyle = r.pick(['#f1c40f', '#e74c3c', '#3498db', '#2ecc71']); g.fillRect(k, y + h - 38, 7, 10); }
    const bx = x + w - 34;
    g.fillStyle = '#f5f2ea'; g.fillRect(bx, y + h - 50, 28, 46);
    g.fillStyle = '#111'; g.font = `bold 6px ${SANS}`; g.textAlign = 'center';
    g.fillText('LE PROGRÈS', bx + 14, y + h - 42);
    g.fillStyle = '#c62828'; g.fillRect(bx + 3, y + h - 38, 22, 6);
    lines(g, bx + 3, y + h - 28, 22, 5, 4, 'rgba(0,0,0,0.6)', r);
  },
  chocolate(g, x, y, w, h, r) {
    for (const sy of shelves(g, x + 3, y + 2, w - 6, h * 0.6, 3, '#2a1a10')) {
      for (let k = x + 8; k < x + w - 14; k += 14 + r() * 6) {
        const bw = 10 + r() * 4, bh = 6 + r() * 6;
        const gr = g.createLinearGradient(k, sy - bh, k + bw, sy);
        gr.addColorStop(0, '#f2d27a'); gr.addColorStop(0.5, '#b8862e'); gr.addColorStop(1, '#e8c060');
        g.fillStyle = r() < 0.6 ? gr : r.pick(['#3a2418', '#7a1f2b', '#e86a92']); g.fillRect(k, sy - bh, bw, bh);
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(k + 1, sy - bh + 1, bw - 2, 1);
      }
    }
    // Pyramids of pink pralines and green-blue "coussins de Lyon".
    const by = y + h - 8;
    g.fillStyle = '#3a2418'; g.fillRect(x + 2, by, w - 4, 8);
    for (let k = x + 16; k < x + w - 16; k += 38) {
      const pink = r() < 0.6;
      for (let lv = 0; lv < 5; lv++) {
        for (let i = 0; i < 5 - lv; i++) {
          const cx = k + (i - (4 - lv) / 2) * 5.2, cy = by - 3 - lv * 4.4;
          if (pink) { ell(g, cx, cy, 2.6, 2.2, '#e8608c'); ell(g, cx - 0.8, cy - 0.8, 0.9, 0.7, '#ffc2d6'); } else { g.fillStyle = '#3fb29a'; g.fillRect(cx - 2.4, cy - 2, 4.8, 4); g.fillStyle = '#245f8a'; g.fillRect(cx - 0.4, cy - 2, 0.8, 4); }
        }
      }
    }
  },
  clothes(g, x, y, w, h, r) {
    // Rails of clothes at the back.
    const ry = y + h * 0.2;
    g.fillStyle = '#888'; g.fillRect(x + 6, ry, w - 12, 2);
    const fabric = ['#1f3a5f', '#e8e0d0', '#8a1f2b', '#2e2e2e', '#c9a35a', '#6b8e7a', '#d4a5a5', '#3b4a6b', '#f4f1ea'];
    for (let k = x + 8; k < x + w - 10; k += 5 + r() * 3) {
      const gh = 26 + r() * 18;
      g.fillStyle = jit(r.pick(fabric), r, 0.1); g.fillRect(k, ry + 3, 5 + r() * 2, gh);
      g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(k + 4, ry + 3, 1, gh);
    }
    // Mannequins, white and faceless, dressed for the season.
    const n = Math.max(1, Math.floor(w / 70));
    for (let i = 0; i < n; i++) {
      const mx = x + (w * (i + 0.5)) / n + (r() - 0.5) * 10, base = y + h - 6;
      const top = r.pick(fabric), bottom = r.pick(['#1f2a3a', '#2e2e2e', '#c9b89a', '#3b4a6b']);
      const dress = r() < 0.35;
      g.fillStyle = '#555'; g.fillRect(mx - 1, base - 18, 2, 18); g.fillRect(mx - 9, base - 2, 18, 2);
      if (dress) {
        g.fillStyle = top; g.beginPath(); g.moveTo(mx - 7, base - 66); g.lineTo(mx + 7, base - 66); g.lineTo(mx + 13, base - 22); g.lineTo(mx - 13, base - 22); g.fill();
      } else {
        g.fillStyle = bottom; g.fillRect(mx - 7, base - 46, 6, 34); g.fillRect(mx + 1, base - 46, 6, 34);
        g.fillStyle = top; g.beginPath(); g.moveTo(mx - 9, base - 74); g.lineTo(mx + 9, base - 74); g.lineTo(mx + 10, base - 42); g.lineTo(mx - 10, base - 42); g.fill();
        if (r() < 0.5) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(mx - 0.5, base - 74, 1, 32); }
      }
      g.fillStyle = dress ? top : top; g.fillRect(mx - 13, base - 72, 4, 26); g.fillRect(mx + 9, base - 72, 4, 26);
      ell(g, mx, base - 82, 5, 6, '#ece8e0');
      g.fillStyle = '#ece8e0'; g.fillRect(mx - 1.5, base - 77, 3, 4);
    }
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.font = `bold 9px ${SANS}`; g.textAlign = 'left';
    // The sales when they are on, gift ideas in December.
    const now = new Date(), pick = r();
    g.fillText(onSale(now) ? 'SOLDES -30 %' : now.getMonth() === 11 && pick < 0.5 ? 'IDÉES CADEAUX' : 'NOUVELLE COLLECTION', x + 6, y + 12);
  },
  shoes(g, x, y, w, h, r) {
    for (const sy of shelves(g, x + 3, y + 2, w - 6, h * 0.7, 4, '#f2efe8')) {
      for (let k = x + 8; k < x + w - 16; k += 16) {
        const c = r.pick(['#2b2b2b', '#6d4c41', '#c9a35a', '#ffffff', '#8a1f2b', '#1f3a5f', '#e8e0d0']);
        g.fillStyle = c;
        g.beginPath(); g.moveTo(k, sy); g.lineTo(k, sy - 6); g.lineTo(k + 4, sy - 7); g.quadraticCurveTo(k + 8, sy - 4, k + 12, sy - 3); g.lineTo(k + 12, sy); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(k, sy - 1, 12, 1);
      }
    }
    for (let k = x + w * 0.25; k < x + w * 0.8; k += w * 0.25) {
      g.fillStyle = '#e8e4dc'; g.fillRect(k - 8, y + h - 22, 16, 22);
      g.fillStyle = r.pick(['#2b2b2b', '#c0392b', '#ffffff']); g.fillRect(k - 6, y + h - 28, 12, 6);
    }
  },
  jewels(g, x, y, w, h, r) {
    for (let k = x + 12; k < x + w - 8; k += 30) {
      const gr = g.createRadialGradient(k, y + h * 0.45, 2, k, y + h * 0.45, 26);
      gr.addColorStop(0, 'rgba(255,240,200,0.35)'); gr.addColorStop(1, 'rgba(255,240,200,0)');
      g.fillStyle = gr; g.fillRect(k - 26, y, 52, h);
      // Velvet bust with a necklace.
      g.fillStyle = '#16121a'; g.beginPath(); g.moveTo(k - 9, y + h * 0.75); g.lineTo(k + 9, y + h * 0.75); g.lineTo(k + 4, y + h * 0.42); g.lineTo(k - 4, y + h * 0.42); g.fill();
      g.strokeStyle = r() < 0.5 ? '#f2d27a' : '#e8eef2'; g.lineWidth = 1;
      g.beginPath(); g.arc(k, y + h * 0.48, 5, 0.2, Math.PI - 0.2); g.stroke();
      ell(g, k, y + h * 0.48 + 5, 1.5, 1.5, r.pick(['#e53935', '#2e86de', '#2ecc71', '#ffffff']));
    }
    g.fillStyle = '#3a2c34'; g.fillRect(x + 2, y + h * 0.78, w - 4, h * 0.22);
    for (let i = 0; i < w / 3; i++) ell(g, x + 6 + r() * (w - 12), y + h * 0.8 + r() * 6, 0.9, 0.9, r() < 0.5 ? '#fff6d6' : '#f2d27a');
  },
  wine(g, x, y, w, h, r) {
    // Diamond racks full of bottle ends, bottles standing on shelves.
    const rw = w * 0.55;
    g.fillStyle = '#4a3020'; g.fillRect(x + 3, y + 3, rw, h * 0.72);
    for (let yy = y + 6; yy < y + h * 0.72; yy += 6) {
      for (let k = x + 6 + ((yy / 6) % 2) * 3; k < x + rw; k += 6) ell(g, k, yy, 2.2, 2.2, r() < 0.7 ? '#1d2e1d' : '#4a1420');
    }
    for (const sy of shelves(g, x + rw + 6, y, w - rw - 9, h * 0.75, 3, '#6b4a2e')) {
      for (let k = x + rw + 9; k < x + w - 6; k += 6) {
        const c = r.pick(['#1d3a1d', '#4a1420', '#e8d6a0', '#2a2a2a']);
        g.fillStyle = c; g.fillRect(k, sy - 14, 4, 11); g.fillRect(k + 1.2, sy - 19, 1.6, 6);
        g.fillStyle = '#f2ead2'; g.fillRect(k, sy - 10, 4, 3);
      }
    }
    // A barrel and the tasting slate.
    const bx = x + w * 0.2;
    g.fillStyle = '#7a4e2c'; g.fillRect(bx - 12, y + h - 26, 24, 26);
    g.fillStyle = '#3a3a3a'; g.fillRect(bx - 12, y + h - 22, 24, 2); g.fillRect(bx - 12, y + h - 6, 24, 2);
    g.fillStyle = '#222'; g.fillRect(x + w - 34, y + h - 40, 28, 34);
    g.fillStyle = '#eee'; g.font = `7px ${SERIF}`; g.textAlign = 'center';
    g.fillText('Dégustation', x + w - 20, y + h - 30); g.fillText('samedi', x + w - 20, y + h - 21);
  },
  listings(g, x, y, w, h, r) {
    // Cards: a photo, a few lines and the price.
    for (let row = 0; row < 3; row++) {
      for (let k = x + 6; k < x + w - 32; k += 34) {
        const cy = y + 6 + row * 40;
        g.fillStyle = '#ffffff'; g.fillRect(k, cy, 30, 36);
        g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(k + 30, cy + 2, 2, 36);
        g.fillStyle = '#9cc4e4'; g.fillRect(k + 2, cy + 2, 26, 16);
        g.fillStyle = r.pick(['#e8d6b8', '#d9a68a', '#f2ede2', '#c9b89a']); g.fillRect(k + 5, cy + 7, 12 + r() * 8, 11);
        g.fillStyle = '#4a6a3a'; g.fillRect(k + 2, cy + 16, 26, 2);
        lines(g, k + 3, cy + 22, 22, 2, 3, 'rgba(0,0,0,0.5)', r);
        g.fillStyle = '#c62828'; g.fillRect(k + 3, cy + 30, 14, 3);
      }
    }
  },
  salon(g, x, y, w, h, r) {
    for (let k = x + 10; k < x + w - 26; k += 40) {
      g.fillStyle = '#c9a35a'; g.fillRect(k - 2, y + 10, 26, 46);
      const gr = g.createLinearGradient(k, y + 12, k + 22, y + 54);
      gr.addColorStop(0, '#d8e4ea'); gr.addColorStop(0.5, '#9fb2bc'); gr.addColorStop(1, '#e6eef2');
      g.fillStyle = gr; g.fillRect(k, y + 12, 22, 42);
      g.fillStyle = '#1e1e1e'; g.fillRect(k + 2, y + h - 40, 18, 16); g.fillRect(k + 8, y + h - 24, 6, 18); g.fillRect(k + 3, y + h - 8, 16, 3);
      g.fillStyle = '#f2efe8'; g.fillRect(k - 2, y + 60, 26, 3);
      for (let i = 0; i < 4; i++) { g.fillStyle = r.pick(['#e91e63', '#1f3a5f', '#f1c40f', '#ffffff']); g.fillRect(k + i * 6, y + 53, 4, 7); }
    }
    for (let i = 0; i < 14; i++) ell(g, x + w - 10 + (r() - 0.5) * 12, y + h - 20 - r() * 26, 3 + r() * 3, 2 + r() * 2, jit('#3f7a3a', r, 0.3));
  },
  grocery(g, x, y, w, h, r) {
    // Rosettes and jésus de Lyon hanging from the beam.
    g.fillStyle = '#5b3e2a'; g.fillRect(x + 4, y + 4, w - 8, 2);
    for (let k = x + 10; k < x + w - 10; k += 9) {
      g.strokeStyle = '#d8c8a8'; g.beginPath(); g.moveTo(k, y + 6); g.lineTo(k, y + 10); g.stroke();
      ell(g, k, y + 18 + r() * 4, 3, 8 + r() * 4, jit('#7a3b2a', r, 0.2));
    }
    for (const sy of shelves(g, x + 3, y + 30, w - 6, h * 0.42, 2, '#7a5a3a')) {
      for (let k = x + 7; k < x + w - 8; k += 7 + r() * 3) {
        const c = r.pick(['#c0392b', '#e6b422', '#6b8e23', '#8e44ad', '#d35400', '#efe6d6']);
        g.fillStyle = c; g.fillRect(k, sy - 9, 5, 9);
        g.fillStyle = r() < 0.5 ? '#d4af37' : '#ffffff'; g.fillRect(k, sy - 11, 5, 2);
      }
    }
    // Crates of fruit and vegetables.
    for (let k = x + 4; k < x + w - 24; k += 26) {
      const cy = y + h - 22;
      g.fillStyle = '#a87a4a'; g.fillRect(k, cy, 24, 22);
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(k, cy + 7, 24, 1); g.fillRect(k, cy + 14, 24, 1);
      const c = r.pick(['#e53935', '#43a047', '#fb8c00', '#fdd835', '#8e24aa', '#c62828']);
      for (let i = 0; i < 12; i++) ell(g, k + 3 + r() * 18, cy - 1 + r() * 4, 2.6, 2.4, jit(c, r, 0.15));
    }
  },
  bouchon(g, x, y, w, h, r) {
    // Upstairs of the curtain: the dining room, pendant lamps, framed posters.
    g.fillStyle = '#8a5a3a'; g.fillRect(x, y + h * 0.42, w, 3);
    for (let k = x + 14; k < x + w - 10; k += 30) {
      g.fillStyle = '#333'; g.fillRect(k, y, 1, 14);
      ell(g, k, y + 16, 6, 3.5, '#f3e2b3');
      g.fillStyle = r.pick(['#2b4a6b', '#7a1f2b', '#c9a35a', '#3f5a3a']); g.fillRect(k + 6, y + 24, 12, 15);
      g.fillStyle = '#d8c8a8'; g.fillRect(k + 7, y + 25, 10, 13);
    }
    // Red and white gingham café curtain on its rail.
    const cy = y + h * 0.45, ch = h * 0.42;
    g.fillStyle = '#b07a3a'; g.fillRect(x, cy - 2, w, 2);
    for (let yy = 0; yy < ch; yy += 4) {
      for (let xx = 0; xx < w; xx += 4) {
        const a = ((xx / 4) % 2) + ((yy / 4) % 2);
        g.fillStyle = a === 0 ? '#ffffff' : a === 1 ? '#e28a8a' : '#c62828';
        g.fillRect(x + xx, cy + yy, 4, 4);
      }
    }
    for (let xx = 0; xx < w; xx += 10) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + xx, cy, 3, ch); }
    // Slate menu.
    const sx = x + w - 50, sy = y + 6;
    g.fillStyle = '#7a5a3a'; g.fillRect(sx - 2, sy - 2, 44, 56);
    g.fillStyle = '#1e2422'; g.fillRect(sx, sy, 40, 52);
    g.fillStyle = '#f2f2f2'; g.textAlign = 'center';
    g.font = `bold 6px ${SERIF}`; g.fillText('Menu du jour', sx + 20, sy + 9);
    g.font = `5px ${SERIF}`;
    ['Cervelle de canut', 'Quenelle Nantua', 'Tablier de sapeur', 'Saint-Marcellin', 'Tarte praline'].forEach((t, i) => g.fillText(t, sx + 20, sy + 18 + i * 7));
  },
  cafe(g, x, y, w, h, r) {
    // Back bar: lit shelves of bottles in front of a mirror, the counter.
    const by = y + h * 0.18;
    const gr = g.createLinearGradient(x, by, x, by + h * 0.38);
    gr.addColorStop(0, '#d9c7a8'); gr.addColorStop(1, '#8a6a4a');
    g.fillStyle = gr; g.fillRect(x + 6, by, w - 12, h * 0.38);
    for (const sy of [by + 14, by + 30]) {
      g.fillStyle = '#4a3020'; g.fillRect(x + 6, sy, w - 12, 2);
      for (let k = x + 9; k < x + w - 10; k += 5) {
        g.fillStyle = r.pick(['#d4a017', '#8a1f2b', '#2f5a3a', '#e8e0d0', '#6b3a1e', '#1f3a5f']);
        g.fillRect(k, sy - 10, 3.5, 10); g.fillRect(k + 1, sy - 13, 1.5, 3);
      }
    }
    g.fillStyle = '#3a2418'; g.fillRect(x + 4, y + h * 0.62, w - 8, h * 0.38);
    g.fillStyle = '#c9a35a'; g.fillRect(x + 4, y + h * 0.62, w - 8, 3);
    // Bistro chairs and round tables in front.
    for (let k = x + 20; k < x + w - 16; k += 36) {
      g.fillStyle = '#ddd'; ell(g, k, y + h * 0.7, 10, 2.2, '#e6e1d6');
      g.fillStyle = '#333'; g.fillRect(k - 1, y + h * 0.7, 2, h * 0.3);
      g.strokeStyle = '#2a2a2a'; g.lineWidth = 1.5; g.beginPath(); g.arc(k + 14, y + h * 0.74, 5, Math.PI, 0); g.stroke();
      g.fillRect(k + 9, y + h * 0.74, 1.5, h * 0.26); g.fillRect(k + 18, y + h * 0.74, 1.5, h * 0.26);
    }
  },
  cheese(g, x, y, w, h, r) {
    for (const sy of shelves(g, x + 3, y + 4, w - 6, h * 0.55, 2, '#7a5a3a')) {
      for (let k = x + 10; k < x + w - 14; k += 20 + r() * 8) {
        const c = r.pick(['#f2d27a', '#e8b04a', '#f4ecd6', '#d9a441', '#c9b89a']);
        g.fillStyle = shadeHex('#a8742a', 1); g.fillRect(k - 9, sy - 8, 18, 8);
        ell(g, k, sy - 8, 9, 2.5, c);
        if (r() < 0.4) { g.fillStyle = '#fff6e0'; g.beginPath(); g.moveTo(k, sy - 8); g.lineTo(k + 9, sy - 9); g.lineTo(k + 7, sy - 6); g.fill(); }
      }
    }
    g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x + 2, y + h * 0.68, w - 4, h * 0.32);
    for (let k = x + 8; k < x + w - 8; k += 12) { ell(g, k, y + h * 0.78, 5, 3, r.pick(['#fff8ea', '#f2d27a', '#e6e0cc', '#c9a35a'])); g.fillStyle = '#fff'; g.fillRect(k - 4, y + h * 0.84, 8, 3); }
    g.fillStyle = '#5b3e2a'; g.fillRect(x + 2, y + h - 8, w - 4, 8);
  },
  laundry(g, x, y, w, h, r) {
    for (const row of [0, 1]) {
      for (let k = x + 6; k < x + w - 26; k += 28) {
        const my = y + h - 34 - row * 34;
        g.fillStyle = '#f4f6f8'; g.fillRect(k, my, 26, 32);
        g.fillStyle = '#d0d6dc'; g.fillRect(k, my, 26, 6);
        ell(g, k + 13, my + 19, 9, 9, '#9aa6b0'); ell(g, k + 13, my + 19, 7, 7, r() < 0.4 ? '#4a6fa5' : '#2a3440');
        ell(g, k + 11, my + 17, 2, 2, 'rgba(255,255,255,0.5)');
        g.fillStyle = '#4caf50'; g.fillRect(k + 20, my + 2, 3, 2);
      }
    }
    g.fillStyle = '#fff'; g.font = `bold 9px ${SANS}`; g.textAlign = 'left'; g.fillText('7j/7 · 7h-22h', x + 6, y + 12);
  },
  bank(g, x, y, w, h, r) {
    const gr = g.createLinearGradient(x, y, x + w, y);
    gr.addColorStop(0, '#dfe8f2'); gr.addColorStop(1, '#f4f7fa');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = '#123a6b'; g.fillRect(x + 8, y + 10, Math.min(70, w * 0.5), 46);
    g.fillStyle = '#fff'; g.font = `bold 9px ${SANS}`; g.textAlign = 'left';
    g.fillText('Votre projet', x + 12, y + 26); g.fillText('immobilier', x + 12, y + 37); g.fillText('1,9 %*', x + 12, y + 50);
    g.fillStyle = '#c9d3de'; g.fillRect(x + w * 0.5, y + h - 30, w * 0.4, 30);
    g.fillStyle = '#123a6b'; g.fillRect(x + w * 0.5, y + h - 30, w * 0.4, 3);
    ell(g, x + w * 0.85, y + h - 46, 10, 10, '#3f7a3a');
  },
  phones(g, x, y, w, h, r) {
    for (const t of [0.3, 0.7]) {
      const tx = x + w * t;
      g.fillStyle = '#ffffff'; g.fillRect(tx - 26, y + h - 24, 52, 4);
      g.fillStyle = '#d8d8d8'; g.fillRect(tx - 22, y + h - 20, 44, 20);
      for (let i = 0; i < 4; i++) { g.fillStyle = '#111'; g.fillRect(tx - 22 + i * 12, y + h - 34, 7, 12); g.fillStyle = r.pick(['#4fc3f7', '#ba68c8', '#ffb74d', '#81c784']); g.fillRect(tx - 21 + i * 12, y + h - 33, 5, 10); }
    }
    const gr = g.createLinearGradient(x, y, x, y + 60);
    gr.addColorStop(0, '#ff8a65'); gr.addColorStop(1, '#e4572e');
    g.fillStyle = gr; g.fillRect(x + w * 0.35, y + 8, w * 0.3, 52);
    g.fillStyle = '#111'; g.fillRect(x + w * 0.5 - 8, y + 14, 16, 30);
    g.fillStyle = '#fff'; fitFont(g, 'RÉPARATION 1 H', w * 0.28, `bold #px ${SANS}`, 8, 4); g.textAlign = 'center'; g.fillText('RÉPARATION 1 H', x + w * 0.5, y + 54);
  },
};

// Seated or standing customers, seen through the glass.
function person(g, x, base, r, seated = false) {
  const top = r.pick(['#1f3a5f', '#8a1f2b', '#2e2e2e', '#c9a35a', '#6b8e7a', '#e8e0d0', '#d4a5a5']);
  const hh = seated ? 34 : 56;
  g.globalAlpha = 0.92;
  g.fillStyle = top; g.fillRect(x - 6, base - hh + 10, 12, seated ? 20 : 26);
  if (!seated) { g.fillStyle = r.pick(['#1f2a3a', '#2e2e2e', '#3b4a6b']); g.fillRect(x - 5, base - hh + 36, 4, 20); g.fillRect(x + 1, base - hh + 36, 4, 20); }
  ell(g, x, base - hh + 5, 4.5, 5.5, r.pick(['#e0b89a', '#c68d6a', '#8a5a3e', '#f0d0b8']));
  g.fillStyle = r.pick(['#2a1a10', '#5a3a1e', '#c9a35a', '#111']); g.fillRect(x - 4.5, base - hh, 9, 3);
  g.globalAlpha = 1;
}

Object.assign(GOODS, {
  fastfood(g, x, y, w, h, r) {
    for (let k = x + 6; k < x + w - 40; k += 46) {
      g.fillStyle = '#1b1b1b'; g.fillRect(k, y + 6, 42, 24);
      for (let i = 0; i < 3; i++) { ell(g, k + 8 + i * 13, y + 15, 5, 3.5, r.pick(['#c8802e', '#ffc72c', '#d62300', '#7fbf3f'])); g.fillStyle = '#ffc72c'; g.fillRect(k + 3 + i * 13, y + 23, 9, 2); }
    }
    g.fillStyle = '#d62300'; g.fillRect(x + 2, y + h * 0.5, w - 4, h * 0.2);
    g.fillStyle = '#ffc72c'; g.fillRect(x + 2, y + h * 0.5, w - 4, 3);
    for (let k = x + w * 0.1; k < x + w - 14; k += Math.max(60, w * 0.3)) { g.fillStyle = '#222'; g.fillRect(k, y + h * 0.32, 13, h * 0.68); g.fillStyle = '#e8f4ff'; g.fillRect(k + 2, y + h * 0.35, 9, 15); }
    for (let k = x + 24; k < x + w - 20; k += 52) {
      g.fillStyle = '#8a5a34'; g.fillRect(k - 13, y + h * 0.8, 26, 3);
      g.fillStyle = '#555'; g.fillRect(k - 1, y + h * 0.8, 2, h * 0.2);
      if (r() < 0.7) person(g, k - 17, y + h * 0.83, r, true);
      if (r() < 0.4) person(g, k + 17, y + h * 0.83, r, true);
    }
  },
  media(g, x, y, w, h, r) {
    // TV wall, shelves of books and records, headphones on stands, shoppers.
    for (let k = x + 6; k < x + w * 0.55; k += 26) {
      for (const row of [0, 1]) {
        const gr = g.createLinearGradient(k, y + 6 + row * 18, k + 24, y + 22 + row * 18);
        gr.addColorStop(0, r.pick(['#2e86de', '#e84393', '#00b894', '#fdcb6e', '#6c5ce7'])); gr.addColorStop(1, '#111');
        g.fillStyle = '#0d0d0d'; g.fillRect(k, y + 6 + row * 18, 24, 16);
        g.fillStyle = gr; g.fillRect(k + 1, y + 7 + row * 18, 22, 14);
      }
    }
    for (const sy of shelves(g, x + w * 0.58, y + 2, w * 0.4, h * 0.6, 3, '#f2c400')) {
      for (let k = x + w * 0.6; k < x + w - 4; k += 3.4) { g.fillStyle = jit(r.pick(PALETTE), r, 0.2); g.fillRect(k, sy - 10 - r() * 5, 2.6, 15); }
    }
    for (let k = x + 14; k < x + w * 0.5; k += 22) {
      g.fillStyle = '#ddd'; g.fillRect(k, y + h * 0.6, 2, h * 0.2);
      g.strokeStyle = r.pick(['#111', '#e84393', '#ffffff', '#2e86de']); g.lineWidth = 2;
      g.beginPath(); g.arc(k + 1, y + h * 0.6, 5, Math.PI, 0); g.stroke();
    }
    g.fillStyle = '#f2c400'; g.fillRect(x + 2, y + h * 0.8, w - 4, h * 0.2);
    for (let k = x + 30; k < x + w - 10; k += 70) person(g, k + r() * 20, y + h * 0.98, r);
  },
  perfume(g, x, y, w, h, r) {
    for (let k = x; k < x + w; k += 10) { g.fillStyle = (k - x) % 20 ? '#ffffff' : '#111111'; g.fillRect(k, y, 10, h * 0.7); }
    for (const sy of shelves(g, x + 4, y + 6, w - 8, h * 0.62, 3, 'rgba(255,255,255,0.85)')) {
      for (let k = x + 8; k < x + w - 8; k += 7 + r() * 3) {
        const bh = 6 + r() * 6;
        const gr = g.createLinearGradient(k, sy - bh, k + 5, sy);
        const c = r.pick(['#f5d7a1', '#e8a0b4', '#b4d8f0', '#ffffff', '#d9b38c', '#c0392b']);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, c);
        g.fillStyle = gr; g.fillRect(k, sy - bh, 5, bh);
        g.fillStyle = r() < 0.5 ? '#c9a35a' : '#111'; g.fillRect(k + 1, sy - bh - 2, 3, 2);
      }
    }
    g.fillStyle = '#111'; g.fillRect(x + w * 0.2, y + h * 0.72, w * 0.6, h * 0.28);
    g.fillStyle = '#c62828'; g.fillRect(x + w * 0.2, y + h * 0.72, w * 0.6, 2);
    person(g, x + w * 0.15, y + h * 0.98, r); person(g, x + w * 0.85, y + h * 0.98, r);
  },
  deco(g, x, y, w, h, r) {
    // Home and decoration: a table set on a rug, lamps, vases and cushions on
    // white plinths, framed prints on the back wall.
    for (let k = x + 10; k < x + w - 30; k += 46 + r() * 20) {
      g.fillStyle = '#3a342e'; g.fillRect(k, y + 10, 26, 20);
      g.fillStyle = jit(r.pick(['#c9b89a', '#8fa3a8', '#d9a58e', '#e8e0d0', '#6d8a6a']), r, 0.1); g.fillRect(k + 2, y + 12, 22, 16);
    }
    const ry = y + h - 4;
    g.fillStyle = jit(r.pick(['#b5651d', '#7a8b6f', '#c9b89a', '#3b4a6b']), r, 0.1); g.fillRect(x + w * 0.2, ry - 4, w * 0.6, 4);
    g.fillStyle = '#6d4c41'; g.fillRect(x + w * 0.3, ry - 22, w * 0.4, 3); g.fillRect(x + w * 0.32, ry - 19, 2, 15); g.fillRect(x + w * 0.68 - 2, ry - 19, 2, 15);
    for (let k = x + w * 0.34; k < x + w * 0.66; k += 9) ell(g, k, ry - 24, 2.5, 1.2, '#f4f1ea');
    for (let k = x + 8; k < x + w - 8; k += 34 + r() * 16) {
      if (k > x + w * 0.18 && k < x + w * 0.8) continue;
      const ph = 16 + r() * 14;
      g.fillStyle = '#f2efe8'; g.fillRect(k, ry - ph, 18, ph);
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(k + 15, ry - ph, 3, ph);
      const kind = r();
      if (kind < 0.4) { g.fillStyle = jit(r.pick(['#2e5a6b', '#c9a35a', '#e8e0d0', '#8a1f2b', '#4a6b4a']), r, 0.1); g.beginPath(); g.moveTo(k + 5, ry - ph); g.quadraticCurveTo(k + 1, ry - ph - 10, k + 7, ry - ph - 18); g.lineTo(k + 11, ry - ph - 18); g.quadraticCurveTo(k + 17, ry - ph - 10, k + 13, ry - ph); g.fill(); }
      else if (kind < 0.7) { g.fillStyle = '#c9a35a'; g.fillRect(k + 8, ry - ph - 16, 2, 16); g.fillStyle = jit(r.pick(['#f4f1ea', '#e8d6be', '#2b2b2b']), r, 0.05); g.beginPath(); g.moveTo(k + 2, ry - ph - 16); g.lineTo(k + 16, ry - ph - 16); g.lineTo(k + 13, ry - ph - 26); g.lineTo(k + 5, ry - ph - 26); g.fill(); }
      else { g.fillStyle = jit(r.pick(PALETTE), r, 0.1); g.fillRect(k + 2, ry - ph - 9, 14, 9); g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(k + 2, ry - ph - 9, 14, 2); }
    }
  },
  gym(g, x, y, w, h, r) {
    const gr = g.createLinearGradient(x, y, x + w, y + h * 0.5);
    gr.addColorStop(0, '#cfd8dc'); gr.addColorStop(0.5, '#eceff1'); gr.addColorStop(1, '#b0bec5');
    g.fillStyle = gr; g.fillRect(x + 4, y + 6, w - 8, h * 0.45);
    for (let k = x + 16; k < x + w - 24; k += 40) {
      g.fillStyle = '#263238'; g.fillRect(k - 4, y + h - 10, 34, 8); g.fillRect(k + 22, y + h - 40, 6, 32); g.fillRect(k + 14, y + h - 44, 16, 6);
      g.fillStyle = '#ff5722'; g.fillRect(k + 16, y + h - 43, 8, 3);
      person(g, k + 10, y + h - 10, r);
    }
  },
  guns(g, x, y, w, h, r) {
    g.fillStyle = '#3a2a1e'; g.fillRect(x, y, w, h * 0.7);
    for (let i = 0; i < 4; i++) {
      const yy = y + 12 + i * 18;
      for (let k = x + 8; k < x + w - 60; k += 70) {
        g.fillStyle = '#151515'; g.fillRect(k, yy, 52, 3); g.fillRect(k + 34, yy, 18, 6); g.fillRect(k + 30, yy + 3, 4, 7);
        g.fillStyle = '#6b4a2e'; g.fillRect(k + 40, yy + 1, 14, 6);
      }
    }
    g.fillStyle = 'rgba(200,210,220,0.4)'; g.fillRect(x + 4, y + h * 0.74, w - 8, h * 0.26);
    for (let k = x + 12; k < x + w - 16; k += 22) { g.fillStyle = '#1a1a1a'; g.fillRect(k, y + h * 0.82, 12, 4); g.fillRect(k, y + h * 0.82, 4, 8); }
    g.fillStyle = '#b71c1c'; g.fillRect(x + 4, y + h * 0.72, w - 8, 3);
  },
});

// Brand shops (world/brands.js) dress their windows with the same painters.
export const BRAND_GOODS = {
  mcdo: 'fastfood', starbucks: 'cafe', fnac: 'media', hm: 'clothes', monoprix: 'grocery', tourisme: 'listings',
  sephora: 'perfume', orange: 'phones', courir: 'shoes', bouchon: 'bouchon', boulange: 'bread', pharmacie: 'pharma',
  tabac: 'press', fitness: 'gym', patisserie: 'bread', arsenal: 'guns', sucrerouge: 'chocolate', hopital: 'bank',
  commissariat: 'bank', entrepot: 'grocery', planque: 'cafe', immeuble: 'listings',
};
export function brandWindow(g, ex, brandId, glow, x, y, w, h, rng, scale = 2) {
  const t = { goods: BRAND_GOODS[brandId] || 'media', inside: '#efe9df' };
  g.save(); g.scale(scale, scale);
  dressWindow(g, t, x / scale, y / scale, w / scale, h / scale, rng);
  g.restore();
  ex.drawImage(g.canvas, x, y, w, h, x, y, w, h);
  ex.globalCompositeOperation = 'multiply'; ex.fillStyle = glow; ex.fillRect(x, y, w, h);
  ex.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(20,24,30,0.22)'; g.fillRect(x, y, w, h);
  g.save(); g.scale(scale, scale);
  glassOver(g, x / scale, y / scale, w / scale, h / scale, rng);
  g.restore();
}

// One shop window for the fronts built in 3D (realShops.js): the room
// behind the glass with its goods, then the street mirrored in the glass.
export function paintDisplay(g, goods, x, y, w, h, rng, scale = 2) {
  const t = TRADES.find((tr) => tr.goods === goods) || { goods: GOODS[goods] ? goods : 'clothes', inside: '#efe9df' };
  g.save(); g.scale(scale, scale);
  dressWindow(g, t, x / scale, y / scale, w / scale, h / scale, rng);
  g.fillStyle = 'rgba(20,24,30,0.16)'; g.fillRect(x / scale, y / scale, w / scale, h / scale);
  glassOver(g, x / scale, y / scale, w / scale, h / scale, rng);
  g.restore();
}

// The room behind the glass: back wall, floor, ceiling spots, then the goods
// (a door only shows the room and a few shelves).
function dressWindow(g, trade, x, y, w, h, rng, door = false) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, shadeHex(trade.inside, 1.08));
  gr.addColorStop(0.75, trade.inside);
  gr.addColorStop(1, shadeHex(trade.inside, 0.72));
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, y + h * 0.86, w, h * 0.14);
  for (let k = x + 12; k < x + w; k += 26) {
    const sg = g.createRadialGradient(k, y + 2, 0, k, y + 2, 16);
    sg.addColorStop(0, 'rgba(255,250,235,0.55)'); sg.addColorStop(1, 'rgba(255,250,235,0)');
    g.fillStyle = sg; g.fillRect(k - 16, y, 32, 18);
  }
  if (door) {
    for (const sy of shelves(g, x, y + h * 0.15, w, h * 0.6, 3, 'rgba(0,0,0,0.25)')) {
      for (let k = x + 3; k < x + w - 4; k += 5) { g.fillStyle = jit(rng.pick(PALETTE), rng, 0.2); g.globalAlpha = 0.5; g.fillRect(k, sy - 6, 3.5, 6); }
      g.globalAlpha = 1;
    }
  } else GOODS[trade.goods](g, x, y, w, h, rng);
  // Depth: the window's own reveal shades the top and sides of the room.
  const top = g.createLinearGradient(0, y, 0, y + 14);
  top.addColorStop(0, 'rgba(0,0,0,0.35)'); top.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = top; g.fillRect(x, y, w, 14);
  const side = g.createLinearGradient(x, 0, x + 8, 0);
  side.addColorStop(0, 'rgba(0,0,0,0.3)'); side.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = side; g.fillRect(x, y, 8, h);
  g.restore();
}

// Sky and street mirrored in the glass: a light band at the top, diagonal
// streaks. Painted on the colour map only (the emissive copy stays clear).
function glassOver(g, x, y, w, h, rng) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, 'rgba(210,225,240,0.42)'); sky.addColorStop(0.35, 'rgba(210,225,240,0.12)');
  sky.addColorStop(0.7, 'rgba(40,45,55,0.05)'); sky.addColorStop(1, 'rgba(40,45,55,0.18)');
  g.fillStyle = sky; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.1)';
  for (let k = x - h; k < x + w; k += 60 + rng() * 70) {
    const sw = 8 + rng() * 22;
    g.beginPath(); g.moveTo(k, y + h); g.lineTo(k + sw, y + h); g.lineTo(k + sw + h * 0.6, y); g.lineTo(k + h * 0.6, y); g.fill();
  }
  g.restore();
}

// Paint one shopfront texture. Returns the THREE textures.
// plain: only the stone (the real shops of the République and the doors of
// its buildings, at their addresses, are built in 3D in front of it, see
// realShops.js and entrances.js).
export function makeShopfront(seed, first = [], plain = false) {
  const rng = makeRng(seed);
  const W = PX * SHOP_BAYS;
  const c = canvas(W, H), e = canvas(W, H), hc = canvas(W, H), rc = canvas(W, H);
  const g = c.getContext('2d'), ex = e.getContext('2d'), hx = hc.getContext('2d'), rx = rc.getContext('2d');
  // Relief and roughness helpers.
  const relief = (x, y, w, h, v) => { hx.fillStyle = gray(v); hx.fillRect(x, y, w, h); };
  const rough = (x, y, w, h, v) => { rx.fillStyle = gray(v); rx.fillRect(x, y, w, h); };
  const frameBox = (x, y, w, h, t, col, hv = 0.68, rv = 0.5) => {
    g.fillStyle = col; g.fillRect(x, y, w, t); g.fillRect(x, y + h - t, w, t); g.fillRect(x, y, t, h); g.fillRect(x + w - t, y, t, h);
    relief(x, y, w, t, hv); relief(x, y + h - t, w, t, hv); relief(x, y, t, h, hv); relief(x + w - t, y, t, h, hv);
    rough(x, y, w, t, rv); rough(x, y + h - t, w, t, rv); rough(x, y, t, h, rv); rough(x + w - t, y, t, h, rv);
  };

  // Dressed stone behind everything: courses and staggered joints.
  g.fillStyle = plain ? '#f1ebe1' : '#e4dccd'; g.fillRect(0, 0, W, H);
  noise(g, W, H, rng, 14000, 0.05);
  hx.fillStyle = gray(0.5); hx.fillRect(0, 0, W, H);
  rx.fillStyle = gray(0.9); rx.fillRect(0, 0, W, H);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  for (let y = 26, row = 0; y < H; y += 26, row++) {
    g.fillStyle = 'rgba(110,95,75,0.28)'; g.fillRect(0, y, W, 1.5);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, y + 1.5, W, 1);
    relief(0, y, W, 1.5, 0.3);
    for (let x = (row % 2) * 40; x < W; x += 80) { g.fillStyle = 'rgba(110,95,75,0.2)'; g.fillRect(x, y - 26, 1.5, 26); relief(x, y - 26, 1.5, 26, 0.35); }
  }
  // Soot and grime at the foot of the wall.
  const foot = g.createLinearGradient(0, H - 40, 0, H);
  foot.addColorStop(0, 'rgba(60,50,40,0)'); foot.addColorStop(1, 'rgba(60,50,40,0.28)');
  g.fillStyle = foot; g.fillRect(0, H - 40, W, 40);
  g.fillStyle = '#a49c90'; g.fillRect(0, H - 12, W, 12);
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, H - 12, W, 1.5);

  // Shop order: shuffled trades, never the same one twice in a texture.
  const pool = TRADES.slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  // Trades that must appear on this texture (they dress the sidewalk too).
  for (const goods of first.slice().reverse()) { const k = pool.findIndex((t) => t.goods === goods); if (k > 0) pool.unshift(pool.splice(k, 1)[0]); }
  let b = 0, nShop = 0, nDoor = 0, nShut = 0;
  // Where each front sits along the texture (0..1), for the street dressing
  // (café terraces, market stalls) in front of the right shops.
  const layout = [];
  while (b < SHOP_BAYS) {
    const left = SHOP_BAYS - b;
    const roll = rng();
    const span = plain ? 1 : Math.min(left, roll < 0.32 ? 1 : roll < 0.82 ? 2 : 3);
    const x0 = b * PX + 9, x1 = (b + span) * PX - 9;
    const kind = rng();
    if (plain) { /* bare stone */ }
    else if (span === 1 && kind < 0.22 && nDoor < 2) { carriageDoor(g, ex, relief, rough, x0, x1, rng, b); nDoor++; layout.push({ u0: x0 / W, u1: x1 / W, kind: 'porte' }); }
    else if (kind > 0.9 && nShut === 0) { shutter(g, relief, rough, x0, x1, rng); nShut++; layout.push({ u0: x0 / W, u1: x1 / W, kind: 'rideau' }); }
    else {
      const trade = pool[nShop++ % pool.length];
      shop(g, ex, relief, rough, frameBox, trade, x0, x1, rng);
      layout.push({ u0: x0 / W, u1: x1 / W, kind: trade.goods });
    }
    // Pier furniture: house number, a drainpipe, a poster (on the slice the
    // pipes are built, downpipes.js).
    const px = (b + span) * PX;
    if (b + span < SHOP_BAYS) {
      if (rng() < 0.35 && !plain) {
        g.fillStyle = '#8f969c'; g.fillRect(px - 3, 0, 6, H - 12);
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(px - 2, 0, 1.5, H - 12);
        for (let y = 30; y < H - 12; y += 60) { g.fillStyle = '#6f767c'; g.fillRect(px - 4, y, 8, 3); }
        relief(px - 3, 0, 6, H - 12, 0.85); rough(px - 3, 0, 6, H - 12, 0.45);
      }
    }
    b += span;
  }
  const map = toTexture(c), emissive = toTexture(e);
  const normal = deriveNormalMap(hc, 3.2);
  const roughness = toTexture(rc, true, false);
  for (const t of [map, emissive, normal, roughness]) t.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissive, normal, roughness, layout };
}

function houseNumber(g, x, y, n) {
  g.fillStyle = '#1f3f8f'; g.fillRect(x, y, 16, 11);
  g.strokeStyle = '#ffffff'; g.lineWidth = 0.8; g.strokeRect(x + 1.2, y + 1.2, 13.6, 8.6);
  g.fillStyle = '#ffffff'; g.font = `bold 8px ${SANS}`; g.textAlign = 'center'; g.fillText(String(n), x + 8, y + 8.5);
}

// Porte cochère: arched stone opening, panelled double door, iron fanlight.
function carriageDoor(g, ex, relief, rough, x0, x1, rng, bay) {
  const cx = (x0 + x1) / 2, dw = Math.min(120, x1 - x0 - 20), l = cx - dw / 2, r = cx + dw / 2;
  const top = 34, spring = 70;
  // Voussoirs.
  g.fillStyle = '#d8cfbe';
  g.beginPath(); g.moveTo(l - 10, H - 12); g.lineTo(l - 10, spring); g.arc(cx, spring, dw / 2 + 10, Math.PI, 0); g.lineTo(r + 10, H - 12); g.fill();
  g.strokeStyle = 'rgba(100,85,65,0.35)'; g.lineWidth = 1;
  for (let a = Math.PI; a <= 2 * Math.PI + 0.01; a += Math.PI / 9) {
    g.beginPath(); g.moveTo(cx + Math.cos(a) * dw / 2, spring + Math.sin(a) * dw / 2); g.lineTo(cx + Math.cos(a) * (dw / 2 + 10), spring + Math.sin(a) * (dw / 2 + 10)); g.stroke();
  }
  relief(l - 10, top - 6, dw + 20, H - 12 - top + 6, 0.62);
  const col = rng.pick(['#2f3d2b', '#3b2a1e', '#5a1e22', '#1f2a3a', '#4a4a44']);
  g.fillStyle = col;
  g.beginPath(); g.moveTo(l, H - 12); g.lineTo(l, spring); g.arc(cx, spring, dw / 2, Math.PI, 0); g.lineTo(r, H - 12); g.fill();
  rough(l, top, dw, H - 12 - top, 0.5);
  relief(l, top, dw, H - 12 - top, 0.45);
  // Fanlight with radiating iron bars.
  g.fillStyle = '#2a3036';
  g.beginPath(); g.moveTo(l + 4, spring); g.arc(cx, spring, dw / 2 - 4, Math.PI, 0); g.closePath(); g.fill();
  rough(l + 4, top + 4, dw - 8, spring - top - 4, 0.1);
  g.strokeStyle = '#151515'; g.lineWidth = 1.4;
  for (let a = Math.PI; a <= 2 * Math.PI + 0.01; a += Math.PI / 8) { g.beginPath(); g.moveTo(cx, spring); g.lineTo(cx + Math.cos(a) * (dw / 2 - 4), spring + Math.sin(a) * (dw / 2 - 4)); g.stroke(); }
  g.beginPath(); g.arc(cx, spring, 10, Math.PI, 0); g.stroke();
  g.fillStyle = col; g.fillRect(l, spring - 2, dw, 5);
  // Panels and the centre joint.
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(cx - 1, spring, 2, H - 12 - spring);
  for (const side of [0, 1]) {
    const px = side ? cx + 6 : l + 6, pw = dw / 2 - 12;
    for (const [py, ph] of [[spring + 8, 44], [spring + 58, 70]]) {
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1.5; g.strokeRect(px, py, pw, ph);
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.strokeRect(px + 2, py + 2, pw - 4, ph - 4);
      relief(px, py, pw, ph, 0.55);
    }
  }
  // Knocker and handle, the wicket door's outline.
  g.fillStyle = '#c9a35a'; g.beginPath(); g.arc(cx - 8, spring + 60, 3, 0, Math.PI * 2); g.fill(); g.fillRect(cx + 4, spring + 64, 2, 8);
  // Digicode, house number and the brass name plates.
  g.fillStyle = '#9aa0a4'; g.fillRect(r + 16, 112, 14, 22); g.fillStyle = '#2a2e32'; g.fillRect(r + 18, 115, 10, 6);
  for (let i = 0; i < 6; i++) { g.fillStyle = '#d8d8d8'; g.fillRect(r + 18 + (i % 3) * 3.5, 124 + Math.floor(i / 3) * 4, 2.4, 2.4); }
  ex.fillStyle = '#7fd0ff'; ex.fillRect(r + 18, 115, 10, 6);
  houseNumber(g, l - 30, 88, 2 + bay * 2 + Math.floor(rng() * 3) * 2);
  for (let i = 0; i < 3; i++) { g.fillStyle = '#c9a35a'; g.fillRect(l - 30, 104 + i * 8, 16, 6); g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(l - 28, 106.5 + i * 8, 12, 1); }
}

// Closed shop: roller shutter, tags, a "bail à céder" sign above.
function shutter(g, relief, rough, x0, x1, rng) {
  g.fillStyle = '#3a3a3a'; g.fillRect(x0, Y_FASCIA[0], x1 - x0, Y_FASCIA[1] - Y_FASCIA[0]);
  g.fillStyle = '#ffffff'; g.fillRect(x0 + 10, 20, 70, 22);
  g.fillStyle = '#c62828'; g.font = `bold 9px ${SANS}`; g.textAlign = 'left'; g.fillText('BAIL À CÉDER', x0 + 14, 30);
  g.fillStyle = '#333'; g.font = `7px ${SANS}`; g.fillText('04 78 •• •• ••', x0 + 14, 39);
  const y0 = Y_GLASS - 4;
  const gr = g.createLinearGradient(0, y0, 0, Y_FLOOR);
  gr.addColorStop(0, '#a3a8ad'); gr.addColorStop(1, '#878c91');
  g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, Y_FLOOR - y0);
  for (let y = y0; y < Y_FLOOR; y += 5) {
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x0, y, x1 - x0, 1);
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x0, y + 1, x1 - x0, 1);
    relief(x0, y, x1 - x0, 1, 0.3); relief(x0, y + 2, x1 - x0, 2, 0.62);
  }
  rough(x0, y0, x1 - x0, Y_FLOOR - y0, 0.45);
  g.fillStyle = '#5a5e62'; g.fillRect(x0, Y_FLOOR - 6, x1 - x0, 6);
  g.fillStyle = '#c9a35a'; g.fillRect((x0 + x1) / 2 - 3, Y_FLOOR - 5, 6, 4);
  // Tags: bubble letters and a scrawl.
  const cols = ['#e91e63', '#29b6f6', '#ffeb3b', '#7cb342', '#ff7043', '#ffffff'];
  const nTags = 1 + Math.floor((x1 - x0) / 150);
  for (let t = 0; t < nTags; t++) {
    const tx = x0 + 10 + ((x1 - x0 - 90) * (t + rng() * 0.5)) / nTags, ty = y0 + 50 + rng() * 80;
    const fill = rng.pick(cols), line = rng.pick(['#111', '#1a237e', '#4a148c']);
    g.font = `bold ${18 + rng() * 10 | 0}px ${SANS}`; g.textAlign = 'left';
    const word = rng.pick(['GONE', 'KRS', 'LYON', 'OL69', 'NEKO', 'PRALI']);
    g.lineWidth = 3; g.strokeStyle = line; g.strokeText(word, tx, ty); g.fillStyle = fill; g.fillText(word, tx, ty);
  }
  // Torn posters.
  if (rng() < 0.7) {
    const px = x0 + 8 + rng() * Math.max(1, x1 - x0 - 50);
    g.fillStyle = rng.pick(['#f4e04d', '#ffffff', '#ff8a65']); g.fillRect(px, y0 + 10, 34, 46);
    g.fillStyle = '#111'; g.fillRect(px + 4, y0 + 16, 26, 6); g.fillRect(px + 4, y0 + 26, 20, 3); g.fillRect(px + 4, y0 + 32, 24, 3);
    g.fillStyle = '#a3a8ad'; g.beginPath(); g.moveTo(px + 34, y0 + 40); g.lineTo(px + 20, y0 + 56); g.lineTo(px + 34, y0 + 56); g.fill();
  }
}

// One shop across [x0, x1].
function shop(g, ex, relief, rough, frameBox, t, x0, x1, rng) {
  const w = x1 - x0;
  const applique0 = t.style === 'applique';
  const room = w - 30 - (t.cross || t.carotte ? 44 : 0);
  g.font = applique0 ? `italic bold 11px ${SERIF}` : `600 10px ${SANS}`;
  const fits = (n) => g.measureText(applique0 ? n : n.toUpperCase()).width <= room;
  let name = rng.pick(t.names);
  if (!fits(name)) name = t.names.slice().sort((a, b) => a.length - b.length)[0];
  if (!fits(name)) name = t.short;
  const lit = rng() < 0.85;
  const nightCol = t.night || '#fff0d8';
  const applique = t.style === 'applique';
  const frame = applique ? rng.pick(t.frame) : '#2a2d31';
  const doorW = 50;
  const doorSide = w < 200 ? (rng() < 0.5 ? 0 : 1) : rng() < 0.5 ? 0.5 : rng() < 0.5 ? 0 : 1;
  const inset = applique ? 16 : 6;
  const gx0 = x0 + inset, gx1 = x1 - inset;
  const dx = doorSide === 0 ? gx0 : doorSide === 1 ? gx1 - doorW : (gx0 + gx1) / 2 - doorW / 2;
  // Windows: the glazing minus the door, split by mullions.
  const panes = [], runs = [];
  const addPanes = (a, bb) => {
    if (bb - a < 20) return;
    runs.push([a, bb]);
    const n = Math.max(1, Math.round((bb - a) / 120));
    for (let i = 0; i < n; i++) panes.push([a + ((bb - a) * i) / n, a + ((bb - a) * (i + 1)) / n]);
  };
  addPanes(gx0, dx - 4); addPanes(dx + doorW + 4, gx1);
  const glassBottom = applique ? Y_SILL : Y_FLOOR - 8;

  if (applique) {
    // Painted wooden frontage proud of the stone: cornice, fascia, pilasters, base panels.
    const fr = (x, y, ww, hh, f = 1) => { g.fillStyle = shadeHex(frame, f); g.fillRect(x, y, ww, hh); };
    fr(x0 - 4, 8, w + 8, Y_FLOOR - 8);
    relief(x0 - 4, 8, w + 8, Y_FLOOR - 8, 0.7); rough(x0 - 4, 8, w + 8, Y_FLOOR - 8, 0.42);
    fr(x0 - 6, 6, w + 12, 5, 1.25); fr(x0 - 6, 11, w + 12, 2, 0.6);
    // Fascia: a sunk panel with a gilt fillet.
    fr(x0 + 6, Y_FASCIA[0] + 4, w - 12, Y_FASCIA[1] - Y_FASCIA[0] - 6, 0.82);
    relief(x0 + 6, Y_FASCIA[0] + 4, w - 12, Y_FASCIA[1] - Y_FASCIA[0] - 6, 0.55);
    g.strokeStyle = 'rgba(232,198,122,0.75)'; g.lineWidth = 1; g.strokeRect(x0 + 9, Y_FASCIA[0] + 7, w - 18, Y_FASCIA[1] - Y_FASCIA[0] - 12);
    // Pilasters with capitals.
    for (const px of [x0, x1 - 12]) {
      fr(px, Y_FASCIA[1], 12, Y_FLOOR - Y_FASCIA[1], 1.12);
      fr(px - 2, Y_FASCIA[1], 16, 5, 1.3); fr(px - 2, Y_FLOOR - 8, 16, 8, 0.9);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(px + 10, Y_FASCIA[1] + 5, 2, Y_FLOOR - Y_FASCIA[1] - 13);
      relief(px, Y_FASCIA[1], 12, Y_FLOOR - Y_FASCIA[1], 0.82);
    }
    // Base panels under the windows.
    for (const [a, bb] of panes) {
      fr(a, Y_SILL, bb - a, Y_FLOOR - Y_SILL, 0.92);
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.strokeRect(a + 5, Y_SILL + 6, bb - a - 10, Y_FLOOR - Y_SILL - 12);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.strokeRect(a + 6, Y_SILL + 7, bb - a - 12, Y_FLOOR - Y_SILL - 14);
      fr(a - 2, Y_SILL - 3, bb - a + 4, 4, 1.3);
    }
  } else {
    // Stone opening with a thin aluminium frame; fascia panel or letters on the stone.
    g.fillStyle = 'rgba(70,60,50,0.4)'; g.fillRect(x0 - 2, Y_GLASS - 6, w + 4, Y_FLOOR - Y_GLASS + 6);
    if (!t.lettersOnStone) {
      g.fillStyle = t.fascia; g.fillRect(x0, Y_FASCIA[0] + 2, w, Y_FASCIA[1] - Y_FASCIA[0] - 4);
      g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x0, Y_FASCIA[0] + 2, w, 2);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x0, Y_FASCIA[1] - 4, w, 2);
      relief(x0, Y_FASCIA[0] + 2, w, Y_FASCIA[1] - Y_FASCIA[0] - 4, 0.72); rough(x0, Y_FASCIA[0] + 2, w, Y_FASCIA[1] - Y_FASCIA[0] - 4, 0.3);
    }
  }

  // Glazing: dressed windows (one room per run of glass), the glass, mullions.
  for (const [a, bb] of runs) {
    dressWindow(g, t, a, Y_GLASS, bb - a, glassBottom - Y_GLASS, rng);
    if (lit) {
      ex.drawImage(g.canvas, a, Y_GLASS, bb - a, glassBottom - Y_GLASS, a, Y_GLASS, bb - a, glassBottom - Y_GLASS);
      ex.globalCompositeOperation = 'multiply'; ex.fillStyle = nightCol; ex.fillRect(a, Y_GLASS, bb - a, glassBottom - Y_GLASS);
      ex.globalCompositeOperation = 'source-over';
    }
    g.fillStyle = 'rgba(20,24,30,0.24)'; g.fillRect(a, Y_GLASS, bb - a, glassBottom - Y_GLASS);
    glassOver(g, a, Y_GLASS, bb - a, glassBottom - Y_GLASS, rng);
    relief(a, Y_GLASS, bb - a, glassBottom - Y_GLASS, 0.42); rough(a, Y_GLASS, bb - a, glassBottom - Y_GLASS, 0.06);
  }
  for (const [a, bb] of panes) {
    frameBox(a - 2, Y_GLASS - 2, bb - a + 4, glassBottom - Y_GLASS + 4, applique ? 4 : 3, applique ? shadeHex(frame, 1.15) : '#3a3e44');
  }
  // Door: glazed leaf, transom, push bar.
  const dTop = Y_GLASS, dBot = Y_FLOOR;
  g.fillStyle = applique ? shadeHex(frame, 1.05) : '#3a3e44'; g.fillRect(dx, dTop, doorW, dBot - dTop);
  dressWindow(g, t, dx + 5, dTop + 22, doorW - 10, (dBot - dTop) * 0.62, rng, true);
  if (lit) ex.drawImage(g.canvas, dx + 5, dTop + 22, doorW - 10, (dBot - dTop) * 0.62, dx + 5, dTop + 22, doorW - 10, (dBot - dTop) * 0.62);
  g.fillStyle = 'rgba(20,24,30,0.3)'; g.fillRect(dx + 5, dTop + 22, doorW - 10, (dBot - dTop) * 0.62);
  glassOver(g, dx + 5, dTop + 22, doorW - 10, (dBot - dTop) * 0.62, rng);
  g.fillStyle = '#20262c'; g.fillRect(dx + 5, dTop + 4, doorW - 10, 14);
  glassOver(g, dx + 5, dTop + 4, doorW - 10, 14, rng);
  rough(dx + 5, dTop + 4, doorW - 10, 14, 0.06); rough(dx + 5, dTop + 22, doorW - 10, (dBot - dTop) * 0.62, 0.06);
  relief(dx, dTop, doorW, dBot - dTop, 0.6); relief(dx + 5, dTop + 22, doorW - 10, (dBot - dTop) * 0.62, 0.42);
  g.fillStyle = '#c9c9c9'; g.fillRect(doorSide === 1 ? dx + 8 : dx + doorW - 11, dTop + 50, 3, 40);
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = `bold 6px ${SANS}`; g.textAlign = 'center';
  g.fillText(rng() < 0.5 ? 'OUVERT' : 'POUSSEZ', dx + doorW / 2, dTop + 34);
  // Opening hours and card stickers on the door glass.
  g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(dx + 8, dTop + 92, 18, 12);
  g.fillStyle = '#1f3f8f'; g.fillRect(dx + 28, dTop + 92, 12, 8);
  g.fillStyle = 'rgba(0,0,0,0.6)'; for (let i = 0; i < 3; i++) g.fillRect(dx + 10, dTop + 95 + i * 3, 14, 1);

  // Awning over the windows (some painted fronts).
  if (t.awning && rng() < 0.65) {
    const [c1, c2] = t.awning;
    const ay0 = Y_FASCIA[1] - 2, ay1 = Y_GLASS + 26;
    for (let x = x0 + 4, i = 0; x < x1 - 4; x += 12, i++) {
      const gr = g.createLinearGradient(0, ay0, 0, ay1);
      const base = i % 2 ? c1 : c2;
      gr.addColorStop(0, shadeHex(base, 0.62)); gr.addColorStop(1, shadeHex(base, 1));
      g.fillStyle = gr; g.fillRect(x, ay0, Math.min(12, x1 - 4 - x), ay1 - ay0);
    }
    // Valance with scallops and the shop name.
    g.fillStyle = c1; g.fillRect(x0 + 4, ay1, w - 8, 12);
    for (let x = x0 + 4; x < x1 - 4; x += 12) { g.beginPath(); g.arc(x + 6, ay1 + 12, 6, 0, Math.PI); g.fill(); }
    g.fillStyle = c2; fitFont(g, name.toUpperCase(), w - 30, `bold #px ${SERIF}`, 9); g.textAlign = 'center';
    g.fillText(name.toUpperCase(), (x0 + x1) / 2, ay1 + 9);
    // Its shadow on the glass.
    const sh = g.createLinearGradient(0, ay1 + 12, 0, ay1 + 50);
    sh.addColorStop(0, 'rgba(0,0,0,0.35)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh; g.fillRect(x0 + 4, ay1 + 12, w - 8, 38);
    relief(x0 + 4, ay0, w - 8, ay1 - ay0 + 12, 0.75); rough(x0 + 4, ay0, w - 8, ay1 - ay0 + 12, 0.8);
  }

  // Fascia lettering.
  const fy = (Y_FASCIA[0] + Y_FASCIA[1]) / 2 + 1;
  g.textAlign = 'center'; g.textBaseline = 'middle'; ex.textAlign = 'center'; ex.textBaseline = 'middle';
  const text = applique ? name : name.toUpperCase();
  const tpl = applique ? `italic bold #px ${SERIF}` : `600 #px ${SANS}`;
  const reserve = (t.cross || t.carotte) ? 44 : 0;
  const ty = applique && t.sub ? fy - 4 : fy;
  const size = fitFont(g, text, w - 28 - reserve, tpl, applique ? (t.sub ? 19 : 22) : 19, 9);
  const tx = (x0 + x1) / 2 - reserve / 2;
  if (applique) {
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillText(text, tx + 1, ty + 1);
    const gold = g.createLinearGradient(0, fy - size / 2, 0, fy + size / 2);
    gold.addColorStop(0, shadeHex(t.letters, 1.2)); gold.addColorStop(0.5, t.letters); gold.addColorStop(1, shadeHex(t.letters, 0.7));
    g.fillStyle = gold; g.fillText(text, tx, ty);
    if (t.sub) { g.font = `7.5px ${SERIF}`; g.fillStyle = shadeHex(t.letters, 0.95); g.fillText(t.sub, (x0 + x1) / 2, fy + 10); }
  } else {
    g.fillStyle = t.lettersOnStone ? '#1c1c1c' : t.letters;
    if (t.lettersOnStone) { g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillText(text, tx + 0.8, fy + 0.8); g.fillStyle = '#1c1c1c'; }
    g.fillText(text, tx, fy);
  }
  // Night: lit letters (backlit panels, or lamps on the painted fronts).
  if (lit) {
    ex.font = tpl.replace('#', size);
    if (applique) {
      for (let k = x0 + w / 6; k < x1; k += w / 3) {
        const lg = ex.createRadialGradient(k, Y_FASCIA[0] + 2, 0, k, Y_FASCIA[0] + 2, 46);
        lg.addColorStop(0, 'rgba(255,214,150,0.55)'); lg.addColorStop(1, 'rgba(255,214,150,0)');
        ex.fillStyle = lg; ex.fillRect(k - 46, Y_FASCIA[0], 92, Y_FASCIA[1] - Y_FASCIA[0]);
        g.fillStyle = '#222'; g.fillRect(k - 1, 2, 2, 8); ell(g, k, 11, 4, 2, '#333');
      }
      ex.fillStyle = shadeHex(t.letters, 1.1); ex.fillText(text, tx, ty);
    } else {
      ex.fillStyle = t.lettersOnStone ? '#ffe8c0' : t.letters;
      ex.fillText(text, tx, fy);
    }
  }
  g.textBaseline = 'alphabetic'; ex.textBaseline = 'alphabetic';

  // Pharmacy cross and the tobacconist's carrot, at the end of the fascia.
  const ix = x1 - 26, iy = fy;
  if (t.cross) {
    for (const [ctx2, col] of [[g, '#11a64a'], ...(lit ? [[ex, '#36ff7a']] : [])]) {
      ctx2.fillStyle = col; ctx2.fillRect(ix - 5, iy - 15, 10, 30); ctx2.fillRect(ix - 15, iy - 5, 30, 10);
    }
  }
  if (t.carotte) {
    for (const [ctx2, col] of [[g, '#d32f2f'], ...(lit ? [[ex, '#ff4a3a']] : [])]) {
      ctx2.fillStyle = col; ctx2.beginPath(); ctx2.moveTo(ix, iy - 17); ctx2.lineTo(ix + 10, iy); ctx2.lineTo(ix, iy + 17); ctx2.lineTo(ix - 10, iy); ctx2.fill();
    }
    g.fillStyle = '#fff'; g.font = `bold 6px ${SANS}`; g.textAlign = 'center'; g.fillText('TABAC', ix, iy + 2);
  }
  if (t.atm) {
    // Cash machine in the pier.
    const ax = x1 - 1;
    g.fillStyle = '#8a949c'; g.fillRect(ax - 34, 96, 26, 40);
    g.fillStyle = '#1b2a3a'; g.fillRect(ax - 30, 100, 18, 12);
    g.fillStyle = '#c9ced2'; g.fillRect(ax - 30, 116, 18, 10);
    ex.fillStyle = '#6fc3ff'; ex.fillRect(ax - 30, 100, 18, 12);
  }
}
