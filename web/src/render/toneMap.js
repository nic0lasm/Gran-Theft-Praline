// Tone mapping: Khronos PBR Neutral (it keeps the colours of paint, brick
// and foliage as a camera would) with a different toe. Neutral's takes the
// smallest channel off all three (x - 6.25x² below 0.08), so a dark colour
// loses its grey part and turns fully saturated (shade went navy, the night
// sky magenta, a brick street at night orange), and it crushes everything
// under 0.08 towards black. Here the toe works on the luminance, as a
// scale (a dark colour keeps its hue and saturation), and is gentler: black
// to 0.16 is mapped by 1.5625 l² + 0.5 l, which meets Neutral's l - 0.04
// with the same slope at 0.16; from 0.16 to 0.3 it blends into Neutral's
// plain offset, so mid tones and highlights map as before. Daylight scenes
// barely change; night and deep shade keep their detail and colour.

import * as THREE from 'three';

const NEUTRAL_HUE_KEEPING = /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
  const float StartCompression = 0.8 - 0.04;
  const float Desaturation = 0.15;
  color *= toneMappingExposure;
  float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 keep = color * ( l < 0.16 ? 1.5625 * l + 0.5 : ( l - 0.04 ) / max( l, 1e-6 ) );
  color = mix( keep, color - 0.04, smoothstep( 0.16, 0.3, l ) );
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < StartCompression ) return color;
  float d = 1. - StartCompression;
  float newPeak = 1. - d * d / ( peak + d - StartCompression );
  color *= newPeak / peak;
  float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
  return mix( color, vec3( newPeak ), g );
}`;

export function useNeutralToneMapping(renderer) {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  const stub = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (chunk.includes(stub)) THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(stub, NEUTRAL_HUE_KEEPING);
  renderer.toneMapping = THREE.CustomToneMapping;
}
