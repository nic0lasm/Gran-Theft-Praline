// The hero's clothes. His avatar (Male_Adult_08, avatar.js) wears one
// texture for the whole body: a pale blue shirt, raw denim jeans and black
// leather shoes, the hands in the corners. A mask of that texture (built once
// from its own colours when the template loads, clothMask) tells the shader
// which texel belongs to which garment; each garment can then take another
// colour, and a weave or a print (stripes, checks, knit, camouflage, a
// Hawaiian print), keeping the folds, seams and buttons of the original
// (its light and shade, measured against the garment's mean). Hats and
// sunglasses are small meshes on the skull (Humanoid.setGear).
//
// The catalogue (ITEMS) is what the city's clothes shops sell
// (systems/clothesDefs.js, wardrobe.js); a look is one item per slot.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Patterns, as the shader knows them.
export const PAT = { plain: 0, breton: 1, check: 2, pinstripe: 3, knit: 4, camo: 5, hawaii: 6, cord: 7 };

// slot: top / bottom / shoes / hat / glasses. col: main colour (null: the
// original garment, no tint), col2: the pattern's second colour, price in
// euros at a chain store (wardrobe.js scales it by the shop).
const I = (id, slot, name, col, price, more = {}) => ({ id, slot, name, col, price, pat: 0, col2: 0x000000, ...more });
export const ITEMS = [
  // Tops (a long-sleeved shirt's shape: what changes is the cloth).
  I('chemise-ciel', 'top', 'Chemise bleu ciel', null, 45, { desc: 'la vôtre', words: 'chemise bleu ciel' }),
  I('oxford-blanc', 'top', 'Chemise oxford blanche', 0xefeee8, 49, { words: 'chemise blanche' }),
  I('chemise-noire', 'top', 'Chemise noire', 0x19191c, 55, { words: 'chemise noire' }),
  I('chemise-jean', 'top', 'Chemise en jean', 0x48668f, 59, { pat: PAT.knit, words: 'chemise en jean' }),
  I('bucheron', 'top', 'Chemise à carreaux rouge et noir', 0x9c1f1d, 39, { pat: PAT.check, col2: 0x17171a, words: 'chemise à carreaux rouges' }),
  I('carreaux-vert', 'top', 'Chemise à carreaux vert et marine', 0x2c5a3a, 39, { pat: PAT.check, col2: 0x1b2740, words: 'chemise à carreaux verts' }),
  I('mariniere', 'top', 'Marinière', 0xf1efe8, 79, { pat: PAT.breton, col2: 0x1c2a4a, words: 'marinière' }),
  I('rayee', 'top', 'Chemise à fines rayures', 0xeef1f6, 59, { pat: PAT.pinstripe, col2: 0x34558f, words: 'chemise rayée' }),
  I('pull-gris', 'top', 'Pull en laine gris chiné', 0x76787b, 69, { pat: PAT.knit, words: 'pull gris' }),
  I('pull-marine', 'top', 'Pull marin bleu nuit', 0x1f2a40, 75, { pat: PAT.knit, words: 'pull bleu marine' }),
  I('sweat-noir', 'top', 'Sweat noir', 0x1e1f22, 35, { pat: PAT.knit, words: 'sweat noir' }),
  I('bordeaux', 'top', 'Chemise bordeaux', 0x5a1720, 49, { words: 'chemise bordeaux' }),
  I('moutarde', 'top', 'Surchemise moutarde', 0xb8892a, 59, { pat: PAT.knit, words: 'surchemise moutarde' }),
  I('kaki', 'top', 'Surchemise kaki', 0x565a3c, 55, { pat: PAT.knit, words: 'surchemise kaki' }),
  I('camo', 'top', 'Veste de treillis camouflage', 0x5d6343, 45, { pat: PAT.camo, col2: 0x3a3224, words: 'veste camouflage', surplus: true }),
  I('hawai', 'top', 'Chemise hawaïenne', 0x0b8c8a, 29, { pat: PAT.hawaii, col2: 0xf0cf3a, words: 'chemise hawaïenne' }),
  // Bottoms.
  I('jean-brut', 'bottom', 'Jean brut', null, 69, { desc: 'le vôtre', words: 'jean brut' }),
  I('jean-noir', 'bottom', 'Jean noir', 0x1c1d21, 65, { words: 'jean noir' }),
  I('jean-clair', 'bottom', 'Jean délavé', 0x7891b4, 59, { words: 'jean clair' }),
  I('chino-beige', 'bottom', 'Chino beige', 0xbfa77f, 49, { words: 'chino beige' }),
  I('chino-kaki', 'bottom', 'Chino kaki', 0x66644a, 49, { words: 'pantalon kaki' }),
  I('flanelle', 'bottom', 'Pantalon de flanelle gris', 0x5e6064, 89, { pat: PAT.knit, words: 'pantalon gris' }),
  I('costume', 'bottom', 'Pantalon de costume noir', 0x17171b, 119, { words: 'pantalon noir' }),
  I('velours', 'bottom', 'Pantalon en velours côtelé', 0x5c3d28, 79, { pat: PAT.cord, words: 'velours marron' }),
  I('jogging-gris', 'bottom', 'Jogging gris', 0x85888d, 35, { pat: PAT.knit, words: 'jogging gris' }),
  I('jogging-noir', 'bottom', 'Jogging noir', 0x1d1e21, 35, { pat: PAT.knit, words: 'jogging noir' }),
  I('treillis', 'bottom', 'Pantalon de treillis', 0x5d6343, 39, { pat: PAT.camo, col2: 0x3a3224, words: 'pantalon de treillis', surplus: true }),
  // Shoes.
  I('derbies-noires', 'shoes', 'Derbies noires', null, 119, { desc: 'les vôtres', words: '' }),
  I('baskets-blanches', 'shoes', 'Baskets blanches', 0xeeeeea, 89, { words: 'baskets blanches' }),
  I('baskets-rouges', 'shoes', 'Baskets rouges', 0xa81c1c, 95, { words: 'baskets rouges' }),
  I('baskets-grises', 'shoes', 'Baskets grises', 0x8f9398, 79, { words: 'baskets grises' }),
  I('bottines', 'shoes', 'Bottines camel', 0x8e5f34, 139, { words: 'bottines' }),
  I('mocassins', 'shoes', 'Mocassins bordeaux', 0x4a1c1c, 149, { words: 'mocassins' }),
  I('rangers', 'shoes', 'Rangers', 0x1a1a18, 59, { words: 'rangers', surplus: true }),
  // Hats.
  I('casquette-noire', 'hat', 'Casquette noire', 0x18181b, 25, { gear: 'cap', words: 'casquette noire' }),
  I('casquette-rouge', 'hat', 'Casquette rouge', 0x9a1b1b, 25, { gear: 'cap', words: 'casquette rouge' }),
  I('casquette-beige', 'hat', 'Casquette beige', 0xb9a481, 25, { gear: 'cap', words: 'casquette beige' }),
  I('bonnet-noir', 'hat', 'Bonnet noir', 0x1b1b1d, 19, { gear: 'beanie', words: 'bonnet noir' }),
  I('bonnet-moutarde', 'hat', 'Bonnet moutarde', 0xb48a2c, 19, { gear: 'beanie', words: 'bonnet jaune' }),
  I('bonnet-gris', 'hat', 'Bonnet gris', 0x6e7074, 19, { gear: 'beanie', words: 'bonnet gris' }),
  I('gapette', 'hat', 'Casquette plate en tweed', 0x5b4a36, 45, { gear: 'flat', words: 'casquette plate' }),
  I('feutre-noir', 'hat', 'Chapeau de feutre noir', 0x1a1a1c, 129, { gear: 'fedora', words: 'chapeau noir', hatter: true }),
  I('feutre-gris', 'hat', 'Chapeau de feutre gris', 0x5d5f63, 129, { gear: 'fedora', words: 'chapeau gris', hatter: true }),
  // Sunglasses.
  I('aviateur', 'glasses', 'Lunettes aviateur', 0xc7a35a, 89, { gear: 'aviator', words: 'lunettes de soleil' }),
  I('solaires', 'glasses', 'Lunettes de soleil noires', 0x111111, 59, { gear: 'wayfarer', words: 'lunettes noires' }),
];
export const ITEM = Object.fromEntries(ITEMS.map((it) => [it.id, it]));
export const SLOTS = ['top', 'bottom', 'shoes', 'hat', 'glasses'];
export const SLOT_NAMES = { top: 'Hauts', bottom: 'Pantalons', shoes: 'Chaussures', hat: 'Chapeaux et casquettes', glasses: 'Lunettes' };
export const DEFAULT_LOOK = { top: 'chemise-ciel', bottom: 'jean-brut', shoes: 'derbies-noires', hat: null, glasses: null };

// A look as the police describe it (police.js suspect()).
export function lookWords(look) {
  const w = [];
  for (const s of ['top', 'bottom', 'hat']) { const it = ITEM[look[s]]; if (it && it.words) w.push(it.words); }
  if (!w.length) return '';
  return w.length > 1 ? w.slice(0, -1).join(', ') + ' et ' + w[w.length - 1] : w[0];
}
export const lookKey = (look) => SLOTS.map((s) => look[s] || '-').join('|');

// ---- Shader ------------------------------------------------------------------
const C = () => new THREE.Vector4(0, 0, 0, 0);
export const CLOTH_U = {
  uClA: { value: [C(), C(), C()] }, // per garment (top, bottom, shoes): colour (linear), on
  uClB: { value: [C(), C(), C()] }, // second colour (linear), pattern
  uClRef: { value: new THREE.Vector3(0.5, 0.1, 0.04) }, // each garment's mean light
  uClMask: { value: null },
  uClUp: { value: new THREE.Vector3(0, 1, 0) },
  uClSide: { value: new THREE.Vector3(1, 0, 0) },
  uClCtr: { value: new THREE.Vector3() },
  uClM: { value: 0.01 }, // bind units → metres
  uHairCut: { value: 1e4 }, // under a hat: the hair cards above this height (metres over the pelvis) go
};
export const HEAD = { y: 0.6 }; // the skull frame's height over the pelvis (metres)
// Where each hat's rim sits on the skull (its frame, gearGeo).
const RIM = { cap: 0.045, flat: 0.045, beanie: 0.04, fedora: 0.075 };

export const CLOTH_PARS = /* glsl */`
uniform vec4 uClA[3];
uniform vec4 uClB[3];
uniform vec3 uClRef;
uniform sampler2D uClMask;
uniform vec3 uClUp, uClSide, uClCtr;
uniform float uClM;
float clPat(float pat, vec3 b, float lum) {
  if (pat < 0.5) return 0.0;
  vec3 r = (b - uClCtr) * uClM; // metres, from the body's middle
  float y = dot(r, uClUp), x = dot(r, uClSide);
  vec3 f = r - uClUp * y - uClSide * x;
  float fz = length(f) * sign(dot(f, cross(uClUp, uClSide)));
  // (round an arm, in the T pose of the bind: along the arm)
  float arm = step(0.24, abs(x));
  float across = mix(y, abs(x), arm);
  float around = mix(x + fz, y + fz, arm);
  if (pat < 1.5) { // Breton stripes: 1 cm of navy every 2.6 cm
    float s = fract(across / 0.026);
    return smoothstep(0.58, 0.62, s) * (1.0 - smoothstep(0.96, 1.0, s));
  }
  if (pat < 2.5) { // checks: two crossing bands, darker where they meet
    float a = step(0.5, fract(across / 0.07)), c = step(0.5, fract(around / 0.07));
    float thin = step(0.92, fract(across / 0.035)) + step(0.92, fract(around / 0.035));
    return clamp((a + c) * 0.5 + thin * 0.15, 0.0, 1.0);
  }
  if (pat < 3.5) { // pinstripes
    float s = fract(around / 0.012);
    return smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(0.18, 0.26, s));
  }
  if (pat < 5.5) { // camouflage: blots of the dark colour
    float n = stNoise(b * uClM * 9.0) * 0.65 + stNoise(b * uClM * 23.0) * 0.35;
    return smoothstep(0.47, 0.53, n);
  }
  if (pat < 6.5) { // a Hawaiian print: flowers of the second colour
    float n = stNoise(b * uClM * 26.0 + 3.1);
    float p = stNoise(b * uClM * 61.0 + 7.7);
    return smoothstep(0.66, 0.7, n) + smoothstep(0.8, 0.84, p) * 0.6;
  }
  return 0.0;
}
vec3 clTint(vec4 A, vec4 Bc, float ref, vec3 base, vec3 b) {
  float lum = dot(base, vec3(0.2126, 0.7152, 0.0722));
  float det = clamp(lum / max(ref, 0.004), 0.3, 1.9);
  det = mix(1.0, det, 0.85);
  // (knit or cord: a rib that the light catches)
  if (Bc.w > 3.5 && Bc.w < 4.5) det *= 0.9 + 0.1 * sin(dot((b - uClCtr) * uClM, uClSide + uClUp * 0.2) * 1700.0);
  if (Bc.w > 6.5) det *= 0.8 + 0.2 * smoothstep(-0.4, 0.4, sin(dot((b - uClCtr) * uClM, uClSide) * 1100.0));
  float p = clPat(Bc.w, b, lum);
  return mix(A.rgb, Bc.rgb, p) * det;
}
`;

export const CLOTH_FRAG = /* glsl */`
{
  vec3 mk = texture2D(uClMask, vMapUv).rgb;
  vec3 base = diffuseColor.rgb;
  if (uClA[0].w > 0.5 && mk.r > 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, clTint(uClA[0], uClB[0], uClRef.x, base, vBind), mk.r);
  if (uClA[1].w > 0.5 && mk.g > 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, clTint(uClA[1], uClB[1], uClRef.y, base, vBind), mk.g);
  if (uClA[2].w > 0.5 && mk.b > 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, clTint(uClA[2], uClB[2], uClRef.z, base, vBind), mk.b);
}
`;

// The hair cards (the avatar's see-through material): none above a hat's rim.
export const HAIR_PARS = /* glsl */`
uniform float uHairCut;
uniform vec3 uClUp, uClCtr;
uniform float uClM;
`;
export const HAIR_FRAG = /* glsl */`
if (dot((vBind - uClCtr) * uClM, uClUp) > uHairCut) discard;
`;

// A grey placeholder until the hero's template is loaded.
const BLANK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
BLANK.needsUpdate = true;
CLOTH_U.uClMask.value = BLANK;

// The garments' mask from the body texture's colours (Male_Adult_08's
// layout: hands in the top corners, shoes beside them, the shirt down the
// middle and the sleeves at the sides, the jeans in the bottom corners).
// Also the bind space's axes for the patterns.
export function clothMask(mesh) {
  const map = mesh.material.map;
  const img = map && map.image;
  if (!img || !img.width) return;
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data;
  const out = new Uint8Array(N * N * 4);
  const sum = [0, 0, 0], cnt = [0, 0, 0];
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const u = x / N, v = y / N;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (r + g + b) / 3;
    let k = -1;
    const skin = r > g && g > b && r - b > 0.12 && l > 0.25;
    if (skin) k = -1;
    else if (v < 0.32 && (u < 0.47 || u > 0.53) && (u > 0.19 && u < 0.81) && l < 0.3) k = 2; // shoes
    else if (b >= r - 0.02 && l > 0.38) k = 0; // the pale blue shirt
    else if (v > 0.5 && (u < 0.32 || u > 0.68) && l < 0.36 && mx - mn < 0.2) k = 1; // the jeans
    else if (v > 0.26 && v < 0.6 && (u < 0.32 || u > 0.68) && l > 0.3 && !skin) k = 0; // sleeve shade
    if (k >= 0) {
      out[i + k] = 255;
      const L = 0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]);
      sum[k] += L; cnt[k]++;
    }
    out[i + 3] = 255;
  }
  // (a texel's neighbours: soft edges, and the seams closed)
  const soft = new Uint8Array(out.length);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = Math.min(N - 1, Math.max(0, x + dx)), yy = Math.min(N - 1, Math.max(0, y + dy));
        s += out[(yy * N + xx) * 4 + c]; n++;
      }
      const own = out[(y * N + x) * 4 + c];
      soft[(y * N + x) * 4 + c] = Math.max(own, Math.min(255, Math.round((s / n) * 1.6)));
    }
    soft[(y * N + x) * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(soft, N, N);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  CLOTH_U.uClMask.value = tex;
  CLOTH_U.uClRef.value.set(sum[0] / Math.max(1, cnt[0]), sum[1] / Math.max(1, cnt[1]), sum[2] / Math.max(1, cnt[2]));
  // Bind space: up from the feet to the head, side from hand to hand.
  const sk = mesh.skeleton;
  const at = (name) => {
    const i = sk.bones.findIndex((b) => b.name === name);
    return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(sk.boneInverses[i]).invert());
  };
  const head = at('Bip01_Head'), fl = at('Bip01_L_Foot'), fr = at('Bip01_R_Foot'), hl = at('Bip01_L_Hand'), hr = at('Bip01_R_Hand'), pel = at('Bip01_Pelvis');
  if (head && fl && fr && hl && hr && pel) {
    const feet = fl.clone().add(fr).multiplyScalar(0.5);
    const up = head.clone().sub(feet);
    const height = up.length();
    CLOTH_U.uClUp.value.copy(up.normalize());
    const side = hl.clone().sub(hr);
    side.addScaledVector(CLOTH_U.uClUp.value, -side.dot(CLOTH_U.uClUp.value)).normalize();
    CLOTH_U.uClSide.value.copy(side);
    CLOTH_U.uClCtr.value.copy(pel);
    // (metres for a bind unit: the head bone stands about 1.6 m above the
    // ankles' bones)
    CLOTH_U.uClM.value = 1.6 / height;
    // The skull frame: halfway to the head's end bone, else 9 cm over the
    // head bone (avatar.js buildTemplate headOff).
    const nub = at('Bip01_HeadNub');
    const M = CLOTH_U.uClM.value, U = CLOTH_U.uClUp.value;
    HEAD.y = nub ? head.clone().add(nub).multiplyScalar(0.5).sub(pel).dot(U) * M : head.clone().sub(pel).dot(U) * M + 0.09;
  }
}

const _c = new THREE.Color();
// Show a look on the hero (the uniforms are shared: only he wears this avatar).
export function setClothUniforms(look) {
  const hat = ITEM[look.hat];
  // (the hat's frame stands 0.012 under the skull frame, avatar.js hold)
  CLOTH_U.uHairCut.value = hat ? HEAD.y - 0.012 + (RIM[hat.gear] ?? 0.045) : 1e4;
  ['top', 'bottom', 'shoes'].forEach((s, i) => {
    const it = ITEM[look[s]];
    const A = CLOTH_U.uClA.value[i], Bv = CLOTH_U.uClB.value[i];
    if (!it || it.col == null) { A.w = 0; return; }
    _c.setHex(it.col); A.set(_c.r, _c.g, _c.b, 1);
    _c.setHex(it.col2 || 0); Bv.set(_c.r, _c.g, _c.b, it.pat || 0);
  });
}

// ---- Hats and sunglasses -----------------------------------------------------
// In the skull's frame (the balaclava's, humanoid.js maskGeo): metres, +y up,
// +z ahead. Measured on the hero's head: about 0.075 wide each side, the
// hair's top at 0.14, the eyes at 0.025 and the brows at 0.045 up, the
// forehead 0.105 ahead and the back of the head 0.075 behind.
const HC = 0.015; // the head's middle, ahead of the frame
const GEOS = new Map();
function shaped(g, f) {
  const P = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); f(v); P.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}
export function gearGeo(kind) {
  if (GEOS.has(kind)) return GEOS.get(kind);
  let parts;
  if (kind === 'cap' || kind === 'flat') {
    const flat = kind === 'flat';
    const crown = shaped(new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.53), (v) => {
      v.x *= flat ? 0.092 : 0.088; v.z = v.z * (flat ? 0.106 : 0.101) + HC; v.y = v.y * (flat ? 0.092 : 0.1) + 0.05;
      if (flat) v.z += Math.max(0, v.y - 0.05) * 0.3; // (pulled forward)
    });
    const peak = shaped(new THREE.CylinderGeometry(1, 1, 1, 20, 1, false, -Math.PI * 0.5, Math.PI), (v) => {
      // a half disc ahead of the forehead, its sides bent down a little
      v.x *= flat ? 0.072 : 0.078; v.z = v.z * (flat ? 0.04 : 0.072) + 0.098; v.y = v.y * 0.005 + (flat ? 0.05 : 0.047) - (v.x * v.x) * 1.4;
    });
    parts = [crown, peak];
    if (!flat) parts.push(new THREE.SphereGeometry(0.008, 8, 6).translate(0, 0.149, HC));
  } else if (kind === 'beanie') {
    const top = shaped(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), (v) => {
      v.x *= 0.088; v.z = v.z * 0.1 + HC; v.y = v.y * 0.112 + 0.042;
    });
    const cuff = shaped(new THREE.CylinderGeometry(1, 1.02, 1, 24, 1, true), (v) => {
      const back = Math.max(0, -v.z);
      v.x *= 0.093; v.z = v.z * 0.105 + HC; v.y = v.y * 0.04 + 0.068 - back * 0.03;
    });
    parts = [top, cuff];
  } else if (kind === 'fedora') {
    const crown = shaped(new THREE.CylinderGeometry(0.9, 1, 1, 24, 3, false), (v) => {
      const pinch = v.y > 0.45 ? Math.max(0, 1 - Math.abs(v.x) * 2.6) * 0.012 : 0;
      v.x *= 0.088; v.z = v.z * 0.102 + HC; v.y = v.y * 0.095 + 0.122 - pinch;
    });
    const brim = shaped(new THREE.CylinderGeometry(1, 1, 1, 28, 1, false), (v) => {
      const side = Math.max(0, Math.abs(v.x) - 0.6);
      v.x *= 0.158; v.z = v.z * 0.172 + HC; v.y = v.y * 0.006 + 0.076 + side * 0.025;
    });
    const band = shaped(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true), (v) => { v.x *= 0.091; v.z = v.z * 0.105 + HC; v.y = v.y * 0.02 + 0.088; });
    parts = [crown, brim, band];
  } else if (kind === 'aviator' || kind === 'wayfarer') {
    const av = kind === 'aviator';
    const EY = 0.026, EZ = 0.114;
    const lens = (sx) => shaped(new THREE.CircleGeometry(1, 20), (v) => {
      const drop = av && v.y < 0 ? 1.25 : 1;
      v.x = v.x * 0.022 + sx * 0.032; v.y = v.y * (av ? 0.018 : 0.016) * drop + EY; v.z = EZ - Math.abs(v.x) * 0.1;
    });
    const rim = (sx) => shaped(new THREE.TorusGeometry(1, av ? 0.05 : 0.12, 4, 20), (v) => {
      const drop = av && v.y < 0 ? 1.25 : 1;
      v.x = v.x * 0.023 + sx * 0.032; v.y = v.y * (av ? 0.019 : 0.017) * drop + EY; v.z = v.z * 0.002 + EZ - Math.abs(v.x) * 0.1;
    });
    const bridge = new THREE.BoxGeometry(0.018, 0.003, 0.003).translate(0, EY + 0.012, EZ);
    const arm = (sx) => new THREE.BoxGeometry(0.003, 0.004, 0.11).translate(sx * 0.077, EY + 0.006, EZ - 0.062);
    const L = mergeGeometries([lens(-1), lens(1)]);
    const F = mergeGeometries([rim(-1), rim(1), bridge, arm(-1), arm(1)]);
    const out = { lens: L, frame: F };
    GEOS.set(kind, out);
    return out;
  }
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  GEOS.set(kind, g);
  return g;
}

const MATS = new Map();
function gearMat(col, rough = 0.85, metal = 0) {
  const k = col + ':' + rough + ':' + metal;
  if (!MATS.has(k)) MATS.set(k, new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: metal }));
  return MATS.get(k);
}
const LENS = new THREE.MeshStandardMaterial({ color: 0x0a0c0e, roughness: 0.06, metalness: 0.6 });

// The meshes of a look's hat and glasses, in one group for the skull.
export function gearGroup(look) {
  const g = new THREE.Group();
  g.name = 'gear';
  const hat = ITEM[look.hat];
  if (hat) {
    const m = new THREE.Mesh(gearGeo(hat.gear), gearMat(hat.col, hat.gear === 'fedora' ? 0.7 : 0.92));
    m.castShadow = true;
    m.userData.shared = true;
    m.userData.slot = 'hat';
    g.add(m);
  }
  const gl = ITEM[look.glasses];
  if (gl) {
    const G = gearGeo(gl.gear);
    const lens = new THREE.Mesh(G.lens, LENS);
    const frame = new THREE.Mesh(G.frame, gearMat(gl.col, 0.3, gl.gear === 'aviator' ? 0.9 : 0.1));
    for (const m of [lens, frame]) { m.userData.shared = true; m.userData.slot = 'glasses'; g.add(m); }
  }
  return g;
}
