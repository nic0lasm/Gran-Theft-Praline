// Filmed and posted: when passers-by get their phones out round the player
// (a fight, a stunt, a crash, a body going in a boot, a killing in the
// street), one of them posts the clip on Pralinegram a little later. The
// phone's feed keeps them, with a frame grabbed when it was filmed, and the
// views climb. A crime filmed with his face showing makes him known for a
// few hours: people point at him, and a cop on foot who sees him close calls
// it in (masked, nobody knows who it was).

import { dist, rand } from '../util.js';

const HANDLES = ['@gone_du_7e', '@lyonnaise.69', '@titi_croixrousse', '@bouchon.life', '@mathis_lyon', '@sarah.presquile', '@le_vrai_guignol', '@kevin.vaise', '@ines_confluence', '@pentes_et_traboules', '@nono.part.dieu', '@lea.saone', '@yanis_69100', '@clem_bellecour'];

const TEXT = {
  fight: ['Baston en pleine rue à {p} 😳', 'Il a mis une droite à un mec devant tout le monde, {p}', 'Ça se tape à {p}, personne n’intervient…'],
  car: ['Le mec conduit comme dans un jeu vidéo 💀 {p}', 'Il a failli tous nous tuer, {p}', 'Rodéo urbain à {p}, la police fait quoi ?'],
  bike: ['Roue arrière de malade à {p} 🔥', 'Il roule sur une roue en plein {p}', 'Le show à {p} 😂'],
  scene: ['Ça vient de se passer à {p}…', 'Grosse scène à {p} 😱', 'Quelqu’un comprend ce qui se passe à {p} ?'],
  murder: ['Coups de feu à {p}, un homme à terre 😱 #Lyon', 'Il l’a abattu en pleine rue, {p}… je tremble', 'URGENT : tireur à {p}, évitez le secteur'],
  robbery: ['Braquage en direct à {p}', 'Il braque les gens à {p} en plein jour'],
  cop: ['Il s’en prend à la police à {p} 🚨', 'Policier attaqué à {p}, c’est chaud'],
  fish: ['Énorme prise sur le quai, {p} 😳🎣', 'Il vient de sortir un monstre du fleuve à {p}', 'Je savais même pas qu’il y avait des poissons comme ça à Lyon 😱 {p}'],
  jump: ['Il a pris le tremplin à fond à {p} 😱🚗', 'Saut de malade à {p}, il a volé sur 30 mètres', 'GTA dans la vraie vie à {p} 💀'],
  meet: ['Le rasso de ce soir à {p} 🔥🔥', 'Il a enfumé tout le monde à {p} 😮‍💨', 'Les donuts de ce mec à {p}, j’ai plus de poumons 💀', 'Rodéo à {p}, la BAC arrive dans 3… 2…'],
  river: ['Une voiture vient de plonger dans le fleuve à {p} 😱', 'Il a sauté le parapet en voiture, {p}… elle coule 💀', 'Dans le Rhône ou la Saône, je sais même plus, mais il y est 😂 {p}'],
};
const COMMENTS = {
  fight: ['Il est fou lui', 'Le KO 😂', 'Appelez la police svp'],
  car: ['Le permis à points il connaît pas', 'Un jour il va tuer quelqu’un', '🔥🔥'],
  bike: ['Trop fort', 'Il fait ça tous les jours ?', 'Casque obligatoire hein'],
  scene: ['On peut avoir le contexte ?', 'Lyon c’est plus ce que c’était', 'Je passais juste à côté !!'],
  murder: ['Quelle horreur', 'J’habite à côté, j’ai entendu', 'Partagez pour qu’on le retrouve'],
  robbery: ['Partagez pour qu’on le retrouve', 'Plainte déposée j’espère', 'Les gens filment au lieu d’aider…'],
  cop: ['Partagez au max', 'Il va prendre cher', 'Courage aux collègues'],
  fish: ['C’est un silure ?? 😱', 'Remets-le à l’eau stp', 'Je me baigne plus jamais dans le Rhône'],
  jump: ['Cascadeur ou fou ?', 'La suspension elle a pris cher 😂', 'Il recommence quand ? Je veux filmer'],
  meet: ['Les riverains vont adorer', 'C’est quoi la voiture ?? 😍', 'Prochain rasso c’est où ?', 'Mon oncle habite là, il dort plus depuis trois semaines'],
  river: ['Le permis bateau il l’a pas', 'Il est sorti ou pas ??', 'Mon cousin pompier dit qu’ils en sortent une par an 😳'],
};
// Crimes worth filming (a passer-by who sees one gets the phone out).
const CRIMES = { murder: 'murder', copkill: 'cop', cop: 'cop', robbery: 'robbery', mugging: 'robbery', hostage: 'robbery', carjack: 'robbery' };
const KNOWN = 300; // s: how long a crime video with his face makes him known

export class Viral {
  constructor(game) {
    this.game = game;
    this.posts = [];
    this.pending = [];
    this.unread = 0;
    this.lastT = -99;
    this.knownT = 0;
    this.scanT = 0;
    this.copT = 0;
    this.snapWant = null;
    this.thumbCanvas = null;
  }

  reset() {
    this.pending.length = 0;
    this.knownT = 0;
    this.snapWant = null;
  }

  // Phones out round (x, z) (peds.spectate took n). Only counts when the
  // player is in the shot.
  filmed(kind, x, z) {
    const g = this.game, pl = g.player;
    if (g.interior || pl.dead) return false;
    const px = pl.vehicle ? pl.vehicle.x : pl.x, pz = pl.vehicle ? pl.vehicle.z : pl.z;
    if (dist(px, pz, x, z) > 14) return false;
    const crime = kind === 'murder' || kind === 'robbery' || kind === 'cop';
    // (one clip per scene; a crime still gets its own after a stunt)
    if (g.time - this.lastT < (crime ? 8 : 30)) return false;
    this.lastT = g.time;
    if (!kind) kind = pl.vehicle ? (pl.vehicle.def.bike || pl.vehicle.def.cycle ? 'bike' : 'car') : 'scene';
    const rec = {
      kind, crime, masked: !!pl.h.maskOn, handle: rand.pick(HANDLES),
      place: g.world.zoneName(pl.x, pl.z) || 'Lyon', at: g.sky.label(),
      thumb: null, views: 0, viewsTo: Math.round(rand.range(800, 4000) * (crime ? 6 : kind === 'fight' ? 2.5 : 1)), likes: 0, t: 0,
    };
    rec.text = rand.pick(TEXT[kind] || TEXT.scene).replace('{p}', rec.place) + (rec.masked && crime ? ' (il était cagoulé)' : '');
    rec.comments = (COMMENTS[kind] || COMMENTS.scene).slice();
    this.snapWant = rec;
    this.pending.push({ at: g.time + rand.range(15, 35), rec });
    return true;
  }

  // A crime with a passer-by in sight: he films it (police.crime).
  crime(kind, x, z) {
    const k = CRIMES[kind];
    if (!k) return;
    const g = this.game;
    if (g.interior) return;
    let best = null, bd = 30;
    for (const p of g.peds.list) {
      if (p.dead || p.cop || p.inVehicle || p.persistent || p.brain || p.managed || p.rag || p.removed) continue;
      const d = dist(p.x, p.z, x, z);
      if (d < 5 || d > bd) continue;
      if (!g.grid.lineOfSight(p.x, p.z, x, z)) continue;
      best = p; bd = d;
    }
    if (!best) return;
    if (this.filmed(k, x, z) && !best.witnessCall && (bd > 10 || best.state !== 'flee')) {
      // (far enough to feel safe: the phone held up while the others run)
      best.releaseActivity();
      best.state = 'film'; best.filmAt = { x, z }; best.ring = null; best.timer = rand.range(6, 10);
    }
  }

  // After the frame is drawn (game loop): the clip's still, small.
  capture(canvas) {
    const rec = this.snapWant;
    this.snapWant = null;
    if (!rec || !canvas.width) return;
    const w = 192, h = Math.round((192 * canvas.height) / canvas.width);
    const c = this.thumbCanvas || (this.thumbCanvas = document.createElement('canvas'));
    c.width = w; c.height = h;
    try { c.getContext('2d').drawImage(canvas, 0, 0, w, h); rec.thumb = c.toDataURL('image/jpeg', 0.72); } catch (e) { rec.thumb = null; }
  }

  update(dt) {
    const g = this.game, pl = g.player;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const P = this.pending[i];
      if (g.time < P.at) continue;
      this.pending.splice(i, 1);
      this.publish(P.rec);
    }
    // Views climb fast, then level off.
    for (let i = 0; i < this.posts.length && i < 6; i++) {
      const r = this.posts[i];
      r.t += dt;
      r.views += (r.viewsTo - r.views) * Math.min(1, dt / 40);
      r.likes = Math.round(r.views * 0.06);
    }
    if (this.knownT <= g.time || pl.vehicle || pl.dead || g.interior || pl.h.maskOn) return;
    if ((this.scanT -= dt) > 0) return;
    this.scanT = 0.5;
    this.recognise();
  }

  publish(rec) {
    const g = this.game, pl = g.player;
    this.posts.unshift(rec);
    if (this.posts.length > 20) this.posts.pop();
    this.unread++;
    g.stats.viral = (g.stats.viral || 0) + 1;
    const phone = g.phone;
    if (phone && phone.notify) phone.notify(`Pralinegram · ${rec.handle}`, `${rec.text} — vous êtes dans la vidéo !`);
    if (rec.crime && !rec.masked) {
      this.knownT = g.time + KNOWN;
      if (g.police.wanted > 0 && g.police.faceless) { g.police.faceless = false; g.hud.toast('La vidéo circule : la police a votre visage.'); }
      else if (!this.knownToast) { this.knownToast = true; g.hud.toast('Votre visage tourne sur les réseaux : on peut vous reconnaître quelques heures. Une cagoule y remédie.'); }
    }
    void pl;
  }

  // Known from the video: a passer-by close and facing points him out, a
  // cop on foot who sees him close calls it in.
  recognise() {
    const g = this.game, pl = g.player;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || p.rag || p.removed || p.brain || p.managed) continue;
      const dx = pl.x - p.x, dz = pl.z - p.z;
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
      const d = Math.hypot(dx, dz);
      if (d > (p.cop ? 9 : 6) || d < 0.6) continue;
      if ((Math.sin(p.heading) * dx + Math.cos(p.heading) * dz) / d < 0.4) continue;
      if (!g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) continue;
      if (p.cop) {
        if (g.police.wanted > 0 || this.copT > g.time) continue;
        this.copT = g.time + 8;
        if (g.speech) g.speech.say(p, 'copViral', { force: true });
        g.police.setWanted(1, pl.x, pl.z);
        return;
      }
      if (p.viralSaw || !CALMISH.has(p.state)) continue;
      p.viralSaw = true;
      if (g.speech) g.speech.say(p, 'viralSeen', { cd: 4 });
      if (p.state !== 'sit' && rand() < 0.5) {
        p.releaseActivity();
        p.state = 'film'; p.filmAt = pl; p.ring = null; p.timer = rand.range(4, 8);
      }
      return;
    }
  }
}

const CALMISH = new Set(['wander', 'idle', 'watch', 'chat', 'phone', 'smoke', 'sit', 'window', 'toCross', 'waitCross']);
