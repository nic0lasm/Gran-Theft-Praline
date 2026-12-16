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
export const uniformSkip = { on: true, sent: 0, skipped: 0, check: null };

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
        u.setValue(gl, v.value, textures);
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
