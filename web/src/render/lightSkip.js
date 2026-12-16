// Lights that give nothing are not worked out. The lights of the city stay
// in the scene at all hours so that no shader is ever compiled again in
// play (night lamps, headlights, the police helicopter's spot, the torch,
// muzzle flashes, explosions, fires: some fifteen of them), but by day
// they are all at zero, and every pixel of every lit material still went
// through the full light model for each of them: the direction, the
// falloff, the cone, then the specular and diffuse terms, only to add
// zero. A light whose colour reaching this pixel is black (off, out of its
// reach or its cone, or the sun in full shadow) adds exactly nothing, so
// it is skipped: the picture stays the same to the bit, the graphics card
// does a fraction of the work. (The branch on an unlit light is the same
// for every pixel of the frame, which a GPU takes at no cost.)

import * as THREE from 'three';

const CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const GATED = 'if ( directLight.color != vec3( 0.0 ) ) ' + CALL;
const ORIGINAL = THREE.ShaderChunk.lights_fragment_begin;

// (on/off for comparisons: off brings three's own loop back; the materials
// must then be compiled again, scene.traverse(m.needsUpdate = true))
export const lightSkip = {
  on: false,
  set(on) {
    if (on && ORIGINAL.split(CALL).length < 3) { console.warn('lightSkip: three\'s light loop changed, lights not skipped'); on = false; }
    THREE.ShaderChunk.lights_fragment_begin = on ? ORIGINAL.split(CALL).join(GATED) : ORIGINAL;
    this.on = on;
  },
};
lightSkip.set(true);
