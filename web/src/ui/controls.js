// The commands page (title and pause): by situation, one line a key, the
// letters of the player's own keyboard. And the player's settings, kept
// from one visit to the next.

const div = (cls, text) => { const d = document.createElement('div'); if (cls) d.className = cls; if (text != null) d.textContent = text; return d; };

// Keys: a code (KeyQ: the letter written there), or a word as it is.
const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD'], LR = ['KeyA', 'KeyD'];
const PAGES = [
  ['L’essentiel', [
    [[MOVE], 'marcher, conduire'],
    [['Souris'], 'regarder autour de soi'],
    [['Maj'], 'courir'],
    [['Espace'], 'sauter ; en voiture : frein à main'],
    [['F'], 'monter dans un véhicule, en descendre'],
    [['E'], 'agir : entrer, parler, ramasser'],
    [['Clic droit'], 'viser'],
    [['Clic gauche'], 'tirer, frapper'],
    [['Tab'], 'maintenu : choisir une arme'],
    [['M'], 'carte'],
    [['T'], 'téléphone'],
    [['Échap'], 'pause'],
  ], 'En bas à droite de l’écran, le jeu affiche la touche utile là où vous êtes.'],
  ['À pied', [
    [['Maj'], 'courir'],
    [['C'], 'maintenu : marcher sans bruit'],
    [['Espace'], 'sauter ; en courant : franchir un banc, un capot'],
    [['X'], 'se coucher, se relever ; maintenu quand la police vous cherche : se rendre'],
    [['KeyQ'], 'se mettre à couvert'],
    [['F'], 'voler un véhicule, prendre un Vélo’v, le tram'],
    [['E'], 'maintenu sur un corps : le traîner'],
    [['H'], 'héler un taxi'],
    [['B'], 'saluer un passant'],
    [['G'], 'le provoquer, le bousculer ; prendre ou poser un objet'],
    [['V'], 'vue subjective'],
  ]],
  ['Combat', [
    [['Clic droit'], 'viser ; à mains nues : se protéger'],
    [['Clic gauche'], 'tirer, frapper, lancer'],
    [['Tab'], 'maintenu : roue des armes, au ralenti'],
    [['1', '9'], 'prendre une arme (son numéro dans la roue)'],
    [['Molette'], 'arme suivante, arme précédente'],
    [['R'], 'recharger'],
    [['KeyQ'], 'à couvert ; tirer sans viser : à l’aveugle'],
    [['Espace'], 'en visant : roulade'],
    [['KeyZ'], 'changer d’épaule'],
    [['F'], 'en visant de près : prendre en otage'],
    [['G'], 'arracher son arme à un homme ; plastic : mise à feu'],
    [['L'], 'lampe de l’arme'],
  ]],
  ['Voiture', [
    [['KeyW'], 'accélérer'],
    [['KeyS'], 'freiner, puis reculer'],
    [LR, 'tourner'],
    [['Espace'], 'frein à main'],
    [['F'], 'descendre ; en roulant : sauter'],
    [['C'], 'maintenu : regarder derrière'],
    [['Clic droit'], 'viser par la fenêtre'],
    [['H'], 'klaxon, sirène'],
    [['N'], 'radio'],
    [['V'], 'vue du conducteur'],
    [['J'], 'Jo prend le volant (à l’arrêt)'],
  ], 'Burnout : accélérer et frein à main ensemble, à l’arrêt. Fourgon des pompiers : clic gauche pour la lance, E à l’arrêt près d’une bouche d’incendie.'],
  ['Deux-roues', [
    [['KeyW'], 'accélérer, pédaler'],
    [['KeyS'], 'freiner'],
    [LR, 'pencher, tourner'],
    [['Maj'], 'à moto, en accélérant : roue arrière'],
    [['Espace'], 'frein arrière ; en skate : ollie'],
    [['H'], 'klaxon, sonnette'],
    [['F'], 'descendre'],
  ]],
  ['Eau et air', [
    [['KeyW', 'KeyS'], 'bateau : avancer, reculer ; hélicoptère : piquer, cabrer'],
    [LR, 'tourner'],
    [['Espace'], 'hélicoptère : monter ; depuis un quai : plonger'],
    [['Maj'], 'hélicoptère : descendre ; à la nage : aller plus vite'],
    [['F'], 'monter, descendre ; en vol : sauter en parachute'],
    [['Espace'], 'en chute : ouvrir le parachute ; sous la voile, maintenu : se poser en douceur'],
    [['E'], 'au bord d’un quai, avec une canne : pêcher'],
  ]],
  ['En ville', [
    [['T'], 'téléphone : appels, GPS, photos, petits boulots'],
    [['M'], 'carte ; un clic y pose une destination'],
    [['K'], 'mettre ou ôter la cagoule'],
    [['Y'], 'crocheter une porte ; proposer sa « protection » à un commerçant'],
    [['J'], 'Jo : attendre ici ou suivre'],
    [['U'], 'jouer Jo, revenir à Nicolito'],
    [['P'], 'pause'],
  ], 'La partie se sauvegarde toute seule toutes les deux minutes, et à la planque (marqueur vert sur la carte).'],
];

const label = (input, k) => (k.startsWith('Key') ? input.label(k) : k);

export function mountControls(box, input) {
  let page = 0;
  const tabs = div('tabs'), list = div('keys'), note = div('note');
  const draw = () => {
    [...tabs.children].forEach((b, i) => { b.classList.toggle('on', i === page); b.setAttribute('aria-selected', i === page); });
    const [, rows, hint] = PAGES[page];
    list.replaceChildren(...rows.map(([keys, text]) => {
      const r = div('k'), c = div('caps');
      for (const k of keys) {
        // (the four of the movement block on one cap)
        const cap = document.createElement('kbd');
        cap.textContent = Array.isArray(k) ? k.map((q) => label(input, q)).join(' ') : label(input, k);
        c.append(cap);
        if (k === '1') c.append(document.createTextNode('à'));
      }
      r.append(c, div('what', text));
      return r;
    }));
    note.textContent = hint || '';
    note.style.display = hint ? 'block' : 'none';
  };
  tabs.setAttribute('role', 'tablist');
  PAGES.forEach(([name], i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = name; b.setAttribute('role', 'tab');
    b.onclick = () => { page = i; draw(); };
    tabs.append(b);
  });
  box.replaceChildren(tabs, list, note);
  draw();
  input.onLetters.push(draw);
}

// ---- First times --------------------------------------------------------------
// The keys of the moment, said once: the first car, the first gun in hand...
const SEEN = 'gran-theft-praline-vu';
let seen = null;
export function firstTime(g, id, keys, text) {
  if (!seen) { try { seen = new Set(JSON.parse(localStorage.getItem(SEEN) || '[]')); } catch (e) { seen = new Set(); } }
  if (seen.has(id)) return;
  seen.add(id);
  try { localStorage.setItem(SEEN, JSON.stringify([...seen])); } catch (e) { /* private window */ }
  g.hud.toast(text.replace(/\{(\d)\}/g, (m, i) => g.input.label(keys[i])));
}

// ---- Settings ---------------------------------------------------------------
const KEY = 'gran-theft-praline-options';
export const options = { vol: 60, music: 70, sens: 50, aimToggle: false, invertY: false };
try { Object.assign(options, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* none */ }
export function setOption(k, v) {
  options[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(options)); } catch (e) { /* private window */ }
}
