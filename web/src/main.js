import './style.css';
// (first: it patches three's shader chunks before any material is built)
import './world/relief.js';
// (and before any material: every material's light kept finite, see there)
import './render/hdrGuard.js';
// (before any object is made: it puts an accessor on three's Object3D)
import './render/shadowDepth.js';
import * as THREE from 'three';
import { Game } from './game.js';
import { installMatrixUpdate } from './render/matrices.js';
import { LoadProgress } from './ui/loadProgress.js';
import { asideGame, dropAside, watchContext } from './ui/recover.js';
import { preload as preloadSounds } from './audio/bank.js';
import { mountControls, options, setOption } from './ui/controls.js';

installMatrixUpdate();

const progress = new LoadProgress();
// (the short sounds fetched and decoded while the city loads)
preloadSounds();
const game = new Game(document.getElementById('app'));
watchContext(game);
window.__gtp = game; // handy for debugging from the console
window.__THREE = THREE; // (and for the tests: objects of the game's own three)
game.fastMatrices = installMatrixUpdate; // (on/off, for comparisons)

// Sound needs a first click or key press: on the title screen it starts
// the audio and its theme (audio/score.js).
const wake = () => { game.audio.start(); removeEventListener('pointerdown', wake); removeEventListener('keydown', wake); };
addEventListener('pointerdown', wake);
addEventListener('keydown', wake);

game.init(progress).then(() => {
  window.__loadTimes = progress.finish(); // (ms by step, for the curious)
  document.getElementById('loading').style.display = 'none';
  const title = document.getElementById('title');
  title.style.display = 'flex';
  const cont = document.getElementById('btn-continue');
  // (a game put aside when the graphics card let go: ui/recover.js)
  const aside = asideGame();
  cont.style.display = aside || game.hasSave() ? 'block' : 'none';
  if (aside) cont.textContent = 'Reprendre la partie';
  const start = (load) => {
    dropAside();
    title.style.display = 'none';
    document.getElementById('hud').style.display = 'block';
    game.newGame(load);
  };
  document.getElementById('btn-new').onclick = () => start(false);
  cont.onclick = () => start(aside || true);
  document.getElementById('btn-resume').onclick = () => game.setPaused(false);
  document.getElementById('btn-save').onclick = () => {
    if (game.calm()) { game.persist(); game.hud.toast('Partie sauvegardée.'); }
    else game.hud.toast('Pas maintenant : finissez la mission ou semez la police.');
    game.setPaused(false);
  };
  addEventListener('pagehide', () => game.autosave());
  document.addEventListener('visibilitychange', () => { if (document.hidden) game.autosave(); });
  for (const box of document.querySelectorAll('.controls')) mountControls(box, game.input);
  // The settings, as he left them last time.
  const bind = (id, k, apply, read = (n) => +n.value) => {
    const n = document.getElementById(id);
    if (typeof options[k] === 'boolean') n.value = n.id === 'aim-mode' ? (options[k] ? 'toggle' : 'hold') : options[k] ? '1' : '0';
    else n.value = options[k];
    apply(options[k]);
    n.addEventListener('input', () => { setOption(k, read(n)); apply(options[k]); });
  };
  bind('vol', 'vol', (v) => game.audio.setVolume(v / 100));
  bind('vol-music', 'music', (v) => game.audio.setMusicVolume(v / 100));
  bind('sens', 'sens', (v) => { game.input.sensitivity = v / 50; });
  bind('aim-mode', 'aimToggle', (v) => { game.input.aimToggle = v; game.input.aimOn = false; }, (n) => n.value === 'toggle');
  bind('invert', 'invertY', (v) => { game.input.invertY = v; }, (n) => n.value === '1');
  const quality = document.getElementById('quality');
  quality.value = game.gfx.mode;
  quality.onchange = () => game.gfx.setQuality(quality.value);
  const weather = document.getElementById('weather');
  weather.value = game.weather.mode;
  weather.onchange = () => game.weather.setMode(weather.value);
  window.__ready = true;
}).catch((e) => {
  progress.fail('Erreur de chargement : ' + e.message);
  console.error(e);
});
