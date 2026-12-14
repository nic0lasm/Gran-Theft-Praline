// Real shop signs around Place Bellecour, drawn on canvases: fascia signs
// with simplified logos, shopfronts seen from the street, and interior decor
// (menu boards, posters, floors). Logos in the web version: Nico's decision
// of 2026-11-30, see docs/qa/brands-rule.md.

import * as THREE from 'three';
import { makeRng } from '../util.js';
import { brandWindow } from './shopfronts.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
export function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function fitText(ctx, text, maxW, font, size) {
  let s = size;
  ctx.font = font.replace('$', s);
  while (ctx.measureText(text).width > maxW && s > 10) { s -= 2; ctx.font = font.replace('$', s); }
  return s;
}

function fit(ctx, text, maxW, size) {
  let s = size;
  ctx.font = `bold ${s}px Helvetica, Arial, sans-serif`;
  while (ctx.measureText(text).width > maxW && s > 10) { s -= 2; ctx.font = `bold ${s}px Helvetica, Arial, sans-serif`; }
}

function arches(ctx, x, y, w, h, color = '#ffc72c') {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = w * 0.13; ctx.lineCap = 'butt';
  ctx.beginPath();
  const bx = x + w * 0.07, mid = x + w / 2, ex = x + w * 0.93;
  ctx.moveTo(bx, y + h);
  ctx.bezierCurveTo(bx, y - h * 0.05, mid - w * 0.02, y - h * 0.05, mid, y + h * 0.55);
  ctx.bezierCurveTo(mid + w * 0.02, y - h * 0.05, ex, y - h * 0.05, ex, y + h);
  ctx.stroke();
  ctx.restore();
}

export const BRANDS = {
  mcdo: {
    name: "McDonald's", short: 'McDo', color: '#da291c', icon: 'M', iconColor: '#ffc72c',
    sign(ctx, w, h) {
      ctx.fillStyle = '#da291c'; ctx.fillRect(0, 0, w, h);
      arches(ctx, 20, h * 0.18, h * 0.95, h * 0.66);
      ctx.fillStyle = '#fff'; fit(ctx, "McDonald's", w - h - 50, h * 0.5);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText("McDonald's", h + 40, h / 2 + 2);
    },
    window: { frame: '#27251f', glow: '#ffe7b0', accent: '#da291c' },
  },
  starbucks: {
    name: 'Starbucks Coffee', short: 'Starbucks', color: '#00704a', icon: '★', iconColor: '#fff',
    sign(ctx, w, h) {
      ctx.fillStyle = '#1e3932'; ctx.fillRect(0, 0, w, h);
      const r = h * 0.4, cx = h * 0.55, cy = h / 2;
      ctx.fillStyle = '#00704a'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = r * 0.12; ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.2 : r * 0.45;
        ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      ctx.fill();
      fit(ctx, 'STARBUCKS COFFEE', w - h - 40, h * 0.36);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('STARBUCKS COFFEE', h + 20, h / 2 + 2);
    },
    window: { frame: '#1e3932', glow: '#ffdca0', accent: '#00704a' },
  },
  fnac: {
    name: 'Fnac Bellecour', short: 'Fnac', color: '#e1a925', icon: 'f', iconColor: '#000',
    sign(ctx, w, h) {
      ctx.fillStyle = '#1a1a1a'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e1a925'; ctx.fillRect(16, 10, h - 20, h - 20);
      ctx.fillStyle = '#1a1a1a'; ctx.font = `bold ${h * 0.42}px Helvetica, Arial, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('fnac', 6 + h / 2, h / 2 + 3);
      ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
      fit(ctx, 'BELLECOUR', w - h - 40, h * 0.36);
      ctx.fillText('BELLECOUR', h + 24, h / 2 + 2);
    },
    // The big square logo on the facade.
    logo(ctx, s) {
      ctx.fillStyle = '#e1a925'; ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#1a1a1a'; ctx.font = `bold ${s * 0.42}px Helvetica, Arial, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('fnac', s / 2, s * 0.56);
    },
    window: { frame: '#1a1a1a', glow: '#f4f6ff', accent: '#e1a925' },
  },
  hm: {
    name: 'H&M', short: 'H&M', color: '#e50010', icon: 'H', iconColor: '#fff',
    sign(ctx, w, h) {
      ctx.fillStyle = '#f7f7f7'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e50010';
      ctx.font = `italic bold ${h * 0.72}px "Brush Script MT", "Segoe Script", Georgia, serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('H&M', w / 2, h / 2 + 4);
    },
    window: { frame: '#d8d8d8', glow: '#ffffff', accent: '#e50010' },
  },
  monoprix: {
    name: 'Monoprix', short: 'Monop', color: '#111111', icon: 'm', iconColor: '#e2001a',
    sign(ctx, w, h) {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#111'; fit(ctx, 'monoprix', w - 60, h * 0.6);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('monoprix', w / 2, h / 2 - 4);
      ctx.fillStyle = '#e2001a'; ctx.fillRect(w * 0.2, h - 18, w * 0.6, 6);
    },
    window: { frame: '#333', glow: '#fff4e0', accent: '#e2001a' },
  },
  tourisme: {
    name: 'Office du Tourisme', short: 'Tourisme', color: '#d6001c', icon: 'i', iconColor: '#fff',
    sign(ctx, w, h) {
      ctx.fillStyle = '#d6001c'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      fitText(ctx, 'LYON TOURISME', w - 40, 'bold $px Helvetica, Arial, sans-serif', h * 0.5);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('LYON TOURISME', w / 2, h / 2 + 2);
    },
    window: { frame: '#d6001c', glow: '#fff', accent: '#d6001c' },
  },
  sephora: {
    name: 'Sephora', short: 'Sephora', color: '#111111', icon: 'S', iconColor: '#fff',
    sign(ctx, w, h) {
      ctx.fillStyle = '#0b0b0b'; ctx.fillRect(0, 0, w, h);
      // The black and white stripes of the shops, on the edges.
      for (let x = 0; x < h * 0.9; x += h * 0.18) { ctx.fillStyle = '#fff'; ctx.fillRect(x, 0, h * 0.09, h); ctx.fillRect(w - x - h * 0.09, 0, h * 0.09, h); }
      ctx.fillStyle = '#fff'; ctx.font = `${h * 0.5}px Georgia, "Times New Roman", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const t = 'S E P H O R A';
      fitText(ctx, t, w - h * 2.2, '$px Georgia, "Times New Roman", serif', h * 0.5);
      ctx.fillText(t, w / 2, h / 2 + 3);
      // The little flame.
      ctx.beginPath(); ctx.moveTo(w / 2 - h * 1.95, h * 0.78); ctx.quadraticCurveTo(w / 2 - h * 2.15, h * 0.45, w / 2 - h * 1.9, h * 0.2); ctx.quadraticCurveTo(w / 2 - h * 1.98, h * 0.5, w / 2 - h * 1.95, h * 0.78); ctx.fill();
    },
    window: { frame: '#0b0b0b', glow: '#fff6f2', accent: '#c4002a' },
  },
  orange: {
    name: 'Boutique Orange', short: 'Orange', color: '#ff7900', icon: 'o', iconColor: '#fff',
    sign(ctx, w, h) {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
      const s = h * 0.78, x0 = 18, y0 = (h - s) / 2;
      ctx.fillStyle = '#ff7900'; ctx.fillRect(x0, y0, s, s);
      ctx.fillStyle = '#fff'; ctx.fillRect(x0 + s * 0.14, y0 + s * 0.72, s * 0.72, s * 0.12);
      ctx.fillStyle = '#fff'; fit(ctx, 'boutique orange', w - s - 70, h * 0.42);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('boutique orange', x0 + s + 30, h / 2 + 2);
    },
    window: { frame: '#1a1a1a', glow: '#ffffff', accent: '#ff7900' },
  },
  courir: {
    name: 'Courir', short: 'Courir', color: '#1d1d1b', icon: 'C', iconColor: '#e30613',
    sign(ctx, w, h) {
      ctx.fillStyle = '#f2f2f2'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1d1d1b';
      fitText(ctx, 'COURIR', w - 120, 'italic 900 $px "Arial Black", Helvetica, Arial, sans-serif', h * 0.66);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('COURIR', w / 2, h / 2 + 4);
      // Speed lines.
      ctx.fillStyle = '#e30613';
      for (let k = 0; k < 3; k++) ctx.fillRect(w / 2 - ctx.measureText('COURIR').width / 2 - 70 + k * 8, h * (0.3 + k * 0.18), 46 - k * 10, h * 0.07);
    },
    window: { frame: '#1d1d1b', glow: '#ffffff', accent: '#e30613' },
  },
  immeuble: {
    name: 'Immeuble', short: 'Immeuble', color: '#6d5a48', icon: '⌂', iconColor: '#fff',
    sign(ctx, w, h) {
      ctx.fillStyle = '#3e2f25'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e8d9b5'; fit(ctx, 'RÉSIDENCE', w - 60, h * 0.5);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('RÉSIDENCE', w / 2, h / 2);
    },
    window: { frame: '#3e2f25', glow: '#ffe2a8', accent: '#6d5a48' },
  },
  bouchon: {
    name: 'Bouchon lyonnais', short: 'Bouchon', color: '#b71c1c', icon: '♨', iconColor: '#fff',
    sign(ctx, w, h) {
      ctx.fillStyle = '#7f1010'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f5e6c8'; fit(ctx, 'BOUCHON LYONNAIS', w - 60, h * 0.45);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('BOUCHON LYONNAIS', w / 2, h / 2);
    },
    window: { frame: '#4e342e', glow: '#ffd28a', accent: '#b71c1c' },
  },
  // Neighbourhood shops (several doors each, see quartierDefs.js).
  boulange: {
    name: 'Boulangerie', short: 'Boulangerie', color: '#c8902f', icon: 'B', iconColor: '#fff', noLabel: true,
    signBg: '#5d4037', signFg: '#ffe9b8', signFont: 'italic bold 44px Georgia, serif',
    sign(ctx, w, h) {
      ctx.fillStyle = '#efe2c4'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#6d4c41'; fit(ctx, 'BOULANGERIE · PÂTISSERIE', w - 60, h * 0.42);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('BOULANGERIE · PÂTISSERIE', w / 2, h / 2);
    },
    window: { frame: '#5d4037', glow: '#ffe0a8', accent: '#c8902f' },
  },
  pharmacie: {
    name: 'Pharmacie', short: 'Pharmacie', color: '#1fa83f', icon: '+', iconColor: '#fff', noLabel: true,
    signBg: '#ffffff', signFg: '#1b7a32', signFont: 'bold 46px Helvetica, Arial, sans-serif',
    sign(ctx, w, h) {
      ctx.fillStyle = '#1b7a32'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff'; fit(ctx, 'PHARMACIE', w - 60, h * 0.55);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('PHARMACIE', w / 2, h / 2);
    },
    window: { frame: '#e8eef0', glow: '#f2fff6', accent: '#1fa83f' },
  },
  tabac: {
    name: 'Bar-tabac PMU', short: 'Bar-tabac', color: '#d32f2f', icon: 'T', iconColor: '#fff', noLabel: true,
    signBg: '#1b1b1b', signFg: '#ffd54f', signFont: 'bold 50px Georgia, serif',
    sign(ctx, w, h) {
      ctx.fillStyle = '#1b5e20'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff'; fit(ctx, 'BAR · TABAC · PRESSE · PMU', w - 60, h * 0.4);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('BAR · TABAC · PRESSE · PMU', w / 2, h / 2);
    },
    window: { frame: '#3e2723', glow: '#ffcf8a', accent: '#1b5e20' },
  },
  fitness: {
    name: 'Salle de sport', short: 'Gym', color: '#ffb300', icon: 'G', iconColor: '#111', noLabel: true,
    signBg: '#111111', signFg: '#ffc400', signFont: 'bold 52px Impact, Helvetica, sans-serif',
    sign(ctx, w, h) {
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffc400'; fit(ctx, 'FITNESS · BOXE · MUSCU', w - 60, h * 0.5);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('FITNESS · BOXE · MUSCU', w / 2, h / 2);
    },
    window: { frame: '#212121', glow: '#e6f4ff', accent: '#ffc400' },
  },
  // The real night clubs (nightlife.js): their own names on their fronts.
  club: {
    name: 'Boîte de nuit', short: 'Boîte', color: '#d500f9', icon: '♪', iconColor: '#fff', noLabel: true,
    signBg: '#0b0b0d', signFg: '#ff4fd8', signFont: 'bold 52px Impact, Helvetica, sans-serif',
    sign(ctx, w, h) {
      ctx.fillStyle = '#0b0b0d'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ff4fd8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 52px Impact, Helvetica, sans-serif';
      ctx.fillText('CLUB', w / 2, h / 2);
    },
    window: { frame: '#111111', glow: '#ff4fd8', accent: '#00e5ff' },
  },
  // The real bank branches (bankDefs.js): their own names on their fronts.
  banque: {
    name: 'Agence bancaire', short: 'Banque', color: '#1565c0', icon: '€', iconColor: '#fff', noLabel: true,
    signBg: '#0b2545', signFg: '#ffffff', signFont: 'bold 50px Helvetica, Arial, sans-serif',
    sign(ctx, w, h) {
      ctx.fillStyle = '#0b2545'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 50px Helvetica, Arial, sans-serif';
      ctx.fillText('AGENCE', w / 2, h / 2);
    },
    window: { frame: '#30343a', glow: '#eef4ff', accent: '#1565c0' },
  },
  // The real jewellers and watchmakers (jewelDefs.js): their own names on
  // their fronts.
  bijouterie: {
    name: 'Bijouterie', short: 'Bijoux', color: '#c9a227', icon: '◆', iconColor: '#fff', noLabel: true,
    signBg: '#141a26', signFg: '#d9bf78', signFont: 'italic 50px Georgia, serif',
    sign(ctx, w, h) {
      ctx.fillStyle = '#141a26'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#d9bf78'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'italic 50px Georgia, serif';
      ctx.fillText('Joaillerie', w / 2, h / 2);
    },
    window: { frame: '#1c1c22', glow: '#fff0d0', accent: '#c9a227' },
  },
  // The real clothes and shoe shops (clothesDefs.js): their own names on
  // their fronts.
  vetements: {
    name: 'Boutique de vêtements', short: 'Mode', color: '#7e57c2', icon: '♦', iconColor: '#fff', noLabel: true,
    signBg: '#1d1f22', signFg: '#f3f0ea', signFont: 'bold 50px Helvetica, Arial, sans-serif',
    sign(ctx, w, h) {
      ctx.fillStyle = '#1d1f22'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f3f0ea'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 50px Helvetica, Arial, sans-serif';
      ctx.fillText('MODE', w / 2, h / 2);
    },
    window: { frame: '#22252a', glow: '#fff6ea', accent: '#7e57c2' },
  },
  // The places of the story (see lieuxDefs.js).
  planque: {
    name: 'Planque', short: 'Planque', color: '#2e7d32', icon: '⌂', iconColor: '#fff', noLabel: true,
    sign(ctx, w, h) {
      ctx.fillStyle = '#1b1f23'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ff4fa3'; fitText(ctx, 'Praline', w - 60, 'italic bold $px Georgia, serif', h * 0.62);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Praline', w / 2, h / 2 + 2);
    },
    window: { frame: '#30353a', glow: '#ffd9a0', accent: '#2e7d32' },
  },
  comptoir: {
    name: 'Le Comptoir du Palais', short: 'Comptoir', color: '#c2185b', icon: '♦', iconColor: '#fff', noLabel: true,
    sign(ctx, w, h) {
      ctx.fillStyle = '#1d2a22'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#c9a227'; ctx.fillRect(0, h - 10, w, 4); ctx.fillRect(0, 6, w, 4);
      ctx.fillStyle = '#efe3c2'; fitText(ctx, 'Le Comptoir du Palais', w - 80, 'bold $px Georgia, serif', h * 0.5);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Le Comptoir du Palais', w / 2, h / 2 + 2);
    },
    window: { frame: '#1d2a22', glow: '#ffd9a0', accent: '#c9a227' },
  },
  arsenal: {
    name: 'L’Arsenal du Rhône', short: 'Arsenal', color: '#37474f', icon: '✚', iconColor: '#ffc107', noLabel: true,
    sign(ctx, w, h) {
      ctx.fillStyle = '#263238'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#ffc107'; ctx.lineWidth = 6; ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = '#ffc107'; fit(ctx, 'L’ARSENAL DU RHÔNE · ARMURERIE · STAND DE TIR', w - 80, h * 0.36);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('L’ARSENAL DU RHÔNE · ARMURERIE · STAND DE TIR', w / 2, h / 2 + 2);
    },
    window: { frame: '#263238', glow: '#fff4e0', accent: '#ffc107' },
  },
  // More places of the story (see lieuxVilleDefs.js).
  // The real Pralus shop of rue de Brest: its name in lettering only, no logo.
  pralus: {
    name: 'Pralus', short: 'Pralus', color: '#4e2a1a', icon: 'P', iconColor: '#f3d9b1', noLabel: true,
    sign(ctx, w, h) {
      ctx.fillStyle = '#2b1810'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f3e6cf'; fitText(ctx, 'PRALUS', w * 0.5, 'bold $px Georgia, serif', h * 0.58);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('PRALUS', w / 2, h * 0.44);
      ctx.font = `${Math.round(h * 0.15)}px Georgia, serif`;
      ctx.fillText('CHOCOLATIER · PÂTISSIER', w / 2, h * 0.82);
    },
    window: { frame: '#2b1810', glow: '#ffe6c8', accent: '#d81b60' },
  },
  hopital: {
    name: 'Hôpital Saint-Gone', short: 'Hôpital', color: '#c62828', icon: 'H', iconColor: '#fff', noLabel: true,
    sign(ctx, w, h) {
      ctx.fillStyle = '#f5f7f8'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#c62828'; ctx.fillRect(18, h * 0.2, h * 0.6, h * 0.6);
      ctx.fillStyle = '#fff'; ctx.fillRect(18 + h * 0.24, h * 0.27, h * 0.12, h * 0.46); ctx.fillRect(18 + h * 0.07, h * 0.44, h * 0.46, h * 0.12);
      ctx.fillStyle = '#c62828'; fit(ctx, 'HÔPITAL SAINT-GONE · URGENCES', w - h - 60, h * 0.4);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('HÔPITAL SAINT-GONE · URGENCES', w / 2 + h * 0.35, h / 2 + 2);
    },
    window: { frame: '#eceff1', glow: '#eef8ff', accent: '#c62828' },
  },
  commissariat: {
    name: 'Commissariat', short: 'Police', color: '#283593', icon: '★', iconColor: '#fff', noLabel: true,
    sign(ctx, w, h) {
      ctx.fillStyle = '#1a237e'; ctx.fillRect(0, 0, w, h);
      for (const [k, c] of [[0, '#0055a4'], [1, '#ffffff'], [2, '#ef4135']]) { ctx.fillStyle = c; ctx.fillRect(20 + k * 22, 20, 22, h - 40); }
      ctx.fillStyle = '#fff'; fit(ctx, 'POLICE NATIONALE · COMMISSARIAT', w - 140, h * 0.4);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('POLICE NATIONALE · COMMISSARIAT', w / 2 + 40, h / 2 + 2);
    },
    window: { frame: '#1a237e', glow: '#e8f0ff', accent: '#ffffff' },
  },
  // The old dragée maker's of rue de la Martinière, the player's business
  // once bought (systems/fabrique.js).
  fabrique: {
    name: 'Dragées Brachet', short: 'Brachet', color: '#ad1457', icon: '◉', iconColor: '#fff', noLabel: true,
    sign(ctx, w, h) {
      ctx.fillStyle = '#f1e6d2'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#7a1238'; ctx.lineWidth = 6; ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = '#7a1238'; fit(ctx, 'DRAGÉES BRACHET · DEPUIS 1932', w - 90, h * 0.4);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('DRAGÉES BRACHET · DEPUIS 1932', w / 2, h / 2 + 2);
    },
    window: { frame: '#4a1426', glow: '#ffe2c4', accent: '#ad1457' },
  },
  entrepot: {
    name: 'Entrepôt du quai', short: 'Entrepôt', color: '#5d4037', icon: '▦', iconColor: '#fbc02d', noLabel: true,
    sign(ctx, w, h) {
      ctx.fillStyle = '#3e2723'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fbc02d'; for (let x = 0; x < w; x += 40) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + 20, h); ctx.lineTo(x + 34, h - 14); ctx.lineTo(x + 14, h - 14); ctx.fill(); }
      ctx.fillStyle = '#fff'; fit(ctx, 'TRANSPORTS GONE & FILS · ENTREPÔT DU QUAI', w - 80, h * 0.36);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('TRANSPORTS GONE & FILS · ENTREPÔT DU QUAI', w / 2, h / 2 - 6);
    },
    window: { frame: '#3e2723', glow: '#fff1dc', accent: '#fbc02d' },
  },
};

export function signTexture(id, w = 1024, h = 192) {
  const c = canvas(w, h);
  BRANDS[id].sign(c.getContext('2d'), w, h);
  return tex(c);
}

// The ground floor of a brand shop seen from the street: two big windows
// with the shop lit inside, a glass door in the middle, the fascia on top.
export function shopfrontTexture(id, seed = 1) {
  const b = BRANDS[id], wc = b.window, rng = makeRng(seed);
  const W = 1024, H = 480;
  const c = canvas(W, H), e = canvas(W, H);
  const ctx = c.getContext('2d'), ex = e.getContext('2d');
  ctx.fillStyle = wc.frame; ctx.fillRect(0, 0, W, H);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  // Fascia.
  const sc = canvas(W, 110);
  b.sign(sc.getContext('2d'), W, 110);
  ctx.drawImage(sc, 0, 0);
  ex.globalAlpha = 0.8; ex.drawImage(sc, 0, 0); ex.globalAlpha = 1;
  // Windows: the shop's own room behind the glass (painters in shopfronts.js).
  const win = (x0, x1, door) => {
    brandWindow(ctx, ex, id, wc.glow, x0, 124, x1 - x0, H - 140, rng);
    ctx.strokeStyle = wc.frame; ctx.lineWidth = 8; ctx.strokeRect(x0, 124, x1 - x0, H - 140);
    if (door) { ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo((x0 + x1) / 2, 124); ctx.lineTo((x0 + x1) / 2, H - 16); ctx.stroke(); ctx.fillStyle = '#c9c9c9'; ctx.fillRect((x0 + x1) / 2 - 14, 260, 5, 80); ctx.fillRect((x0 + x1) / 2 + 9, 260, 5, 80); }
  };
  win(24, 400, false);
  win(424, 600, true);
  win(624, W - 24, false);
  // Opening hours sticker on the door.
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(530, 330, 40, 26);
  return { map: tex(c), emissive: tex(e) };
}

// ---- Interior decor ---------------------------------------------------
export function tileTexture(a = '#e8e4dc', b = '#d4cfc4', n = 8, joint = 'rgba(0,0,0,0.12)') {
  const c = canvas(512, 512), ctx = c.getContext('2d');
  const s = 512 / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { ctx.fillStyle = (i + j) % 2 ? a : b; ctx.fillRect(i * s, j * s, s, s); }
  ctx.strokeStyle = joint; ctx.lineWidth = 2;
  for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, 512); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(512, i * s); ctx.stroke(); }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function woodTexture(base = '#8a5a34') {
  const c = canvas(256, 256), ctx = c.getContext('2d'), rng = makeRng(3);
  ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + rng() * 0.1})`; ctx.fillRect(0, y, 256, 32);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, y, 256, 2);
    for (let k = 0; k < 12; k++) { ctx.fillStyle = 'rgba(60,30,10,0.15)'; ctx.fillRect(rng() * 256, y + rng() * 30, 40 + rng() * 80, 1); }
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// A lit menu board above a fast-food counter.
export function menuBoardTexture(items, bg = '#1b1b1b', fg = '#fff', accent = '#ffc72c') {
  const c = canvas(1024, 320), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 1024, 320);
  const n = items.length, w = 1024 / n;
  items.forEach(([name, price, color], i) => {
    const x = i * w;
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(x + 6, 6, w - 12, 308);
    // A drawn product: a bun, a cup or a box.
    ctx.fillStyle = color || '#c8802e';
    ctx.beginPath(); ctx.ellipse(x + w / 2, 120, w * 0.3, 55, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#5a3218'; ctx.fillRect(x + w * 0.2, 120, w * 0.6, 16);
    ctx.fillStyle = '#7fbf3f'; ctx.fillRect(x + w * 0.18, 136, w * 0.64, 8);
    ctx.fillStyle = color || '#c8802e'; ctx.fillRect(x + w * 0.2, 144, w * 0.6, 24);
    ctx.fillStyle = fg; ctx.textAlign = 'center';
    fitText(ctx, name, w - 24, 'bold $px Helvetica, Arial, sans-serif', 34);
    ctx.fillText(name, x + w / 2, 230);
    ctx.fillStyle = accent; ctx.font = 'bold 44px Helvetica, Arial, sans-serif';
    ctx.fillText(price, x + w / 2, 290);
  });
  return tex(c);
}

export function posterTexture(title, sub, bg, fg = '#fff') {
  const c = canvas(384, 512), ctx = c.getContext('2d');
  const gr = ctx.createLinearGradient(0, 0, 384, 512);
  gr.addColorStop(0, bg); gr.addColorStop(1, '#111');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, 384, 512);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.arc(192, 210, 120, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = fg; ctx.textAlign = 'center';
  fitText(ctx, title, 340, 'bold $px Helvetica, Arial, sans-serif', 56);
  ctx.fillText(title, 192, 400);
  ctx.font = '26px Helvetica, Arial, sans-serif';
  ctx.fillText(sub, 192, 450);
  return tex(c);
}

// What you see through the shop window from inside: the street, sunlit.
export function streetViewTexture(seed = 4) {
  const c = canvas(1024, 384), ctx = c.getContext('2d'), rng = makeRng(seed);
  const sky = ctx.createLinearGradient(0, 0, 0, 120);
  sky.addColorStop(0, '#9cc0e4'); sky.addColorStop(1, '#dfe9f2');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 1024, 384);
  let x = 0;
  while (x < 1024) {
    const w = 80 + rng() * 120;
    ctx.fillStyle = `hsl(${30 + rng() * 15},${30 + rng() * 20}%,${78 + rng() * 10}%)`;
    ctx.fillRect(x, 40 + rng() * 40, w, 260);
    for (let wy = 90; wy < 260; wy += 45) for (let wx = x + 12; wx < x + w - 20; wx += 32) { ctx.fillStyle = '#3d4a58'; ctx.fillRect(wx, wy, 14, 26); }
    x += w;
  }
  ctx.fillStyle = '#b8b2a6'; ctx.fillRect(0, 290, 1024, 30);
  ctx.fillStyle = '#4a4c50'; ctx.fillRect(0, 320, 1024, 64);
  ctx.fillStyle = '#e8e8e0';
  for (let k = 0; k < 1024; k += 80) ctx.fillRect(k, 350, 40, 5);
  return tex(c);
}
