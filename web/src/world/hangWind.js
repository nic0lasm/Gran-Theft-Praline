// What hangs in the street and moves in the wind: the shops' awnings and
// the Christmas lights strung across the streets (systems/hanging.js runs
// them; the wind itself is systems/wind.js).
//
// The awning. Its cloth is stretched from the roller box on the wall to a
// front bar held by two folding arms, sprung in their elbows; a valance
// hangs from the bar. The wind of the street, gusts and all, pushes on it:
//   - under it (blowing at the wall) the air is caught beneath the sloping
//     cloth, a pressure difference of about the full dynamic pressure
//     q = ½ρU² lifts it; over it (blowing from the wall) the flow parting
//     at the box sucks it up with about half; along the front, a third.
//   - the front bar rises on its arms by Δp·L/k (k ≈ 400 N per square
//     metre of cloth and metre of lift: some 7 cm in a 6 m/s gust beneath,
//     20 cm at 10), bouncing at the arms' own 1.7 Hz in the turbulence;
//   - the cloth between box and bar bellies by Δp·L²/8T (tension T about
//     150 N/m from the arms' springs), rippling as the gusts run along it;
//   - the valance, a light hinged flap (0.6 kg/m² with its hem), leans
//     where the normal push 1.2 q cos²φ balances its weight's mg sin φ,
//     and flutters at the Strouhal rate 0.12 U/h (2 Hz at 4 m/s for its
//     22 cm), harder when the wind runs along the front.
// The awning's state (how far it is out, how open its street is to the
// wind) comes from a small texture, one texel per awning, that the system
// writes: rolled in, its cloth and arms are drawn back along the cloth's
// line into the box.
//
// The light strings. A string hangs in a sag between the two fronts and
// swings as a whole about its chord, a pendulum whose length is the
// centre of its weight's distance below the chord (∫h² dm / ∫h dm: 0.8 of
// the sag for the plain string, more with curtains of drops or a star
// hanging under it), so a few tenths of a second to two seconds. The gusts
// of a street pass over it slower than that: it leans to where the drag
// across it, Cd·A·q, balances its weight (tan θ = Cd·A·q / W), a light
// curtain of drops far more than a string carrying heavy motifs, and rocks
// about that lean at its own period with the turbulence.

import * as THREE from 'three';
import { WIND_FX } from '../systems/windFx.js';
import { gustShape, gustK } from '../systems/wind.js';

export const RHO_HALF = 0.6125; // ½ρ (kg/m³)
export const AWN = {
  cpUnder: 1.0, cpOver: 0.5, cpAlong: 0.3, // lift coefficients
  kArm: 400, // N/m² per m of lift (the arms' springs)
  liftMax: 0.35, // m (the arms' stop)
  tension: 150, // N/m (the cloth)
  bounceHz: 1.7, bounceK: 0.35,
  valH: 0.22, valMg: 0.6 * 9.81, valCn: 1.2, // valance height (m), weight (Pa), normal force coefficient
  st: 0.12, // Strouhal number of the valance's flutter
};
export const AWN_W = 256; // texels per row of the awnings' state texture

// The uniforms: uHang = (roof wind U m/s, 0 when off; time s (mod 3600);
// phase of the cloth's ripple; phase of the valances' flutter).
export const HANG_FX = { uHang: { value: new THREE.Vector4() } };

const GUST_GLSL = /* glsl */ `
uniform vec4 uWindD;
uniform vec3 uWindPh;
uniform vec4 uHang;
float hangGust(vec2 p) {
  float xi = p.x * uWindD.x + p.y * uWindD.y, et = -p.x * uWindD.y + p.y * uWindD.x;
  float g = 0.55 * sin(0.0698132 * xi + 0.021 * et - uWindPh.x) + 0.3 * sin(0.1698165 * xi - 0.085 * et + 1.7 - uWindPh.y)
    + 0.15 * sin(0.3695991 * xi + 0.12 * et + 4.1 - uWindPh.z);
  return max(0.2, 1.0 + uWindD.w * (g > 0.0 ? 2.2 : 1.3) * g);
}
`;

// ---- Awnings ----------------------------------------------------------------
const AWN_GLSL = /* glsl */ `
attribute vec4 aAw;  // (along the cloth 0 box - 1 bar, down the valance 0-1, awning, seed)
attribute vec4 aAwF; // (outward normal x, z, cloth's run out, its drop box - bar)
uniform sampler2D uAwTex;
`;
const AWN_VERT = /* glsl */ `
{
  int ai = int(aAw.z + 0.5);
  vec4 st = texelFetch(uAwTex, ivec2(ai % ${AWN_W}, ai / ${AWN_W}), 0);
  float ext = st.x, share = st.y, k = aAw.x;
  vec2 N = aAwF.xy, T = vec2(-N.y, N.x);
  float outL = aAwF.z;
  // (rolled in: drawn back along the cloth into the box)
  transformed -= vec3(N.x * outL, -aAwF.w, N.y * outL) * (k * (1.0 - ext));
  vec2 wp = (modelMatrix * vec4(transformed, 1.0)).xz;
  float U = uHang.x * share * hangGust(wp);
  float wn = U * dot(uWindD.xy, N), wt = U * dot(uWindD.xy, T);
  float dp = ${RHO_HALF} * ((wn < 0.0 ? ${AWN.cpUnder.toFixed(2)} : ${AWN.cpOver.toFixed(2)}) * wn * wn + ${AWN.cpAlong.toFixed(2)} * wt * wt);
  float s = dot(wp, T);
  float bounce = 1.0 + ${AWN.bounceK.toFixed(2)} * uWindD.w * sin(${(2 * Math.PI * AWN.bounceHz).toFixed(4)} * uHang.y + aAw.w * 6.2832);
  float lift = min(${AWN.liftMax.toFixed(2)}, dp * outL / ${AWN.kArm.toFixed(1)}) * bounce;
  float bil = dp * outL * outL / ${(8 * AWN.tension).toFixed(1)} * (1.0 + 0.45 * sin(uHang.z - 2.6 * s + 5.0 * k));
  transformed.y += (lift * k + bil * 4.0 * k * (1.0 - k)) * ext;
  if (aAw.y > 0.0) {
    // The valance on its hinge under the bar.
    float a = ${(AWN.valCn * RHO_HALF / AWN.valMg).toFixed(5)} * wn * wn;
    float sp = a > 1e-4 ? (sqrt(1.0 + 4.0 * a * a) - 1.0) / (2.0 * a) : a;
    float phi = asin(min(sp, 0.96)) * sign(wn);
    phi += (0.06 + 0.35 * min(1.0, abs(wt) / 6.0)) * min(1.0, U / 3.0) * sin(uHang.w - 4.0 * s + aAw.w * 3.0);
    float h = aAw.y * ${AWN.valH.toFixed(2)};
    transformed.xz += N * (h * sin(phi));
    transformed.y += h * (1.0 - cos(phi));
  }
}
`;

function awnPatch(texU) {
  return (shader) => {
    Object.assign(shader.uniforms, WIND_FX, HANG_FX, { uAwTex: texU });
    shader.vertexShader = GUST_GLSL + AWN_GLSL + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + AWN_VERT);
  };
}

// The awnings' material (the cloth, dull) and its depth twin for the sun's
// shadow, both moving with the wind; texU: { value: the state texture }.
export function awningMaterials(map, texU) {
  const mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.86, metalness: 0, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
  mat.onBeforeCompile = awnPatch(texU);
  mat.customProgramCacheKey = () => 'awning-wind';
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  depth.onBeforeCompile = awnPatch(texU);
  depth.customProgramCacheKey = () => 'awning-wind-depth';
  return { mat, depth };
}

// The awnings' vertex attributes, from each front's frame (f.awnGeo,
// realShops.js): along the cloth, down the valance, its number.
export function awningAttributes(geo, list) {
  const P = geo.attributes.position, n = P.count;
  const aw = new Float32Array(n * 4), af = new Float32Array(n * 4);
  list.forEach((f, i) => {
    const G = f.awnGeo, [a, b] = f.awn;
    const seed = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    for (let v = a; v < b; v++) {
      const dx = P.getX(v) - f.x, dz = P.getZ(v) - f.z, y = P.getY(v);
      const d = dx * f.nx + dz * f.nz - G.d0;
      const k = Math.min(1, Math.max(0, d / G.out));
      const drop = k > 0.98 ? Math.min(1, Math.max(0, (G.yLow - y) / G.val)) : 0;
      aw[v * 4] = k; aw[v * 4 + 1] = drop < 0.04 ? 0 : drop; aw[v * 4 + 2] = i; aw[v * 4 + 3] = seed;
      af[v * 4] = f.nx; af[v * 4 + 1] = f.nz; af[v * 4 + 2] = G.out; af[v * 4 + 3] = G.yTop - G.yLow;
    }
  });
  geo.setAttribute('aAw', new THREE.BufferAttribute(aw, 4));
  geo.setAttribute('aAwF', new THREE.BufferAttribute(af, 4));
}

// The same sums on the CPU (the wind sensors, tests): the awning at (x, z)
// facing (nx, nz), its cloth's run `out`, its street's share of the roof
// wind; wind = the game's Wind. Returns the wind on it, the bar's lift
// (no bounce), the cloth's belly mid-way, the valance's lean (rad).
export function awningLoad(wind, x, z, nx, nz, out, share, o = {}) {
  const U0 = wind.on && !wind.game.interior ? wind.U : 0;
  const a = wind.a, dx = Math.cos(a), dz = Math.sin(a);
  const U = U0 * share * gustK(wind.sig, gustShape(x, z, dx, dz, wind.ph[0], wind.ph[1], wind.ph[2]));
  const wn = U * (dx * nx + dz * nz), wt = U * (-dx * nz + dz * nx);
  const dp = RHO_HALF * ((wn < 0 ? AWN.cpUnder : AWN.cpOver) * wn * wn + AWN.cpAlong * wt * wt);
  const A = (AWN.valCn * RHO_HALF / AWN.valMg) * wn * wn;
  const sp = A > 1e-4 ? (Math.sqrt(1 + 4 * A * A) - 1) / (2 * A) : A;
  o.U = U; o.wn = wn; o.wt = wt; o.dp = dp;
  o.lift = Math.min(AWN.liftMax, (dp * out) / AWN.kArm);
  o.belly = (dp * out * out) / (8 * AWN.tension);
  o.valance = Math.asin(Math.min(sp, 0.96)) * Math.sign(wn);
  return o;
}

// ---- Light strings ----------------------------------------------------------
const SWING_GLSL = /* glsl */ `
attribute vec4 aSw;  // (depth below the chord, horizontal across it x, z, the street's share of the wind)
attribute vec3 aSw2; // (Cd·A / W of the string 1/Pa, its pendulum's ω rad/s, seed)
vec3 hangSwing(vec3 p) {
  if (aSw.x <= 0.0) return p;
  float U = uHang.x * aSw.w * hangGust(p.xz);
  float w = U * dot(uWindD.xy, aSw.yz);
  float th = atan(${RHO_HALF} * w * abs(w) * aSw2.x);
  float osc = sin(aSw2.y * uHang.y + aSw2.z * 6.2832);
  th = th * (1.0 + 0.3 * uWindD.w * osc) + 0.006 * osc * min(1.0, U / 2.0);
  return p + vec3(aSw.y * aSw.x * sin(th), aSw.x * (1.0 - cos(th)), aSw.z * aSw.x * sin(th));
}
`;
// For the points' own shader (illuminations.js): declarations, and the
// uniforms to add.
export const SWING_DECL = GUST_GLSL + SWING_GLSL;
export const swingUniforms = () => ({ ...WIND_FX, ...HANG_FX });

// A line material (the wires) swinging the same way.
export function swingLines(mat) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, WIND_FX, HANG_FX);
    shader.vertexShader = SWING_DECL + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed = hangSwing(transformed);');
  };
  mat.customProgramCacheKey = () => 'lights-swing';
  return mat;
}

// The string's lean (rad) on the CPU: r = Cd·A/W, (px, pz) across it.
export function swingLean(wind, x, z, px, pz, share, r) {
  const U0 = wind.on && !wind.game.interior ? wind.U : 0;
  const a = wind.a, dx = Math.cos(a), dz = Math.sin(a);
  const U = U0 * share * gustK(wind.sig, gustShape(x, z, dx, dz, wind.ph[0], wind.ph[1], wind.ph[2]));
  const w = U * (dx * px + dz * pz);
  return { U, w, lean: Math.atan(RHO_HALF * w * Math.abs(w) * r) };
}

// The awnings' state texture: per awning (how far out 0-1, its street's
// share of the roof wind, -, -), all out at first.
export function awningState(n) {
  const rows = Math.max(1, Math.ceil(n / AWN_W));
  const data = new Float32Array(AWN_W * rows * 4);
  for (let i = 0; i < n; i++) { data[i * 4] = 1; data[i * 4 + 1] = 0.6; }
  const tex = new THREE.DataTexture(data, AWN_W, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return { tex, data, texU: { value: tex } };
}
