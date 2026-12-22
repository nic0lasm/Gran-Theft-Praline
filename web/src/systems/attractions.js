// Outdoor attractions on Place Bellecour: a ride on the big wheel (the whole
// city from 55 m up) and the metro (lines A and D) between Bellecour,
// Cordeliers and Hôtel de Ville.

import * as THREE from 'three';
import { dist, clamp } from '../util.js';

export class Attractions {
  constructor(game) {
    this.game = game;
    this.riding = null;
    this.wheel = game.world.bellecour.wheel;
    this.stations = game.world.metroStations || [];
  }

  get cityCard() { return this.game.interiors.flags.cityCard; }

  pay(price, label) {
    const g = this.game;
    if (this.cityCard) { g.hud.toast(`${label} : Lyon City Card, c’est gratuit.`); return true; }
    if (g.money < price) { g.hud.toast('Pas assez d’argent.'); g.audio.fail(); return false; }
    g.addMoney(-price);
    g.audio.cash();
    return true;
  }

  // ---- Big wheel -------------------------------------------------------
  // Its hours for the day (bellecourWheel.js): 22 h, 23 h on Fridays and
  // Saturdays, 1 h during the Fête des Lumières.
  closing() {
    const sky = this.game.world.sky;
    const d = sky.date, fete = d.getMonth() === 11 && d.getDate() >= 5 && d.getDate() <= 8;
    return fete ? '1 h' : sky.weekday === 4 || sky.weekday === 5 ? '23 h' : '22 h';
  }

  startRide() {
    const g = this.game, w = this.wheel;
    if (!this.pay(9, 'Grande roue')) return;
    // Board the gondola that is at the bottom right now.
    let best = 0, low = Infinity;
    w.gondolas.forEach((gg, k) => { const y = Math.sin(gg.userData.a + w.angle); if (y < low) { low = y; best = k; } });
    g.hud.fade(0.8, () => {
      this.riding = { k: best, t: 0, dur: 50, yaw: Math.PI / 2, pitch: -0.1 };
      g.player.h.root.visible = false;
      g.hud.toast('Grande roue : regardez autour de vous (souris). E pour descendre.');
    });
  }

  stop() {
    if (!this.riding) return;
    const g = this.game, pl = g.player, b = this.wheel.booth;
    this.riding = null;
    pl.h.root.visible = true;
    pl.x = b.x; pl.z = b.z + 1;
    g.safeGround.land(pl, 'grande roue');
    g.cam.yaw = 0;
  }

  updateRide(dt) {
    const g = this.game, r = this.riding, w = this.wheel, cam = g.camera;
    r.t += dt;
    w.angle += dt * 0.08; // a little faster while you ride
    const look = g.input.look();
    r.yaw -= look.dx;
    r.pitch = clamp(r.pitch - look.dy, -1.2, 0.9);
    const p = w.gondolaWorld(r.k, new THREE.Vector3());
    cam.position.set(p.x, p.y - 0.6, p.z);
    const d = new THREE.Vector3(Math.sin(r.yaw) * Math.cos(r.pitch), Math.sin(r.pitch), Math.cos(r.yaw) * Math.cos(r.pitch));
    cam.lookAt(cam.position.clone().add(d));
    if (Math.abs(cam.fov - 70) > 0.1) { cam.fov = 70; cam.updateProjectionMatrix(); }
    g.player.x = p.x; g.player.z = p.z; // keeps the sun's shadows here
    g.hud.help(`Grande roue — ${Math.max(0, Math.ceil(r.dur - r.t))} s · E : descendre`);
    if (r.t > r.dur || (g.input.take('KeyE') && r.t > 1)) g.hud.fade(0.8, () => this.stop());
  }

  // ---- Fête des Lumières (feteLumieres.js) ---------------------------------
  // Twist & Shine: carry the small prisms about, the big ones take several
  // people; Mission Lumignons: light a Lumignon du Cœur at the stand.
  updateFete() {
    const g = this.game, pl = g.player, f = g.world.bellecour.fete;
    if (!f || !f.present) return false;
    if (f.prisms.carried >= 0) {
      f.carry(pl.x, pl.z, pl.heading);
      g.hud.help('E : poser le prisme');
      if (g.input.take('KeyE')) f.drop(g.time);
      return true;
    }
    if (dist(pl.x, pl.z, f.stand.x, f.stand.z) < 2.2) {
      if (!f.open) { g.hud.help('Lumignons du Cœur : le stand ouvre avec la fête, à la nuit.'); return true; }
      g.hud.help('E : allumer un Lumignon du Cœur (2 €, pour Vivre aux Éclats)');
      if (g.input.take('KeyE') && this.pay(2, 'Lumignon du Cœur')) {
        f.light(pl.x, pl.z, pl.heading);
        g.hud.toast('Votre lumignon brille parmi les constellations. Merci pour Vivre aux Éclats !');
      }
      return true;
    }
    // La Pause Bellecour: something hot from a stall.
    for (const st of f.village.stalls) {
      if (dist(pl.x, pl.z, st.x, st.z) > 1.6) continue;
      if (!f.pauseOpen) { g.hud.help('La Pause Bellecour ouvre une heure avant la fête.'); return true; }
      g.hud.help(`E : ${st.items[0].toLowerCase()} (4 €)`);
      if (g.input.take('KeyE') && this.pay(4, st.items[0])) {
        pl.health = Math.min(100, pl.health + 15);
        g.hud.toast(`${st.items[0]} : ça réchauffe (+15 santé).`);
      }
      return true;
    }
    if (dist(pl.x, pl.z, f.village.info.x, f.village.info.z) < 2) {
      if (f.hour >= 20 || f.hour < 12) { g.hud.help('Point info : plus de programmes papier après 20 h.'); return true; }
      g.hud.help('E : prendre le programme de la Fête des Lumières');
      if (g.input.take('KeyE')) g.hud.toast('Bellecour : Twist & Shine et Mission Lumignons, de 19 h à 23 h (18 h à 22 h dimanche). Lumignons du Cœur à 2 €.');
      return true;
    }
    const k = f.nearest(pl.x, pl.z);
    if (k < 0) return false;
    if (f.heavy(k)) { g.hud.help('Twist & Shine : ce grand prisme se déplace à plusieurs.'); return true; }
    g.hud.help('E : déplacer le prisme');
    if (g.input.take('KeyE')) f.pickUp(k);
    return true;
  }

  // ---- Metro ---------------------------------------------------------------
  nearStation() {
    const pl = this.game.player;
    for (const s of this.stations) for (const e of s.entrances) if (dist(pl.x, pl.z, e.x, e.z) < 2.2) return s;
    return null;
  }

  // Where he comes up at a station: in front of the stairs, or at their top
  // step where the well is cut in the ground right behind it (Cordeliers).
  arrival(s) {
    const e = s.entrances[0], ry = e.ry || 0;
    const x = e.x + Math.sin(ry) * 2, z = e.z + Math.cos(ry) * 2;
    return this.game.grid.reachable(x, z) ? { x, z } : { x: e.x, z: e.z };
  }

  openMetro(from) {
    const g = this.game;
    const items = this.stations.filter((s) => s !== from).map((s) => ({
      label: `Métro ${s.lines.includes('D') ? 'A' : s.lines} → ${s.name}`, price: this.cityCard ? 0 : 2,
      action: () => {
        if (!this.pay(2, 'Ticket TCL')) return false;
        g.hud.closeShop();
        g.hud.fade(1.4, () => {
          const e = s.entrances[0];
          // Step out of the stairs; the camera looks back at the entrance.
          const p = this.arrival(s), ry = e.ry || 0;
          g.player.x = p.x; g.player.z = p.z;
          g.safeGround.land(g.player, `métro ${s.name}`);
          g.player.heading = ry;
          g.cam.yaw = ry;
          g.hud.toast(`Station ${s.name}. « Attention à la fermeture des portes. »`);
          if (g.police.wanted > 0) { g.police.lastSeen = null; g.police.evade = g.police.evadeNeeded * 0.6; }
        });
        return true;
      },
    }));
    g.hud.shop(`Métro — ${from.name}`, 'Ticket 2 € (gratuit avec la Lyon City Card). Le métro vous fait aussi semer la police.', items);
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (this.riding) { this.updateRide(dt); return; }
    if (g.interior || pl.vehicle || pl.dead) return;
    const w = this.wheel, b = w.booth;
    if (w.present && dist(pl.x, pl.z, b.x, b.z) < 2 && !w.open) {
      g.hud.help(`Grande roue fermée : ouverte de 11 h à ${this.closing()}`);
      return;
    } else if (w.present && dist(pl.x, pl.z, b.x, b.z) < 2) {
      g.hud.help(`E : faire un tour de grande roue (${this.cityCard ? 'City Card' : '9 €'})`);
      if (g.input.take('KeyE')) this.startRide();
      return;
    }
    if (this.updateFete()) return;
    const st = this.nearStation();
    if (st) {
      g.hud.help(`E : prendre le métro (${st.name})`);
      if (g.input.take('KeyE')) this.openMetro(st);
    }
  }
}
