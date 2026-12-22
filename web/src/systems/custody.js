// Garde à vue: what follows an arrest, played instead of a cut to the
// street. The patrol car (arrest.js) or the fade of a plain arrest leads
// to the commissariat's back room:
//  - the photos and the prints at the height chart (de face, de profil),
//    his face on file for the city's cameras (cctv.js);
//  - the cell, his rights read out: one call to someone close (Jo, Lulu,
//    or his mother), a doctor, a lawyer (the one on duty, free, or Maître
//    Berthier, who is not);
//  - fetched for the hearing, a guard who opens the barred door: a shove
//    timed right and he is loose in the station (his guns are in the
//    evidence locker), timed wrong and it goes in the file;
//  - the hearing with Inspectrice Morel: the file read out (stars he got,
//    what was reported, his face on the cameras, the videos of him, the
//    guns he had, his record), and what he says: nothing, denial, an alibi
//    from Jo, an envelope, or the Baron's name (out at once, and the Baron
//    hears of it through his friends in the police: his men come for him);
//  - the end: let go (the hours spent there pass, a fine perhaps), or sent
//    before the judge the same day: the prisoner van to the tribunal
//    judiciaire, rue Servient, over the pont Lafayette. If his call set it
//    up, Jo or Lulu's men stop the van on the way and get him out of the
//    back; else the court: suspended or not, a fine, days lost, and he walks
//    out by the pont Lafayette.
// The file (crimes since the last case, the record) is kept in the save.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { Driver } from './traffic.js';
import { Vehicle } from '../entities/vehicle.js';
import { COP_OUTFIT, randomOutfit } from '../entities/humanoid.js';
import { WEAPONS, LETHAL } from './weapons.js';
import { T } from '../world/grid.js';
import { makeRng, dist, dampAngle, clamp, formatMoney } from '../util.js';

// (its own dice: the shared ones are the bench's script)
const rnd = makeRng(0x6a7d0e);
const pick = (a) => a[Math.floor(rnd() * a.length)];

// Weight of each kind of crime on the file (police.crime kinds).
const WEIGHT = {
  murder: 18, copkill: 30, cop: 8, assault: 3, mugging: 8, carjack: 6, shot: 2, vandalism: 2, outrage: 2,
  hostage: 15, kidnap: 15, explosive: 12, evasion: 14, robbery: 8, rodeo: 4,
};
const NAMES = {
  murder: 'homicide', copkill: 'policier abattu', cop: 'violences sur agent', assault: 'agression', mugging: 'vol à main armée',
  carjack: 'vol de véhicule avec violence', shot: 'coups de feu', vandalism: 'dégradations', outrage: 'outrage', hostage: 'prise d’otage',
  kidnap: 'enlèvement', explosive: 'usage d’explosifs', evasion: 'évasion', robbery: 'vol', rodeo: 'rodéo urbain',
};
const STARS = [0, 8, 22, 40, 58, 75];
const DEFER = 35; // (from this score: before the judge)
const LAWYER = 1500, ENVELOPE = 2000, LULU = 3000, JO = 2000;
const VAN_T = 38; // seconds of the drive before the fade (no ambush)
const INSPECTOR = 'Inspectrice Morel', GUARD = 'Gardien Ferrand', DESK = 'Brigadier Cassagne';
// The Baron's hit men (tactics.js).
const HIT_HOW = { acc: 0.15, rate: [0.7, 1.4], range: 26 };
// (where the court lets him out: the left bank end of the pont Lafayette)
const COURT_OUT = { x: 412, z: -108 };
// The cell (the commissariat's local frame, lieuxVilleDefs.js).
const CELL = { x0: -4.68, x1: -2.32, z0: 12.32, z1: 14.68 };
const BOWL = { x0: -3, x1: -2, z0: 12, z1: 13 };

export class Custody {
  constructor(game) {
    this.game = game;
    this.C = null; // the case under way
    this.file = {}; // kind → count since the last case
    this.record = 0; // cases sent to court
    this.peak = 0; // most stars since the last case
    this.contract = null; // { left, next, n } the Baron's men after him
    this.hits = []; // their cars: { v, men, t, out }
    this.flashEl = null;
  }

  // ---- Save ---------------------------------------------------------------------------
  store() {
    const c = this.contract;
    return { file: this.file, record: this.record, peak: this.peak, contract: c ? { left: Math.round(c.left), n: c.n } : null };
  }

  load(d) {
    this.file = (d && d.file) || {};
    this.record = (d && d.record) || 0;
    this.peak = (d && d.peak) || 0;
    this.contract = d && d.contract && d.contract.left > 0 ? { left: d.contract.left, next: 90, n: d.contract.n || 0 } : null;
    this.clearHits();
    this.C = null;
  }

  // ---- What the police keep ---------------------------------------------------------------------
  note(kind) {
    if (!kind) return;
    this.file[kind] = (this.file[kind] || 0) + 1;
  }

  seenWanted(level) { if (level > this.peak) this.peak = level; }

  get courtOut() { return COURT_OUT; }

  get inside() { return !!this.C && this.C.ph !== 'van' && this.C.ph !== 'ambush'; }
  get inCell() { return !!this.C && this.C.ph === 'cell'; }
  get riding() { return !!this.C && (this.C.ph === 'van' || (this.C.ph === 'ambush' && !this.C.out)); }
  // (the station's own E spots stay quiet while he is led about)
  blocksActs() { return !!this.C && this.C.ph !== 'cell' && this.C.ph !== 'loose'; }
  get noPhone() { return !!this.C && this.C.ph !== 'loose' && !(this.C.ph === 'ambush' && this.C.out); }

  // What the file holds now, and what it weighs.
  lines() {
    const C = this.C, S = C.snap, out = [];
    if (S.peak) out.push(`recherché ${S.peak} étoile${S.peak > 1 ? 's' : ''}`);
    for (const [k, n] of Object.entries(S.file)) if (n > 0) out.push(`${NAMES[k] || k}${n > 1 ? ` ×${n}` : ''}`);
    if (S.filed) out.push('visage filmé par la vidéoprotection');
    if (S.viral) out.push('vidéos de vous sur Pralinegram');
    if (S.guns.length) out.push(`armes sur vous : ${S.guns.map((id) => WEAPONS[id].name.toLowerCase()).join(', ')}`);
    if (this.record) out.push(`casier : ${this.record} affaire${this.record > 1 ? 's' : ''}`);
    if (C.rebel) out.push('rébellion en cellule');
    if (C.recaught) out.push('évasion manquée');
    return out;
  }

  baseScore(S) {
    let s = STARS[clamp(S.peak, 0, 5)];
    let f = 0;
    for (const [k, n] of Object.entries(S.file)) f += (WEIGHT[k] || 3) * Math.min(n, k === 'copkill' ? 2 : 3);
    s += Math.min(60, f);
    if (S.filed) s += 8;
    if (S.viral) s += 6;
    if (S.guns.length) s += 6;
    s += Math.min(24, this.record * 6);
    return s;
  }

  get score() {
    const C = this.C;
    if (!C) return 0;
    return Math.max(0, Math.round(this.baseScore(C.snap) + C.adj + (C.rebel ? 15 : 0) + (C.recaught ? 20 : 0)));
  }

  // ---- In (game.endLife, under the fade) ---------------------------------------------------------
  // Taken before the resets: what the police know of him.
  snapshot() {
    const g = this.game, pl = g.player;
    return {
      peak: Math.max(this.peak, g.police.wanted),
      file: { ...this.file },
      filed: !!(g.cctv && g.cctv.filed),
      viral: !!(g.viral && g.viral.knownT > g.time),
      guns: Object.keys(pl.ammo || {}).filter((id) => WEAPONS[id] && LETHAL(id)),
      jo: !!(g.partner && g.partner.active && !g.partner.as),
    };
  }

  station() {
    const g = this.game;
    return g.interiors && g.interiors.shops.find((s) => s.def.id === 'commissariat' && s.B);
  }

  // The fade is black: into the back room. False: no station (the old way).
  begin(snap) {
    const g = this.game, pl = g.player, shop = this.station();
    if (!shop) return false;
    const was = this.C;
    if (g.interior) g.interiors.leave(true);
    g.interiors.enterNow(shop, { quiet: true });
    const B = shop.B;
    this.closeDoor(B, true);
    this.C = {
      ph: 'mug', t: 0, shop, B, snap, adj: 0, said: {}, call: null, lawyer: null, doctor: false, reply: '',
      rebel: false, recaught: !!(was && was.ph === 'loose'), guard: null, insp: null, waitT: 0, fetchT: 22,
    };
    if (was && was.ph === 'loose') { this.C.snap = was.snap; this.C.adj = was.adj; this.C.lawyer = was.lawyer; this.C.call = was.call; this.C.said = { ...was.said, open: false }; }
    pl.busy = true; pl.busyAnim = 'idle'; pl.busyHeading = Math.PI; pl.busyY = 0;
    this.put(0, B.D - 0.5, Math.PI);
    g.cam.yaw = Math.PI; g.cam.pitch = 0.08;
    if (this.C.recaught) { this.C.ph = 'cell'; this.toCell(); g.hud.toast(`${DESK} : « Retour à la case départ. Et cette fois, la porte reste fermée. »`); }
    return true;
  }

  // Whatever was going on stops (dead: the hospital; a new game).
  abort() {
    const g = this.game, C = this.C;
    if (!C) return;
    if (C.guard && !C.guard.removed) C.guard.remove();
    if (C.insp && !C.insp.removed) C.insp.remove();
    for (const p of [...(C.guards || []), ...(C.crew || [])]) if (p && !p.removed && !p.dead && (p.brain === crewBrain || p.brain === guardBrain)) p.remove();
    if (C.van && !C.van.removed) g.removeVehicle(C.van);
    if (C.crewCar && !C.crewCar.removed && !C.crewGone) g.removeVehicle(C.crewCar);
    const pl = g.player;
    if (C.van && pl.vehicle === C.van) this.unseat();
    pl.busy = false; pl.busyHeading = undefined; pl.busyY = 0;
    this.C = null;
  }

  // Off the van's bench, on his feet, seen again (the box has no windows:
  // Vehicle.seat hides who sits in it).
  unseat() {
    const g = this.game, pl = g.player;
    pl.vehicle = null; pl.seatIdx = 0;
    g.scene.add(pl.h.root);
    pl.h.root.visible = true;
    pl.y = 0;
    pl.h.body.rotation.set(0, 0, 0); pl.h.body.position.set(0, 0, 0);
  }

  newGame() { this.abort(); this.file = {}; this.record = 0; this.peak = 0; this.contract = null; this.clearHits(); }

  // ---- Helpers ---------------------------------------------------------------------------
  put(lx, lz, heading) {
    const g = this.game, pl = g.player, B = this.C.B;
    pl.x = B.ox + lx; pl.z = B.oz + lz; pl.y = 0; pl.vx = pl.vz = 0; pl.speed = 0;
    pl.heading = heading;
    if (pl.busy) pl.busyHeading = heading;
  }

  say(who, text) { this.game.hud.toast(`${who} : « ${text} »`); }

  flash() {
    const g = this.game;
    if (!this.flashEl && typeof document !== 'undefined') {
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity 0.35s;z-index:40';
      document.body.appendChild(d);
      this.flashEl = d;
    }
    if (this.flashEl) {
      const d = this.flashEl;
      d.style.transition = 'none'; d.style.opacity = 0.85;
      requestAnimationFrame(() => { d.style.transition = 'opacity 0.35s'; d.style.opacity = 0; });
    }
    g.audio.tone(2600, 0.05, 0.05, 'square'); g.audio.noiseBurst(0.12, 3000, 0.08, 0.6, 'highpass');
  }

  // The barred door: shut (blocks the grid cell under it) or open.
  closeDoor(B, shut) {
    if (!B.cellDoor) return;
    B.cellOpen = !shut;
    if (shut) { B.cellDoor.rotation.y = 0; B.solid(-5, 11, -4, 12); } else B.open(-5, 11, -4, 12);
  }

  swingDoor(B, dt, open) {
    if (!B.cellDoor) return;
    const want = open ? Math.PI * 0.55 : 0;
    B.cellDoor.rotation.y += (want - B.cellDoor.rotation.y) * Math.min(1, dt * 5);
  }

  // A member of staff for the scene: in the room's people (interiors.js
  // updateNpcs runs think), out of the alarm's reach till it is lifted.
  staff(lx, lz, heading, name, outfit, think) {
    const g = this.game, s = g.interiors, B = this.C.B;
    const p = new Ped(g, B.ox + lx, B.oz + lz, { outfit: { ...randomOutfit(), ...outfit, matchLook: true }, persistent: true });
    p.managed = true; p.heading = p.vh = heading; p.state = 'gav'; p.speaker = name;
    p.health = 110; p.h.gun.visible = false;
    p.pockets = { cash: rnd.int(10, 40), wpn: 'pistol', rounds: rnd.int(8, 14), armor: 0, stock: 0, tickets: 0, heal: 0, knife: false, things: ['un trousseau de clés'] };
    g.peds.list.push(p);
    const n = { ped: p, role: 'custody', name, state: 'gav', timer: 0, home: { x: p.x, z: p.z, heading }, think };
    s.npcs.push(n);
    return p;
  }

  // ---- Every frame ---------------------------------------------------------------------------
  update(dt) {
    const g = this.game, C = this.C;
    if (this.contract) this.updateContract(dt);
    if (this.hits.length) this.updateHits(dt);
    if (!C) return;
    C.t += dt;
    if (C.ph === 'van' || C.ph === 'ambush') { this.updateVan(dt); return; }
    if (C.ph === 'loose') {
      if (C.alarmT > 0 && g.interior) {
        C.alarmT -= dt;
        if (C.alarmT <= 0) { g.interiors.alarm(3, 'évasion'); g.audio.alarm(); }
      }
      // Out of the station: on the run.
      if (!g.interior) {
        const pl = g.player;
        this.note('evasion');
        g.police.setWanted(Math.max(3, g.police.wanted), pl.x, pl.z);
        g.police.lastSeen = { x: pl.x, z: pl.z };
        g.hud.big('ÉVADÉ', 'Du commissariat, en plein jour', 3);
        g.hud.toast('Radio police : « Évasion au commissariat ! Le gardé à vue est dehors, toutes les unités ! »');
        g.stats.escapes = (g.stats.escapes || 0) + 1;
        if (g.news && g.news.banner) g.news.banner('ÉVASION AU COMMISSARIAT : UN GARDÉ À VUE S’ENFUIT EN BOUSCULANT UN GARDIEN');
        this.C = null;
      }
      return;
    }
    if (!g.interior || g.interior !== C.shop) { this.abort(); return; }
    const B = C.B;
    if (C.ph === 'mug') this.updateMug(dt);
    else if (C.ph === 'cell') this.updateCell(dt);
    else if (C.ph === 'fetch') this.updateFetch(dt);
    if (C.guardOpen !== undefined) this.swingDoor(B, dt, C.guardOpen);
  }

  // ---- The height chart -----------------------------------------------------------------------
  updateMug(dt) {
    const g = this.game, C = this.C, pl = g.player;
    const T0 = C.t;
    g.cam.yaw = pl.heading; g.cam.pitch = 0.05;
    if (!C.m1 && T0 > 0.6) { C.m1 = true; g.hud.big('GARDE À VUE', 'Commissariat, Lyon 2e', 3); this.say(DESK, 'Contre la toise. On regarde l’objectif. De face.'); }
    if (!C.f1 && T0 > 1.8) { C.f1 = true; this.flash(); }
    if (!C.m2 && T0 > 2.6) { C.m2 = true; pl.busyHeading = Math.PI / 2; this.say(DESK, 'De profil. Le menton droit.'); }
    if (!C.f2 && T0 > 3.6) { C.f2 = true; this.flash(); }
    if (!C.m3 && T0 > 4.4) {
      C.m3 = true;
      g.hud.toast('Empreintes relevées, photo au fichier. Les caméras de la ville connaissent votre visage.');
      if (g.cctv) g.cctv.faceT = g.time + 600;
    }
    if (T0 > 5.6 && !C.fading) {
      C.fading = true;
      g.hud.fade(1.0, () => { C.fading = false; if (this.C !== C) return; C.ph = 'cell'; C.t = 0; this.toCell(); });
    }
  }

  toCell() {
    const g = this.game, C = this.C, pl = g.player;
    pl.busy = false; pl.busyHeading = undefined; pl.busyY = 0;
    this.closeDoor(C.B, true);
    C.guardOpen = false;
    this.put(-3.6, 13.6, Math.PI);
    g.cam.yaw = 0; g.cam.pitch = 0.25;
    C.t = 0; C.fetchT = C.recaught ? 8 : 22; C.waitT = 0;
    if (!C.recaught) {
      this.say(DESK, 'Vous êtes placé en garde à vue. Vous avez le droit de faire prévenir un proche, de voir un médecin et d’être assisté d’un avocat.');
      setTimeout(() => { if (this.C === C && C.ph === 'cell') g.hud.toast('E à la grille : vos droits · E sur le banc : attendre l’audition.'); }, 2600);
    }
  }

  // ---- The cell ---------------------------------------------------------------------------
  updateCell(dt) {
    const g = this.game, C = this.C, pl = g.player, B = C.B;
    // (four walls and bars: kept inside, whatever pushes)
    const lx = clamp(pl.x - B.ox, CELL.x0, CELL.x1), lz = clamp(pl.z - B.oz, CELL.z0, CELL.z1);
    pl.x = B.ox + lx; pl.z = B.oz + lz;
    if (lx > BOWL.x0 - 0.3 && lz < BOWL.z1 + 0.3) { if (BOWL.x0 - 0.3 - lx > lz - (BOWL.z1 + 0.3)) pl.x = B.ox + BOWL.x0 - 0.3; else pl.z = B.oz + BOWL.z1 + 0.3; }
    if (C.lying) {
      pl.busy = true; pl.busyAnim = 'dead'; pl.busyY = 0.48; pl.busyHeading = -Math.PI / 2;
      C.fetchT = Math.min(C.fetchT, C.t + 3);
    }
    if (g.hud.shopOpen) return;
    if (C.ph === 'cell' && C.t >= C.fetchT) this.startFetch();
  }

  // E at the bars: his rights.
  rights() {
    const g = this.game, C = this.C;
    if (!C || C.ph !== 'cell') return;
    const items = () => {
      const rows = [];
      if (!C.call) rows.push({ label: 'Faire prévenir un proche (un seul appel)', price: 0, tag: 'un appel', action: () => { this.callMenu(); return false; } });
      else rows.push({ label: `Appel passé : ${C.call.who}`, price: 0, tag: '✓', action: () => false });
      if (!C.doctor) rows.push({ label: 'Voir un médecin', price: 0, action: () => { C.doctor = true; g.player.health = Math.max(g.player.health, 100); this.say('Le médecin', 'Tension correcte, quelques bleus. Apte à la garde à vue.'); return true; } });
      if (!C.lawyer) {
        rows.push({ label: 'Avocat commis d’office', price: 0, action: () => { C.lawyer = 'office'; C.adj -= 8; this.say(DESK, 'C’est noté. Maître Rey, de permanence, sera là pour l’audition.'); return true; } });
        rows.push({ label: 'Maître Berthier, votre avocat', price: LAWYER, action: () => {
          if (g.money < LAWYER) { g.audio.fail(); this.say(DESK, 'Maître Berthier ? Il demande une provision. Vous ne l’avez pas.'); return false; }
          g.addMoney(-LAWYER); g.audio.cash();
          C.lawyer = 'berthier'; C.adj -= 25;
          this.say('Maître Berthier', 'Ne dites rien sans moi. Rien. Pas même bonjour.');
          return true;
        } });
      } else rows.push({ label: C.lawyer === 'berthier' ? 'Maître Berthier vous assistera' : 'Maître Rey (commis d’office) vous assistera', price: 0, tag: '✓', action: () => false });
      rows.push({ label: 'Demander à être entendu tout de suite', price: 0, action: () => { g.hud.closeShop(); C.fetchT = C.t + 1.5; return true; } });
      return rows;
    };
    g.hud.shop('Vos droits en garde à vue', 'Article 63-1 du code de procédure pénale, lu par le brigadier, très vite.', items, { side: true });
  }

  callMenu() {
    const g = this.game, C = this.C, P = g.partner;
    const done = (who, plan, line) => { C.call = { who, plan }; g.audio.click(); g.hud.closeShop(); g.hud.toast(line); setTimeout(() => { if (this.C === C && C.ph === 'cell') this.rights(); }, 1600); return true; };
    const joOk = P && P.cooldownT <= 0 && !P.as;
    g.hud.shop('Un appel', 'Le téléphone du poste, haut-parleur coupé. Le brigadier écoute quand même.', [
      ...(joOk ? [{ label: 'Jo : « Si on me transfère, viens me chercher »', price: 0, tag: `${formatMoney(JO)} si elle agit`, action: () => done('Jo', 'jo', 'Jo : « T’inquiète. Un fourgon, ça s’arrête aux feux. » (Si vous êtes déféré, elle attaque le fourgon.)') }] : []),
      { label: 'Lulu : « Si on me transfère, envoie tes gars »', price: 0, tag: `${formatMoney(LULU)} si ils agissent`, action: () => done('Lulu', 'lulu', 'Lulu : « Mes garçons coûtent cher, mais ils savent arrêter un fourgon. » (Si vous êtes déféré, ses hommes attaquent le fourgon.)') },
      { label: 'Votre mère', price: 0, action: () => done('votre mère', null, 'Votre mère : « Encore ?! À ton âge ! Je préviens ta sœur. » Elle raccroche.') },
    ], { side: true, onClose: () => { if (this.C === C && C.ph === 'cell' && !C.call) setTimeout(() => this.C === C && C.ph === 'cell' && this.rights(), 50); } });
  }

  // E on the bench: lie down till they come.
  lieDown() {
    const g = this.game, C = this.C, pl = g.player;
    if (!C || C.ph !== 'cell') return;
    C.lying = true;
    this.put(-3.5, 14.75, -Math.PI / 2);
    pl.busy = true; pl.busyAnim = 'dead'; pl.busyY = 0.48; pl.busyHeading = -Math.PI / 2;
    g.hud.toast('Vous comptez les fissures du plafond…');
  }

  // Through the wall: the man in the other cell.
  neighbour() {
    const g = this.game, C = this.C;
    if (!C) return;
    C.nb = (C.nb || 0) + 1;
    const lines = [
      'Le voisin : « Psst. Le gardien qui vient te chercher ouvre la grille et regarde ses papiers. Un bon coup d’épaule au bon moment… »',
      'Le voisin : « Tes affaires, ils les mettent dans le casier des scellés, au fond à droite. Il s’ouvre au tournevis. »',
      'Le voisin : « Moi ? Recel de pralines. Douze boîtes. Je dirai que c’était pour ma grand-mère. »',
    ];
    g.hud.toast(lines[(C.nb - 1) % lines.length]);
  }

  // ---- Fetched for the hearing --------------------------------------------------------------
  startFetch() {
    const g = this.game, C = this.C, pl = g.player;
    if (C.lying) { C.lying = false; pl.busy = false; pl.busyY = 0; pl.busyHeading = undefined; this.put(-3.9, 13.4, Math.PI); }
    C.ph = 'fetch'; C.t = 0; C.fst = 'come';
    C.guard = this.staff(-0.3, 10.4, -Math.PI / 2, GUARD, COP_OUTFIT, (s, n, dt) => this.guardThink(n, dt));
  }

  guardThink(n, dt) {
    const g = this.game, C = this.C, s = g.interiors, p = n.ped;
    if (!C || !C.B) return 'idle';
    const B = C.B;
    if (C.ph === 'loose' || n.loose) return p.ko > 0 ? 'idle' : 'idle';
    if (C.fst === 'come') {
      const tx = B.ox - 4.0, tz = B.oz + 10.45;
      // (held up on the way: there anyway)
      if (C.t > 9) { p.x = tx; p.z = tz; }
      if (s.moveNpc(n, tx, tz, 1.3, dt)) { p.speed = 0; C.fst = 'open'; C.ft = 0; p.heading = Math.PI / 2; }
      return p.speed > 0 ? 'walk' : 'idle';
    }
    p.heading = dampAngle(p.heading, Math.atan2(g.player.x - p.x, g.player.z - p.z), 6, dt);
    return n.anim || 'idle';
  }

  updateFetch(dt) {
    const g = this.game, C = this.C, pl = g.player, B = C.B, s = g.interiors, input = g.input;
    if (C.fst === 'come') { this.updateCell(dt); return; }
    C.ft += dt;
    if (C.fst === 'open') {
      if (!C.said.open) { C.said.open = true; g.audio.door(); this.say(GUARD, 'Audition. Sortez, les mains devant vous.'); this.closeDoor(B, false); C.guardOpen = true; }
      // (the cell's walls stay walls; out by the door only)
      const lz = pl.z - B.oz;
      if (lz > 12.2) {
        const lx = clamp(pl.x - B.ox, CELL.x0, CELL.x1);
        pl.x = B.ox + lx;
      }
      if (s.meter) return;
      if (!g.hud.helpLocked) g.hud.help('Avancez vers le gardien · E : le bousculer et tenter l’évasion');
      if (input.take('KeyE') && C.ft > 0.4) {
        const fit = (g.stats.fitness || 0) / 100;
        const w = 0.14 + fit * 0.06;
        pl.heading = Math.atan2(C.guard.x - pl.x, C.guard.z - pl.z);
        s.doMeter('Il baisse les yeux sur ses papiers… maintenant !', 0.95, [0.6, 0.6 + w], (res) => this.shove(res === 'parfait'), { anim: 'idle', heading: pl.heading });
        return;
      }
      if (lz < 12.0 || C.ft > 7) {
        // Out, his arm taken: to the inspector's desk.
        C.fst = 'led';
        g.hud.fade(1.0, () => { if (this.C === C) this.hearing(); });
      }
    }
  }

  shove(ok) {
    const g = this.game, C = this.C, pl = g.player, B = C.B, gd = C.guard;
    if (!C || C.ph !== 'fetch') return;
    g.audio.punch(); g.cam.shake = 0.25;
    if (ok && gd && !gd.dead) {
      // Into him and past: the guard down, the door open, the station alarmed.
      const ux = gd.x - pl.x, uz = gd.z - pl.z, l = Math.hypot(ux, uz) || 1;
      gd.fly = { vx: ux / l * 3.6, vz: uz / l * 3.6, vy: 0.8, spin: 1.4 };
      gd.ko = 6;
      const n = g.interiors.npcs.find((o) => o.ped === gd);
      if (n) { n.loose = true; n.think = () => 'idle'; }
      pl.x = B.ox - 4.5; pl.z = B.oz + 11.0;
      C.ph = 'loose'; C.t = 0;
      // (a breath of surprise before the station draws its guns)
      C.alarmT = 2.4;
      g.interiors.arrestT = 0;
      g.hud.big('ÉVASION', 'Les scellés au fond à droite · la sortie devant', 3);
      g.hud.toast(`${DESK} : « Il s’échappe ! Fermez la porte ! »`);
      this.persistLoose();
      return;
    }
    // Pinned against the bars.
    C.rebel = true;
    pl.hurt(10);
    if (gd) { gd.punchT = 0.3; }
    this.say(GUARD, 'Pas de ça chez moi ! Ça ira au dossier, ça : rébellion.');
    C.fst = 'led';
    g.hud.fade(1.2, () => { if (this.C === C) this.hearing(); });
  }

  persistLoose() { /* (nothing saved mid-escape: a reload starts outside) */ }

  // ---- The hearing ---------------------------------------------------------------------------
  hearing() {
    const g = this.game, C = this.C, pl = g.player;
    if (C.guard && !C.guard.removed) C.guard.remove();
    C.guard = null;
    this.closeDoor(C.B, true); C.guardOpen = false;
    C.ph = 'hearing'; C.t = 0;
    C.insp = this.staff(0, 14.35, Math.PI, INSPECTOR, { female: true, top: 0x3d4a5c, bottom: 0x22262e, jacket: 0x5b4a3a, hairStyle: 'bun', legs: 'pants', sleeves: 'long' }, () => 'sit');
    this.put(0, 11.75, 0);
    pl.busy = true; pl.busyAnim = 'sit'; pl.busyHeading = 0; pl.busyY = 0;
    g.cam.yaw = 0.3; g.cam.pitch = 0.12;
    const S = C.snap;
    C.reply = S.peak >= 3 || S.file.murder || S.file.copkill
      ? 'Asseyez-vous. On a de quoi faire, vous et moi.'
      : 'Asseyez-vous. On va faire vite, si vous êtes raisonnable.';
    setTimeout(() => { if (this.C === C && C.ph === 'hearing') this.menu(); }, 700);
  }

  verdictLine() {
    const s = this.score;
    return s >= DEFER ? `Ce que vous risquez : être déféré au parquet (comparution immédiate). [${s}]` : s >= 15 ? `Ce que vous risquez : une amende, puis la porte. [${s}]` : `Ce que vous risquez : pas grand-chose. [${s}]`;
  }

  menu() {
    const g = this.game, C = this.C, P = g.partner, S = C.snap;
    const L = this.lines();
    const desc = () => `${INSPECTOR} : « ${C.reply} »\n\nLe dossier : ${L.length ? L.join(' · ') : 'presque vide'}.${C.lawyer ? `\n${C.lawyer === 'berthier' ? 'Maître Berthier' : 'Maître Rey'} prend des notes à côté de vous.` : ''}\n\n${this.verdictLine()}`;
    const strong = S.filed || S.viral || S.peak >= 3;
    const once = (k, fn) => () => { if (C.said[k]) return false; C.said[k] = true; fn(); g.audio.click(); return true; };
    const items = () => {
      const rows = [];
      if (!C.said.deny) rows.push({ label: '« Je n’ai rien fait. Je n’étais pas là. »', price: 0, tag: 'nier', action: once('deny', () => {
        if (strong) { C.adj += 6; C.reply = 'Pas là ? Vous voulez revoir la vidéo ? Vous êtes très reconnaissable.'; }
        else { C.adj -= 10; C.reply = 'Hm. Sans images, c’est votre parole contre celle des témoins. Et les témoins, ça s’embrouille.'; }
      }) });
      if (!C.said.alibi && P && P.cooldownT <= 0 && !P.as) rows.push({ label: '« J’étais avec Jo toute la soirée. Appelez-la. »', price: 0, tag: 'alibi', action: once('alibi', () => {
        if (strong && rnd() < 0.5) { C.adj += 4; C.reply = 'Votre amie confirme. Dommage, la caméra de la rue dit le contraire.'; }
        else { C.adj -= 15; C.reply = 'Votre amie confirme, mot pour mot. Un peu trop mot pour mot. Mais bon.'; }
      }) });
      if (!C.said.env) rows.push({ label: 'Glisser une enveloppe sous le dossier', price: ENVELOPE, tag: formatMoney(ENVELOPE), action: () => {
        if (C.said.env) return false;
        if (g.money < ENVELOPE) { g.audio.fail(); C.reply = 'Vous fouillez vos poches vides. Elle vous regarde faire, amusée.'; return true; }
        C.said.env = true; g.addMoney(-ENVELOPE);
        // (some here are on the Baron's payroll already: an envelope is not news)
        if (rnd() < 0.55) { C.adj -= 30; C.reply = 'L’enveloppe disparaît dans un tiroir. « Je relis le procès-verbal… Il y a des vices de forme partout, là-dedans. »'; g.audio.cash(); }
        else { C.adj += 15; C.reply = 'Elle pose l’enveloppe sur la table, bien en vue. « Tentative de corruption d’un fonctionnaire. Je l’ajoute. »'; this.note('outrage'); }
        return true;
      } });
      if (!C.said.snitch) rows.push({ label: 'Balancer le Baron : noms, entrepôt, camionnettes vertes', price: 0, tag: 'balancer', action: () => {
        C.said.snitch = true;
        C.reply = 'Le Baron ? … Là, ça m’intéresse. Vous signez ici, et vous rentrez chez vous ce soir.';
        g.audio.click();
        setTimeout(() => { if (this.C === C) this.conclude(); }, 1800);
        return true;
      } });
      rows.push({ label: 'Garder le silence', price: 0, tag: 'fin de l’audition', action: () => { this.conclude(); return false; } });
      return rows;
    };
    g.hud.shop(`Audition · ${INSPECTOR}`, '', items, { side: true, desc, onClose: () => { if (this.C === C && C.ph === 'hearing') setTimeout(() => this.conclude(), 0); } });
  }

  // ---- The end of the garde à vue -------------------------------------------------------------
  conclude() {
    const g = this.game, C = this.C;
    if (!C || C.ph !== 'hearing') return;
    C.ph = 'verdict';
    if (g.hud.shopOpen) { g.hud.shopOpts = null; g.hud.closeShop(); }
    if (C.said.snitch) { this.release('snitch'); return; }
    const s = this.score;
    if (s < DEFER) { this.release(s >= 15 ? 'fine' : 'free'); return; }
    this.say(INSPECTOR, 'Le parquet a décidé : vous êtes déféré. Comparution immédiate, cet après-midi. Le fourgon vous attend.');
    setTimeout(() => { if (this.C === C) g.hud.fade(1.4, () => { if (this.C === C) this.startVan(); }); }, 2200);
  }

  // Hours (and days) go by: the clock, the calendar.
  pass(hours) {
    const sky = this.game.sky;
    let t = sky.time + hours;
    while (t >= 24) { t -= 24; sky.nextDay(); }
    sky.time = sky.lastTime = t;
  }

  release(kind) {
    const g = this.game, C = this.C, pl = g.player;
    const s = this.score;
    const hours = kind === 'snitch' ? 3 : Math.round(clamp(2 + s / 3, 2, 20));
    let fine = 0;
    if (kind === 'fine') fine = Math.max(150, Math.round(g.money * 0.06));
    g.hud.fade(1.6, () => {
      if (this.C !== C) return;
      if (C.insp && !C.insp.removed) C.insp.remove();
      pl.busy = false; pl.busyHeading = undefined; pl.busyY = 0;
      this.pass(hours);
      const paid = Math.min(g.money, fine);
      if (paid) g.addMoney(-paid);
      this.C = null;
      g.interiors.leave(true);
      this.file = {}; this.peak = 0;
      const sub = kind === 'snitch' ? 'Le Baron saura vite qui a parlé'
        : kind === 'fine' ? `Garde à vue : ${hours} h · composition pénale, ${formatMoney(paid)}`
          : `Garde à vue : ${hours} h · classement sans suite`;
      g.hud.big('LIBÉRÉ', sub, 4);
      g.audio.pass();
      if (kind === 'snitch') this.startContract();
      g.persist();
    });
  }

  // ---- The prisoner van -------------------------------------------------------------------------
  // At the kerb by the station's door, on the road, heading off.
  vanSpot() {
    const g = this.game, grid = g.grid, d = this.C.shop.door;
    const road = (t, ix, iz) => t === T.ROAD && grid.distEdge[iz * grid.w + ix] >= 2.2;
    for (const r of [12, 30, 60]) {
      const p = grid.findNearest(d.x + d.nx * 6, d.z + d.nz * 6, road, r);
      if (!p) continue;
      // (the way that leads somewhere: the longer of the two)
      const h0 = g.traffic.roadDir(p.x, p.z), a = this.wayOn(p.x, p.z, h0, 300), b = this.wayOn(p.x, p.z, h0 + Math.PI, 300);
      const h = b.length > a.length ? h0 + Math.PI : h0;
      this.C.way = b.length > a.length ? b : a;
      if (g.vehicles.some((o) => !o.removed && dist(o.x, o.z, p.x, p.z) < 7)) {
        for (const o of g.vehicles.filter((v) => !v.removed && dist(v.x, v.z, p.x, p.z) < 7 && v !== g.player.lastVehicle && !v.playerOwned && !v.personal)) g.removeVehicle(o);
      }
      return { x: p.x, z: p.z, h };
    }
    return null;
  }

  // The street ahead as it bends, a point every 2 m, down its middle, until
  // it ends or for so many metres.
  wayOn(x, z, dir, max) {
    const grid = this.game.grid, pts = [{ x, z }];
    for (let d = 2; d <= max; d += 2) {
      let best = null, bw = -1;
      for (let k = -3; k <= 3; k++) {
        const a = dir + k * 0.2, sx = Math.sin(a), sz = Math.cos(a), nx = x + sx * 2, nz = z + sz * 2;
        if (grid.type(nx, nz) !== T.ROAD) continue;
        let free = 0;
        for (let q = 4; q <= 14; q += 2) { if (grid.type(x + sx * q, z + sz * q) !== T.ROAD) break; free = q; }
        const w = Math.min(3, grid.distE(nx, nz)) - Math.abs(k) * 0.12 + free * 0.12;
        if (w > bw) { bw = w; best = a; }
      }
      if (best === null) break;
      dir = best; x += Math.sin(dir) * 2; z += Math.cos(dir) * 2;
      pts.push({ x, z });
    }
    return pts;
  }

  // The driver's eyes 24 m up the street.
  steerVan(v) {
    const C = this.C;
    let W = C.way, i = C.wayI || 0;
    if (!W || i > W.length - 14) { W = C.way = this.wayOn(v.x, v.z, v.heading, 300); i = 0; }
    while (i < W.length - 1 && dist(W[i + 1].x, W[i + 1].z, v.x, v.z) < dist(W[i].x, W[i].z, v.x, v.z) + 0.5) i++;
    C.wayI = i;
    v.ai.target = W[Math.min(W.length - 1, i + 12)];
  }

  startVan() {
    const g = this.game, C = this.C, pl = g.player;
    if (C.insp && !C.insp.removed) C.insp.remove();
    C.insp = null;
    pl.busy = false; pl.busyHeading = undefined; pl.busyY = 0;
    this.pass(20); // (the rest of the garde à vue, the night in the cell)
    g.interiors.leave(true);
    const sp = this.vanSpot();
    if (!sp) { this.court(); return; }
    const v = new Vehicle('cellulaire', sp.x, sp.z, sp.h, 0xf1f2f0);
    v.mission = true; v.isPolice = true; v.custody = true;
    v.siren = false;
    g.addVehicle(v);
    // (a seat in the box, behind the cab wall)
    const s0 = v.seats && v.seats[0];
    if (s0) { v.seats.push({ x: 0.42, y: s0.y, z: -0.9, fy: s0.fy }); }
    const guards = [];
    for (let i = 0; i < 2; i++) {
      const c = new Ped(g, sp.x, sp.z, { cop: true, outfit: COP_OUTFIT, persistent: true });
      c.inVehicle = v; c.custodyGuard = true; c.h.root.visible = false;
      g.peds.list.push(c);
      guards.push(c);
    }
    v.driver = guards[0]; v.crew = guards.slice();
    v.ai = new Driver(v, { mode: 'follow', cruise: 10 });
    pl.vehicle = v; pl.seatIdx = v.seats ? v.seats.length - 1 : 1;
    pl.onCar = null; pl.climbCar = null;
    this.rearDoors(v);
    Object.assign(C, { ph: 'van', t: 0, van: v, guards, crew: [], crewCar: null, crewGone: false, out: false, amb: null });
    g.cam.yaw = sp.h + Math.PI;
    g.hud.toast('Le fourgon cellulaire démarre. Direction le tribunal judiciaire, rue Servient.');
    if (C.call && C.call.plan) setTimeout(() => { if (this.C === C) g.hud.toast(C.call.plan === 'jo' ? 'Une vibration dans la poche du gardien : un SMS. « Il est parti. » Jo suit, quelque part.' : 'Une moto double le fourgon, le passager se retourne. Un des garçons de Lulu.'); }, 4000);
  }

  // The back doors: two leaves on hinges at the box's corners, a dark hold
  // behind them (on the chassis: they ride with the van).
  rearDoors(v) {
    if (!v.chassis) return;
    const W = v.halfW * 1.84, H = v.def.hgt * 0.7, y0 = 0.42, zb = -v.halfL - 0.035;
    const paint = new THREE.MeshStandardMaterial({ color: 0xe9eae7, roughness: 0.5, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.95 });
    const grp = new THREE.Group();
    const hold = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.96, H * 0.96), dark);
    hold.position.set(0, y0 + H / 2, zb + 0.02); hold.rotation.y = Math.PI; hold.visible = false;
    grp.add(hold);
    const leaves = [];
    for (const sd of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(sd * W / 2, y0, zb);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(W / 2, H, 0.035), paint);
      leaf.position.set(-sd * W / 4, H / 2, 0);
      const win = new THREE.Mesh(new THREE.BoxGeometry(W / 2 - 0.25, 0.32, 0.01), new THREE.MeshStandardMaterial({ color: 0x1a1f24, roughness: 0.2, metalness: 0.4 }));
      win.position.set(-sd * W / 4, H * 0.78, -0.02);
      hinge.add(leaf, win);
      grp.add(hinge);
      leaves.push({ hinge, sd });
    }
    grp.traverse((m) => { m.userData.noBatch = true; m.castShadow = true; });
    v.chassis.add(grp);
    v.rear = { grp, hold, leaves, k: 0 };
  }

  // From the player (Player.updateDriving): in the box, carried.
  ride(dt) {
    const g = this.game, C = this.C, pl = g.player, v = pl.vehicle;
    if (!C || !v) return;
    pl.x = v.x; pl.z = v.z; pl.y = v.y || 0; pl.speed = v.speed;
    v.seat(pl.h, pl.seatIdx, dt);
    const h = pl.h;
    h.armL.rotation.x = h.armR.rotation.x = 0.45; h.armL.rotation.z = 0.32; h.armR.rotation.z = -0.32;
    h.elbowL.rotation.x = h.elbowR.rotation.x = -0.75;
    h.gun.visible = false;
    if (v.speed > 0.5) g.audio.engine(true, clamp(v.speed / v.def.maxSpeed, 0, 1), 0.3, 'car');
    if (!g.hud.helpLocked) g.hud.help(C.ph === 'ambush' ? 'Des cris dehors… on ouvre les portes du fourgon !' : 'Menotté à l’arrière du fourgon cellulaire…');
  }

  updateVan(dt) {
    const g = this.game, C = this.C, v = C.van, pl = g.player;
    if (!v || v.removed) { this.abort(); return; }
    // (the rear leaves swing to their angle)
    if (v.rear) {
      const R = v.rear, want = C.doorsOpen ? 1 : 0;
      R.k += (want - R.k) * Math.min(1, dt * 4);
      R.hold.visible = R.k > 0.05;
      for (const L of R.leaves) L.hinge.rotation.y = L.sd * R.k * Math.PI * 0.62;
    }
    if (C.ph === 'van') {
      if (v.ai && v.driver && !v.driver.dead) { this.steerVan(v); v.ai.drive(dt, g); }
      this.clearWay(v, dt);
      if (C.call && C.call.plan && !C.amb && C.t > 11) this.placeAmbush();
      if (C.amb && C.amb.car && dist(v.x, v.z, C.amb.car.x, C.amb.car.z) < 15) { C.ph = 'ambush'; C.t = 0; this.ambushStart(); }
      if (C.amb && C.t > 50) { C.ph = 'ambush'; C.t = 0; this.ambushStart(); }
      if (!C.amb && C.t > VAN_T && !C.fading) { C.fading = true; g.hud.fade(1.6, () => { if (this.C === C) this.court(); }); }
      return;
    }
    this.updateAmbush(dt);
    void pl;
  }

  // Stopped for a while behind something (a car left across the street, the
  // last van still parked there): the way is made clear, or he would sit in
  // the box before the station till the fade.
  clearWay(v, dt) {
    const g = this.game, C = this.C, mine = g.player.lastVehicle;
    C.stillT = v.speed < 0.8 ? (C.stillT || 0) + dt : 0;
    if (C.stillT < 2.5) return;
    C.stillT = 0;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    for (const o of g.vehicles.slice()) {
      if (o === v || o.removed || o === mine || o.playerOwned || o.personal || o.mission || (C.amb && o === C.amb.car)) continue;
      const dx = o.x - v.x, dz = o.z - v.z, along = dx * fx + dz * fz, across = Math.abs(dx * fz - dz * fx);
      if (along > -4 && along < 18 && across < 5) g.removeVehicle(o);
    }
  }

  // ---- The ambush (his one call set it up) ---------------------------------------------------------
  // A car across the road ahead of the van, 26-46 m on.
  placeAmbush() {
    const g = this.game, C = this.C, v = C.van, grid = g.grid;
    C.ambTry = (C.ambTry || 0) + 1;
    // (on the way he takes, round its bends)
    const W = C.way || [], i0 = C.wayI || 0;
    for (let i = i0 + 13; i <= Math.min(i0 + 23, W.length - 2); i += 2) {
      const { x, z } = W[i];
      if (grid.distE(x, z) < 1.4) continue;
      const h = Math.atan2(W[i + 1].x - W[i - 1].x, W[i + 1].z - W[i - 1].z) + Math.PI / 2;
      for (const o of g.vehicles.filter((o) => !o.removed && o !== v && dist(o.x, o.z, x, z) < 9 && !o.playerOwned && !o.personal && o !== g.player.lastVehicle)) g.removeVehicle(o);
      const car = new Vehicle(C.call.plan === 'jo' ? 'berline' : 'utilitaire', x, z, h, C.call.plan === 'jo' ? 0x1b1c20 : 0x2b2b30);
      car.mission = true; car.custodyCrew = true;
      g.addVehicle(car);
      C.amb = { car, t: 0 };
      C.crewCar = car;
      return;
    }
    // (no spot ahead yet: on with the drive; much later, they come on foot)
    if (C.ambTry > 400) C.amb = { car: null, t: 0 };
  }

  ambushStart() {
    const g = this.game, C = this.C, v = C.van, pl = g.player;
    if (v.ai) v.ai.mode = 'stop';
    v.siren = true;
    g.audio.tyres && g.audio.tyres(0.8, 0.6);
    const car = C.amb.car;
    const at = car || { x: v.x + Math.sin(v.heading) * 9, z: v.z + Math.cos(v.heading) * 9, heading: v.heading + Math.PI / 2 };
    // The crew: Jo and a man, or two of Lulu's.
    const mk = (i) => {
      const fx = Math.sin(at.heading), fz = Math.cos(at.heading);
      const side = i ? 1 : -1;
      const x = at.x - fz * 0 + fx * side * 1.2 - Math.sin(v.heading) * 1.6, z = at.z + fz * side * 1.2 - Math.cos(v.heading) * 1.6;
      const L = g.grid.landing(x, z, 4) || { x, z };
      let p;
      if (C.call.plan === 'jo' && i === 0 && g.partner && !g.partner.active && g.partner.spawn(3, 8)) {
        p = g.partner.p; p.x = L.x; p.z = L.z; p.sync();
        g.partner.st = 'with'; g.partner.order = 'follow';
        p.custodyJo = p.brain; p.brain = crewBrain;
      } else {
        const outfit = { ...randomOutfit(), female: false, top: 0x1d1d22, bottom: 0x22252b, jacket: 0x2b2b30, hood: true, hat: null, legs: 'pants', sleeves: 'long', matchLook: true };
        p = new Ped(g, L.x, L.z, { persistent: true, outfit });
        p.brain = crewBrain; p.speaker = C.call.plan === 'jo' ? 'Le complice' : 'Un gars de Lulu';
        g.peds.list.push(p);
      }
      p.h.setMask && p.h.setMask(true);
      p.h.setGun(i ? 'smg' : 'pistol'); p.h.gun.visible = true; p.gunSound = i ? 'smg' : 'pistol';
      p.crew = { i, st: 'aim' };
      return p;
    };
    C.crew = [mk(0), mk(1)];
    C.amb.t = 0;
    g.hud.toast(`${C.crew[1].speaker || 'Un homme'} : « Police ! Euh… non. Tout le monde descend ! Les mains en l’air ! »`);
    void pl;
  }

  updateAmbush(dt) {
    const g = this.game, C = this.C, v = C.van, pl = g.player, A = C.amb;
    A.t += dt;
    v.physics && v.physics(dt, { throttle: 0, steer: 0, handbrake: true }, g.grid);
    // The guards out, hands up.
    if (!A.guardsOut && A.t > 1.0) {
      A.guardsOut = true;
      let side = 1;
      for (const c of C.guards) {
        if (c.dead) continue;
        c.inVehicle = null; c.h.root.visible = true;
        const q = v.doorPoint(side); side = -side;
        const L = !g.grid.blocked(q.x, q.z) ? q : g.grid.landing(q.x, q.z, 4) || q;
        c.x = L.x; c.z = L.z; c.sync();
        c.brain = guardBrain; c.state = 'hands';
        if (v.doors) v.flingDoor(side, true, 2.5);
      }
      v.driver = null; v.crew = [];
      g.audio.carDoor && g.audio.carDoor(true, v.x, v.z);
    }
    // A man round the back, the doors open, out he comes.
    if (!C.doorsOpen && A.t > 2.8) { C.doorsOpen = true; g.audio.carDoor && g.audio.carDoor(true, v.x, v.z); }
    if (!C.out && A.t > 3.5) this.outOfVan();
    if (C.out && !A.uncuffed && A.t > 5.2 && C.call.plan !== 'jo') {
      A.uncuffed = true;
      if (pl.cuffs) g.arrest.uncuff('crew');
      g.hud.toast(`${C.crew[1].speaker} : « Pince coupante. Voilà. File ! »`);
    }
    // The crew off; the guards on their radios, then after him.
    if (A.t > 7.5 && !C.crewGone) {
      C.crewGone = true;
      for (const p of C.crew) {
        if (p.custodyJo) { p.brain = p.custodyJo; p.custodyJo = null; p.crew = null; g.partner.say('joBreakout', true, 2); continue; }
        p.brain = null; p.crew = null;
        if (C.crewCar && !C.crewCar.removed && !C.crewCar.dead && !p.dead) { p.crew = null; p.persistent = false; p.state = 'flee'; p.threat = { x: v.x, z: v.z }; p.timer = 12; }
      }
      if (C.crewCar && !C.crewCar.removed) { C.crewCar.mission = false; C.crewCar.parked = true; }
    }
    if (A.t > 8.5) {
      for (const c of C.guards) {
        if (c.dead || c.removed) continue;
        c.brain = null; c.custodyGuard = false; c.state = 'chase'; c.unit = null;
        c.h.setGun('pistol'); c.h.gun.visible = true;
        if (!g.police.cops.includes(c)) g.police.cops.push(c);
      }
      v.mission = false; v.isPolice = false; v.ai = null; v.parked = true; v.siren = false;
      g.police.setWanted(Math.max(3, g.police.wanted), pl.x, pl.z);
      g.police.lastSeen = { x: pl.x, z: pl.z };
      g.hud.toast('Radio police : « Le fourgon cellulaire a été attaqué ! Le détenu s’est enfui, il est menotté, à pied ! »');
      if (g.news && g.news.banner) g.news.banner('ATTAQUE D’UN FOURGON CELLULAIRE : LE DÉTENU EN FUITE');
      this.note('evasion');
      g.stats.escapes = (g.stats.escapes || 0) + 1;
      g.stats.vanBreaks = (g.stats.vanBreaks || 0) + 1;
      this.C = null;
    }
  }

  outOfVan() {
    const g = this.game, C = this.C, v = C.van, pl = g.player;
    C.out = true;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let x = v.x - fx * (v.halfL + 0.9), z = v.z - fz * (v.halfL + 0.9);
    if (g.grid.blocked(x, z)) { const L = g.grid.landing(x, z, 4); if (L) { x = L.x; z = L.z; } }
    this.unseat();
    pl.x = x; pl.z = z; pl.vx = pl.vz = 0;
    pl.heading = v.heading + Math.PI;
    pl.cuffs = { t: 0, pin: 0, told: 0 };
    g.safeGround.land(pl, 'sortie du fourgon cellulaire');
    // (paid now that it is done)
    const fee = C.call.plan === 'jo' ? JO : LULU;
    const paid = Math.min(g.money, fee);
    g.addMoney(-paid);
    g.hud.big('LIBRE', C.call.plan === 'jo' ? `Jo a arrêté le fourgon · −${formatMoney(paid)}` : `Les gars de Lulu · −${formatMoney(paid)}`, 3);
    g.audio.pass();
  }

  // ---- The tribunal (no one came) ------------------------------------------------------------
  court() {
    const g = this.game, C = this.C, pl = g.player;
    const s = this.score;
    // The van and its guards gone with the fade.
    if (C.van && !C.van.removed) { if (pl.vehicle === C.van) this.unseat(); g.removeVehicle(C.van); }
    for (const c of C.guards || []) if (!c.removed) c.remove();
    if (C.crewCar && !C.crewCar.removed) g.removeVehicle(C.crewCar);
    const relaxe = rnd() < (C.lawyer === 'berthier' ? 0.35 : C.lawyer === 'office' ? 0.1 : 0.04);
    let title = 'JUGÉ', sub, fine = 0, days = 0;
    if (relaxe) { title = 'RELAXÉ'; sub = C.lawyer === 'berthier' ? 'Maître Berthier plaide la nullité de la procédure : relaxe' : 'Relaxe au bénéfice du doute'; }
    else if (s < 55) { fine = 1000; sub = `Six mois avec sursis, ${formatMoney(fine)} d’amende`; }
    else if (s < 80) { fine = 2500; days = 1; sub = `Un an dont six mois ferme, aménagés sous bracelet · ${formatMoney(fine)}`; }
    else { fine = 5000; days = 2; sub = `Deux ans ferme : libéré après ${days + 1} jours (remises de peine) · ${formatMoney(fine)}`; }
    this.pass(6 + days * 24);
    const paid = Math.min(g.money, fine);
    if (paid) g.addMoney(-paid);
    if (!relaxe) this.record++;
    this.file = {}; this.peak = 0;
    this.C = null;
    // Out of the tribunal, over the pont Lafayette on foot.
    pl.x = COURT_OUT.x; pl.z = COURT_OUT.z; pl.y = 0; pl.vx = pl.vz = 0;
    g.safeGround.land(pl, 'sortie du tribunal');
    pl.heading = -Math.PI / 2; g.cam.yaw = pl.heading + Math.PI;
    pl.busy = false;
    g.hud.big(title, sub, 5);
    if (relaxe) g.audio.pass(); else g.audio.fail();
    setTimeout(() => { if (!this.C) g.hud.toast(relaxe ? 'Vous sortez du tribunal libre. Le pont Lafayette, la Presqu’île en face.' : 'Le greffe vous rend vos lacets. Le pont Lafayette, la Presqu’île en face.'); }, 1800);
    g.persist();
  }

  // ---- The Baron's men, after a name given ----------------------------------------------------------
  startContract() {
    const g = this.game;
    this.contract = { left: 900, next: 75, n: 0 };
    g.stats.snitched = (g.stats.snitched || 0) + 1;
    setTimeout(() => { if (g.phone) g.phone.text('Lulu', 'T’as parlé du Baron aux flics ?! Il a des amis là-bas, il le sait déjà. Ses gars te cherchent. Fais-toi tout petit.'); }, 9000);
  }

  updateContract(dt) {
    const g = this.game, c = this.contract, pl = g.player;
    c.left -= dt;
    if (c.left <= 0 || c.n >= 3) {
      if (!this.hits.length) { this.contract = null; if (g.phone) g.phone.text('Lulu', 'Le Baron a lâché l’affaire, on dirait. Pour l’instant.'); }
      return;
    }
    if (g.interior || pl.dead || this.C || g.missions.active) return;
    if ((c.next -= dt) > 0 || this.hits.length) return;
    if (this.sendHit()) { c.n++; c.next = 140 + rnd() * 120; } else c.next = 10;
  }

  sendHit() {
    const g = this.game, grid = g.grid, pl = g.player;
    for (let k = 0; k < 60; k++) {
      const a = rnd() * Math.PI * 2, r = 85 + rnd() * 50;
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 2.5 || !grid.reachable(x, z)) continue;
      if (g.vehicles.some((o) => Math.abs(o.x - x) < 8 && Math.abs(o.z - z) < 8)) continue;
      const v = new Vehicle('berline', x, z, g.traffic.roadDir(x, z), 0x14241a);
      v.mission = true; v.hitCar = true;
      g.addVehicle(v);
      const men = [];
      for (let i = 0; i < 2; i++) {
        const p = new Ped(g, x, z, { persistent: true, outfit: { hair: 0x2a1c14, top: 0x1a1a1a, bottom: 0x1a1a1a, shoes: 0x111111, hat: null, hairStyle: 'short', sleeves: 'long', legs: 'pants', jacket: 0x2f5a37, skin: [0xe0ac87, 0xc68e6a, 0x8d5a3b][i % 3], matchLook: true } });
        p.inVehicle = v; p.h.root.visible = false; p.hit = { st: 'ride' }; p.speaker = 'Un homme du Baron';
        p.pockets = { cash: rnd.int(50, 250), wpn: 'pistol', rounds: rnd.int(6, 14), armor: 0, stock: 0, tickets: 0, heal: 0, knife: false, things: ['une photo de vous'] };
        g.peds.list.push(p);
        men.push(p);
      }
      v.driver = men[0]; v.crew = men.slice();
      v.ai = new Driver(v, { mode: 'follow', cruise: 16 });
      v.ai.target = { x: pl.x, z: pl.z };
      this.hits.push({ v, men, t: 0, out: false });
      g.hud.toast('Une berline vert sombre tourne au coin de la rue. Le Baron n’oublie pas.');
      return true;
    }
    return false;
  }

  updateHits(dt) {
    const g = this.game, pl = g.player;
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const H = this.hits[i], v = H.v;
      H.t += dt;
      const alive = H.men.filter((p) => !p.dead && !p.removed);
      const d = dist(v.x, v.z, pl.x, pl.z);
      if (!alive.length || H.t > 240 || (d > 200 && H.out)) { this.dropHit(H); this.hits.splice(i, 1); continue; }
      if (!H.out) {
        if (v.ai) v.ai.target = { x: pl.x, z: pl.z };
        if (v.dead || v.removed || d < 18 || (H.t > 6 && v.speed < 1) || H.t > 70 || g.interior) this.bailHit(H);
      }
    }
  }

  bailHit(H) {
    const g = this.game, v = H.v;
    H.out = true;
    if (v.removed) { for (const p of H.men) if (!p.removed) p.remove(); H.men = []; return; }
    v.ai = null; v.driver = null; v.crew = [];
    let side = 1;
    for (const p of H.men) {
      if (p.dead) continue;
      p.inVehicle = null; p.h.root.visible = true;
      const q = v.doorPoint(side); side = -side;
      const L = !g.grid.blocked(q.x, q.z) ? q : g.grid.landing(q.x, q.z, 4) || q;
      p.x = L.x; p.z = L.z; p.sync();
      p.brain = hitBrain; p.alerted = true; p.hit.st = 'fight';
      p.h.setGun('pistol'); p.h.gun.visible = true; p.gunSound = 'pistol'; p.shootCd = 0.6 + rnd() * 0.6;
      g.speech && g.speech.say(p, pick(['Le Baron te passe le bonjour !', 'Alors, on parle aux flics ?', 'C’est lui ! Allume-le !']), { force: true });
    }
    if (v.doors) v.flingDoor(1, true, 3);
    v.mission = false; v.parked = true;
  }

  dropHit(H) {
    const g = this.game;
    for (const p of H.men) {
      if (p.removed) continue;
      if (p.dead) { p.brain = null; continue; }
      if (p.inVehicle) { p.inVehicle = null; p.remove(); continue; }
      p.brain = null; p.hit = null; p.persistent = false; p.h.gun.visible = false;
      p.state = 'flee'; p.timer = 10; p.threat = { x: g.player.x, z: g.player.z };
    }
    const v = H.v;
    if (v && !v.removed) { v.ai = null; v.mission = false; if (v.driver && v.driver !== 'player') v.driver = null; v.parked = true; }
  }

  clearHits() {
    for (const H of this.hits) {
      for (const p of H.men) if (!p.removed && !p.dead) p.remove();
      if (H.v && !H.v.removed && this.game.player.vehicle !== H.v) this.game.removeVehicle(H.v);
    }
    this.hits = [];
  }

  // The hit men's fight: to him, guns out, from cover when there is some.
  hitThink(p, dt) {
    const g = this.game, pl = g.player;
    if (!p.hit) { p.brain = null; return; }
    if (g.interior || pl.dead) { p.speed = 0; p.anim = 'idle'; return; }
    g.tactics.fight(p, dt, HIT_HOW);
  }

  // The ambush crew: guns on the van till the doors are open.
  crewThink(p, dt) {
    const g = this.game, C = this.C;
    if (!C || !C.van) { p.brain = null; return; }
    const v = C.van, A = C.amb || { t: 0 };
    if (p.crew.i === 1 && A.t > 1.6 && A.t < 5) {
      // round to the back doors
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const tx = v.x - fx * (v.halfL + 1.4) + Math.cos(v.heading) * 0.9, tz = v.z - fz * (v.halfL + 1.4) - Math.sin(v.heading) * 0.9;
      if (!walkTo(p, tx, tz, dt, 3.6)) return;
      p.heading = dampAngle(p.heading, Math.atan2(v.x - p.x, v.z - p.z), 8, dt);
      p.anim = 'aim';
      return;
    }
    // aim at the nearest guard
    let T0 = null, bd = 30;
    for (const c of C.guards) { if (c.dead || c.inVehicle) continue; const d = dist(p.x, p.z, c.x, c.z); if (d < bd) { bd = d; T0 = c; } }
    const tx = T0 ? T0.x : v.x, tz = T0 ? T0.z : v.z;
    p.speed = 0; p.anim = 'aim';
    p.heading = dampAngle(p.heading, Math.atan2(tx - p.x, tz - p.z), 8, dt);
  }
}

function walkTo(p, x, z, dt, sp) {
  const d = dist(p.x, p.z, x, z);
  if (d < 0.5) { p.speed = 0; p.anim = 'idle'; return true; }
  p.speed = sp; p.anim = sp > 3 ? 'run' : 'walk';
  const want = Math.atan2(x - p.x, z - p.z);
  p.heading = dampAngle(p.heading, p.steerFree(want, true, 2), 8, dt);
  if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// The Baron's hit men (Custody.hitThink).
function hitBrain(p, dt) {
  const K = p.game.custody;
  if (!K || !p.hit) { p.brain = null; return; }
  K.hitThink(p, dt);
}
// (downed.js, loot.js and Jo: an enemy with his gun out is a gunman)
hitBrain.armed = (p) => !!(p.hit && p.alerted);

// The ambush crew (Custody.crewThink).
function crewBrain(p, dt) {
  const K = p.game.custody;
  if (!K || !p.crew) { p.brain = null; return; }
  K.crewThink(p, dt);
}

// The van's guards, hands up under the crew's guns.
function guardBrain(p, dt) {
  p.speed = 0; p.anim = 'hands';
  void dt;
}
