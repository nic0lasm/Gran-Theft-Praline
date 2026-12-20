// What the Métropole's road survey (PCRS, Licence Ouverte 2.0) holds of the
// small things of the streets, one by one (tools/city/web_pcrs.py): the
// supports of the street lighting (posts and wall consoles), the bollards
// and the posts of the pedestrian barriers, the barrier sections between
// them, and the covers flush with the ground (manholes, gullies, grates,
// valve boxes, fire hydrant pits).
//
// ?sanspcrs: none of it (the game's own lamps, the ground's own manholes).

import data from './pcrsStreet.json';

export const PCRS_OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sanspcrs');

function u8(s) {
  const bin = atob(s);
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}
const u16 = (s) => { const b = u8(s); return new Uint16Array(b.buffer, 0, b.length >> 1); };

let cache = null;
export function pcrs() {
  if (PCRS_OFF || !data.lamps) return null;
  if (cache) return cache;
  const { x0, z0, step } = data;
  const pts = (s) => { const a = u16(s), out = []; for (let i = 0; i + 1 < a.length; i += 2) out.push({ x: x0 + a[i] * step, z: z0 + a[i + 1] * step }); return out; };
  const b = u16(data.barriers), barriers = [];
  for (let i = 0; i + 3 < b.length; i += 4) barriers.push({ x0: x0 + b[i] * step, z0: z0 + b[i + 1] * step, x1: x0 + b[i + 2] * step, z1: z0 + b[i + 3] * step });
  const c = u8(data.covers), dv = new DataView(c.buffer), covers = [];
  for (let o = 0; o + 7 < c.length; o += 8) {
    covers.push({ x: x0 + dv.getUint16(o, true) * step, z: z0 + dv.getUint16(o + 2, true) * step, l: c[o + 4] / 100, w: c[o + 5] / 100, h: (c[o + 6] / 255) * Math.PI, k: data.kinds[c[o + 7]] });
  }
  cache = { lamps: pts(data.lamps), posts: pts(data.posts), barriers, covers };
  return cache;
}
