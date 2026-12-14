// No black frame from a single pixel. The scene is drawn in half floats,
// whose largest value is 65504: past it a colour turns into infinity, and
// infinity minus infinity (or times zero) into NaN. The sun glancing off a
// car's clear coat, a window or chrome at a grazing angle gives highlights
// of that order (the GGX peak of a smooth surface), and
// the bloom then blurs that one pixel over a large part of the screen: the
// grade's sums turn it into NaN, and the whole frame came out black, for as
// long as the glint lasted.
//
// So every material's light is kept finite where it is written (three's
// opaque_fragment chunk, shared by all the built-in materials and those the
// game patches), far above anything the eye or the bloom can tell apart,
// and the post passes that spread a pixel over its neighbours (the bloom,
// the motion blur, the air, the metering, the grade) make what they read
// safe again: NaN to black, infinity to the cap.

import * as THREE from 'three';

// (twice the cap, the bloom added over the frame, still fits a half float)
export const HDR_CAP = 16384;

const CAP = HDR_CAP.toFixed(1);

// A channel made safe: NaN → 0, past the cap (infinity too) → the cap,
// below zero → 0. Written with comparisons, which are false for NaN, so no
// compiler folds it away as it may an isnan().
export const HDR_SAFE_GLSL = /* glsl */`
float hdrSafe1(float x) { return x < ${CAP} ? max(x, 0.0) : (x >= ${CAP} ? ${CAP} : 0.0); }
vec3 hdrSafe(vec3 c) { return vec3(hdrSafe1(c.r), hdrSafe1(c.g), hdrSafe1(c.b)); }
`;

// Inside a material's main(), where no function can be declared (a
// material's light may go below zero on purpose: kept, within the cap).
const SAFE_MACRO = `#ifndef HDR_SAFE1
#define HDR_SAFE1(x) ((x) < ${CAP} ? max((x), -${CAP}) : ((x) >= ${CAP} ? ${CAP} : 0.0))
#endif
outgoingLight = vec3(HDR_SAFE1(outgoingLight.r), HDR_SAFE1(outgoingLight.g), HDR_SAFE1(outgoingLight.b));
`;

const chunk = THREE.ShaderChunk.opaque_fragment;
if (!chunk.includes('HDR_SAFE1')) THREE.ShaderChunk.opaque_fragment = SAFE_MACRO + chunk;

// The bloom's bright pass (UnrealBloomPass): what it lets through is what
// gets blurred over the screen. A glint of the sun is kept to a halo: past
// BLOOM_MAX (far above the lamps' glass, the signs and the sun's disc) its
// light is scaled down, else a few hundred pixels at the cap would wash
// the whole frame white instead of black.
export const BLOOM_MAX = 64;
export function guardBloom(bloom) {
  const m = bloom.materialHighPassFilter;
  if (!m || m.fragmentShader.includes('hdrSafe')) return;
  const read = 'vec4 texel = texture2D( tDiffuse, vUv );';
  if (!m.fragmentShader.includes(read)) { console.warn('hdrGuard: bloom shader changed, not guarded'); return; }
  m.fragmentShader = HDR_SAFE_GLSL + m.fragmentShader.replace(read, read + `
			texel.rgb = hdrSafe( texel.rgb );
			float hdrL = dot( texel.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
			if ( hdrL > ${BLOOM_MAX.toFixed(1)} ) texel.rgb *= ${BLOOM_MAX.toFixed(1)} / hdrL;`);
  m.needsUpdate = true;
}
