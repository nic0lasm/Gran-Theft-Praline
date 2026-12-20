// The phone (T): contacts to call (Lulu, taxi, mechanic, lawyer, pizza…),
// text messages, GPS to any shop, a camera with selfies and a
// gallery, delivery jobs, the bank, the stock exchange, music in the
// earphones and the weather.
// While it is in hand the game waits; the camera lets you walk around.
// Keyboard: arrows to choose, Enter or E to open, Backspace or Escape to go
// back, T to put it away. The mouse works too.

import { formatMoney, dist, rand } from '../util.js';
import { T } from '../world/grid.js';
import { Vehicle, VEHICLE_TYPES } from '../entities/vehicle.js';
import { STATIONS } from '../systems/radio.js';
import { PRALINE_COUNT } from '../systems/pickups.js';
import { MISSIONS } from '../systems/missions.js';
import { BRANDS } from '../world/brands.js';
import { dateLabel } from '../world/sky.js';

const APPS = [
  { id: 'contacts', name: 'Contacts', icon: '☎', color: 'c-green' },
  { id: 'messages', name: 'Messages', icon: '✉', color: 'c-blue' },
  { id: 'gps', name: 'GPS', icon: '➤', color: 'c-red' },
  { id: 'camera', name: 'Photo', icon: '◉', color: 'c-dark' },
  { id: 'gallery', name: 'Galerie', icon: '▦', color: 'c-purple' },
  { id: 'jobs', name: 'Livreur', icon: '🍕', color: 'c-orange' },
  { id: 'bank', name: 'Banque', icon: '€', color: 'c-teal' },
  { id: 'bourse', name: 'Bourse', icon: '📈', color: 'c-dark' },
  { id: 'music', name: 'Musique', icon: '♫', color: 'c-pink' },
  { id: 'weather', name: 'Météo', icon: '☀', color: 'c-sky' },
  { id: 'feed', name: 'Pralinegram', icon: '♥', color: 'c-red' },
];

const HANDLE_C = ['@mamie_fourviere :', '@jules.brotteaux :', '@nina_gerland :', '@rayan.villeurbanne :'];
const fmtViews = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')} k` : String(Math.round(n)));

const CONTACTS = [
  { id: 'lulu', name: 'Lulu', sub: 'Le Comptoir du Palais', initial: 'L', color: 'c-pink' },
  { id: 'jo', name: 'Jo', sub: 'Complice : chauffeuse, tireuse, discrète', initial: 'J', color: 'c-purple' },
  { id: 'taxi', name: 'Taxi Lyonnais', sub: 'Partout dans la ville', initial: 'T', color: 'c-yellow' },
  { id: 'garage', name: 'Sami, Garage Gerland', sub: 'Voitures sans papiers, réparations', initial: 'S', color: 'c-orange' },
  { id: 'avocat', name: 'Maître Berthier', sub: 'Avocat pénaliste', initial: 'A', color: 'c-dark' },
  { id: 'pizza', name: 'Pizza Gone', sub: 'Livrée en 30 secondes', initial: 'P', color: 'c-red' },
  { id: 'raymond', name: 'Raymond Brachet', sub: 'Votre atelier de dragées', initial: 'R', color: 'c-pink', fab: true },
  { id: 'edouard', name: 'Édouard', sub: 'Gestion de fortune, tuyaux de Bourse', initial: 'É', color: 'c-dark', bourse: true },
  { id: 'karim', name: 'Karim (CSU)', sub: 'Opérateur de vidéoprotection, arrangeant', initial: 'K', color: 'c-teal', csu: true },
  { id: 'leo', name: 'Léo (coloc)', sub: 'Studio sous les toits', initial: 'L', color: 'c-teal' },
  { id: 'madame', name: 'Madame de Bellecour', sub: 'Appartement haussmannien', initial: 'M', color: 'c-purple' },
  { id: 'samu', name: 'SAMU (15)', sub: 'Urgences médicales', initial: '15', color: 'c-red' },
  { id: 'police', name: 'Police secours (17)', sub: 'Urgences', initial: '17', color: 'c-blue' },
];

const CARS = [
  { type: 'scooter', label: 'un scooter', price: 80 }, { type: 'moto', label: 'une moto', price: 180 }, { type: 'citadine', label: 'une citadine', price: 150 },
  { type: 'utilitaire', label: 'un utilitaire', price: 220 }, { type: 'berline', label: 'une berline', price: 260 },
  { type: 'depanneuse', label: 'une dépanneuse', price: 280 },
  { type: 'sportive', label: 'une sportive', price: 600 },
];

const SPAM = [
  ['Numéro inconnu', 'Félicitations ! Vous avez gagné un séjour à Saint-Étienne. Répondez STOP pour refuser (on vous le conseille).'],
  ['Praline Mobile', 'Votre forfait 5G illimité : 0,99 € par mois, puis 99 € le mois suivant.'],
  ['Pizza Gone', 'Mardi c’est quenelle-pizza ! La deuxième offerte.'],
  ['Léo (coloc)', 'T’as vu mes chaussettes ? Non ? Bon. Ce soir c’est karting au studio.'],
  ['Sami, Garage Gerland', 'Une sportive vient d’arriver, numéros de série limés. Pour toi, prix d’ami.'],
  ['Lyon Infos', 'Vols de pralines en série dans les boutiques de la Presqu’île : la police renforce les patrouilles.'],
  ['Madame de Bellecour', 'Jeune homme, Gaston vous attend pour le thé. Ne soyez pas en retard.'],
  ['Lulu', 'Paris en redemande. Si t’as des boîtes, passe au comptoir.'],
];

const PLACES = [
  ['comptoir', 'Le Comptoir du Palais'], ['pralus', 'Pralus, rue de Brest'], ['planque', 'Planque'], ['garage', 'Garage Gerland'], ['armurerie', 'L’Arsenal du Rhône'],
  ['boulangerie', 'Boulangerie du Bon Pain'], ['peinture', 'Peinture Express'], ['hopital', 'Hôpital'],
  ['commissariat', 'Commissariat'], ['entrepot', 'Entrepôt du quai'], ['fabrique', 'Dragées Brachet'],
];

const NEAREST = [
  ['boulange', 'Boulangerie la plus proche'], ['pharmacie', 'Pharmacie la plus proche'], ['tabac', 'Bar-tabac le plus proche'],
  ['fitness', 'Salle de sport la plus proche'], ['bouchon', 'Bouchon lyonnais le plus proche'], ['mcdo', 'McDonald’s'],
  ['starbucks', 'Starbucks'], ['monoprix', 'Monoprix'], ['fnac', 'Fnac Bellecour'], ['sephora', 'Sephora'], ['orange', 'Boutique Orange'], ['courir', 'Courir'], ['hm', 'H&M'], ['tourisme', 'Office du tourisme'],
];

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class Phone {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.camera = false;
    this.selfie = false;
    this.stack = []; // screens: { id, data }
    this.sel = 0;
    this.sms = [];
    this.photos = [];
    this.pending = [];
    this.job = null;
    this.deliveries = 0;
    this.ledger = [];
    this.lastMoney = null;
    this.spamT = rand.range(200, 320);
    this.hintAt = -1e9;
    this.snap = false;
    this.zoom = 55;
    this.el2 = el;
    this.build();
    game.events.on('missionComplete', (def) => {
      const next = MISSIONS[game.missions.index];
      this.text('Lulu', next ? `Joli travail sur « ${def.title} ». Passe au comptoir, j’ai autre chose pour toi.` : 'Le Baron au trou, le marché est à nous. Passe quand tu veux écouler la marchandise.', next ? { label: 'Itinéraire vers le Comptoir du Palais', act: () => this.route(game.world.pois.comptoir, 'Le Comptoir du Palais') } : null);
    });
    game.events.on('wantedLost', () => {
      if (this.lawyerSms) return;
      this.lawyerSms = true;
      this.text('Maître Berthier', 'J’ai appris que vous aviez semé la police. La prochaine fois, appelez-moi AVANT. Mes tarifs sont raisonnables.');
    });
    game.events.on('pickup', (it) => {
      if (it.kind !== 'praline') return;
      const n = game.save.pralines.length;
      if (n % 5 === 0 && n < PRALINE_COUNT) this.text('Lulu', `${n} sachets du casse de 2009 retrouvés. Il en reste ${PRALINE_COUNT - n} planqués en ville. Appelle-moi si tu veux un tuyau.`);
    });
  }

  // ---- DOM ------------------------------------------------------------------
  build() {
    const root = document.getElementById('hud');
    this.el = el('div', 'phone');
    this.el.id = 'phone';
    const frame = el('div', 'ph-frame');
    const status = el('div', 'ph-status');
    this.elTime = el('span', 'ph-time', '00:00');
    status.append(this.elTime, el('span', 'ph-notch'), el('span', 'ph-net', '4G ▮▮▮ 87 %'));
    this.screen = el('div', 'ph-screen');
    this.hint = el('div', 'ph-hint', '↑↓←→ choisir · Entrée ouvrir · ⌫ retour · T ranger');
    frame.append(status, this.screen, this.hint);
    this.el.append(frame);
    root.appendChild(this.el);
    this.notif = el('div', 'ph-notif');
    this.notif.id = 'phone-notif';
    // (the card in the HUD's feed over the minimap, the badge under the stars)
    (document.getElementById('bottomleft') || root).prepend(this.notif);
    this.badge = el('div', 'ph-badge');
    this.badge.id = 'phone-badge';
    (document.getElementById('topright') || root).appendChild(this.badge);
    // Camera viewfinder.
    this.cam = el('div', 'ph-cam');
    this.cam.id = 'phone-cam';
    const vf = el('div', 'vf');
    for (const c of ['tl', 'tr', 'bl', 'br']) vf.appendChild(el('i', c));
    this.camInfo = el('div', 'info', '');
    this.flash = el('div', 'flash');
    this.cam.append(vf, this.camInfo, this.flash);
    root.appendChild(this.cam);
    this.screen.addEventListener('mouseover', (e) => {
      const b = e.target.closest('[data-i]');
      if (b && +b.dataset.i !== this.sel) { this.sel = +b.dataset.i; this.highlight(); }
    });
    this.screen.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      this.sel = +b.dataset.i;
      this.activate();
    });
  }

  get unread() { return this.sms.filter((m) => !m.read).length; }

  // ---- Open, close, navigate --------------------------------------------------
  toggle() {
    const g = this.game;
    if (this.camera) { this.stopCamera(); return; }
    if (this.open) { this.close(); return; }
    if (g.player.dead || g.attractions.riding) return;
    this.open = true;
    this.stack = [{ id: 'home' }];
    // (a fresh Pralinegram notification: straight to the feed)
    if (this.notifFeed && this.notifT > 0) this.stack.push({ id: 'feed' });
    this.sel = 0;
    g.setPaused(true, 'phone');
    g.audio.tone(1320, 0.05, 0.04, 'sine');
    this.el.classList.add('open');
    this.render();
  }

  close() {
    this.open = false;
    this.el.classList.remove('open');
    this.game.setPaused(false);
  }

  push(id, data) { this.stack.push({ id, data }); this.sel = 0; this.render(); this.game.audio.click(); }
  back() {
    if (this.stack.length <= 1) { this.close(); return; }
    this.stack.pop();
    this.sel = this.stack[this.stack.length - 1].sel || 0;
    this.render();
    this.game.audio.click();
  }

  // Keys while the phone is open (the game is paused).
  keys(input) {
    const top = this.stack[this.stack.length - 1];
    const n = this.items.length;
    const cols = top.id === 'home' ? 3 : top.id === 'gallery' ? 3 : 1;
    if (input.hit('KeyT')) { this.close(); return; }
    if (input.hit('Escape') || input.hit('Backspace') || input.hit('PadBack')) { this.back(); return; }
    if (!n) return;
    let s = this.sel;
    if (input.hit('ArrowDown') || input.hit('KeyS')) s += cols;
    if (input.hit('ArrowUp') || input.hit('KeyW') || input.hit('PadUp')) s -= cols;
    if (cols > 1 && (input.hit('ArrowRight') || input.hit('KeyD'))) s += 1;
    if (cols > 1 && (input.hit('ArrowLeft') || input.hit('KeyA'))) s -= 1;
    if (input.wheel) s += Math.sign(input.wheel) * cols;
    s = (s + n) % n;
    if (s !== this.sel) { this.sel = s; this.highlight(); this.game.audio.tone(900, 0.03, 0.03, 'sine'); }
    if (input.hit('Enter') || input.hit('KeyE') || input.hit('Space')) this.activate();
  }

  activate() {
    const it = this.items[this.sel];
    if (!it || !it.act) return;
    const top = this.stack[this.stack.length - 1];
    top.sel = this.sel;
    it.act();
  }

  highlight() {
    this.screen.querySelectorAll('[data-i]').forEach((b) => b.classList.toggle('sel', +b.dataset.i === this.sel));
    // Keep the choice in view (scrolling only the phone's screen).
    const s = this.screen.querySelector('.sel'), sc = this.screen;
    if (!s) return;
    const top = s.offsetTop - sc.offsetTop, bottom = top + s.offsetHeight;
    if (top < sc.scrollTop + 8) sc.scrollTop = Math.max(0, top - 8);
    else if (bottom > sc.scrollTop + sc.clientHeight - 8) sc.scrollTop = bottom - sc.clientHeight + 8;
  }

  // ---- Screens ----------------------------------------------------------------
  render() {
    const top = this.stack[this.stack.length - 1];
    this.screen.replaceChildren();
    this.screen.scrollTop = 0;
    this.items = [];
    this.screen.className = `ph-screen s-${top.id}`;
    const fn = this['scr_' + top.id];
    if (fn) fn.call(this, top.data);
    if (this.sel >= this.items.length) this.sel = 0;
    this.highlight();
  }

  title(t, sub) {
    const h = el('div', 'ph-title');
    h.appendChild(el('b', '', t));
    if (sub) h.appendChild(el('small', '', sub));
    this.screen.appendChild(h);
  }

  para(t, cls = 'ph-para') { const p = el('div', cls, t); this.screen.appendChild(p); return p; }

  // A list row: label, sub-label, right-hand text, action.
  row(label, sub, right, act, cls = '') {
    const i = this.items.length;
    const b = el('button', `ph-row ${cls}`);
    b.dataset.i = i;
    const l = el('span', 'l');
    l.appendChild(el('b', '', label));
    if (sub) l.appendChild(el('small', '', sub));
    b.appendChild(l);
    if (right) b.appendChild(el('span', 'r', right));
    this.screen.appendChild(b);
    this.items.push({ act });
    return b;
  }

  scr_home() {
    const wall = el('div', 'ph-clock');
    wall.append(el('b', '', this.game.sky.label()), el('small', '', this.dateLabel()));
    this.screen.appendChild(wall);
    const grid = el('div', 'ph-apps');
    APPS.forEach((a, i) => {
      const b = el('button', 'ph-app');
      b.dataset.i = i;
      const ic = el('span', `ic ${a.color}`, a.icon);
      if (a.id === 'messages' && this.unread) ic.appendChild(el('em', '', String(this.unread)));
      if (a.id === 'jobs' && this.job) ic.appendChild(el('em', '', '!'));
      if (a.id === 'feed' && this.game.viral && this.game.viral.unread) ic.appendChild(el('em', '', String(this.game.viral.unread)));
      b.append(ic, el('span', 'n', a.name));
      grid.appendChild(b);
      this.items.push({ act: () => (a.id === 'camera' ? this.startCamera() : this.push(a.id)) });
    });
    this.screen.appendChild(grid);
  }

  dateLabel() { return `${dateLabel(this.game.sky.date)} · Lyon`; }

  // Contacts and calls.
  scr_contacts() {
    const list = CONTACTS.filter((c) => (!c.fab || (this.game.fabrique && this.game.fabrique.owned)) && (!c.csu || (this.game.cctv && this.game.cctv.told)) && (!c.bourse || (this.game.stocks && this.game.stocks.told)));
    this.title('Contacts', `${list.length} favoris`);
    for (const c of list) {
      const b = this.row(c.name, c.sub, '☎', () => this.call(c));
      const av = el('span', `av ${c.color}`, c.initial);
      b.prepend(av);
    }
  }

  call(c) {
    const g = this.game;
    g.audio.tone(440, 0.4, 0.04, 'sine'); g.audio.tone(480, 0.4, 0.04, 'sine');
    g.audio.tone(440, 0.4, 0.04, 'sine', 0.8); g.audio.tone(480, 0.4, 0.04, 'sine', 0.8);
    this.push('call', c);
  }

  scr_call(c) {
    const g = this.game, pl = g.player;
    const head = el('div', 'ph-caller');
    head.append(el('span', `av big ${c.color}`, c.initial), el('b', '', c.name), el('small', '', 'Appel en cours… 00:0' + (1 + rand.int(0, 8))));
    this.screen.appendChild(head);
    const say = (t) => this.para(`« ${t} »`, 'ph-say');
    const hang = () => this.row('Raccrocher', '', '', () => this.back(), 'hang');
    switch (c.id) {
      case 'lulu': {
        const m = g.missions;
        if (m.active) say(`T’es sur « ${m.active.def.title} ». Raccroche et fais ton boulot.`);
        else if (m.index < MISSIONS.length) {
          say(`Passe au comptoir, j’ai un coup pour toi : « ${MISSIONS[m.index].title} ». Pas au téléphone.`);
          this.row('Itinéraire vers le Comptoir du Palais', 'Le GPS vous y mène', '➤', () => { this.route(g.world.pois.comptoir, 'Le Comptoir du Palais'); this.close(); });
        } else say('Le Baron au trou, toute la praline de Lyon passe par nous. Ramène-moi des boîtes.');
        if (g.stock.count) say(`T’as ${g.stock.count} boîte${g.stock.count > 1 ? 's' : ''} sur toi ? Je te les prends à ${formatMoney(g.stock.price().each)} pièce, au comptoir.`);
        if (g.stock.count && !m.active && g.deals) this.row('Trouver un client au détail', 'Mieux payé que Lulu, plus risqué', '€', () => { this.close(); g.deals.request(); });
        if (!m.active && g.bounty) this.row('Un mauvais payeur à retrouver ?', 'Une prime : vivant, ou une photo du corps', '⌖', () => { this.close(); g.bounty.request(); });
        if (!m.active && g.fabrique) g.fabrique.phoneRow(this);
        if (!m.active && g.turf) g.turf.phoneRow(this);
        if (g.racket && g.racket.recs.size) { const R = g.racket, due = R.pending; this.row('La tournée des enveloppes', `${R.recs.size} commerce${R.recs.size > 1 ? 's' : ''} sous protection · ${formatMoney(due)} à ramasser`, '€', () => { this.close(); R.round(); }); }
        if (g.time - this.hintAt > 240) {
          this.row('Demander un tuyau sur le butin de 2009', 'Lulu se souvient de ses planques', '?', () => {
            this.hintAt = g.time;
            const n = this.revealNear(2);
            this.close();
            g.hud.toast(n ? `Lulu : « Il me semble qu’on avait planqué ${n} sachet(s) pas loin d’ici. » (marqués sur la minicarte)` : 'Lulu : « T’as tout retrouvé. Respect. »');
          });
        } else say('Pour les planques, rappelle-moi plus tard. Ma mémoire, c’est plus ce que c’était.');
        break;
      }
      case 'taxi': {
        if (g.interior) { say('On ne monte pas chercher les clients. Sortez dans la rue et rappelez-nous.'); break; }
        if (pl.vehicle) { say('Vous êtes déjà au volant, non ? Garez-vous d’abord.'); break; }
        if (g.police.wanted > 0) { say('Avec la police à vos trousses ? Hors de question. Clic.'); break; }
        say('Taxi Lyonnais, bonjour. Où allons-nous ?');
        const go = (p, name) => {
          const d = dist(pl.x, pl.z, p.x, p.z), price = Math.round(6 + d * 0.025);
          this.row(name, `${Math.round(d)} m`, formatMoney(price), () => this.taxi(p, name, price, d));
        };
        if (g.hud.waypoint) go(g.hud.waypoint, 'Jusqu’au point GPS');
        const bc = g.world.bellecourCenter;
        go({ x: bc.x, z: bc.z + 34 }, 'Place Bellecour');
        for (const [id, name] of PLACES) if (g.world.pois[id]) go(g.world.pois[id], name);
        break;
      }
      case 'karim': {
        if (g.cctv) g.cctv.phoneCall(this, say);
        break;
      }
      case 'edouard': {
        if (g.stocks) g.stocks.phoneCall(this, say);
        break;
      }
      case 'raymond': {
        const F = g.fabrique;
        if (F) F.phoneCall(this, say);
        break;
      }
      case 'garage': {
        if (g.interior) { say('Je ne livre pas dans les salons. Sors dans la rue.'); break; }
        say('Sami, garage de Gerland. Je te livre ce que tu veux, où tu veux, en deux minutes. Les papiers, c’est en option.');
        const mq = g.myCar && g.myCar.quote();
        if (mq) {
          const r = g.myCar.rec, name = (VEHICLE_TYPES[r.type] ? VEHICLE_TYPES[r.type].name : r.type).toLowerCase();
          const sub = mq.near ? 'Elle est tout près : le GPS vous y mène' : r.wrecked ? 'Détruite : une identique, assurance comprise' : g.myCar.v ? 'Ramenée de l’autre bout de la ville' : 'Sortie du garage, couleur et pièces comprises';
          this.row(`Ma voiture (${name})`, sub, mq.price ? formatMoney(mq.price) : 'gratuit', () => this.orderMine(mq));
        }
        for (const car of CARS) this.row(`Livrer ${car.label}`, 'Au coin de la rue, clés sur le contact', formatMoney(car.price), () => this.orderCar(car));
        const v = pl.vehicle || pl.lastVehicle;
        if (g.burglary) g.burglary.phoneRows(this, say);
        if (g.carExport) g.carExport.phoneRows(this, say);
        if (g.carMeet) g.carMeet.phoneRows(this, say);
        if (v && !v.isBoat && !v.dead && !v.removed && !v.police) this.row('Réparer ma dernière voiture', `${Math.round((100 * v.health) / v.maxHealth)} % · carrosserie, vitres, phares`, formatMoney(120), () => this.repair(v));
        break;
      }
      case 'avocat': {
        const w = g.police.wanted;
        if (!w) { say('Rien sur votre casier aujourd’hui ? Rappelez-moi quand vous aurez des ennuis. Vous en aurez.'); break; }
        const price = 250 * w;
        say(`${w} étoile${w > 1 ? 's' : ''} ? Je connais le commissaire. Moyennant honoraires, je fais disparaître une étoile.`);
        this.row('Faire sauter une étoile', 'Paiement immédiat', formatMoney(price), () => {
          if (g.money < price) { g.audio.fail(); g.hud.toast('Maître Berthier : « Revenez avec de quoi me payer. »'); return; }
          g.addMoney(-price);
          g.police.setWanted(w - 1);
          g.audio.pass();
          this.close();
          g.hud.toast(`Maître Berthier : « C’est arrangé. » (−1 étoile, −${formatMoney(price)})`);
        });
        break;
      }
      case 'pizza': {
        say('Pizza Gone, la pizza la plus rapide de la Presqu’île ! Qu’est-ce qui vous ferait plaisir ?');
        for (const [name, price, heal] of [['Margherita', 9, 30], ['Quatre-fromages lyonnaise (saint-marcellin)', 12, 45], ['La Gone : quenelle, sauce Nantua', 15, 60]]) {
          this.row(name, `+${heal} santé`, formatMoney(price), () => {
            if (g.money < price) { g.audio.fail(); g.hud.toast('Pas assez d’argent.'); return; }
            if (g.pizza && g.pizza.busy) { g.audio.fail(); g.hud.toast('Pizza Gone : « Votre livreur est déjà en route ! »'); return; }
            g.addMoney(-price);
            this.close();
            g.hud.toast('Pizza Gone : « C’est parti, le livreur arrive ! »');
            // (a rider on his scooter brings it: systems/pizza.js; where
            // none can come, the old way)
            if (g.pizza && g.pizza.order(name, price, heal)) return;
            this.later(25, () => {
              pl.health = Math.min(100, pl.health + heal);
              g.audio.chime();
              g.hud.toast(`Le livreur de Pizza Gone vous trouve : « Votre ${name.split(' ')[0].toLowerCase()} ! » (+${heal} santé)`);
            });
          });
        }
        break;
      }
      case 'leo': {
        say(rand.pick([
          'Ouais ? T’as vu, le proprio veut encore augmenter le loyer.',
          'Ce soir karting au studio, le perdant fait la vaisselle !',
          'J’ai pas ouvert un livre de droit depuis septembre. Tout va bien.',
          'Y a des pralines qui traînent partout en ville, c’est sur le groupe de la fac.',
        ]));
        const st = this.nearestShop((s) => s.def.id === 'studio');
        if (st) this.row('Itinéraire vers le studio', `${Math.round(dist(pl.x, pl.z, st.door.x, st.door.z))} m`, '➤', () => { this.route(st.door, 'Studio de Léo'); this.close(); });
        break;
      }
      case 'madame': {
        say(rand.pick([
          'Allô ? Gaston, c’est pour vous. Ah non, c’est pour moi. Que voulez-vous, jeune homme ?',
          'Le thé est servi à 17 h précises. Mon piano attend un pianiste digne de ce nom.',
          'On m’a dit que vous fréquentiez un certain Lulu. J’espère que c’est faux.',
        ]));
        const st = this.nearestShop((s) => s.def.id === 'haussmann');
        if (st) this.row('Itinéraire vers chez Madame', `${Math.round(dist(pl.x, pl.z, st.door.x, st.door.z))} m`, '➤', () => { this.route(st.door, 'Chez Madame de Bellecour'); this.close(); });
        break;
      }
      case 'jo': {
        // Jo, the partner (systems/partner.js): called to his side, or sent home.
        const P = g.partner, ans = P.phone();
        say(ans.say);
        for (const r of ans.rows) this.row(r.label, r.sub, r.price ? formatMoney(r.price) : '', () => { if (r.act() !== false) this.close(); });
        break;
      }
      case 'samu': {
        if (g.interior) { say('SAMU, j’écoute… Vous êtes à l’intérieur ? Sortez dans la rue, l’équipe vous trouvera plus vite.'); break; }
        const r = g.rescue.callPlayer();
        if (r === 'busy') say('SAMU, j’écoute… Toutes nos équipes du secteur sont déjà sur une intervention. Rappelez dans quelques minutes.');
        else if (r === 'fine') say('Vous avez l’air en pleine forme, monsieur. Ne bloquez pas la ligne, d’autres attendent. Clic.');
        else if (r === 'coming') { say('SAMU, j’écoute. Restez où vous êtes, une ambulance arrive.'); g.hud.toast('Une ambulance est en route : restez sur place.'); }
        else say('Nous n’arrivons pas à vous localiser. Rappelez.');
        break;
      }
      case 'police': {
        if (g.police.wanted > 0) { say('Vous vous dénoncez ? Inutile, nous sommes déjà à vos trousses. Clic.'); break; }
        say('Police secours, quelle est votre urgence ?');
        this.row('Signaler un vol de pralines', 'Vous ? Vraiment ?', '', () => { this.close(); g.hud.toast('« Encore une boutique Pralus ? Nous avons pris note. Une patrouille passera… un jour. »'); });
        this.row('Faire une blague au 17', 'Très mauvaise idée', '', () => {
          this.close();
          g.police.setWanted(1);
          g.hud.toast('« Canular téléphonique ? On a votre position. » (+1 étoile)');
        });
        break;
      }
      default: break;
    }
    hang();
  }

  revealNear(n) {
    const g = this.game, pl = g.player, pk = g.pickups;
    const left = pk.pralines.filter((p) => p.active && !pk.hints.includes(p));
    left.sort((a, b) => dist(a.x, a.z, pl.x, pl.z) - dist(b.x, b.z, pl.x, pl.z));
    const pick = left.slice(0, n);
    pk.hints.push(...pick);
    return pick.length;
  }

  nearestShop(test) {
    const pl = this.game.player;
    let best = null, bd = Infinity;
    for (const s of this.game.interiors.shops) {
      if (!test(s)) continue;
      const d = dist(pl.x, pl.z, s.door.x, s.door.z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // GPS: set the waypoint on a walkable cell near p.
  route(p, name) {
    const g = this.game, grid = g.grid;
    const q = grid.findNearest(p.x, p.z, (t) => t === T.ROAD || t === T.OPEN || t === T.PLAZA, 20) || p;
    g.hud.waypoint = { x: q.x, z: q.z };
    g.hud.wpRoute = null; g.hud.wpT = 0;
    g.audio.chime();
    g.hud.toast(`Itinéraire vers ${name} (${Math.round(dist(g.player.x, g.player.z, q.x, q.z))} m)`);
  }

  taxi(p, name, price, d) {
    const g = this.game, pl = g.player;
    if (g.money < price) { g.audio.fail(); g.hud.toast('Taxi Lyonnais : « Paiement d’avance, monsieur. »'); return; }
    this.close();
    g.hud.toast('Taxi Lyonnais : « Un chauffeur arrive dans un instant. »');
    this.later(4, () => {
      if (pl.vehicle || g.interior || g.police.wanted > 0 || pl.dead) { g.hud.toast('Le taxi est reparti sans vous.'); return; }
      const q = this.safeSpot(p.x + (p.nx || 0) * 3, p.z + (p.nz || 0) * 3);
      if (!q) { g.hud.toast('Taxi Lyonnais : « Impossible d’aller là-bas, désolé. »'); return; }
      g.audio.horn();
      g.hud.fade(1.6, () => {
        g.addMoney(-price);
        pl.x = q.x; pl.z = q.z; pl.vx = pl.vz = 0;
        g.sky.time = (g.sky.time + d / 9000) % 24;
        g.hud.toast(`Taxi Lyonnais : « ${name}, nous y sommes. » Course : ${formatMoney(price)}`);
        if (g.hud.waypoint && dist(q.x, q.z, g.hud.waypoint.x, g.hud.waypoint.z) < 40) { g.hud.waypoint = null; g.hud.wpRoute = null; }
      });
    });
  }

  // A free patch of pavement (nothing solid within 2 m) near x, z.
  safeSpot(x, z) {
    const grid = this.game.grid;
    return grid.findNearest(x, z, (t, ix, iz) => {
      if (t !== T.OPEN && t !== T.PLAZA) return false;
      if (grid.reach && grid.reach[iz * grid.w + ix] !== 1) return false; // (not in a courtyard shut in)
      for (let oz = -2; oz <= 2; oz++) for (let ox = -2; ox <= 2; ox++) if (grid.blockedI(ix + ox, iz + oz)) return false;
      return true;
    }, 40);
  }

  orderCar(car) {
    const g = this.game;
    if (g.money < car.price) { g.audio.fail(); g.hud.toast('Sami : « Pas de sous, pas de voiture. »'); return; }
    g.addMoney(-car.price);
    this.close();
    g.hud.toast('Sami : « Je te l’amène, deux minutes. »');
    this.later(10, () => {
      const v = this.spawnNear(car.type, car.type === 'sportive' ? 0xe0559a : null);
      if (!v) { g.addMoney(car.price); g.hud.toast('Sami : « Impossible de me garer près de toi, je te rembourse. »'); return; }
      g.audio.horn();
      g.hud.waypoint = { x: v.x, z: v.z }; g.hud.wpRoute = null;
      g.hud.toast(`Sami : « Elle t’attend au coin de la rue (${v.def.name.toLowerCase()}, marquée sur le GPS), les clés sont dessus. »`);
      v.playerOwned = true;
      if (g.myCar) g.myCar.adopt(v);
    });
  }

  // His own car brought to the kerb (see systems/myCar.js).
  orderMine(q) {
    const g = this.game, M = g.myCar;
    if (q.near) {
      const v = M.v;
      g.hud.waypoint = { x: v.x, z: v.z }; g.hud.wpRoute = null;
      this.close();
      g.hud.toast('Sami : « Elle est juste à côté de toi, regarde ton GPS. »');
      return;
    }
    if (g.money < q.price) { g.audio.fail(); g.hud.toast('Sami : « Pas de sous, pas de voiture. »'); return; }
    g.addMoney(-q.price);
    this.close();
    g.hud.toast(q.price ? 'Sami : « Je te l’amène, deux minutes. »' : 'Sami : « Ta voiture ? Je te la sors du garage. »');
    this.later(10, () => {
      const v = M.deliver((type, paint) => this.spawnNear(type, paint));
      if (!v) { g.addMoney(q.price); g.hud.toast('Sami : « Impossible de me garer près de toi, je te rembourse. »'); return; }
      g.audio.horn();
      g.hud.waypoint = { x: v.x, z: v.z }; g.hud.wpRoute = null;
      g.hud.toast('Sami : « Ta voiture t’attend au coin de la rue, marquée sur le GPS. Je n’ai touché à rien. »');
    });
  }

  repair(v) {
    const g = this.game;
    if (g.money < 120) { g.audio.fail(); g.hud.toast('Sami : « 120 €, pas un de moins. »'); return; }
    if (dist(g.player.x, g.player.z, v.x, v.z) > 30) { g.hud.toast('Sami : « Mets-toi à côté de ta voiture et rappelle-moi. »'); return; }
    g.addMoney(-120);
    this.close();
    g.hud.toast('Sami arrive avec sa caisse à outils…');
    this.later(6, () => {
      if (v.dead || v.removed) return;
      v.health = v.maxHealth; v.burnTimer = 0;
      v.repairBody();
      g.audio.pass();
      g.hud.toast('Sami : « Comme neuve ! Tu la ménages, cette fois ? »');
    });
  }

  // A parked vehicle along a nearby curb.
  spawnNear(type, paint = null) {
    const g = this.game, grid = g.grid, pl = g.player;
    const curb = (t, ix, iz) => {
      const de = grid.distEdge[iz * grid.w + ix];
      return t === T.ROAD && de >= 1.2 && de <= 2.0;
    };
    // The nearest kerb first, then around it.
    const c = grid.findNearest(pl.x, pl.z, curb, 160);
    if (!c) return null;
    for (let k = 0; k < 40; k++) {
      const r = 4 + k * 1.2;
      const p = k === 0 ? c : grid.findNearest(c.x + rand.range(-r, r), c.z + rand.range(-r, r), curb, 12);
      if (!p || dist(p.x, p.z, pl.x, pl.z) < 4) continue;
      const gx = grid.distE(p.x + 1, p.z) - grid.distE(p.x - 1, p.z), gz = grid.distE(p.x, p.z + 1) - grid.distE(p.x, p.z - 1);
      const v = new Vehicle(type, p.x, p.z, Math.atan2(gz, -gx), paint);
      if (v.samplePoints().some((q) => grid.blocked(q.x, q.z))) continue;
      if (g.vehicles.some((o) => dist(o.x, o.z, p.x, p.z) < 6)) continue;
      v.parked = true;
      g.addVehicle(v);
      g.player.lastVehicle = v;
      return v;
    }
    return null;
  }

  // A notification card alone (no message kept): Pralinegram posts.
  notify(from, body) {
    const g = this.game;
    g.audio.tone(880, 0.08, 0.04, 'sine'); g.audio.tone(1320, 0.1, 0.035, 'sine', 0.1);
    this.notif.replaceChildren(el('b', '', from), el('span', '', body.length > 90 ? body.slice(0, 88) + '…' : body), el('small', '', 'T : Pralinegram'));
    this.notif.classList.add('show');
    this.notifT = 6;
    this.notifFeed = true;
    if (this.open) this.render();
  }

  // Pralinegram: the clips of him that passers-by posted.
  scr_feed() {
    const V = this.game.viral;
    const posts = V ? V.posts : [];
    if (V) V.unread = 0;
    this.title('Pralinegram', posts.length ? `${posts.length} vidéo(s) de vous` : 'Fil d’actualité');
    if (V && V.knownT > this.game.time) this.para('Votre visage circule : on peut vous reconnaître dans la rue.', 'ph-stats');
    if (!posts.length) { this.para('Personne ne vous a encore filmé. Les passants sortent leur téléphone quand il se passe quelque chose…'); return; }
    for (const r of posts) {
      const b = this.row(r.handle, r.text, fmtViews(r.views), () => this.push('post', r), 'feed');
      if (r.thumb) { const img = el('img', 'ph-feedthumb'); img.src = r.thumb; img.alt = ''; b.prepend(img); }
    }
  }

  scr_post(r) {
    this.title(r.handle, `${r.place} · ${r.at}`);
    if (r.thumb) { const img = el('img', 'ph-big'); img.src = r.thumb; img.alt = r.place; this.screen.appendChild(img); }
    this.para(r.text, 'ph-bubble');
    this.para(`▶ ${fmtViews(r.views)} vues · ♥ ${fmtViews(r.likes)}`, 'ph-stats');
    for (let i = 0; i < r.comments.length; i++) this.para(`${HANDLE_C[(i + r.handle.length) % HANDLE_C.length]} ${r.comments[i]}`, 'ph-para');
    this.row('Retour', '', '', () => this.back(), 'hang');
  }

  // Messages.
  text(from, body, action = null) {
    const g = this.game;
    this.sms.unshift({ from, body, action, read: false, at: g.sky.label() });
    if (this.sms.length > 30) this.sms.pop();
    // Vibration, then the notification slides in.
    g.audio.tone(170, 0.18, 0.05, 'square'); g.audio.tone(170, 0.18, 0.05, 'square', 0.3);
    this.notif.replaceChildren(el('b', '', from), el('span', '', body.length > 90 ? body.slice(0, 88) + '…' : body), el('small', '', 'T : lire'));
    this.notifFeed = false;
    this.notif.classList.add('show');
    this.notifT = 6;
    if (this.open) this.render();
  }

  scr_messages() {
    this.title('Messages', this.unread ? `${this.unread} non lu(s)` : 'Tout est lu');
    if (!this.sms.length) this.para('Aucun message.');
    this.sms.forEach((m) => {
      this.row(m.from, m.body.length > 46 ? m.body.slice(0, 44) + '…' : m.body, m.at, () => { m.read = true; this.push('sms', m); }, m.read ? 'msg' : 'msg unread');
    });
  }

  scr_sms(m) {
    this.title(m.from, m.at);
    this.para(m.body, 'ph-bubble');
    if (m.action) this.row(m.action.label, '', '➤', () => { m.action.act(); if (!m.action.keep) this.close(); });
    this.row('Retour', '', '', () => this.back(), 'hang');
  }

  // GPS.
  scr_gps() {
    const g = this.game, pl = g.player;
    this.title('GPS', g.hud.waypoint ? `Itinéraire actif · ${Math.round(dist(pl.x, pl.z, g.hud.waypoint.x, g.hud.waypoint.z))} m` : 'Où voulez-vous aller ?');
    if (g.interior) this.para('Pas de signal GPS à l’intérieur… mais l’itinéraire vous attend dehors.');
    if (g.hud.waypoint) this.row('Effacer l’itinéraire', '', '✕', () => { g.hud.waypoint = null; g.hud.wpRoute = null; this.close(); g.hud.toast('Itinéraire effacé.'); });
    if (g.missions.index < MISSIONS.length || g.stock.count) this.row('Le Comptoir du Palais', g.stock.count ? 'Missions, revente des pralines' : 'Missions', '♦', () => { this.route(g.world.pois.comptoir, 'Le Comptoir du Palais'); this.close(); });
    if (g.world.pois.pralus) this.row('Pralus, 32 rue de Brest', 'Pralines roses, Praluline, caisse pleine', 'P', () => { this.route(g.world.pois.pralus, 'Pralus, rue de Brest'); this.close(); });
    const metro = (g.world.metroStations || []).flatMap((st) => st.entrances.map((e) => ({ ...e, name: `Métro ${st.name}` })));
    if (metro.length) {
      metro.sort((a, b) => dist(a.x, a.z, pl.x, pl.z) - dist(b.x, b.z, pl.x, pl.z));
      this.row('Métro le plus proche', metro[0].name, `${Math.round(dist(pl.x, pl.z, metro[0].x, metro[0].z))} m`, () => { this.route(metro[0], metro[0].name); this.close(); });
    }
    for (const [id, name] of NEAREST) {
      const s = this.nearestShop((sh) => sh.def.id === id);
      if (!s) continue;
      const label = s.door.label || (BRANDS[s.def.brand] && BRANDS[s.def.brand].name) || name;
      this.row(name, label === name ? '' : label, `${Math.round(dist(pl.x, pl.z, s.door.x, s.door.z))} m`, () => { this.route(s.door, label); this.close(); });
    }
    this.row('Place Bellecour', 'Louis XIV et la grande roue', '', () => { this.route(g.world.bellecourCenter, 'Place Bellecour'); this.close(); });
    for (const [id, name] of PLACES) {
      const p = g.world.pois[id];
      if (p) this.row(name, '', `${Math.round(dist(pl.x, pl.z, p.x, p.z))} m`, () => { this.route(p, name); this.close(); });
    }
  }

  // Delivery jobs.
  scr_jobs() {
    const g = this.game;
    this.title('Pizza Gone · Livreurs', `${this.deliveries} livraison(s) · série de ${this.job ? this.job.streak : this.streak || 0}`);
    if (this.job) {
      const j = this.job;
      this.para(`En cours : ${j.label}. Il reste ${Math.ceil(j.t)} s. Paie : ${formatMoney(j.reward)}${j.t > j.total * 0.4 ? ' + pourboire si vous faites vite' : ''}.`);
      this.row('Itinéraire vers le client', j.label, '➤', () => { this.route(j.door, j.label); this.close(); });
      this.row('Abandonner la livraison', 'La série retombe à zéro', '✕', () => { this.endJob(false, 'Livraison abandonnée.'); this.close(); });
    } else if (g.missions.active) this.para('Finissez d’abord votre mission en cours.');
    else if (g.interior) this.para('Sortez dans la rue pour prendre une commande.');
    else {
      this.para('Livrez des pizzas chaudes aux quatre coins de la Presqu’île. Plus vous enchaînez, plus ça paie.');
      this.row('Prendre une commande', 'Le client attend, le chrono tourne', '🍕', () => { this.startJob(); this.close(); });
      if (!g.player.vehicle) this.row('Prendre le scooter de livraison', 'Prêté par Pizza Gone', 'gratuit', () => {
        this.close();
        const v = this.spawnNear('scooter', 0xd32f2f);
        if (v) { g.hud.waypoint = { x: v.x, z: v.z }; g.hud.wpRoute = null; g.hud.toast('Le scooter rouge de Pizza Gone est garé tout près (marqué sur le GPS).'); }
        else g.hud.toast('Aucune place pour garer le scooter ici.');
      });
    }
  }

  startJob() {
    const g = this.game, pl = g.player;
    const homes = g.interiors.shops.filter((s) => s.door.generic && s.def.home);
    let pick = null;
    for (let k = 0; k < 60 && !pick; k++) {
      const s = rand.pick(homes);
      const d = dist(pl.x, pl.z, s.door.x, s.door.z);
      if (d > 120 && d < 480) pick = s;
    }
    if (!pick) { g.hud.toast('Pizza Gone : « Pas de commande pour l’instant. »'); return; }
    const d = dist(pl.x, pl.z, pick.door.x, pick.door.z);
    const total = Math.round(25 + d / 5.5);
    const streak = this.streak || 0;
    this.job = { door: pick.door, label: pick.door.label, total, t: total, reward: Math.round((10 + d / 18) * (1 + Math.min(streak, 5) * 0.1)), streak };
    this.route(pick.door, pick.door.label);
    g.hud.objective(`Livraison Pizza Gone : ${pick.door.label}`);
    g.audio.chime();
  }

  endJob(ok, msg) {
    const g = this.game, j = this.job;
    if (!j) return;
    this.job = null;
    g.hud.timer(null);
    if (!g.missions.active) g.hud.objective('');
    if (ok) {
      const tip = j.t > j.total * 0.4 ? Math.round(j.reward * 0.5) : 0;
      g.addMoney(j.reward + tip);
      g.audio.pass();
      this.deliveries++;
      this.streak = (this.streak || 0) + 1;
      g.hud.toast(`Pizza livrée ! +${formatMoney(j.reward)}${tip ? ` et ${formatMoney(tip)} de pourboire` : ''} (série de ${this.streak})`);
      this.later(5, () => { if (!this.job) this.text('Pizza Gone', `Bien joué ! ${this.deliveries} livraison(s). Une autre commande t’attend dans l’appli Livreur.`); });
    } else {
      this.streak = 0;
      g.audio.fail();
      g.hud.toast(msg);
    }
    if (g.hud.waypoint && dist(g.hud.waypoint.x, g.hud.waypoint.z, j.door.x, j.door.z) < 25) { g.hud.waypoint = null; g.hud.wpRoute = null; }
  }

  // Bank and stats.
  scr_bank() {
    const g = this.game;
    this.title('Banque Lyonnaise', 'Compte courant');
    this.para(formatMoney(g.money), 'ph-balance');
    if (!this.ledger.length) this.para('Aucune opération récente.');
    for (const l of this.ledger.slice(0, 6)) this.row(l.amount > 0 ? 'Crédit' : 'Débit', l.at, `${l.amount > 0 ? '+' : '−'}${formatMoney(Math.abs(l.amount))}`, null, l.amount > 0 ? 'plus' : 'minus');
    if (g.stash) this.para(`Coffre de la planque : ${formatMoney(g.stash)}`, 'ph-stats');
    const s = g.stats;
    this.para(`Pralines : ${g.save.pralines.length} / ${PRALINE_COUNT} · Missions : ${Math.min(g.missions.index, MISSIONS.length)} / ${MISSIONS.length}`, 'ph-stats');
    this.para(`Voitures volées : ${s.cars || 0} · Forme : ${Math.round(s.fitness || 0)} % · Livraisons : ${this.deliveries}`, 'ph-stats');
  }

  // The stock exchange (systems/stocks.js draws it).
  scr_bourse() { if (this.game.stocks) this.game.stocks.screen(this); }
  scr_stock(id) { if (this.game.stocks) this.game.stocks.stockScreen(this, id); }

  // Music in the earphones (the car radio when driving).
  scr_music() {
    const g = this.game, r = g.radio;
    this.title('Musique', g.player.vehicle ? 'Autoradio' : 'Dans les écouteurs');
    STATIONS.forEach((st, i) => this.row(st.name, st.style ? st.style[0].toUpperCase() + st.style.slice(1) : '', r.station === i ? '▶' : '', () => {
      r.headphones = !g.player.vehicle;
      r.tune(i, false);
      this.render();
      g.hud.toast(`${st.name} ${r.headphones ? 'dans les écouteurs' : 'à l’autoradio'} (le son reprend à la fermeture du téléphone)`);
    }));
    this.row('Couper la musique', '', r.station < 0 ? '■' : '', () => { r.headphones = false; r.tune(-1, false); this.render(); });
  }

  scr_weather() {
    const g = this.game, w = g.weather, fr = g.frost;
    // (the air the streets feel, systems/frost.js)
    const temp = Math.round(fr ? fr.air() : 8);
    this.title('Météo · Lyon', g.sky.label());
    this.para(`${w.label()} · ${temp} °C`, 'ph-balance');
    const next = { soleil: 'Des nuages arrivent par l’ouest dans la soirée.', nuageux: 'Risque d’averses sur la Presqu’île.', pluie: 'La pluie devrait se calmer en fin de journée.', orage: 'Orages violents : chaussées glissantes, prudence au volant.', brouillard: 'Brouillard sur les quais, visibilité réduite.', gel: 'Froid sec : fortes gelées la nuit et au petit matin.' }[w.state];
    this.para(next || '');
    if (fr && (fr.film > 0.3 || fr.pud > 0.3) && w.wet > 0.1) this.para('Vigilance verglas : chaussées, trottoirs et ponts glissants.', 'ph-stats');
    else if (fr && (fr.rime > 0.3 || fr.rimeB > 0.3)) this.para('Gelée blanche : ponts et trottoirs glissants au petit matin.', 'ph-stats');
    this.para(w.mode === 'auto' ? 'Prévisions automatiques (réglables dans le menu pause).' : `Météo fixée : ${w.label()} (menu pause).`, 'ph-stats');
  }

  // Gallery.
  scr_gallery() {
    this.title('Galerie', `${this.photos.length} photo(s)`);
    if (!this.photos.length) { this.para('Aucune photo. Ouvrez l’appareil photo depuis l’accueil (E ou clic pour déclencher, F pour un selfie).'); return; }
    const grid = el('div', 'ph-thumbs');
    this.photos.forEach((p, i) => {
      const b = el('button', 'ph-thumb');
      b.dataset.i = i;
      const img = el('img');
      img.src = p.url; img.alt = p.place;
      b.appendChild(img);
      grid.appendChild(b);
      this.items.push({ act: () => this.push('photo', p) });
    });
    this.screen.appendChild(grid);
  }

  scr_photo(p) {
    const g = this.game;
    this.title(p.place, p.at);
    const img = el('img', 'ph-big');
    img.src = p.url; img.alt = p.place;
    this.screen.appendChild(img);
    if (p.likes) this.para(`♥ ${p.likes} j’aime sur Pralinegram`, 'ph-stats');
    else this.row('Publier sur Pralinegram', 'Les likes rapportent un peu', '♥', () => {
      p.likes = Math.round(rand.range(5, 60) * (p.bonus || 1) * (p.selfie ? 1.6 : 1));
      const gain = Math.floor(p.likes / 20);
      if (gain) g.addMoney(gain);
      g.audio.chime();
      g.hud.toast(`Pralinegram : ${p.likes} j’aime${gain ? ` · +${formatMoney(gain)} de partenariat` : ''}`);
      this.render();
    });
    this.row('Télécharger', 'Enregistrer l’image', '⤓', () => {
      const a = document.createElement('a');
      a.href = p.full || p.url; a.download = `praline-${Date.now()}.jpg`;
      document.body.appendChild(a); a.click(); a.remove();
    });
    this.row('Supprimer', '', '✕', () => { this.photos = this.photos.filter((q) => q !== p); this.back(); }, 'minus');
  }

  // ---- Camera ---------------------------------------------------------------------
  startCamera() {
    const g = this.game;
    if (g.player.vehicle) { g.hud.toast('Pas de photo au volant !'); return; }
    this.close();
    this.camera = true;
    this.selfie = false;
    this.zoom = 55;
    g.cam.pitch = 0.04;
    g.input.block = true;
    document.getElementById('hud').classList.add('ph-cam-on');
    this.cam.classList.add('on');
    this.camLabel();
  }

  stopCamera() {
    const g = this.game;
    this.camera = false;
    this.selfie = false;
    g.input.block = false;
    g.cam.photo = null;
    g.cam.selfie = false;
    document.getElementById('hud').classList.remove('ph-cam-on');
    this.cam.classList.remove('on');
  }

  camLabel() {
    this.camInfo.textContent = `${this.selfie ? 'SELFIE' : 'PHOTO'} · zoom ×${(55 / this.zoom).toFixed(1)}  —  E / clic : déclencher · F : ${this.selfie ? 'photo' : 'selfie'} · molette : zoom · T : ranger`;
  }

  placeName() {
    const g = this.game, pl = g.player;
    if (g.interior) return g.interior.door.label || (BRANDS[g.interior.def.brand] && BRANDS[g.interior.def.brand].name) || 'Intérieur';
    return g.world.zoneName(pl.x, pl.z);
  }

  capture(canvas) {
    this.snap = false;
    const g = this.game;
    const w = 320, h = Math.round((320 * canvas.height) / canvas.width);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(canvas, 0, 0, w, h);
    const big = document.createElement('canvas');
    big.width = Math.min(1280, canvas.width); big.height = Math.round((big.width * canvas.height) / canvas.width);
    big.getContext('2d').drawImage(canvas, 0, 0, big.width, big.height);
    let url, full;
    try { url = c.toDataURL('image/jpeg', 0.82); full = big.toDataURL('image/jpeg', 0.9); } catch (e) { return; }
    const pl = g.player, bc = g.world.bellecourCenter;
    const bonus = g.interior ? 1.3 : dist(pl.x, pl.z, bc.x, bc.z) < 90 ? 1.8 : g.sky.night > 0.5 ? 1.4 : 1;
    this.photos.unshift({ url, full, place: this.placeName(), at: g.sky.label(), selfie: this.selfie, bonus, likes: 0 });
    if (this.photos.length > 24) this.photos.pop();
  }

  // Before the world updates: camera controls take E, F, clicks and the wheel.
  preUpdate(dt) {
    const g = this.game, input = g.input;
    if (!this.camera) return;
    if (g.player.dead || g.player.vehicle) { this.stopCamera(); return; }
    if (input.hit('KeyE') || (input.clicked & 1)) {
      this.snap = true;
      g.audio.noiseBurst(0.06, 4000, 0.25, 0.8, 'highpass'); g.audio.click();
      this.flash.classList.remove('go'); void this.flash.offsetWidth; this.flash.classList.add('go');
    }
    if (input.hit('KeyF')) { this.selfie = !this.selfie; this.camLabel(); }
    if (input.wheel) { this.zoom = Math.max(18, Math.min(70, this.zoom + input.wheel * 4)); this.camLabel(); }
    input.pressed.delete('KeyE'); input.pressed.delete('KeyF');
    input.clicked = 0; input.wheel = 0;
    g.cam.photo = this.zoom;
    g.cam.selfie = this.selfie;
    void dt;
  }

  later(sec, fn) { this.pending.push({ at: this.game.time + sec, fn }); }

  update(dt) {
    const g = this.game, pl = g.player;
    // Timed calls (taxi, mechanic, pizza…).
    if (this.pending.length) {
      const due = this.pending.filter((p) => g.time >= p.at);
      this.pending = this.pending.filter((p) => g.time < p.at);
      for (const p of due) p.fn();
    }
    // Bank statement.
    if (this.lastMoney !== null && g.money !== this.lastMoney) {
      this.ledger.unshift({ amount: g.money - this.lastMoney, at: g.sky.label() });
      if (this.ledger.length > 12) this.ledger.pop();
    }
    this.lastMoney = g.money;
    // Notification card and the unread badge.
    if (this.notifT > 0) { this.notifT -= dt; if (this.notifT <= 0) this.notif.classList.remove('show'); }
    const u = this.unread;
    this.badge.textContent = u ? `✉ ${u}  ·  T` : '';
    this.badge.classList.toggle('show', !!u && !this.camera);
    this.elTime.textContent = g.sky.label();
    // Now and then, a text.
    this.spamT -= dt;
    if (this.spamT <= 0) {
      this.spamT = rand.range(240, 420);
      if (!g.missions.active) { const [from, body] = rand.pick(SPAM); this.text(from, body); }
    }
    // Delivery in progress.
    const j = this.job;
    if (j) {
      if (pl.dead) { this.endJob(false, 'Livraison ratée.'); return; }
      if (g.missions.active) { this.endJob(false, 'Livraison annulée : une mission commence.'); return; }
      j.t -= dt;
      g.hud.timer(j.t);
      if (!g.interior && dist(pl.x, pl.z, j.door.x, j.door.z) < 4.5) this.endJob(true);
      else if (j.t <= 0) this.endJob(false, 'Trop tard : la pizza est froide, le client a raccroché.');
    }
  }

  // First messages of a session.
  welcome(isNew) {
    const g = this.game;
    this.lastMoney = g.money;
    if (isNew) {
      this.text('Lulu', 'Alors, on est sorti ? Passe au Comptoir du Palais, j’ai du boulot pour toi. Du facile, du qui paie.', { label: 'Itinéraire vers le Comptoir du Palais', act: () => this.route(g.world.pois.comptoir, 'Le Comptoir du Palais') });
      this.later(40, () => this.text('Praline Mobile', 'Bienvenue ! Appuyez sur T pour sortir votre téléphone : appels, GPS, photos, petits boulots…'));
    } else this.text('Lulu', g.stock.count ? `T’as encore ${g.stock.count} boîte${g.stock.count > 1 ? 's' : ''} sur les bras. Passe au comptoir avant qu’elles fondent.` : 'T’es où ? J’ai des acheteurs qui attendent.');
  }
}
