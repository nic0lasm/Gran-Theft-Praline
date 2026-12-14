// Pool at Lulu's bar, the bar games of the series: the coin-operated
// English table of French cafés (blackball: 7 reds, 7 yellows, the black,
// 2 € a game in the slot), the balls rolling on the cloth for real (ball on
// ball, the cushions, the six pockets), the rules of the bar (groups taken
// on the first pot, the black last, fouls), and somebody to play: Momo, a
// regular who plays for money, or Jo for the fun of it.
// Controls at the table: mouse or Q/D (A/D) to aim (Shift: finely), the
// click or Space held then let go for the stroke (the power swings), C the
// view from above, F to leave the table (the stake is lost).

import * as THREE from 'three';
import { canvasTex } from './homeDefs.js';
import { clamp, makeRng, formatMoney } from '../util.js';
import { cueSwing } from '../entities/humanoid.js';

// The table (metres): playing area of a 7 ft English table, 2" balls.
export const L = 1.83, W = 0.915, R = 0.0254;
const Y = 0.8; // the cloth
const RAIL = 0.115; // cushion and wooden rail, from the cushion nose out
const RING = 0.42; // where the players stand, out from the rails
const DEC = 0.36; // rolling resistance (m/s²)
const VISC = 0.08; // and a little more at speed (1/s)
const E_BALL = 0.94, E_RAIL = 0.72;
const MOUTH_C = 0.068, MOUTH_M = 0.048; // corner and middle pocket mouths
const CAP_C = 0.056, CAP_M = 0.05;
const POCKETS = [
  [-L / 2, -W / 2, CAP_C], [0, -W / 2 - 0.012, CAP_M], [L / 2, -W / 2, CAP_C],
  [-L / 2, W / 2, CAP_C], [0, W / 2 + 0.012, CAP_M], [L / 2, W / 2, CAP_C],
];
const N = 16; // 0 the white, 1-7 reds, 8-14 yellows, 15 the black
const RED = 1, YELLOW = 2, BLACK = 3;
const KIND = (i) => (i === 0 ? 0 : i < 8 ? RED : i < 15 ? YELLOW : BLACK);
const GROUP = ['', 'rouges', 'jaunes'];
const COLOURS = [0xf2eee2, 0xb5121b, 0xf0bc00, 0x0c0c0c];
const MAX_V = 6.2, MIN_V = 0.35;
const COIN = 2;

// The rack: apex on the foot spot, rows towards the far cushion
// (blackball pattern, the black in the middle of the third row).
const RACK = [[RED], [YELLOW, RED], [RED, BLACK, YELLOW], [YELLOW, RED, YELLOW, RED], [RED, YELLOW, YELLOW, RED, YELLOW]];

const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);

// ---- The table in the bar ---------------------------------------------------------
// Built into Lulu's room (lieuxDefs.comptoir) at local (cx, cz), long side
// along x. Kept on B.pool for the game.
export function poolTable(B, cx, cz) {
  const rng = makeRng(2024);
  const cloth = new THREE.MeshStandardMaterial({ color: 0x1b5c3c, roughness: 0.97, map: canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#7f7f7f'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 9000; k++) { const v = 112 + Math.floor(rng() * 34); c.fillStyle = `rgba(${v},${v},${v},0.5)`; c.fillRect(rng() * w, rng() * h, 1, 1); }
  }) });
  cloth.map.wrapS = cloth.map.wrapT = THREE.RepeatWrapping; cloth.map.repeat.set(3, 1.5);
  cloth.map.colorSpace = THREE.NoColorSpace;
  const wood = B.mat(0x3a1d10, { roughness: 0.38 }), dark = B.mat(0x120c08, { roughness: 0.6 });
  const black = B.mat(0x050505, { roughness: 0.9 }), chrome = B.mat(0xc8c8c8, { metalness: 0.95, roughness: 0.22 });
  const hx = L / 2 + RAIL, hz = W / 2 + RAIL;
  // Cabinet down to the floor (the coin-op kind), a plinth, the slot.
  B.box(cx - hx + 0.1, cz - hz + 0.1, cx + hx - 0.1, cz + hz - 0.1, 0.08, Y - 0.06, wood);
  B.box(cx - hx + 0.16, cz - hz + 0.16, cx + hx - 0.16, cz + hz - 0.16, 0, 0.08, dark, null, false);
  B.solid(cx - hx, cz - hz, cx + hx, cz + hz);
  // The slate under the cloth, the cloth, the pockets.
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(L + 0.04, W + 0.04), cloth);
  bed.rotation.x = -Math.PI / 2; bed.position.set(cx, Y, cz); bed.receiveShadow = true;
  B.group.add(bed);
  for (const [px, pz, r] of POCKETS) {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(r * 0.98, 20), black);
    hole.rotation.x = -Math.PI / 2; hole.position.set(cx + px, Y + 0.0015, cz + pz);
    B.group.add(hole);
  }
  // Cushions (cloth, a little higher than the middle of a ball), broken at the pockets.
  const ch = 0.036, cw = 0.04;
  const cush = (x0, z0, x1, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), ch, Math.abs(z1 - z0)), cloth);
    m.position.set(cx + (x0 + x1) / 2, Y + ch / 2, cz + (z0 + z1) / 2); m.receiveShadow = true; m.castShadow = true;
    B.group.add(m);
  };
  for (const s of [-1, 1]) {
    cush(-L / 2 + MOUTH_C, s * (W / 2 + cw / 2) - cw / 2, -MOUTH_M, s * (W / 2 + cw / 2) + cw / 2);
    cush(MOUTH_M, s * (W / 2 + cw / 2) - cw / 2, L / 2 - MOUTH_C, s * (W / 2 + cw / 2) + cw / 2);
    cush(s * (L / 2 + cw / 2) - cw / 2, -W / 2 + MOUTH_C, s * (L / 2 + cw / 2) + cw / 2, W / 2 - MOUTH_C);
  }
  // Wooden rails on top, the diamonds, chrome corner caps over the pockets.
  const ry0 = Y + ch - 0.004, ry1 = Y + 0.05;
  B.box(cx - hx, cz - hz, cx + hx, cz - W / 2 - cw, ry0 - 0.06, ry1, wood);
  B.box(cx - hx, cz + W / 2 + cw, cx + hx, cz + hz, ry0 - 0.06, ry1, wood);
  B.box(cx - hx, cz - W / 2 - cw, cx - L / 2 - cw, cz + W / 2 + cw, ry0 - 0.06, ry1, wood);
  B.box(cx + L / 2 + cw, cz - W / 2 - cw, cx + hx, cz + W / 2 + cw, ry0 - 0.06, ry1, wood);
  const pearl = B.mat(0xf1ead8, { roughness: 0.3 });
  const dots = [];
  for (const s of [-1, 1]) {
    for (let k = 1; k < 8; k++) if (k !== 4) dots.push([-L / 2 + (k * L) / 8, s * (W / 2 + cw + (RAIL - cw) / 2)]);
    for (let k = 1; k < 4; k++) dots.push([s * (L / 2 + cw + (RAIL - cw) / 2), -W / 2 + (k * W) / 4]);
  }
  const dm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.007, 0.007, 0.002, 8), pearl, dots.length);
  dots.forEach(([x, z], k) => { _m.makeTranslation(cx + x, ry1 + 0.001, cz + z); dm.setMatrixAt(k, _m); });
  B.group.add(dm);
  for (const [px, pz] of POCKETS) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.014, 18, 1, true, 0, Math.PI), chrome);
    cap.position.set(cx + px, ry1 - 0.004, cz + pz);
    cap.rotation.y = Math.atan2(px === 0 ? 0 : Math.sign(px), Math.sign(pz)) + Math.PI / 2;
    B.group.add(cap);
  }
  // The coin slot at the foot end, a chalk cube on the rail.
  const slot = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.16), new THREE.MeshStandardMaterial({ map: canvasTex(128, 86, (c, w, h) => {
    c.fillStyle = '#9a9a9a'; c.fillRect(0, 0, w, h); c.fillStyle = '#222'; c.fillRect(54, 16, 20, 4);
    c.font = 'bold 20px Arial'; c.textAlign = 'center'; c.fillText('2 €', w / 2, 52); c.font = '12px Arial'; c.fillText('PARTIE', w / 2, 72);
  }), metalness: 0.7, roughness: 0.35 }));
  slot.position.set(cx + hx - 0.099, Y - 0.2, cz); slot.rotation.y = Math.PI / 2;
  B.group.add(slot);
  B.box(cx - hx + 0.2, cz + hz - 0.06, cx - hx + 0.222, cz + hz - 0.038, ry1, ry1 + 0.022, B.mat(0x2c6fb0, { roughness: 0.9 }), null, false);
  // The lamp over the table: a long green shade, glowing underneath.
  const shade = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.34), B.mat(0x0f4d2a, { roughness: 0.4, metalness: 0.3 }));
  shade.position.set(cx, Y + 0.95, cz); B.group.add(shade);
  const lamp = [shade];
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 0.28), new THREE.MeshBasicMaterial({ color: 0xfff1cf }));
  glow.rotation.x = Math.PI / 2; glow.position.set(cx, Y + 0.889, cz); B.group.add(glow);
  lamp.push(glow);
  for (const s of [-1, 1]) lamp.push(B.box(cx + s * 0.5 - 0.004, cz - 0.004, cx + s * 0.5 + 0.004, cz + 0.004, Y + 1.01, B.H, chrome, null, false));
  // A rack of cues on the wall behind.
  const cueMesh = makeCue();
  for (let k = 0; k < 4; k++) {
    const c = cueMesh.clone();
    c.position.set(cx + 1.0 + k * 0.09, 0.12, B.W / 2 - 0.05);
    c.quaternion.setFromUnitVectors(_z, _v.set(0.02, 1, 0).normalize());
    B.group.add(c);
  }
  B.box(cx + 0.92, B.W / 2 - 0.09, cx + 1.38, B.W / 2 - 0.01, 1.52, 1.6, wood, null, false);
  // The balls (one instanced mesh, coloured per ball) and two cues in play.
  const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(R, 22, 14), new THREE.MeshStandardMaterial({ roughness: 0.14, metalness: 0 }), N);
  balls.castShadow = true; balls.receiveShadow = true; balls.frustumCulled = false;
  for (let i = 0; i < N; i++) balls.setColorAt(i, new THREE.Color(COLOURS[KIND(i)]));
  B.group.add(balls);
  const cues = [cueMesh.clone(), cueMesh.clone()];
  for (const c of cues) { c.visible = false; B.group.add(c); }
  // The aiming guide (lines over the cloth).
  const guide = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 2 * 20), 3)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }));
  guide.frustumCulled = false; guide.visible = false; guide.renderOrder = 5;
  B.group.add(guide);
  const tbl = { cx, cz, lamp, balls, cues, guide, x: new Float32Array(N), z: new Float32Array(N), on: new Uint8Array(N), sink: new Float32Array(N) };
  rack(tbl, null);
  placeBalls(tbl, B);
  B.pool = tbl;
  return tbl;
}

// A cue: maple shaft, dark butt, white ferrule, blue tip (along +z from the tip).
function makeCue() {
  const g = new THREE.Group();
  const part = (r0, r1, z0, z1, color, rough = 0.45) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, z1 - z0, 10), new THREE.MeshStandardMaterial({ color, roughness: rough }));
    m.rotation.x = Math.PI / 2; m.position.z = (z0 + z1) / 2; m.castShadow = true;
    g.add(m);
  };
  part(0.0055, 0.0055, 0, 0.006, 0x2a5da8, 0.9);
  part(0.0056, 0.0058, 0.006, 0.03, 0xf3f0e6, 0.3);
  part(0.0058, 0.0095, 0.03, 0.95, 0xd9b77c);
  part(0.0095, 0.0145, 0.95, 1.45, 0x2b140b, 0.3);
  return g;
}

function rack(T, rng) {
  T.on.fill(1); T.sink.fill(0);
  const dx = R * Math.sqrt(3) + 0.0003, ax = L / 4;
  let i = { [RED]: 1, [YELLOW]: 8, [BLACK]: 15 };
  RACK.forEach((row, r) => row.forEach((k, j) => {
    const n = i[k]++;
    T.x[n] = ax + r * dx; T.z[n] = (j - (row.length - 1) / 2) * (2 * R + 0.0003);
  }));
  T.x[0] = -L / 2 + 0.36; T.z[0] = rng ? rng.range(-0.08, 0.08) : 0.06;
}

function placeBalls(T, B) {
  for (let i = 0; i < N; i++) {
    const sink = T.sink[i];
    if (!T.on[i] && sink >= 1) { _m.makeScale(0, 0, 0); T.balls.setMatrixAt(i, _m); continue; }
    _m.makeTranslation(T.cx + T.x[i], Y + R - sink * 0.09, T.cz + T.z[i]);
    T.balls.setMatrixAt(i, _m);
  }
  T.balls.instanceMatrix.needsUpdate = true;
  void B;
}

// ---- The game --------------------------------------------------------------------
export class PoolGame {
  constructor(game) {
    this.game = game;
    this.on = false;
    this.rng = makeRng(7331);
    this.vx = new Float32Array(N); this.vz = new Float32Array(N);
    this.el = null;
    this.camP = new THREE.Vector3(); this.camL = new THREE.Vector3();
  }

  // The table's menu: who to play, for how much.
  menu(s) {
    const g = this.game, B = s.current.B;
    if (this.on || !B.pool) return;
    if (g.police.wanted > 0) { g.hud.toast('Lulu : « Un billard ? Avec les flics au cul ? Sors d’ici. »'); return; }
    const momo = s.npcs.find((n) => n.data && n.data.poolMate && !n.ped.dead && n.state !== 'flee' && n.state !== 'cower');
    const P = g.partner, jo = P && P.active && P.indoor === s.current && !P.p.wounded && !P.heistOn ? P.p : null;
    const items = [];
    if (jo) items.push({ label: `Contre ${P.N}, pour le plaisir`, price: COIN, action: () => { g.hud.closeShop(); this.start(s, { ped: jo, name: P.N, jo: true, skill: 0.03 }, 0); return true; } });
    if (momo) {
      for (const bet of [0, 20, 50, 100]) {
        items.push({ label: bet ? `Contre Momo, ${formatMoney(bet)} la partie` : 'Contre Momo, pour l’honneur', price: COIN + bet, action: () => {
          if (g.money < COIN + bet) { g.hud.toast('Momo : « Reviens avec de quoi miser, l’artiste. »'); g.audio.fail(); return false; }
          g.hud.closeShop(); this.start(s, { npc: momo, ped: momo.ped, name: 'Momo', skill: 0.016 + (bet >= 100 ? -0.004 : 0) }, bet); return true;
        } });
      }
    }
    if (!items.length) { g.hud.toast('Personne pour jouer. Les queues attendent au mur.'); return; }
    g.hud.shop('Le billard', `Billard anglais à pièces : 7 rouges, 7 jaunes, la noire en dernier. ${COIN} € la partie dans la fente.${momo ? ' Momo, l’habitué, joue pour de l’argent.' : ''}`, items);
  }

  start(s, mate, bet) {
    const g = this.game, pl = g.player, B = s.current.B, T = B.pool;
    if (g.money < COIN + bet) { g.hud.toast('Pas assez d’argent.'); return; }
    g.addMoney(-(COIN + bet));
    g.audio.cash();
    this.on = true; this.room = s.current; this.s = s; this.B = B; this.T = T;
    this.mate = mate; this.bet = bet;
    this.wanted0 = g.police.wanted; this.hp0 = pl.health;
    this.groups = { pl: 0, mate: 0 };
    this.turn = 'pl'; this.first = true; this.shot = null; this.over = null; this.breakDone = false; this.blockClick = !g.input.locked;
    this.vx.fill(0); this.vz.fill(0);
    rack(T, this.rng);
    this.aim = 0; this.power = 0; this.charging = false; this.chargeT = 0; this.top = false;
    this.phase = 'aim'; this.phaseT = 0; this.strikeT = 0; this.endT = 0; this.plIn = 0; this.mateIn = 0;
    this.aim = Math.atan2(T.x[1] - T.x[0], T.z[1] - T.z[0]);
    this.plT = this.ringParam(T.x[0] - Math.sin(this.aim), T.z[0] - Math.cos(this.aim));
    this.mateT = this.ringParam(mate.ped.x - B.ox - T.cx, mate.ped.z - B.oz - T.cz);
    pl.busy = true; pl.busyAnim = 'idle'; pl.busyK = 0; pl.busySpeed = 0;
    pl.vx = pl.vz = 0;
    if (mate.npc) { mate.npc.state = 'pool'; mate.npc.think = (I, n, dt) => this.npcThink(n, dt); }
    mate.ped.cueK = 0;
    this.camP.copy(g.camera.position);
    _v.set(B.ox + T.cx, Y, B.oz + T.cz); this.camL.copy(_v);
    this.panel(true);
    g.stats.poolGames = (g.stats.poolGames || 0) + 1;
    if (!g.stats.poolTold) { g.stats.poolTold = 1; g.hud.toast('Billard : souris ou Q/D pour viser (Maj : finement), clic ou Espace maintenu puis relâché pour jouer, C : vue de dessus, F : quitter la table.'); }
    this.say(mate.jo ? 'joPoolStart' : null, mate.jo ? null : this.rng.pick(['Momo : « À toi de casser. Et doucement sur le tapis, c’est Lulu qui paie. »', 'Momo : « Casse, petit. On verra ce que t’as dans le bras. »']));
  }

  // Leave the table (won, lost, left, or trouble in the room).
  stop(why) {
    if (!this.on) return;
    const g = this.game, pl = g.player, m = this.mate;
    this.on = false;
    if (why === 'quit' && !this.over) {
      g.hud.toast(this.bet ? `Vous lâchez la queue. Momo empoche les ${formatMoney(this.bet)}.` : 'Vous reposez la queue au râtelier.');
      if (m.jo) this.say('joPoolQuit');
    } else if (why === 'trouble' && !this.over && this.bet) {
      g.addMoney(this.bet);
      g.hud.toast('La partie est interrompue. Momo vous rend la mise.');
    }
    pl.busy = false; pl.busyAnim = undefined; pl.busyHeading = undefined; pl.busyK = 0; pl.busySpeed = 0;
    if (pl.h) { pl.h.root.visible = true; if (pl.h.gripPool) { pl.h.grip = null; pl.h.gripPair = false; pl.h.gripPool = false; } }
    if (m && m.ped && m.ped.h && m.ped.h.gripPool) { m.ped.h.grip = null; m.ped.h.gripPair = false; m.ped.h.gripPool = false; }
    if (m && m.npc) { m.npc.state = 'post'; m.npc.think = null; }
    if (m && m.ped) m.ped.cueK = 0;
    if (this.T) { for (const c of this.T.cues) c.visible = false; this.T.guide.visible = false; for (const l of this.T.lamp) l.visible = true; }
    this.panel(false);
    g.hud.progress(null);
    // (the camera back behind him, looking where he faced)
    if (g.cam) g.cam.yaw = pl.heading + Math.PI;
    this.mate = null;
  }

  // ---- Where the players stand: a ring round the table -----------------------
  ringParam(x, z) {
    const hx = L / 2 + RAIL + RING, hz = W / 2 + RAIL + RING;
    // (the point of the ring on the ray from the middle through x, z)
    const k = Math.min(hx / Math.max(1e-6, Math.abs(x)), hz / Math.max(1e-6, Math.abs(z)));
    const px = x * k, pz = z * k;
    // perimeter coordinate, counter-clockwise from (+hx, -hz)
    if (Math.abs(px - hx) < 1e-4) return pz + hz;
    if (Math.abs(pz - hz) < 1e-4) return 2 * hz + (hx - px);
    if (Math.abs(px + hx) < 1e-4) return 2 * hz + 2 * hx + (hz - pz);
    return 4 * hz + 2 * hx + (px + hx);
  }

  ringPoint(t, out) {
    const hx = L / 2 + RAIL + RING, hz = W / 2 + RAIL + RING, P = 4 * (hx + hz);
    t = ((t % P) + P) % P;
    if (t < 2 * hz) return out.set(hx, 0, t - hz);
    t -= 2 * hz;
    if (t < 2 * hx) return out.set(hx - t, 0, hz);
    t -= 2 * hx;
    if (t < 2 * hz) return out.set(-hx, 0, hz - t);
    t -= 2 * hz;
    return out.set(t - hx, 0, -hz);
  }

  // Where to stand for a shot: behind the white along the line of aim, a
  // comfortable cue's length back, or against the rail and leaning over when
  // the white lies far in; a little left of the line (the cue under the
  // right eye). Table frame; t: the ring coordinate to walk to first.
  standAt(a, out) {
    const T = this.T, bx = T.x[0], bz = T.z[0], dx = Math.sin(a), dz = Math.cos(a);
    const hx = L / 2 + RAIL, hz = W / 2 + RAIL;
    const kx = Math.abs(dx) > 1e-5 ? (dx > 0 ? bx + hx : hx - bx) / Math.abs(dx) : Infinity;
    const kz = Math.abs(dz) > 1e-5 ? (dz > 0 ? bz + hz : hz - bz) / Math.abs(dz) : Infinity;
    const d = Math.max(Math.min(kx, kz) + 0.17, 0.95);
    let x = bx - dx * d + dz * 0.16, z = bz - dz * d - dx * 0.16;
    // (never inside the table's outline)
    const ex = hx + 0.14, ez = hz + 0.14;
    if (Math.abs(x) < ex && Math.abs(z) < ez) { if (ex - Math.abs(x) < ez - Math.abs(z)) x = Math.sign(x || 1) * ex; else z = Math.sign(z || 1) * ez; }
    out.x = x; out.z = z; out.d = d; out.t = this.ringParam(x, z);
    return out;
  }

  standFor(a) { return this.standAt(a, this._st || (this._st = {})).t; }

  // Walk a ring coordinate towards another, the short way round.
  walk(cur, to, dt, speed) {
    const hx = L / 2 + RAIL + RING, hz = W / 2 + RAIL + RING, P = 4 * (hx + hz);
    let d = to - cur;
    d -= Math.round(d / P) * P;
    const step = clamp(d, -speed * dt, speed * dt);
    return { t: cur + step, moving: Math.abs(d) > 0.02, dir: Math.sign(d) };
  }

  // ---- Each frame -------------------------------------------------------------
  update(dt) {
    if (!this.on) return;
    const g = this.game, pl = g.player, I = g.interiors, T = this.T, m = this.mate;
    // Trouble: out of the room, a gun out, the police, hurt, the other one gone.
    if (g.interior !== this.room || !I.current || pl.dead) { this.stop('trouble'); return; }
    if (g.police.wanted > this.wanted0 || I.alarmed || pl.health < this.hp0 - 2 || m.ped.dead || m.ped.removed || m.ped.wounded || (m.npc && (m.npc.state === 'flee' || m.npc.state === 'cower' || m.npc.state === 'hands'))) { this.stop('trouble'); return; }
    if (!this.over && !g.paused && (g.input.hit('KeyF') || g.input.hit('Backspace'))) { this.stop('quit'); return; }
    this.phaseT += dt;
    if (this.phase === 'roll') this.physics(dt);
    else if (this.phase === 'aim') this.playerAim(dt);
    else if (this.phase === 'mate') this.mateTurn(dt);
    else if (this.phase === 'end') { this.endT += dt; if (this.endT > 3.2) { this.stop('end'); return; } }
    if (this.strikeT > 0) this.strikeT = Math.max(0, this.strikeT - dt);
    this.people(dt);
    for (let i = 0; i < N; i++) if (!T.on[i] && T.sink[i] < 1) T.sink[i] = Math.min(1, T.sink[i] + dt * 4);
    placeBalls(T, this.B);
    this.drawCues();
    this.drawGuide();
    this.camera(dt);
    this.panelUpdate();
  }

  // ---- His turn: aim, power, stroke -------------------------------------------
  playerAim(dt) {
    const g = this.game, input = g.input;
    const fine = input.sprint() ? 0.25 : 1;
    // (the test runner plays his shots as the computer would)
    if (this.auto && this.phaseT > 0.5) { const p = this.choose('pl'); this.aim = p.a; this.shoot('pl', p.a, p.v); return; }
    const look = input.look();
    this.aim -= look.dx * 0.32 * fine;
    const ax = input.axis().x;
    this.aim -= ax * dt * 0.55 * fine;
    if (input.hit('KeyC')) this.top = !this.top;
    const mouse = (input.buttons & 1) !== 0;
    // (the click that takes the mouse back is not a stroke)
    if (!mouse) this.blockClick = false;
    else if (!this.charging && !this.lockedPrev) this.blockClick = true;
    this.lockedPrev = input.locked;
    const hold = (mouse && !this.blockClick) || input.key('Space') || (input.pad && input.pad.buttons[7]?.pressed);
    if (hold) {
      if (!this.charging) { this.charging = true; this.chargeT = 0; }
      this.chargeT += dt;
      // (the power swings up and down while held: let go at the right moment)
      const u = (this.chargeT / 1.35) % 2;
      this.power = u < 1 ? u : 2 - u;
    } else if (this.charging) {
      this.charging = false;
      if (this.power > 0.02 && this.phaseT > 0.3) { this.shoot('pl', this.aim, MIN_V + (MAX_V - MIN_V) * this.power * this.power * 0.6 + (MAX_V - MIN_V) * this.power * 0.4); return; }
      this.power = 0;
    }
    g.hud.progress(this.charging ? 'Puissance' : null, this.power);
  }

  shoot(who, a, v) {
    const g = this.game;
    this.vx[0] = Math.sin(a) * v; this.vz[0] = Math.cos(a) * v;
    this.shot = { by: who, first: -1, potted: [], rails: 0, v, isBreak: !this.breakDone };
    this.breakDone = true;
    this.phase = 'roll'; this.phaseT = 0; this.strikeT = 0.35;
    this.lastAim = a;
    this.charging = false; this.power = 0;
    g.hud.progress(null);
    this.clack(Math.min(1, v / 4) * 0.7, 1);
    if (this.first) this.first = false;
  }

  // ---- The balls ------------------------------------------------------------
  physics(dt) {
    const T = this.T, vx = this.vx, vz = this.vz, S = this.shot;
    let vmax = 0;
    for (let i = 0; i < N; i++) if (T.on[i]) vmax = Math.max(vmax, Math.abs(vx[i]) + Math.abs(vz[i]));
    const n = clamp(Math.ceil((vmax * dt) / (R * 0.35)), 1, 60), h = dt / n;
    for (let s = 0; s < n; s++) {
      for (let i = 0; i < N; i++) {
        if (!T.on[i] || (vx[i] === 0 && vz[i] === 0)) continue;
        T.x[i] += vx[i] * h; T.z[i] += vz[i] * h;
      }
      // Ball on ball.
      for (let i = 0; i < N; i++) {
        if (!T.on[i]) continue;
        for (let j = i + 1; j < N; j++) {
          if (!T.on[j]) continue;
          const dx = T.x[j] - T.x[i], dz = T.z[j] - T.z[i], d2 = dx * dx + dz * dz;
          if (d2 >= 4 * R * R || d2 < 1e-12) continue;
          const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
          const rel = (vx[i] - vx[j]) * nx + (vz[i] - vz[j]) * nz;
          const push = (2 * R - d) / 2;
          T.x[i] -= nx * push; T.z[i] -= nz * push; T.x[j] += nx * push; T.z[j] += nz * push;
          if (rel <= 0) continue;
          const imp = (rel * (1 + E_BALL)) / 2;
          vx[i] -= imp * nx; vz[i] -= imp * nz; vx[j] += imp * nx; vz[j] += imp * nz;
          if (S && S.first < 0 && (i === 0 || j === 0)) S.first = i === 0 ? j : i;
          if (rel > 0.05) this.clack(Math.min(1, rel / 3), 0);
        }
      }
      // Cushions, pockets.
      for (let i = 0; i < N; i++) {
        if (!T.on[i]) continue;
        let x = T.x[i], z = T.z[i];
        const ax = Math.abs(x), az = Math.abs(z);
        const corner = ax > L / 2 - MOUTH_C && az > W / 2 - MOUTH_C, middle = ax < MOUTH_M;
        if (!corner) {
          const lim = L / 2 - R;
          if (x > lim) { x = 2 * lim - x; vx[i] = -Math.abs(vx[i]) * E_RAIL; vz[i] *= 0.95; this.rail(i); }
          else if (x < -lim) { x = -2 * lim - x; vx[i] = Math.abs(vx[i]) * E_RAIL; vz[i] *= 0.95; this.rail(i); }
          if (!middle) {
            const lz = W / 2 - R;
            if (z > lz) { z = 2 * lz - z; vz[i] = -Math.abs(vz[i]) * E_RAIL; vx[i] *= 0.95; this.rail(i); }
            else if (z < -lz) { z = -2 * lz - z; vz[i] = Math.abs(vz[i]) * E_RAIL; vx[i] *= 0.95; this.rail(i); }
          }
        }
        T.x[i] = x; T.z[i] = z;
        // (down a pocket: close to its middle, or out past the cushion line in a mouth)
        let best = -1, bd = Infinity;
        for (let k = 0; k < 6; k++) { const p = POCKETS[k], d = Math.hypot(x - p[0], z - p[1]); if (d < bd) { bd = d; best = k; } }
        if (bd < POCKETS[best][2] || ax > L / 2 + R * 0.7 || az > W / 2 + R * 0.7) this.pot(i, best);
      }
    }
    // Rolling resistance.
    let moving = false;
    for (let i = 0; i < N; i++) {
      if (!T.on[i]) { vx[i] = vz[i] = 0; continue; }
      const sp = Math.hypot(vx[i], vz[i]);
      if (sp === 0) continue;
      const ns = sp - (DEC + VISC * sp) * dt;
      if (ns < 0.006) { vx[i] = vz[i] = 0; continue; }
      vx[i] *= ns / sp; vz[i] *= ns / sp;
      moving = true;
    }
    let sinking = false;
    for (let i = 0; i < N; i++) if (!T.on[i] && T.sink[i] < 1) sinking = true;
    if (!moving && !sinking && this.phaseT > 0.4) this.judge();
  }

  rail(i) {
    const sp = Math.hypot(this.vx[i], this.vz[i]);
    if (this.shot && i === 0) this.shot.rails++;
    if (sp > 0.2) this.game.audio.tone(150 + sp * 20, 0.05, Math.min(0.06, sp * 0.02), 'sine');
  }

  pot(i, k) {
    const T = this.T, p = POCKETS[k];
    T.on[i] = 0; T.sink[i] = 0;
    T.x[i] = p[0] * 1.01; T.z[i] = p[1] * 1.01;
    this.vx[i] = this.vz[i] = 0;
    if (this.shot) this.shot.potted.push(i);
    const a = this.game.audio;
    a.tone(120, 0.16, 0.09, 'sine', 0, -40);
    a.noiseBurst(0.07, 600, 0.08);
  }

  clack(k, cue) {
    const a = this.game.audio;
    if (!a.ctx || k < 0.02) return;
    a.tone(cue ? 1900 : 2900 + this.rng() * 500, cue ? 0.03 : 0.045, 0.02 + 0.12 * k, 'sine');
    if (!cue) a.tone(5200, 0.015, 0.02 + 0.05 * k, 'triangle');
    else a.noiseBurst(0.025, 2500, 0.03 + 0.08 * k, 0.8, 'highpass');
  }

  // ---- The rules ------------------------------------------------------------
  mine(who) { return this.groups[who]; }
  left(group) { let n = 0; for (let i = 1; i < 15; i++) if (this.T.on[i] && KIND(i) === group) n++; return n; }

  judge() {
    const g = this.game, T = this.T, S = this.shot, who = S.by, other = who === 'pl' ? 'mate' : 'pl';
    const grp = this.groups[who];
    const cleared = grp && this.left(grp) + S.potted.filter((i) => KIND(i) === grp).length === 0;
    const cue = S.potted.includes(0), black = S.potted.includes(15);
    const fk = S.first >= 0 ? KIND(S.first) : 0;
    let foul = '';
    if (cue) foul = 'la blanche est tombée';
    else if (S.first < 0) foul = 'aucune bille touchée';
    else if (grp && cleared && fk !== BLACK) foul = 'la noire devait être touchée en premier';
    else if (grp && !cleared && fk !== grp) foul = fk === BLACK ? 'la noire touchée en premier' : `les ${GROUP[fk]} touchées en premier`;
    else if (!grp && fk === BLACK) foul = 'la noire touchée en premier';
    // The black: the game ends.
    if (black) {
      if (S.isBreak) {
        // (down on the break: back on its spot)
        T.on[15] = 1; T.sink[15] = 0; T.x[15] = L / 4 + 2 * R * Math.sqrt(3); T.z[15] = 0;
        g.hud.toast('La noire est tombée à la casse : on la replace.');
      } else {
        this.finish(cleared && !foul ? who : other, cleared && !foul ? 'la noire rentrée' : foul ? `la noire rentrée sur une faute (${foul})` : 'la noire rentrée trop tôt');
        return;
      }
    }
    // Groups: the first colour down (no foul) goes to the shooter.
    let gotOwn = false;
    const colours = S.potted.filter((i) => i > 0 && i < 15);
    if (!grp && !foul && colours.length) {
      const k = KIND(colours[0]);
      this.groups[who] = k; this.groups[other] = k === RED ? YELLOW : RED;
      g.hud.toast(`${who === 'pl' ? 'Vous jouez' : `${this.mate.name} joue`} les ${GROUP[k]}.`);
      gotOwn = true;
    } else if (grp) gotOwn = colours.some((i) => KIND(i) === grp);
    if (cue) { T.on[0] = 1; T.sink[0] = 0; this.spotCue(); }
    if (foul) {
      g.hud.toast(`Faute : ${foul}. À ${other === 'pl' ? 'vous' : this.mate.name} de jouer.`);
      if (who === 'mate' && this.mate.jo) this.say('joPoolMiss');
      this.next(other);
      return;
    }
    if (gotOwn) {
      if (who === 'mate' && this.rng() < 0.4) this.mateLine('good');
      this.next(who);
      return;
    }
    if (who === 'mate' && this.rng() < 0.35) this.mateLine('miss');
    this.next(other);
  }

  // The white back in after a foul: on the baulk line, where it is free.
  spotCue() {
    const T = this.T;
    for (let k = 0; k < 40; k++) {
      const x = -L / 2 + 0.36, z = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.03;
      let free = true;
      for (let i = 1; i < N; i++) if (T.on[i] && Math.hypot(T.x[i] - x, T.z[i] - z) < 2.2 * R) { free = false; break; }
      if (free) { T.x[0] = x; T.z[0] = z; return; }
    }
  }

  next(who) {
    this.turn = who;
    this.phaseT = 0;
    if (who === 'pl') {
      this.phase = 'aim';
      // (aimed at the nearest of his balls to start with)
      const t = this.bestTarget('pl');
      if (t >= 0) this.aim = Math.atan2(this.T.x[t] - this.T.x[0], this.T.z[t] - this.T.z[0]);
    } else {
      this.phase = 'mate';
      this.plan = this.choose();
      this.mateStage = 'walk';
    }
  }

  bestTarget(who) {
    const T = this.T, grp = this.groups[who];
    let best = -1, bd = Infinity;
    for (let i = 1; i < N; i++) {
      if (!T.on[i]) continue;
      const k = KIND(i);
      if (grp ? (k !== grp && !(k === BLACK && this.left(grp) === 0)) : k === BLACK) continue;
      const d = Math.hypot(T.x[i] - T.x[0], T.z[i] - T.z[0]);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  finish(winner, how) {
    const g = this.game, m = this.mate;
    this.over = winner;
    this.phase = 'end'; this.endT = 0;
    if (winner === 'pl') {
      if (this.bet) g.addMoney(this.bet * 2);
      g.stats.poolWins = (g.stats.poolWins || 0) + 1;
      g.audio.pass();
      g.hud.big('PARTIE GAGNÉE', this.bet ? `${how} · +${formatMoney(this.bet * 2)}` : how, 3);
      if (m.jo) this.say('joPoolLose');
      else this.say(null, this.bet ? this.rng.pick(['Momo : « Bien joué. Tiens, et ne le dis pas à Lulu. »', 'Momo : « La chance du débutant. On remet ça quand tu veux. »']) : 'Momo : « Pff. Tu m’as eu. »');
    } else {
      g.audio.fail();
      g.hud.big('PARTIE PERDUE', this.bet ? `${how} · −${formatMoney(this.bet)}` : how, 3);
      if (m.jo) this.say('joPoolWin');
      else this.say(null, this.rng.pick(['Momo : « Merci pour la monnaie, l’artiste. »', 'Momo : « Faut t’entraîner, mon grand. »', 'Momo : « Trente ans que je joue sur cette table, petit. »']));
    }
  }

  // ---- The other player's turn ---------------------------------------------
  // A shot for the computer: for each ball it may play and each pocket, the
  // white sent to the "ghost" ball (touching it on the pocket line); the
  // easiest one with a clear way, aimed with a hand that is not perfect.
  choose(who = 'mate') {
    const T = this.T, grp = this.groups[who], mine = (i) => {
      const k = KIND(i);
      return grp ? k === grp || (k === BLACK && this.left(grp) === 0) : k !== BLACK;
    };
    if (!this.breakDone) return { a: Math.atan2(T.x[1] - T.x[0], T.z[1] - T.z[0]) + (this.rng() - 0.5) * 0.02, v: MAX_V * 0.92 };
    const clear = (ax, az, bx, bz, skipA, skipB) => {
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
      if (len < 1e-6) return true;
      for (let j = 0; j < N; j++) {
        if (!T.on[j] || j === skipA || j === skipB) continue;
        const t = clamp(((T.x[j] - ax) * dx + (T.z[j] - az) * dz) / (len * len), 0, 1);
        if (Math.hypot(ax + dx * t - T.x[j], az + dz * t - T.z[j]) < 2 * R + 0.002) return false;
      }
      return true;
    };
    let best = null;
    for (let i = 1; i < N; i++) {
      if (!T.on[i] || !mine(i)) continue;
      for (const [px0, pz0] of POCKETS) {
        // (aim at a point a little inside the mouth)
        const px = px0 * 0.985, pz = pz0 * 0.97;
        const ux = px - T.x[i], uz = pz - T.z[i], dp = Math.hypot(ux, uz);
        const gx = T.x[i] - (ux / dp) * 2 * R, gz = T.z[i] - (uz / dp) * 2 * R;
        if (Math.abs(gx) > L / 2 - R || Math.abs(gz) > W / 2 - R) continue;
        const cx = gx - T.x[0], cz = gz - T.z[0], dc = Math.hypot(cx, cz);
        if (dc < 1e-4) continue;
        const cos = (cx * ux + cz * uz) / (dc * dp);
        if (cos < 0.2) continue;
        if (!clear(T.x[0], T.z[0], gx, gz, 0, i) || !clear(T.x[i], T.z[i], px, pz, i, -1)) continue;
        const cost = dc + dp * 1.5 + (1 / cos - 1) * 1.2;
        if (!best || cost < best.cost) {
          const need = Math.sqrt(2 * (DEC + 0.25) * dp) + 0.35;
          const vc = Math.sqrt((need / Math.max(0.35, cos * (1 + E_BALL) / 2)) ** 2 + 2 * (DEC + 0.3) * dc);
          best = { cost, a: Math.atan2(cx, cz), v: clamp(vc, 0.8, 4.6), target: i };
        }
      }
    }
    const skill = who === 'mate' ? this.mate.skill : 0.02;
    if (best) { best.a += (this.rng() + this.rng() - 1) * skill * (1 + best.cost * 0.35); return best; }
    // (nothing on: just touch one of its own, firmly)
    const t = this.bestTarget(who);
    const a = t >= 0 ? Math.atan2(T.x[t] - T.x[0], T.z[t] - T.z[0]) : this.rng() * Math.PI * 2;
    return { a: a + (this.rng() - 0.5) * 0.04, v: 1.9 };
  }

  mateTurn(dt) {
    const p = this.plan;
    if (this.mateStage === 'walk') {
      if (this.phaseT > 0.5 && !this.mateWalking) { this.mateStage = 'down'; this.phaseT = 0; }
    } else if (this.mateStage === 'down') {
      if (this.phaseT > 1.6) this.shoot('mate', p.a, p.v);
    }
  }

  mateLine(kind) {
    if (this.mate.jo) { this.say(kind === 'good' ? 'joPoolGood' : 'joPoolMissShot'); return; }
    this.say(null, kind === 'good' ? this.rng.pick(['Momo : « Et une. »', 'Momo : « Regarde et apprends. »', 'Momo : « Dedans. »']) : this.rng.pick(['Momo : « Ah, la vache. »', 'Momo : « Le tapis penche, je te jure. »', 'Momo : « Bon. À toi. »']));
  }

  say(key, text) {
    const g = this.game;
    if (key) { if (g.partner) g.partner.say(key, true, 4); return; }
    if (text) g.hud.toast(text);
  }

  // ---- The two players around the table --------------------------------------
  // Each walks round the table on a ring, then steps in to his spot for a
  // shot (in: 0 on the ring, 1 down on the shot).
  people(dt) {
    const g = this.game, pl = g.player, T = this.T, B = this.B;
    const ox = B.ox + T.cx, oz = B.oz + T.cz;
    const shooting = this.phase === 'aim' || (this.phase === 'roll' && this.shot && this.shot.by === 'pl' && this.phaseT < 1.2);
    const mateShooting = this.phase === 'mate' || (this.phase === 'roll' && this.shot && this.shot.by === 'mate' && this.phaseT < 1.2);
    const aimA = this.phase === 'aim' ? this.aim : this.phase === 'mate' ? this.plan.a : this.lastAim;
    const half = 2 * (L / 2 + W / 2 + 2 * RAIL + 2 * RING);
    // (out of the way of the one playing: across the table if too close)
    const aside = (me, them) => (this.ringGap(me, them) < 1.7 ? them + half : me);
    const st = this.standAt(aimA, this._sp || (this._sp = {}));
    // Him.
    const plTo = shooting ? st.t : aside(this.plT, this.mateT);
    const w = this.walk(this.plT, plTo, dt, this.phase === 'aim' && this.plIn > 0.5 ? 50 : shooting ? 3.5 : 1.3);
    this.plT = w.t;
    this.plIn = clamp((this.plIn || 0) + (shooting && !w.moving ? dt * 3.5 : -dt * 3.5), 0, 1);
    this.ringPoint(this.plT, _v);
    if (this.plIn > 0) _v.lerp(_v2.set(st.x, 0, st.z), this.plIn * this.plIn * (3 - 2 * this.plIn));
    pl.x = ox + _v.x; pl.z = oz + _v.z;
    const down = shooting && this.plIn > 0.6;
    if (w.moving && !shooting) {
      this.ringPoint(this.plT + w.dir * 0.2, _v2);
      this.ringPoint(this.plT, _v);
      pl.busyAnim = 'walk'; pl.busySpeed = 1.3; pl.busyHeading = Math.atan2(_v2.x - _v.x, _v2.z - _v.z); pl.busyK = 0;
    } else if (down) {
      pl.busyAnim = 'cue'; pl.busySpeed = 0; pl.busyHeading = aimA;
      pl.busyK = this.phase === 'aim' ? (this.charging ? 0.05 + 0.6 * ((this.chargeT * 0.45) % 1) : 0) : 0.75 + 0.25 * clamp(1 - this.strikeT / 0.35, 0, 1);
    } else {
      pl.busyAnim = shooting && this.plIn > 0 ? 'walk' : 'idle'; pl.busySpeed = shooting && this.plIn > 0 && this.plIn < 1 ? 1 : 0; pl.busyK = 0;
      pl.busyHeading = shooting ? aimA : Math.atan2(ox - pl.x, oz - pl.z);
    }
    pl.heading = pl.busyHeading;
    this.grip(pl.h, down, aimA, st.d, pl.busyK, 0);
    // (in the low view the eye is where his head is: out of the picture)
    if (pl.h) pl.h.root.visible = !(this.phase === 'aim' && !this.top);
    // The other one.
    const p = this.mate.ped;
    const mTo = mateShooting ? st.t : aside(this.mateT, this.plT);
    const mw = this.walk(this.mateT, mTo, dt, 1.25);
    this.mateT = mw.t;
    this.mateIn = clamp((this.mateIn || 0) + (mateShooting && !mw.moving ? dt * 2.5 : -dt * 2.5), 0, 1);
    this.mateWalking = mw.moving || (mateShooting && this.mateIn < 1);
    this.ringPoint(this.mateT, _v);
    if (this.mateIn > 0) _v.lerp(_v2.set(st.x, 0, st.z), this.mateIn * this.mateIn * (3 - 2 * this.mateIn));
    const px = ox + _v.x, pz = oz + _v.z, stepped = Math.hypot(px - p.x, pz - p.z);
    p.x = px; p.z = pz;
    const mDown = mateShooting && this.mateIn > 0.6;
    if (mw.moving || (stepped > 1e-3 && !mDown)) {
      if (mw.moving) { this.ringPoint(this.mateT + mw.dir * 0.2, _v2); this.ringPoint(this.mateT, _v); p.heading = Math.atan2(_v2.x - _v.x, _v2.z - _v.z); }
      else p.heading = aimA;
      p.speed = 1.25; p.moved = true; p.anim = 'walk'; p.cueK = 0;
    } else if (mDown) {
      p.heading = aimA; p.speed = 0; p.anim = 'cue';
      p.cueK = this.phase === 'mate' ? (this.mateStage === 'down' ? clamp(this.phaseT / 1.6, 0, 1) * 0.75 : 0) : 0.75 + 0.25 * clamp(1 - this.strikeT / 0.35, 0, 1);
    } else {
      p.speed = 0; p.anim = 'idle'; p.cueK = 0;
      p.heading = Math.atan2(ox + T.x[0] - p.x, oz + T.z[0] - p.z);
    }
    this.grip(p.h, mDown, aimA, st.d, p.cueK, 1);
  }

  // The hands on the cue (the avatars' arm reach, avatar.js hands()): the
  // bridge on the cloth in front of the white, the other on the butt.
  grip(h, on, a, d, k, j) {
    if (!h) return;
    if (!on || !this.T.on[0]) { if (h.gripPool) { h.grip = null; h.gripPair = false; h.gripPool = false; } return; }
    const T = this.T, B = this.B, bx = B.ox + T.cx + T.x[0], bz = B.oz + T.cz + T.z[0];
    const dx = Math.sin(a), dz = Math.cos(a), slope = this.slope ? this.slope[j] : 0.11;
    const pull = 0.03 + cueSwing(k) * 0.32;
    const pts = h.poolPts || (h.poolPts = [new THREE.Vector3(), new THREE.Vector3()]);
    const db = clamp(d - 0.7, 0.13, 0.3);
    const lx = T.x[0] - dx * db, lz = T.z[0] - dz * db;
    const onCloth = Math.abs(lx) < L / 2 && Math.abs(lz) < W / 2;
    pts[0].set(bx - dx * db, (onCloth ? Y : Y + 0.05) + 0.02, bz - dz * db);
    const dg = clamp(d + 0.02, 0.55, 1.25) + pull;
    pts[1].set(bx - dx * dg, Y + R + slope * (dg - pull) - 0.01, bz - dz * dg);
    h.grip = pts; h.gripPair = true; h.gripPool = true;
  }

  ringGap(a, b) {
    const P = 4 * (L / 2 + W / 2 + 2 * RAIL + 2 * RING);
    const d = Math.abs(a - b) % P;
    return Math.min(d, P - d);
  }

  // Momo, from the room's people loop: placed by people(), posed here.
  npcThink(n) { return n.ped.anim || 'idle'; }

  // Jo's brain asks: is she at the table? (then people() moves her)
  holds(p) { return this.on && !!this.mate && this.mate.ped === p; }

  // ---- The cues ---------------------------------------------------------------
  drawCues() {
    const T = this.T, B = this.B, pl = this.game.player, p = this.mate.ped;
    const who = [[pl, pl.busyAnim === 'cue', pl.busyK], [p, p.anim === 'cue', p.cueK]];
    who.forEach(([ped, down, k], j) => {
      const c = T.cues[j];
      c.visible = true;
      if (down && T.on[0]) {
        // Along the line of aim behind the white, raised a little at the butt.
        const a = ped.heading;
        const pull = 0.03 + cueSwing(k) * 0.32;
        const dx = Math.sin(a), dz = Math.cos(a);
        // (steeper when the white lies near a cushion: over the rail)
        const lx = L / 2, lz = W / 2, bx = T.x[0], bz = T.z[0];
        const back = Math.min(Math.abs(dx) > 1e-4 ? (dx > 0 ? bx + lx : lx - bx) / Math.abs(dx) : Infinity, Math.abs(dz) > 1e-4 ? (dz > 0 ? bz + lz : lz - bz) / Math.abs(dz) : Infinity);
        const slope = Math.max(0.11, 0.075 / Math.max(0.04, Math.abs(back)));
        (this.slope || (this.slope = [0.11, 0.11]))[j] = slope;
        c.position.set(T.cx + bx - dx * (R + Math.max(0.002, pull)), Y + R + 0.004, T.cz + bz - dz * (R + Math.max(0.002, pull)));
        c.quaternion.setFromUnitVectors(_z, _v.set(-dx, slope, -dz).normalize());
      } else {
        // Stood on its butt at his right side.
        const a = ped.heading;
        c.position.set(ped.x - B.ox + Math.cos(a) * 0.3 * -1 + Math.sin(a) * 0.12, 1.5, ped.z - B.oz + Math.sin(a) * 0.3 + Math.cos(a) * 0.12);
        c.quaternion.setFromUnitVectors(_z, _v.set(0.04, -1, 0).normalize());
      }
    });
  }

  // ---- The aiming guide: to the first ball (its ghost), then where it goes. -----
  drawGuide() {
    const T = this.T, G = T.guide;
    G.visible = this.phase === 'aim' && T.on[0] === 1;
    if (!G.visible) return;
    const a = this.aim, dx = Math.sin(a), dz = Math.cos(a), bx = T.x[0], bz = T.z[0];
    let hit = -1, ht = Infinity;
    for (let i = 1; i < N; i++) {
      if (!T.on[i]) continue;
      const ox = T.x[i] - bx, oz = T.z[i] - bz, t = ox * dx + oz * dz;
      if (t <= 0) continue;
      const d2 = ox * ox + oz * oz - t * t, r2 = 4 * R * R;
      if (d2 > r2) continue;
      const th = t - Math.sqrt(r2 - d2);
      if (th < ht) { ht = th; hit = i; }
    }
    // (or the cushion)
    const lx = L / 2 - R, lz = W / 2 - R;
    const tc = Math.min(dx ? ((dx > 0 ? lx : -lx) - bx) / dx : Infinity, dz ? ((dz > 0 ? lz : -lz) - bz) / dz : Infinity);
    const pos = G.geometry.attributes.position.array;
    let n = 0;
    const y = Y + 0.003;
    const seg = (x0, z0, x1, z1) => { if (n > 54) return; pos[n++] = T.cx + x0; pos[n++] = y; pos[n++] = T.cz + z0; pos[n++] = T.cx + x1; pos[n++] = y; pos[n++] = T.cz + z1; };
    const end = hit >= 0 && ht < tc ? ht : tc;
    const gx = bx + dx * end, gz = bz + dz * end;
    seg(bx + dx * R, bz + dz * R, gx, gz);
    // the ghost ball: a small ring
    for (let k = 0; k < 10; k++) {
      const a0 = (k / 10) * Math.PI * 2, a1 = ((k + 1) / 10) * Math.PI * 2;
      seg(gx + Math.cos(a0) * R, gz + Math.sin(a0) * R, gx + Math.cos(a1) * R, gz + Math.sin(a1) * R);
    }
    if (hit >= 0 && ht < tc) {
      const nx = T.x[hit] - gx, nz = T.z[hit] - gz, nl = Math.hypot(nx, nz) || 1;
      seg(T.x[hit], T.z[hit], T.x[hit] + (nx / nl) * 0.22, T.z[hit] + (nz / nl) * 0.22);
      // (the white's way off: along the tangent)
      const tx = dx - (nx / nl) * (dx * nx + dz * nz) / nl, tz = dz - (nz / nl) * (dx * nx + dz * nz) / nl, tl = Math.hypot(tx, tz);
      if (tl > 0.05) seg(gx, gz, gx + (tx / tl) * 0.12, gz + (tz / tl) * 0.12);
    }
    pos.fill(0, n);
    G.geometry.attributes.position.needsUpdate = true;
    G.geometry.setDrawRange(0, n / 3);
  }

  // ---- The camera -------------------------------------------------------------
  camera(dt) {
    const g = this.game, cam = g.camera, T = this.T, B = this.B;
    const ox = B.ox + T.cx, oz = B.oz + T.cz;
    let fov = 50, k = 1 - Math.exp(-dt * 5);
    const want = _v, look = _v2;
    if (this.phase === 'aim' && !this.top) {
      // Low behind the white, down the line of the shot.
      const a = this.aim, dx = Math.sin(a), dz = Math.cos(a);
      want.set(ox + T.x[0] - dx * 0.78, Y + 0.33, oz + T.z[0] - dz * 0.78);
      look.set(ox + T.x[0] + dx * 0.7, Y, oz + T.z[0] + dz * 0.7);
      k = 1 - Math.exp(-dt * 14);
      fov = 52;
    } else if (this.phase === 'aim' || (this.top && this.phase !== 'end')) {
      // Straight down over the cloth.
      want.set(ox, Y + 2.25, oz + 0.02);
      look.set(ox, Y, oz);
      fov = 46;
    } else {
      // From above the shooter's shoulder, the whole table in view.
      const a = this.phase === 'mate' ? this.plan.a : this.lastAim ?? 0;
      const dx = Math.sin(a), dz = Math.cos(a);
      const back = this.phase === 'end' ? 1.9 : 1.55;
      want.set(ox - dx * back * 0.9, Y + (this.phase === 'end' ? 1.55 : 1.35), oz - dz * back * 0.6);
      look.set(ox + dx * 0.15, Y, oz + dz * 0.1);
      fov = 55;
    }
    // (the room's walls: keep the eye inside)
    want.x = clamp(want.x, B.ox - B.W / 2 + 0.3, B.ox + B.W / 2 - 0.3);
    want.z = clamp(want.z, B.oz + 0.4, B.oz + 7.6);
    this.camP.lerp(want, k); this.camL.lerp(look, k);
    cam.position.copy(this.camP);
    // (the eye above the lamp: the lamp out of the way)
    const hide = this.camP.y > Y + 0.85;
    for (const m of T.lamp) m.visible = !hide;
    cam.up.set(0, 1, 0);
    cam.lookAt(this.camL);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (g.cam) g.cam.fov = fov;
  }

  // ---- The score panel ---------------------------------------------------------
  panel(on) {
    if (!this.el) {
      const el = document.createElement('div');
      el.id = 'pool';
      el.innerHTML = '<div class="row pl"><span class="who">Vous</span><span class="balls"></span></div><div class="row mate"><span class="who"></span><span class="balls"></span></div><div class="stake"></div><div class="keys"><kbd>Souris</kbd> viser · <kbd>Clic</kbd> maintenu : puissance · <kbd>C</kbd> vue de dessus · <kbd>F</kbd> quitter</div>';
      this.game.hud.el.root.appendChild(el);
      this.el = el;
      this.elPl = el.querySelector('.pl'); this.elMate = el.querySelector('.mate');
      this.elStake = el.querySelector('.stake');
    }
    this.el.style.display = on ? 'block' : 'none';
    this.panelKey = '';
  }

  panelUpdate() {
    const T = this.T, m = this.mate;
    let key = `${this.turn}${this.groups.pl}${this.groups.mate}${this.phase}`;
    for (let i = 1; i < N; i++) key += T.on[i];
    if (key === this.panelKey) return;
    this.panelKey = key;
    const row = (el, who, name) => {
      el.querySelector('.who').textContent = name;
      el.classList.toggle('turn', this.turn === who && this.phase !== 'end');
      const grp = this.groups[who], b = el.querySelector('.balls');
      b.replaceChildren();
      if (!grp) { b.textContent = this.first ? '' : 'table ouverte'; return; }
      const n = this.left(grp);
      for (let k = 0; k < 7; k++) {
        const d = document.createElement('i');
        d.className = `${grp === RED ? 'r' : 'y'}${k < 7 - n ? ' in' : ''}`;
        b.appendChild(d);
      }
      if (!n) { const d = document.createElement('i'); d.className = 'k'; b.appendChild(d); }
    };
    row(this.elPl, 'pl', 'Vous');
    row(this.elMate, 'mate', m.name);
    this.elStake.textContent = this.bet ? `Mise : ${formatMoney(this.bet)}` : m.jo ? 'Pour le plaisir' : 'Pour l’honneur';
  }
}

// Test and render hooks.
export const POOL = { L, W, R, Y, POCKETS, N, KIND };
