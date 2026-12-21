// What the sky reaches: the shelter map round the camera (systems/shelter.js
// fills it), shared by the shaders of the falling rain and snow and of the
// ground.
//
// tShelter: SHELTER_N × SHELTER_N texels of SHELTER_RES metres from
// (uShBox.x, uShBox.y) on the ground, uShBox.z texels a metre, uShBox.w 1
// while it is kept up (0: nothing covered, everything open to the sky).
//   r: the top of what covers the texel (a roof, an awning, a car), in
//      tenths of a metre above the ground (0: open sky over it);
//   g: how opaque that cover is (1 a roof or a cloth, less a tree's crown);
//   b: how wet the ground is there for how wet the open street is (0-1);
//   a: how much snow lies there for how much lies in the open (0-1).
// uShCar: the vehicles moving near the camera (too quick for the map), two
// vec4 each: (x, z, forward x, forward z), (half length, half width, roof
// height, 0).

import * as THREE from 'three';

export const SHELTER_N = 320;
export const SHELTER_RES = 0.5;
export const SHELTER_CARS = 8;
// (no more slant than this for what is hidden: the street's eddies bring
// the rain and the flakes back in behind a wall)
export const SHELTER_SLANT = 0.6;

const blank = new THREE.DataTexture(new Uint8Array([0, 0, 255, 255]), 1, 1, THREE.RGBAFormat);
blank.needsUpdate = true;

export const SHELTER = {
  tShelter: { value: blank },
  uShBox: { value: new THREE.Vector4(0, 0, 1 / SHELTER_RES, 0) },
  uShCar: { value: Array.from({ length: SHELTER_CARS * 2 }, () => new THREE.Vector4()) },
};

// shOver(p, y, s): how surely what falls through p (world x, z), y metres
// above the ground, is under cover: 0 in the open, up to 1 below a roof (the
// most opaque cover found up its way). s: how far it drifts with the wind
// for each metre it falls (it came from up the wind).
export const SHELTER_GLSL = /* glsl */ `
uniform sampler2D tShelter; uniform vec4 uShBox; uniform vec4 uShCar[${SHELTER_CARS * 2}];
vec2 shCover(vec2 p) {
  vec2 g = (p - uShBox.xy) * uShBox.z;
  if (g.x < 0.0 || g.y < 0.0 || g.x >= ${SHELTER_N.toFixed(1)} || g.y >= ${SHELTER_N.toFixed(1)}) return vec2(0.0);
  vec4 t = texelFetch(tShelter, ivec2(g), 0);
  return vec2(t.r * 25.5, t.g);
}
float shOver(vec2 p, float y, vec2 s) {
  if (uShBox.w < 0.5) return 0.0;
  float ls = length(s);
  if (ls > ${SHELTER_SLANT.toFixed(2)}) { s *= ${SHELTER_SLANT.toFixed(2)} / ls; ls = ${SHELTER_SLANT.toFixed(2)}; }
  vec2 c = shCover(p);
  float o = c.x > y ? c.y : 0.0;
  if (ls > 0.02) {
    // (up the way it came, a texel sideways at a time)
    float dt = ${(SHELTER_RES * 1.2).toFixed(2)} / ls, t = dt;
    for (int k = 0; k < 16; k++) {
      if (y + t > 25.5 || o > 0.99) break;
      c = shCover(p - s * t);
      if (c.x > y + t) o = max(o, c.y);
      t += dt;
    }
  }
  for (int i = 0; i < ${SHELTER_CARS}; i++) {
    vec4 a = uShCar[i * 2], b = uShCar[i * 2 + 1];
    if (b.z <= y) continue;
    vec2 q = p - s * (b.z - y) * 0.5 - a.xy;
    if (abs(dot(q, a.zw)) < b.x && abs(q.x * a.w - q.y * a.z) < b.y) o = 1.0;
  }
  return o;
}
`;
