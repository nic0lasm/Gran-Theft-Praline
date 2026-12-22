// HUD: money, stars, weapon, health/armour, minimap with GPS, objective,
// dialogue subtitles, big messages, notification feed, shops, full map.

import { WEAPONS } from '../systems/weapons.js';
import { modLabel, clipOf } from '../systems/gunMods.js';
import { WEAPON_ICONS } from '../systems/combat.js';
import { RIVERS } from '../world/riverScene.js';
import { SHOP_ICONS, PRALINE_COUNT } from '../systems/pickups.js';
import { MISSIONS } from '../systems/missions.js';
import { formatMoney, dist } from '../util.js';
import { BRANDS } from '../world/brands.js';
import { T } from '../world/grid.js';
import { SPEAKER_COLORS, CROWD_COLOR, COP_COLOR } from './speakers.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
// DOM writes only when the value changes: an unchanged textContent or style
// write still costs a style recalc (and textContent a new text node).
const setText = (n, v) => { if (n._t !== v) { n._t = v; n.textContent = v; } };
const setStyle = (n, k, v) => { const c = n._s || (n._s = {}); if (c[k] !== v) { c[k] = v; n.style[k] = v; } };
const setCls = (n, k, on) => { const c = n._c || (n._c = {}); if (c[k] !== on) { c[k] = on; n.classList.toggle(k, on); } };
const div = (cls, text) => { const d = document.createElement('div'); if (cls) d.className = cls; if (text != null) d.textContent = text; return d; };
const svgEl = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };


// Keys named in help lines, drawn as key caps.
const KEYS = /(^|[\s(«])(Espace|Entrée|Échap|Maj|Tab|Ctrl|Clic droit|Clic gauche|[B-HJ-NP-Z])(?=$|[\s,.:;)»])/g;
// « E : acheter »: a key and what it does here, one of the prompts.
const PROMPT = /^(Espace|Entrée|Échap|Maj|Tab|Clic(?: droit| gauche)?|Q \/ D|Q\/D|[A-Z])( maintenu| \(maintenu\)| \(à répétition\))? : (.+)$/;
// « Name : « line » rest »: a line spoken by someone (phone calls, radio).
const SPOKEN = /^([A-ZÉÀ][^:«»]{1,38}?) : « (.+?) »(.*)$/;
const HELP_CACHE = new Map();
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Weather pictograms (24 × 24, stroked).
const WEATHER = {
  soleil: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  nuageux: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.2 4.4 4.4 0 0 0 7 18z"/>',
  pluie: '<path d="M7 14h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 5.2 4.4 4.4 0 0 0 7 14z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  orage: '<path d="M7 13h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 4.2 4.4 4.4 0 0 0 7 13z"/><path d="M12.5 13l-2.5 4.5h3l-2 4.5"/>',
  // (a snow crystal: the frost)
  gel: '<path d="M12 2.5v19M3.8 7.25l16.4 9.5M3.8 16.75l16.4-9.5M9.5 4.2 12 6l2.5-1.8M9.5 19.8 12 18l2.5 1.8M4.6 10.3l2.8-.3-1.3-2.6M19.4 13.7l-2.8.3 1.3 2.6M4.6 13.7l2.8.3-1.3 2.6M19.4 10.3l-2.8-.3 1.3-2.6"/>',
  brouillard: '<path d="M4 9h16M3 13h18M5 17h14"/>',
};
const STAR = 'M12 1.8l3.05 6.6 7.15.8-5.3 4.9 1.45 7.1L12 17.6l-6.35 3.6 1.45-7.1-5.3-4.9 7.15-.8z';

// Minimap: a rounded rectangle, the player a little below the middle (more
// of the road ahead is shown).
const MINI_W = 284, MINI_H = 184, MINI_CY = 0.6;
const GAUGE_C = 2 * Math.PI * 52, GAUGE_ARC = 0.75;

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = {
      root: $('hud'), money: $('money'), moneyDelta: $('money-delta'), stock: $('stock'), stars: $('stars'), weapon: $('weapon'), ammo: $('ammo'), weaponBox: $('weaponbox'),
      health: $('health-bar'), armor: $('armor-bar'), zone: $('zone'), clock: $('clock'), weatherIc: $('weather-ic'), help: $('help'),
      objective: $('objective'), subs: $('subs'), subtitle: $('subtitle'), big: $('big'), bigTitle: $('big-title'), bigSub: $('big-sub'),
      toast: $('toast'), crosshair: $('crosshair'), speed: $('speed'), fade: $('fade'), hurt: $('hurt'), suppress: $('suppress'), gas: $('gas'),
      progress: $('progress'), progressBar: $('progress-bar'), progressLabel: $('progress-label'), timer: $('timer'),
      radio: $('radio'), shop: $('shop'), fullmap: $('fullmap'), mapCanvas: $('map-canvas'), arrest: $('arrest'),
    };
    this.mini = $('minimap');
    this.mctx = this.mini.getContext('2d');
    this.miniSize();
    addEventListener('resize', () => { this.miniDirty = true; });
    this.helpText = '';
    this.helpSet = false;
    // What the keys do here: one row a key, the first to claim it has it
    // (the first asked is also the first to answer the press).
    this.prompts = new Map();
    this.strong = new Set();
    this.promptEl = $('prompts'); this.relock = $('relock');
    this.toasts = [];
    this.lines = [];
    this.missionLine = false;
    this.bigT = 0;
    this.route = null;
    this.routeT = 0;
    this.shopOpen = false;
    this.mapOpen = false;
    this.lastMoney = -1;
    this.deltaT = 0;
    this.deltaSum = 0;
    // Wanted stars: five drawn once, then only their classes change.
    this.starEls = [];
    for (let i = 0; i < 5; i++) {
      const s = svgEl('svg', { viewBox: '0 0 24 24', class: 'star' });
      s.appendChild(svgEl('path', { d: STAR }));
      this.el.stars.appendChild(s);
      this.starEls.push(s);
    }
    // Weapon silhouette.
    const wi = svgEl('svg', { viewBox: '0 0 48 24', class: 'wic' });
    this.weaponPath = svgEl('path', { d: WEAPON_ICONS.fists, fill: 'currentColor' });
    wi.appendChild(this.weaponPath);
    this.el.weaponBox.prepend(wi);
    // Waypoint set by clicking on the big map (right click clears it).
    this.waypoint = null;
    this.wpRoute = null;
    this.wpT = 0;
    this.el.mapCanvas.addEventListener('click', (e) => this.mapClick(e, false));
    this.el.mapCanvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this.mapClick(e, true); });
  }

  // The minimap's canvas at the screen's pixel density (sharp on a Mac),
  // drawn in CSS pixels.
  miniSize() {
    const small = innerWidth <= 720;
    this.mW = small ? 196 : MINI_W; this.mH = small ? 128 : MINI_H;
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.mini.width = Math.round(this.mW * this.dpr); this.mini.height = Math.round(this.mH * this.dpr);
    this.mini.style.width = `${this.mW}px`; this.mini.style.height = `${this.mH}px`;
    this.miniDirty = false;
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

  // A line of help. « key : action » parts go to the key prompts, the rest
  // is a sentence, top left.
  help(t) {
    if (!t) { this.helpText = ''; this.helpSet = true; return; }
    if (t.indexOf(' : ') < 0) { this.helpText = t; this.helpSet = true; return; }
    let P = HELP_CACHE.get(t);
    if (!P) {
      P = { rows: [], text: '' };
      for (const part of t.split(' · ')) {
        const m = PROMPT.exec(part.trim());
        if (m) P.rows.push([m[1], m[3], !!m[2]]); else P.text += (P.text ? ' · ' : '') + part;
      }
      if (HELP_CACHE.size > 400) HELP_CACHE.clear();
      HELP_CACHE.set(t, P);
    }
    for (const r of P.rows) this.offer(r[0], r[1], false, r[2]);
    if (P.text) { this.helpText = P.text; this.helpSet = true; }
  }

  // A key prompt for this frame. A weak one (sit on a bench, greet) gives
  // way to anything else on the same key.
  offer(key, text, weak = false, hold = false, force = false) {
    const id = hold ? key + '+' : key;
    const o = this.prompts.get(id);
    if (!weak) this.strong.add(key);
    if (o && !force && (!o.weak || weak)) return;
    this.prompts.set(id, { key, text, weak, hold });
  }

  // Is something that matters offered on this key (this frame or the last)?
  offeredBy(key) { return this.strong.has(key) || !!(this.strongPrev && this.strongPrev.has(key)); }

  drawPrompts() {
    const list = [...this.prompts.values()];
    // (the acts first, then the small things; five at most)
    list.sort((a, b) => a.weak - b.weak);
    if (list.length > 5) list.length = 5;
    const sig = list.map((o) => `${o.key}|${o.text}|${o.hold}`).join('\n');
    if (sig !== this.promptSig) {
      this.promptSig = sig;
      this.promptEl.replaceChildren(...list.map((o) => {
        const r = div(o.weak ? 'row weak' : 'row'), k = document.createElement('kbd');
        k.textContent = o.key;
        const t = o.text.trim();
        r.append(k, div('t', (o.hold ? 'maintenir : ' : '') + t));
        return r;
      }));
      setStyle(this.promptEl, 'display', list.length ? 'flex' : 'none');
    }
    this.prompts.clear();
    const s = this.strongPrev || new Set();
    s.clear();
    this.strongPrev = this.strong; this.strong = s;
  }
  objective(t) {
    const o = this.el.objective;
    if (o._t === (t || '')) return;
    o._t = t || '';
    o.replaceChildren();
    if (t) { o.append(div('tag', 'Objectif'), div('txt', t)); o.classList.remove('pop'); void o.offsetWidth; o.classList.add('pop'); }
    o.style.display = t ? 'flex' : 'none';
  }
  // The story's dialogue: one line held at the bottom of the screen until
  // the next one (missions.js dialog steps).
  subtitle(who, text) {
    const s = this.el.subtitle;
    if (!who) { s.style.display = 'none'; this.missionLine = false; return; }
    s.replaceChildren(this.speaker(who, SPEAKER_COLORS[who] || CROWD_COLOR), document.createTextNode(text));
    s.style.display = 'block';
    s.classList.remove('in'); void s.offsetWidth; s.classList.add('in');
    this.missionLine = true;
  }
  speaker(name, color) {
    const b = document.createElement('b');
    b.textContent = `${name} : `;
    b.style.color = color;
    return b;
  }
  // What people round him say (systems/speech.js): captions under the story
  // line, the newest at the bottom, two at most.
  line(name, text, color, life, far) {
    // (a speaker's new line replaces his last one; under the story's
    // dialogue, one line of the street at most)
    for (let i = this.lines.length - 1; i >= 0; i--) if (this.lines[i].name === name) { this.lines[i].el.remove(); this.lines.splice(i, 1); }
    const d = div(far || this.missionLine ? 'line far' : 'line');
    d.append(this.speaker(name, color), document.createTextNode(text));
    this.el.subs.insertBefore(d, this.el.subtitle);
    this.lines.push({ el: d, life, name });
    while (this.lines.length > (this.missionLine ? 1 : 2)) this.lines.shift().el.remove();
  }
  // Notifications go to the feed over the minimap; a spoken line in one
  // (« Sami : « … » », the police radio) becomes a subtitle instead, what
  // follows it stays a notification.
  toast(t) {
    const m = SPOKEN.exec(t);
    if (m && m[1].split(' ').length <= 4) {
      const who = m[1];
      const color = who.startsWith('Radio police') ? COP_COLOR : SPEAKER_COLORS[who] || CROWD_COLOR;
      this.line(who, m[2], color, Math.min(6, 2.4 + m[2].length * 0.055), false);
      const rest = m[3].trim().replace(/^\((.*)\)$/, '$1').replace(/^[.,·—–-]\s*/, '');
      if (rest) this.toast(rest);
      return;
    }
    const d = div('note', t);
    this.el.toast.appendChild(d);
    this.toasts.push({ t, el: d, life: 4.5 });
    while (this.toasts.length > 3) this.toasts.shift().el.remove();
  }
  // The car radio's station and song, top centre for a few seconds.
  radio(station, song) {
    const r = this.el.radio;
    r.replaceChildren(div('st', station), ...(song ? [div('song', song)] : []));
    r.style.display = 'block';
    r.classList.remove('in'); void r.offsetWidth; r.classList.add('in');
    this.radioT = 3.2;
  }
  big(title, sub = '', dur = 3) {
    this.el.bigTitle.textContent = title;
    this.el.bigSub.textContent = sub;
    this.el.bigSub.style.display = sub ? 'block' : 'none';
    const b = this.el.big;
    b.style.display = 'flex';
    b.classList.remove('in'); void b.offsetWidth; b.classList.add('in');
    this.bigT = dur;
  }
  progress(label, k) {
    if (label === null) { setStyle(this.el.progress, 'display', 'none'); return; }
    setStyle(this.el.progress, 'display', 'block');
    setText(this.el.progressLabel, label);
    setStyle(this.el.progressBar, 'width', `${(Math.max(0, Math.min(1, k)) * 100).toFixed(1)}%`);
  }
  // Timing mini-game: a cursor sweeping a bar with a green zone.
  meter(label, k, zone) {
    if (!this.meterEl) {
      const el = document.createElement('div');
      el.id = 'meter';
      el.innerHTML = '<div class="label"></div><div class="track"><div class="zone"></div><div class="cursor"></div></div><div class="hint"><kbd>E</kbd> au bon moment</div>';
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
    if (sec === null) { setStyle(this.el.timer, 'display', 'none'); return; }
    setStyle(this.el.timer, 'display', 'block');
    const s = Math.max(0, Math.ceil(sec));
    setText(this.el.timer, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    setCls(this.el.timer, 'urgent', s < 30);
  }
  fade(dur, mid) {
    const f = this.el.fade;
    f.style.transition = `opacity ${dur / 2}s`;
    f.style.opacity = 1;
    // (mid may give a promise: black until it is kept, ui/retry.js)
    const clear = () => { f.style.opacity = 0; };
    setTimeout(() => {
      let r = null;
      // (whatever goes wrong under the black, it lifts)
      try { r = mid && mid(); } catch (e) { this.game.logError(e); }
      if (r && r.then) r.then(clear, clear); else clear();
    }, (dur / 2) * 1000);
  }

  // items: a list, or a function giving it again after each choice;
  // opts.side: on the right (the scene on the left stays seen), opts.desc a
  // function for a changing line, opts.onClose.
  shop(title, desc, items, opts = {}) {
    const g = this.game;
    if (this.shopOpen && this.shopOpts && this.shopOpts.onClose) this.shopOpts.onClose();
    this.shopOpen = true;
    this.shopOpts = opts;
    g.setPaused(true, 'shop');
    const el = this.el.shop;
    el.classList.toggle('side', !!opts.side);
    const render = () => {
      this.shopRows = [];
      el.replaceChildren();
      const head = div('head');
      const h = document.createElement('h2'); h.textContent = title;
      const cash = div('cash'); cash.append(document.createTextNode('Votre argent '), Object.assign(document.createElement('b'), { textContent: formatMoney(g.money) }));
      head.append(h, cash);
      const p = document.createElement('p'); p.className = 'desc'; p.textContent = opts.desc ? opts.desc() : desc;
      el.append(head, p);
      const list = div('items');
      (typeof items === 'function' ? items() : items).forEach((it) => {
        const b = document.createElement('button');
        const price = it.tag ? it.tag : it.price > 0 ? formatMoney(it.price) : it.price < 0 ? `+${formatMoney(-it.price)}` : 'gratuit';
        const a = document.createElement('span'); a.textContent = it.label;
        const pr = document.createElement('span'); pr.className = 'price'; pr.textContent = price;
        b.append(a, pr);
        const i = this.shopRows.length;
        b.tabIndex = -1;
        b.onclick = () => { this.shopSel = i; b.blur(); if (it.action() !== false && this.shopOpen && this.shopOpts === opts) render(); };
        b.onmousemove = () => { if (this.shopSel !== i) this.shopAim(i, false); };
        this.shopRows.push(b);
        list.appendChild(b);
      });
      el.appendChild(list);
      const close = document.createElement('button');
      close.className = 'close';
      close.textContent = 'Fermer (Échap)';
      close.tabIndex = -1;
      close.onclick = () => this.closeShop();
      el.append(close, div('hint', '↑ ↓ : choisir · Entrée : valider'));
      this.shopAim(Math.min(this.shopSel, this.shopRows.length - 1), false);
    };
    this.shopSel = 0;
    render();
    el.scrollTop = 0;
    el.style.display = 'block';
  }
  // The shop at the keyboard (or the pad): the arrows or the movement keys,
  // Enter, E or Space.
  shopAim(i, scroll = true) {
    const R = this.shopRows || [];
    if (!R.length) return;
    this.shopSel = (i + R.length) % R.length;
    R.forEach((b, k) => b.classList.toggle('on', k === this.shopSel));
    if (scroll) R[this.shopSel].scrollIntoView({ block: 'nearest' });
  }
  shopKeys(input) {
    if (input.hit('Escape') || input.hit('Backspace') || input.hit('PadBack')) { this.closeShop(); return; }
    if (input.hit('ArrowDown') || input.hit('KeyS')) { this.shopAim(this.shopSel + 1); this.game.audio.click(); }
    if (input.hit('ArrowUp') || input.hit('KeyW') || input.hit('PadUp')) { this.shopAim(this.shopSel - 1); this.game.audio.click(); }
    const b = this.shopRows && this.shopRows[this.shopSel];
    if (b && (input.take('Enter') || input.take('KeyE') || input.take('Space'))) b.click();
  }
  closeShop() {
    this.el.shop.style.display = 'none';
    this.shopOpen = false;
    const o = this.shopOpts;
    this.shopOpts = null;
    if (o && o.onClose) o.onClose();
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
    ctx.font = `600 ${Math.max(11, 14 * scale)}px "Barlow Condensed", system-ui, sans-serif`;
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
      else { ctx.save(); ctx.fillStyle = b.iconColor; ctx.font = '700 9px Inter, system-ui'; ctx.textAlign = 'center'; ctx.fillText(b.icon, px, py + 3); ctx.restore(); }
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
      <p>Données : IGN BD TOPO (rue de la République), commerces, feux, lampadaires, bancs et mobilier © les contributeurs OpenStreetMap (ODbL), numéros et noms de rues Base Adresse Nationale et Métropole de Lyon, toits relevés en 3D, sol des rues, bassin de la fontaine des Jacobins, arbres et mobilier de la Métropole de Lyon (Licence Ouverte). Place Bellecour à ses vraies dimensions (312 × 200 m), avec ses vrais commerces et numéros et ceux de ses rues, ses arbres, pelouses, monuments, lampadaires, bancs, corbeilles, fontaines et bouches de métro à leur vraie place, des mêmes sources. Façades photographiées d'après la photomaille 2023 et les photos 360° de la Métropole de Lyon et des contributeurs Panoramax (Licence Ouverte ; photos d'olimago et de nuxper_np sous CC BY-SA 4.0 pour le Grand Hôtel-Dieu, Ainay et les rues piétonnes de la Presqu'île, de benoitdd sous CC BY-SA 4.0 pour les ruelles du Vieux Lyon). Pavés et dalles d'après des relevés Poly Haven (CC0).</p>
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
    if (this.miniDirty) this.miniSize();
    const ctx = this.mctx, W = this.mW, H = this.mH, dpr = this.dpr;
    const cx = W / 2, cy = H * MINI_CY;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(0, 0, W, H, 14); ctx.clip();
    if (g.interior) {
      const b = BRANDS[g.interior.def.brand];
      ctx.fillStyle = '#12151c'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = b.color; ctx.globalAlpha = 0.85; ctx.fillRect(0, H / 2 - 30, W, 60); ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff'; ctx.font = '700 22px "Barlow Condensed", system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.short.toUpperCase(), W / 2, H / 2 - 7);
      ctx.font = '500 12px Inter, system-ui'; ctx.fillText('Intérieur · E pour sortir', W / 2, H / 2 + 15);
      ctx.restore();
      return;
    }
    const zoom = pl.vehicle ? 1.1 + Math.min(pl.vehicle.speed, 40) * 0.012 : 1.0; // metres per pixel
    const yaw = g.cam.yaw;
    ctx.fillStyle = '#2c4a63';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(cx, cy);
    // Up on the minimap = camera forward.
    ctx.rotate(yaw);
    ctx.scale(1 / zoom, 1 / zoom);
    ctx.translate(-(pl.x - grid.minX), -(pl.z - grid.minZ));
    ctx.imageSmoothingEnabled = false;
    // (only the part of the city map round him: the frame shows R metres
    // at most each way; markers further off are skipped too)
    const R = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * zoom + 12, img = g.world.mapImage;
    {
      const x0 = Math.max(0, Math.floor(pl.x - grid.minX - R)), y0 = Math.max(0, Math.floor(pl.z - grid.minZ - R));
      const x1 = Math.min(img.width, Math.ceil(pl.x - grid.minX + R)), y1 = Math.min(img.height, Math.ceil(pl.z - grid.minZ + R));
      if (x1 > x0 && y1 > y0) ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
      // (the map in the night-blue tones of the HUD, the markers on top
      // left bright)
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = '#8b9ab3';
      ctx.fillRect(pl.x - grid.minX - R, pl.z - grid.minZ - R, 2 * R, 2 * R);
      ctx.globalCompositeOperation = 'source-over';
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
    const path = (pts, color) => {
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(...P(pl.x, pl.z));
      for (const p of pts) ctx.lineTo(...P(p.x, p.z));
      ctx.strokeStyle = 'rgba(8,10,16,0.55)'; ctx.lineWidth = 6.5 * zoom; ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = 4 * zoom; ctx.stroke();
    };
    if (wp && this.wpRoute) path(this.wpRoute, '#ffd34d');
    if (this.route) path(this.route, '#ff4fa3');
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
      ctx.fillStyle = b.iconColor; ctx.font = '700 8px Inter, system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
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
        const h = c.vh ?? c.heading, [cx2, cz2] = P(c.x, c.z);
        ctx.beginPath(); ctx.moveTo(cx2, cz2);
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
    if (g.para) g.para.drawMinimap(dot, flash);
    if (g.bounty) g.bounty.drawMinimap(ctx, P, zoom, dot, flash);
    if (g.racket) g.racket.drawMinimap(dot, flash);
    if (g.fabrique) g.fabrique.drawMinimap(dot, flash);
    if (g.turf) g.turf.drawMinimap(ctx, P, zoom, dot, flash);
    if (g.burglary) g.burglary.drawMinimap(dot, flash);
    if (g.carExport) g.carExport.drawMinimap(ctx, P, zoom, dot, flash);
    if (g.cctv) g.cctv.drawMinimap(ctx, P, zoom, dot);
    if (g.hose) g.hose.drawMinimap(dot, flash);
    if (g.stunts) g.stunts.drawMinimap(dot);
    if (g.carMeet) g.carMeet.drawMinimap(dot);
    if (g.atmRaid) g.atmRaid.drawMinimap(dot);
    if (g.charges) g.charges.drawMinimap(dot);
    ctx.restore();
    // A soft shade at the frame's edges (one gradient fill).
    if (!this.miniShade || this.miniShade.w !== W) {
      const gr = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.35, cx, cy, Math.hypot(W, H) * 0.6);
      gr.addColorStop(0, 'rgba(6,8,14,0)'); gr.addColorStop(1, 'rgba(6,8,14,0.55)');
      this.miniShade = { w: W, gr };
    }
    ctx.save();
    ctx.beginPath(); ctx.roundRect(0, 0, W, H, 14); ctx.clip();
    ctx.fillStyle = this.miniShade.gr; ctx.fillRect(0, 0, W, H);
    // Waypoint and objective blips, held inside the frame when far.
    const edge = (dx, dz, inset) => {
      let sx = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / zoom;
      let sy = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / zoom;
      const kx = sx > 0 ? (W - cx - inset) / sx : sx < 0 ? (inset - cx) / sx : Infinity;
      const ky = sy > 0 ? (H - cy - inset) / sy : sy < 0 ? (inset - cy) / sy : Infinity;
      const k = Math.min(1, kx, ky);
      return [cx + sx * k, cy + sy * k];
    };
    if (wp) {
      const [qx, qy] = edge(wp.x - pl.x, wp.z - pl.z, 10);
      ctx.beginPath(); ctx.arc(qx, qy, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd34d'; ctx.fill(); ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    if (b) {
      const [qx, qy] = edge(b.x - pl.x, b.z - pl.z, 10);
      ctx.beginPath(); ctx.arc(qx, qy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#ff4fa3'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    }
    // Player arrow.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-(pl.heading - yaw + Math.PI));
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6.5, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // North marker, on the frame's edge.
    const [nx, ny] = edge(0, -1e4, 13);
    ctx.beginPath(); ctx.arc(nx, ny, 8, 0, Math.PI * 2); ctx.fillStyle = 'rgba(10,12,18,0.8)'; ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 11px "Barlow Condensed", system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);
    ctx.restore();
  }

  // The speedometer: an arc gauge built once.
  buildSpeed() {
    const el = this.el.speed;
    const s = svgEl('svg', { viewBox: '0 0 120 120', class: 'gauge' });
    const arc = (cls) => svgEl('circle', { cx: 60, cy: 60, r: 52, class: cls, 'stroke-dasharray': `${(GAUGE_C * GAUGE_ARC).toFixed(1)} ${GAUGE_C.toFixed(1)}`, transform: 'rotate(135 60 60)' });
    this.gaugeVal = arc('val');
    s.append(arc('trk'), this.gaugeVal);
    const num = div('num');
    this.speedNum = document.createElement('span');
    const unit = document.createElement('small'); unit.textContent = 'km/h';
    num.append(this.speedNum, unit);
    const vh = div('vh'); this.speedBar = div(); vh.appendChild(this.speedBar);
    el.append(s, num, vh);
  }

  update(dt) {
    const g = this.game, pl = g.player, el = this.el;
    if (this.waypoint && !g.interior && dist(pl.x, pl.z, this.waypoint.x, this.waypoint.z) < 12) {
      this.waypoint = null; this.wpRoute = null;
      g.audio.chime();
      this.toast('Vous êtes arrivé.');
    }
    // Money, and what was just won or spent beside it for a moment.
    if (g.money !== this.lastMoney) {
      if (this.lastMoney >= 0 && Math.abs(g.money - this.lastMoney) >= 1) {
        this.deltaSum = this.deltaT > 0 ? this.deltaSum + (g.money - this.lastMoney) : g.money - this.lastMoney;
        this.deltaT = 2.6;
        const d = el.moneyDelta;
        d.textContent = `${this.deltaSum > 0 ? '+' : '−'}${formatMoney(Math.abs(this.deltaSum))}`;
        d.className = this.deltaSum > 0 ? 'gain' : 'loss';
        d.style.display = 'block';
      }
      setText(el.money, formatMoney(g.money));
      this.lastMoney = g.money;
    }
    if (this.deltaT > 0) { this.deltaT -= dt; if (this.deltaT <= 0) el.moneyDelta.style.display = 'none'; }
    const sc = g.stock ? g.stock.count : 0;
    if (sc !== this.lastStock && el.stock) {
      el.stock.textContent = sc ? `${sc} boîte${sc > 1 ? 's' : ''} de pralines` : '';
      el.stock.style.display = sc ? 'block' : 'none';
      this.lastStock = sc;
    }
    // Stars: lit while seen, blinking while they search (CSS animation).
    const w = g.police.wanted, hunt = w > 0 && !g.police.seen;
    const sk = w * 2 + (hunt ? 1 : 0);
    if (sk !== this.starKey) {
      this.starKey = sk;
      this.starEls.forEach((s, i) => { s.classList.toggle('on', i < w); s.classList.toggle('hunt', i < w && hunt); });
      setCls(el.stars, 'wanted', w > 0);
    }
    const wd = WEAPONS[pl.weapon];
    const inv = pl.ammo[pl.weapon];
    if (this.weaponId !== pl.weapon) { this.weaponId = pl.weapon; this.weaponPath.setAttribute('d', WEAPON_ICONS[pl.weapon] || WEAPON_ICONS.pistol); }
    const ml = inv ? modLabel(pl.weapon, inv) : '';
    setText(el.weapon, ml ? `${wd.name} · ${ml}` : wd.name);
    setText(el.ammo, wd.melee ? '' : !inv ? '' : wd.pour ? `${Math.ceil(inv.clip)} %${g.fuel.pouring ? ' · verse…' : ''}` : wd.throw ? `× ${inv.clip + inv.reserve}` : `${inv.clip} / ${inv.reserve}${g.weapons.reloadT > 0 ? ' · recharge…' : ''}`);
    setCls(el.weaponBox, 'low', !!(inv && !wd.melee && !wd.throw && !wd.pour && wd.clip > 1 && inv.clip <= Math.max(1, Math.floor(clipOf(pl.weapon, inv) / 4))));
    setStyle(el.health, 'width', `${Math.max(0, Math.min(100, pl.health)).toFixed(1)}%`);
    setCls(el.health, 'low', pl.health < 25);
    setStyle(el.armor, 'width', `${Math.max(0, Math.min(100, pl.armor)).toFixed(1)}%`);
    this.zoneT = (this.zoneT || 0) - dt;
    if (this.zoneT <= 0 || g.interior !== this.zoneIn) {
      this.zoneT = 0.25; this.zoneIn = g.interior;
      setText(el.zone, g.interior ? BRANDS[g.interior.def.brand].name : g.world.zoneName(pl.x, pl.z));
    }
    setText(el.clock, g.sky.label());
    const ws = g.weather ? g.weather.state : 'soleil';
    if (ws !== this.weatherShown) { this.weatherShown = ws; el.weatherIc.innerHTML = WEATHER[ws] || WEATHER.soleil; }
    // Help text (set by systems each frame), keys as key caps.
    const hs = this.helpSet && this.helpText ? this.helpText : '';
    if (hs !== this.helpShown) {
      this.helpShown = hs;
      if (hs) el.help.innerHTML = esc(hs).replace(KEYS, '$1<kbd>$2</kbd>');
      setStyle(el.help, 'display', hs ? 'block' : 'none');
    }
    this.helpSet = false;
    this.drawPrompts();
    const I = g.input;
    this.lostT = I.wantLock && !I.locked && !I.noLock && !I.pad && !this.shopOpen && !this.mapOpen ? (this.lostT || 0) + dt : 0;
    setStyle(this.relock, 'display', this.lostT > 1.6 ? 'block' : 'none');
    // Notification feed.
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const t = this.toasts[i];
      t.life -= dt;
      if (t.life <= 0) { t.el.remove(); this.toasts.splice(i, 1); } else if (t.life < 0.45) setCls(t.el, 'out', true);
    }
    // Spoken lines (the story's line hides the objective under it).
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const l = this.lines[i];
      l.life -= dt;
      if (l.life <= 0) { l.el.remove(); this.lines.splice(i, 1); } else if (l.life < 0.35) setCls(l.el, 'out', true);
    }
    setStyle(el.objective, 'visibility', this.missionLine || this.lines.length ? 'hidden' : 'visible');
    if (this.radioT > 0) { this.radioT -= dt; if (this.radioT <= 0) el.radio.style.display = 'none'; }
    if (this.bigT > 0) { this.bigT -= dt; if (this.bigT <= 0) el.big.style.display = 'none'; }
    setStyle(el.crosshair, 'display', (pl.vehicle && pl.hoseAim) || ((!pl.vehicle || pl.driveAim !== null) && !pl.dead && (g.input.aiming() || g.input.firing()) && pl.weapon !== 'fists' && !(g.combat && g.combat.scoped)) ? 'block' : 'none');
    const bl = g.weapons.bloom || 0;
    if (Math.abs(bl - (this.bloomShown || 0)) > 0.02) { this.bloomShown = bl; el.crosshair.style.transform = `scale(${(1 + bl * 0.5).toFixed(2)})`; }
    setCls(el.crosshair, 'target', !!(pl.aimTarget && (pl.aimTarget.kind === 'ped' || pl.aimTarget.kind === 'vehicle')));
    if (pl.vehicle) {
      setStyle(el.speed, 'display', 'block'); setCls(this.promptEl, 'drive', true);
      if (!this.speedNum) this.buildSpeed();
      const kmh = Math.round(Math.abs(pl.vehicle.speed) * 3.6);
      setText(this.speedNum, String(kmh));
      const k = Math.min(1, kmh / 180);
      const dash = `${(GAUGE_C * GAUGE_ARC * k).toFixed(1)} ${GAUGE_C.toFixed(1)}`;
      if (dash !== this.gaugeDash) { this.gaugeDash = dash; this.gaugeVal.setAttribute('stroke-dasharray', dash); }
      const vh = pl.vehicle.health / pl.vehicle.maxHealth;
      setStyle(this.speedBar, 'width', `${(100 * Math.max(0, vh)).toFixed(1)}%`);
      setCls(this.speedBar, 'low', vh < 0.3);
    } else { setStyle(el.speed, 'display', 'none'); setCls(this.promptEl, 'drive', false); }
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
