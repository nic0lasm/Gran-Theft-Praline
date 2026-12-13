// Vertex-coloured geometry from a few templates (box, ball, cylinder,
// cone), each part moved, turned, scaled and coloured, all in one buffer:
// one mesh, one draw, for a market stall or a tram stop's furniture.

import * as THREE from 'three';

let TPL = null;
function templates() {
  if (TPL) return TPL;
  const ball = new THREE.IcosahedronGeometry(1, 0);
  // (round shading on the low-poly ball: the normal is the direction out)
  const bp = ball.attributes.position, bn = ball.attributes.normal;
  for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i), l = Math.hypot(x, y, z); bn.setXYZ(i, x / l, y / l, z / l); }
  TPL = {
    box: new THREE.BoxGeometry(1, 1, 1).toNonIndexed(),
    ball,
    cyl: new THREE.CylinderGeometry(1, 1, 1, 10).toNonIndexed(),
    cone: new THREE.ConeGeometry(1, 1, 8).toNonIndexed(),
  };
  return TPL;
}
const _m = new THREE.Matrix4(), _n = new THREE.Matrix3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export class Parts {
  constructor(rng) { this.p = []; this.n = []; this.c = []; this.rng = rng; }
  add(kind, x, y, z, sx, sy, sz, col, rx = 0, ry = 0, rz = 0, jit = 0.06) {
    const t = templates()[kind], P = t.attributes.position.array, N = t.attributes.normal.array;
    _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    _n.getNormalMatrix(_m);
    const e = _m.elements, ne = _n.elements;
    _c.setHex(col);
    let r = _c.r, gg = _c.g, bb = _c.b;
    if (jit) { const k = 1 + (this.rng() - 0.5) * 2 * jit; r *= k; gg *= k; bb *= k; }
    const p = this.p, n = this.n, c = this.c;
    const e0 = e[0], e1 = e[1], e2 = e[2], e4 = e[4], e5 = e[5], e6 = e[6], e8 = e[8], e9 = e[9], e10 = e[10], e12 = e[12], e13 = e[13], e14 = e[14];
    const n0 = ne[0], n1 = ne[1], n2 = ne[2], n3 = ne[3], n4 = ne[4], n5 = ne[5], n6 = ne[6], n7 = ne[7], n8 = ne[8];
    let j = p.length;
    for (let i = 0; i < P.length; i += 3, j += 3) {
      const px = P[i], py = P[i + 1], pz = P[i + 2];
      p[j] = e0 * px + e4 * py + e8 * pz + e12; p[j + 1] = e1 * px + e5 * py + e9 * pz + e13; p[j + 2] = e2 * px + e6 * py + e10 * pz + e14;
      const nx = N[i], ny = N[i + 1], nz = N[i + 2];
      const ox = n0 * nx + n3 * ny + n6 * nz, oy = n1 * nx + n4 * ny + n7 * nz, oz = n2 * nx + n5 * ny + n8 * nz;
      const l = 1 / (Math.sqrt(ox * ox + oy * oy + oz * oz) || 1);
      n[j] = ox * l; n[j + 1] = oy * l; n[j + 2] = oz * l;
      c[j] = r; c[j + 1] = gg; c[j + 2] = bb;
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 3));
    g.computeBoundingSphere();
    return g;
  }
}
