// Loose objects inside the rooms: cups, trays, chairs, bins, plants, the
// products on the shelves... Each one is a small rigid box with gravity,
// bounces, friction and tumbling. They rest asleep until something touches
// them: the player walking or running into them, a punch, a bullet, another
// object, a customer. G picks one up, a click throws it, E uses it.
//
// Coordinates are local to the room (RoomBuilder.group sits at ox, 0, oz).

import * as THREE from 'three';
import { rand, clamp } from '../util.js';

const GRAV = 9.8;
const CORNERS = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CORNERS.push([x, y, z]);
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const productMats = new Map();

export function makeProp(obj, opts) {
  const half = new THREE.Vector3(...opts.half);
  return {
    obj,
    half,
    rad: (half.x + half.y + half.z) / 3 * 1.15,
    mass: opts.mass ?? 1,
    name: opts.name || 'objet',
    pickable: opts.pickable !== false && (opts.mass ?? 1) <= 9,
    fragile: !!opts.fragile,
    use: opts.use || null,
    onBreak: opts.onBreak || null,
    onWake: opts.onWake || null,
    color: opts.color ?? 0xcccccc,
    vel: new THREE.Vector3(),
    ang: new THREE.Vector3(),
    ext: new THREE.Vector3(half.x, half.y, half.z),
    awake: false,
    sleepT: 0,
    thrown: 0,
    gone: false,
    held: false,
    kind: opts.kind || 'prop',
    data: opts.data || {},
  };
}

function extents(p) {
  let ex = 0, ey = 0, ez = 0;
  const q = p.obj.quaternion;
  for (const c of CORNERS) {
    _v.set(c[0] * p.half.x, c[1] * p.half.y, c[2] * p.half.z).applyQuaternion(q);
    ex = Math.max(ex, Math.abs(_v.x)); ey = Math.max(ey, Math.abs(_v.y)); ez = Math.max(ez, Math.abs(_v.z));
  }
  p.ext.set(ex, ey, ez);
  return p.ext;
}

// Quaternion that puts the face closest to the floor flat on it.
function restingQuat(p, out) {
  const q = p.obj.quaternion;
  let best = 0, bd = -1, sign = 1;
  for (let i = 0; i < 3; i++) {
    _a.copy(AXES[i]).applyQuaternion(q);
    const d = Math.abs(_a.y);
    if (d > bd) { bd = d; best = i; sign = _a.y >= 0 ? 1 : -1; }
  }
  _a.copy(AXES[best]).applyQuaternion(q).multiplyScalar(sign);
  _q2.setFromUnitVectors(_a, _up);
  return out.copy(q).premultiply(_q2);
}

export class PropSystem {
  constructor(game) {
    this.game = game;
    this.held = null;
    this.held = null;
    this.bumpT = 0;
  }

  get room() { return this.game.interior ? this.game.interior.B : null; }

  wake(p, vx = 0, vy = 0, vz = 0, spin = 0) {
    if (p.gone || p.held) return;
    p.vel.x += vx; p.vel.y += vy; p.vel.z += vz;
    if (spin) p.ang.set(p.ang.x + rand.range(-spin, spin), p.ang.y + rand.range(-spin, spin), p.ang.z + rand.range(-spin, spin));
    if (!p.awake) {
      p.awake = true;
      p.sleepT = 0;
      if (p.onWake) p.onWake(this, p);
    }
  }

  // World ↔ room coordinates.
  local(B, x, z) { return { x: x - B.ox, z: z - B.oz }; }

  // ---- Products on shelves: instanced until something knocks them off. --
  detachProduct(B, pr, vx, vy, vz) {
    if (pr.gone) return null;
    pr.gone = true;
    pr.im.setMatrixAt(pr.i, ZERO);
    pr.im.instanceMatrix.needsUpdate = true;
    let mat = productMats.get(pr.color);
    if (!mat) { mat = new THREE.MeshStandardMaterial({ color: pr.color, roughness: 0.6 }); productMats.set(pr.color, mat); }
    const m = new THREE.Mesh(UNIT_BOX, mat);
    m.scale.set(pr.w, pr.h, pr.d);
    m.position.set(pr.x, pr.y, pr.z);
    m.castShadow = true;
    B.group.add(m);
    const p = makeProp(m, { half: [pr.w / 2, pr.h / 2, pr.d / 2], mass: 0.5, name: pr.name || 'un article', color: pr.color, fragile: !!pr.fragile, kind: 'product' });
    B.props.push(p);
    this.wake(p, vx, vy, vz, 6);
    return p;
  }

  knockProducts(B, x, y, z, r, dirX, dirZ, power) {
    let n = 0;
    for (const pr of B.products) {
      if (pr.gone) continue;
      const dx = pr.x - x, dy = pr.y - y, dz = pr.z - z;
      if (dx * dx + dy * dy + dz * dz > r * r) continue;
      // Mostly along the push, scattered sideways so things spill into the aisle.
      const k = rand.range(-0.5, 1.1), sx = rand.range(-0.8, 0.8) * power;
      this.detachProduct(B, pr, dirX * power * k - dirZ * sx, power * rand.range(0.1, 0.5), dirZ * power * k + dirX * sx);
      if (++n > 14) break;
    }
    if (n) this.game.audio.noiseBurst(0.12 + n * 0.02, 900, Math.min(0.3, 0.08 + n * 0.02));
    return n;
  }

  // ---- Hits --------------------------------------------------------------
  // Ray in world space vs props, products and cameras of the current room.
  rayHit(o, d, maxD) {
    const B = this.room;
    if (!B) return null;
    const ox = o.x - B.ox, oy = o.y, oz = o.z - B.oz;
    let best = null, bd = maxD;
    const test = (cx, cy, cz, r) => {
      const lx = ox - cx, ly = oy - cy, lz = oz - cz;
      const b = lx * d.x + ly * d.y + lz * d.z;
      const c = lx * lx + ly * ly + lz * lz - r * r;
      const disc = b * b - c;
      if (disc < 0) return -1;
      const t = -b - Math.sqrt(disc);
      return t >= 0 && t < bd ? t : -1;
    };
    for (const p of B.props) {
      if (p.gone || p.held) continue;
      const pp = p.obj.position;
      const t = test(pp.x, pp.y, pp.z, Math.max(0.08, p.rad));
      if (t >= 0) { bd = t; best = { kind: 'prop', target: p }; }
    }
    for (const pr of B.products) {
      if (pr.gone) continue;
      const t = test(pr.x, pr.y, pr.z, Math.max(pr.w, pr.h) * 0.6);
      if (t >= 0) { bd = t; best = { kind: 'product', target: pr }; }
    }
    for (const c of B.cameras) {
      if (!c.alive) continue;
      const t = test(c.x, c.y, c.z, 0.16);
      if (t >= 0) { bd = t; best = { kind: 'camera', target: c }; }
    }
    if (!best) return null;
    return { ...best, dist: bd, point: o.clone().addScaledVector(d, bd) };
  }

  shot(hit, dir, dmg) {
    const B = this.room, g = this.game;
    if (!B) return;
    if (hit.kind === 'prop') {
      const p = hit.target;
      g.effects.sparks(hit.point, p.color, 5);
      if (p.fragile || (p.data.hp !== undefined && (p.data.hp -= dmg) <= 0)) { this.breakProp(B, p); return; }
      const k = clamp(dmg * 0.25 / Math.sqrt(p.mass), 0.5, 9);
      this.wake(p, dir.x * k, Math.abs(dir.y) * k + k * 0.3, dir.z * k, 10);
    } else if (hit.kind === 'product') {
      const pr = hit.target;
      g.effects.sparks(hit.point, pr.color, 6);
      const k = clamp(dmg * 0.3, 2, 9);
      this.detachProduct(B, pr, dir.x * k, 1.5, dir.z * k);
      this.knockProducts(B, pr.x, pr.y, pr.z, 0.35, dir.x, dir.z, 2.5);
    } else if (hit.kind === 'camera') {
      const c = hit.target;
      c.alive = false;
      g.effects.sparks(hit.point, 0xffe0a0, 10);
      g.audio.noiseBurst(0.2, 2600, 0.2, 0.6, 'highpass');
      c.mesh.removeFromParent();
      const dome = new THREE.Mesh(c.mesh.geometry, c.mesh.material);
      dome.position.set(c.x, c.y - 0.08, c.z);
      B.group.add(dome);
      const p = makeProp(dome, { half: [0.1, 0.05, 0.1], mass: 0.5, name: 'une caméra cassée', color: 0x111111 });
      B.props.push(p);
      this.wake(p, dir.x * 2, 0, dir.z * 2, 8);
      if (B.cameras.every((q) => !q.alive)) {
        B.camerasDown = true;
        g.hud.toast('Toutes les caméras sont HS : la police n’aura pas d’images.');
      } else g.hud.toast('Caméra détruite.');
    }
  }

  punch(pl, fx, fz) {
    const B = this.room;
    if (!B) return false;
    const lx = pl.x - B.ox + fx * 0.75, lz = pl.z - B.oz + fz * 0.75;
    let hitSomething = false;
    for (const p of B.props) {
      if (p.gone || p.held) continue;
      const pp = p.obj.position;
      const dx = pp.x - lx, dz = pp.z - lz;
      if (dx * dx + dz * dz > 0.55 * 0.55 + p.rad * p.rad || pp.y > 1.9) continue;
      const k = 4.5 / Math.sqrt(p.mass);
      this.wake(p, fx * k, 1.2 + k * 0.25, fz * k, 7);
      if (p.fragile && rand() < 0.5) this.breakProp(B, p);
      hitSomething = true;
    }
    if (this.knockProducts(B, lx, 1.1, lz, 0.55, fx, fz, 3)) hitSomething = true;
    if (hitSomething) this.game.audio.punch();
    return hitSomething;
  }

  breakProp(B, p) {
    if (p.gone) return;
    const g = this.game;
    p.gone = true;
    if (this.held === p) this.held = null;
    p.obj.removeFromParent();
    const w = p.obj.position;
    const wp = new THREE.Vector3(w.x + B.ox, w.y, w.z + B.oz);
    g.effects.sparks(wp, p.color, 12);
    g.audio.noiseBurst(0.25, 3200, 0.22, 0.5, 'highpass');
    if (p.onBreak) p.onBreak(this, p, wp);
  }

  // ---- Carrying and throwing ---------------------------------------------
  nearestPickable(B, x, z, maxD = 1.35) {
    let best = null, bd = maxD;
    for (const p of B.props) {
      if (p.gone || p.held || !p.pickable) continue;
      const pp = p.obj.position;
      if (pp.y > 2.1) continue;
      const d = Math.hypot(pp.x - x, pp.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  nearestUsable(B, x, z, maxD = 1.35) {
    let best = null, bd = maxD;
    for (const p of B.props) {
      if (p.gone || p.held || !p.use) continue;
      if (p.use.cond && !p.use.cond(this, p)) continue;
      const pp = p.obj.position;
      const d = Math.hypot(pp.x - x, pp.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best ? { prop: best, d: bd } : null;
  }

  pickUp(p) {
    if (this.held) this.drop();
    p.held = true;
    p.awake = false;
    p.vel.set(0, 0, 0); p.ang.set(0, 0, 0);
    this.held = p;
    this.game.audio.pickup();
  }

  drop() {
    const p = this.held;
    if (!p) return;
    p.held = false;
    this.held = null;
    this.wake(p, 0, 0.5, 0, 1);
  }

  throw() {
    const p = this.held, g = this.game;
    if (!p) return;
    const d = new THREE.Vector3();
    g.camera.getWorldDirection(d);
    const sp = clamp(13 / Math.sqrt(p.mass), 5, 14);
    p.held = false;
    this.held = null;
    p.thrown = 1.5;
    p.vel.set(0, 0, 0);
    this.wake(p, d.x * sp, d.y * sp + 2.2, d.z * sp, 9);
    g.player.punchT = 0.3;
    g.audio.noiseBurst(0.15, 600, 0.15);
  }

  carry(B, pl) {
    const p = this.held;
    if (!p || p.gone) { this.held = null; return; }
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    const reach = 0.42 + Math.max(p.half.x, p.half.z);
    p.obj.position.set(pl.x - B.ox + fx * reach, pl.y + 1.0 + (p.mass > 3 ? 0.15 : 0), pl.z - B.oz + fz * reach);
    p.obj.quaternion.setFromAxisAngle(_up, pl.heading);
  }

  // ---- Simulation --------------------------------------------------------
  update(dt) {
    const B = this.room, g = this.game;
    if (!B) return;
    const pl = g.player;
    if (this.held) this.carry(B, pl);
    this.bumpT -= dt;
    // Bodies walking into things push them.
    const pushers = [];
    if (!pl.dead && !pl.vehicle && !pl.busy) pushers.push({ x: pl.x - B.ox, z: pl.z - B.oz, vx: pl.vx || 0, vz: pl.vz || 0, sp: pl.speed || 0, y: pl.y || 0, player: true });
    for (const n of g.interiors.npcs) {
      const p = n.ped;
      if (p.dead || p.inVehicle) continue;
      if ((p.speed || 0) < 0.3) continue;
      pushers.push({ x: p.x - B.ox, z: p.z - B.oz, vx: Math.sin(p.heading) * p.speed, vz: Math.cos(p.heading) * p.speed, sp: p.speed, y: 0 });
    }
    for (const p of B.props) {
      if (p.gone || p.held) continue;
      const pp = p.obj.position;
      const e = p.awake ? p.ext : extents(p);
      if (pp.y - e.y > 1.3) continue;
      for (const b of pushers) {
        if (pp.y + e.y < b.y + 0.03) continue;
        const dx = pp.x - b.x, dz = pp.z - b.z;
        const reach = Math.max(e.x, e.z) * 0.85 + 0.3;
        const d2 = dx * dx + dz * dz;
        if (d2 > reach * reach) continue;
        const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d;
        const heavy = p.mass >= 4;
        const along = b.vx * nx + b.vz * nz;
        if (along < 0.2 && p.mass > 20) continue;
        pp.x += nx * (reach - d); pp.z += nz * (reach - d);
        const k = heavy ? 0.7 : 1.2;
        const kick = b.player && b.sp > 5 && p.mass < 3;
        this.wake(p, nx * Math.max(0, along) * k + b.vx * 0.2, kick ? 1.8 : 0.3, nz * Math.max(0, along) * k + b.vz * 0.2, kick ? 8 : 2);
        if (b.player && b.sp > 3 && this.bumpT <= 0) { this.bumpT = 0.25; g.audio.noiseBurst(0.06, heavy ? 250 : 900, 0.12); }
      }
    }
    // Running into shelves knocks the products off.
    if (pushers.length && pushers[0].player && pushers[0].sp > 5) {
      const b = pushers[0], l = Math.hypot(b.vx, b.vz) || 1;
      this.knockProducts(B, b.x + (b.vx / l) * 0.45, 1.0, b.z + (b.vz / l) * 0.45, 0.5, b.vx / l, b.vz / l, 2.5);
    }
    // Integrate the awake ones, in small steps.
    const awake = B.props.filter((p) => p.awake && !p.gone && !p.held);
    if (!awake.length) return;
    const n = Math.min(4, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let s = 0; s < n; s++) for (const p of awake) this.step(B, p, h);
    this.collideProps(B, awake);
    for (const p of awake) if (p.thrown > 0) this.thrownHits(B, p, dt);
  }

  step(B, p, dt) {
    const pos = p.obj.position, vel = p.vel, g = this.game;
    vel.y -= GRAV * dt;
    pos.addScaledVector(vel, dt);
    const w = p.ang.length();
    if (w > 1e-3) {
      _q.setFromAxisAngle(_a.copy(p.ang).divideScalar(w), w * dt);
      p.obj.quaternion.premultiply(_q);
    }
    const e = extents(p);
    let grounded = false, impact = 0;
    // Floor.
    if (pos.y - e.y < 0) {
      pos.y = e.y;
      impact = Math.max(impact, -vel.y);
      grounded = true;
    }
    // Furniture, walls, counters.
    for (const st of B.statics) {
      const px = Math.min(pos.x + e.x - st.x0, st.x1 - (pos.x - e.x));
      if (px <= 0) continue;
      const pz = Math.min(pos.z + e.z - st.z0, st.z1 - (pos.z - e.z));
      if (pz <= 0) continue;
      const py = Math.min(pos.y + e.y - st.y0, st.y1 - (pos.y - e.y));
      if (py <= 0) continue;
      if (py <= px && py <= pz) {
        if (pos.y > (st.y0 + st.y1) / 2) {
          pos.y += st.y1 - (pos.y - e.y);
          impact = Math.max(impact, -vel.y);
          grounded = true;
        } else {
          pos.y -= pos.y + e.y - st.y0;
          if (vel.y > 0) vel.y = -vel.y * 0.3;
        }
      } else if (px < pz) {
        const dir = pos.x < (st.x0 + st.x1) / 2 ? -1 : 1;
        pos.x += dir * px;
        if (vel.x * dir < 0) { const k = Math.abs(vel.x); vel.x = -vel.x * 0.35; this.sideHit(B, p, st, k, pos.x - dir * e.x, pos.z); }
      } else {
        const dir = pos.z < (st.z0 + st.z1) / 2 ? -1 : 1;
        pos.z += dir * pz;
        if (vel.z * dir < 0) { const k = Math.abs(vel.z); vel.z = -vel.z * 0.35; this.sideHit(B, p, st, k, pos.x, pos.z - dir * e.z); }
      }
    }
    if (grounded) {
      if (impact > 1.4) {
        vel.y = impact * 0.28;
        p.ang.x += rand.range(-1, 1) * impact * 0.5; p.ang.z += rand.range(-1, 1) * impact * 0.5;
        if (impact > 3) g.audio.noiseBurst(0.05 + Math.min(0.1, p.mass * 0.02), p.mass > 3 ? 220 : 700, Math.min(0.25, impact * 0.03));
        if (p.fragile && impact > 5) { this.breakProp(B, p); return; }
      } else {
        vel.y = Math.max(0, vel.y);
      }
      const f = Math.exp(-6 * dt);
      vel.x *= f; vel.z *= f;
      p.ang.multiplyScalar(Math.exp(-4 * dt));
      // Tip over onto a face.
      restingQuat(p, _q);
      p.obj.quaternion.slerp(_q, Math.min(1, dt * (p.ang.lengthSq() < 4 ? 7 : 2)));
      if (vel.lengthSq() < 0.02 && p.ang.lengthSq() < 0.05) {
        p.sleepT += dt;
        if (p.sleepT > 0.35) {
          p.obj.quaternion.copy(restingQuat(p, _q));
          extents(p);
          p.awake = false;
          vel.set(0, 0, 0); p.ang.set(0, 0, 0);
          p.thrown = 0;
        }
      } else p.sleepT = 0;
    } else {
      p.ang.multiplyScalar(Math.exp(-0.3 * dt));
    }
    // Lost through a wall somehow: put it back.
    if (pos.y < -2 || Math.abs(pos.x) > B.W / 2 + 2 || pos.z < -1 || pos.z > B.D + 2) { pos.set(0, 1, 2); vel.set(0, 0, 0); }
  }

  // Something flying into furniture knocks products off it.
  sideHit(B, p, st, k, x, z) {
    if (k > 3.5) this.knockProducts(B, x, p.obj.position.y, z, 0.35, p.vel.x / (k || 1), p.vel.z / (k || 1), k * 0.4);
    if (k > 3) this.game.audio.noiseBurst(0.06, p.mass > 3 ? 250 : 800, Math.min(0.2, k * 0.025));
    if (p.fragile && k > 6) this.breakProp(B, p);
  }

  collideProps(B, awake) {
    for (const p of awake) {
      if (p.gone) continue;
      const a = p.obj.position;
      for (const q of B.props) {
        if (q === p || q.gone || q.held) continue;
        const b = q.obj.position;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const min = (p.rad + q.rad) * 0.75;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.01;
        const nx = dx / d, ny = dy / d, nz = dz / d;
        const over = min - d;
        const wa = q.mass / (p.mass + q.mass), wb = 1 - wa;
        a.x -= nx * over * wa; a.y -= ny * over * wa * 0.5; a.z -= nz * over * wa;
        b.x += nx * over * wb; b.y += ny * over * wb * 0.5; b.z += nz * over * wb;
        const rel = (p.vel.x - q.vel.x) * nx + (p.vel.y - q.vel.y) * ny + (p.vel.z - q.vel.z) * nz;
        if (rel <= 0) continue;
        const j = (1.3 * rel) / (1 / p.mass + 1 / q.mass);
        p.vel.x -= (j / p.mass) * nx; p.vel.y -= (j / p.mass) * ny; p.vel.z -= (j / p.mass) * nz;
        this.wake(q, (j / q.mass) * nx, (j / q.mass) * ny, (j / q.mass) * nz, Math.min(6, rel * 2));
      }
    }
  }

  // A thrown object hitting someone.
  thrownHits(B, p, dt) {
    const g = this.game;
    p.thrown -= dt;
    const sp = p.vel.length();
    if (sp < 3) return;
    const pp = p.obj.position;
    for (const n of g.interiors.npcs) {
      const ped = n.ped;
      if (ped.dead) continue;
      const dx = ped.x - B.ox - pp.x, dz = ped.z - B.oz - pp.z;
      if (dx * dx + dz * dz > (0.4 + p.rad) ** 2 || pp.y > 1.9) continue;
      ped.damage(Math.round(4 + sp * Math.sqrt(p.mass) * 1.2), 'player', 'assault');
      g.audio.punch();
      p.vel.x *= -0.3; p.vel.z *= -0.3;
      p.thrown = 0;
      g.interiors.alarm(1, 'agression');
      if (p.fragile) this.breakProp(B, p);
      return;
    }
  }
}
