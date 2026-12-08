// The television's helicopter: a long chase (three stars or more for a
// while) brings a news crew overhead. It circles high above the player,
// never shoots, and the screen carries their live banner (« EN DIRECT »
// with where the chase is). Shot at, it climbs away; shot down, it falls
// like the police machine. It leaves when the chase is over.

import * as THREE from 'three';
import { buildHeli } from '../entities/heliModel.js';
import { T } from '../world/grid.js';
import { clamp, dist, lerp, rand, dampAngle } from '../util.js';

const NAME = 'LYON TV';

export class NewsHeli {
  constructor(game) {
    this.game = game;
    this.heli = null;
    this.chaseT = 0;
    this.cd = 0;
    this.el = null;
  }

  banner(text) {
    if (!this.el) {
      const el = document.createElement('div');
      el.id = 'news';
      el.innerHTML = '<span class="dot"></span><b>EN DIRECT</b> <span class="ch">' + NAME + '</span><div class="t"></div>';
      document.body.appendChild(el);
      this.el = el;
      this.elT = el.querySelector('.t');
    }
    if (text == null) { if (this.shown) { this.el.style.display = 'none'; this.shown = false; } return; }
    if (!this.shown) { this.el.style.display = 'block'; this.shown = true; }
    if (this.text !== text) { this.elT.textContent = text; this.text = text; }
  }

  // A bullet's ray against the machine (cabin and engines as one ball):
  // the distance along it, or -1.
  hitTest(o, d) {
    const h = this.heli;
    if (!h || h.down) return -1;
    const cx = h.x - o.x, cy = h.y + 0.3 - o.y, cz = h.z - o.z, r = 2.1;
    const tc = cx * d.x + cy * d.y + cz * d.z, m2 = cx * cx + cy * cy + cz * cz - tc * tc;
    return tc > 0 && m2 < r * r ? tc - Math.sqrt(r * r - m2) : -1;
  }

  hit(dmg) {
    const h = this.heli, g = this.game;
    if (!h || h.down) return;
    h.health -= dmg;
    h.scared = 12;
    if (g.police.wanted < 4) g.police.setWanted(Math.min(5, g.police.wanted + 1));
    if (h.health <= 0) {
      h.down = { t: 0, spin: rand.range(2.5, 4) * (rand() < 0.5 ? 1 : -1) };
      g.hud.toast('L’hélicoptère de ' + NAME + ' tombe !');
    }
  }

  reset() {
    if (this.heli) this.game.scene.remove(this.heli.root);
    this.heli = null; this.chaseT = 0;
    this.banner(null);
  }

  update(dt) {
    const g = this.game, pl = g.player, P = g.police;
    this.cd = Math.max(0, this.cd - dt);
    this.chaseT = P.wanted >= 3 ? this.chaseT + dt : Math.max(0, this.chaseT - dt * 2);
    if (!this.heli && this.chaseT > 14 && this.cd <= 0 && !g.interior) {
      const m = buildHeli({ paint: 0xeeeeea, stripe: 0xc81e1e, name: NAME, nameColor: '#c81e1e' });
      m.beam.visible = false;
      g.scene.add(m.root);
      const a = rand() * Math.PI * 2;
      this.heli = { ...m, x: pl.x + Math.sin(a) * 320, z: pl.z + Math.cos(a) * 320, y: 95, vx: 0, vz: 0, yaw: a + Math.PI, health: 260, orbit: rand() < 0.5 ? 1 : -1, scared: 0 };
      g.hud.toast('Un hélicoptère de la télévision filme la poursuite.');
    }
    const h = this.heli;
    if (!h) { this.banner(null); return; }
    if (h.down) { this.fall(h, dt); return; }
    h.scared = Math.max(0, h.scared - dt);
    const leaving = P.wanted < 2 || h.health < 120;
    // Wide and high: a long lens, not a searchlight.
    const R = h.scared > 0 ? 150 : 85, alt = (h.scared > 0 ? 120 : 80) + Math.sin(g.time * 0.17) * 4;
    let tx, tz;
    if (leaving) { tx = h.x + Math.sin(h.yaw) * 400; tz = h.z + Math.cos(h.yaw) * 400; }
    else {
      const ang = Math.atan2(h.x - pl.x, h.z - pl.z) + h.orbit * 0.25;
      tx = pl.x + Math.sin(ang) * R; tz = pl.z + Math.cos(ang) * R;
    }
    const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz) || 1;
    const vmax = leaving ? 32 : Math.min(30, 8 + d * 0.3);
    const wx = (dx / d) * vmax - h.vx, wz = (dz / d) * vmax - h.vz;
    const wl = Math.hypot(wx, wz) || 1, acc = Math.min(wl * 1.1, 5);
    const ax = (wx / wl) * acc, az = (wz / wl) * acc;
    h.vx += ax * dt; h.vz += az * dt;
    h.x += h.vx * dt; h.z += h.vz * dt;
    const sp = Math.hypot(h.vx, h.vz);
    const faceYaw = sp > 10 ? Math.atan2(h.vx, h.vz) : Math.atan2(pl.x - h.x, pl.z - h.z);
    h.yaw = dampAngle(h.yaw, faceYaw, 1.1, dt);
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    const aF = ax * fx + az * fz, aL = ax * fz - az * fx, vF = h.vx * fx + h.vz * fz;
    h.pitch = lerp(h.pitch || 0, clamp(aF / 9.81 * 1.2 + vF * 0.006, -0.3, 0.32), Math.min(1, dt * 2));
    h.roll = lerp(h.roll || 0, clamp(-Math.atan2(aL, 9.81) * 1.1, -0.4, 0.4), Math.min(1, dt * 2));
    h.y += ((leaving ? 110 : alt) - h.y) * Math.min(1, dt * 0.5);
    h.root.position.set(h.x, h.y + Math.sin(g.time * 0.8) * 0.3, h.z);
    h.root.rotation.set(0, h.yaw, 0);
    h.body.rotation.set(h.pitch, 0, h.roll, 'YXZ');
    h.rotor.rotation.y += dt * 42;
    h.strobeMat.emissiveIntensity = (g.time % 1.3) < 0.07 ? 6 : 0;
    const hd = dist(h.x, h.z, pl.x, pl.z);
    // (the blades heard when the police machine is not nearer)
    if (!P.heli && g.audio.heli) g.audio.heli(clamp(1 - (Math.hypot(hd, h.y) - 40) / 300, 0, 1) * 0.8, sp / 30);
    // The banner while they film him.
    if (!leaving && hd < 260 && !g.interior) {
      const what = pl.vehicle ? 'Course-poursuite' : 'Fuite à pied';
      this.banner(`${what} ${P.where(pl.x, pl.z)} · ${P.wanted} étoiles`);
    } else this.banner(null);
    if (leaving && hd > 380) { g.scene.remove(h.root); this.heli = null; this.cd = 60; this.banner(null); if (!P.heli && g.audio.heli) g.audio.heli(0, 0); }
  }

  // Shot down: it spins and falls, and burns where it lands.
  fall(h, dt) {
    const g = this.game, D = h.down;
    D.t += dt;
    h.vx *= 0.99; h.vz *= 0.99;
    h.x += h.vx * dt; h.z += h.vz * dt;
    D.vy = (D.vy || 0) - 9.81 * dt * 0.8;
    h.y += D.vy * dt;
    h.yaw += D.spin * dt;
    h.rotor.rotation.y += dt * 25;
    h.root.position.set(h.x, h.y, h.z);
    h.root.rotation.set(0, h.yaw, 0);
    h.body.rotation.set(0.25, 0, 0.35, 'YXZ');
    if (D.t % 0.15 < dt) { h.root.updateMatrixWorld(); g.effects.smoke(h.root.position, 0.4, 1.4); }
    this.banner(null);
    const roof = g.grid.type(h.x, h.z) === T.BUILD ? 14 : 0;
    if (h.y <= roof + 1.2 || D.t > 16) {
      const p = new THREE.Vector3(h.x, roof + 0.8, h.z);
      g.effects.explosion(p);
      if (g.combat) g.combat.blast(p, { radius: 9, dmg: 260, from: 'player' });
      g.scene.remove(h.root);
      this.heli = null; this.cd = 120;
      if (!g.police.heli && g.audio.heli) g.audio.heli(0, 0);
    }
  }
}
