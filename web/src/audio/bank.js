// Recorded sounds: short one-shots and loops decoded into memory, grouped
// by name. A file `step-stone-3.ogg` is variant 3 of the group
// `step-stone`; get() picks a variant at random, never the same one twice
// in a row. Long beds and music are not here: they stream (stream.js).
//
// Files live in assets/audio/sfx (Opus in Ogg, mono, see
// assets/audio/README.md for where each one comes from). They are decoded
// at 32 kHz to keep the memory low (a second of sound = 128 KB).

const URLS = import.meta.glob('../../../assets/audio/sfx/*.ogg', { query: '?url', import: 'default', eager: true });

const RATE = 32000;

export class Bank {
  constructor(ctx) {
    this.ctx = ctx;
    this.groups = new Map(); // group -> [{ url, buf }]
    this.last = new Map();
    for (const [path, url] of Object.entries(URLS)) {
      const file = path.split('/').pop().replace(/\.ogg$/, '');
      const m = file.match(/^(.*?)-(\d+)$/);
      const group = m ? m[1] : file;
      if (!this.groups.has(group)) this.groups.set(group, []);
      this.groups.get(group).push({ url, buf: null });
    }
    this.loaded = 0;
    this.total = Object.keys(URLS).length;
    this.bytes = 0;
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
    do v = ok[Math.floor(Math.random() * ok.length)]; while (v.buf === last);
    this.last.set(group, v.buf);
    return v.buf;
  }

  // Fetch and decode everything, a few at a time, groups named in `first`
  // before the others. Resolves when all are in (failures are skipped).
  async loadAll(first = []) {
    const order = [...this.groups.entries()].sort((a, b) => {
      const ia = first.findIndex((p) => a[0].startsWith(p)), ib = first.findIndex((p) => b[0].startsWith(p));
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    const jobs = [];
    for (const [, vars] of order) for (const v of vars) jobs.push(v);
    // (decoding happens off the main thread; an offline context at 32 kHz
    // gives buffers at that rate, which the live context resamples)
    const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const dec = Off ? new Off(1, 1, RATE) : this.ctx;
    let i = 0;
    const worker = async () => {
      while (i < jobs.length) {
        const v = jobs[i++];
        try {
          const ab = await (await fetch(v.url)).arrayBuffer();
          this.bytes += ab.byteLength;
          v.buf = await dec.decodeAudioData(ab);
        } catch (e) { this.failed++; /* missing or undecodable: the synth stands in */ }
        this.loaded++;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  // Decoded memory, in MB (for the F3 counter and tests).
  memory() {
    let n = 0;
    for (const g of this.groups.values()) for (const v of g) if (v.buf) n += v.buf.length * v.buf.numberOfChannels * 4;
    return n / 1048576;
  }
}
