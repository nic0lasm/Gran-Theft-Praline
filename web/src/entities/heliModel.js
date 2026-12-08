// The gendarmerie helicopter: a light twin-engine machine with a shrouded
// tail rotor (fenestron), skids and a four-blade main rotor, in the blue of
// the gendarmerie's air units with a white stripe and its name on the boom.
// Built from a few lofted sections; +z is the nose, +x its left.

import * as THREE from 'three';

// A closed loft through superellipse sections (z, half width, top, bottom).
function loft(stations, n = 18, p = 2.6) {
  const pos = [], idx = [];
  for (const [z, w, top, bot] of stations) {
    const mid = (top + bot) / 2, h = (top - bot) / 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(w * Math.sign(c) * Math.abs(c) ** (2 / p), mid + h * Math.sign(s) * Math.abs(s) ** (2 / p), z);
    }
  }
  const rings = stations.length;
  for (let r = 0; r < rings - 1; r++) {
    for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + (i + 1) % n, c = a + n, d = b + n;
      idx.push(a, c, b, b, c, d);
    }
  }
  // Caps: a fan at each end.
  for (const [r, flip] of [[0, true], [rings - 1, false]]) {
    const [z, , top, bot] = stations[r];
    const ci = pos.length / 3;
    pos.push(0, (top + bot) / 2, z);
    for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + (i + 1) % n;
      if (flip) idx.push(ci, a, b); else idx.push(ci, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function nameTexture(text = 'GENDARMERIE', color = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 40px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = color; x.fillText(text, 256, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// opts: paint and stripe colours, name on the boom (the television's
// machine: white with a red stripe). Same kinds of material either way, so
// no new shader.
export function buildHeli(opts = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const blue = new THREE.MeshStandardMaterial({ color: opts.paint ?? 0x1d3d7a, roughness: 0.35, metalness: 0.45 });
  const white = new THREE.MeshStandardMaterial({ color: opts.stripe ?? 0xf0f0f0, roughness: 0.4, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.6, metalness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1a2430, roughness: 0.05, metalness: 0.85, transparent: true, opacity: 0.88 });
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };

  // Cabin and engine deck.
  add(loft([
    [2.35, 0.2, 0.45, -0.25], [2.1, 0.5, 0.85, -0.5], [1.5, 0.72, 1.1, -0.62], [0.6, 0.8, 1.18, -0.66],
    [-0.5, 0.78, 1.16, -0.64], [-1.35, 0.6, 1.0, -0.4], [-1.9, 0.36, 0.86, 0.05], [-2.15, 0.26, 0.8, 0.28],
  ]), blue);
  // A white belly stripe along the cabin.
  add(loft([[1.9, 0.62, -0.1, -0.52], [1.4, 0.75, -0.12, -0.6], [-0.6, 0.8, -0.12, -0.62], [-1.3, 0.62, 0.0, -0.4]], 18), white).scale.set(1.012, 1, 1);
  // Canopy: a big glass bubble over the nose and the doors' windows.
  const can = add(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), glass, 0, 0.42, 1.25);
  can.scale.set(0.74, 0.7, 1.15);
  for (const s of [1, -1]) {
    const w = add(new THREE.PlaneGeometry(1.2, 0.55), glass, s * 0.805, 0.72, 0.1);
    w.rotation.y = s * Math.PI / 2;
  }
  // Engine cowling and mast.
  const cowl = add(new THREE.CapsuleGeometry(0.42, 1.3, 6, 12), blue, 0, 1.2, -0.55);
  cowl.rotation.x = Math.PI / 2; cowl.scale.set(1.35, 1, 0.75);
  add(new THREE.CylinderGeometry(0.08, 0.11, 0.4, 10), dark, 0, 1.62, -0.2);
  // Tail boom, tapering to the fenestron.
  const boom = add(new THREE.CylinderGeometry(0.13, 0.27, 4.4, 14), blue, 0, 0.62, -4.25);
  boom.rotation.x = -Math.PI / 2 - 0.05;
  // The name on both sides of the boom.
  const nameMat = new THREE.MeshBasicMaterial({ map: nameTexture(opts.name, opts.nameColor), transparent: true, depthWrite: false });
  for (const s of [1, -1]) {
    const p = add(new THREE.PlaneGeometry(2.6, 0.32), nameMat, s * 0.235, 0.64, -3.55);
    p.rotation.y = s * Math.PI / 2;
    p.castShadow = false;
  }
  // Fenestron: a ring with the fan inside, the fin above and below.
  const ring = add(new THREE.TorusGeometry(0.42, 0.13, 8, 24), blue, 0, 0.78, -6.55);
  ring.rotation.y = Math.PI / 2;
  const fan = add(new THREE.CircleGeometry(0.42, 20), new THREE.MeshStandardMaterial({ color: 0x111214, side: THREE.DoubleSide }), 0, 0.78, -6.55);
  fan.rotation.y = Math.PI / 2;
  const fin = add(new THREE.BoxGeometry(0.07, 1.05, 0.62), blue, 0, 1.45, -6.75);
  fin.rotation.x = -0.35;
  // Horizontal stabiliser with end plates.
  add(new THREE.BoxGeometry(1.7, 0.05, 0.36), blue, 0, 0.66, -5.3);
  for (const s of [1, -1]) add(new THREE.BoxGeometry(0.04, 0.38, 0.32), blue, s * 0.86, 0.7, -5.32);
  // Skids and their cross tubes.
  const tube = (x0, y0, z0, x1, y1, z1, r = 0.035) => {
    const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), l = a.distanceTo(b);
    const m = add(new THREE.CylinderGeometry(r, r, l, 8), dark, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
  };
  for (const s of [1, -1]) {
    tube(s * 0.95, -1.05, 1.55, s * 0.95, -1.05, -1.25, 0.045);
    tube(s * 0.95, -1.05, 1.55, s * 0.95, -0.92, 1.9, 0.045);
    for (const z of [0.85, -0.65]) tube(s * 0.95, -1.05, z, s * 0.5, -0.6, z);
  }
  // Searchlight under the nose.
  const lamp = add(new THREE.CylinderGeometry(0.12, 0.15, 0.2, 12), dark, -0.35, -0.68, 1.55);
  lamp.rotation.x = 0.5;
  // Navigation lights: red on the left, green on the right, a white strobe.
  const navR = add(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1010, emissiveIntensity: 3 }), 0.86, 0.9, -5.3);
  const navG = add(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0x004000, emissive: 0x10ff30, emissiveIntensity: 3 }), -0.86, 0.9, -5.3);
  navR.castShadow = navG.castShadow = false;
  const strobeMat = new THREE.MeshStandardMaterial({ color: 0x404040, emissive: 0xffffff, emissiveIntensity: 0 });
  add(new THREE.SphereGeometry(0.06, 8, 6), strobeMat, 0, 1.98, -6.95).castShadow = false;
  // Main rotor: hub, four blades, and the blur of the disc when it turns.
  const rotor = new THREE.Group();
  rotor.position.set(0, 1.84, -0.2);
  body.add(rotor);
  add(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12), dark, 0, 0, 0, rotor);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x18191c, roughness: 0.5, transparent: true, opacity: 0.55, depthWrite: false });
  for (let k = 0; k < 4; k++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 4.9), bladeMat);
    b.position.set(Math.sin(k * Math.PI / 2) * 2.6, 0.02, Math.cos(k * Math.PI / 2) * 2.6);
    b.rotation.y = k * Math.PI / 2;
    rotor.add(b);
  }
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.3, 5.1, 48), new THREE.MeshBasicMaterial({ color: 0x15161a, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(0, 1.86, -0.2);
  body.add(disc);
  // The searchlight's beam in the night air (placed in the world each frame).
  const beamGeo = new THREE.CylinderGeometry(0.15, 5, 1, 24, 1, true);
  beamGeo.translate(0, -0.5, 0);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.frustumCulled = false;
  // (a brighter core inside a fainter halo: soft edges)
  const core = new THREE.Mesh(beamGeo, beam.material.clone());
  core.scale.set(0.45, 1, 0.45);
  core.frustumCulled = false;
  beam.add(core);
  beam.userData.core = core;
  return { root, body, rotor, disc, strobeMat, beam, lampPos: new THREE.Vector3(-0.35, -0.8, 1.6) };
}
