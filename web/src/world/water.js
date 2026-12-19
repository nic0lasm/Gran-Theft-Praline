// River water: three scrolling layers of ripples flowing downstream, a
// planar mirror of the city (rendered by Graphics when the river is in
// view) mixed in by Fresnel, foam lapping at the walls and the piers, and a
// darker, greener Saône. Falls back to the sky probe on low quality.

import * as THREE from 'three';
import { WATER_Y } from './riverScene.js';
import { WIND_FX } from '../systems/windFx.js';

export const WATER_FX = {
  tWRefl: { value: null },
  uWReflMat: { value: new THREE.Matrix4() },
  uWReflOn: { value: 0 },
  uWTime: { value: 0 },
  uWChop: { value: 1 },
  uWRain: { value: 0 },
  // The wind sea (systems/waves.js): its wave trains (kx, kz, phase, share
  // of Hs), Hs on the Rhône and the Saône, the crest where white horses
  // break (σ), the ripples' strength; the boats' wakes round the camera
  // (slopes x, z and height in a map over x0, z0, 1 / span, on).
  uWW: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) },
  uWSea: { value: new THREE.Vector4(0, 0, 99, 1) },
  tWake: { value: null },
  uWakeBox: { value: new THREE.Vector4(0, 0, 0, 0) },
};

// map: the rivers' map (riverScene.js waterMap): the distance to the bank
// and the Saône's water, over a box (x0, z0, 1 / width, 1 / depth).
export function patchWaterMaterial(mat, map) {
  const own = { tWMap: { value: map.tex }, uWMapBox: { value: map.box } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, WATER_FX, WIND_FX, own);
    shader.vertexShader = 'varying vec3 vWWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vWWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `uniform sampler2D tWRefl; uniform mat4 uWReflMat; uniform float uWReflOn;
      uniform float uWTime; uniform float uWChop; uniform float uWRain; varying vec3 vWWorld;
      uniform sampler2D tWMap; uniform vec4 uWMapBox;
      uniform vec4 uWW[12]; uniform vec4 uWSea; uniform sampler2D tWake; uniform vec4 uWakeBox;
      uniform vec4 uWindD; uniform vec3 uWindPh;
      float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      ` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 wMap = texture2D(tWMap, (vWWorld.xz - uWMapBox.xy) * uWMapBox.zw);
        float wSaone = step(0.5, wMap.g);
        float wFlow = mix(1.0, 0.45, wSaone);
        float wDist = distance(cameraPosition, vWWorld);
        float wFade = 1.0 - smoothstep(40.0, 520.0, wDist);
        // Distance to the nearest wall, for the lapping foam and the
        // shallower, murkier colour along the banks.
        float wWall = wMap.r * 30.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 1.2, 0.95), (1.0 - smoothstep(0.0, 14.0, wWall)) * 0.6);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.9, 1.05, 0.82), wSaone);
        // The wind sea here (smaller under the walls), its height in σ for
        // the white horses, and the wakes' map.
        float wHs = mix(uWSea.x, uWSea.y, wSaone) * (0.55 + 0.45 * smoothstep(0.0, 18.0, wWall));
        float wEta = 0.0;
        vec2 wSl = vec2(0.0);
        vec4 wWk = vec4(0.0);
        if (uWakeBox.w > 0.5) {
          vec2 wuv = vec2((vWWorld.x - uWakeBox.x) * uWakeBox.z, 1.0 - (vWWorld.z - uWakeBox.y) * uWakeBox.z);
          float we = smoothstep(0.0, 0.08, wuv.x) * smoothstep(1.0, 0.92, wuv.x) * smoothstep(0.0, 0.08, wuv.y) * smoothstep(1.0, 0.92, wuv.y);
          wWk = texture2D(tWake, wuv) * we;
        }`)
      .replace('#include <normal_fragment_maps>', `
        vec3 wN;
        {
          vec2 p = vWWorld.xz;
          float t = uWTime * wFlow;
          vec3 n1 = texture2D(normalMap, p * 0.045 + vec2(0.0, -t * 0.035)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(normalMap, p * 0.11 + vec2(t * 0.011, -t * 0.075)).xyz * 2.0 - 1.0;
          vec3 n3 = texture2D(normalMap, p * 0.31 + vec2(-t * 0.024, -t * 0.13)).xyz * 2.0 - 1.0;
          vec3 n4 = texture2D(normalMap, p * 0.83 + vec2(t * 0.05, -t * 0.21)).xyz * 2.0 - 1.0;
          vec2 g = n1.xy * 0.55 + n2.xy * 0.45 + n3.xy * 0.35 * (0.3 + 0.7 * wFade) + n4.xy * 0.25 * wFade;
          // Rain: tiny rings everywhere on the surface.
          g += (vec2(wNoise(p * 3.1 + uWTime * 7.0), wNoise(p * 3.3 - uWTime * 6.0)) - 0.5) * uWRain * 0.9 * wFade;
          // Ripples by the wind's strength, rougher in the gusts (cat's
          // paws running downwind: the trees' gust waves).
          float wXi = p.x * uWindD.x + p.y * uWindD.y, wEt = -p.x * uWindD.y + p.y * uWindD.x;
          float wG = 0.55 * sin(0.06981 * wXi + 0.021 * wEt - uWindPh.x) + 0.3 * sin(0.16982 * wXi - 0.085 * wEt + 1.7 - uWindPh.y)
            + 0.15 * sin(0.36960 * wXi + 0.12 * wEt + 4.1 - uWindPh.z);
          g *= uWChop * uWSea.w * (1.0 + 0.45 * uWindD.w * wG * step(1.0, uWindD.z)) * (0.45 + 0.55 * wFade);
          // The wind sea's trains (faded where a pixel spans a quarter wave).
          if (wHs > 0.003) {
            vec2 fw = fwidth(p);
            float fp = max(fw.x, fw.y);
            for (int i = 0; i < 12; i++) {
              vec4 c = uWW[i];
              if (c.w <= 0.0) continue;
              float kk = length(c.xy);
              float a = c.w * wHs * smoothstep(1.6, 0.6, fp * kk);
              float th = dot(c.xy, p) - c.z;
              wEta += c.w * wHs * sin(th);
              wSl += a * cos(th) * c.xy;
            }
          }
          wSl += wWk.xy;
          g -= wSl * 1.4;
          wN = normalize(vec3(g.x, 1.0, g.y));
          normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
        }`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 V = normalize(cameraPosition - vWWorld);
          float cosT = clamp(dot(V, wN), 0.0, 1.0);
          float fr = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
          if (uWReflOn > 0.5) {
            vec4 rc = uWReflMat * vec4(vWWorld, 1.0);
            // (a wake's long swells bend the reflection of the banks across them)
            vec2 ruv = rc.xy / rc.w + wN.xz * mix(0.012, 0.045, wFade) - wWk.xy * 0.3;
            vec3 rcol = texture2D(tWRefl, ruv).rgb;
            float edge = smoothstep(0.0, 0.04, ruv.x) * smoothstep(1.0, 0.96, ruv.x) * smoothstep(0.0, 0.04, ruv.y) * smoothstep(1.0, 0.96, ruv.y);
            outgoingLight = mix(outgoingLight, rcol, clamp(fr * 1.05, 0.0, 0.94) * edge);
          }
          // Foam where the current laps the walls and the bridge piers.
          vec3 lit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.02));
          float n = wNoise(vWWorld.xz * vec2(1.6, 0.35) + vec2(0.0, -uWTime * 0.9 * wFlow)) * 0.6 + wNoise(vWWorld.xz * 4.0 - uWTime * 0.4) * 0.4;
          float foam = (1.0 - smoothstep(0.0, 0.9 + n * 0.8, wWall)) * smoothstep(0.35, 0.75, n);
          outgoingLight = mix(outgoingLight, lit * vec3(0.86, 0.9, 0.9), foam * 0.55 * wFade);
          // White horses on the wind sea's highest crests, and the broken
          // tops of steep wakes.
          float wn = wNoise(vWWorld.xz * 0.9 + uWindD.xy * uWTime * 0.6) * 0.65 + wNoise(vWWorld.xz * 3.7) * 0.35;
          float cap = wHs > 0.01 ? smoothstep(uWSea.z, uWSea.z + 0.6, wEta / (0.25 * wHs)) * smoothstep(0.3, 0.7, wn) : 0.0;
          cap += smoothstep(0.1, 0.24, wWk.z) * smoothstep(0.35, 0.65, wn);
          // Past some 7 m/s the broken crests leave streaks of foam lying
          // along the wind (windrows).
          vec2 wAl = vec2(dot(vWWorld.xz, uWindD.xy), dot(vWWorld.xz, vec2(-uWindD.y, uWindD.x)));
          float streak = smoothstep(0.74, 0.84, wNoise(vec2(wAl.x * 0.04 - uWTime * 0.3, wAl.y * 1.6)) * 0.6 + wNoise(vec2(wAl.x * 0.3, wAl.y * 2.5)) * 0.4)
            * smoothstep(0.35, 0.6, wNoise(vWWorld.xz * 0.07 + 3.1));
          cap += streak * clamp((uWSea.w - 0.95) * 1.2, 0.0, 0.3) * step(0.01, wHs);
          // (foam is white whatever the water's tint: the light's own grey)
          vec3 wFoam = vec3(dot(lit, vec3(0.3, 0.59, 0.11))) * 0.9;
          outgoingLight = mix(outgoingLight, wFoam, clamp(cap, 0.0, 1.0) * 0.85 * (0.35 + 0.65 * wFade));
        }
        #include <opaque_fragment>`);
  };
  mat.needsUpdate = true;
}

export const WATER_LEVEL = WATER_Y;
