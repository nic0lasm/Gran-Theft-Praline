// The lights are sent to a shader once per render, not at every switch.
//
// Each time three switches to another shader (some two hundred times a
// frame, the same eighty shaders taken up again and again as the
// materials go by), it goes through the whole light state for it: every
// field of every light of the scene (sixteen lights at all hours, the
// night lamps, headlights and flashes kept at zero by day), each compared
// with the last value that shader received, to send nothing in the end,
// since the lights do not move during a render. Three works the light
// state out once per render (per view: positions in the camera's frame),
// before its first draw; a shader that already received this state in the
// same render holds it still (a shader's values stay with it), so going
// through it again is skipped. The first switch of each render, and any
// after a render within it (a mirror drawn from inside the main view
// works the state out for its own camera), sends it as before. The
// textures of the lights (shadow maps) are not in these fields: they are
// bound as ever.

const LIGHTS = new Set(['sunLights', 'sunLightShadows', 'directionalLights', 'directionalLightShadows', 'pointLights', 'pointLightShadows', 'spotLights', 'spotLightShadows', 'rectAreaLights', 'hemisphereLights']);

// (off for comparisons)
export const uniformSkip = { on: true, dark: true, sent: 0, skipped: 0, darkSkipped: 0, check: null, darkCheck: null }; // (darkCheck(gl, colour uniform): proofs)

// A light at zero (by day the night lamps, the headlights and flashes: all
// but the sun and the sky) gives nothing to any pixel: its colour, sent as
// black, multiplies all it would give, and lightSkip.js leaves its term out
// of the shaders altogether. Its place and direction, which follow the
// camera, were sent to every shader at every frame all the same (more than
// a thousand calls a frame by day). Once a shader holds the light as black
// (its colour's last value, kept by three for the comparison, is 0, 0, 0),
// the light is passed over in that shader as long as it stays black: what
// the shader holds of its other fields no longer counts. Lit again, it is
// sent whole, as before.
const DARKABLE = new Set(['directionalLights', 'pointLights', 'spotLights']);
function sendLit(gl, u, value, textures) {
  const seq = u.seq;
  for (let i = 0, n = seq.length; i !== n; ++i) {
    const e = seq[i], l = value[e.id], c = l.color;
    if (c.r === 0 && c.g === 0 && c.b === 0) {
      const col = e.map.color, k = col && col.cache;
      if (k && k.length === 3 && k[0] === 0 && k[1] === 0 && k[2] === 0) { uniformSkip.darkSkipped++; if (uniformSkip.darkCheck) uniformSkip.darkCheck(gl, col); continue; }
    }
    e.setValue(gl, l, textures);
  }
}

let turn = 1;
let installed = false;

function patch(U) {
  const upload = U.upload;
  U.upload = function (gl, seq, values, textures) {
    if (!uniformSkip.on) return upload.call(this, gl, seq, values, textures);
    for (let i = 0, n = seq.length; i !== n; ++i) {
      const u = seq[i], v = values[u.id];
      if (v.needsUpdate === false) continue;
      if (u.seq !== undefined && LIGHTS.has(u.id)) {
        // (the same state, in the same render, already in this shader)
        if (u._lT === turn && u._lV === v.value) {
          uniformSkip.skipped++;
          if (uniformSkip.check) uniformSkip.check(gl, u, v.value, textures); // (proofs: sent anyway, nothing must go out)
          continue;
        }
        if (uniformSkip.dark && DARKABLE.has(u.id)) sendLit(gl, u, v.value, textures); else u.setValue(gl, v.value, textures);
        u._lT = turn; u._lV = v.value;
        uniformSkip.sent++;
      } else u.setValue(gl, v.value, textures);
    }
  };
}

export function installUniformSkip(renderer) {
  const render = renderer.render;
  renderer.render = function (scene, camera) {
    turn++;
    try { return render.call(this, scene, camera); } finally {
      turn++;
      if (!installed) {
        // (three's uniform class is not exported: it is taken from the
        // first shader it built)
        const p = this.info.programs && this.info.programs[0];
        const U = p && p.getUniforms && p.getUniforms().constructor;
        if (U && typeof U.upload === 'function') { patch(U); installed = true; }
      }
    }
  };
  // (the sun's map is drawn before the light state is worked out)
  const sm = renderer.shadowMap, smRender = sm.render;
  sm.render = function (...a) { try { return smRender.apply(this, a); } finally { turn++; } };
  // (several cameras in one render: each its own state; not used here)
  const xr = renderer.xr;
  if (xr && xr.addEventListener) xr.addEventListener('sessionstart', () => { uniformSkip.on = false; });
}
