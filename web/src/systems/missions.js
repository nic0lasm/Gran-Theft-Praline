// The story: Tatie Rose's pâtisserie against the Sucrerouge praline chain.
// Act I (five missions) wins the recipe back; act II (five more) brings
// Madame Sucrerouge down. Missions are built from small reusable steps.

import { Vehicle } from '../entities/vehicle.js';
import { Driver } from './traffic.js';
import { Ped } from './peds.js';
import { markerMesh } from './pickups.js';
import { T } from '../world/grid.js';
import { dist, rand, clamp, dampAngle } from '../util.js';

const TATIE = 'Tatie Rose';
const MADAME = 'Madame Sucrerouge';
const GNAFRON = 'Commissaire Gnafron';
const SR_PINK = 0xad1457;
const GOON = { skin: 0xe0ac87, hair: 0x111111, top: 0x1a1a1a, bottom: 0x1a1a1a, shoes: 0x111111, hat: null, jacket: SR_PINK, hairStyle: 'buzz', sleeves: 'long', legs: 'pants' };
const SELLER = { skin: 0xf1c9a5, hair: 0x4a2f1c, top: SR_PINK, bottom: 0x222222, shoes: 0xf2f2f2, hat: SR_PINK, hairStyle: 'short', sleeves: 'short', legs: 'pants' };
const ACCOUNTANT = { skin: 0xf5d6bd, hair: 0x777777, top: 0xd0c8b8, bottom: 0x2a2a2a, shoes: 0x3b2a1a, hat: null, jacket: 0x3d3d46, hairStyle: 'short', sleeves: 'long', legs: 'pants' };
const MADAME_OUTFIT = { skin: 0xf5d6bd, hair: 0xe0559a, top: SR_PINK, bottom: SR_PINK, shoes: 0x111111, hat: null, female: true, hairStyle: 'bun', legs: 'skirt', jacket: 0xf3e5f5 };

// ---- Step builders --------------------------------------------------------
const dialog = (lines) => ({
  type: 'dialog',
  start(m) { m.d.line = -1; m.d.t = 0; },
  update(m, dt, g) {
    m.d.t -= dt;
    if (m.d.t <= 0 || g.input.hit('Enter') || g.input.hit('Space')) {
      m.d.line++;
      if (m.d.line >= lines.length) { g.hud.subtitle(null); return true; }
      const [who, text] = lines[m.d.line];
      g.hud.subtitle(who, text);
      m.d.t = 2.2 + text.length * 0.045;
    }
    return false;
  },
});

const at = (g, where) => (typeof where === 'string' ? g.world.pois[where] : typeof where === 'function' ? where(g) : where);

const goto = (where, text, opts = {}) => ({
  type: 'goto',
  text,
  start(m, g) { m.setBlip(at(g, where), opts.radius ?? 3); },
  update(m, dt, g) {
    const p = at(g, where), pl = g.player;
    if (opts.vehicle === true && !pl.vehicle) { g.hud.objective(opts.needCar || 'Il vous faut un véhicule.'); return false; }
    if (opts.vehicleRef && pl.vehicle !== m.d[opts.vehicleRef]) { g.hud.objective('Retournez dans le véhicule de la mission.'); m.setBlip(m.d[opts.vehicleRef], 2); return false; }
    if (opts.onFoot && pl.vehicle) { g.hud.objective(text + ' (à pied)'); }
    else g.hud.objective(text);
    m.setBlip(p, opts.radius ?? 3);
    const r = (opts.radius ?? 3) + (pl.vehicle ? 2 : 0);
    if (dist(pl.x, pl.z, p.x, p.z) < r && (!opts.onFoot || !pl.vehicle)) {
      if (pl.vehicle && opts.stop !== false && pl.vehicle.speed > 6) { g.hud.objective('Arrêtez-vous.'); return false; }
      return true;
    }
    return false;
  },
});

const steal = (text, ref = null) => ({
  type: 'steal',
  start(m) { m.clearBlip(); },
  update(m, dt, g) {
    g.hud.objective(text);
    if (ref && m.d[ref]) m.setBlip(m.d[ref], 2);
    if (ref) return g.player.vehicle === m.d[ref];
    return !!g.player.vehicle;
  },
});

const pickupAt = (kind, where, text, key) => ({
  type: 'pickup',
  start(m, g) {
    const p = at(g, where);
    const q = g.grid.findNearest(p.x, p.z, (t) => t === T.OPEN || t === T.PLAZA || t === T.ROAD, 12) || p;
    m.d[key] = g.pickups.spawn(kind, q.x, q.z, { mission: true });
    m.own(m.d[key]);
  },
  update(m, dt, g) {
    const it = m.d[key];
    g.hud.objective(text + (g.player.vehicle ? ' (à pied)' : ''));
    m.setBlip(it, 1.5);
    return !it.active;
  },
});

const wanted = (level) => ({ type: 'instant', start(m, g) { g.police.setWanted(Math.max(g.police.wanted, level)); }, update: () => true });

const lose = (text = 'Semez la police.') => ({
  type: 'lose',
  start(m) { m.clearBlip(); },
  update(m, dt, g) {
    g.hud.objective(text);
    return g.police.wanted === 0;
  },
});

const custom = (def) => ({ type: 'custom', ...def });

// ---- Act II helpers ----------------------------------------------------------
// A road spot r0..r1 m from (x, z), wide enough to park, away from other cars.
function roadSpot(g, x, z, r0, r1, minE = 2.5) {
  for (let k = 0; k < 400; k++) {
    const a = rand() * Math.PI * 2, r = rand.range(r0, r1);
    const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
    if (g.grid.type(px, pz) === T.ROAD && g.grid.distE(px, pz) >= minE && !g.vehicles.some((v) => dist(v.x, v.z, px, pz) < 8)) return { x: px, z: pz };
  }
  return g.grid.findNearest(x, z, (t) => t === T.ROAD, 200);
}

function spawnCar(g, m, type, spot, paint, heading) {
  const v = new Vehicle(type, spot.x, spot.z, heading ?? g.traffic.roadDir(spot.x, spot.z), paint);
  v.mission = true;
  g.addVehicle(v);
  m.own(v);
  return v;
}

function spawnPed(g, m, x, z, outfit, health) {
  const p = new Ped(g, x, z, { persistent: true, outfit });
  if (health) p.health = health;
  g.peds.list.push(p);
  m.own(p);
  return p;
}

// Armed henchman: waits at his post, then hunts the player and shoots.
function gunman(m, opts = {}) {
  const sight = opts.sight ?? 22, acc = opts.acc ?? 0.2, rate = opts.rate ?? [0.5, 1.1];
  return (p, dt) => {
    const g = p.game, pl = g.player;
    const d = dist(p.x, p.z, pl.x, pl.z);
    const los = d < 70 && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z);
    p.anim = 'idle'; p.speed = 0;
    if (!p.alerted) {
      if ((los && d < sight) || p.hurtBy || m.d.alarm) { p.alerted = true; m.d.alarm = true; p.shootCd = rand.range(0.4, 1.2); }
      else { if (p.post !== undefined) p.heading = dampAngle(p.heading, p.post, 3, dt); return; }
    }
    if (pl.dead) return;
    const face = Math.atan2(pl.x - p.x, pl.z - p.z);
    if (!los || d > 30) {
      p.cover = null; p.crouch = false;
      p.speed = 4.6; p.anim = 'run';
      p.heading = dampAngle(p.heading, p.steerFree(face, true, 2), 8, dt);
      if (!p.move(dt, true)) p.heading = p.steerFree(p.heading + 1, true);
    } else {
      // Behind the nearest car when there is one: duck, pop up, shoot.
      const cs = opts.cover === false || d < 5 ? null : g.cover.aiUpdate(p, dt, pl.x, pl.z);
      if (cs === 'move' || cs === 'duck') return;
      p.anim = 'aim';
      p.heading = dampAngle(p.heading, face, 10, dt);
      if (!cs && d < 8) {
        // Too close: sidestep while shooting.
        const h0 = p.heading;
        p.speed = 2.2;
        p.heading = p.steerFree(face + (Math.PI / 2) * (p.id % 2 ? 1 : -1), true);
        p.move(dt, true);
        p.heading = h0;
      }
    }
    if (los && d < 45) {
      p.shootCd -= dt;
      if (p.shootCd <= 0) {
        p.shootCd = rand.range(rate[0], rate[1]);
        p.heading = face;
        g.weapons.npcShoot(p, pl, acc * clamp(1.35 - d / 40, 0.3, 1.1));
      }
    }
  };
}

function arm(p, gun, sound) {
  p.h.gun.visible = true;
  p.h.setGun(gun);
  p.gunSound = sound;
}

// A car of henchmen: follows a target and shoots at the player from the window.
function chaseCar(g, m, spot, paint = 0x151515) {
  const v = spawnCar(g, m, 'berline', spot, paint);
  v.ai = new Driver(v, { mode: 'follow', cruise: 24 });
  v.ai.target = { x: g.player.x, z: g.player.z };
  const d = spawnPed(g, m, v.x, v.z, GOON, 90);
  d.inVehicle = v;
  v.driver = d;
  v.gunner = { x: v.x, z: v.z, y: 1.3, inVehicle: v, gunSound: 'smg', cd: rand.range(1, 2.5) };
  return v;
}

function driveBy(g, v, dt, follow) {
  if (v.dead || !v.ai || !v.driver || v.driver.dead || v.driver.inVehicle !== v) return;
  const pl = g.player, d = dist(v.x, v.z, pl.x, pl.z);
  v.ai.mode = 'follow';
  v.ai.target = follow && d > 35 ? { x: follow.x, z: follow.z } : { x: pl.x, z: pl.z };
  const gn = v.gunner;
  gn.x = v.x; gn.z = v.z; gn.cd -= dt;
  if (d < 34 && gn.cd <= 0 && g.grid.lineOfSight(v.x, v.z, pl.x, pl.z)) {
    gn.cd = rand.range(0.18, 0.5);
    g.weapons.npcShoot(gn, pl, 0.15);
  }
}

// The people in a henchmen car get out and fight.
function bail(g, m, v, list) {
  if (v.dead && !v.driver) return;
  v.ai = null;
  const out = [];
  if (v.driver && v.driver !== 'player' && !v.driver.dead) out.push(v.driver);
  if (!v.dead) out.push(spawnPed(g, m, v.x, v.z, GOON, 90));
  v.driver = null;
  let side = 1;
  for (const p of out) {
    p.inVehicle = null;
    const q = v.doorPoint(side); side = -side;
    if (!g.grid.blocked(q.x, q.z)) { p.x = q.x; p.z = q.z; }
    arm(p, 'smg', 'smg');
    p.brain = gunman(m, { sight: 60, acc: 0.18, rate: [0.25, 0.6] });
    p.alerted = true;
    list.push(p);
  }
}

// Seconds since the last check() call of this mission.
function tick(m, g) {
  const dt = Math.min(0.1, g.time - (m.d.lt ?? g.time));
  m.d.lt = g.time;
  return dt;
}

// ---- Missions -------------------------------------------------------------
export const MISSIONS = [
  {
    id: 'm1', title: 'Les pralines de Tatie', reward: 500,
    steps: [
      dialog([
        [TATIE, 'Nicolito ! Te voilà enfin. Tu sais ce qu’ils ont fait, les Sucrerouge ?'],
        [TATIE, 'Ils ont racheté toutes les pralines de Lyon. Toutes ! Plus une seule pour mes tartes.'],
        [TATIE, 'Une caisse m’attend à l’entrepôt du quai, côté Rhône. Prends une voiture et ramène-la-moi.'],
      ]),
      steal('Trouvez une voiture : approchez-vous et appuyez sur F.'),
      goto('entrepot', 'Allez à l’entrepôt du quai.', { vehicle: true, needCar: 'Trouvez une voiture.' }),
      pickupAt('crate', 'entrepot', 'Récupérez la caisse de pralines.', 'crate'),
      goto('tatie', 'Rapportez la caisse à Tatie Rose.', { radius: 3 }),
      dialog([[TATIE, 'Magnifique ! Ça sent déjà la tarte. Reviens me voir, j’aurai encore besoin de toi.']]),
    ],
  },
  {
    id: 'm2', title: 'Vitrine rose', reward: 1500,
    steps: [
      custom({
        start(m, g) {
          if (!g.player.hasWeapon('pistol')) { g.player.giveWeapon('pistol', 36); g.hud.toast('Tatie vous glisse son vieux pistolet « Gone 9 ».'); }
        },
        update: () => true,
      }),
      dialog([
        [TATIE, 'La Maison Sucrerouge, vers Bellecour. Leur caisse déborde, et la recette de leurs pralines dort dans le tiroir.'],
        [TATIE, 'Montre ton pistolet à la vendeuse, prends la caisse et la première page de la recette.'],
        [TATIE, 'Personne n’est blessé, compris ? Et si la police s’en mêle, pense aux traboules.'],
      ]),
      custom({
        start(m, g) {
          const p = g.world.pois.sucrerouge;
          const ped = new Ped(g, p.x + p.nx * 1.2, p.z + p.nz * 1.2, { persistent: true, outfit: { skin: 0xf1c9a5, hair: 0x8a6a3c, top: 0xad1457, bottom: 0x222222, shoes: 0x111111, hat: null, female: true, hairStyle: 'bun', legs: 'skirt', jacket: 0x3b2f2a } });
          ped.state = 'idle';
          ped.heading = Math.atan2(p.nx, p.nz);
          g.peds.list.push(ped);
          m.d.clerk = ped;
          m.own(ped);
        },
        update: () => true,
      }),
      goto('sucrerouge', 'Allez à la Maison Sucrerouge.', { onFoot: true, radius: 6 }),
      custom({
        start(m) { m.d.hold = 0; },
        update(m, dt, g) {
          const c = m.d.clerk, pl = g.player;
          m.setBlip(c, 1);
          if (c.dead || m.d.hold >= 3.5) {
            g.hud.progress(null);
            g.pickups.dropCash(c.x, c.z, 0);
            m.d.bagAt = { x: c.x - g.world.pois.sucrerouge.nx * 0.2, z: c.z - g.world.pois.sucrerouge.nz * 0.2 };
            if (!c.dead) { c.state = 'cower'; c.timer = 30; }
            g.police.setWanted(c.dead ? 3 : 2, c.x, c.z);
            return true;
          }
          // Aiming roughly at her is enough (a cone in front of the player).
          const dc = dist(pl.x, pl.z, c.x, c.z);
          const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(c.x - pl.x, c.z - pl.z) - pl.heading), Math.cos(Math.atan2(c.x - pl.x, c.z - pl.z) - pl.heading)));
          const aimed = !pl.vehicle && pl.weapon !== 'fists' && g.input.aiming() && dc < 12 && (ang < 0.35 || (pl.aimTarget && pl.aimTarget.target === c));
          if (aimed) { m.d.hold += dt; c.state = 'hands'; c.timer = 3; }
          g.hud.objective(pl.weapon === 'fists' ? 'Sortez une arme (molette ou 2) puis visez la vendeuse (clic droit).' : 'Braquez la vendeuse : visez-la (clic droit) sans tirer.');
          g.hud.progress('Braquage', m.d.hold / 3.5);
          return false;
        },
      }),
      pickupAt('bag', (g) => g.missions.active.d.bagAt, 'Ramassez la caisse et la page de recette.', 'bag'),
      custom({ start(m, g) { g.addMoney(800); g.hud.toast('+800 € de la caisse'); }, update: () => true }),
      lose('Semez la police (astuce : une traboule, touche E devant une porte « Traboule »).'),
      goto('tatie', 'Retournez chez Tatie Rose.'),
      dialog([[TATIE, 'La première page ! « Amandes, noisettes, sucre cuit au cuivre… » Il nous manque la suite.']]),
    ],
  },
  {
    id: 'm3', title: 'Livraison express', reward: 2000,
    steps: [
      dialog([
        [TATIE, 'Avec cette page, j’ai sorti une fournée de tartes à la praline. Trois clients attendent.'],
        [TATIE, 'L’utilitaire est garé juste là. Doucement : si tu le cabosses, les tartes sont fichues.'],
        [TATIE, 'Tu as 3 minutes 30. Les tartes, ça se mange tiède.'],
      ]),
      custom({
        start(m, g) {
          const p = g.world.pois.tatie;
          const spot = g.grid.findNearest(p.x, p.z, (t, ix, iz) => t === T.ROAD && g.grid.distEdge[iz * g.grid.w + ix] >= 2.5, 60);
          const v = new Vehicle('utilitaire', spot.x, spot.z, g.traffic.roadDir(spot.x, spot.z), 0xf2f2f2);
          v.mission = true;
          g.addVehicle(v);
          m.d.van = v;
          m.own(v);
        },
        update: () => true,
      }),
      steal('Montez dans l’utilitaire de Tatie Rose.', 'van'),
      custom({ start(m, g) { m.d.deadline = g.time + 210; }, update: () => true }),
      goto('boulangerie', 'Livrez la Boulangerie du Bon Pain.', { vehicleRef: 'van' }),
      custom({ start(m, g) { g.addMoney(150); g.hud.toast('Livraison 1/3 : +150 €'); }, update: () => true }),
      goto('armurerie', 'Livrez l’Arsenal du Rhône (même les armuriers aiment les tartes).', { vehicleRef: 'van' }),
      custom({ start(m, g) { g.addMoney(150); g.hud.toast('Livraison 2/3 : +150 €'); }, update: () => true }),
      goto('hopital', 'Livrez l’hôpital (pour le moral des infirmières).', { vehicleRef: 'van' }),
      custom({ start(m, g) { g.addMoney(150); g.hud.toast('Livraison 3/3 : +150 €'); m.d.deadline = null; }, update: () => true }),
      goto('tatie', 'Ramenez l’utilitaire chez Tatie Rose.', { vehicleRef: 'van' }),
      dialog([[TATIE, 'Tout le monde en redemande ! Les Sucrerouge doivent être verts de rage.']]),
    ],
    check(m, g) {
      const v = m.d.van;
      if (v && (v.dead || v.health < v.maxHealth * 0.4)) return 'Les tartes sont écrasées !';
      if (m.d.deadline && g.time > m.d.deadline) return 'Trop tard : les tartes ont refroidi.';
      if (m.d.deadline) g.hud.timer(m.d.deadline - g.time);
      if (v && m.step >= 3 && v.health < v.maxHealth) g.hud.progress('État des tartes', (v.health / v.maxHealth - 0.4) / 0.6);
      return null;
    },
  },
  {
    id: 'm4', title: 'Le coursier', reward: 2500,
    steps: [
      dialog([
        [TATIE, 'Les Sucrerouge font porter la deuxième page de la recette par un coursier en scooter.'],
        [TATIE, 'Il vient de passer. Arrête-le et récupère la mallette, tous les moyens sont bons.'],
      ]),
      custom({
        start(m, g) {
          const pl = g.player;
          let spot = null;
          for (let k = 0; k < 60 && !spot; k++) {
            const a = rand() * Math.PI * 2, r = rand.range(45, 80);
            const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
            if (g.grid.type(x, z) === T.ROAD && g.grid.distE(x, z) >= 2) spot = { x, z };
          }
          spot = spot || g.grid.findNearest(pl.x, pl.z, (t) => t === T.ROAD, 80);
          const v = new Vehicle('scooter', spot.x, spot.z, g.traffic.roadDir(spot.x, spot.z), 0xad1457);
          v.mission = true;
          v.ai = new Driver(v, { mode: 'flee', cruise: 13 });
          const d = new Ped(g, v.x, v.z, { persistent: true, outfit: { skin: 0xe0ac87, hair: 0x111111, top: 0xad1457, bottom: 0x222222, shoes: 0x111111, hat: 0xad1457 } });
          d.inVehicle = v;
          v.driver = d;
          g.peds.list.push(d);
          g.addVehicle(v);
          m.d.scooter = v; m.d.courier = d;
          m.own(v); m.own(d);
        },
        update: () => true,
      }),
      custom({
        update(m, dt, g) {
          const v = m.d.scooter, d = m.d.courier;
          m.setBlip(v, 2);
          g.hud.objective('Arrêtez le coursier Sucrerouge (tirez ou percutez son scooter).');
          if (v.health < v.maxHealth * 0.55 || d.dead || v.dead || (d.inVehicle !== v)) {
            if (d.inVehicle === v && !d.dead) {
              d.inVehicle = null; d.x = v.x + 1.5; d.z = v.z; d.state = 'flee'; d.threat = { x: g.player.x, z: g.player.z }; d.timer = 20;
            }
            v.driver = null; v.ai = null;
            m.d.caseAt = { x: v.x, z: v.z };
            g.police.setWanted(Math.max(g.police.wanted, 2), v.x, v.z);
            return true;
          }
          return false;
        },
      }),
      pickupAt('briefcase', (g) => g.missions.active.d.caseAt, 'Ramassez la mallette.', 'case'),
      lose(),
      goto('tatie', 'Rapportez la mallette à Tatie Rose.'),
      dialog([[TATIE, 'Deuxième page : « …puis enrober deux fois, et colorer au rose de Lyon. » Il ne manque plus que le secret final.']]),
    ],
    check(m, g) {
      const v = m.d.scooter;
      if (v && m.step === 2 && dist(v.x, v.z, g.player.x, g.player.z) > 260) return 'Le coursier vous a semé.';
      return null;
    },
  },
  {
    id: 'm5', title: 'Le casse du fourgon', reward: 10000,
    steps: [
      dialog([
        [TATIE, 'Le grand jour. Le fourgon blindé Sucrerouge transporte la Praline d’Or… et la recette complète.'],
        [TATIE, 'Il fait le tour de la Presqu’île. Il faudra de la puissance de feu : passe à l’armurerie si besoin.'],
        [TATIE, 'Fais-le sauter, prends la Praline d’Or et file à ta planque. Après ça, Lyon retrouvera ses pralines.'],
      ]),
      custom({
        start(m, g) {
          const pl = g.player;
          let best = null;
          for (let k = 0; k < 200; k++) {
            const a = rand() * Math.PI * 2, r = rand.range(110, 170);
            const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
            if (g.grid.type(x, z) === T.ROAD && g.grid.distE(x, z) >= 3) { best = { x, z }; break; }
          }
          best = best || g.grid.findNearest(pl.x + 120, pl.z, (t) => t === T.ROAD, 120);
          const v = new Vehicle('fourgon', best.x, best.z, g.traffic.roadDir(best.x, best.z));
          v.mission = true;
          v.ai = new Driver(v, { mode: 'cruise', cruise: 10 });
          const d = new Ped(g, v.x, v.z, { persistent: true, cop: false });
          d.inVehicle = v;
          v.driver = d;
          g.peds.list.push(d);
          g.addVehicle(v);
          m.d.van = v;
          m.own(v); m.own(d);
          m.d.attacked = false;
          m.d.offShot = g.events.on('vehicleShot', (veh) => {
            if (veh === v && !m.d.attacked) { m.d.attacked = true; v.ai.mode = 'flee'; v.ai.cruise = 14; g.police.setWanted(Math.max(3, g.police.wanted), v.x, v.z); }
          });
        },
        update: () => true,
      }),
      custom({
        update(m, dt, g) {
          const v = m.d.van;
          m.setBlip(v, 2.5);
          g.hud.objective(m.d.attacked ? 'Détruisez le fourgon blindé !' : 'Trouvez et détruisez le fourgon blindé Sucrerouge.');
          g.hud.progress('Blindage', v.health / v.maxHealth);
          if (v.health <= v.maxHealth * 0.2 && !m.d.attacked) { m.d.attacked = true; g.police.setWanted(3, v.x, v.z); }
          if (v.health <= 0) {
            g.hud.progress(null);
            if (v.driver && v.driver !== 'player') {
              const d = v.driver; d.inVehicle = null; d.x = v.x + 2; d.z = v.z; d.state = 'flee'; d.threat = { x: v.x, z: v.z }; d.timer = 20;
              v.driver = null;
            }
            v.ai = null;
            m.d.goldAt = { x: v.x + Math.sin(v.heading + 1.6) * 3, z: v.z + Math.cos(v.heading + 1.6) * 3 };
            return true;
          }
          return false;
        },
      }),
      pickupAt('golden', (g) => g.missions.active.d.goldAt, 'Ramassez la Praline d’Or !', 'gold'),
      wanted(4),
      lose('Semez la police : quatre étoiles, un hélicoptère vous survole !'),
      goto('planque', 'Rentrez à votre planque.'),
      dialog([
        [TATIE, 'La Praline d’Or… et la recette complète ! Nicolito, tu es un héros de la gastronomie lyonnaise.'],
        [TATIE, 'Demain, toutes les boulangeries de la ville auront des pralines. Et les Sucrerouge ? Ruinés.'],
        [TATIE, 'Enfin… je connais Madame Sucrerouge. Elle ne va pas en rester là. Repasse me voir.'],
      ]),
    ],
  },
  // ---- Act II: la revanche de Madame Sucrerouge ----------------------------
  {
    id: 'm6', title: 'Contre-feu', reward: 3000,
    steps: [
      dialog([
        [TATIE, 'Je te l’avais dit. Madame contre-attaque : des camionnettes roses bradent ses pralines au colorant.'],
        [TATIE, 'À moitié prix, devant la boulangerie, l’hôpital et le garage. Elle veut me couler.'],
        [TATIE, 'Marcel t’a laissé des cocktails « Beaujolais ». Brûle-les. Et personne au volant, hein !'],
      ]),
      custom({
        start(m, g) {
          g.player.giveWeapon('molotov', 4);
          g.hud.toast('Marcel vous a laissé 4 cocktails « Beaujolais » (Tab : roue des armes, clic : lancer).');
          m.d.vans = [];
          for (const id of ['boulangerie', 'hopital', 'garage']) {
            const p = g.world.pois[id];
            const v = spawnCar(g, m, 'utilitaire', roadSpot(g, p.x, p.z, 6, 35), SR_PINK);
            const q = g.grid.findNearest(v.x + 2, v.z, (t) => t === T.OPEN || t === T.PLAZA, 10) || { x: v.x + 2.5, z: v.z };
            const seller = spawnPed(g, m, q.x, q.z, SELLER);
            seller.state = 'idle';
            seller.heading = Math.atan2(v.x - q.x, v.z - q.z);
            v.seller = seller;
            m.d.vans.push(v);
          }
        },
        update(m, dt, g) {
          const pl = g.player;
          const left = m.d.vans.filter((v) => !v.dead);
          for (const v of m.d.vans) {
            const s0 = v.seller;
            if (s0 && !s0.dead && (v.burnTimer > 0 || v.health < v.maxHealth) && s0.state !== 'flee') {
              s0.persistent = false; s0.state = 'flee'; s0.threat = { x: v.x, z: v.z }; s0.timer = 20;
            }
          }
          if (!left.length) return true;
          let best = left[0], bd = Infinity;
          for (const v of left) { const d = dist(v.x, v.z, pl.x, pl.z); if (d < bd) { bd = d; best = v; } }
          m.setBlip(best, 2.5);
          g.hud.objective(`Détruisez les camionnettes Sucrerouge (${3 - left.length} / 3) : un cocktail (clic) ou des balles dans le moteur.`);
          return false;
        },
      }),
      wanted(2),
      lose(),
      goto('tatie', 'Retournez chez Tatie Rose.'),
      dialog([[TATIE, 'Trois camionnettes en fumée ! Madame doit trépigner. Mais elle a un comptable, et ce comptable a des livres…']]),
    ],
  },
  {
    id: 'm7', title: 'Le comptable', reward: 4000,
    steps: [
      dialog([
        [TATIE, 'Le comptable de Madame, Monsieur Pâtissou, tient le grand livre : pots-de-vin, faux fournisseurs, tout.'],
        [TATIE, 'Il déjeune place Bellecour, au pied de la statue, avec trois gardes du corps. De près, ils te verront venir.'],
        [TATIE, 'Prends le fusil de Marcel. Les gardes d’abord, de loin. Et le comptable vivant : c’est lui qui a le livre.'],
      ]),
      custom({
        start(m, g) {
          const pl = g.player;
          if (!pl.hasWeapon('sniper')) pl.giveWeapon('sniper', 15); else pl.ammo.sniper.reserve += 10;
          g.hud.toast('Marcel vous prête son fusil « Crayon » : clic droit pour la lunette, Maj pour retenir son souffle.');
          const c = g.bellecourSpot || g.spawnPoint;
          const meet = g.grid.findNearest(c.x + 22, c.z - 12, (t) => t === T.PLAZA, 40) || c;
          m.d.meet = meet;
          const acc = spawnPed(g, m, meet.x, meet.z, ACCOUNTANT, 80);
          acc.brain = (p) => { p.speed = 0; p.anim = m.d.alarm ? 'crouch' : 'phone'; };
          m.d.acc = acc;
          m.d.guards = [];
          for (let k = 0; k < 3; k++) {
            const a = (k / 3) * Math.PI * 2 + 0.4;
            const gd = spawnPed(g, m, meet.x + Math.sin(a) * 2.6, meet.z + Math.cos(a) * 2.6, GOON, 90);
            gd.post = a; gd.heading = a;
            arm(gd, 'smg', 'smg');
            gd.brain = gunman(m, { sight: 28, acc: 0.2, rate: [0.22, 0.55] });
            m.d.guards.push(gd);
          }
          m.d.car = spawnCar(g, m, 'berline', roadSpot(g, meet.x, meet.z, 18, 110), 0x111111);
          // A vantage point 55-80 m away with a clear line of sight.
          let vp = null;
          for (let k = 0; k < 300 && !vp; k++) {
            const a = rand() * Math.PI * 2, r = rand.range(55, 80);
            const x = meet.x + Math.sin(a) * r, z = meet.z + Math.cos(a) * r;
            const t = g.grid.type(x, z);
            if ((t === T.PLAZA || t === T.OPEN) && g.grid.lineOfSight(x, z, meet.x, meet.z)) vp = { x, z };
          }
          m.d.vantage = vp || { x: meet.x + 60, z: meet.z };
        },
        update: () => true,
      }),
      goto((g) => g.missions.active.d.vantage, 'Postez-vous à bonne distance du rendez-vous (repère).', { onFoot: true, radius: 5 }),
      custom({
        update(m, dt, g) {
          const alive = m.d.guards.filter((p) => !p.dead);
          // A guard going down does not go unnoticed for long.
          if (alive.length < 3) { m.d.downT = (m.d.downT || 0) + dt; if (m.d.downT > 1.2) m.d.alarm = true; }
          if (!alive.length || m.d.alarm) return true;
          m.setBlip(alive[0], 1.5);
          g.hud.objective(`Éliminez les gardes du corps au fusil (${3 - alive.length} / 3). Le comptable doit rester en vie.`);
          return false;
        },
      }),
      custom({
        start(m, g) {
          const acc = m.d.acc, car = m.d.car;
          g.hud.toast('Le comptable panique et court vers sa berline noire !');
          acc.brain = (p, dt) => {
            if (p.inVehicle) return;
            p.anim = 'run'; p.speed = 5;
            p.heading = dampAngle(p.heading, p.steerFree(Math.atan2(car.x - p.x, car.z - p.z), true, 2), 8, dt);
            p.move(dt, true);
            if (dist(p.x, p.z, car.x, car.z) < 2.6 && !car.dead && car.driver === null) {
              p.inVehicle = car; car.driver = p;
              car.ai = new Driver(car, { mode: 'flee', cruise: 15 });
            }
          };
        },
        update(m, dt, g) {
          const acc = m.d.acc, car = m.d.car;
          m.setBlip(acc.inVehicle ? car : acc, 2);
          g.hud.objective(acc.inVehicle ? 'Arrêtez la berline du comptable (tirez dans les pneus et le moteur, ou percutez-la).' : 'Rattrapez le comptable avant qu’il atteigne sa voiture !');
          const caught = !acc.inVehicle && dist(acc.x, acc.z, g.player.x, g.player.z) < 2.2;
          const stopped = acc.inVehicle && (car.health < car.maxHealth * 0.55 || car.flat || car.dead);
          if (caught || stopped || acc.hurtBy) {
            if (acc.inVehicle) { acc.inVehicle = null; const q = car.doorPoint(1); acc.x = q.x; acc.z = q.z; car.driver = null; car.ai = null; }
            m.d.caseAt = { x: acc.x + 0.8, z: acc.z };
            acc.brain = null; acc.persistent = false;
            acc.state = 'flee'; acc.threat = { x: g.player.x, z: g.player.z }; acc.timer = 20;
            g.hud.toast('Le comptable lâche le grand livre et détale !');
            g.police.setWanted(Math.max(g.police.wanted, 2), acc.x, acc.z);
            return true;
          }
          return false;
        },
      }),
      pickupAt('briefcase', (g) => g.missions.active.d.caseAt, 'Ramassez le grand livre.', 'ledger'),
      custom({ start(m) { m.d.ledger = true; }, update: () => true }),
      lose(),
      goto('tatie', 'Rapportez le grand livre à Tatie Rose.'),
      dialog([[TATIE, 'Regarde ça : « Brigade du Rhône, 2 000 € par mois. » Madame achète des policiers ! Il faut prévenir quelqu’un d’honnête.']]),
    ],
    check(m, g) {
      if (m.d.acc && m.d.acc.dead && !m.d.caseAt) return 'Le comptable est mort : sans lui, impossible de trouver le grand livre.';
      if (m.d.car && m.d.acc && m.d.acc.inVehicle && dist(m.d.car.x, m.d.car.z, g.player.x, g.player.z) > 300) return 'Le comptable vous a échappé.';
      return null;
    },
  },
  {
    id: 'm8', title: 'Les ripoux', reward: 5000,
    steps: [
      dialog([
        [TATIE, 'Le commissaire Gnafron est intègre, lui. Apporte-lui le grand livre au commissariat, de la main à la main.'],
        [TATIE, 'Mais les ripoux de Madame sont déjà sur ta piste. Toute la brigade, barrages et herses compris.'],
        [TATIE, 'Ne t’arrête pas pour les semer : fonce jusqu’à Gnafron. Lui saura les calmer.'],
      ]),
      wanted(4),
      custom({ start(m, g) { g.hud.toast('Radio police : « Le gamin en rose a le livre. Arrêtez-le, mort ou vif. »'); }, update: () => true }),
      goto('commissariat', 'Foncez au commissariat remettre le grand livre au commissaire Gnafron.', { radius: 5, stop: false }),
      custom({ start(m, g) { g.police.setWanted(0); g.police.clear(); g.hud.toast('Gnafron sort sur le perron et rappelle ses troupes.'); }, update: () => true }),
      dialog([
        [GNAFRON, 'Donne-moi ça, petit. … Bon sang. La moitié de la brigade du Rhône est dedans.'],
        [GNAFRON, 'Je m’occupe de mes ripoux. Toi, va voir ce que Madame cache à l’entrepôt du quai.'],
      ]),
    ],
  },
  {
    id: 'm9', title: 'La cage', reward: 6000,
    steps: [
      dialog([
        [TATIE, 'Gnafron a appelé : ses ripoux sont sous les verrous. Madame n’a plus de protection.'],
        [TATIE, 'Il lui reste son butin : les pralines volées, dans la cage Sucrerouge de l’entrepôt du quai.'],
        [TATIE, 'Coupe le courant, crochète la cage, ouvre le quai et file avec leur fourgon rose. Ramène-le ici !'],
      ]),
      goto('entrepot', 'Allez à l’entrepôt du quai et entrez (E devant la porte).', { onFoot: true, radius: 3 }),
      custom({
        update(m, dt, g) {
          const v = g.player.vehicle;
          m.setBlip(g.world.pois.entrepot, 3);
          g.hud.objective('Dans l’entrepôt : coupez le courant, crochetez la cage, ouvrez le quai et partez avec le fourgon Sucrerouge.');
          if (v && v.type === 'utilitaire' && v.paint === SR_PINK) { v.mission = true; m.own(v); m.d.van = v; return true; }
          return false;
        },
      }),
      custom({
        start(m, g) {
          g.hud.toast('Madame a envoyé ses gros bras : deux berlines noires vous prennent en chasse !');
          m.d.chasers = [roadSpot(g, g.player.x, g.player.z, 60, 100), roadSpot(g, g.player.x, g.player.z, 70, 120)].map((sp) => chaseCar(g, m, sp));
        },
        update: () => true,
      }),
      goto('tatie', 'Ramenez le fourgon chez Tatie Rose (semez ou détruisez les berlines noires).', { vehicleRef: 'van' }),
      dialog([
        [TATIE, 'Des caisses entières de pralines roses ! Lyon va en manger jusqu’à Noël.'],
        [TATIE, 'Madame est fichue, et elle le sait. Gnafron prépare un mandat d’arrêt. Ne t’éloigne pas.'],
      ]),
    ],
    check(m, g) {
      const dt = tick(m, g);
      for (const v of m.d.chasers || []) driveBy(g, v, dt);
      if (m.d.van && m.d.van.dead) return 'Le fourgon est détruit, et les pralines avec.';
      return null;
    },
  },
  {
    id: 'm10', title: 'La chute de Madame Sucrerouge', reward: 20000,
    steps: [
      dialog([
        [TATIE, 'Ça y est : Gnafron a son mandat. Madame a vidé son coffre et file en voiture de sport, rose bonbon.'],
        [TATIE, 'Deux berlines de gros bras l’escortent. Arrête-la avant qu’elle ne quitte Lyon.'],
        [TATIE, 'Vivante, Nicolito ! Je veux la voir répondre de ses pralines au colorant devant un juge.'],
      ]),
      custom({
        start(m, g) {
          const pl = g.player;
          const spot = roadSpot(g, pl.x, pl.z, 120, 180, 3);
          const boss = spawnCar(g, m, 'sportive', spot, SR_PINK);
          const md = spawnPed(g, m, boss.x, boss.z, MADAME_OUTFIT, 150);
          md.name = MADAME;
          md.inVehicle = boss; boss.driver = md;
          boss.ai = new Driver(boss, { mode: 'cruise', cruise: 14 });
          m.d.boss = boss; m.d.madame = md; m.d.goons = [];
          m.d.escorts = [roadSpot(g, boss.x, boss.z, 12, 30), roadSpot(g, boss.x, boss.z, 14, 34)].map((sp) => chaseCar(g, m, sp));
          m.d.spotted = false;
        },
        update: () => true,
      }),
      custom({
        update(m, dt, g) {
          const v = m.d.boss, md = m.d.madame, pl = g.player;
          const d = dist(v.x, v.z, pl.x, pl.z);
          if (!m.d.spotted && d < 45) { m.d.spotted = true; v.ai.mode = 'flee'; v.ai.cruise = 17; g.hud.toast('Madame vous a vu ! Elle écrase l’accélérateur.'); }
          m.setBlip(v, 2.5);
          g.hud.objective('Arrêtez la voiture de Madame Sucrerouge : abîmez-la ou crevez ses pneus. Vivante !');
          g.hud.progress('Voiture de Madame', v.health / v.maxHealth);
          if (v.health < v.maxHealth * 0.45 || v.flat || v.dead) {
            g.hud.progress(null);
            v.ai = null; v.driver = null; v.burnTimer = 0;
            md.inVehicle = null;
            const q = v.doorPoint(1);
            if (!g.grid.blocked(q.x, q.z)) { md.x = q.x; md.z = q.z; }
            md.brain = (p, dt2) => { p.speed = 0; p.anim = 'hands'; p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 4, dt2); };
            g.hud.toast('Madame Sucrerouge sort de sa voiture, les mains en l’air. Ses gros bras, eux, sortent les armes !');
            for (const e of m.d.escorts) if (!e.dead && dist(e.x, e.z, v.x, v.z) < 90) bail(g, m, e, m.d.goons);
            return true;
          }
          return false;
        },
      }),
      custom({
        update(m, dt, g) {
          for (const e of m.d.escorts) if (!e.dead && e.ai && dist(e.x, e.z, m.d.boss.x, m.d.boss.z) < 40) bail(g, m, e, m.d.goons);
          const goons = m.d.goons.filter((p) => !p.dead);
          if (!goons.length) return true;
          m.setBlip(goons[0], 1.5);
          g.hud.objective(`Neutralisez les gros bras de Madame (encore ${goons.length}).`);
          return false;
        },
      }),
      goto((g) => g.missions.active.d.madame, 'Approchez-vous de Madame Sucrerouge.', { onFoot: true, radius: 2.4 }),
      custom({
        start(m, g) {
          const md = m.d.madame;
          const spot = roadSpot(g, md.x, md.z, 8, 25);
          const v = new Vehicle('police', spot.x, spot.z, g.traffic.roadDir(spot.x, spot.z));
          v.mission = true; v.siren = true;
          g.addVehicle(v); m.own(v);
        },
        update: () => true,
      }),
      dialog([
        [MADAME, 'Très bien, très bien… Vous avez gagné, petit pâtissier de quatre sous.'],
        [MADAME, 'Mais retenez ceci : à Lyon, la praline, c’était MOI.'],
        [GNAFRON, 'Madame Sucrerouge, vous êtes en état d’arrestation. Pour corruption… et pour crime contre la praline.'],
        [TATIE, 'Nicolito ! Viens, la tarte est encore tiède. Ce soir, tout Lyon est invité à la pâtisserie !'],
      ]),
    ],
    check(m, g) {
      const dt = tick(m, g);
      if (m.d.madame && m.d.madame.dead) return 'Madame Sucrerouge est morte : Gnafron la voulait vivante.';
      if (m.d.boss && m.step === 2) {
        for (const e of m.d.escorts) driveBy(g, e, dt, m.d.boss);
        if (dist(m.d.boss.x, m.d.boss.z, g.player.x, g.player.z) > 330) return 'Madame Sucrerouge vous a échappé.';
      }
      return null;
    },
    finale: true,
  },
];

export class MissionSystem {
  constructor(game) {
    this.game = game;
    this.index = 0;
    this.active = null;
    this.blip = null;
    this.giverMarker = null;
    this.blipMarker = markerMesh(0xe0559a);
    this.blipMarker.visible = false;
    game.scene.add(this.blipMarker);
  }

  init(index) {
    this.index = index;
    const g = this.game;
    this.giverMarker = markerMesh(0xe0559a);
    const p = g.world.pois.tatie;
    this.giverMarker.position.set(p.x, 0, p.z);
    g.scene.add(this.giverMarker);
  }

  get giver() { return this.game.world.pois.tatie; }

  start(i) {
    const def = MISSIONS[i];
    const g = this.game;
    this.active = {
      def, step: -1, d: {}, owned: [],
      setBlip: (p, r = 3) => { this.blip = p ? { x: p.x, z: p.z, r } : null; },
      clearBlip: () => { this.blip = null; },
      own: (o) => this.active.owned.push(o),
    };
    g.hud.big(def.title, `Mission ${i + 1} / ${MISSIONS.length}`, 3);
    this.next();
  }

  next() {
    const m = this.active, g = this.game;
    m.step++;
    g.hud.progress(null);
    if (m.step >= m.def.steps.length) { this.complete(); return; }
    const s = m.def.steps[m.step];
    if (s.start) s.start(m, g);
  }

  cleanup(keepVehicles = false) {
    const m = this.active, g = this.game;
    if (!m) return;
    if (m.d.offShot) m.d.offShot();
    for (const o of m.owned) {
      if (o.kind !== undefined && o.mesh) { if (o.active) g.pickups.remove(o); continue; }
      if (o.def) { // vehicle
        o.mission = false;
        if (!keepVehicles && o !== g.player.vehicle) g.removeVehicle(o);
        continue;
      }
      if (o.h) { o.persistent = false; if (!keepVehicles && !o.inVehicle) o.remove(); }
    }
    g.hud.subtitle(null);
    g.hud.progress(null);
    g.hud.timer(null);
    g.hud.objective('');
    this.blip = null;
    this.active = null;
  }

  complete() {
    const m = this.active, g = this.game;
    const def = m.def;
    this.cleanup(true);
    this.index = Math.max(this.index, MISSIONS.indexOf(def) + 1);
    g.addMoney(def.reward);
    g.audio.pass();
    g.hud.big('MISSION RÉUSSIE', `${def.title} · +${def.reward.toLocaleString('fr-FR')} €`, 4);
    g.persist();
    g.events.emit('missionComplete', def);
    if (def.finale) setTimeout(() => g.hud.credits(g), 4500);
  }

  fail(reason) {
    const g = this.game;
    if (!this.active) return;
    g.audio.fail();
    g.hud.big('MISSION ÉCHOUÉE', reason, 4);
    this.cleanup(false);
  }

  update(dt) {
    const g = this.game, pl = g.player;
    // Giver marker.
    const giverOn = !this.active && this.index < MISSIONS.length;
    this.giverMarker.visible = giverOn;
    if (giverOn) {
      this.giverMarker.userData.arrow.rotation.y += dt * 2;
      const p = this.giver;
      if (dist(pl.x, pl.z, p.x, p.z) < 2.5 && !pl.vehicle && !pl.dead) {
        if (g.police.wanted > 0) g.hud.help('Semez d’abord la police avant de voir Tatie Rose.');
        else if (g.interiors.lieux.has('tatie')) { /* the mission is given inside the pâtisserie */ }
        else {
          g.hud.help(`E : mission « ${MISSIONS[this.index].title} »`);
          if (g.input.hit('KeyE')) this.start(this.index);
        }
      }
    }
    const m = this.active;
    if (m) {
      const def = m.def;
      if (def.check) {
        const fail = def.check(m, g);
        if (fail) { this.fail(fail); return; }
      }
      const s = def.steps[m.step];
      if (s && s.update(m, dt, g)) this.next();
    }
    // World marker on the blip (not on moving targets).
    const b = this.blip;
    if (b && this.active) {
      this.blipMarker.visible = true;
      this.blipMarker.position.set(b.x, 0, b.z);
      const s = Math.max(0.6, b.r / 1.4);
      this.blipMarker.scale.set(s, 1, s);
      this.blipMarker.userData.arrow.rotation.y += dt * 2;
    } else this.blipMarker.visible = false;
  }
}
