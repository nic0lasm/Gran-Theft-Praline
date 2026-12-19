// The wind's uniforms for the shaders that sway with it (world/trees.js):
// the way it blows (dx, dz), its speed at the crowns (m/s) and how gusty
// (σ, the turbulence intensity); the phases of its three waves of gusts (systems/wind.js).

import * as THREE from 'three';

export const WIND_FX = { uWindD: { value: new THREE.Vector4(0, 1, 0, 0) }, uWindPh: { value: new THREE.Vector3() } };
