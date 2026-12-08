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

// A growing list of floats kept in a Float32Array: push(...values) like an
// array, length, view() (no copy) and take() (a copy of the exact size).
// Geometry built this way does not leave big arrays of doubles behind.
export class Grow {
  constructor(n = 1024) { this.a = new Float32Array(n); this.length = 0; }
  grow(k) {
    const b = new Float32Array(Math.max(this.a.length * 2, this.length + k));
    b.set(this.a.subarray(0, this.length));
    this.a = b;
  }
  // (one, two or three values at a time, the usual case, without a loop)
  push(x, y, z) {
    const k = arguments.length;
    if (this.length + k > this.a.length) this.grow(k);
    const a = this.a;
    let n = this.length;
    if (k === 3) { a[n] = x; a[n + 1] = y; a[n + 2] = z; n += 3; } else if (k === 2) { a[n] = x; a[n + 1] = y; n += 2; } else if (k === 1) a[n++] = x;
    else for (let i = 0; i < k; i++) a[n++] = arguments[i];
    this.length = n;
    return n;
  }
  view() { return this.a.subarray(0, this.length); }
  take() { return this.a.slice(0, this.length); }
  [Symbol.iterator]() { return this.view()[Symbol.iterator](); }
}
