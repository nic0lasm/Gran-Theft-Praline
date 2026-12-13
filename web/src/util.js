// Small math helpers and a seeded random generator.

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const TAU = Math.PI * 2;

export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export function dampAngle(a, b, lambda, dt) {
  return a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt));
}

export function dist2(ax, az, bx, bz) {
  const dx = ax - bx, dz = az - bz;
  return dx * dx + dz * dz;
}

export function dist(ax, az, bx, bz) {
  return Math.sqrt(dist2(ax, az, bx, bz));
}

// Mulberry32: fast deterministic PRNG.
export function makeRng(seed) {
  let s = seed >>> 0;
  const rng = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (a, b) => a + (b - a) * rng();
  rng.int = (a, b) => Math.floor(a + (b - a + 1) * rng());
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  return rng;
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const rand = makeRng(Date.now() & 0xffffffff);

export function formatMoney(v) {
  return Math.floor(v).toLocaleString('fr-FR') + ' €';
}

// Binary min-heap keyed by a Float32Array of priorities.
export class MinHeap {
  constructor(capacity) {
    this.items = new Int32Array(capacity);
    this.keys = new Float32Array(capacity);
    this.size = 0;
  }
  clear() { this.size = 0; }
  push(item, key) {
    if (this.size >= this.items.length) {
      const ni = new Int32Array(this.items.length * 2); ni.set(this.items); this.items = ni;
      const nk = new Float32Array(this.keys.length * 2); nk.set(this.keys); this.keys = nk;
    }
    let i = this.size++;
    const items = this.items, keys = this.keys;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      items[i] = items[p]; keys[i] = keys[p]; i = p;
    }
    items[i] = item; keys[i] = key;
  }
  pop() {
    const items = this.items, keys = this.keys;
    const top = items[0];
    const n = --this.size;
    if (n > 0) {
      const item = items[n], key = keys[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        items[i] = items[c]; keys[i] = keys[c]; i = c;
      }
      items[i] = item; keys[i] = key;
    }
    return top;
  }
}

// Things on the map in 16 m cells, to find those near a wall or a point
// without going through the whole city: add(item, x, z), near(x0, z0, x1, z1)
// (each item once, in the order added).
export class Buckets {
  constructor(size = 16) { this.c = size; this.m = new Map(); this.n = 0; }
  key(i, j) { return i * 65536 + j; }
  add(item, x, z) {
    const k = this.key(Math.floor(x / this.c), Math.floor(z / this.c));
    if (!this.m.has(k)) this.m.set(k, []);
    this.m.get(k).push([this.n++, item]);
  }
  near(x0, z0, x1, z1) {
    const found = [];
    for (let i = Math.floor(Math.min(x0, x1) / this.c); i <= Math.floor(Math.max(x0, x1) / this.c); i++) {
      for (let j = Math.floor(Math.min(z0, z1) / this.c); j <= Math.floor(Math.max(z0, z1) / this.c); j++) {
        const l = this.m.get(this.key(i, j));
        if (l) found.push(...l);
      }
    }
    return found.sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  }
}

// A growing list of floats kept in Float32Arrays: push(...values) like an
// array, length, view() (one array of the exact size, no copy when it fits
// in one) and take() (a copy of the exact size). The values go into chunks
// that double up to GROW_CHUNK floats and are never copied while growing:
// only take() or view() joins them, once. Geometry built this way does not
// leave big arrays of doubles behind.
//
// The full-size chunks of a list that is done with (release(), after its
// take()) go to a pool the next lists fill again: while the town is built,
// the chunks of one front's geometry carry the next one's, instead of piling
// up as garbage the browser collects later (drainGrowPool() at the end of
// the load lets the pool go).
const GROW_CHUNK = 1 << 18;
const POOL_MAX = 96; // (chunks of 1 MB)
let pool = [];
export function drainGrowPool() { pool = []; }
export class Grow {
  constructor(n = 1024) { this.a = new Float32Array(n); this.n = 0; this.full = []; this.length = 0; this.own = false; }
  // (the current chunk is full: the next one, twice as big up to the cap)
  next() {
    this.full.push(this.a);
    const k = Math.min(Math.max(this.a.length * 2, 1024), GROW_CHUNK);
    this.a = k === GROW_CHUNK && pool.length ? pool.pop() : new Float32Array(k);
    this.own = true;
    this.n = 0;
  }
  // Done with: its chunks to the pool (only those next() made: nothing else
  // can still see them, take() copies), the list empty again.
  release() {
    for (const c of this.full) if (c.length === GROW_CHUNK && pool.length < POOL_MAX) pool.push(c);
    if (this.own && this.a.length === GROW_CHUNK && pool.length < POOL_MAX) pool.push(this.a);
    this.a = new Float32Array(1024); this.n = 0; this.full = []; this.length = 0; this.own = false;
  }
  // (one, two or three values at a time, the usual case, without a loop)
  push(x, y, z) {
    const k = arguments.length;
    let a = this.a, n = this.n;
    if (n + k > a.length) {
      // (filled to the brim, value by value, then on in the next chunk)
      for (let i = 0; i < k; i++) {
        if (this.n === this.a.length) this.next();
        this.a[this.n++] = arguments[i];
      }
      this.length += k;
      return this.length;
    }
    if (k === 3) { a[n] = x; a[n + 1] = y; a[n + 2] = z; n += 3; } else if (k === 2) { a[n] = x; a[n + 1] = y; n += 2; } else if (k === 1) a[n++] = x;
    else for (let i = 0; i < k; i++) a[n++] = arguments[i];
    this.n = n;
    this.length += k;
    return this.length;
  }
  // The values in one array: the chunks joined (and kept so from then on).
  view() {
    if (this.full.length) {
      const b = this.take();
      this.full.length = 0;
      this.a = b; this.own = false;
      this.n = b.length;
    }
    return this.a.subarray(0, this.n);
  }
  // The values written into dst from offset o (no array in between).
  copyTo(dst, o = 0) {
    for (const c of this.full) { dst.set(c, o); o += c.length; }
    dst.set(this.a.subarray(0, this.n), o);
    return dst;
  }
  take() {
    const b = new Float32Array(this.length);
    let o = 0;
    for (const c of this.full) { b.set(c, o); o += c.length; }
    b.set(this.a.subarray(0, this.n), o);
    return b;
  }
  [Symbol.iterator]() { return this.view()[Symbol.iterator](); }
}
