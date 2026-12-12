// HUD: money, stars, weapon, health/armour, minimap with GPS, objective,
// subtitles, big messages, shops, full map, menus.

import { WEAPONS } from '../systems/weapons.js';
import { RIVERS } from '../world/riverScene.js';
import { SHOP_ICONS, PRALINE_COUNT } from '../systems/pickups.js';
import { MISSIONS } from '../systems/missions.js';
import { formatMoney, dist } from '../util.js';
import { BRANDS } from '../world/brands.js';
import { T } from '../world/grid.js';

const $ = (id) => document.getElementById(id);
// DOM writes only when the value changes: an unchanged textContent or style
// write still costs a style recalc (and textContent a new text node).
const setText = (n, v) => { if (n._t !== v) { n._t = v; n.textContent = v; } };
const setStyle = (n, k, v) => { const c = n._s || (n._s = {}); if (c[k] !== v) { c[k] = v; n.style[k] = v; } };

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = {
      root: $('hud'), money: $('money'), stock: $('stock'), stars: $('stars'), weapon: $('weapon'), ammo: $('ammo'),
      health: $('health-bar'), armor: $('armor-bar'), zone: $('zone'), clock: $('clock'), help: $('help'),
      objective: $('objective'), subtitle: $('subtitle'), big: $('big'), bigTitle: $('big-title'), bigSub: $('big-sub'),
      toast: $('toast'), crosshair: $('crosshair'), speed: $('speed'), fade: $('fade'), hurt: $('hurt'), suppress: $('suppress'), gas: $('gas'),
      progress: $('progress'), progressBar: $('progress-bar'), progressLabel: $('progress-label'), timer: $('timer'),
      shop: $('shop'), fullmap: $('fullmap'), mapCanvas: $('map-canvas'), arrest: $('arrest'),
    };
    this.mini = $('minimap');
    this.mctx = this.mini.getContext('2d');
    this.helpText = '';
    this.helpSet = false;
    this.toasts = [];
    this.bigT = 0;
    this.route = null;
    this.routeT = 0;
    this.shopOpen = false;
    this.mapOpen = false;
    this.lastMoney = -1;
    // Waypoint set by clicking on the big map (right click clears it).
    this.waypoint = null;
    this.wpRoute = null;
    this.wpT = 0;
    this.el.mapCanvas.addEventListener('click', (e) => this.mapClick(e, false));
    this.el.mapCanvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this.mapClick(e, true); });
  }

  mapClick(e, clear) {
    const g = this.game;
    if (g.interior || !this.mapScale) return;
    if (clear) { this.waypoint = null; this.wpRoute = null; this.drawFullMap(); return; }
    const grid = g.grid, r = this.el.mapCanvas.getBoundingClientRect();
    const x = grid.minX + ((e.clientX - r.left) * (this.el.mapCanvas.width / r.width)) / this.mapScale;
    const z = grid.minZ + ((e.clientY - r.top) * (this.el.mapCanvas.height / r.height)) / this.mapScale;
    const p = grid.findNearest(x, z, (t) => t === T.ROAD || t === T.OPEN || t === T.PLAZA, 40);
    if (!p) return;
    this.waypoint = { x: p.x, z: p.z };
    this.wpRoute = null; this.wpT = 0;
    g.audio.click();
    this.drawFullMap();
  }

  help(t) { this.helpText = t; this.helpSet = true; }
  objective(t) { this.el.objective.textContent = t || ''; this.el.objective.style.display = t ? 'block' : 'none'; }
  subtitle(who, text) {
    const s = this.el.subtitle;
    if (!who) { s.style.display = 'none'; return; }
    s.innerHTML = `<b>${who} :</b> ${text}`;
    s.style.display = 'block';
  }
  toast(t) {
    this.toasts.push({ t, life: 3.5 });
    if (this.toasts.length > 4) this.toasts.shift();
  }
  big(title, sub = '', dur = 3) {
    this.el.bigTitle.textContent = title;
    this.el.bigSub.textContent = sub;
    this.el.big.style.display = 'flex';
    this.bigT = dur;
  }
  progress(label, k) {
    if (label === null) { this.el.progress.style.display = 'none'; return; }
    this.el.progress.style.display = 'block';
    this.el.progressLabel.textContent = label;
    this.el.progressBar.style.width = `${Math.max(0, Math.min(1, k)) * 100}%`;
  }
  // Timing mini-game: a cursor sweeping a bar with a green zone.
  meter(label, k, zone) {
    if (!this.meterEl) {
      const el = document.createElement('div');
      el.id = 'meter';
      el.innerHTML = '<div class="label"></div><div class="track"><div class="zone"></div><div class="cursor"></div></div><div class="hint">E au bon moment</div>';
      this.el.root.appendChild(el);
      this.meterEl = el;
      this.meterLabel = el.querySelector('.label');
      this.meterZone = el.querySelector('.zone');
      this.meterCursor = el.querySelector('.cursor');
    }
    if (label === null) { this.meterEl.style.display = 'none'; return; }
    this.meterEl.style.display = 'block';
    this.meterLabel.textContent = label;
    this.meterZone.style.left = `${zone[0] * 100}%`;
    this.meterZone.style.width = `${(zone[1] - zone[0]) * 100}%`;
    this.meterCursor.style.left = `${Math.min(1, k) * 100}%`;
  }
  timer(sec) {
    if (sec === null) { this.el.timer.style.display = 'none'; return; }
    this.el.timer.style.display = 'block';
    const s = Math.max(0, Math.ceil(sec));
    this.el.timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    this.el.timer.classList.toggle('urgent', s < 30);
  }
  fade(dur, mid) {
    const f = this.el.fade;
    f.style.transition = `opacity ${dur / 2}s`;
    f.style.opacity = 1;
    setTimeout(() => { mid && mid(); f.style.opacity = 0; }, (dur / 2) * 1000);
  }

  shop(title, desc, items) {
    const g = this.game;
    this.shopOpen = true;
    g.setPaused(true, 'shop');
    const el = this.el.shop;
    const render = () => {
      el.innerHTML = `<h2>${title}</h2><p class="desc">${desc}</p><p class="cash">Votre argent : <b>${formatMoney(g.money)}</b></p>`;
      const list = document.createElement('div');
      list.className = 'items';
      items.forEach((it) => {
        const b = document.createElement('button');
        const price = it.price > 0 ? formatMoney(it.price) : it.price < 0 ? `+${formatMoney(-it.price)}` : 'gratuit';
        b.innerHTML = `<span>${it.label}</span><span class="price">${price}</span>`;
        b.onclick = () => { if (it.action() !== false) render(); };
        list.appendChild(b);
      });
      el.appendChild(list);
      const close = document.createElement('button');
      close.className = 'close';
      close.textContent = 'Fermer (Échap)';
      close.onclick = () => this.closeShop();
      el.appendChild(close);
    };
    render();
    el.style.display = 'block';
  }
  closeShop() {
    this.el.shop.style.display = 'none';
    this.shopOpen = false;
    this.game.setPaused(false);
  }

  credits(g) {
    this.big('FIN', 'Le Baron est tombé : la praline de Lyon passe par vous. Merci d’avoir joué à Gran Theft Praline !', 8);
    setTimeout(() => this.toast('Le jeu continue en ville libre : boutiques à braquer, pralines à revendre, police…'), 8000);
    void g;
  }

  // ---- Full map -------------------------------------------------------
  toggleMap() {
    const g = this.game;
    this.mapOpen = !this.mapOpen;
    this.el.fullmap.style.display = this.mapOpen ? 'flex' : 'none';
    g.setPaused(this.mapOpen, 'map');
    if (this.mapOpen) this.drawFullMap();
  }

  drawFullMap() {
    const g = this.game, w = g.world, grid = g.interior ? g.interiors.cityGrid : g.grid;
    const c = this.el.mapCanvas;
    const scale = Math.min((innerHeight * 0.82) / grid.h, (innerWidth * 0.62) / grid.w);
    c.width = grid.w * scale; c.height = grid.h * scale;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(w.mapImage, 0, 0, c.width, c.height);
    const P = (x, z) => [(x - grid.minX) * scale, (z - grid.minZ) * scale];
    this.mapScale = g.interior ? 0 : scale;
    ctx.font = `bold ${Math.max(10, 13 * scale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const label = (x, z, t, color) => {
      const [px, py] = P(x, z);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(t, px + 1, py + 1);
      ctx.fillStyle = color;
      ctx.fillText(t, px, py);
    };
    label(10, -60, 'Rue de la République', '#fff');
    if (w.bellecourCenter) label(w.bellecourCenter.x, w.bellecourCenter.z - 30, 'Place Bellecour', '#fff');
    for (const r of RIVERS) {
      const q = r.frame.project(grid.minX + grid.w / 2, grid.minZ + grid.h * 0.3), p = r.frame.point(q.u, 0);
      label(p.x, p.z, r.id === 'rhone' ? 'Rhône' : 'Saône', '#cfe8ff');
    }
    for (const [id, poi] of Object.entries(w.pois)) {
      const [px, py] = P(poi.x, poi.z);
      ctx.fillStyle = poi.color;
      ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      if (['comptoir', 'pralus', 'armurerie', 'planque', 'peinture', 'garage', 'boulangerie', 'hopital', 'commissariat'].includes(id)) label(poi.x, poi.z - 9, poi.name, '#fff');
    }
    for (const t of w.traboules) {
      for (const d of [t.a, t.b]) {
        const [px, py] = P(d.x, d.z);
        ctx.fillStyle = '#8fd3ff';
        ctx.fillRect(px - 3, py - 3, 6, 6);
      }
    }
    for (const d of w.shopDoors || []) {
      const b = BRANDS[d.brand];
      const [px, py] = P(d.x, d.z);
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      if (!b.noLabel) label(d.x, d.z + 12, b.short, '#ffe9a8');
      else { ctx.save(); ctx.fillStyle = b.iconColor; ctx.font = 'bold 9px system-ui'; ctx.textAlign = 'center'; ctx.fillText(b.icon, px, py + 3); ctx.restore(); }
    }
    for (const st of w.metroStations || []) for (const e of st.entrances) {
      const [px, py] = P(e.x, e.z);
      ctx.fillStyle = '#d6001c'; ctx.fillRect(px - 6, py - 6, 12, 12);
      ctx.fillStyle = '#fff'; ctx.fillText('M', px, py + 4);
    }
    for (const h of g.pickups.hints) {
      const [px, py] = P(h.x, h.z);
      ctx.fillStyle = '#e0559a'; ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
    }
    if (g.missions.blip) {
      const [px, py] = P(g.missions.blip.x, g.missions.blip.z);
      ctx.fillStyle = '#ff4fa3';
      ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.fill();
    }
    if (this.waypoint && !g.interior) {
      // A flag on a pole.
      const [wx, wy] = P(this.waypoint.x, this.waypoint.z);
      ctx.fillStyle = '#ffd34d'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(wx, wy, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillRect(wx - 1, wy - 22, 2, 18);
      ctx.beginPath(); ctx.moveTo(wx + 1, wy - 22); ctx.lineTo(wx + 14, wy - 17); ctx.lineTo(wx + 1, wy - 12); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    const pl = g.player;
    const [px, py] = P(pl.x, pl.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-pl.heading + Math.PI);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.fill();
    ctx.restore();
    $('map-legend').innerHTML = `
      <h3>Carte de la Presqu'île</h3>
      <p>Données : IGN BD TOPO (rue de la République), commerces, feux, lampadaires, bancs et mobilier © les contributeurs OpenStreetMap (ODbL), numéros et noms de rues Base Adresse Nationale et Métropole de Lyon, toits relevés en 3D, sol des rues, bassin de la fontaine des Jacobins, arbres et mobilier de la Métropole de Lyon (Licence Ouverte). Place Bellecour à ses vraies dimensions (312 × 200 m), avec ses vrais commerces et numéros et ceux de ses rues, ses arbres, pelouses, monuments, lampadaires, bancs, corbeilles, fontaines et bouches de métro à leur vraie place, des mêmes sources. Façades photographiées d'après la photomaille 2023 et les photos 360° de la Métropole de Lyon et des contributeurs Panoramax (Licence Ouverte ; photos d'olimago et de nuxper_np sous CC BY-SA 4.0 pour le Grand Hôtel-Dieu et Ainay, de benoitdd sous CC BY-SA 4.0 pour les ruelles du Vieux Lyon). Pavés et dalles d'après des relevés Poly Haven (CC0).</p>
      <ul>
        <li><i class="c-comptoir"></i>Lulu, au Comptoir du Palais (missions, revente des pralines)</li>
        <li><i class="c-pralus"></i>Boutique Pralus, 32 rue de Brest</li>
        <li><i class="c-planque"></i>Planque (sauvegarde)</li>
        <li><i class="c-arme"></i>Armurerie</li>
        <li><i class="c-boul"></i>Boulangerie (soins)</li>
        <li><i class="c-peint"></i>Peinture Express (préparation, efface la recherche)</li>
        <li><i class="c-garage"></i>Garage (revente de voitures)</li>
        <li><i class="c-trab"></i>Traboules</li>
        <li><i class="c-shop"></i>Boutiques à visiter (McDo, Starbucks, Fnac, H&amp;M, Monoprix, office du tourisme)</li>
        <li><i class="c-quartier"></i>Commerces du quartier : boulangeries (B), pharmacies (+), bars-tabac PMU (T), salles de sport (G)</li>
        <li><i class="c-metro"></i>Métro A · D</li>
        <li><i class="c-obj"></i>Objectif</li>
        <li><i class="c-wp"></i>Point de passage : clic pour le placer, clic droit pour l’effacer</li>
      </ul>
      <p>Missions : ${Math.min(g.missions.index, MISSIONS.length)} / ${MISSIONS.length}<br>
      Pralines cachées : ${g.save.pralines.length} / ${PRALINE_COUNT}</p>
      <p class="dim">M ou Échap pour fermer</p>`;
  }

  // ---- Minimap ----------------------------------------------------------
  drawMinimap(dt) {
    const g = this.game, pl = g.player, grid = g.grid;
    const ctx = this.mctx, W = this.mini.width, H = this.mini.height;
    if (g.interior) {
      const b = BRANDS[g.interior.def.brand];
      ctx.save();
      ctx.clearRect(0, 0, W, H);
      ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#1b1d24'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = b.color; ctx.fillRect(0, H / 2 - 30, W, 60);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.short, W / 2, H / 2 - 6);
      ctx.font = '12px system-ui'; ctx.fillText('intérieur · E pour sortir', W / 2, H / 2 + 16);
      ctx.restore();
      return;
    }
    const zoom = pl.vehicle ? 1.1 + Math.min(pl.vehicle.speed, 40) * 0.012 : 1.0; // metres per pixel
    const yaw = g.cam.yaw;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#3f5f78';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    // Up on the minimap = camera forward.
    ctx.rotate(yaw);
    ctx.scale(1 / zoom, 1 / zoom);
    ctx.translate(-(pl.x - grid.minX), -(pl.z - grid.minZ));
    ctx.imageSmoothingEnabled = false;
    // (only the part of the city map round him: the circle shows R metres
    // each way; markers further off are skipped too)
    const R = (W / 2) * zoom + 12, img = g.world.mapImage;
    {
      const x0 = Math.max(0, Math.floor(pl.x - grid.minX - R)), y0 = Math.max(0, Math.floor(pl.z - grid.minZ - R));
      const x1 = Math.min(img.width, Math.ceil(pl.x - grid.minX + R)), y1 = Math.min(img.height, Math.ceil(pl.z - grid.minZ + R));
      if (x1 > x0 && y1 > y0) ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }
    const off = (x, z) => Math.abs(x - pl.x) > R || Math.abs(z - pl.z) > R;
    const P = (x, z) => [x - grid.minX, z - grid.minZ];
    // GPS route.
    this.routeT -= dt;
    const b = g.missions.blip;
    if (b && this.routeT <= 0) {
      this.routeT = 1.2;
      this.route = dist(pl.x, pl.z, b.x, b.z) > 15 ? grid.findPath(pl.x, pl.z, b.x, b.z, 30000, 1.0) : null;
    }
    if (!b) this.route = null;
    // Route to the waypoint, under the mission route.
    const wp = this.waypoint;
    this.wpT -= dt;
    if (wp && this.wpT <= 0) {
      this.wpT = 1.2;
      this.wpRoute = grid.findPath(pl.x, pl.z, wp.x, wp.z, 30000, 1.0);
    }
    if (wp && this.wpRoute) {
      ctx.strokeStyle = '#ffd34d';
      ctx.lineWidth = 4 * zoom;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(...P(pl.x, pl.z));
      for (const p of this.wpRoute) ctx.lineTo(...P(p.x, p.z));
      ctx.stroke();
    }
    if (this.route) {
      ctx.strokeStyle = '#ff4fa3';
      ctx.lineWidth = 4 * zoom;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(...P(pl.x, pl.z));
      for (const p of this.route) ctx.lineTo(...P(p.x, p.z));
      ctx.stroke();
    }
    const dot = (x, z, r, color, stroke = '#fff') => {
      if (off(x, z)) return;
      const [px, py] = P(x, z);
      ctx.beginPath(); ctx.arc(px, py, r * zoom, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
      if (stroke) { ctx.lineWidth = 1.5 * zoom; ctx.strokeStyle = stroke; ctx.stroke(); }
    };
    for (const [id, poi] of Object.entries(g.world.pois)) {
      if (id === 'comptoir' && (g.missions.active || g.missions.index >= MISSIONS.length)) continue;
      if (SHOP_ICONS[id] || id === 'comptoir' || id === 'hopital' || id === 'commissariat') dot(poi.x, poi.z, 5, poi.color);
    }
    for (const t of g.world.traboules) {
      for (const d of [t.a, t.b]) {
        if (off(d.x, d.z)) continue;
        const [px, py] = P(d.x, d.z);
        ctx.fillStyle = '#8fd3ff';
        ctx.fillRect(px - 2.5 * zoom, py - 2.5 * zoom, 5 * zoom, 5 * zoom);
      }
    }
    // Shops with interiors, metro stations, revealed pralines.
    for (const d of g.world.shopDoors || []) {
      if (off(d.x, d.z)) continue;
      const b = BRANDS[d.brand];
      dot(d.x, d.z, 6, b.color);
      const [px, py] = P(d.x, d.z);
      ctx.save(); ctx.translate(px, py); ctx.rotate(-yaw); ctx.scale(zoom, zoom);
      ctx.fillStyle = b.iconColor; ctx.font = 'bold 8px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.icon, 0, 0.5);
      ctx.restore();
    }
    for (const st of g.world.metroStations || []) {
      for (const e of st.entrances) {
        if (off(e.x, e.z)) continue;
        const [px, py] = P(e.x, e.z);
        ctx.fillStyle = '#d6001c';
        ctx.fillRect(px - 4 * zoom, py - 4 * zoom, 8 * zoom, 8 * zoom);
      }
    }
    for (const h of g.pickups.hints) dot(h.x, h.z, 4, '#e0559a', '#ffd34d');
    const flash = Math.floor(g.time * 4) % 2;
    if (g.river) g.river.drawMinimap(ctx, P, zoom, dot, flash);
    // (the helicopter on its pad, or wherever he left it)
    if (g.helis) for (const hh of g.helis.list) if (!hh.dead && pl.vehicle !== hh) dot(hh.x, hh.z, 4.5, '#f1f1ec', '#1f6fb8');
    // Search zone: where the police are combing the streets for you.
    const pol = g.police;
    if (pol.wanted > 0 && !pol.seen && pol.lastSeen) {
      const [sx0, sz0] = P(pol.lastSeen.x, pol.lastSeen.z);
      ctx.beginPath(); ctx.arc(sx0, sz0, pol.searchRadius, 0, Math.PI * 2);
      ctx.fillStyle = flash ? 'rgba(255,48,48,0.16)' : 'rgba(48,96,255,0.16)'; ctx.fill();
      ctx.lineWidth = 2 * zoom; ctx.strokeStyle = flash ? 'rgba(255,48,48,0.7)' : 'rgba(48,96,255,0.7)'; ctx.stroke();
    }
    for (const b of g.combat ? g.combat.blocks : []) {
      const [bx, bz] = P(b.x, b.z);
      ctx.fillStyle = flash ? '#ff3030' : '#ffffff';
      ctx.fillRect(bx - 5 * zoom, bz - 1.5 * zoom, 10 * zoom, 3 * zoom);
    }
    // (his own car, when he is not in it)
    const mine = g.myCar && g.myCar.v;
    if (mine && !mine.removed && !mine.dead && mine !== g.player.vehicle) dot(mine.x, mine.z, 4.5, '#2ec4ff', '#ffffff');
    for (const v of g.police.units) if (!v.dead) dot(v.x, v.z, 4, flash ? '#ff3030' : '#3060ff', null);
    // While they search: what each cop on foot can see, as a cone.
    if (pol.wanted > 0 && !pol.seen) {
      const night = Math.max(0, Math.min(1, (g.sky.night - 0.35) / 0.5)), r = 45 * (1 - 0.6 * night) * (g.player.sneak ? 0.6 : 1);
      ctx.fillStyle = 'rgba(255,220,120,0.16)';
      for (const c of g.police.cops) {
        if (c.dead || c.inVehicle || Math.abs(c.x - g.player.x) > 90 || Math.abs(c.z - g.player.z) > 90) continue;
        const h = c.vh ?? c.heading, [cx, cz] = P(c.x, c.z);
        ctx.beginPath(); ctx.moveTo(cx, cz);
        for (let k = -6; k <= 6; k++) { const a = h + k * 0.29, [qx, qz] = P(c.x + Math.sin(a) * r, c.z + Math.cos(a) * r); ctx.lineTo(qx, qz); }
        ctx.closePath(); ctx.fill();
      }
    }
    for (const c of g.police.cops) if (!c.dead) dot(c.x, c.z, 2.5, flash ? '#3060ff' : '#ff3030', null);
    // (witnesses on the phone to the police)
    for (const p of g.peds.callers || []) if (p.state === 'phone') dot(p.x, p.z, 3.5, flash ? '#ffffff' : '#ff8a1a', '#000');
    if (g.police.heli) dot(g.police.heli.x, g.police.heli.z, 5, '#ffffff', '#3060ff');
    if (g.news && g.news.heli) dot(g.news.heli.x, g.news.heli.z, 4, '#ffffff', '#d02020');
    if (g.encounters) g.encounters.drawMinimap(dot, flash);
    ctx.restore();
    // Waypoint and objective blips, clamped to the edge.
    if (wp) {
      const dx = wp.x - pl.x, dz = wp.z - pl.z;
      let sx = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / zoom;
      let sy = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / zoom;
      const r = Math.hypot(sx, sy), maxR = W / 2 - 10;
      if (r > maxR) { sx *= maxR / r; sy *= maxR / r; }
      ctx.beginPath(); ctx.arc(W / 2 + sx, H / 2 + sy, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd34d'; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    if (b) {
      const dx = b.x - pl.x, dz = b.z - pl.z;
      const a = yaw;
      let sx = (dx * Math.cos(a) - dz * Math.sin(a)) / zoom;
      let sy = (dx * Math.sin(a) + dz * Math.cos(a)) / zoom;
      const r = Math.hypot(sx, sy), maxR = W / 2 - 10;
      if (r > maxR) { sx *= maxR / r; sy *= maxR / r; }
      ctx.beginPath(); ctx.arc(W / 2 + sx, H / 2 + sy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#ff4fa3'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    }
    // Player arrow.
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-(pl.heading - yaw + Math.PI));
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // North marker.
    const nx = W / 2 + Math.sin(yaw) * (W / 2 - 12), ny = H / 2 - Math.cos(yaw) * (H / 2 - 12);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
  }

  update(dt) {
    const g = this.game, pl = g.player, el = this.el;
    if (this.waypoint && !g.interior && dist(pl.x, pl.z, this.waypoint.x, this.waypoint.z) < 12) {
      this.waypoint = null; this.wpRoute = null;
      g.audio.chime();
      this.toast('Vous êtes arrivé.');
    }
    if (g.money !== this.lastMoney) { el.money.textContent = formatMoney(g.money); this.lastMoney = g.money; }
    const sc = g.stock ? g.stock.count : 0;
    if (sc !== this.lastStock && el.stock) { el.stock.textContent = sc ? `${sc} boîte${sc > 1 ? 's' : ''} de pralines` : ''; this.lastStock = sc; }
    // Stars.
    const w = g.police.wanted;
    const blink = w > 0 && !g.police.seen && Math.floor(g.time * 3) % 2 === 0;
    const sk = w * 2 + (blink ? 1 : 0);
    if (sk !== this.starKey) {
      this.starKey = sk;
      let s = '';
      for (let i = 0; i < 5; i++) s += `<span class="${i < w ? (blink ? 'on blink' : 'on') : ''}">★</span>`;
      el.stars.innerHTML = s;
    }
    const wd = WEAPONS[pl.weapon];
    const inv = pl.ammo[pl.weapon];
    setText(el.weapon, inv && inv.sup ? `${wd.name} · silencieux` : wd.name);
    setText(el.ammo, wd.melee ? '' : !inv ? '' : wd.pour ? `${Math.ceil(inv.clip)} %${g.fuel.pouring ? ' · verse…' : ''}` : wd.throw ? `× ${inv.clip + inv.reserve}` : `${inv.clip} / ${inv.reserve}${g.weapons.reloadT > 0 ? ' · recharge…' : ''}`);
    setStyle(el.health, 'width', `${Math.max(0, pl.health).toFixed(1)}%`);
    setStyle(el.armor, 'width', `${Math.max(0, pl.armor).toFixed(1)}%`);
    setStyle(el.armor.parentElement, 'display', pl.armor > 0 ? 'block' : 'none');
    this.zoneT = (this.zoneT || 0) - dt;
    if (this.zoneT <= 0 || g.interior !== this.zoneIn) {
      this.zoneT = 0.25; this.zoneIn = g.interior;
      setText(el.zone, g.interior ? BRANDS[g.interior.def.brand].name : g.world.zoneName(pl.x, pl.z));
    }
    setText(el.clock, g.sky.label() + (g.weather ? '  ' + { soleil: '☀', nuageux: '☁', pluie: '🌧', orage: '⛈' }[g.weather.state] : ''));
    // Help text (set by systems each frame).
    setStyle(el.help, 'display', this.helpSet && this.helpText ? 'block' : 'none');
    setText(el.help, this.helpText);
    this.helpSet = false;
    // Toasts.
    for (const t of this.toasts) t.life -= dt;
    this.toasts = this.toasts.filter((t) => t.life > 0);
    // DOM nodes, not markup: the page must run under a CSP without 'unsafe-inline'.
    while (el.toast.children.length > this.toasts.length) el.toast.lastChild.remove();
    this.toasts.forEach((t, i) => {
      let d = el.toast.children[i];
      if (!d) { d = document.createElement('div'); el.toast.appendChild(d); }
      if (d.textContent !== t.t) d.textContent = t.t;
      setStyle(d, 'opacity', Math.min(1, t.life).toFixed(2));
    });
    if (this.bigT > 0) { this.bigT -= dt; if (this.bigT <= 0) el.big.style.display = 'none'; }
    setStyle(el.crosshair, 'display', (!pl.vehicle || pl.driveAim !== null) && !pl.dead && (g.input.aiming() || g.input.firing()) && pl.weapon !== 'fists' && !(g.combat && g.combat.scoped) ? 'block' : 'none');
    const bl = g.weapons.bloom || 0;
    if (Math.abs(bl - (this.bloomShown || 0)) > 0.02) { this.bloomShown = bl; el.crosshair.style.transform = `scale(${(1 + bl * 0.5).toFixed(2)})`; }
    el.crosshair.classList.toggle('target', !!(pl.aimTarget && (pl.aimTarget.kind === 'ped' || pl.aimTarget.kind === 'vehicle')));
    if (pl.vehicle) {
      setStyle(el.speed, 'display', 'block');
      if (!this.speedNum) {
        el.speed.innerHTML = '<span></span> <small>km/h</small><div class="vh"><div></div></div>';
        this.speedNum = el.speed.querySelector('span');
        this.speedBar = el.speed.querySelector('.vh div');
      }
      setText(this.speedNum, String(Math.round(pl.vehicle.speed * 3.6)));
      setStyle(this.speedBar, 'width', `${((100 * pl.vehicle.health) / pl.vehicle.maxHealth).toFixed(1)}%`);
    } else setStyle(el.speed, 'display', 'none');
    // (bullets cracking past: the edges of the view darken a moment)
    setStyle(el.suppress, 'opacity', Math.min(0.7, (pl.suppress || 0) * 0.75).toFixed(2));
    // Tear gas in the eyes: a milky haze with red rims, wavering.
    const gs = pl.gas || 0;
    setStyle(el.gas, 'opacity', gs > 0.01 ? Math.min(0.88, gs * (0.8 + 0.12 * Math.sin(performance.now() * 0.004))).toFixed(2) : '0');
    setStyle(el.hurt, 'opacity', Math.min(0.6, pl.hurtFlash * 2 + (pl.health < 25 ? 0.25 + Math.sin(g.time * 5) * 0.1 : 0)).toFixed(2));
    setStyle(el.arrest, 'display', g.police.arrest > 0.1 ? 'block' : 'none');
    // (the minimap at 30 images a second: a rotated map is costly to draw)
    this.miniAcc = (this.miniAcc || 0) + dt;
    if (this.miniAcc >= 1 / 31) { this.drawMinimap(this.miniAcc); this.miniAcc = 0; }
  }
}
