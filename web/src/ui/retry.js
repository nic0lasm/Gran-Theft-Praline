// A mission failed (dead, arrested, too late, the cargo in pieces): the
// screen goes black and asks what next. Again from the last checkpoint,
// again from the start of the mission (its briefing skipped), or drop it.
// Mouse, keyboard (arrows, Enter, 1 to 3) or gamepad (cross, A).

const WAIT = 450; // ms before a key counts (one still held from the fight)

export class RetryScreen {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.el = null;
  }

  // Resolves with the choice's key: 'last', 'first' or 'quit'.
  // f: what failed (missions.js): { def, reason, saves, tries }.
  ask(f, quitText) {
    const g = this.game;
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.id = 'retry'; this.el.className = 'overlay';
      document.body.append(this.el);
    }
    const S = f.saves, rows = [['last', S.last === S.first ? 'Recommencer la mission' : 'Reprendre au point de contrôle', S.last === S.first ? 'Sans réécouter le briefing' : S.last.what]];
    if (S.last !== S.first) rows.push(['first', 'Recommencer la mission', 'Depuis le début, sans réécouter le briefing']);
    rows.push(['quit', 'Abandonner', quitText]);
    const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    this.btns = rows.map(([key, label, sub], i) => {
      const b = el('button', 'row', '');
      b.append(el('b', '', label), el('span', '', sub));
      b.tabIndex = -1;
      b.onmouseenter = () => this.aim(i);
      b.onclick = () => this.choose(i);
      b.dataset.key = key;
      return b;
    });
    this.keysOf = rows.map((r) => r[0]);
    this.el.replaceChildren(el('div', 'tag', 'Mission échouée'), el('h2', '', f.def.title), el('p', '', f.reason), ...this.btns, el('div', 'keys', '↑ ↓ choisir · Entrée valider'));
    this.el.style.display = 'flex';
    this.at = performance.now();
    this.open = true;
    this.aim(0);
    g.setPaused(true, 'retry');
    return new Promise((done) => { this.done = done; });
  }

  aim(i) {
    this.sel = (i + this.btns.length) % this.btns.length;
    this.btns.forEach((b, k) => b.classList.toggle('on', k === this.sel));
  }

  choose(i) {
    if (!this.open) return;
    this.open = false;
    this.el.style.display = 'none';
    this.game.audio.click();
    this.game.setPaused(false);
    const done = this.done;
    this.done = null;
    done(this.keysOf[i]);
  }

  // Every frame while it is up (game.frame).
  keys(input) {
    if (performance.now() - this.at < WAIT) return;
    if (input.hit('ArrowUp') || input.hit('PadUp') || input.hit('KeyW')) this.aim(this.sel - 1);
    if (input.hit('ArrowDown') || input.hit('KeyS')) this.aim(this.sel + 1);
    for (let k = 0; k < this.btns.length; k++) if (input.hit('Digit' + (k + 1))) { this.choose(k); return; }
    if (input.hit('Enter') || input.hit('Space') || input.hit('NumpadEnter')) this.choose(this.sel);
  }
}
