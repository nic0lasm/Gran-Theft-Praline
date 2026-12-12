// Long sounds that stream instead of sitting decoded in memory: ambience
// beds (looped with a crossfade between two players, no gap) and music
// tracks. Each plays through an <audio> element wired into the mix by a
// MediaElementAudioSourceNode; an element is only created and playing while
// its level is above zero.

import { arand } from './arand.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function makeEl(url) {
  const el = new window.Audio();
  el.preload = 'auto';
  el.src = url;
  el.crossOrigin = 'anonymous';
  return el;
}

// A looping bed: level() sets where it should be (0..1), update() runs the
// crossfades and pauses it once it has been silent for a while.
export class Bed {
  constructor(audio, url, out, o = {}) {
    this.audio = audio; this.url = url; this.out = out;
    this.gain = o.gain ?? 1; // (loudness of this recording)
    this.xfade = o.xfade ?? 3;
    this.target = 0; this.cur = 0; this.silentT = 0;
    this.players = null;
    this.rate = o.rate ?? 1;
  }

  level(v) { this.target = clamp(v, 0, 1.5); }

  ensure() {
    if (this.players) return;
    const c = this.audio.ctx;
    this.g = c.createGain(); this.g.gain.value = 0;
    this.g.connect(this.out);
    this.players = [0, 1].map(() => {
      const el = makeEl(this.url);
      const node = c.createMediaElementSource(el);
      const g = c.createGain(); g.gain.value = 0;
      node.connect(g).connect(this.g);
      el.playbackRate = this.rate;
      return { el, g, on: false };
    });
    this.a = 0;
    const p = this.players[0];
    // (start somewhere in the recording, not always at its beginning)
    const start = () => { if (p.el.duration) p.el.currentTime = arand() * Math.max(0, p.el.duration - this.xfade * 3); };
    p.el.addEventListener('loadedmetadata', start, { once: true });
    p.on = true; p.g.gain.value = 1;
    p.el.play().catch(() => {});
  }

  update(dt) {
    if (!this.audio.ctx) return;
    const want = this.target * this.gain;
    if (want < 0.002 && !this.players) return;
    this.ensure();
    const t = this.audio.ctx.currentTime;
    // Level: smooth, quicker up than down.
    this.cur += (want - this.cur) * Math.min(1, dt * (want > this.cur ? 2.5 : 1.2));
    this.g.gain.setTargetAtTime(this.cur, t, 0.1);
    if (this.cur < 0.002) {
      if ((this.silentT += dt) > 4) this.pause();
      return;
    }
    this.silentT = 0;
    const A = this.players[this.a], B = this.players[1 - this.a];
    if (A.el.paused && !A.el.ended) A.el.play().catch(() => {});
    const d = A.el.duration;
    if (d && A.el.currentTime > d - this.xfade && !B.on) {
      // Crossfade into the other player from the top.
      B.on = true; B.el.currentTime = 0; B.el.play().catch(() => {});
      B.g.gain.cancelScheduledValues(t); B.g.gain.setValueAtTime(0, t); B.g.gain.linearRampToValueAtTime(1, t + this.xfade);
      A.g.gain.cancelScheduledValues(t); A.g.gain.setValueAtTime(1, t); A.g.gain.linearRampToValueAtTime(0, t + this.xfade);
      this.a = 1 - this.a;
      setTimeout(() => { A.el.pause(); A.on = false; }, this.xfade * 1000 + 200);
    }
  }

  pause() {
    if (!this.players) return;
    for (const p of this.players) p.el.pause();
    this.silentT = 0;
  }
}

// One music track at a time through a gain (radio, score, title). play()
// starts a url at an offset (seconds) with a fade; stop() fades out.
export class Track {
  constructor(audio, out) {
    this.audio = audio; this.out = out;
    this.el = null; this.node = null; this.g = null;
    this.vol = 1;
  }

  play(url, offset = 0, fade = 1.2, onEnd = null) {
    const c = this.audio.ctx;
    if (!c) return;
    this.stop(fade * 0.6);
    const el = makeEl(url);
    const node = c.createMediaElementSource(el);
    const g = c.createGain(); g.gain.value = 0;
    node.connect(g).connect(this.out);
    const t = c.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(this.vol, t + fade);
    const go = () => { try { if (offset > 0 && el.duration) el.currentTime = Math.min(offset, el.duration - 1); } catch (e) { /* not seekable yet */ } el.play().catch(() => {}); };
    if (offset > 0) el.addEventListener('loadedmetadata', go, { once: true }); else go();
    if (onEnd) el.addEventListener('ended', () => { if (this.el === el) onEnd(); }, { once: true });
    this.el = el; this.node = node; this.g = g; this.url = url;
  }

  setVolume(v, t = 0.3) {
    this.vol = v;
    if (this.g) this.g.gain.setTargetAtTime(v, this.audio.ctx.currentTime, t);
  }

  stop(fade = 0.8) {
    if (!this.el) return;
    const el = this.el, g = this.g, node = this.node, c = this.audio.ctx, t = c.currentTime;
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => { el.pause(); el.removeAttribute('src'); el.load(); try { node.disconnect(); g.disconnect(); } catch (e) { /* gone */ } }, fade * 1000 + 100);
    this.el = null; this.node = null; this.g = null; this.url = null;
  }

  get playing() { return !!this.el && !this.el.paused; }
}
