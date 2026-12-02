// The pharmacies' green crosses: a cross of LEDs a little under a metre,
// set square to the wall on a bracket, lit day and night (it breathes
// slowly), brighter after dark, when the bloom haloes it in green.
// buildFront builds the metal body and records each cross in f.led; its two
// faces of LEDs are drawn here, one draw for them all.

import * as THREE from 'three';
import { frameOf, makeCanvas } from './frontKit.js';

export const CROSS = { size: 0.8, arm: 0.27, thick: 0.13 };

// The cross face: LEDs in rows on a dark green ground, a brighter rim.
function ledTexture() {
  const N = 128, c = makeCanvas(N, N), g = c.getContext('2d');
  const a = Math.round((CROSS.arm / CROSS.size) * N), o = (N - a) / 2;
  const cross = () => { g.beginPath(); g.rect(o, 0, a, N); g.rect(0, o, N, a); };
  g.clearRect(0, 0, N, N);
  g.save(); cross(); g.clip();
  g.fillStyle = '#06210f'; g.fillRect(0, 0, N, N);
  for (let y = 3; y < N; y += 5) {
    for (let x = 3; x < N; x += 5) {
      const gr = g.createRadialGradient(x, y, 0, x, y, 2.4);
      gr.addColorStop(0, '#d8ffe0'); gr.addColorStop(0.45, '#3bff6e'); gr.addColorStop(1, 'rgba(20,160,60,0)');
      g.fillStyle = gr; g.fillRect(x - 3, y - 3, 6, 6);
    }
  }
  g.restore();
  // Rim.
  g.strokeStyle = '#7dffa0'; g.lineWidth = 2;
  g.beginPath();
  g.moveTo(o, 1); g.lineTo(o + a, 1); g.lineTo(o + a, o); g.lineTo(N - 1, o); g.lineTo(N - 1, o + a); g.lineTo(o + a, o + a);
  g.lineTo(o + a, N - 1); g.lineTo(o, N - 1); g.lineTo(o, o + a); g.lineTo(1, o + a); g.lineTo(1, o); g.lineTo(o, o); g.closePath();
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function buildLedSigns(fronts) {
  const p = [], n = [], uv = [];
  let k = 0;
  for (const f of fronts) {
    if (!f.led) continue;
    const F = frameOf(f), { u, v0, dd0 } = f.led, S = CROSS.size, hu = CROSS.thick / 2 + 0.002;
    for (const [side, nrm] of [[1, F.T], [-1, F.L]]) {
      const uu = u + side * hu;
      const q = [F.P(uu, v0, dd0), F.P(uu, v0, dd0 + S), F.P(uu, v0 + S, dd0 + S), F.P(uu, v0 + S, dd0)];
      // Read the right way from either side (the texture is symmetric).
      const t = [[0, 0], [1, 0], [1, 1], [0, 1]];
      const e1 = q[1].map((v, i) => v - q[0][i]), e2 = q[2].map((v, i) => v - q[0][i]);
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const order = cr[0] * nrm[0] + cr[1] * nrm[1] + cr[2] * nrm[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const i of order) { p.push(...q[i]); n.push(...nrm); uv.push(...t[i]); }
    }
    k++;
  }
  const group = new THREE.Group();
  group.name = 'ledSigns';
  if (!k) return { group, crosses: 0, update() {} };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mat = new THREE.MeshBasicMaterial({ map: ledTexture(), alphaTest: 0.5, color: 0xffffff });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.noBatch = true;
  group.add(mesh);
  return {
    group, crosses: k,
    update(night, time) {
      const breath = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(time * 1.6));
      const b = (1.6 + 1.6 * night) * breath;
      mat.color.setRGB(b, b, b);
    },
  };
}
