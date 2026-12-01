// Auto quality: keeps the frame rate up on any machine, starting from the most
// beautiful setting. Same rules as the first web version (web/src/render/
// graphics.js): when frames get slow, the resolution goes down first, a step
// at a time down to 60 %; if that is not enough, the quality level goes down
// (ultra → haute → basse) and the resolution comes back to full. After 30 s
// of smooth frames, the level above is tried again (twice at most, so a
// machine at its limit does not see-saw).
//
// ?q=ultra|haute|basse fixes the level and turns this off.

const LEVELS = ['ultra', 'haute', 'basse'];
const SLOW = 1 / 50; // average frame time above which we step down
const FAST = 1 / 57; // and below which a frame counts as smooth
const MIN_SCALE = 0.6;
const CHECK = 0.5; // seconds between decisions
const RETRY_AFTER = 30; // seconds of smooth frames before trying the level above
const MAX_RETRIES = 2;

// The level a machine starts at: software rendering starts low, the rest
// starts at the top and steps down if needed.
function startLevel(renderer) {
  const gl = renderer.backend?.gl;
  if (gl) {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    if (/swiftshader|llvmpipe|software/i.test(name)) return 'basse';
  }
  return 'ultra';
}

export function createAutoQuality(gfx, { onLevel } = {}) {
  let enabled = true;
  let top = startLevel(gfx.renderer);
  let level = top;
  let scale = 1;
  let avg = 1 / 60;
  let sinceCheck = 0;
  let slowFor = 0;
  let smoothFor = 0;
  let retries = 0;
  // Wait before raising the resolution again; doubles each time a raise
  // turns out too much, so the picture does not keep resizing.
  let upWait = 5;
  let sinceUp = Infinity;

  const setLevel = (name) => {
    level = name;
    gfx.setQuality(name);
    gfx.setScale(scale);
    onLevel?.(name);
  };
  setLevel(level);

  return {
    get enabled() {
      return enabled;
    },
    get level() {
      return level;
    },
    get scale() {
      return scale;
    },
    // A level asked for by the player (or ?q=): fixed, no adaptation.
    fix(name) {
      enabled = false;
      scale = 1;
      setLevel(name);
    },
    update(dt) {
      // Hitches (tab switch, shader compile, tile parse burst) are not the
      // steady cost of a frame: leave them out.
      if (!enabled || dt > 0.25) return;
      avg += (dt - avg) * 0.08;
      sinceCheck += dt;
      if (sinceCheck < CHECK) return;
      const step = sinceCheck;
      sinceCheck = 0;
      sinceUp += step;

      if (avg > SLOW) {
        smoothFor = 0;
        slowFor += step;
        if (sinceUp < 3) upWait = Math.min(60, upWait * 2);
        sinceUp = Infinity;
        if (scale > MIN_SCALE + 1e-3) {
          scale = Math.max(MIN_SCALE, scale - 0.1);
          gfx.setScale(scale);
          slowFor = 0;
        } else if (slowFor > 2 && LEVELS.indexOf(level) < LEVELS.length - 1) {
          // Full resolution again on the level below: a sharper picture
          // with less detail beats a blurry one.
          scale = 1;
          slowFor = 0;
          setLevel(LEVELS[LEVELS.indexOf(level) + 1]);
          avg = 1 / 60;
        }
        return;
      }
      slowFor = 0;
      // A raise that held for 3 s: back to raising quickly.
      if (sinceUp > 3 && sinceUp < Infinity) {
        upWait = 5;
        sinceUp = Infinity;
      }
      if (avg < FAST) {
        smoothFor += step;
        if (scale < 1 && smoothFor > upWait) {
          scale = Math.min(1, scale + 0.1);
          gfx.setScale(scale);
          smoothFor = 0;
          sinceUp = 0;
        } else if (scale >= 1 && smoothFor > RETRY_AFTER && level !== top && retries < MAX_RETRIES) {
          retries++;
          smoothFor = 0;
          setLevel(LEVELS[LEVELS.indexOf(level) - 1]);
        }
      } else {
        smoothFor = 0;
      }
    },
  };
}
