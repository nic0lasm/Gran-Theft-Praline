// The game's own music (Kevin MacLeod, CC BY 4.0, see assets/audio):
// the title theme behind the menu, a pursuit track when the police are
// after the player (two stars or more), low tension under a mission. It
// gives way to the car radio when that is on, and to the pause menu.

import MUSIC from './music.json';
import { Track } from './stream.js';
import { musicUrl } from '../systems/radio.js';
import { arand } from './arand.js';

const T = Object.fromEntries(MUSIC.score.tracks.map((t) => [t.title, t]));
const TITLE = 'Deadly Roulette';
const CHASE = ['Hot Pursuit', 'Outfoxing the Fox', 'Jet Fueled Vixen', 'Miami Nights - Extended Theme'];
const TENSION = ['I Can Feel it Coming', 'Mystery Sax'];

export class Score {
  constructor(game) {
    this.game = game;
    this.mode = null; // 'title' | 'chase' | 'tension' | null
    this.calmT = 0;
    this.chaseI = Math.floor(arand() * CHASE.length);
    this.tensionI = 0;
  }

  get audio() { return this.game.audio; }

  ensure() {
    if (this.track) return true;
    if (!this.audio.ctx) return false;
    this.track = new Track(this.audio, this.audio.musicBus);
    return true;
  }

  start(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    if (!this.ensure()) return;
    if (!mode) { this.track.stop(mode === null ? 4 : 1.5); return; }
    const title = mode === 'title' ? TITLE : mode === 'chase' ? CHASE[this.chaseI++ % CHASE.length] : TENSION[this.tensionI++ % TENSION.length];
    const tr = T[title], url = tr && musicUrl(tr.file);
    if (!url) return;
    this.track.vol = mode === 'tension' ? 0.45 : mode === 'title' ? 0.85 : 0.75;
    // (a chase drops in a little way into its track, where it already runs)
    const offset = mode === 'chase' ? 6 + arand() * 20 : 0;
    this.track.play(url, offset, mode === 'chase' ? 1.5 : 2.5, () => { const m = this.mode; this.mode = null; this.start(m); });
  }

  update(dt) {
    const g = this.game;
    if (!this.audio.ctx) return;
    if (g.state === 'title') { this.start('title'); return; }
    if (g.state !== 'play') return;
    if (g.paused) { if (this.track) this.track.setVolume(0.15); return; }
    if (this.track && this.mode) this.track.setVolume(this.mode === 'tension' ? 0.45 : 0.75, 1);
    const pl = g.player, radioOn = g.radio && g.radio.station >= 0;
    const wanted = (g.police && g.police.wanted) || 0;
    let want = null;
    if (!radioOn && !g.interior) {
      if (wanted >= 2) want = 'chase';
      else if (g.missions && g.missions.active && !pl.dead) want = 'tension';
    }
    // (the chase lingers a few seconds after the stars go)
    if (this.mode === 'chase' && want !== 'chase') {
      if ((this.calmT += dt) < 8) want = 'chase';
    } else this.calmT = 0;
    if (want !== this.mode) this.start(want);
  }
}
