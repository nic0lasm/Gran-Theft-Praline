// What Marcel screws on a gun at his bench (the Arsenal): a tactical
// light, a red dot sight, an extended magazine, a front grip, the
// suppressor, and a finish. Kept on the gun in its ammo record (pl.ammo[id],
// the boot, the hideout rack, a gun dropped on the ground), saved with it,
// lost with it.

import { WEAPONS } from './weapons.js';

export const MODS = {
  sup: { name: 'Silencieux', short: 'silencieux', guns: { pistol: 250, smg: 450, rifle: 600, sniper: 700 } },
  light: { name: 'Lampe tactique', short: 'lampe', guns: { pistol: 180, smg: 220, shotgun: 220, rifle: 240 },
    desc: 'L pour l’allumer. Éclaire la nuit… et vous fait repérer.' },
  sight: { name: 'Viseur point rouge', short: 'viseur', guns: { smg: 320, shotgun: 300, rifle: 380 },
    desc: 'Visée plus serrée, l’image se resserre.' },
  mag: { name: 'Chargeur grande capacité', short: 'grand chargeur', guns: { pistol: 220, smg: 400, shotgun: 380, rifle: 450, sniper: 500 } },
  grip: { name: 'Poignée avant', short: 'poignée', guns: { smg: 260, shotgun: 260, rifle: 300, sniper: 300 },
    desc: 'Moins de recul, les rafales restent groupées.' },
};
export const MOD_KEYS = ['sup', 'light', 'sight', 'mag', 'grip', 'tint'];
// Rounds in an extended magazine.
export const BIG_CLIP = { pistol: 20, smg: 50, shotgun: 8, rifle: 45, sniper: 8 };
// Finishes: [name, price, sRGB colour, roughness]. 0 is the gun as sold.
export const TINTS = [
  { name: 'Noir mat', price: 0 },
  { name: 'Acier brossé', price: 250, color: 0x8e959c, rough: 0.32 },
  { name: 'Kaki', price: 300, color: 0x55593a, rough: 0.8 },
  { name: 'Sable', price: 300, color: 0xb39a6b, rough: 0.78 },
  { name: 'Bleu nuit', price: 350, color: 0x1e2a45, rough: 0.5 },
  { name: 'Or', price: 1500, color: 0xd6a632, rough: 0.22 },
];
export const TINTABLE = new Set(['pistol', 'smg', 'shotgun', 'rifle', 'sniper']);

export const fits = (mod, id) => !!(MODS[mod] && MODS[mod].guns[id] !== undefined);
export const moddable = (id) => TINTABLE.has(id);

// A gun's magazine with its record's mods.
export function clipOf(id, rec) {
  const w = WEAPONS[id];
  return rec && rec.mag && BIG_CLIP[id] ? BIG_CLIP[id] : w.clip;
}

// The mods of a record, to carry over to another (boot, rack, ground).
export function copyMods(from, to = {}) {
  if (!from) return to;
  for (const k of MOD_KEYS) if (from[k]) to[k] = from[k];
  return to;
}

// The mesh key for the gun in hand: 'pistol' or 'pistol:LM3' (light, mag,
// finish 3). humanoid.gunGeo builds it.
const LETTER = { sup: 'S', light: 'L', sight: 'D', mag: 'M', grip: 'G' };
export function modKey(id, rec) {
  if (!rec || !TINTABLE.has(id)) return '';
  let s = '';
  for (const k of ['sup', 'light', 'sight', 'mag', 'grip']) if (rec[k] && fits(k, id)) s += LETTER[k];
  if (rec.tint) s += rec.tint;
  return s;
}

// « Gone 9 · lampe, or » for the HUD.
export function modLabel(id, rec) {
  if (!rec) return '';
  const out = [];
  for (const k of ['sup', 'light', 'sight', 'mag', 'grip']) if (rec[k] && fits(k, id)) out.push(MODS[k].short);
  if (rec.tint && TINTS[rec.tint]) out.push(TINTS[rec.tint].name.toLowerCase());
  return out.join(', ');
}
