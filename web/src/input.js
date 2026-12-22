// Keyboard (movement by the place of the keys, WASD on QWERTY = ZQSD on
// AZERTY; the other letters by what is written on them), mouse or trackpad
// with pointer lock, and a standard gamepad.

// Keys read by where they sit (the movement block and what lies around it):
// ZQSD on a French keyboard, WASD on an American one. Every other letter is
// read by what is written on it: the M of a French keyboard is not where
// the American one is (e.code says Semicolon there, and KeyM for the comma).
const BY_PLACE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyZ']);
const BY_LETTER = new Set([...'EFRTYPGHJKLXCVBNUM']);
// Keys the page would take for itself (Tab moves the focus to the next
// button, held down it ends up in the browser's bar; Space and the arrows
// scroll, the quote and the slash search).
const OURS = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Quote', 'Slash', 'AltLeft']);
const MAC = /Mac/.test(navigator.platform || navigator.userAgent || '');

export class Input {
  constructor(el) {
    this.el = el;
    this.down = new Set();
    this.pressed = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.buttons = 0;
    this.clicked = 0;
    this.wheel = 0;
    this.locked = false;
    this.wantLock = false;
    this.pad = null;
    this.padPrev = [];
    this.sensitivity = 1;
    this.invertY = false;
    this.aimToggle = false; // right click once to aim, once more to stop (a trackpad cannot hold it and move)
    this.aimOn = false;
    this.block = false; // phone camera in hand: no aiming or shooting
    this.menu = () => false; // a menu of the page is up: its keys are its own
    this.phys = new Map(); // physical key held → the key it stands for
    this.onLetters = []; // (told once the letters are known)
    this.letters = new Map(); // physical key → the letter on it
    try { navigator.keyboard?.getLayoutMap?.().then((m) => { for (const [k, v] of m) this.letters.set(k, v.toUpperCase()); for (const f of this.onLetters) f(); }).catch(() => {}); } catch (e) { /* not supported */ }
    addEventListener('keydown', (e) => {
      // (every repeat too: only the first one held back left the others to
      // the browser, and Tab held for the weapons walked off to its bar)
      if (OURS.has(e.code) && !this.menu()) e.preventDefault();
      if (e.metaKey && e.code !== 'MetaLeft' && e.code !== 'MetaRight') return; // (Cmd + a key: the browser's)
      const code = this.codeOf(e);
      if (e.repeat) {
        // (held all along, but lost with the focus or behind Cmd: held again)
        if (!this.down.has(code) && !this.menu()) { this.phys.set(e.code, code); this.down.add(code); }
        return;
      }
      this.phys.set(e.code, code);
      this.down.add(code);
      this.pressed.add(code);
    });
    addEventListener('keyup', (e) => {
      this.down.delete(this.phys.get(e.code) || e.code);
      this.down.delete(e.code);
      this.phys.delete(e.code);
      // (a Mac never says that a key was let go while Cmd was held)
      if (e.code === 'MetaLeft' || e.code === 'MetaRight') this.release(true);
    });
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
    el.addEventListener('mousedown', (e) => {
      // (the click that takes the mouse back is not a shot)
      if (this.wantLock && !this.locked && !this.noLock) { this.lock(); return; }
      // (Ctrl + click is a Mac's right click)
      const b = MAC && e.button === 0 && e.ctrlKey ? 2 : e.button;
      if (b === 2 && e.button === 0) this.ctrlClick = true;
      this.buttons |= 1 << b;
      this.clicked |= 1 << b;
      if (b === 2) this.aimOn = !this.aimOn;
    });
    addEventListener('mouseup', (e) => {
      this.buttons &= ~(1 << e.button);
      if (e.button === 0 && this.ctrlClick) { this.ctrlClick = false; this.buttons &= ~4; }
    });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // (Chrome now and then reports one huge jump of a locked mouse)
      if (Math.abs(e.movementX) > 350 || Math.abs(e.movementY) > 350) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    addEventListener('wheel', (e) => {
      // (in play neither a scroll nor a pinch moves the page; a menu scrolls)
      if (this.locked || this.wantLock) e.preventDefault();
      this.wheel += this.notch(e);
    }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (this.locked) this.lockTry = 0; else { this.buttons = 0; this.aimOn = false; }
    });
  }

  // Everything let go. (Cmd released: what is still held says so again.)
  release(keysOnly = false) {
    this.down.clear(); this.phys.clear();
    if (!keysOnly) { this.buttons = 0; this.aimOn = false; }
  }

  // The key an event stands for.
  codeOf(e) {
    const c = e.code || '';
    if (BY_PLACE.has(c) || !(c === 'Semicolon' || c === 'Comma' || c === 'Quote' || c.startsWith('Key'))) return c;
    let l = e.key && e.key.length === 1 ? e.key.toUpperCase() : '';
    if (e.altKey || !l) l = this.letters.get(c) || (c.startsWith('Key') ? c[3] : ''); // (Alt writes other signs)
    if (BY_LETTER.has(l)) return 'Key' + l;
    return BY_LETTER.has(c[3]) && c.startsWith('Key') ? 'Phys' + c : c;
  }

  // What is written on a key, for the prompts ('KeyQ' → A on a French one).
  label(code) {
    if (!code.startsWith('Key')) return code;
    const l = this.letters.get(code);
    return BY_PLACE.has(code) ? l || { KeyW: 'Z', KeyA: 'Q', KeyQ: 'A', KeyZ: 'W' }[code] || code[3] : code[3];
  }

  // One step of the wheel at a time. A mouse sends one event a notch; a
  // trackpad sends dozens for one stroke, then dozens more as it glides to
  // a stop: the stroke counts for one, a long one for a few.
  notch(e) {
    const d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1), now = e.timeStamp;
    if (!d || e.ctrlKey) return 0;
    const W = this.wh || (this.wh = { at: -1e9, step: -1e9, acc: 0, peak: 0, dir: 0 });
    const dir = Math.sign(d), a = Math.abs(d);
    const fresh = now - W.at > 180 || (dir !== W.dir && now - W.step > 90);
    W.at = now;
    if (fresh) { W.acc = 0; W.peak = a; W.dir = dir; W.step = now; return dir; }
    if (dir !== W.dir) return 0;
    W.peak = Math.max(W.peak, a);
    W.acc += a;
    // (a notched wheel turned fast: whole notches, 100 or 120 each)
    if (a >= 100 && a === W.peak && now - W.step > 45) { W.step = now; W.acc = 0; return dir; }
    if (W.acc > 260 && a > W.peak * 0.45 && now - W.step > 240) { W.step = now; W.acc = 0; return dir; }
    return 0;
  }

  lock() {
    this.wantLock = true;
    if (this.locked || !this.el.requestPointerLock) return;
    // (after Escape the browser refuses for a second or so: asked again)
    const again = () => {
      if (!this.wantLock || this.locked) return;
      this.lockTry = (this.lockTry || 0) + 1;
      if (this.lockTry > 6) { this.lockTry = 0; return; }
      clearTimeout(this.lockT);
      this.lockT = setTimeout(() => { if (this.wantLock && !this.locked) this.lock(); }, 350);
    };
    try { const p = this.el.requestPointerLock(); if (p && p.catch) p.catch(again); } catch (e) { this.noLock = true; }
  }
  unlock() { this.wantLock = false; clearTimeout(this.lockT); if (document.exitPointerLock) document.exitPointerLock(); }

  key(code) { return this.down.has(code); }
  hit(code) { return this.pressed.has(code); }
  // A press used up by whoever acts on it: one press, one action, even
  // where two things answer to the same key.
  take(code) { return this.pressed.delete(code); }

  pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.pad = null;
    for (const p of pads) if (p && p.connected) { this.pad = p; break; }
    if (!this.pad) return;
    const b = this.pad.buttons.map((x) => x.pressed);
    const map = { 0: 'Space', 1: 'KeyF', 2: 'KeyE', 3: 'KeyF', 9: 'Escape', 4: 'KeyQwheel', 5: 'KeyEwheel', 8: 'KeyM', 10: 'ShiftLeft', 11: 'KeyX' };
    for (const [i, code] of Object.entries(map)) {
      if (b[i] && !this.padPrev[i]) this.pressed.add(code);
      if (b[i]) this.down.add('pad:' + code); else this.down.delete('pad:' + code);
    }
    // D-pad: up takes the phone out, the arrows move around in it.
    for (const [i, code] of [[12, 'PadUp'], [13, 'ArrowDown'], [14, 'ArrowLeft'], [15, 'ArrowRight'], [1, 'PadBack']]) if (b[i] && !this.padPrev[i]) this.pressed.add(code);
    if (b[4] && !this.padPrev[4]) this.wheel -= 1;
    if (b[5] && !this.padPrev[5]) this.wheel += 1;
    this.padPrev = b;
  }

  // Movement axes (-1..1).
  axis() {
    let x = 0, y = 0;
    if (this.key('KeyW') || this.key('ArrowUp')) y += 1;
    if (this.key('KeyS') || this.key('ArrowDown')) y -= 1;
    if (this.key('KeyA') || this.key('ArrowLeft')) x -= 1;
    if (this.key('KeyD') || this.key('ArrowRight')) x += 1;
    if (this.pad) {
      const ax = this.pad.axes;
      if (Math.abs(ax[0]) > 0.15) x += ax[0];
      if (Math.abs(ax[1]) > 0.15) y -= ax[1];
    }
    return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  }
  look() {
    let dx = this.mouseDX * 0.0024 * this.sensitivity, dy = this.mouseDY * 0.0024 * this.sensitivity * (this.invertY ? -1 : 1);
    if (this.pad) {
      const ax = this.pad.axes;
      if (Math.abs(ax[2]) > 0.15) dx += ax[2] * 0.05;
      if (Math.abs(ax[3]) > 0.15) dy += ax[3] * 0.04;
    }
    return { dx, dy };
  }
  // Car controls.
  throttle() {
    let t = 0;
    if (this.key('KeyW') || this.key('ArrowUp')) t += 1;
    if (this.key('KeyS') || this.key('ArrowDown')) t -= 1;
    if (this.pad) t += (this.pad.buttons[7]?.value || 0) - (this.pad.buttons[6]?.value || 0);
    return Math.max(-1, Math.min(1, t));
  }
  steer() {
    let s = 0;
    if (this.key('KeyA') || this.key('ArrowLeft')) s += 1;
    if (this.key('KeyD') || this.key('ArrowRight')) s -= 1;
    if (this.pad && Math.abs(this.pad.axes[0]) > 0.12) s -= this.pad.axes[0];
    return Math.max(-1, Math.min(1, s));
  }
  aiming() { if (this.block || this.wheelOpen) return false; return (this.aimToggle ? this.aimOn : (this.buttons & 4) !== 0) || (this.pad && this.pad.buttons[6]?.pressed && !this.inCar); }
  // (a click shorter than a frame still counts)
  firing() { if (this.block || this.wheelOpen) return false; return ((this.buttons | this.clicked) & 1) !== 0 || (this.pad && this.pad.buttons[7]?.pressed && !this.inCar); }
  sprint() { return this.key('ShiftLeft') || this.key('ShiftRight') || this.key('pad:ShiftLeft'); }

  endFrame() {
    this.pressed.clear();
    this.mouseDX = this.mouseDY = 0;
    this.clicked = 0;
    this.wheel = 0;
  }
}
