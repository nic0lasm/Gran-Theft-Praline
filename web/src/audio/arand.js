// The sound's own random numbers: variations in pitch, which take, when a
// pigeon coos… drawn here and never from Math.random, so that sound never
// changes the game's own random sequence (same simulation with or without
// it, and benches that seed Math.random compare like with like).
let s = 0x5eed1234;
export function arand() {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
