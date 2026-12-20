// Snow lying on what stands in the street (systems/snow.js drives it): the
// roofs and ledges of the photographed blocks, the kerb tops, the limbs and
// twigs of the trees, the bodywork of the cars. A shader patch laid over a
// material's own (fadeNear, hautMaterial, the wind's bend…): the faces
// turned up to the sky take the snow, whiter the flatter they are, patchy
// where it is thin; walls, windows and the undersides stay as they were.

export const SNOW_FX = {
  // Centimetres lying on the roofs (cold slates and tiles over heated
  // rooms: a little less than on the lawns), on the kerbs and ledges of
  // the street, and how much of the trees' twigs and limbs hold it (0-1).
  uSnowRoof: { value: 0 },
  uSnowLedge: { value: 0 },
  uSnowTree: { value: 0 },
};

// The snow's colour (linear, a little blue in the shade of a grey sky) and
// the GLSL that lays it: cover from the depth d (cm), the world normal n,
// the world point w; mixes diffuseColor and the roughness.
export const SNOW_GLSL = /* glsl */ `
float snHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float snNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(snHash(i), snHash(i + vec2(1.0, 0.0)), f.x), mix(snHash(i + vec2(0.0, 1.0)), snHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// How much of a face turned to n at w a layer of d cm hides (0-1): all of
// a flat one, less of a slope (it slides off past ~50°), none of a wall;
// a thin layer lies in patches.
float snCover(float d, vec3 n, vec3 w) {
  if (d <= 0.0) return 0.0;
  float up = smoothstep(0.45, 0.85, n.y);
  float nz = snNoise(w.xz * 1.3 + w.y * 0.7) * 0.6 + snNoise(w.xz * 5.1 - w.y * 2.3) * 0.4;
  return up * smoothstep(0.0, 0.7, d * (0.5 + nz) * up - 0.12);
}
const vec3 SN_COL = vec3(0.78, 0.8, 0.84);
`;

// Lays SNOW_GLSL on a lit material (Standard or Physical): amount is the
// GLSL expression of the depth in cm (uniforms of SNOW_FX, or something of
// the material's own), read only #ifdef guard when one is given; key names
// the patch for three's program cache; local: the patches follow the
// object (a car), not the world. Under the snow a clear coat goes.
export function snowOn(mat, amount, key, guard = null, local = false) {
  const own = (k) => Object.prototype.hasOwnProperty.call(mat, k);
  // (a material that was plain before stays one the batcher may draw: the
  // patch reads nothing a batch lacks; render/batcher.js plain())
  if (!own('onBeforeCompile') && !own('customProgramCacheKey')) mat.userData.batchPatch = true;
  const prev = mat.onBeforeCompile, prevSrc = prev ? prev.toString() : '';
  const prevKey = own('customProgramCacheKey') ? mat.customProgramCacheKey : null;
  const depth = guard ? `#ifdef ${guard}\n float snD = ${amount};\n#else\n float snD = 0.0;\n#endif` : `float snD = ${amount};`;
  mat.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.uniforms.uSnowRoof = SNOW_FX.uSnowRoof;
    shader.uniforms.uSnowLedge = SNOW_FX.uSnowLedge;
    shader.uniforms.uSnowTree = SNOW_FX.uSnowTree;
    if (!shader.vertexShader.includes('vSnW')) {
      shader.vertexShader = 'varying vec3 vSnW;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vSnW = ${local ? 'position' : '(transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz))'};`);
    }
    shader.fragmentShader = 'uniform float uSnowRoof;\nuniform float uSnowLedge;\nuniform float uSnowTree;\nvarying vec3 vSnW;\n' + SNOW_GLSL + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `float snC = 0.0;
      {
        ${depth}
        if (snD > 0.0) {
          vec3 snN = inverseTransformDirection(normal, viewMatrix);
          snC = snCover(snD, snN, vSnW);
          diffuseColor.rgb = mix(diffuseColor.rgb, SN_COL, snC);
          roughnessFactor = mix(roughnessFactor, 0.8, snC);
          metalnessFactor *= 1.0 - snC;
        }
      }
      #include <emissivemap_fragment>`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        material.clearcoat *= 1.0 - snC;
      #endif`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : prevSrc) + '|snow-' + key; };
  mat.needsUpdate = true;
  return mat;
}

// Nothing lit to lay it on (an unlit material): left as it is.
export const canSnow = (m) => m && (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) && !m.transparent;
