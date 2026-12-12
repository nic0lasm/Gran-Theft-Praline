// Recorded sounds: short one-shots and loops decoded into memory, grouped
// by name. A sound `step-stone-3` is variant 3 of the group `step-stone`;
// get() picks a variant at random, never the same one twice in a row. Long
// beds and music are not here: they stream (stream.js).
//
// All the short sounds come in one file, assets/audio/sprite/sfx.ogg (Opus,
// mono), laid end to end; sprite.json gives where each one starts and how
// long it is (tools/audio/web/sprite.py builds both from assets/audio/sfx).
// preload() fetches and decodes it as soon as the page starts, while the
// city loads: one request, one decode off the main thread, and the sounds
// are ready when the game begins. It is decoded at 32 kHz to keep the
// memory low (a second of sound = 128 KB), then cut into one buffer per
// sound.

import SPRITE from './sprite.json';
import { arand } from './arand.js';

const URL_ = new URL('../../../assets/audio/sprite/sfx.ogg', import.meta.url).href;
const RATE = 32000;

let pending = null;
let cut = null; // name -> AudioBuffer, once the sprite is cut

// Start fetching and decoding (needs no audio context nor user gesture).
// Resolves to the decoded sprite, or null when the browser can't decode it
// (the synthesised sounds stand in then).
export function preload() {
  if (pending) return pending;
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Off) return (pending = Promise.resolve(null));
  const t0 = performance.now();
  pending = fetch(URL_)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then((ab) => { preload.bytes = ab.byteLength; return new Off(1, 1, RATE).decodeAudioData(ab); })
    .then((buf) => { preload.ms = performance.now() - t0; return buf; })
    .catch(() => null);
  return pending;
}

export class Bank {
  constructor(ctx) {
    this.ctx = ctx;
    this.groups = new Map(); // group -> [{ name, buf }]
    this.last = new Map();
    for (const name of Object.keys(SPRITE)) {
      const m = name.match(/^(.*?)-(\d+)$/);
      const group = m ? m[1] : name;
      if (!this.groups.has(group)) this.groups.set(group, []);
      this.groups.get(group).push({ name, buf: null });
    }
    this.loaded = 0;
    this.total = Object.keys(SPRITE).length;
    this.failed = 0;
  }

  has(group) { const g = this.groups.get(group); return !!g && g.some((v) => v.buf); }

  // A decoded variant of the group (null while none is loaded yet).
  get(group) {
    const g = this.groups.get(group);
    if (!g) return null;
    const ok = g.filter((v) => v.buf);
    if (!ok.length) return null;
    if (ok.length === 1) return ok[0].buf;
    const last = this.last.get(group);
    let v;
    do v = ok[Math.floor(arand() * ok.length)]; while (v.buf === last);
    this.last.set(group, v.buf);
    return v.buf;
  }

  // Wait for the sprite and cut it into one buffer per sound.
  async load() {
    const vars = [...this.groups.values()].flat();
    if (!cut) {
      const all = await preload();
      if (!all) { this.failed = vars.length; return; }
      if (!cut) {
        cut = new Map();
        const src = all.getChannelData(0), sr = all.sampleRate;
        for (const name of Object.keys(SPRITE)) {
          const [start, len] = SPRITE[name];
          const a = Math.round(start * sr), n = Math.max(1, Math.min(Math.round(len * sr), src.length - a));
          const buf = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: sr });
          buf.copyToChannel(src.subarray(a, a + n), 0);
          cut.set(name, buf);
        }
        // (the whole sprite is let go: only the cut sounds stay in memory)
        pending = Promise.resolve(null);
      }
    }
    for (const v of vars) { v.buf = cut.get(v.name) || null; if (v.buf) this.loaded++; }
    this.ms = preload.ms; this.bytes = preload.bytes;
  }

  // Decoded memory, in MB (for the F3 counter and tests).
  memory() {
    let n = 0;
    for (const g of this.groups.values()) for (const v of g) if (v.buf) n += v.buf.length * v.buf.numberOfChannels * 4;
    return n / 1048576;
  }
}
