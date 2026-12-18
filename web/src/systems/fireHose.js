// The fire engine's roof monitor, as the big open-world games have it:
// whoever drives a « fourgon-pompe » of the sapeurs-pompiers (or rides
// beside Jo at its wheel) works the « lance canon » on its roof.
//  - aim with the camera (right click to look along it), left click to
//    let the water go: a real stream that arcs, falls short and splashes,
//    1 000 litres a minute out of a 3 000 litre tank (a French FPT's);
//  - the water knocks people off their feet (an assault, for the police),
//    shoves cars and scooters, puts out fires: molotov flames, burning
//    people, a car about to go up, a wreck burning on;
//  - the tank is filled again at the city's real fire hydrants (E by one,
//    stopped), the hose run from the red post to the engine;
//  - the engines stand at the Lyon-Corneille fire station, 78 rue Pierre
//    Corneille (3e): one waits at the kerb in front;
//  - siren on (H) in an engine, wanted by nobody: the CTA-CODIS gives him
//    the calls (GTA's firefighter missions). Bins and cars burning round
//    a real street, against the clock; each call put out pays and the next
//    has one fire more. Five calls in a row: the firemen's fire-proof kit,
//    flames do him no harm any more.

import * as THREE from 'three';
import { Vehicle } from '../entities/vehicle.js';
import { T } from '../world/grid.js';
import { reliefAt } from '../world/relief.js';
import { makeRng, dist, clamp, wrapAngle, formatMoney } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xf12e0a);

const TANK = 3000; // (litres: a fourgon pompe-tonne)
const FLOW = 1000 / 60; // (litres a second through the monitor: 1 000 L/min)
const FILL = 2000 / 60; // (from a hydrant, both outlets)
const V0 = 27; // (m/s at the nozzle)
const DRAG = 0.3; // (the stream breaking up in the air)
const GRAV = 9.8;
const TURN = 2.4; // (rad/s the turntable turns)
const PITCH_MIN = -0.38, PITCH_MAX = 0.8;
const CAP = 1400; // (droplets)
const RATE = 300; // (droplets a second out of the nozzle: close enough to read as one stream)
const STATION = { x: 644.6, z: -31.6, street: 'Rue Pierre Corneille', num: '78', name: 'Lyon-Corneille' };
const STATION_R = 260; // (its engine put at the kerb within this of him)
const PROOF_AT = 5; // (calls in a row before the fire-proof kit)
const CAR_TYPES = ['citadine', 'berline', 'citadine', 'utilitaire'];

export const WATER_VERT = `attribute float aA; attribute float aS;
  uniform float uScale;
  varying float vA;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float px = aS * uScale / max(-mv.z, 0.5);
    vA = aA * clamp(px * 0.25, 0.0, 1.0);
    gl_PointSize = clamp(px, 1.5, 90.0);
  }`;
export const WATER_FRAG = `uniform vec3 uCol;
  varying float vA;
  void main(){
    vec2 d = gl_PointCoord - 0.5;
    float r2 = dot(d, d) * 4.0;
    if (r2 >= 1.0 || vA < 0.01) discard;
    float a = (1.0 - r2) * (0.55 + 0.45 * exp(-r2 * 3.0));
    gl_FragColor = vec4(uCol * (0.85 + 0.25 * exp(-r2 * 5.0)), a * vA);
  }`;

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _size = new THREE.Vector2();

export class FireHose {
  constructor(game) {
    this.game = game;
    this.pts = null;
    this.on = false; // (water going out this frame)
    this.aim = null; // { yaw, pitch } wanted, world
    this.path = []; // the stream as points (x, y, z), nozzle to where it lands
    this.station = null;
    this.engine = null; // the station's engine
    this.stationT = 0;
    this.hydrants = null;
    this.hook = null; // { v, h, hose } filling at a hydrant
    this.duty = null;
    this.calls = 0; // in a row
    this.best = 0;
    this.proof = false;
    this.told = false;
    this.dutyTold = false;
    this.stationTold = false;
    this.gone = 0; // (litres used, for the tests)
    this.spawnAcc = 0;
    this.soundK = 0;
    this.stats = { calls: 0, fires: 0, peds: 0, cars: 0, saved: 0, fills: 0 };
  }

  reset() {
    this.endDuty(true);
    this.unhook();
    this.on = false; this.aim = null; this.path.length = 0;
    if (this.pts) { this.life.fill(0); this.pts.visible = false; }
    this.calls = 0;
  }

  load(d) {
    this.reset();
    this.best = (d && d.best) || 0;
    this.proof = !!(d && d.proof);
    this.told = !!(d && d.told);
    this.dutyTold = !!(d && d.dutyTold);
    this.stationTold = !!(d && d.stationTold);
  }

  store() { return { best: this.best, proof: this.proof, told: this.told, dutyTold: this.dutyTold, stationTold: this.stationTold }; }

  // ---- The droplets ----------------------------------------------------------
  ensurePts() {
    if (this.pts) return;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(CAP * 3);
    this.vel = new Float32Array(CAP * 3);
    this.life = new Float32Array(CAP);
    this.max = new Float32Array(CAP);
    this.alpha = new Float32Array(CAP);
    this.size = new Float32Array(CAP);
    this.kind = new Uint8Array(CAP);
    this.wy = new Float32Array(CAP); // (the flat world height; pos holds the drawn one)
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aS', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 900 }, uCol: { value: new THREE.Color(0.8, 0.86, 0.92) } },
      vertexShader: WATER_VERT, fragmentShader: WATER_FRAG,
      transparent: true, depthWrite: false, fog: false,
    });
    const p = new THREE.Points(geo, mat);
    p.frustumCulled = false;
    p.renderOrder = 4;
    p.userData.noBatch = true;
    p.userData.noAO = true;
    p.onBeforeRender = (r, s, cam) => {
      const t = r.getRenderTarget();
      const h = t ? t.height : r.getDrawingBufferSize(_size).y;
      mat.uniforms.uScale.value = h / (2 * Math.tan(((cam.fov || 50) * Math.PI) / 360));
    };
    p.visible = false;
    this.ptsMat = mat;
    this.pts = p;
    this.ri = 0;
    this.game.scene.add(p);
  }

  emit(x, y, z, vx, vy, vz, life, size, kind) {
    const i = this.ri; this.ri = (this.ri + 1) % CAP;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.wy[i] = y;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.max[i] = life; this.size[i] = size; this.kind[i] = kind;
  }

  stepPts(dt) {
    if (!this.pts) return;
    const g = this.game, grid = g.grid;
    const P = this.pos, V = this.vel, L = this.life, A = this.alpha, S = this.size, W = this.wy;
    let alive = 0, splashes = 0;
    const kd = Math.exp(-DRAG * dt);
    for (let i = 0; i < CAP; i++) {
      if (L[i] <= 0) { if (A[i]) A[i] = 0; continue; }
      L[i] -= dt;
      if (L[i] <= 0) { A[i] = 0; continue; }
      alive++;
      const j = i * 3, k = L[i] / this.max[i];
      V[j + 1] -= GRAV * dt;
      V[j] *= kd; V[j + 1] *= kd; V[j + 2] *= kd;
      const x = P[j] + V[j] * dt, z = P[j + 2] + V[j + 2] * dt;
      let y = W[i] + V[j + 1] * dt;
      if (this.kind[i] === 0) {
        // The stream: a solid rope out of the nozzle that spreads and breaks
        // up as it goes; stops on a wall or on the ground.
        const age = this.max[i] - L[i];
        S[i] = Math.min(0.5, 0.12 + age * 0.3);
        A[i] = (age < 0.3 ? 0.72 : 0.72 - Math.min(0.42, (age - 0.3) * 0.7)) * Math.min(1, k * 3);
        const t = grid.type(x, z);
        if (y < 0.05 || (t === T.BUILD && y < 14)) {
          L[i] = 0; A[i] = 0;
          if (splashes < 6 && rnd() < 0.16) {
            splashes++;
            const hx = t === T.BUILD ? P[j] : x, hz = t === T.BUILD ? P[j + 2] : z, hy = Math.max(0.05, y);
            for (let s = 0; s < 2; s++) {
              const a = rnd() * Math.PI * 2, sp = rnd.range(0.8, 2.6);
              this.emit(hx, hy, hz, Math.sin(a) * sp - V[j] * 0.08, rnd.range(1.2, 3.4), Math.cos(a) * sp - V[j + 2] * 0.08, rnd.range(0.35, 0.7), rnd.range(0.25, 0.5), 1);
            }
          }
          continue;
        }
      } else {
        // Spray off where it lands: a mist that grows and fades.
        S[i] += dt * 1.4;
        A[i] = 0.42 * k;
        if (y < 0.03) { y = 0.03; V[j + 1] = 0; V[j] *= 0.5; V[j + 2] *= 0.5; }
      }
      P[j] = x; P[j + 2] = z; W[i] = y;
      P[j + 1] = y + reliefAt(x, z);
    }
    const geo = this.pts.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aA.needsUpdate = true;
    geo.attributes.aS.needsUpdate = true;
    this.pts.visible = alive > 0;
    // (lit like the street: dim at night, a little warm under the lamps)
    const night = clamp((g.sky.night - 0.2) / 0.7, 0, 1);
    this.ptsMat.uniforms.uCol.value.setRGB(0.8 - 0.62 * night, 0.86 - 0.66 * night, 0.92 - 0.7 * night);
  }

  // ---- The monitor ---------------------------------------------------------
  // Where the water leaves (world, flat) and the way it goes.
  nozzle(v, out, dir) {
    const M = v.monitor;
    v.mesh.updateMatrixWorld(true);
    out.set(0, 0, M.reach).applyMatrix4(M.pitch.matrixWorld);
    M.pitch.getWorldQuaternion(_q);
    dir.set(0, 0, 1).applyQuaternion(_q).normalize();
    return out;
  }

  // The low arc from n that reaches (tx, ty, tz): the pitch (with the drag).
  solve(n, tx, ty, tz) {
    const D = Math.hypot(tx - n.x, tz - n.z), H = ty - n.y;
    const at = (th) => {
      let x = 0, y = 0, vx = V0 * Math.cos(th), vy = V0 * Math.sin(th);
      const h = 0.03, kd = Math.exp(-DRAG * h);
      for (let i = 0; i < 160; i++) {
        const px = x, py = y;
        x += vx * h; y += vy * h; vy -= GRAV * h; vx *= kd; vy *= kd;
        if (x >= D) return py + (y - py) * ((D - px) / Math.max(1e-6, x - px));
        if (y < -n.y - 0.3) return -1e9;
      }
      return -1e9;
    };
    let lo = PITCH_MIN, hi = PITCH_MAX;
    if (at(hi) < H) return hi;
    if (at(lo) > H) return lo;
    for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; if (at(m) < H) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  // From the driver's seat (or beside Jo): true when the monitor takes the
  // mouse (Player.updateDriving / updatePassenger skip the drive-by then).
  drive(v, dt) {
    const g = this.game, input = g.input, pl = g.player, M = v.monitor;
    if (!M || v.dead || v.plunge || g.interior) { pl.hoseAim = false; return false; }
    this.ensurePts();
    if (!this.told) {
      this.told = true;
      g.hud.toast('Fourgon-pompe : clic gauche pour la lance canon sur le toit (clic droit pour viser), H pour la sirène : le CTA vous passe les feux. Citerne vide : E à l’arrêt près d’une bouche d’incendie.');
    }
    const aiming = input.aiming(), firing = input.firing() && this.tank > 0;
    pl.hoseAim = aiming || firing;
    if (pl.hoseAim && this.fixAim) this.aim = this.fixAim; // (tests)
    else if (pl.hoseAim) {
      // Where the crosshair is: a ray from the camera, then the arc to it.
      const cam = g.camera;
      cam.getWorldDirection(_d);
      _v.copy(cam.position); _v.y -= g.cam.reliefY || 0;
      const hit = g.weapons.trace(_v.clone().addScaledVector(_d, 2.5), _d.clone(), 75, pl);
      const tx = hit ? hit.point.x : _v.x + _d.x * 75, ty = hit ? hit.point.y : _v.y + _d.y * 75, tz = hit ? hit.point.z : _v.z + _d.z * 75;
      const n = this.nozzle(v, new THREE.Vector3(), _d);
      this.aim = { yaw: Math.atan2(tx - n.x, tz - n.z), pitch: this.solve(n, tx, Math.max(0, ty), tz) };
    }
    // The turntable and the head go round at their own speed.
    if (this.aim) {
      const ly = wrapAngle(this.aim.yaw - v.heading - M.yaw.rotation.y);
      M.yaw.rotation.y = wrapAngle(M.yaw.rotation.y + clamp(ly, -TURN * dt, TURN * dt));
      const lp = -this.aim.pitch - M.pitch.rotation.x;
      M.pitch.rotation.x += clamp(lp, -TURN * 0.6 * dt, TURN * 0.6 * dt);
      if (!pl.hoseAim && Math.abs(ly) < 0.01 && Math.abs(lp) < 0.01) this.aim = null;
    }
    if (input.firing() && this.tank <= 0 && (input.clicked & 1)) { g.audio.dryFire(); g.hud.toast('Citerne vide : E à l’arrêt près d’une bouche d’incendie pour la remplir.'); }
    this.on = firing;
    if (firing) this.spray(v, dt);
    else this.path.length = 0;
    return pl.hoseAim;
  }

  get tank() { const v = this.game.player.vehicle; return v && v.water !== undefined ? v.water : TANK; }

  spray(v, dt) {
    const g = this.game, pl = g.player;
    if (v.water === undefined) v.water = TANK;
    v.water = Math.max(0, v.water - FLOW * dt);
    this.gone += FLOW * dt;
    const n = this.nozzle(v, new THREE.Vector3(), _d);
    const vx = _d.x * V0 + (v.vx || 0), vy = _d.y * V0, vz = _d.z * V0 + (v.vz || 0);
    // Droplets out of the nozzle, a little scattered.
    this.spawnAcc += dt * RATE;
    for (; this.spawnAcc >= 1; this.spawnAcc--) {
      const j = 0.4, f = rnd();
      this.emit(n.x + vx * dt * f, n.y + vy * dt * f, n.z + vz * dt * f, vx + rnd.range(-j, j), vy + rnd.range(-j, j), vz + rnd.range(-j, j), 3, 0.13, 0);
    }
    // The stream as a line of points: what it meets.
    const P = this.path; P.length = 0;
    let x = n.x, y = n.y, z = n.z, sx = vx, sy = vy, sz = vz;
    const h = 0.04, kd = Math.exp(-DRAG * h);
    let end = null;
    for (let i = 0; i < 90; i++) {
      x += sx * h; y += sy * h; z += sz * h; sy -= GRAV * h; sx *= kd; sy *= kd; sz *= kd;
      const t = g.grid.type(x, z);
      if (t === T.BUILD && y < 14) { end = { x: x - sx * h, y, z: z - sz * h, wall: true }; break; }
      if (y <= 0.05) { end = { x, y: 0.05, z, wall: false, water: t === T.WATER }; break; }
      P.push(x, y, z);
    }
    if (!end) end = { x, y, z, wall: false };
    P.push(end.x, end.y, end.z);
    this.end = end;
    this.hits(v, end, sx, sz, dt);
  }

  // What the stream meets: people, cars, fires.
  hits(v, end, dx, dz, dt) {
    const g = this.game, pl = g.player, P = this.path;
    const dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
    x0 -= 3; x1 += 3; z0 -= 3; z1 += 3;
    // (the nearest point of the stream to x, z under a height; -1 if none within r)
    const near = (x, z, r, top) => {
      let best = Infinity;
      for (let i = 0; i < P.length; i += 3) {
        if (P[i + 1] > top) continue;
        const d2 = (P[i] - x) ** 2 + (P[i + 2] - z) ** 2;
        if (d2 < best) best = d2;
      }
      return best < r * r ? Math.sqrt(best) : -1;
    };
    // Where it lands: a wet circle, 2.2 m across.
    const wet = (x, z, r) => Math.hypot(x - end.x, z - end.z) < r;
    for (const q of g.peds.list) {
      if (q.removed || q.inVehicle || q.ally || q === pl || q.x < x0 || q.x > x1 || q.z < z0 || q.z > z1) continue;
      const d = near(q.x, q.z, 0.85, 2.1);
      if (d < 0 && !wet(q.x, q.z, 1.1)) continue;
      if (q.burnT > 0) { q.burnT = 0; this.steam(q.x, 1, q.z, 3); }
      if (q.dead || q.persistent || q.fly || q.rag || (q.hoseT || 0) > g.time) continue;
      q.hoseT = g.time + 1.4;
      // Off his feet, thrown along the water.
      const push = rnd.range(3.2, 4.6);
      q.fly = { vx: ux * push, vz: uz * push, vy: rnd.range(1, 1.8), spin: rnd.range(-3, 3) };
      q.heading = Math.atan2(-ux, -uz);
      q.damage(3, 'player', 'assault');
      this.stats.peds++;
      if (g.audio) g.audio.vocal('scream', q.outfit && q.outfit.female, q.x, q.z, 0.8, q);
    }
    for (const o of g.vehicles) {
      if (o === v || o.removed || o.isBoat || o.x < x0 - 3 || o.x > x1 + 3 || o.z < z0 - 3 || o.z > z1 + 3) continue;
      let inside = o.contains(end.x, end.z, 0.6);
      if (!inside) for (let i = 0; i < P.length; i += 3) if (P[i + 1] < o.def.hgt + 0.3 && o.contains(P[i], P[i + 2], 0.2)) { inside = true; break; }
      if (!inside) continue;
      // A fire in it: the water beats it (a car about to go up is saved).
      if (o.burnTimer > 0 && !o.dead) {
        o.cool = (o.cool || 0) + dt;
        const need = o.dutyFire ? o.dutyFire.max : 1.6;
        if (o.dutyFire) o.dutyFire.hp = Math.max(0, need - o.cool);
        if (Math.random() < dt * 14) this.steam(o.x, 1.4, o.z, 1);
        if (o.cool >= need) {
          o.burnTimer = 0; o.cool = 0; o.heat = 0;
          o.health = Math.max(o.health, o.maxHealth * 0.22);
          this.steam(o.x, 1.2, o.z, 8);
          this.stats.saved++;
        }
      } else if (o.dead && o.wreckFire > 0) {
        o.wreckFire -= dt * 9;
        if (o.dutyFire) o.dutyFire.hp = Math.max(0, o.wreckFire);
        if (Math.random() < dt * 14) this.steam(o.x, 1.4, o.z, 1);
        if (o.wreckFire <= 0) { o.wreckFire = 0; this.steam(o.x, 1.2, o.z, 8); }
      }
      // A shove: light things go, a car slides a little.
      const k = o.def.bike ? 3.2 : o.def.bus || o.def.armored ? 0.12 : 0.55;
      if (o.dyn && g.bodies && g.bodies.dyn) {
        const m = o.dyn.mass || 1200;
        g.bodies.dyn.push(o, ux * m * k * 2.2 * dt, o.def.bike ? m * 1.2 * dt : 0, uz * m * k * 2.2 * dt, o.x - ux * o.halfW * 0.5, 0.9, o.z - uz * o.halfW * 0.5);
      } else if (!o.driver || o.def.bike) { o.vx += ux * k * 2.4 * dt; o.vz += uz * k * 2.4 * dt; o.coastT = Math.max(o.coastT || 0, 0.5); }
      if (!o.hoseHit) { o.hoseHit = true; this.stats.cars++; }
      if (o.ai && o.driver && o.driver !== 'player' && !o.police && o.ai.mode === 'cruise' && rnd() < dt) o.ai.mode = 'panic';
    }
    // Flames on the ground (molotovs, petrol, the calls' bins).
    const C = g.combat;
    if (C && C.fires) for (const f of C.fires) {
      if (f.x < x0 - f.r || f.x > x1 + f.r || f.z < z0 - f.r || f.z > z1 + f.r) continue;
      if (near(f.x, f.z, f.r + 0.8, 2.6) < 0 && !wet(f.x, f.z, f.r + 1.2)) continue;
      if (f.duty) { f.duty.hp -= dt; if (f.duty.hp <= 0) { f.life = Math.min(f.life, 0.6); f.max = 0.6; } }
      else f.life -= dt * 5;
      if (Math.random() < dt * 10) this.steam(f.x, 0.6, f.z, 1);
    }
    // Around where it lands: the curious come to look, the pigeons go.
    this.lookT = (this.lookT || 0) - dt;
    if (this.lookT <= 0) {
      this.lookT = 1.5;
      if (g.pigeons) g.pigeons.scare(end.x, end.z, 14);
      if (!g.police.wanted && g.peds.spectate) g.peds.spectate(end.x, end.z, 26, 1, 8);
    }
  }

  steam(x, y, z, n) {
    const g = this.game;
    for (let i = 0; i < n; i++) g.effects.smoke(new THREE.Vector3(x + rnd.range(-0.6, 0.6), y + rnd() * 0.5, z + rnd.range(-0.6, 0.6)), 0.88, 0.8 + rnd() * 0.5);
    if (n > 3) g.audio.sizzle(1);
  }

  // ---- Hydrants ------------------------------------------------------------
  ensureHydrants() {
    if (this.hydrants) return;
    const F = this.game.world.furniture;
    this.hydrants = (F && F.items && F.items.hydrant) || [];
  }

  hydrantNear(v, r) {
    this.ensureHydrants();
    let best = null, bd = r;
    for (const h of this.hydrants) {
      if (Math.abs(h.x - v.x) > r + 4 || Math.abs(h.z - v.z) > r + 4) continue;
      const d = dist(h.x, h.z, v.x, v.z) - v.halfW;
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  fillTick(v, dt) {
    const g = this.game, input = g.input;
    if (v.water === undefined) v.water = TANK;
    if (this.hook && (this.hook.v !== v || v.speed > 0.6 || dist(v.x, v.z, this.hook.x, this.hook.z) > 1.5)) {
      // (driven off with the hose on: it comes away from the post)
      if (this.hook.v === v && v.speed > 0.6) g.hud.toast('Le tuyau s’arrache de la bouche d’incendie.');
      this.unhook();
    }
    if (!this.hook) {
      if (v.water >= TANK - 1 || v.speed > 0.6) return;
      const h = this.hydrantNear(v, 6);
      if (!h) return;
      if (!g.hud.helpLocked) g.hud.help(`E : brancher la citerne sur la bouche d’incendie (${Math.round(v.water)} / ${TANK} L)`);
      if (input.hit('KeyE')) { input.pressed && input.pressed.delete && input.pressed.delete('KeyE'); this.hookUp(v, h); }
      return;
    }
    v.water = Math.min(TANK, v.water + FILL * dt);
    g.hud.progress(`Remplissage de la citerne · ${Math.round(v.water)} L`, v.water / TANK);
    if (!g.hud.helpLocked) g.hud.help('E : débrancher le tuyau');
    if (input.hit('KeyE') || v.water >= TANK) {
      if (v.water >= TANK) g.hud.toast(`Citerne pleine : ${TANK} litres.`);
      this.unhook();
    }
  }

  hookUp(v, h) {
    const g = this.game;
    // The hose: from the post's outlet to the engine's flank, sagging.
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const side = (h.x - v.x) * rx + (h.z - v.z) * rz > 0 ? 1 : -1;
    const ex = v.x + rx * side * v.halfW, ez = v.z + rz * side * v.halfW;
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, x = h.x + (ex - h.x) * t, z = h.z + (ez - h.z) * t;
      const y = 0.55 * (1 - t) + 0.85 * t - Math.sin(t * Math.PI) * 0.45 + 0.05;
      pts.push(new THREE.Vector3(x, Math.max(0.05, y) + reliefAt(x, z), z));
    }
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.045, 6), new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.8 }));
    mesh.userData.noBatch = true; mesh.castShadow = true;
    g.scene.add(mesh);
    this.hook = { v, h, x: v.x, z: v.z, mesh };
    this.stats.fills++;
    g.audio.door(h.x, h.z);
    g.hud.toast('Tuyau branché : la citerne se remplit (2 000 L/min).');
  }

  unhook() {
    const k = this.hook;
    if (!k) return;
    k.mesh.removeFromParent(); k.mesh.geometry.dispose(); k.mesh.material.dispose();
    this.hook = null;
    this.game.hud.progress(null);
  }

  // ---- The fire station ----------------------------------------------------
  ensureStation() {
    if (this.station) return this.station;
    const g = this.game, W = g.world;
    // (the real door, else its place in the city's frame)
    let d = null;
    for (const o of W.entranceDoors || []) if (o.num === STATION.num && Math.abs(o.x - STATION.x) < 40 && Math.abs(o.z - STATION.z) < 40) { d = o; break; }
    const x = d ? d.x : STATION.x, z = d ? d.z : STATION.z;
    this.station = { x, z, kerb: null };
    return this.station;
  }

  kerb(x, z, r) {
    const grid = this.game.grid;
    return grid.findNearest(x, z, (t, ix, iz) => {
      if (t !== T.ROAD) return false;
      const de = grid.distEdge[iz * grid.w + ix];
      return de >= 1.3 && de <= 2.1 && (!grid.reach || grid.reach[iz * grid.w + ix] === 1);
    }, r);
  }

  stationTick(dt) {
    const g = this.game, pl = g.player, S = this.ensureStation();
    const dp = dist(pl.x, pl.z, S.x, S.z);
    const e = this.engine;
    if (e && (e.removed || e.dead)) this.engine = null;
    if (!this.engine) {
      if (dp > STATION_R || (this.stationT -= dt) > 0) return;
      // (put at the kerb before the door while he is not looking at it)
      if (dp < 45 && g.grid.lineOfSight(pl.x, pl.z, S.x, S.z)) return;
      if (!S.kerb) S.kerb = this.kerb(S.x, S.z, 22);
      const q = S.kerb;
      if (!q) { this.stationT = 30; return; }
      if (g.vehicles.some((o) => dist(o.x, o.z, q.x, q.z) < 7)) { this.stationT = 5; return; }
      const grid = g.grid;
      const gx = grid.distE(q.x + 1, q.z) - grid.distE(q.x - 1, q.z), gz = grid.distE(q.x, q.z + 1) - grid.distE(q.x, q.z - 1);
      const v = new Vehicle('pompiers', q.x, q.z, Math.atan2(gz, -gx), 0xb3121b);
      if (v.samplePoints().some((s) => grid.blocked(s.x, s.z))) {
        v.heading += Math.PI; v.sync();
        if (v.samplePoints().some((s) => grid.blocked(s.x, s.z))) { this.stationT = 30; return; }
      }
      v.parked = true; v.parkedT = g.time;
      v.station = true;
      v.needsWire = false; // (the keys on the dashboard, as in the fire stations)
      v.water = TANK;
      g.addVehicle(v);
      this.engine = v;
      return;
    }
    // Taken away and left: another one stands there once he is far.
    if (e !== pl.vehicle && dist(e.x, e.z, S.x, S.z) > 40 && dp > STATION_R + 40) { this.engine = null; this.stationT = 60; }
    if (!this.stationTold && dp < 35 && !pl.vehicle && e && dist(e.x, e.z, pl.x, pl.z) < 25) {
      this.stationTold = true;
      g.hud.toast(`Caserne ${STATION.name}, 78 rue Pierre Corneille : un fourgon-pompe attend à la porte, la citerne pleine. Les pompiers sont en intervention…`);
    }
  }

  // ---- The calls (GTA's firefighter missions) -------------------------------
  dutyTick(v, dt) {
    const g = this.game, pl = g.player, D = this.duty;
    const able = v && v.def.fire && v.siren && !g.police.wanted && !g.missions.active && !g.interior;
    if (!D) {
      if (v && v.def.fire && v.siren && g.police.wanted && !g.hud.helpLocked) g.hud.help('Le CTA ne passe pas d’appels à un engin que la police recherche : semez-la d’abord.');
      if (!able) { this.armT = 0; return; }
      if (!this.dutyTold) {
        this.dutyTold = true;
        g.hud.toast('Sirène allumée dans un engin des pompiers : le CTA-CODIS vous passe les appels. Coupez la sirène (H) pour finir la garde.');
      }
      if ((this.armT = (this.armT || 0) + dt) < 2.5) return;
      this.armT = 0;
      this.dispatch();
      return;
    }
    // Off duty: siren off, out of an engine too long, wanted.
    if (g.police.wanted) { this.endDuty(false, 'CTA-CODIS : « Engin signalé volé, la police est sur le coup. On vous retire l’intervention. »'); return; }
    if (!pl.vehicle || !pl.vehicle.def.fire) {
      D.outT = (D.outT || 0) + dt;
      if (D.outT > 45) { this.endDuty(false, 'CTA-CODIS : « Plus de nouvelles de l’engin. Intervention réaffectée. »'); return; }
    } else {
      D.outT = 0;
      if (!pl.vehicle.siren) { this.endDuty(false, 'CTA-CODIS : « Bien reçu, fin de garde. »'); return; }
    }
    D.t -= dt;
    g.hud.timer(D.t);
    let left = 0, nearest = null, nd = Infinity;
    for (const f of D.fires) {
      this.fireTick(f, dt);
      if (f.done) continue;
      left++;
      const d = dist(f.x, f.z, pl.x, pl.z);
      if (d < nd) { nd = d; nearest = f; }
    }
    g.hud.objective(left ? `Feux : ${left} à éteindre, ${D.street}` : null);
    if (nearest && (!g.hud.waypoint || Math.abs(g.hud.waypoint.x - nearest.x) > 3 || Math.abs(g.hud.waypoint.z - nearest.z) > 3) && nd > 30) {
      g.hud.waypoint = { x: nearest.x, z: nearest.z }; g.hud.wpRoute = null; g.hud.wpT = 0; D.wp = true;
    }
    if (!left) { this.callDone(); return; }
    if (D.t <= 0) this.endDuty(false, 'CTA-CODIS : « Trop tard, un autre engin a pris le feu. Fin de l’intervention. »');
  }

  dispatch() {
    const g = this.game, pl = g.player, grid = g.grid;
    const F = g.world.furniture, bins = (F && F.items && F.items.bin) || [];
    const level = this.calls + 1, n = Math.min(6, level);
    // A real bin 180-650 m off, on the pavement of a street he can reach.
    let spot = null;
    for (let k = 0; k < 80 && !spot; k++) {
      const b = bins[Math.floor(rnd() * bins.length)];
      if (!b) break;
      const d = dist(b.x, b.z, pl.x, pl.z);
      if (d < 180 || d > 650) continue;
      const q = this.kerb(b.x, b.z, 16);
      if (!q) continue;
      spot = b;
    }
    if (!spot) { this.armT = -10; return; }
    const fires = [];
    // The first: a car if there are two fires or more (or one time in two).
    if (n >= 2 || rnd() < 0.5) fires.push({ kind: 'car', x: spot.x, z: spot.z, hp: 6, max: 6, placed: false, done: false });
    // The others: bins round it.
    const others = bins.filter((b) => b !== spot && dist(b.x, b.z, spot.x, spot.z) < 55).sort(() => rnd() - 0.5);
    if (fires.length < n) fires.push({ kind: 'bin', x: spot.x, z: spot.z, hp: 3.5, max: 3.5, placed: false, done: false });
    for (const b of others) {
      if (fires.length >= n) break;
      if (fires.some((f) => dist(f.x, f.z, b.x, b.z) < 8)) continue;
      fires.push({ kind: 'bin', x: b.x, z: b.z, hp: 3.5, max: 3.5, placed: false, done: false });
    }
    const street = g.police.where(spot.x, spot.z);
    const D = dist(spot.x, spot.z, pl.x, pl.z);
    this.duty = { level, fires, street, t: 40 + D / 9 + fires.length * 18, total: 0 };
    this.stats.calls++;
    const what = fires.some((f) => f.kind === 'car') ? (fires.length > 1 ? 'un véhicule et des poubelles en feu' : 'un véhicule en feu') : fires.length > 1 ? 'des poubelles en feu' : 'un feu de poubelle';
    g.hud.toast(`CTA-CODIS : « Appel ${level}, ${what}, ${street}. Engin disponible, on y va ! »`);
    g.audio.beep();
  }

  fireTick(f, dt) {
    const g = this.game, pl = g.player;
    if (f.done) return;
    const d = dist(f.x, f.z, pl.x, pl.z);
    if (!f.placed) {
      if (d > 230) return;
      f.placed = true;
      if (f.kind === 'bin') {
        // (a fire on the ground of the combat system: it lights people and
        // cars that come too close, and lights the street)
        f.fire = { x: f.x, z: f.z, r: 1.0, life: 1e9, max: 1e9, puffT: 0, from: 'street', interior: null, duty: f };
        g.combat.fires.push(f.fire);
      } else {
        const q = this.kerb(f.x, f.z, 18);
        const grid = g.grid;
        let v = null;
        if (q) {
          const gx = grid.distE(q.x + 1, q.z) - grid.distE(q.x - 1, q.z), gz = grid.distE(q.x, q.z + 1) - grid.distE(q.x, q.z - 1);
          v = new Vehicle(CAR_TYPES[Math.floor(rnd() * CAR_TYPES.length)], q.x, q.z, Math.atan2(gz, -gx) + (rnd() < 0.5 ? 0 : Math.PI));
          if (v.samplePoints().some((s) => grid.blocked(s.x, s.z)) || g.vehicles.some((o) => dist(o.x, o.z, q.x, q.z) < 5)) v = null;
        }
        if (!v) { f.kind = 'bin'; f.placed = false; f.hp = f.max = 3.5; return; }
        v.parked = true; v.parkedT = g.time; v.mission = true;
        v.health = v.maxHealth * 0.3;
        v.burnTimer = 60; v.dutyFire = f;
        g.addVehicle(v);
        f.v = v; f.x = v.x; f.z = v.z;
        f.boom = 50; // (seconds once he is near before it goes up)
      }
    }
    if (f.kind === 'bin') {
      const fi = f.fire;
      if (!g.combat.fires.includes(fi) || fi.life < 5) { f.done = true; this.fireOut(f); return; }
      fi.life = fi.max = 1e9;
      // (smoke that marks it from far off)
      if ((f.smokeT = (f.smokeT || 0) - dt) <= 0 && d < 260) { f.smokeT = 0.25; g.effects.smoke(new THREE.Vector3(f.x, 2.4, f.z), 0.18, 1.5); }
      return;
    }
    const v = f.v;
    if (!v || v.removed) { f.done = true; return; }
    if (!v.dead) {
      if (v.burnTimer <= 0) { f.done = true; v.mission = false; this.fireOut(f); return; }
      // Held burning, then the countdown once he is close.
      if (d < 70 || f.armed) f.armed = true;
      if (f.armed) f.boom -= dt;
      v.burnTimer = Math.max(0.2, f.armed ? f.boom : 60);
      if (f.armed && f.boom < 15 && !f.warned) { f.warned = true; g.hud.toast('La voiture va exploser !'); }
      if ((f.smokeT = (f.smokeT || 0) - dt) <= 0 && d < 260) { f.smokeT = 0.3; g.effects.smoke(new THREE.Vector3(v.x, 2.6, v.z), 0.1, 1.7); }
      return;
    }
    // Gone up: the wreck burns on, still to put out (no bonus for it).
    f.late = true;
    if (!(v.wreckFire > 0)) { f.done = true; v.mission = false; this.fireOut(f); }
  }

  fireOut(f) {
    const g = this.game, D = this.duty;
    this.stats.fires++;
    if (D) D.total++;
    const left = D ? D.fires.filter((o) => !o.done).length : 0;
    if (left) g.hud.toast(`${f.kind === 'car' ? 'Véhicule' : 'Poubelle'} éteint${f.kind === 'car' ? '' : 'e'}. Encore ${left}.`);
  }

  callDone() {
    const g = this.game, D = this.duty;
    const late = D.fires.some((f) => f.late);
    const pay = 120 * D.level + Math.max(0, Math.floor(D.t)) * 2 - (late ? 60 * D.level : 0);
    g.addMoney(Math.max(50, pay));
    g.audio.pass();
    this.calls++;
    this.best = Math.max(this.best, this.calls);
    g.hud.big('FEU ÉTEINT', `Appel ${D.level} · ${formatMoney(Math.max(50, pay))}`, 2.6);
    this.clearDuty();
    if (this.calls >= PROOF_AT && !this.proof) {
      this.proof = true;
      g.hud.toast(`CTA-CODIS : « ${PROOF_AT} interventions d’affilée ! » Les gars de la caserne vous laissent une veste de feu : les flammes ne vous font plus rien.`);
    }
    this.armT = -4; // (the next call a few seconds later)
  }

  endDuty(silent, why) {
    const g = this.game;
    if (!this.duty) return;
    if (!silent && why) { g.hud.toast(why); g.audio.fail(); }
    // (what still burns burns on: bins go out by themselves)
    for (const f of this.duty.fires) {
      if (f.fire) { f.fire.life = Math.min(f.fire.life, 20); f.fire.max = 20; f.fire.duty = null; }
      if (f.v && !f.v.removed) { f.v.mission = false; f.v.dutyFire = null; }
    }
    this.clearDuty();
    this.calls = 0;
  }

  clearDuty() {
    const g = this.game, D = this.duty;
    this.duty = null;
    if (g.hud) { g.hud.timer(null); g.hud.objective(null); if (D && D.wp) g.hud.waypoint = null; }
  }

  // ---- Each frame ----------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player, v = pl.vehicle;
    if (!g.interior) this.stationTick(dt);
    const fire = v && v.def && v.def.fire && v.monitor;
    if (fire) {
      if (v.water === undefined) v.water = TANK;
      if (v.driver === 'player' || !this.on) this.fillTick(v, dt);
      if (!this.hook && (this.on || (this.tankShow = (this.tankShow || 0) - dt) > 0 || v.water < TANK)) g.hud.progress(`Citerne · ${Math.round(v.water)} L`, v.water / TANK);
      if (this.on) this.tankShow = 2;
      this.wasFire = true;
    } else {
      if (this.wasFire) { this.wasFire = false; if (!this.hook) g.hud.progress(null); }
      if (this.hook) this.unhook();
      this.on = false; pl.hoseAim = false;
    }
    if (!this.on) this.path.length = 0;
    this.dutyTick(fire ? v : null, dt);
    if (this.pts && (this.pts.visible || this.on)) this.stepPts(dt);
    // The roar of the water.
    this.soundK += ((this.on ? 1 : 0) - this.soundK) * Math.min(1, dt * 6);
    if (g.audio.hose) g.audio.hose(this.soundK);
    this.on = false; // (drive() sets it again next frame)
  }

  // Flames on the minimap: the call's fires, the fire station.
  drawMinimap(dot, flash) {
    const D = this.duty;
    if (D) for (const f of D.fires) if (!f.done) dot(f.x, f.z, 5, flash ? '#ff5a1a' : '#ffb21a', '#ffffff');
    if (this.station && this.engine && !this.engine.removed && this.engine !== this.game.player.vehicle) dot(this.engine.x, this.engine.z, 3.5, '#d01818', '#ffffff');
  }
}
