// The graphics card letting go of the page (webglcontextlost): out of
// memory, a driver restarted, a laptop short of room for its other windows.
// The browser gives the page a new context, but an empty one: textures,
// shapes and shadows are gone, and the copies the page held of most of them
// were let go once sent (render/release.js), so the city came back black
// and torn, for good. Here the game is put aside as it stands (money,
// weapons, mission, place in the street), the page loads itself again, and
// the title offers to go on from there.

const KEY = 'gran-theft-praline-reprise';
const KEEP = 15 * 60e3; // ms a game put aside is offered for
const AGAIN = 5 * 60e3, TIMES = 2; // (more losses than this in that time: no reload on its own)

const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || null; } catch (e) { return null; } };
const write = (v) => { try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY); } catch (e) { /* private mode */ } };

// The game put aside by a loss, to go on from (null: none).
export function asideGame() {
  const v = read();
  return v && v.game && Date.now() - v.at < KEEP ? v.game : null;
}
// (taken up, or a new one started)
export function dropAside() {
  const v = read();
  if (v) write({ ...v, game: null });
}

export function watchContext(game, reload = () => location.reload()) {
  const canvas = game.renderer.domElement;
  let gone = false;
  canvas.addEventListener('webglcontextlost', () => {
    if (gone) return;
    gone = true;
    game.renderer.setAnimationLoop(null);
    const now = Date.now(), was = read(), losses = ((was && was.losses) || []).filter((t) => now - t < AGAIN);
    losses.push(now);
    let aside = was && now - was.at < KEEP ? was.game : null; // (lost again on the title screen: still the same one)
    if (game.state === 'play') { try { aside = game.aside(); } catch (e) { game.logError(e); } }
    write({ at: now, losses, game: aside });
    if (game.state === 'play') game.setPaused(true, 'lost'); // (silent, without its menu)
    if (document.exitPointerLock) document.exitPointerLock();
    const o = document.createElement('div');
    o.className = 'overlay'; o.id = 'lost'; o.style.cssText = 'display: flex; z-index: 40; background: #0b0d12e6; padding: 0 12vw; text-align: center; gap: 18px;';
    const say = document.createElement('p');
    say.textContent = aside ? 'La carte graphique a lâché le jeu. La ville se recharge, votre partie vous attend où vous en étiez.' : 'La carte graphique a lâché le jeu. La ville se recharge.';
    o.append(say);
    document.body.append(o);
    if (losses.length <= TIMES) { setTimeout(reload, 1500); return; }
    say.textContent = 'La carte graphique lâche le jeu à répétition. Fermez quelques onglets ou applications, puis rechargez : votre partie est gardée.';
    const b = document.createElement('button');
    b.className = 'btn'; b.textContent = 'Recharger'; b.onclick = reload;
    o.append(b);
  });
}
