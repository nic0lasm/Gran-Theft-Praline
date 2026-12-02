// Rooms behind the windows of the upper floors ("interior mapping"): each
// bay of a facade hides a room 3.3 m wide, 3.2 m high and about 4 m deep.
// The view ray is traced into that box in the fragment shader, so walls,
// floor, ceiling and a piece of furniture shift with parallax as the camera
// moves, without a single extra triangle.
//
// The facade painter (facades.js) writes how much of the room shows through
// each pixel into the red channel of the roughness map (three.js reads
// roughness from green): 1 for bare glass, a little behind net curtains,
// 0 on frames, drapes, blinds and shutters.

const BAY = 3.3, FLOOR = 3.2;

// uRoomLit: share of the painted lights still on (it falls through the
// night, see World.update); uRoomTime: seconds, for the televisions.
export const ROOM_FX = { uRoomDay: { value: 1 }, uRoomLit: { value: 1 }, uRoomTime: { value: 0 } };

export function applyWindowRooms(material, bays, floors) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.uRoomDay = ROOM_FX.uRoomDay;
    shader.uniforms.uRoomLit = ROOM_FX.uRoomLit;
    shader.uniforms.uRoomTime = ROOM_FX.uRoomTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoomPos;\nvarying vec3 vRoomNor;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vRoomPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRoomNor = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRoomPos;
        varying vec3 vRoomNor;
        uniform float uRoomDay;
        uniform float uRoomLit;
        uniform float uRoomTime;
        float roomHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec3 roomPick(float h, vec3 a, vec3 b, vec3 c, vec3 d) {
          return h < 0.25 ? a : h < 0.5 ? b : h < 0.75 ? c : d;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        // Who is still up: the lit rooms of the painting go dark one by one
        // as the night goes on, and each lamp has its own colour (warm bulbs,
        // white LEDs, a few blue flickering televisions).
        vec2 lc = floor(vMapUv * vec2(${bays.toFixed(1)}, ${floors.toFixed(1)})) + floor(vRoomPos.xz / 97.0) * 13.0 + normalize(vRoomNor).xz * 7.0;
        float lk = roomHash(lc + 29.3);
        float li = roomHash(lc + 41.9);
        vec3 lamp = (lk < 0.45 ? vec3(1.0) : lk < 0.7 ? vec3(0.7, 0.9, 1.45) : lk < 0.88 ? vec3(1.15, 0.84, 0.52) : vec3(0.9, 1.0, 1.15))
          * (0.16 + 1.05 * li * li); // a ceiling light, or a lamp at the back of the room
        if (roomHash(lc + 37.1) < 0.09) lamp = vec3(0.6, 0.8, 1.4) * (0.72 + 0.28 * sin(uRoomTime * 9.0 + lk * 40.0) * sin(uRoomTime * 3.1 + lk * 17.0));
        totalEmissiveRadiance *= step(roomHash(lc + 21.7), uRoomLit) * lamp;
      }
      {
        float gm = texture2D(roughnessMap, vRoughnessMapUv).r;
        if (gm > 0.02) {
          vec3 N = normalize(vRoomNor);
          vec3 Tn = normalize(vec3(N.z, 0.0, -N.x) + vec3(1e-5, 0.0, 0.0));
          vec3 V = normalize(vRoomPos - cameraPosition);
          vec3 r = vec3(dot(V, Tn), V.y, -dot(V, N));
          r.z = max(r.z, 0.03);
          if (abs(r.x) < 1e-4) r.x = 1e-4;
          if (abs(r.y) < 1e-4) r.y = 1e-4;
          vec2 cu = vMapUv * vec2(${bays.toFixed(1)}, ${floors.toFixed(1)});
          vec2 cell = floor(cu);
          vec3 S = vec3(${BAY}, ${FLOOR}, 4.2);
          vec3 p = vec3(fract(cu) * S.xy, 0.0);
          // Exit point of the ray from the room box.
          vec3 far = vec3(r.x > 0.0 ? S.x : 0.0, r.y > 0.0 ? S.y : 0.0, S.z);
          vec3 tt = (far - p) / r;
          float t = min(min(tt.x, tt.y), tt.z);
          vec3 h = p + r * t;
          vec2 key = cell + floor(vRoomPos.xz / 97.0) * 13.0 + N.xz * 7.0;
          float s1 = roomHash(key), s2 = roomHash(key + 3.1), s3 = roomHash(key + 7.7), s4 = roomHash(key + 11.3);
          vec3 wall = roomPick(s1, vec3(0.62, 0.58, 0.52), vec3(0.55, 0.6, 0.62), vec3(0.66, 0.56, 0.44), vec3(0.5, 0.55, 0.46));
          vec3 floorCol = roomPick(s2, vec3(0.32, 0.19, 0.1), vec3(0.42, 0.28, 0.16), vec3(0.24, 0.15, 0.09), vec3(0.5, 0.48, 0.44));
          vec3 col;
          if (t == tt.z) {
            col = wall;
            // A door, a painting or a bookcase on the back wall.
            vec2 q = h.xy;
            float dx = 0.35 + s3 * (S.x - 1.4);
            if (s4 < 0.3 && q.x > dx && q.x < dx + 0.9 && q.y < 2.1) col = vec3(0.55, 0.45, 0.34) * (q.y > 2.02 ? 0.6 : 1.0);
            else if (s4 < 0.65 && abs(q.x - S.x * 0.5) < 0.45 && abs(q.y - 1.65) < 0.32) col = roomPick(s3, vec3(0.6, 0.35, 0.2), vec3(0.2, 0.3, 0.45), vec3(0.75, 0.68, 0.5), vec3(0.3, 0.42, 0.3)) * (abs(q.x - S.x * 0.5) > 0.41 || abs(q.y - 1.65) > 0.28 ? 0.35 : 1.0);
            else if (s4 >= 0.65 && q.x > dx && q.x < dx + 1.2 && q.y < 2.2) {
              float sh = fract(q.y / 0.37);
              col = sh < 0.1 ? vec3(0.3, 0.2, 0.12) : vec3(0.25 + 0.4 * roomHash(floor(vec2(q.x * 14.0, q.y / 0.37))), 0.2 + 0.25 * roomHash(floor(vec2(q.x * 13.0, q.y))), 0.18) ;
            }
          } else if (t == tt.y) {
            if (r.y < 0.0) {
              // Parquet in staggered boards, or tiles.
              float board = floor(h.x / 0.14);
              float lenOff = fract(h.z / 0.9 + roomHash(vec2(board, s2)) );
              col = floorCol * (0.82 + 0.3 * roomHash(vec2(board, floor(h.z / 0.9 + roomHash(vec2(board, s2)))))) * (lenOff < 0.02 ? 0.7 : 1.0);
              // A rug.
              if (s3 > 0.4 && abs(h.x - S.x * 0.5) < 0.9 && abs(h.z - S.z * 0.55) < 0.7) col = roomPick(s1, vec3(0.45, 0.12, 0.1), vec3(0.2, 0.25, 0.4), vec3(0.6, 0.55, 0.45), vec3(0.3, 0.35, 0.25));
            } else {
              col = vec3(0.82, 0.8, 0.76);
              // Ceiling rose and pendant.
              float dc = length(h.xz - vec2(S.x * 0.5, S.z * 0.5));
              if (dc < 0.35) col *= 0.88;
            }
          } else {
            col = wall * 0.86;
          }
          // Furniture: a silhouette on a plane part way into the room.
          float zc = S.z * (0.45 + 0.3 * s2);
          float tc = zc / r.z;
          if (tc < t) {
            vec3 f = p + r * tc;
            float cx = S.x * (0.3 + 0.4 * s3), ax = abs(f.x - cx);
            bool hitF = false; vec3 fc = vec3(0.0);
            if (s1 < 0.4) {
              // A sofa seen from the front: backrest, lower arms, lighter cushions.
              hitF = ax < 1.0 && f.y < (ax > 0.82 ? 0.62 : 0.86);
              fc = roomPick(s4, vec3(0.35, 0.33, 0.3), vec3(0.45, 0.2, 0.15), vec3(0.2, 0.28, 0.4), vec3(0.6, 0.55, 0.45)) * (f.y < 0.45 && ax < 0.82 ? 1.15 : 0.9);
            }
            else if (s1 < 0.7) { hitF = (f.y > 0.72 && f.y < 0.78 && ax < 0.65) || (f.y < 0.72 && abs(ax - 0.58) < 0.03); fc = vec3(0.3, 0.2, 0.12); }
            else if (s1 < 0.85) { hitF = f.y < 1.9 && ax < 0.42; fc = vec3(0.4, 0.3, 0.2) * (fract(f.y / 0.45) < 0.08 ? 0.6 : 1.0); }
            if (hitF) { col = fc; h = f; t = tc; }
          }
          // Light: daylight from the window falls off with depth; corners darken.
          // A room gets a few percent of the light on the facade outside, so
          // from the street it reads dark behind the glass, as in a photograph.
          float depth = h.z / S.z;
          vec3 e = min(h, S - h);
          float ao = 0.55 + 0.45 * smoothstep(0.0, 0.6, min(min(e.x, e.y), S.z - h.z + 1.0));
          float dayLight = (0.62 - 0.34 * depth) * ao * 0.3;
          vec3 room = col * dayLight * uRoomDay;
          // Lit rooms at night: the emissive map says which; give the glow the room's shape.
          float lamp = 1.0 / (1.0 + 0.5 * dot(h - vec3(S.x * 0.5, S.y - 0.6, S.z * 0.5), h - vec3(S.x * 0.5, S.y - 0.6, S.z * 0.5)));
          float glow = (0.25 + 1.6 * lamp) * pow(dot(col, vec3(0.45, 0.4, 0.3)) * 1.7, 1.4) * 1.5 * ao;
          float cosV = clamp(-dot(V, N), 0.0, 1.0);
          float fres = 0.08 + 0.92 * pow(1.0 - cosV, 5.0);
          // What the glass mirrors: sky above, the facades across the street below.
          // Old panes are never quite flat: each one tilts the reflection a little.
          vec2 pane = floor(vMapUv * vec2(${(bays * 4).toFixed(1)}, ${(floors * 8).toFixed(1)}));
          vec3 Nj = normalize(N + (roomHash(pane) - 0.5) * 0.06 * Tn + vec3(0.0, (roomHash(pane + 1.7) - 0.5) * 0.06, 0.0));
          vec3 R = reflect(V, Nj);
          vec3 refl = vec3(0.0);
          #ifdef USE_FOG
            vec3 skyR = mix(fogColor, fogColor * vec3(0.62, 0.74, 1.0), smoothstep(0.1, 0.7, R.y));
            vec3 across = fogColor * vec3(0.78, 0.72, 0.64) * (0.5 + 0.25 * roomHash(floor(vec2(dot(R.xz, Tn.xz) * 9.0, R.y * 14.0) + cell)));
            refl = mix(across, skyR, smoothstep(0.12, 0.4, R.y));
          #endif
          totalEmissiveRadiance = mix(totalEmissiveRadiance, totalEmissiveRadiance * glow, gm);
          totalEmissiveRadiance += (room * (1.0 - fres) + refl * fres * 0.7) * gm;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.12, gm);
        }
      }`);
  };
  const prevKey = material.customProgramCacheKey;
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) : '') + '|rooms';
}
