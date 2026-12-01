// Traffic: cars driving the real streets around the player. The lanes come
// from the Métropole's road sections (voirie.json: one way or two, lanes,
// speed limit; pedestrian streets left out), France drives on the right; the
// cars stop at the red lights of OpenStreetMap (osm.json feux, the same
// phases as the lights of furniture.js), keep their distance, wait for the
// player, and turn at the junctions. The cars are the models of the first
// web game (web/src/entities/vehicle.js); each one is a kinematic box in
// Jolt, so the player's car hits them.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Vehicle } from '../../web/src/entities/vehicle.js';

import voirieUrl from '../../assets/geo/lyon-reel/bellecour/voirie.json?url';
import osmUrl from '../../assets/geo/lyon-reel/bellecour/osm.json?url';

const COUNT = 24;
const NEAR = 30, FAR = 170, LOST = 200; // spawn ring and forget distance
const TYPES = ['citadine', 'citadine', 'citadine', 'berline', 'berline', 'berline', 'utilitaire', 'taxi', 'sportive'];
const ACCEL = 2.4, BRAKE = 4.5, HARD = 9; // m/s²
const SNAP = 3; // metres: section ends this close meet

// Signal phases, as in web/src/world/streetFurniture.js: the two directions
// of a crossing alternate (green 22 s, amber 4 s, red 26 s).
const signalState = (ry, time) => {
  const phase = ((Math.round(ry / (Math.PI / 2)) % 2) + 2) % 2;
  const u = (((time + phase * 26) % 52) + 52) % 52;
  return u < 22 ? 'green' : u < 26 ? 'amber' : 'red';
};
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// A car model in a few draw calls: the still parts of the body merged by
// material (wheels, wipers and lamps stay apart, they move).
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
function compact(v) {
  const keep = new Set([...(v.wipers || []), v.lamps].filter(Boolean));
  v.mesh.updateMatrixWorld(true);
  _inv.copy(v.chassis.matrixWorld).invert();
  const groups = new Map();
  v.chassis.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material)) return;
    for (let p = o; p && p !== v.chassis; p = p.parent) if (keep.has(p)) return;
    let g = o.geometry.clone().applyMatrix4(_m.multiplyMatrices(_inv, o.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    if (g.index) g = g.toNonIndexed();
    // Mirrored parts: their triangles turn the other way once merged.
    if (_m.determinant() < 0) {
      for (const a of Object.values(g.attributes)) {
        const n = a.itemSize, arr = a.array;
        for (let t = 0; t < a.count; t += 3) {
          for (let k = 0; k < n; k++) {
            const i1 = (t + 1) * n + k, i2 = (t + 2) * n + k;
            const tmp = arr[i1];
            arr[i1] = arr[i2];
            arr[i2] = tmp;
          }
        }
      }
    }
    const key = o.material.uuid + (g.attributes.color ? ':c' : '');
    if (!groups.has(key)) groups.set(key, { mat: o.material, geos: [], meshes: [], shadow: false });
    const e = groups.get(key);
    e.geos.push(g);
    e.meshes.push(o);
    e.shadow ||= o.castShadow;
  });
  for (const e of groups.values()) {
    if (e.meshes.length < 2) continue;
    const merged = mergeGeometries(e.geos);
    if (!merged) continue;
    for (const o of e.meshes) o.parent.remove(o);
    const m = new THREE.Mesh(merged, e.mat);
    m.castShadow = e.shadow;
    m.receiveShadow = true;
    v.chassis.add(m);
  }
}

export async function createTraffic(gfx, city, physics, opts = {}) {
  const [voirie, osm] = await Promise.all([fetch(voirieUrl).then((r) => r.json()), fetch(osmUrl).then((r) => r.json())]);

  // --- lanes ------------------------------------------------------------------
  // A lane: polyline (offset to the right of its direction), cumulative
  // lengths, speed limit, and its successors at the end node.
  const lanes = [];
  const nodes = []; // {x, z, out: [lane], in: [lane]}
  const nodeAt = (x, z) => {
    for (const n of nodes) if ((n.x - x) ** 2 + (n.z - z) ** 2 < SNAP * SNAP) return n;
    const n = { x, z, out: [], in: [] };
    nodes.push(n);
    return n;
  };
  const offsetLine = (pts, off) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      // Right of the direction of travel: (-dz, dx) in this frame.
      out.push([pts[i][0] - (dz / l) * off, pts[i][1] + (dx / l) * off]);
    }
    return out;
  };
  for (const t of voirie.troncons || []) {
    if (t.vitesse === '5' || !t.pts || t.pts.length < 2) continue;
    const width = t.largeur_circulee || t.largeur || 6;
    const v = Math.max(5.5, Math.min(13.9, (Number(t.vitesse) || 30) / 3.6));
    const dirs = t.sens === 'Double' ? [1, -1] : t.sens === 'Inverse' ? [-1] : [1];
    const n = t.voies || dirs.length;
    for (const d of dirs) {
      const pts = d > 0 ? t.pts : [...t.pts].reverse();
      // Two-way: the middle of the right half; one way: the middle, or two
      // lanes on a wide one.
      const offs = dirs.length === 2 ? [Math.min(2.2, Math.max(1.3, width / 4))] : n >= 2 && width >= 5.5 ? [-1.6, 1.6] : [0];
      const from = nodeAt(...pts[0]), to = nodeAt(...pts[pts.length - 1]);
      if (from === to) continue;
      for (const off of offs) {
        const line = offsetLine(pts, off);
        const len = [0];
        for (let i = 1; i < line.length; i++) len.push(len[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
        const lane = { id: lanes.length, t, d, line, len, L: len[len.length - 1], v, from, to, stops: [] };
        lanes.push(lane);
        from.out.push(lane);
        to.in.push(lane);
      }
    }
  }
  // The lights along each lane: a light serving the lane's direction, at the
  // roadside within a few metres of it. Cars stop 1.5 m before it.
  const lights = [];
  for (const f of osm.feux || []) for (const s of f.feux || []) lights.push({ x: s.x, z: s.z, ry: s.ry, cap: s.sert_cap });
  for (const lane of lanes) {
    for (const lt of lights) {
      for (let i = 1; i < lane.line.length; i++) {
        const [ax, az] = lane.line[i - 1], [bx, bz] = lane.line[i];
        const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
        if (l < 0.5) continue;
        const ux = dx / l, uz = dz / l;
        if (Math.abs(angle(Math.atan2(ux, uz) - lt.cap)) > 0.6) continue;
        const s = (lt.x - ax) * ux + (lt.z - az) * uz;
        const lat = Math.abs(-(lt.x - ax) * uz + (lt.z - az) * ux);
        if (s < -1 || s > l + 1 || lat > 9) continue;
        lane.stops.push({ s: lane.len[i - 1] + s - 1.5, light: lt });
        break;
      }
    }
    lane.stops.sort((a, b) => a.s - b.s);
  }

  // --- cars ---------------------------------------------------------------------
  const group = new THREE.Group();
  group.name = 'circulation';
  gfx.scene.add(group);
  const cars = [];
  for (let i = 0; i < COUNT; i++) {
    const type = TYPES[i % TYPES.length];
    const v = new Vehicle(type, 0, 0, 0);
    v.driver = {}; // lights on
    v.mesh.rotation.order = 'YXZ';
    compact(v);
    v.mesh.visible = false;
    group.add(v.mesh);
    const box = physics.createKinematic(v.def.wid / 2, v.def.hgt / 2, v.def.len / 2);
    cars.push({ i, v, box, path: null, s: 0, speed: 0, live: false, wait: 0, x: 0, z: 0, h: 0 });
  }

  // A car's path: the points of its lanes one after the other, and the
  // stops on them, as distances along the path.
  const pushLane = (c, lane, connect) => {
    const P = c.path;
    const base = P.len.length ? P.len[P.len.length - 1] : 0;
    let start = 0;
    if (connect && P.pts.length) {
      // Through the junction: a curve from the end of the last lane to the
      // start of this one, bending at the node.
      const [ax, az] = P.pts[P.pts.length - 1], [bx, bz] = lane.line[0];
      const nx = lane.from.x, nz = lane.from.z;
      let prev = [ax, az], acc = base;
      for (let k = 1; k <= 6; k++) {
        const t = k / 6, u = 1 - t;
        const x = u * u * ax + 2 * u * t * nx + t * t * bx, z = u * u * az + 2 * u * t * nz + t * t * bz;
        acc += Math.hypot(x - prev[0], z - prev[1]);
        P.pts.push([x, z]);
        P.len.push(acc);
        prev = [x, z];
      }
      start = 1;
      // Slow through a turn.
      const h0 = P.lastHeading, h1 = Math.atan2(lane.line[1][0] - lane.line[0][0], lane.line[1][1] - lane.line[0][1]);
      const turn = Math.abs(angle(h1 - h0));
      if (turn > 0.35) P.slow.push({ s0: base - 8, s1: acc, v: turn > 1.2 ? 4.2 : 6.5 });
    }
    // Distance along the path of the lane's first point (where the curve ends).
    const off = P.len.length ? P.len[P.len.length - 1] : 0;
    for (let i = start; i < lane.line.length; i++) {
      P.pts.push(lane.line[i]);
      P.len.push(off + lane.len[i]);
    }
    for (const st of lane.stops) P.stops.push({ s: off + st.s, light: st.light });
    P.limits.push({ s: off, v: lane.v });
    const n = lane.line.length;
    P.lastHeading = Math.atan2(lane.line[n - 1][0] - lane.line[n - 2][0], lane.line[n - 1][1] - lane.line[n - 2][1]);
    P.lane = lane;
  };
  // The next lane at a node: any way out but back the way we came.
  const nextLane = (lane) => {
    const outs = lane.to.out.filter((o) => o.t !== lane.t);
    if (!outs.length) return null;
    return outs[Math.floor(Math.random() * outs.length)];
  };
  const sample = (P, s) => {
    let i = P.cursor || 1;
    while (i < P.len.length - 1 && P.len[i] < s) i++;
    while (i > 1 && P.len[i - 1] > s) i--;
    P.cursor = i;
    const a = P.pts[i - 1], b = P.pts[i];
    const l = P.len[i] - P.len[i - 1] || 1;
    const t = Math.min(1, Math.max(0, (s - P.len[i - 1]) / l));
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  // Drop the points far behind, keep a few lanes ahead.
  const extend = (c) => {
    const P = c.path;
    while (P.len[P.len.length - 1] - c.s < 60) {
      const n = nextLane(P.lane);
      if (!n) return false;
      pushLane(c, n, true);
    }
    let k = 0;
    while (k < P.len.length - 2 && P.len[k + 1] < c.s - 20) k++;
    if (k > 0) {
      P.pts.splice(0, k);
      P.len.splice(0, k);
      P.cursor = 1;
    }
    P.stops = P.stops.filter((st) => st.s > c.s - 5);
    P.slow = P.slow.filter((q) => q.s1 > c.s);
    while (P.limits.length > 1 && P.limits[1].s < c.s) P.limits.shift();
    return true;
  };

  const place = (c, near, min) => {
    for (let tries = 0; tries < 40; tries++) {
      const lane = lanes[Math.floor(Math.random() * lanes.length)];
      const s = Math.random() * lane.L;
      c.path = { pts: [], len: [], stops: [], slow: [], limits: [], lane: null, cursor: 1, lastHeading: 0 };
      pushLane(c, lane, false);
      const [x, z] = sample(c.path, s);
      const d = Math.hypot(x - near.x, z - near.z);
      if (d < min || d > FAR) continue;
      // Room around: a car behind must be able to brake.
      if (cars.some((o) => o !== c && o.live && (o.x - x) ** 2 + (o.z - z) ** 2 < 625)) continue;
      c.s = s;
      if (!extend(c)) continue;
      c.speed = lane.v * 0.7;
      c.live = true;
      c.wait = 0;
      c.v.mesh.visible = true;
      c.x = x; c.z = z;
      const [x2, z2] = sample(c.path, s + 2);
      c.h = Math.atan2(x2 - x, z2 - z);
      return true;
    }
    c.live = false;
    c.v.mesh.visible = false;
    c.box.move(0, -500, 0, 0, 0);
    return false;
  };

  // --- driving ------------------------------------------------------------------
  const ahead = (c, x, z, fx, fz, ox, oz, halfW = 1.4) => {
    const dx = ox - x, dz = oz - z;
    const along = dx * fx + dz * fz;
    if (along <= 0) return Infinity;
    const lat = Math.abs(-dx * fz + dz * fx);
    return lat < halfW ? along : Infinity;
  };
  // Where two paths meet in the next metres: the indices of the samples
  // (STEP apart, from the car) that come within 2 m, or null.
  const STEP = 2, N = 8;
  const pa = new Float32Array(N * 2), pb = new Float32Array(N * 2);
  const fill = (c, out) => {
    const end = c.path.len[c.path.len.length - 1];
    for (let i = 0; i < N; i++) {
      const [x, z] = sample(c.path, Math.min(end, c.s + i * STEP));
      out[2 * i] = x;
      out[2 * i + 1] = z;
    }
  };
  const meet = (c, o) => {
    fill(c, pa);
    fill(o, pb);
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        if ((pa[2 * i] - pb[2 * j]) ** 2 + (pa[2 * i + 1] - pb[2 * j + 1]) ** 2 < 4) return [i, j];
      }
    }
    return null;
  };
  let spawned = false;
  let time = 0;
  const update = (dt, pos, now, player = {}) => {
    time = now;
    if (!spawned) {
      for (const c of cars) place(c, pos, 12);
      spawned = true;
    }
    for (const c of cars) {
      if (!c.live) {
        if (Math.random() < 0.02) place(c, pos, NEAR);
        continue;
      }
      const P = c.path;
      const fx = Math.sin(c.h), fz = Math.cos(c.h);
      // The speed wanted: the limit, slower in turns, stopped at red lights,
      // behind the car in front, before the player.
      let want = P.limits[0]?.v ?? 8;
      c.why = '';
      for (const q of P.slow) if (c.s > q.s0 - 15 && c.s < q.s1) want = Math.min(want, q.v);
      const stopAt = (gap) => Math.sqrt(Math.max(0, 2 * BRAKE * 0.8 * Math.max(0, gap)));
      for (const st of P.stops) {
        const gap = st.s - c.s;
        if (gap < -0.5 || gap > 45) continue;
        const state = signalState(st.light.ry, time);
        // Amber: stop if there is room to.
        if (state === 'red' || (state === 'amber' && gap > (c.speed * c.speed) / (2 * BRAKE))) { want = Math.min(want, stopAt(gap - 0.5)); c.why = 'feu'; }
        break;
      }
      let gapCar = Infinity;
      for (const o of cars) {
        if (o === c || !o.live) continue;
        const dx = o.x - c.x, dz = o.z - c.z;
        if (dx * dx + dz * dz > 900) continue;
        const along = dx * fx + dz * fz, lat = Math.abs(-dx * fz + dz * fx);
        // The car in front, whatever its way but head on.
        const cos = Math.cos(o.h - c.h);
        if (along > 0 && lat < (along < 6 ? 2.2 : 1.5) && cos > -0.7) {
          // Across each other's way, each in front of the other: one goes.
          const ofx = Math.sin(o.h), ofz = Math.cos(o.h);
          const back = -dx * ofx - dz * ofz, blat = Math.abs(dx * ofz - dz * ofx);
          const mutual = cos < 0.7 && back > 0 && blat < (back < 6 ? 2.2 : 1.5);
          if ((!mutual || o.i < c.i) && along - (c.v.def.len + o.v.def.len) / 2 < gapCar) { gapCar = along - (c.v.def.len + o.v.def.len) / 2; c.by = 'av' + o.i; }
          continue;
        }
        // Paths meeting ahead (a merge, a junction): one gives way.
        if (dx * dx + dz * dz > 400) continue;
        const k = meet(c, o);
        if (!k) continue;
        const [mine, theirs] = k;
        const meIn = mine <= 1, itIn = theirs <= 1;
        if (((itIn && !meIn) || (o.i < c.i && !(meIn && !itIn))) && mine * STEP - 4 < gapCar) { gapCar = mine * STEP - 4; c.by = 'x' + o.i; }
      }
      for (const p of [player.walker, player.car]) {
        if (!p) continue;
        const g = ahead(c, c.x, c.z, fx, fz, p.x, p.z, p.r ?? 1.6) - c.v.def.len / 2 - (p.half ?? 0.5);
        if (g < gapCar) { gapCar = g; c.by = 'joueur'; }
      }
      if (gapCar < 40 && stopAt(gapCar - 2.5) < want) { want = stopAt(gapCar - 2.5); c.why = 'file'; }
      const a = want > c.speed ? ACCEL : want < c.speed - 3 ? HARD : BRAKE;
      const prev = c.speed;
      c.speed = want > c.speed ? Math.min(want, c.speed + a * dt) : Math.max(want, c.speed - a * dt);
      c.speed = Math.max(0, c.speed);
      c.s += c.speed * dt;
      if (!extend(c) && c.s > P.len[P.len.length - 1] - 1) { place(c, pos, NEAR); continue; }
      // Stuck too long (not at a light): somewhere else.
      c.wait = c.speed < 0.2 ? c.wait + dt : 0;
      const [x, z] = sample(P, c.s);
      const [x2, z2] = sample(P, c.s + 2.2);
      const [x0, z0] = sample(P, Math.max(P.len[0], c.s - 2.2));
      const d = Math.hypot(x - pos.x, z - pos.z);
      if (d > LOST || (c.wait > 40 && d > NEAR)) { place(c, pos, NEAR); continue; }
      const h = Math.atan2(x2 - x0, z2 - z0);
      const vh = c.v;
      vh.steerAngle = Math.max(-0.5, Math.min(0.5, angle(Math.atan2(x2 - x, z2 - z) - h) * 2));
      vh.x = x; vh.z = z; vh.heading = h;
      vh.vx = Math.sin(h) * c.speed; vh.vz = Math.cos(h) * c.speed;
      vh.brakeLight = c.speed < prev - 0.01 || c.speed < 0.1 ? 1 : 0;
      c.x = x; c.z = z; c.h = h;
      const far = d > 110;
      vh.mesh.visible = !far;
      if (!far) vh.visuals(dt, 0, time);
      // On the ground, along the slope.
      const yf = city.heightAt(x + Math.sin(h) * 1.4, z + Math.cos(h) * 1.4), yb = city.heightAt(x - Math.sin(h) * 1.4, z - Math.cos(h) * 1.4);
      const y = (yf + yb) / 2;
      vh.mesh.position.set(x, y, z);
      vh.mesh.rotation.set(-Math.atan2(yf - yb, 2.8), h, 0);
      c.box.move(x, y, z, h, d < 60 ? dt : 0);
    }
  };

  return {
    group,
    lanes: lanes.length,
    lights: lanes.reduce((n, l) => n + l.stops.length, 0),
    get live() { return cars.filter((c) => c.live).length; },
    cars,
    update,
  };
}
