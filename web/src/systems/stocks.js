// The stock exchange, as GTA has it: the phone's « Bourse » app trades real
// companies of the Paris market, and the prices answer what happens in the
// city. A BNP Paribas branch's strongroom emptied and BNP slips while its
// rivals gain; the Fnac Bellecour held up and LDLC, the Lyon online rival,
// picks up its Christmas buyers; cars blown up all over town and AXA pays
// while Renault sells new ones. Édouard, a crooked wealth manager, sends
// tips: buy this first, then make that happen, and sell on the jump.
//
// Real facts it keeps:
//  - Euronext Paris continuous trading 9:00–17:30 on weekdays; closed on
//    1 January, Good Friday, Easter Monday, 1 May, 25 and 26 December;
//    early close at 14:05 on 24 and 31 December. An order given while the
//    market is shut waits for the next opening (filled at the opening
//    price), and what happened overnight opens as a gap.
//  - the French financial transaction tax (TTF), 0.4 % since April 2025,
//    on buys of French companies worth more than 1 billion euros;
//  - Lyon's listed companies: Groupe LDLC (Limonest), SEB (Écully),
//    bioMérieux (Marcy-l'Étoile); Monoprix belongs to Casino, LCL to Crédit
//    Agricole, Fred and TAG Heuer to LVMH, Pomellato to Kering.
// The opening prices are rounded from their 2025 levels; from there they
// are the game's own. Gameplay choice: about one and a half times their
// real day-to-day swings, and the moves of Édouard's tips.

import { makeRng, formatMoney, clamp } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0xb0e75e);
const gauss = () => { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };

export const STOCKS = [
  { id: 'BNP', name: 'BNP Paribas', sector: 'Banque', p: 72, vol: 0.021, beta: 1.2, ttf: true },
  { id: 'ACA', name: 'Crédit Agricole', sector: 'Banque · LCL', p: 16.4, vol: 0.019, beta: 1.1, ttf: true },
  { id: 'GLE', name: 'Société Générale', sector: 'Banque', p: 55, vol: 0.025, beta: 1.3, ttf: true },
  { id: 'CS', name: 'AXA', sector: 'Assurance', p: 38.5, vol: 0.015, beta: 1.0, ttf: true },
  { id: 'CA', name: 'Carrefour', sector: 'Distribution', p: 13.4, vol: 0.017, beta: 0.7, ttf: true },
  { id: 'CO', name: 'Casino Guichard', sector: 'Distribution · Monoprix', p: 0.82, vol: 0.05, beta: 0.8, ttf: false },
  { id: 'FNAC', name: 'Fnac Darty', sector: 'Distribution', p: 28.6, vol: 0.021, beta: 0.9, ttf: false },
  { id: 'ALLDL', name: 'Groupe LDLC', sector: 'High-tech · Limonest', p: 14.2, vol: 0.03, beta: 1.0, ttf: false },
  { id: 'MC', name: 'LVMH', sector: 'Luxe · Fred, TAG Heuer, Sephora', p: 565, vol: 0.019, beta: 1.1, ttf: true },
  { id: 'KER', name: 'Kering', sector: 'Luxe · Pomellato', p: 262, vol: 0.026, beta: 1.2, ttf: true },
  { id: 'RMS', name: 'Hermès', sector: 'Luxe', p: 2180, vol: 0.015, beta: 0.9, ttf: true },
  { id: 'RNO', name: 'Renault', sector: 'Automobile', p: 36.5, vol: 0.023, beta: 1.3, ttf: true },
  { id: 'STLAP', name: 'Stellantis', sector: 'Automobile', p: 9.4, vol: 0.027, beta: 1.3, ttf: false },
  { id: 'SK', name: 'SEB', sector: 'Électroménager · Écully', p: 63, vol: 0.02, beta: 0.9, ttf: true },
  { id: 'BIM', name: 'bioMérieux', sector: 'Santé · Marcy-l’Étoile', p: 114, vol: 0.016, beta: 0.6, ttf: true },
  { id: 'ORA', name: 'Orange', sector: 'Télécoms', p: 14.4, vol: 0.012, beta: 0.6, ttf: true },
];
const BY = Object.fromEntries(STOCKS.map((s, i) => [s.id, i]));

const OPEN = 9 * 60, CLOSE = 17 * 60 + 30, EARLY = 14 * 60 + 5;
const SESSION = CLOSE - OPEN;
const VOL_X = 1.5; // (gameplay: livelier than the real thing)
const MKT_VOL = 0.009; // (the whole market's day-to-day swing)
const REVERT = 0.02; // (per minute, toward where the news put it)
const FADE = 0.7; // (what is left of a piece of news' push after a session)
export const FEE = 0.005, FEE_MIN = 1.99, TTF = 0.004;
const RESERVE = 1.08; // (cash set aside for an order waiting for the opening)
const SAMPLE = 5; // (minutes between two points of the day's chart)
const HIST = 22; // (sessions kept: a month)
const CAR_CAP = 10; // (cars blown up that still move the market in a day)

// What the city's events do to the prices (fraction), outside Édouard's tips.
const BANKS = { BNP: /bnp/i, ACA: /cr[ée]dit agricole|\blcl\b/i, GLE: /soci[ée]t[ée] g[ée]n[ée]rale|^sg$/i };
const JEWEL = { MC: /^(fred|tag heuer)$/i, KER: /^pomellato$/i };
const SHOPS = {
  fnac: { FNAC: -0.04, ALLDL: 0.02, why: 'la Fnac Bellecour braquée' },
  monoprix: { CO: -0.05, CA: 0.01, why: 'le Monoprix de la Presqu’île braqué' },
  sephora: { MC: -0.012, why: 'le Sephora de la Presqu’île braqué' },
};

// Édouard's tips, in order (GTA's market jobs): buy first, then the job.
export const TIPS = [
  {
    id: 'fnac', buy: 'ALLDL', goal: 'Braquer une caisse de la Fnac Bellecour',
    sms: 'Petit cadeau de bienvenue. La Fnac joue tout son Noël cette semaine, et LDLC à Limonest attend ses clients. Achète du LDLC, puis va vider une caisse de la Fnac Bellecour : la Fnac plonge, LDLC s’envole. Tu as jusqu’à la clôture de demain.',
    moves: { FNAC: -0.12, ALLDL: 0.26 }, news: 'Braquage à la Fnac Bellecour en pleine période de Noël : les clients se ruent sur LDLC',
    done: 'Tu vois ? Vends ton LDLC pendant que ça monte. Je te rappelle.',
  },
  {
    id: 'bnp', buy: 'GLE', goal: 'Braquer la salle des coffres d’une agence BNP Paribas',
    sms: 'BNP Paribas annonce un rachat demain matin. Si une de ses agences lyonnaises se fait vider la salle des coffres pendant ce temps, le marché lâche BNP pour la Société Générale. Achète de la Société Générale, et occupe-toi d’une agence BNP.',
    moves: { BNP: -0.11, GLE: 0.19 }, news: 'Une agence BNP Paribas de Lyon braquée le jour d’un rachat : les investisseurs se replient sur la Société Générale',
    done: 'Joli. La Générale grimpe, encaisse avant que ça redescende.',
  },
  {
    id: 'axa', buy: 'RNO', goal: '8 voitures en flammes dans la ville',
    sms: 'AXA cache des pertes sur Lyon. Que la ville flambe un peu et ses comptes explosent : huit voitures en feu avant la clôture de demain. Les assurés rachètent du neuf, Renault en tête. Achète du Renault.',
    moves: { CS: -0.1, RNO: 0.17, STLAP: 0.09 }, news: 'Nuit de voitures brûlées à Lyon : AXA chute, les constructeurs profitent des remplacements',
    done: 'Huit carcasses, AXA à genoux et Renault qui décolle. Vends.', cars: 8,
  },
  {
    id: 'luxe', buy: 'KER', goal: 'Braquer Fred ou TAG Heuer (maisons LVMH)',
    sms: 'LVMH sort ses ventes de Noël demain. Un braquage chez Fred ou chez TAG Heuer, en Presqu’île, et c’est Kering qui rafle la mise. Achète du Kering, et fais-toi une montre.',
    moves: { MC: -0.07, KER: 0.21 }, news: 'Braquage d’une boutique LVMH en Presqu’île : Kering profite de la défiance',
    done: 'Kering s’envole. Tu commences à comprendre le métier.',
  },
  {
    id: 'bim', buy: 'BIM', goal: 'Rien : acheter avant l’ouverture de demain',
    sms: 'Celle-là ne te demande rien. bioMérieux, à Marcy-l’Étoile, publie demain à l’ouverture l’autorisation de son nouveau test. Personne ne le sait encore. Achète tout ce que tu peux avant 9 h. Et efface ce message.',
    moves: { BIM: 0.24 }, news: 'bioMérieux décroche l’autorisation de son nouveau test : le titre bondit à l’ouverture',
    done: 'L’AMF m’a convoqué pour délit d’initié. Tu ne me connais pas. Ne m’appelle plus.', insider: true,
  },
];

// Days since 1970 of a game date (by its calendar day).
const dayOf = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);

// Easter Sunday (Gregorian, anonymous algorithm), day number.
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, month - 1, day) / 864e5;
}

// When the session of a day closes (0: no session that day).
export function closeOf(day) {
  const d = new Date(day * 864e5), wd = d.getUTCDay(), mo = d.getUTCMonth() + 1, dd = d.getUTCDate();
  if (wd === 0 || wd === 6) return 0;
  if ((mo === 1 && dd === 1) || (mo === 5 && dd === 1) || (mo === 12 && (dd === 25 || dd === 26))) return 0;
  const e = easter(d.getUTCFullYear());
  if (day === e - 2 || day === e + 1) return 0;
  if (mo === 12 && (dd === 24 || dd === 31)) return EARLY;
  return CLOSE;
}

const pct = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1).replace('.', ',')} %`;
export const fmtPrice = (p) => (p >= 1000 ? p.toFixed(0) : p >= 10 ? p.toFixed(2) : p.toFixed(3)).replace('.', ',') + ' €';

export class Stocks {
  constructor(game) {
    this.game = game;
    this.s = STOCKS.map((d) => ({ ...d, base: d.p, anc: d.p, prev: d.p, open: d.p, hi: d.p, lo: d.p, day: [], hist: [] }));
    this.hold = {}; // id → { n, cost } (cost: all he paid, fees in)
    this.orders = []; // { id, n, reserved } waiting for the opening
    this.news = []; // { t, at, text, ids }
    this.abs = -1; // the last game minute played
    this.tip = null; // { i, until, hit }
    this.tipI = 0;
    this.tellT = 240;
    this.told = false;
    this.cars = { day: -1, n: 0 };
    this.stats = { trades: 0, fees: 0, gain: 0, tips: 0 };
  }

  // ---- Save ----------------------------------------------------------------------
  store() {
    const r = (x) => Math.round(x * 1e4) / 1e4;
    return {
      p: Object.fromEntries(this.s.map((s) => [s.id, [r(s.p), r(s.base), r(s.anc), r(s.prev), s.hist.map(r)]])),
      hold: this.hold, orders: this.orders, abs: this.abs, tipI: this.tipI, tip: this.tip, told: this.told, stats: this.stats, news: this.news.slice(0, 8),
    };
  }

  load(d) {
    for (const s of this.s) {
      const q = d && d.p && d.p[s.id];
      const def = STOCKS[BY[s.id]];
      s.p = q ? q[0] : def.p; s.base = q ? q[1] : def.p; s.anc = q ? q[2] : def.p; s.prev = q ? q[3] : def.p;
      s.hist = q && q[4] ? q[4].slice(-HIST) : [];
      s.open = s.hi = s.lo = s.p; s.day = [];
    }
    this.hold = (d && d.hold) || {};
    this.orders = (d && d.orders) || [];
    this.abs = d && d.abs !== undefined ? d.abs : -1;
    this.tipI = (d && d.tipI) || 0;
    this.tip = (d && d.tip) || null;
    this.told = !!(d && d.told);
    this.stats = Object.assign({ trades: 0, fees: 0, gain: 0, tips: 0 }, (d && d.stats) || {});
    this.news = (d && d.news) || [];
    this.tellT = 240;
    this.cars = { day: -1, n: 0 };
    // a fresh game: a month of history behind the opening prices
    if (!d) for (const s of this.s) this.backfill(s);
  }

  reset() { /* the market does not care about his respawns */ }

  backfill(s) {
    let p = s.p;
    const h = [];
    for (let i = 0; i < HIST; i++) { h.unshift(p); p *= Math.exp(gauss() * s.vol); }
    s.hist = h.slice(0, -1);
    s.prev = s.hist[s.hist.length - 1] || s.p;
  }

  // ---- Time ----------------------------------------------------------------------
  nowAbs() { const sky = this.game.sky; return dayOf(sky.date) * 1440 + Math.floor(sky.time * 60); }

  get isOpen() {
    const m = this.nowAbs(), c = closeOf(Math.floor(m / 1440)), t = m % 1440;
    return c > 0 && t >= OPEN && t < c;
  }

  // When the next session opens (a label for the phone).
  nextOpen() {
    const m = this.nowAbs();
    let day = Math.floor(m / 1440);
    if (m % 1440 >= OPEN) day++;
    for (let i = 0; i < 10 && !closeOf(day); i++) day++;
    const today = Math.floor(m / 1440);
    const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    return day === today ? 'à 9 h' : day === today + 1 ? 'demain à 9 h' : `${JOURS[new Date(day * 864e5).getUTCDay()]} à 9 h`;
  }

  // ---- The market ------------------------------------------------------------------
  update(dt) {
    const g = this.game;
    const now = this.nowAbs();
    if (this.abs < 0) { this.abs = now; this.morning(now); }
    if (now > this.abs) {
      // (a long jump: sleeping, a load; the older days quickly, a session at most a step each)
      let from = this.abs;
      if (now - from > 4 * 1440) { for (const s of this.s) this.dayEnd(s); from = now - 4 * 1440; }
      for (let m = from + 1; m <= now; m++) this.minute(m);
      this.abs = now;
    } else if (now < this.abs - 1440 * 30) this.abs = now; // (a save from another calendar)
    // Édouard
    if (!this.told) {
      if (g.missions.index >= 2 && !g.interior && (this.tellT -= dt) <= 0) this.tell();
    } else if (!this.tip && this.tipI < TIPS.length && (this.tellT -= dt) <= 0 && !g.interior) this.offer();
  }

  minute(m) {
    const day = Math.floor(m / 1440), t = m % 1440, c = closeOf(day);
    if (!c || t < OPEN || t > c) return;
    if (t === OPEN) this.opening();
    if (t === c) { this.closing(m); return; }
    const M = gauss() * MKT_VOL / Math.sqrt(SESSION);
    for (const s of this.s) {
      const sig = s.vol * VOL_X / Math.sqrt(SESSION);
      const r = REVERT * Math.log(s.anc / s.p) + s.beta * M + gauss() * sig;
      s.p *= Math.exp(r);
      if (s.p > s.hi) s.hi = s.p;
      if (s.p < s.lo) s.lo = s.p;
      if ((t - OPEN) % SAMPLE === 0) s.day.push(s.p);
    }
  }

  // Starting in the middle of a session: the morning's line already drawn.
  morning(m) {
    const t = m % 1440, c = closeOf(Math.floor(m / 1440));
    if (!c || t <= OPEN || t >= c) return;
    const k = Math.floor((t - OPEN) / SAMPLE);
    for (const s of this.s) {
      const pts = [s.p];
      for (let i = 0; i < k; i++) pts.unshift(pts[0] * Math.exp(gauss() * s.vol * VOL_X * Math.sqrt(SAMPLE / SESSION)));
      // (from yesterday's close to now)
      const f = Math.log(s.prev / pts[0]);
      s.day = pts.map((p, i) => p * Math.exp(f * (1 - i / Math.max(1, k))));
      s.open = s.day[0];
      s.hi = Math.max(...s.day); s.lo = Math.min(...s.day);
    }
  }

  opening() {
    for (const s of this.s) {
      // the night's news open as a gap; the rest comes over the morning
      s.p *= Math.exp(0.55 * Math.log(s.anc / s.p) + gauss() * s.vol * 0.35);
      s.open = s.hi = s.lo = s.p;
      s.day = [s.p];
    }
    // the orders that waited go at the opening price, then Édouard's sure
    // thing comes out
    if (this.orders.length) this.fill();
    const T = this.tip && TIPS[this.tip.i];
    if (T && T.insider && !this.tip.hit) this.fire(true);
  }

  closing(m) {
    for (const s of this.s) this.dayEnd(s);
    // a tip whose day is over
    if (this.tip && !this.tip.hit && m >= this.tip.until) this.expire();
  }

  dayEnd(s) {
    s.day.push(s.p);
    s.prev = s.p;
    s.hist.push(s.p);
    if (s.hist.length > HIST) s.hist.shift();
    s.base *= Math.exp(gauss() * 0.004);
    s.anc = s.base * Math.exp(Math.log(s.anc / s.base) * FADE);
  }

  // A piece of news: moves (id → fraction). Open: part of it at once.
  move(moves, text, open = this.isOpen) {
    const ids = [];
    for (const [id, f] of Object.entries(moves)) {
      const s = this.s[BY[id]];
      if (!s) continue;
      s.anc *= 1 + f;
      if (open) { s.p *= 1 + f * 0.45; s.hi = Math.max(s.hi, s.p); s.lo = Math.min(s.lo, s.p); }
      ids.push(id);
    }
    if (text) this.headline(text, ids);
    // he holds some of it: he hears of it
    const g = this.game;
    const mine = ids.filter((id) => this.hold[id] && this.hold[id].n > 0);
    if (mine.length && g.hud) {
      const id = mine[0], s = this.s[BY[id]];
      g.hud.toast(`Bourse : ${s.name} ${pct(moves[id])}${open ? '' : ' à l’ouverture'} (vous en avez ${this.hold[id].n}).`);
    }
  }

  headline(text, ids) {
    this.news.unshift({ text, ids, at: `${this.game.sky.label()}` });
    if (this.news.length > 12) this.news.pop();
  }

  // ---- What the city does to it -------------------------------------------------------
  // A bank's strongroom opened (bankJob.add, its first notes).
  bankHit(name) {
    const T = this.tipNow();
    for (const [id, re] of Object.entries(BANKS)) {
      if (!re.test(name || '')) continue;
      if (T && T.id === 'bnp' && id === 'BNP') { this.fire(); return; }
      const mv = { BNP: 0.01, ACA: 0.01, GLE: 0.01, CS: -0.008 };
      mv[id] = -0.05;
      this.move(mv, `Braquage d’une agence ${STOCKS[BY[id]].name} à Lyon : le titre recule`);
      return;
    }
    this.move({ BNP: -0.008, ACA: -0.008, GLE: -0.008, CS: -0.006 }, `Braquage d’une agence ${name || 'bancaire'} à Lyon : les banques fléchissent`);
  }

  // A shop's till emptied (interiors.js).
  shopHit(shop) {
    const brand = shop && shop.def && shop.def.brand, label = shop && shop.door && shop.door.label;
    const T = this.tipNow();
    if (T && T.id === 'fnac' && brand === 'fnac') { this.fire(); return; }
    const mv = SHOPS[brand];
    if (mv) { const { why, ...m } = mv; this.move(m, `${why[0].toUpperCase() + why.slice(1)} : le titre en baisse`); return; }
    if (label) this.jewelHit(label, true);
  }

  // A jeweller's counter swept (jewelJob.add, the first one).
  jewelHit(name, till = false) {
    const T = this.tipNow();
    for (const [id, re] of Object.entries(JEWEL)) {
      if (!re.test((name || '').trim())) continue;
      if (T && T.id === 'luxe' && id === 'MC') { this.fire(); return; }
      this.move({ [id]: till ? -0.008 : -0.02 }, `Braquage chez ${name} en Presqu’île : ${STOCKS[BY[id]].name} fléchit`);
      return;
    }
  }

  // A car blown up in the city (game.js event).
  carBlown() {
    const day = Math.floor(this.nowAbs() / 1440);
    if (this.cars.day !== day) this.cars = { day, n: 0 };
    this.cars.n++;
    const T = this.tipNow();
    if (T && T.cars) {
      this.tip.cars = (this.tip.cars || 0) + 1;
      const n = this.tip.cars;
      if (n >= T.cars) { this.fire(); return; }
      if (this.game.hud) this.game.hud.toast(`Édouard : ${n} voiture${n > 1 ? 's' : ''} en flammes sur ${T.cars}.`);
      return;
    }
    if (this.cars.n <= CAR_CAP) this.move({ CS: -0.006, RNO: 0.004, STLAP: 0.004 }, this.cars.n === 3 ? 'Voitures incendiées à Lyon : les assureurs sous pression' : null);
  }

  // ---- Édouard ----------------------------------------------------------------------------
  tipNow() { return this.tip && !this.tip.hit ? TIPS[this.tip.i] : null; }

  tell() {
    const g = this.game;
    this.told = true;
    this.tellT = 60;
    if (g.phone) g.phone.text('Édouard', 'Bonjour. Édouard, gestion de fortune, quai Jean-Moulin. Lulu m’a parlé de vous : de l’argent qui dort, ça se fait voir. Placez-le. J’ai mis l’appli Bourse sur votre téléphone, et j’aurai des tuyaux. Appelez-moi.');
  }

  offer() {
    const g = this.game;
    const T = TIPS[this.tipI];
    // until the close of the next session after this one
    const m = this.nowAbs();
    let day = Math.floor(m / 1440), n = 0;
    if (closeOf(day) && m % 1440 < closeOf(day)) n = 1;
    while (n < 2) { day++; if (closeOf(day)) n++; }
    this.tip = { i: this.tipI, until: day * 1440 + closeOf(day), hit: false, cars: 0 };
    if (T.insider) { // (it plays at the next opening, whatever the day)
      let d2 = Math.floor(m / 1440) + (m % 1440 >= OPEN ? 1 : 0);
      while (!closeOf(d2)) d2++;
      this.tip.until = d2 * 1440 + OPEN;
    }
    if (g.phone) g.phone.text('Édouard', T.sms, { label: `Ouvrir la Bourse (${STOCKS[BY[T.buy]].name})`, act: () => { g.phone.push('bourse'); g.phone.push('stock', T.buy); }, keep: true });
  }

  fire(open) {
    const T = TIPS[this.tip.i];
    this.tip.hit = true;
    this.move(T.moves, T.news, open);
    this.stats.tips++;
    this.tipI = this.tip.i + 1;
    const g = this.game;
    this.tellT = 300;
    const done = T.done;
    const last = this.tipI >= TIPS.length;
    setTimeout(() => {
      if (!g.phone) return;
      g.phone.text('Édouard', done);
      if (last) setTimeout(() => g.phone && g.phone.text('Maître Berthier', 'L’Autorité des marchés financiers s’intéresse à votre courtier. Si on vous interroge : vous lisez la presse économique, rien de plus.'), 9000);
    }, 2500);
    this.tip = null;
    if (g.persist) g.persist();
  }

  expire() {
    const g = this.game;
    const T = TIPS[this.tip.i];
    this.tip = null;
    this.tellT = 420; // (he offers it again later)
    if (g.phone) g.phone.text('Édouard', `Trop tard pour ${T.id === 'bim' ? 'bioMérieux' : 'mon tuyau'}. Le marché n’attend personne. Je reviendrai vers vous.`);
  }

  phoneCall(phone, say) {
    const T = this.tipNow();
    if (T) {
      say(T.sms);
      phone.para(`Objectif : ${T.goal}${T.cars ? ` (${this.tip.cars || 0}/${T.cars})` : ''}. À acheter : ${STOCKS[BY[T.buy]].name}.`, 'ph-stats');
      phone.row('Ouvrir la Bourse', STOCKS[BY[T.buy]].name, '➤', () => { phone.push('bourse'); phone.push('stock', T.buy); });
    } else if (this.tipI >= TIPS.length) say('… Ce numéro n’est plus attribué.');
    else say(rnd.pick(['Patience. Les bons coups ne tombent pas tous les jours. Je vous écris dès que j’ai quelque chose.', 'Je suis en rendez-vous. Regardez l’appli, achetez quand tout le monde a peur.', 'Les braquages font bouger les cours, vous l’avez remarqué ? Une banque vidée, et ses concurrentes respirent.']));
  }

  // ---- Trading ------------------------------------------------------------------------
  cost(s, n) {
    const gross = s.p * n;
    const fee = Math.max(FEE_MIN, gross * FEE);
    const tax = s.ttf ? gross * TTF : 0;
    return { gross, fee, tax, total: gross + fee + tax };
  }

  canBuy(s) {
    const money = this.game.money;
    const unit = s.p * (1 + FEE + (s.ttf ? TTF : 0)) * (this.isOpen ? 1 : RESERVE);
    return Math.max(0, Math.floor((money - FEE_MIN) / unit));
  }

  owned(id) { return (this.hold[id] && this.hold[id].n) || 0; }
  pendingSell(id) { return this.orders.filter((o) => o.id === id && o.n < 0).reduce((a, o) => a - o.n, 0); }

  buy(id, n) {
    const g = this.game, s = this.s[BY[id]];
    n = Math.min(n, this.canBuy(s));
    if (n <= 0) { g.hud.toast('Pas assez d’argent sur le compte pour ce titre.'); g.audio.fail(); return 0; }
    if (!this.isOpen) {
      const reserved = this.cost(s, n).total * RESERVE;
      g.money -= reserved;
      this.orders.push({ id, n, reserved });
      g.hud.toast(`Ordre d’achat : ${n} ${s.name}, exécuté à l’ouverture (${this.nextOpen()}). ${formatMoney(Math.round(reserved))} réservés.`);
      g.audio.click();
      return n;
    }
    const c = this.cost(s, n);
    g.money -= c.total;
    this.add(id, n, c.total);
    this.stats.trades++; this.stats.fees += c.fee + c.tax;
    g.audio.cash();
    g.hud.toast(`Achat : ${n} ${s.name} à ${fmtPrice(s.p)} (frais ${formatMoney(Math.round(c.fee + c.tax))}${c.tax ? ', dont taxe sur les transactions financières' : ''}).`);
    if (g.persist) g.persist();
    return n;
  }

  add(id, n, total) {
    const h = this.hold[id] || (this.hold[id] = { n: 0, cost: 0 });
    h.n += n; h.cost += total;
  }

  sell(id, n) {
    const g = this.game, s = this.s[BY[id]];
    n = Math.min(n, this.owned(id) - this.pendingSell(id));
    if (n <= 0) return 0;
    if (!this.isOpen) {
      this.orders.push({ id, n: -n, reserved: 0 });
      g.hud.toast(`Ordre de vente : ${n} ${s.name}, exécuté à l’ouverture (${this.nextOpen()}).`);
      g.audio.click();
      return n;
    }
    this.sellNow(s, n);
    if (g.persist) g.persist();
    return n;
  }

  sellNow(s, n) {
    const g = this.game, h = this.hold[s.id];
    const gross = s.p * n, fee = Math.max(FEE_MIN, gross * FEE);
    const basis = h.cost * (n / h.n);
    h.cost -= basis; h.n -= n;
    if (h.n <= 0) delete this.hold[s.id];
    const net = gross - fee;
    g.money += net;
    this.stats.trades++; this.stats.fees += fee; this.stats.gain += net - basis;
    g.audio.cash();
    g.hud.toast(`Vente : ${n} ${s.name} à ${fmtPrice(s.p)}, ${formatMoney(Math.round(net))} sur le compte (${net - basis >= 0 ? 'plus-value' : 'moins-value'} ${formatMoney(Math.round(Math.abs(net - basis)))}).`);
  }

  // The opening: the orders that waited.
  fill() {
    const g = this.game, orders = this.orders;
    this.orders = [];
    for (const o of orders) {
      const s = this.s[BY[o.id]];
      if (o.n > 0) {
        g.money += o.reserved;
        let n = o.n;
        while (n > 0 && this.cost(s, n).total > o.reserved) n--; // (the price ran past the cash set aside)
        if (n <= 0) continue;
        const c = this.cost(s, n);
        g.money -= c.total;
        this.add(o.id, n, c.total);
        this.stats.trades++; this.stats.fees += c.fee + c.tax;
        if (g.hud) g.hud.toast(`Ordre exécuté à l’ouverture : ${n} ${s.name} à ${fmtPrice(s.p)}.`);
      } else {
        const n = Math.min(-o.n, this.owned(o.id));
        if (n > 0) this.sellNow(s, n);
      }
    }
    if (g.persist) g.persist();
  }

  cancel() {
    const g = this.game;
    for (const o of this.orders) if (o.n > 0) g.money += o.reserved;
    this.orders = [];
  }

  // What he holds, at today's prices.
  worth() {
    let v = 0, cost = 0;
    for (const [id, h] of Object.entries(this.hold)) { v += this.s[BY[id]].p * h.n; cost += h.cost; }
    return { v, cost };
  }

  stock(id) { return this.s[BY[id]]; }
  change(s) { return s.p / s.prev - 1; }

  // ---- The phone app (ui/phone.js calls these with itself) ----------------------------------
  screen(phone) {
    const g = this.game, el = phone.el2;
    const open = this.isOpen;
    phone.title('Bourse · Euronext Paris', open ? `Séance ouverte · clôture ${closeOf(Math.floor(this.nowAbs() / 1440)) === EARLY ? '14 h 05' : '17 h 30'}` : `Marché fermé · ouverture ${this.nextOpen()}`);
    const w = this.worth();
    const bal = el('div', 'ph-balance bourse');
    bal.append(el('b', '', formatMoney(Math.round(w.v))), el('small', w.v - w.cost >= 0 ? 'up' : 'down', w.cost ? `${w.v - w.cost >= 0 ? '+' : '−'}${formatMoney(Math.round(Math.abs(w.v - w.cost)))} (${pct(w.v / w.cost - 1)})` : 'Portefeuille vide'));
    phone.screen.appendChild(bal);
    phone.para(`Compte : ${formatMoney(Math.round(g.money))}${this.orders.length ? ` · ${this.orders.length} ordre${this.orders.length > 1 ? 's' : ''} en attente` : ''}`, 'ph-stats');
    const T = this.tipNow();
    if (T) phone.para(`Tuyau d’Édouard : acheter ${STOCKS[BY[T.buy]].name}, puis ${T.goal[0].toLowerCase() + T.goal.slice(1)}${T.cars ? ` (${this.tip.cars || 0}/${T.cars})` : ''}.`, 'ph-tip');
    // his lines first
    const list = [...this.s].sort((a, b) => (this.owned(b.id) ? 1 : 0) - (this.owned(a.id) ? 1 : 0));
    for (const s of list) {
      const ch = this.change(s), n = this.owned(s.id);
      const b = phone.row(s.name, n ? `${n} titre${n > 1 ? 's' : ''} · ${formatMoney(Math.round(n * s.p))}` : s.sector, `${fmtPrice(s.p)} ${pct(ch)}`, () => phone.push('stock', s.id), `stock ${ch >= 0 ? 'up' : 'down'}${T && T.buy === s.id ? ' tip' : ''}`);
      const r = b.querySelector('.r');
      r.replaceChildren(el('span', '', fmtPrice(s.p)), el('small', '', pct(ch)));
      b.prepend(this.spark(s, el));
    }
    if (this.orders.length) phone.row('Annuler les ordres en attente', `${this.orders.length} ordre(s)`, '✕', () => { this.cancel(); phone.render(); g.audio.click(); });
    if (this.news.length) {
      phone.para('Actualités', 'ph-head');
      for (const nw of this.news.slice(0, 6)) phone.para(`${nw.at} · ${nw.text}`, 'ph-news');
    }
    phone.para(`Frais de courtage ${(FEE * 100).toFixed(1).replace('.', ',')} % (minimum ${String(FEE_MIN).replace('.', ',')} €), taxe sur les transactions financières ${(TTF * 100).toFixed(1).replace('.', ',')} % à l’achat des grandes valeurs françaises.`, 'ph-stats');
  }

  stockScreen(phone, id) {
    const g = this.game, el = phone.el2, s = this.s[BY[id]];
    const ch = this.change(s), n = this.owned(id), h = this.hold[id];
    phone.title(s.name, `${s.id} · ${s.sector}`);
    const top = el('div', 'ph-quote');
    top.append(el('b', '', fmtPrice(s.p)), el('span', ch >= 0 ? 'up' : 'down', pct(ch)));
    phone.screen.appendChild(top);
    phone.screen.appendChild(this.chart(s, phone.chartMonth ? 'month' : 'day', el));
    phone.row(phone.chartMonth ? 'Voir la séance' : 'Voir le mois', phone.chartMonth ? 'Cours minute par minute' : `${s.hist.length} dernières séances`, '⇄', () => { phone.chartMonth = !phone.chartMonth; phone.render(); });
    phone.para(`Ouverture ${fmtPrice(s.open)} · plus haut ${fmtPrice(s.hi)} · plus bas ${fmtPrice(s.lo)} · veille ${fmtPrice(s.prev)}`, 'ph-stats');
    if (n) phone.para(`Vous en avez ${n} · prix de revient ${fmtPrice(h.cost / n)} · ${n * s.p - h.cost >= 0 ? 'plus-value' : 'moins-value'} latente ${formatMoney(Math.round(Math.abs(n * s.p - h.cost)))}`, 'ph-stats');
    if (!this.isOpen) phone.para(`Marché fermé : les ordres partent à l’ouverture (${this.nextOpen()}).`, 'ph-stats');
    const max = this.canBuy(s);
    const buy = (k) => () => { this.buy(id, k); phone.render(); };
    for (const k of [1, 10, 100]) if (max >= k) phone.row(`Acheter ${k}`, `${formatMoney(Math.round(this.cost(s, k).total))} frais compris`, '+', buy(k), 'buy');
    if (max > 1) phone.row(`Acheter le maximum (${max})`, `${formatMoney(Math.round(this.cost(s, max).total))} frais compris`, '+', buy(max), 'buy');
    if (!max) phone.para('Pas assez d’argent sur le compte pour un titre.', 'ph-stats');
    const free = n - this.pendingSell(id);
    if (free > 1) phone.row(`Vendre la moitié (${Math.floor(free / 2)})`, '', '−', () => { this.sell(id, Math.floor(free / 2)); phone.render(); }, 'sell');
    if (free > 0) phone.row(`Tout vendre (${free})`, `${formatMoney(Math.round(free * s.p))} au cours actuel`, '−', () => { this.sell(id, free); phone.render(); }, 'sell');
    phone.row('Retour', '', '', () => phone.back(), 'hang');
  }

  // A small line of the day (or the month) in each row.
  spark(s, el) {
    const c = el('canvas', 'ph-spark');
    c.width = 54; c.height = 26;
    this.draw(c, s.day.length > 1 ? [...s.day, s.p] : [...s.hist, s.p], s.prev, false);
    return c;
  }

  chart(s, span, el) {
    const c = el('canvas', 'ph-chart');
    c.width = 520; c.height = 230;
    const pts = span === 'month' ? [...s.hist, s.p] : s.day.length ? [...s.day, s.p] : [s.prev, s.p];
    this.draw(c, pts, span === 'month' ? null : s.prev, true, span === 'day' && this.isOpen ? (this.nowAbs() % 1440 - OPEN) / SESSION : 1);
    return c;
  }

  draw(c, pts, ref, big, frac = 1) {
    const x = c.getContext('2d'), W = c.width, H = c.height;
    if (!x || pts.length < 2) return;
    let lo = Math.min(...pts, ref || Infinity), hi = Math.max(...pts, ref || -Infinity);
    if (hi - lo < lo * 0.004) { hi += lo * 0.002; lo -= lo * 0.002; }
    const pad = big ? 14 : 2;
    const X = (i) => pad + (i / (pts.length - 1)) * (W - 2 * pad) * clamp(frac, 0.08, 1);
    const Y = (p) => pad + (1 - (p - lo) / (hi - lo)) * (H - 2 * pad);
    const up = pts[pts.length - 1] >= (ref || pts[0]);
    const col = up ? '#1f9d55' : '#d93025';
    if (ref && big) { x.strokeStyle = '#9aa0a6'; x.setLineDash([6, 6]); x.lineWidth = 2; x.beginPath(); x.moveTo(pad, Y(ref)); x.lineTo(W - pad, Y(ref)); x.stroke(); x.setLineDash([]); }
    x.beginPath();
    pts.forEach((p, i) => (i ? x.lineTo(X(i), Y(p)) : x.moveTo(X(i), Y(p))));
    if (big) {
      const gr = x.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, up ? 'rgba(31,157,85,0.28)' : 'rgba(217,48,37,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.save(); x.lineTo(X(pts.length - 1), H - pad); x.lineTo(X(0), H - pad); x.closePath(); x.fillStyle = gr; x.fill(); x.restore();
      x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(X(i), Y(p)) : x.moveTo(X(i), Y(p))));
    }
    x.strokeStyle = col; x.lineWidth = big ? 4 : 2; x.lineJoin = 'round'; x.stroke();
    if (big) {
      x.fillStyle = '#5f6368'; x.font = '20px system-ui, sans-serif'; x.textAlign = 'right';
      x.fillText(fmtPrice(hi), W - pad, pad + 16); x.fillText(fmtPrice(lo), W - pad, H - pad - 4);
    }
  }
}
