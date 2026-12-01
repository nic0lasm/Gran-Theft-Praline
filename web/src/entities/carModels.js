// Car bodies: side profiles extruded with rounded edges (wheel arches cut in
// the profile), a glass greenhouse, pillars, lights, plates, mirrors, trims,
// and wheels with tyres, rims and spokes. Parts sharing a material are merged
// so a car is about fifteen draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const CAR_MAT = {
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0e1620, roughness: 0.05, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.6, metalness: 0.1 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.35, metalness: 0.3 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.12, metalness: 1 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xb9bcc2, roughness: 0.25, metalness: 0.9 }),
  tyre: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.92 }),
  plate: null,
  under: new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 1 }),
};

// French number plate: white, blue band, black characters.
function plateTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 56;
  const x = c.getContext('2d');
  x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, 256, 56);
  x.fillStyle = '#1f3fa0'; x.fillRect(0, 0, 26, 56); x.fillRect(230, 0, 26, 56);
  x.fillStyle = '#ffd200'; x.font = 'bold 12px sans-serif'; x.textAlign = 'center'; x.fillText('F', 13, 46);
  x.fillStyle = '#fff'; x.fillText('69', 243, 46);
  x.fillStyle = '#111'; x.font = 'bold 34px Arial, sans-serif';
  x.fillText('GT-069-PR', 128, 40);
  x.strokeStyle = '#111'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, 253, 53);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function textTexture(text, bg, fg, w = 512, h = 96, font = 'bold 64px Arial, sans-serif') {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); } else x.clearRect(0, 0, w, h);
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
let POLICE_TEX = null, TAXI_TEX = null;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function placed(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let g = geo.clone();
  if (g.index) g = g.toNonIndexed();
  if (g.attributes.uv) g.deleteAttribute('uv');
  _e.set(rx, ry, rz); _q.setFromEuler(_e);
  g.applyMatrix4(_m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)));
  return g;
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
function boxAt(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) { return placed(UNIT_BOX, x, y, z, rx, ry, rz, w, h, d); }

// Shape in (z, y) extruded along x over width W, centred.
function extrudeSide(shape, W, bevel = 0.05) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.01, W - 2 * bevel), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 3, curveSegments: 10 });
  g.rotateY(-Math.PI / 2);
  g.translate((W - 2 * bevel) / 2, 0, 0);
  return g;
}

// A strut from (z0,y0) to (z1,y1) on side x.
function strut(x, z0, y0, z1, y1, t = 0.06, w = 0.07) {
  const len = Math.hypot(z1 - z0, y1 - y0);
  const ang = Math.atan2(y1 - y0, z1 - z0);
  return boxAt(t, w, len, x, (y0 + y1) / 2, (z0 + z1) / 2, -ang, 0, 0);
}

const PROFILES = {
  // belt line, hood front height, windscreen base / roof front / roof back / rear window base (from the front or the rear).
  sedan: { belt: 0.92, hoodY: 0.76, ws: 1.35, rf: 2.0, rb: 1.45, rw: 1.0, trunkY: 0.9, wheelIn: 0.82 },
  hatch: { belt: 0.92, hoodY: 0.78, ws: 0.95, rf: 1.5, rb: 0.32, rw: 0.1, trunkY: 0.92, wheelIn: 0.62 },
  coupe: { belt: 0.8, hoodY: 0.64, ws: 1.55, rf: 2.25, rb: 1.25, rw: 0.55, trunkY: 0.78, wheelIn: 0.78 },
};

export function buildCar(def, paintMat, opts = {}) {
  const L = def.len, W = def.wid, H = def.hgt;
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  g.add(chassis);
  const paint = [], glass = [], dark = [], trim = [], chrome = [];
  const R = def.van ? 0.38 : 0.34;
  const wz = L / 2 - (def.van ? 0.95 : (PROFILES[def.profile]?.wheelIn ?? 0.8));
  const arch = R + 0.07;
  const bottom = 0.3;

  const lower = new THREE.Shape();
  lower.moveTo(-L / 2 + 0.12, bottom);
  lower.lineTo(-wz - arch, bottom);
  lower.absarc(-wz, R, arch, Math.PI, 0, true);
  lower.lineTo(wz - arch, bottom);
  lower.absarc(wz, R, arch, Math.PI, 0, true);
  lower.lineTo(L / 2 - 0.12, bottom);
  let beltY;
  if (def.van) {
    const Hc = H - 0.02;
    lower.quadraticCurveTo(L / 2, bottom, L / 2, bottom + 0.15);
    lower.lineTo(L / 2, 1.0);
    lower.quadraticCurveTo(L / 2, 1.12, L / 2 - 0.35, 1.18);
    lower.lineTo(L / 2 - 1.0, Hc - 0.1);
    lower.quadraticCurveTo(L / 2 - 1.12, Hc, L / 2 - 1.35, Hc);
    lower.lineTo(-L / 2 + 0.1, Hc);
    lower.quadraticCurveTo(-L / 2, Hc, -L / 2, Hc - 0.1);
    lower.lineTo(-L / 2, bottom + 0.15);
    lower.quadraticCurveTo(-L / 2, bottom, -L / 2 + 0.12, bottom);
    paint.push(extrudeSide(lower, W, 0.07));
    beltY = 1.18;
    // Cab glass: windscreen and the front side windows (slightly wider than the body).
    const gl = new THREE.Shape();
    gl.moveTo(L / 2 - 0.42, 1.24);
    gl.lineTo(L / 2 - 0.98, Hc - 0.16);
    gl.lineTo(L / 2 - 1.75, Hc - 0.16);
    gl.lineTo(L / 2 - 1.75, 1.24);
    gl.closePath();
    glass.push(extrudeSide(gl, W + 0.03, 0.02));
    if (!def.armored) {
      // Rear doors' windows.
      for (const s of [1, -1]) glass.push(boxAt(0.02, 0.4, 0.5, s * 0.25, Hc - 0.45, -L / 2 - 0.06));
    }
    // Roof gutter and sliding door rail.
    for (const s of [1, -1]) {
      trim.push(boxAt(0.03, 0.03, L * 0.75, s * (W / 2 + 0.06), Hc - 0.02, -L * 0.1));
      trim.push(boxAt(0.012, 0.025, L * 0.4, s * (W / 2 + 0.065), 1.45, -L * 0.15));
      trim.push(boxAt(0.012, Hc - 0.5, 0.012, s * (W / 2 + 0.065), (Hc + 0.4) / 2, L / 2 - 1.85));
    }
  } else {
    const P = PROFILES[def.profile] || PROFILES.sedan;
    beltY = P.belt;
    const wsZ = L / 2 - P.ws, rfZ = L / 2 - P.rf, rbZ = -L / 2 + P.rb, rwZ = -L / 2 + P.rw;
    lower.quadraticCurveTo(L / 2, bottom, L / 2, bottom + 0.12);
    lower.lineTo(L / 2, P.hoodY - 0.12);
    lower.quadraticCurveTo(L / 2, P.hoodY, L / 2 - 0.25, P.hoodY + 0.02);
    lower.quadraticCurveTo((L / 2 + wsZ) / 2, P.belt - 0.02, wsZ, P.belt);
    lower.lineTo(rwZ, P.belt + 0.01);
    if (def.profile === 'hatch') {
      lower.lineTo(-L / 2 + 0.04, P.trunkY);
    } else {
      lower.quadraticCurveTo(rwZ - 0.3, P.trunkY + 0.02, -L / 2 + 0.15, P.trunkY);
    }
    lower.quadraticCurveTo(-L / 2, P.trunkY - 0.02, -L / 2, P.trunkY - 0.18);
    lower.lineTo(-L / 2, bottom + 0.12);
    lower.quadraticCurveTo(-L / 2, bottom, -L / 2 + 0.12, bottom);
    paint.push(extrudeSide(lower, W, 0.06));
    // Greenhouse.
    const gh = new THREE.Shape();
    gh.moveTo(wsZ + 0.02, P.belt - 0.02);
    gh.quadraticCurveTo(rfZ + 0.15, H - 0.02, rfZ, H - 0.02);
    gh.lineTo(rbZ, H - 0.02);
    gh.quadraticCurveTo(rbZ - 0.12, H - 0.04, rwZ, P.belt - 0.02);
    gh.closePath();
    glass.push(extrudeSide(gh, W * 0.84, 0.04));
    // Roof, pillars.
    const roof = new THREE.Shape();
    roof.moveTo(rfZ + 0.05, H - 0.07);
    roof.quadraticCurveTo(rfZ + 0.02, H + 0.015, rfZ - 0.08, H + 0.015);
    roof.lineTo(rbZ + 0.08, H + 0.015);
    roof.quadraticCurveTo(rbZ - 0.02, H + 0.015, rbZ - 0.06, H - 0.07);
    roof.closePath();
    paint.push(extrudeSide(roof, W * 0.86, 0.03));
    const px = W * 0.42;
    const bZ = (wsZ + rwZ) / 2 + (def.profile === 'coupe' ? 0.3 : 0.05);
    for (const s of [1, -1]) {
      paint.push(strut(s * px, wsZ + 0.05, P.belt, rfZ + 0.02, H - 0.03, 0.05, 0.08));
      paint.push(strut(s * px, rwZ - 0.02, P.belt, rbZ - 0.04, H - 0.03, 0.05, def.profile === 'hatch' ? 0.18 : 0.12));
      if (def.profile !== 'coupe') paint.push(boxAt(0.05, H - P.belt, 0.09, s * (px + 0.002), (H + P.belt) / 2, bZ));
      // Window frames and belt trim.
      trim.push(boxAt(0.02, 0.035, wsZ - rwZ, s * (W / 2 + 0.045), P.belt + 0.005, (wsZ + rwZ) / 2));
      // Door seams.
      trim.push(boxAt(0.008, P.belt - 0.38, 0.012, s * (W / 2 + 0.046), (P.belt + 0.38) / 2, wsZ - 0.05));
      if (def.profile !== 'coupe') trim.push(boxAt(0.008, P.belt - 0.38, 0.012, s * (W / 2 + 0.046), (P.belt + 0.38) / 2, bZ));
      trim.push(boxAt(0.008, P.belt - 0.38, 0.012, s * (W / 2 + 0.046), (P.belt + 0.38) / 2, rwZ + 0.08));
      // Handles.
      chrome.push(boxAt(0.02, 0.025, 0.12, s * (W / 2 + 0.05), P.belt - 0.12, wsZ - 0.35));
      if (def.profile !== 'coupe') chrome.push(boxAt(0.02, 0.025, 0.12, s * (W / 2 + 0.05), P.belt - 0.12, bZ - 0.3));
      // Mirrors.
      paint.push(boxAt(0.14, 0.09, 0.16, s * (W / 2 + 0.08), P.belt + 0.09, wsZ - 0.12));
      dark.push(boxAt(0.1, 0.04, 0.04, s * (W / 2 + 0.03), P.belt + 0.06, wsZ - 0.1));
      // Side skirt.
      dark.push(boxAt(0.03, 0.06, wz * 2 - arch * 2 - 0.05, s * (W / 2 + 0.03), bottom + 0.04, 0));
    }
    // Windscreen wipers.
    for (const s of [-0.25, 0.2]) trim.push(boxAt(0.5, 0.015, 0.02, s * W, P.belt + 0.03, wsZ - 0.06, 0, 0.15, 0));
  }
  // Bumpers, grille, under-tray.
  for (const s of [1, -1]) {
    dark.push(boxAt(W * 0.98, 0.18, 0.14, 0, bottom + 0.07, s * (L / 2 + 0.03)));
    trim.push(boxAt(W * 0.5, 0.05, 0.1, 0, bottom + 0.2, s * (L / 2 + 0.06)));
  }
  trim.push(boxAt(W * 0.42, 0.14, 0.04, 0, (def.van ? 0.75 : 0.56), L / 2 + 0.05));
  chrome.push(boxAt(W * 0.42, 0.015, 0.045, 0, (def.van ? 0.83 : 0.64), L / 2 + 0.052));
  dark.push(boxAt(W * 0.96, 0.04, L * 0.96, 0, bottom - 0.02, 0));
  // Exhaust.
  chrome.push(placed(new THREE.CylinderGeometry(0.04, 0.04, 0.18, 10), W * 0.3, bottom + 0.02, -L / 2 - 0.02, Math.PI / 2, 0, 0));

  const mk = (list, mat, cast = true) => {
    if (!list.length) return null;
    const m = new THREE.Mesh(mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => { if (x.attributes.uv) x.deleteAttribute('uv'); return x; })), mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    chassis.add(m);
    return m;
  };
  const parts = [mk(paint, paintMat), mk(glass, CAR_MAT.glass), mk(dark, CAR_MAT.dark), mk(trim, CAR_MAT.trim), mk(chrome, CAR_MAT.chrome)].filter(Boolean);

  // Lights.
  const headMat = new THREE.MeshStandardMaterial({ color: 0xf4f6ff, emissive: 0xfff1c0, emissiveIntensity: 0.2, roughness: 0.1, metalness: 0.3 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0008, emissive: 0xff1010, emissiveIntensity: 0.3, roughness: 0.2 });
  const lightY = def.van ? 0.9 : 0.66;
  const hl = [], tl = [];
  for (const s of [1, -1]) {
    hl.push(boxAt(0.34, 0.11, 0.06, s * (W / 2 - 0.27), lightY, L / 2 + 0.035, 0, s * 0.12, 0));
    tl.push(boxAt(0.36, 0.11, 0.05, s * (W / 2 - 0.25), def.van ? 1.0 : (PROFILES[def.profile]?.trunkY ?? 0.9) - 0.13, -L / 2 - 0.035));
  }
  tl.push(boxAt(W * 0.4, 0.03, 0.03, 0, def.van ? 1.1 : (PROFILES[def.profile]?.trunkY ?? 0.9) - 0.06, -L / 2 - 0.02));
  const head = new THREE.Mesh(mergeGeometries(hl), headMat);
  const tail = new THREE.Mesh(mergeGeometries(tl), tailMat);
  chassis.add(head, tail);
  parts.push(head, tail);

  // Plates.
  if (!CAR_MAT.plate) CAR_MAT.plate = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.4 });
  for (const s of [1, -1]) {
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.11), CAR_MAT.plate);
    pl.position.set(0, bottom + 0.12, s * (L / 2 + 0.105));
    if (s < 0) pl.rotation.y = Math.PI;
    chassis.add(pl);
  }

  // Liveries.
  let lightA = null, lightB = null;
  if (def.police) {
    if (!POLICE_TEX) POLICE_TEX = textTexture('POLICE', null, '#ffffff', 512, 96, 'bold 70px Arial, sans-serif');
    const blue = new THREE.MeshStandardMaterial({ color: 0x1a3a8a, roughness: 0.4, metalness: 0.2 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc01020, roughness: 0.4 });
    const word = new THREE.MeshBasicMaterial({ map: POLICE_TEX, transparent: true });
    for (const s of [1, -1]) {
      const band = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.86, 0.2), blue);
      band.position.set(s * (W / 2 + 0.052), 0.62, 0);
      band.rotation.y = s * Math.PI / 2;
      const band2 = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.86, 0.05), red);
      band2.position.set(s * (W / 2 + 0.052), 0.48, 0);
      band2.rotation.y = s * Math.PI / 2;
      const txt = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.2), word);
      txt.position.set(s * (W / 2 + 0.056), 0.62, -0.1);
      txt.rotation.y = s * Math.PI / 2;
      chassis.add(band, band2, txt);
    }
    lightA = new THREE.MeshStandardMaterial({ color: 0x0a2aff, emissive: 0x2050ff, emissiveIntensity: 0.2 });
    lightB = new THREE.MeshStandardMaterial({ color: 0x0a2aff, emissive: 0x2050ff, emissiveIntensity: 0.2 });
    const P = PROFILES[def.profile] || PROFILES.sedan;
    const zr = (L / 2 - P.rf - L / 2 + P.rb) / 2 + 0.2;
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.28), CAR_MAT.dark);
    base.position.set(0, H + 0.04, zr);
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.11, 0.24), lightA);
    a.position.set(-0.3, H + 0.11, zr);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.11, 0.24), lightB);
    b.position.set(0.3, H + 0.11, zr);
    chassis.add(base, a, b);
  }
  if (def.taxi) {
    if (!TAXI_TEX) TAXI_TEX = textTexture('TAXI', '#f2f2f2', '#111111', 256, 96, 'bold 64px Arial, sans-serif');
    const P = PROFILES[def.profile] || PROFILES.sedan;
    const zr = (L / 2 - P.rf - L / 2 + P.rb) / 2;
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.17, 0.2), new THREE.MeshStandardMaterial({ map: TAXI_TEX, emissive: 0xffffff, emissiveMap: TAXI_TEX, emissiveIntensity: 0.6 }));
    sign.position.set(0, H + 0.1, zr);
    chassis.add(sign);
  }
  if (def.armored) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(W + 0.16, 0.35, L * 0.55), new THREE.MeshStandardMaterial({ color: 0xe0559a, roughness: 0.45 }));
    band.position.set(0, (H + 1.18) / 2, -L * 0.18);
    chassis.add(band);
    parts.push(band);
  }

  // Wheels.
  const wheels = [], frontWheels = [];
  const wg = wheelGeos(R);
  const wx = W / 2 - 0.16;
  for (const [x, z] of [[wx, wz], [-wx, wz], [wx, -wz], [-wx, -wz]]) {
    const holder = new THREE.Group();
    holder.position.set(x, R, z);
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(wg.tyre, CAR_MAT.tyre);
    const rim = new THREE.Mesh(wg.rim, CAR_MAT.rim);
    tyre.castShadow = true;
    rim.scale.x = x > 0 ? 1 : -1;
    spin.add(tyre, rim);
    holder.add(spin);
    g.add(holder);
    wheels.push(spin);
    if (z > 0) frontWheels.push(holder);
  }
  chassis.traverse((o) => { if (o.isMesh && o.castShadow === undefined) o.castShadow = true; });
  return { group: g, chassis, parts, headMat, tailMat, lightA, lightB, wheels, frontWheels, beltY };
}

const wheelCache = new Map();
function wheelGeos(R) {
  if (wheelCache.has(R)) return wheelCache.get(R);
  const w = 0.24, ri = R * 0.64;
  const prof = [[ri, -w / 2], [R - 0.03, -w / 2], [R, -w / 2 + 0.04], [R + 0.004, 0], [R, w / 2 - 0.04], [R - 0.03, w / 2], [ri, w / 2]];
  const tyre = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  tyre.rotateZ(Math.PI / 2);
  const parts = [];
  // Rim barrel and face, five spokes, hub.
  parts.push(placed(new THREE.CylinderGeometry(ri, ri, w * 0.85, 24, 1, true), 0, 0, 0, 0, 0, Math.PI / 2));
  parts.push(placed(new THREE.CylinderGeometry(ri * 0.98, ri * 0.98, 0.015, 24), w * 0.38, 0, 0, 0, 0, Math.PI / 2));
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    parts.push(boxAt(0.035, ri * 0.95, 0.07, w * 0.4, Math.cos(a) * ri * 0.48, Math.sin(a) * ri * 0.48, a, 0, 0));
  }
  parts.push(placed(new THREE.CylinderGeometry(ri * 0.25, ri * 0.28, 0.06, 12), w * 0.42, 0, 0, 0, 0, Math.PI / 2));
  const rim = mergeGeometries(parts);
  const res = { tyre, rim };
  wheelCache.set(R, res);
  return res;
}

// Scooter: rounded body, seat, handlebar, small wheels.
export function buildScooter(paintMat) {
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  g.add(chassis);
  const body = [
    placed(new THREE.SphereGeometry(1, 16, 12), 0, 0.55, -0.25, 0, 0, 0, 0.26, 0.24, 0.55),
    placed(new THREE.CylinderGeometry(0.16, 0.2, 0.7, 14), 0, 0.72, 0.55, -0.35, 0, 0),
    placed(new THREE.BoxGeometry(0.36, 0.06, 0.6), 0, 0.33, 0.15),
  ];
  const paintM = new THREE.Mesh(mergeGeometries(body.map((x) => { if (x.attributes.uv) x.deleteAttribute('uv'); return x; })), paintMat);
  const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.5, 4, 10), CAR_MAT.dark);
  seat.rotation.x = Math.PI / 2; seat.position.set(0, 0.82, -0.3);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8), CAR_MAT.chrome);
  bar.rotation.z = Math.PI / 2; bar.position.set(0, 1.1, 0.62);
  const lamp = new THREE.MeshStandardMaterial({ color: 0xf4f6ff, emissive: 0xfff1c0, emissiveIntensity: 0.2 });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), lamp);
  head.position.set(0, 1.0, 0.78);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0008, emissive: 0xff1010, emissiveIntensity: 0.3 });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.04), tailMat);
  tail.position.set(0, 0.62, -0.8);
  chassis.add(paintM, seat, bar, head, tail);
  const wheels = [], frontWheels = [];
  const wg = wheelGeos(0.24);
  for (const z of [0.68, -0.62]) {
    const holder = new THREE.Group();
    holder.position.set(0, 0.24, z);
    const spin = new THREE.Group();
    spin.add(new THREE.Mesh(wg.tyre, CAR_MAT.tyre), new THREE.Mesh(wg.rim, CAR_MAT.rim));
    spin.scale.x = 0.5;
    holder.add(spin);
    g.add(holder);
    wheels.push(spin);
    if (z > 0) frontWheels.push(holder);
  }
  chassis.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, chassis, parts: [paintM, seat], headMat: lamp, tailMat, lightA: null, lightB: null, wheels, frontWheels };
}
