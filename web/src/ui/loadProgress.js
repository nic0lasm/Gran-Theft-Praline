// The loading screen's bar.
//
// The load is a fixed list of steps (STEPS). Each counts for its usual
// duration: the bar's width is the time of the steps done plus the share of
// the current one, read from what it really has: the models it waits for
// (part()), the bytes of the files it fetches (their Content-Length), or else
// the time it has taken against its usual time (held under 90 %). Each step
// starts by giving the browser a frame, so the bar is drawn between the long
// stretches of work that hold the page. The times of the last load on this
// machine replace the usual ones (localStorage), so the next bar runs evenly.
//
// The bytes received are counted from every fetch of the page (a clone of
// each response is read alongside: the original is left untouched).

// [id, label, usual ms] (measured on the built game served locally, 17 s in
// all: on a real connection the files take longer, their bytes tell)
const STEPS = [
  ['moteur', 'Démarrage du moteur', 100],
  ['glb', 'Rue de la République (IGN BD TOPO)', 400],
  ['ville', 'Plan de la ville', 1200],
  ['facades', 'Façades lyonnaises', 600],
  ['monuments', 'Bourse, Saint-Nizier, Hôtel de Ville, Opéra', 400],
  ['photos', 'Immeubles photographiés de la Presqu’île', 1400],
  ['corniches', 'Corniches, balcons et fenêtres', 1200],
  ['sol', 'Sol, quais et fleuves', 1000],
  ['arbres', 'Platanes et lampadaires', 900],
  ['bellecour', 'Place Bellecour', 1600],
  ['rues', 'Métro, traboules et mobilier des rues', 300],
  ['pentes', 'Pentes de la Croix-Rousse', 450],
  ['textures', 'Pavés et vitrines', 50],
  ['itineraires', 'Itinéraires des passants et des voitures', 100],
  ['habitants', 'Passants, voitures et police', 50],
  ['interieurs', 'Boutiques et intérieurs', 1300],
  ['vitrines', 'Vitrines et enseignes des rues', 1900],
  ['portes', 'Portes, numéros et descentes d’eau', 1600],
  ['terrasses', 'Terrasses, rideaux et illuminations', 1400],
  ['appartements', 'Appartements et portes des immeubles', 300],
  ['derniers', 'Fleuves, attractions et téléphone', 150],
];
const KEY = 'gtp-chargement';

const mo = (b) => (b / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: b < 1e7 ? 1 : 0 });

// The browser draws a frame, then this goes on (a hidden tab draws none:
// the timer goes on without it).
const paint = () => new Promise((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(() => setTimeout(go, 0));
  setTimeout(go, 120);
});

export class LoadProgress {
  constructor() {
    this.bar = document.getElementById('load-fill');
    this.label = document.getElementById('loading-text');
    this.pct = document.getElementById('load-pct');
    this.bytesEl = document.getElementById('load-bytes');
    this.root = document.getElementById('loading');
    this.ms = new Map(STEPS.map(([id, , ms]) => [id, ms]));
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && typeof saved === 'object') for (const [id, ms] of Object.entries(saved)) if (this.ms.has(id) && ms > 0 && ms < 120000) this.ms.set(id, ms);
    } catch (e) { /* the usual times */ }
    this.total = [...this.ms.values()].reduce((a, b) => a + b, 0);
    this.index = -1;
    this.took = {};
    this.shown = 0;
    this.bytes = 0;
    this.requests = []; // { step, loaded, total }
    this.countBytes();
    this.step('moteur');
    this.timer = setInterval(() => this.draw(), 150);
  }

  // Every fetch of the page while loading: its bytes, and its size when the
  // server gives it, for the step that asked for it.
  countBytes() {
    const real = window.fetch;
    if (!real || typeof ReadableStream === 'undefined') return;
    this.realFetch = real;
    window.fetch = (...args) => real.apply(window, args).then((res) => {
      if (this.index >= STEPS.length || !res.body || res.type === 'opaque') return res;
      let copy;
      try { copy = res.clone(); } catch (e) { return res; }
      const r = { step: this.index, loaded: 0, total: +res.headers.get('Content-Length') || 0 };
      // (a compressed answer gives the compressed size: only the received count is kept)
      if (res.headers.get('Content-Encoding')) r.total = 0;
      this.requests.push(r);
      const reader = copy.body.getReader();
      const read = () => reader.read().then(({ done, value }) => {
        if (done) { r.total = r.loaded; return; }
        r.loaded += value.byteLength;
        this.bytes += value.byteLength;
        read();
      }, () => { r.total = r.loaded; });
      read();
      return res;
    });
  }

  // The next step (by its id): drawn, then the work goes on after a frame.
  step(id) {
    const now = performance.now();
    if (this.index >= 0 && this.index < STEPS.length) this.took[STEPS[this.index][0]] = now - this.t0;
    let k = STEPS.findIndex(([s]) => s === id);
    if (k < 0) k = this.index;
    // (steps skipped: counted as done)
    for (let j = this.index + 1; j < k; j++) this.took[STEPS[j][0]] = 0;
    this.index = k;
    this.t0 = now;
    this.part = null;
    if (this.label && STEPS[k]) this.label.textContent = STEPS[k][1] + '…';
    this.draw();
    return paint();
  }

  // The share done of the current step, when it knows it (0..1).
  setPart(f) { this.part = Math.max(0, Math.min(1, f)); this.draw(); }

  // Where the bar stands (0..1).
  value() {
    if (this.index >= STEPS.length) return 1;
    let before = 0;
    for (let j = 0; j < this.index; j++) before += this.ms.get(STEPS[j][0]);
    const ms = this.ms.get(STEPS[this.index][0]);
    let f = this.part;
    if (f === null) {
      // the files of this step whose size is known
      let got = 0, all = 0;
      for (const r of this.requests) if (r.step === this.index && r.total > 0) { got += r.loaded; all += r.total; }
      const byTime = Math.min(0.9, (performance.now() - this.t0) / ms);
      f = all > 0 ? Math.max(byTime * 0.5, 0.9 * got / all) : byTime;
    }
    return (before + f * ms) / this.total;
  }

  draw() {
    // (never backwards: a step longer than usual waits at its end)
    this.shown = Math.max(this.shown, Math.min(1, this.value()));
    if (this.bar) this.bar.style.transform = `scaleX(${this.shown.toFixed(4)})`;
    if (this.pct) this.pct.textContent = Math.floor(this.shown * 100) + ' %';
    if (this.bytesEl && this.bytes > 0) this.bytesEl.textContent = mo(this.bytes) + ' Mo reçus';
  }

  // All done: the times kept for the next load, the page's fetch given back.
  finish() {
    this.step('fin');
    this.index = STEPS.length;
    this.shown = 1;
    this.draw();
    clearInterval(this.timer);
    if (this.realFetch) window.fetch = this.realFetch;
    try {
      const keep = {};
      for (const [id] of STEPS) {
        const t = this.took[id];
        // (half the old time, half the new: one slow load does not skew it)
        if (t > 0) keep[id] = Math.round((this.ms.get(id) + t) / 2);
      }
      localStorage.setItem(KEY, JSON.stringify(keep));
    } catch (e) { /* not kept */ }
    return this.took;
  }

  fail(msg) {
    clearInterval(this.timer);
    if (this.realFetch) window.fetch = this.realFetch;
    if (this.root) this.root.classList.add('failed');
    if (this.label) this.label.textContent = msg;
  }
}
