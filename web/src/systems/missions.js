// The story: Nicolito, out of prison, steals Pralus pralines in Lyon and
// sells them on through Lulu, an old fence who runs a bar near the Palais
// de la Bourse. Act I (five missions) builds the racket; act II (five more)
// takes the city's black market from the Baron. Missions are built from
// small reusable steps.

import { Vehicle } from '../entities/vehicle.js';
import { Driver } from './traffic.js';
import { Ped } from './peds.js';
import { markerMesh } from './pickups.js';
import { T } from '../world/grid.js';
import { dist, rand, dampAngle } from '../util.js';

const LULU = 'Lulu';
const BARON = 'Le Baron';
const VIDAL = 'Commissaire Vidal';
// The Baron's colour: bottle green on his vans, his cars, his men's jackets.
export const BARON_GREEN = 0x1f3d2b;
const GOON = { skin: 0xe0ac87, hair: 0x111111, top: 0x1a1a1a, bottom: 0x1a1a1a, shoes: 0x111111, hat: null, jacket: BARON_GREEN, hairStyle: 'buzz', sleeves: 'long', legs: 'pants' };
const SELLER = { skin: 0xf1c9a5, hair: 0x4a2f1c, top: 0x2e2e2e, bottom: 0x222222, shoes: 0x3b2a1a, hat: BARON_GREEN, hairStyle: 'short', sleeves: 'long', legs: 'pants', jacket: BARON_GREEN };
const ACCOUNTANT = { skin: 0xf5d6bd, hair: 0x777777, top: 0xd0c8b8, bottom: 0x2a2a2a, shoes: 0x3b2a1a, hat: null, jacket: 0x3d3d46, hairStyle: 'short', sleeves: 'long', legs: 'pants' };
const BARON_OUTFIT = { skin: 0xe8bfa0, hair: 0x9e9e9e, top: 0xf2f2f2, bottom: 0x1c1c1c, shoes: 0x2b1a10, hat: null, hairStyle: 'short', beard: true, legs: 'pants', sleeves: 'long', jacket: 0x14241a, build: 1.12 };
// The Pralus shop assistant, dark brown uniform.
const CLERK = { skin: 0xf1c9a5, hair: 0x8a6a3c, top: 0xf5efe6, bottom: 0x2b1d14, shoes: 0x111111, hat: null, female: true, hairStyle: 'bun', legs: 'skirt', jacket: 0x3b2417 };

// Stolen praline boxes go into the stock that Lulu buys (see stock.js).
const addStock = (g, n, why) => { g.stock.add(n); if (why) g.hud.toast(`${why} : +${n} boîtes de pralines volées (stock : ${g.stock.count}).`); };
const stockStep = (n, why) => ({ type: 'instant', start(m, g) { addStock(g, n, why); }, update: () => true });

// ---- Step builders --------------------------------------------------------
const dialog = (lines) => ({
  type: 'dialog',
  start(m) { m.d.line = -1; m.d.t = 0; },
  update(m, dt, g) {
    m.d.t -= dt;
    // (Space only standing still: it jumps, and it is the handbrake)
    const pl = g.player, still = !pl.vehicle && pl.speed < 0.5;
    if (m.d.line >= 0) g.hud.offer(still ? 'Espace' : 'Entrée', 'passer', true);
    if (m.d.t <= 0 || g.input.take('Enter') || (still && g.input.take('Space'))) {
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
  where, // (safeGround.audit: every place to go to is joined to the streets)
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
  where,
  start(m, g) {
    const p = at(g, where), G = g.grid;
    const q = G.findNearest(p.x, p.z, (t, ix, iz) => (t === T.OPEN || t === T.PLAZA || t === T.ROAD) && (!G.reach || G.reach[iz * G.w + ix] === 1), 40) || p;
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

// A checkpoint: failed later on, the mission can be taken up again at this
// step (MissionSystem.save, ui/retry.js), as he was when he got to it.
//  what: the line under « Reprendre au point de contrôle »;
//  keep(m, g): facts of the scene to note then (a place, not an object);
//  back(m, g, kept): the actors met before this step, set up again.
// (His car, the mission's van when he is at its wheel, his stars, guns,
// money and the time left are noted for every checkpoint.)
const save = (what, step, { keep = null, back = null } = {}) => ({ ...step, save: { what, keep, back } });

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
  const sight = opts.sight ?? 22, how = { acc: opts.acc ?? 0.2, rate: opts.rate ?? [0.5, 1.1], cover: opts.cover };
  const brain = (p, dt) => {
    const g = p.game, pl = g.player;
    if (!p.alerted) {
      p.anim = 'idle'; p.speed = 0;
      if ((dist(p.x, p.z, pl.x, pl.z) < sight && g.grid.lineOfSight(p.x, p.z, pl.x, pl.z)) || p.hurtBy || m.d.alarm) { p.alerted = true; m.d.alarm = true; p.shootCd = rand.range(0.4, 1.2); }
      else { if (p.post !== undefined) p.heading = dampAngle(p.heading, p.post, 3, dt); return; }
    }
    g.tactics.fight(p, dt, how); // (from cover, round the side, out of his sight when hurt)
  };
  // (shot down, he fights on from the ground once alerted: systems/downed.js)
  brain.armed = (p) => !!p.alerted;
  return brain;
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

// The Baron's sports car at spot, two cars of his men around it.
function baronConvoy(m, g, spot) {
  const boss = spawnCar(g, m, 'sportive', spot, BARON_GREEN);
  const b = spawnPed(g, m, boss.x, boss.z, BARON_OUTFIT, 150);
  b.name = BARON;
  b.inVehicle = boss; boss.driver = b;
  boss.ai = new Driver(boss, { mode: 'cruise', cruise: 14 });
  m.d.boss = boss; m.d.baron = b; m.d.goons = [];
  m.d.escorts = [roadSpot(g, boss.x, boss.z, 12, 30), roadSpot(g, boss.x, boss.z, 14, 34)].map((sp) => chaseCar(g, m, sp));
  m.d.spotted = false;
}

// His car stopped: out, hands up, and his men with their guns out.
function baronOut(m, g) {
  const v = m.d.boss, b = m.d.baron, pl = g.player;
  g.hud.progress(null);
  v.ai = null; v.driver = null; v.burnTimer = 0;
  b.inVehicle = null;
  const q = v.doorPoint(1);
  if (!g.grid.blocked(q.x, q.z)) { b.x = q.x; b.z = q.z; }
  b.brain = (p, dt) => { p.speed = 0; p.anim = 'hands'; p.heading = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 4, dt); };
  g.hud.toast('Le Baron sort de sa voiture, les mains en l’air. Ses gros bras, eux, sortent les armes !');
  for (const e of m.d.escorts) if (!e.dead && dist(e.x, e.z, v.x, v.z) < 90) bail(g, m, e, m.d.goons);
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
    id: 'm1', title: 'Sortie de Corbas', reward: 500,
    steps: [
      dialog([
        [LULU, 'Nicolito. Trois ans à Corbas et toujours la même tête de voyou. Assieds-toi, je te sers un blanc.'],
        [LULU, 'Tu connais Pralus ? La praline rose, la Praluline. À Noël, les gens font la queue sur le trottoir pour une brioche.'],
        [LULU, 'Moi, j’ai des acheteurs à Paris, à Genève, jusqu’à Hong Kong. Ils paient trois fois le prix, et sans facture.'],
        [LULU, 'Un camion de Roanne décharge leurs cartons à l’entrepôt du quai. Pique une bagnole et ramène-m’en une caisse. Qu’on voie si t’as encore la main.'],
      ]),
      save('Trouver une voiture', steal('Trouvez une voiture : approchez-vous et appuyez sur F.')),
      goto('entrepot', 'Allez à l’entrepôt du quai.', { vehicle: true, needCar: 'Trouvez une voiture.' }),
      save('À l’entrepôt du quai', pickupAt('crate', 'entrepot', 'Volez la caisse de pralines.', 'crate')),
      goto('comptoir', 'Rapportez la caisse à Lulu, au Comptoir du Palais.', { radius: 3 }),
      dialog([
        [LULU, 'Quarante ballotins de pralines roses. Demain matin, ils sont dans une vitrine de l’avenue Montaigne.'],
        [LULU, 'Voilà ta part. Et la prochaine fois que tu piques des pralines, apporte-les-moi : je t’en donne un bon prix.'],
      ]),
      stockStep(6, 'Lulu vous laisse quelques boîtes à revendre'),
    ],
  },
  {
    id: 'm2', title: 'Braquage rue de Brest', reward: 1500,
    steps: [
      custom({
        start(m, g) {
          if (!g.player.hasWeapon('pistol')) { g.player.giveWeapon('pistol', 36); g.hud.toast('Lulu fait glisser un pistolet « Gone 9 » sous le comptoir.'); }
        },
        update: () => true,
      }),
      dialog([
        [LULU, 'La boutique Pralus de la rue de Brest, au 32. En décembre, la caisse déborde et la réserve est pleine à craquer.'],
        [LULU, 'Tu entres, tu montres ton flingue à la vendeuse, tu prends la caisse et le sac de pralines.'],
        [LULU, 'Pas de cadavre : un braquage propre, ça fait moins de bruit dans Le Progrès. Et si les flics débarquent, passe par les traboules.'],
      ]),
      save('Sur le chemin de la boutique', custom({
        start(m, g) {
          const p = g.world.pois.pralus;
          const ped = new Ped(g, p.x + p.nx * 1.2, p.z + p.nz * 1.2, { persistent: true, outfit: CLERK });
          ped.state = 'idle';
          ped.heading = Math.atan2(p.nx, p.nz);
          g.peds.list.push(ped);
          m.d.clerk = ped;
          m.own(ped);
        },
        update: () => true,
      })),
      goto('pralus', 'Allez à la boutique Pralus, 32 rue de Brest.', { onFoot: true, radius: 6 }),
      custom({
        start(m) { m.d.hold = 0; },
        update(m, dt, g) {
          const c = m.d.clerk, pl = g.player;
          m.setBlip(c, 1);
          if (c.dead || m.d.hold >= 3.5) {
            g.hud.progress(null);
            g.pickups.dropCash(c.x, c.z, 0);
            m.d.bagAt = { x: c.x - g.world.pois.pralus.nx * 0.2, z: c.z - g.world.pois.pralus.nz * 0.2 };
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
      pickupAt('bag', (g) => g.missions.active.d.bagAt, 'Ramassez la caisse et le sac de pralines.', 'bag'),
      custom({ start(m, g) { g.addMoney(800); g.hud.toast('+800 € de la caisse'); addStock(g, 20, 'Le sac'); }, update: () => true }),
      save('La caisse en poche, la police aux trousses', lose('Semez la police (astuce : une traboule, touche E devant une porte « Traboule »).')),
      goto('comptoir', 'Retournez au Comptoir du Palais.'),
      dialog([
        [LULU, 'Huit cents balles et vingt boîtes de pralines roses. Pas mal pour un samedi.'],
        [LULU, 'Garde les boîtes, je te les rachète quand tu veux. Au comptoir, demande-moi d’écouler la marchandise.'],
      ]),
    ],
  },
  {
    id: 'm3', title: 'La tournée', reward: 2000,
    steps: [
      dialog([
        [LULU, 'La marchandise de la rue de Brest, ça ne se garde pas. J’ai trois acheteurs qui attendent leurs cartons.'],
        [LULU, 'Le boulanger du Bon Pain, Marcel à l’Arsenal et le garage de Gerland. Ils revendent sous le manteau.'],
        [LULU, 'La camionnette est garée devant. Doucement : une praline cassée ne se vend pas. Et tu as trois minutes et demie, mes clients n’aiment pas attendre.'],
      ]),
      save('La camionnette de Lulu', custom({
        start(m, g) {
          const p = g.world.pois.comptoir;
          const spot = g.grid.findNearest(p.x, p.z, (t, ix, iz) => t === T.ROAD && g.grid.distEdge[iz * g.grid.w + ix] >= 2.5, 60);
          const v = new Vehicle('utilitaire', spot.x, spot.z, g.traffic.roadDir(spot.x, spot.z), 0xf2f2f2);
          v.mission = true;
          g.addVehicle(v);
          m.d.van = v;
          m.own(v);
        },
        update: () => true,
      })),
      steal('Montez dans la camionnette de Lulu.', 'van'),
      custom({ start(m, g) { m.d.deadline = g.time + 210; }, update: () => true }),
      goto('boulangerie', 'Livrez le boulanger du Bon Pain (il paie en liquide).', { vehicleRef: 'van' }),
      custom({ start(m, g) { g.addMoney(150); g.hud.toast('Vente 1/3 : le boulanger compte ses billets. +150 €'); }, update: () => true }),
      save('Deuxième livraison', goto('armurerie', 'Livrez Marcel, à l’Arsenal du Rhône.', { vehicleRef: 'van' })),
      custom({ start(m, g) { g.addMoney(150); g.hud.toast('Vente 2/3 : Marcel ne pose pas de questions. +150 €'); }, update: () => true }),
      save('Dernière livraison', goto('garage', 'Livrez le garage de Gerland.', { vehicleRef: 'van' })),
      custom({ start(m, g) { g.addMoney(150); g.hud.toast('Vente 3/3 : le garagiste charge les cartons dans un coffre. +150 €'); m.d.deadline = null; }, update: () => true }),
      goto('comptoir', 'Ramenez la camionnette au Comptoir du Palais.', { vehicleRef: 'van' }),
      dialog([[LULU, 'Tout est parti. Tu vois, la praline, c’est mieux que la came : les chiens ne la reniflent pas, et les juges en mangent.']]),
    ],
    check(m, g) {
      const v = m.d.van;
      if (v && (v.dead || v.health < v.maxHealth * 0.4)) return 'La marchandise est en miettes !';
      if (m.d.deadline && g.time > m.d.deadline) return 'Trop tard : les acheteurs sont partis.';
      if (m.d.deadline) g.hud.timer(m.d.deadline - g.time);
      if (v && m.step >= 3 && v.health < v.maxHealth) g.hud.progress('État de la marchandise', (v.health / v.maxHealth - 0.4) / 0.6);
      return null;
    },
  },
  {
    id: 'm4', title: 'Le coursier', reward: 2500,
    steps: [
      dialog([
        [LULU, 'J’ai un gars chez le transporteur. Chaque semaine, un coursier porte aux boutiques le planning du fourgon blindé.'],
        [LULU, 'Jours, heures, itinéraire : le fourgon qui ramasse la recette des fêtes et livre le stock de Noël.'],
        [LULU, 'Le coursier vient de passer en scooter. Arrête-le et récupère la sacoche. Comme tu veux.'],
      ]),
      save('À la poursuite du coursier', custom({
        start(m, g) {
          const pl = g.player;
          let spot = null;
          for (let k = 0; k < 60 && !spot; k++) {
            const a = rand() * Math.PI * 2, r = rand.range(45, 80);
            const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
            if (g.grid.type(x, z) === T.ROAD && g.grid.distE(x, z) >= 2) spot = { x, z };
          }
          spot = spot || g.grid.findNearest(pl.x, pl.z, (t) => t === T.ROAD, 80);
          const v = new Vehicle('scooter', spot.x, spot.z, g.traffic.roadDir(spot.x, spot.z), 0x2b2b2b);
          v.mission = true;
          v.ai = new Driver(v, { mode: 'flee', cruise: 13 });
          const d = new Ped(g, v.x, v.z, { persistent: true, outfit: { skin: 0xe0ac87, hair: 0x111111, top: 0xf57c00, bottom: 0x222222, shoes: 0x111111, hat: 0x212121 } });
          d.inVehicle = v;
          v.driver = d;
          g.peds.list.push(d);
          g.addVehicle(v);
          m.d.scooter = v; m.d.courier = d;
          m.own(v); m.own(d);
        },
        update: () => true,
      })),
      custom({
        update(m, dt, g) {
          const v = m.d.scooter, d = m.d.courier;
          m.setBlip(v, 2);
          g.hud.objective('Arrêtez le coursier (tirez ou percutez son scooter).');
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
      pickupAt('briefcase', (g) => g.missions.active.d.caseAt, 'Ramassez la sacoche.', 'case'),
      save('La sacoche en main', lose()),
      goto('comptoir', 'Rapportez la sacoche à Lulu.'),
      dialog([
        [LULU, 'Jeudi, quinze heures. Le fourgon fait le tour de la Presqu’île avec la recette de toutes les boutiques de la ville.'],
        [LULU, 'Et à l’arrière, les cartons de Noël. On ne laisse pas passer ça.'],
      ]),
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
        [LULU, 'C’est le jour. Le fourgon blindé tourne sur la Presqu’île : la recette des fêtes et des tonnes de pralines.'],
        [LULU, 'Les convoyeurs sont armés et le blindage est épais. Passe chez Marcel si t’as besoin de puissance de feu.'],
        [LULU, 'Fais-le sauter, prends le magot et file à ta planque. Je m’occupe de la marchandise.'],
      ]),
      save('Le fourgon tourne sur la Presqu’île', custom({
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
            if (veh === v && !m.d.attacked) { m.d.attacked = true; if (v.ai) { v.ai.mode = 'flee'; v.ai.cruise = 14; } g.police.setWanted(Math.max(3, g.police.wanted), v.x, v.z); }
          });
        },
        update: () => true,
      })),
      custom({
        update(m, dt, g) {
          const v = m.d.van;
          m.setBlip(v, 2.5);
          g.hud.objective(m.d.attacked ? 'Détruisez le fourgon blindé !' : 'Trouvez et détruisez le fourgon blindé.');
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
      pickupAt('bag', (g) => g.missions.active.d.goldAt, 'Ramassez le magot !', 'gold'),
      stockStep(40, 'Les cartons de Noël du fourgon'),
      save('Le magot dans le sac', wanted(4)),
      lose('Semez la police : quatre étoiles, un hélicoptère vous survole !'),
      save('Le retour à la planque', goto('planque', 'Rentrez à votre planque.')),
      dialog([
        [LULU, 'Le magot et quarante cartons de pralines. Ta part est sous le lit. Le reste, je le blanchis.'],
        [LULU, 'Mais t’as marché sur les plates-bandes de quelqu’un. Le Baron tient le marché noir du luxe à Lyon : truffes, champagne, foie gras.'],
        [LULU, 'Et maintenant, il veut la praline. Il va venir. Repasse au bar quand t’auras dormi.'],
      ]),
    ],
  },
  // ---- Act II: la guerre contre le Baron --------------------------------------
  {
    id: 'm6', title: 'Concurrence déloyale', reward: 3000,
    steps: [
      dialog([
        [LULU, 'Ça n’a pas traîné. Les camionnettes vertes du Baron vendent des fausses pralines Pralus, du sucre et du colorant dans des boîtes copiées.'],
        [LULU, 'À moitié prix, devant la boulangerie, l’hôpital et le garage. Il nous coupe l’herbe sous le pied.'],
        [LULU, 'Marcel t’a préparé des cocktails « Beaujolais ». Brûle-les. Les vendeurs, laisse-les courir : je veux qu’ils racontent tout au Baron.'],
      ]),
      save('Les trois camionnettes du Baron', custom({
        start(m, g) {
          g.player.giveWeapon('molotov', 4);
          g.hud.toast('Marcel vous a laissé 4 cocktails « Beaujolais » (Tab : roue des armes, clic : lancer).');
          m.d.vans = [];
          for (const id of ['boulangerie', 'hopital', 'garage']) {
            const p = g.world.pois[id];
            const v = spawnCar(g, m, 'utilitaire', roadSpot(g, p.x, p.z, 6, 35), BARON_GREEN);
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
          g.hud.objective(`Détruisez les camionnettes du Baron (${3 - left.length} / 3) : un cocktail (clic) ou des balles dans le moteur.`);
          return false;
        },
      })),
      save('Les camionnettes en cendres', wanted(2)),
      lose(),
      goto('comptoir', 'Retournez au Comptoir du Palais.'),
      dialog([[LULU, 'Trois camionnettes en cendres. Le Baron a reçu le message. Mais il a un comptable, et ce comptable tient des livres…']]),
    ],
  },
  {
    id: 'm7', title: 'Le comptable', reward: 4000,
    steps: [
      dialog([
        [LULU, 'Le comptable du Baron, Gérard Ponce, tient le grand livre : pots-de-vin, sociétés écrans, tout.'],
        [LULU, 'Il déjeune place Bellecour, au pied de la statue, avec trois gardes du corps. De près, ils te verront venir.'],
        [LULU, 'Prends le fusil de Marcel. Les gardes d’abord, de loin. Et le comptable vivant : c’est lui qui a le livre.'],
      ]),
      save('Le rendez-vous de Bellecour', custom({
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
      })),
      goto((g) => g.missions.active.d.vantage, 'Postez-vous à bonne distance du rendez-vous (repère).', { onFoot: true, radius: 5 }),
      save('En position, au fusil', custom({
        update(m, dt, g) {
          const alive = m.d.guards.filter((p) => !p.dead && !p.downed);
          // A guard going down does not go unnoticed for long.
          if (alive.length < 3) { m.d.downT = (m.d.downT || 0) + dt; if (m.d.downT > 1.2) m.d.alarm = true; }
          if (!alive.length || m.d.alarm) return true;
          m.setBlip(alive[0], 1.5);
          g.hud.objective(`Éliminez les gardes du corps au fusil (${3 - alive.length} / 3). Le comptable doit rester en vie.`);
          return false;
        },
      }), { back: (m, g) => m.def.steps[1].start(m, g) }),
      custom({
        start(m, g) {
          const acc = m.d.acc, car = m.d.car;
          g.hud.toast('Le comptable panique et court vers sa berline noire !');
          acc.brain = (p, dt) => {
            if (p.inVehicle) return;
            g.tactics.travel(p, car.x, car.z, dt, 5);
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
      save('Le grand livre en main', lose()),
      goto('comptoir', 'Rapportez le grand livre à Lulu.'),
      dialog([
        [LULU, 'Regarde-moi ça : « Brigade du Rhône, 2 000 € par mois. » Le Baron arrose des flics.'],
        [LULU, 'Ce livre vaut de l’or, à condition de le vendre à la bonne personne.'],
      ]),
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
        [LULU, 'Le commissaire Vidal veut la peau du Baron depuis dix ans. Il est prêt à fermer les yeux sur pas mal de choses pour ce livre.'],
        [LULU, 'Mais les ripoux du Baron sont déjà sur ta piste. Toute la brigade, barrages et herses compris.'],
        [LULU, 'Ne t’arrête pas pour les semer : fonce au commissariat et remets le livre à Vidal en main propre.'],
      ]),
      save('La brigade aux trousses', wanted(4)),
      custom({ start(m, g) { g.hud.toast('Radio police : « C’est Nicolito qui a le livre. Arrêtez-le, mort ou vif. »'); }, update: () => true }),
      goto('commissariat', 'Foncez au commissariat remettre le grand livre au commissaire Vidal.', { radius: 5, stop: false }),
      custom({ start(m, g) { g.police.setWanted(0); g.police.clear(); g.hud.toast('Vidal sort sur le perron et rappelle ses troupes.'); }, update: () => true }),
      dialog([
        [VIDAL, 'Donne. … Bon sang. La moitié de la brigade du Rhône est payée par le Baron.'],
        [VIDAL, 'Marché conclu : je fais le ménage chez moi, et tes histoires de pralines, je n’en ai jamais entendu parler.'],
        [VIDAL, 'Le Baron garde sa marchandise dans une cage, à l’entrepôt du quai. Fais-en ce que tu veux. Et ne me rappelle pas.'],
      ]),
    ],
  },
  {
    id: 'm9', title: 'La cage', reward: 6000,
    steps: [
      dialog([
        [LULU, 'Vidal a tenu parole : ses ripoux sont en garde à vue. Le Baron n’a plus de protection.'],
        [LULU, 'Il lui reste son stock, dans sa cage à l’entrepôt du quai : ses fausses pralines, et les vraies qu’il a volées à nos acheteurs.'],
        [LULU, 'Coupe le courant, crochète la cage, ouvre le quai et file avec sa camionnette verte. Ramène-la ici.'],
      ]),
      save('En route pour l’entrepôt', goto('entrepot', 'Allez à l’entrepôt du quai et entrez (E devant la porte).', { onFoot: true, radius: 3 })),
      custom({
        update(m, dt, g) {
          const v = g.player.vehicle;
          m.setBlip(g.world.pois.entrepot, 3);
          g.hud.objective('Dans l’entrepôt : coupez le courant, crochetez la cage, ouvrez le quai et partez avec la camionnette du Baron.');
          if (v && v.type === 'utilitaire' && v.paint === BARON_GREEN) { v.mission = true; m.own(v); m.d.van = v; return true; }
          return false;
        },
      }),
      save('Au volant de la camionnette du Baron', custom({
        start(m, g) {
          g.hud.toast('Le Baron a envoyé ses gros bras : deux berlines noires vous prennent en chasse !');
          m.d.chasers = [roadSpot(g, g.player.x, g.player.z, 60, 100), roadSpot(g, g.player.x, g.player.z, 70, 120)].map((sp) => chaseCar(g, m, sp));
        },
        update: () => true,
      })),
      goto('comptoir', 'Ramenez la camionnette au Comptoir du Palais (semez ou détruisez les berlines noires).', { vehicleRef: 'van' }),
      stockStep(30, 'Le stock du Baron'),
      dialog([
        [LULU, 'Tout le stock du Baron ! Les fausses, je les brûle. Les vraies, je les vends à Paris jusqu’au Nouvel An.'],
        [LULU, 'Le Baron est fini, et il le sait. Vidal prépare un mandat. Garde ton téléphone allumé.'],
      ]),
    ],
    check(m, g) {
      const dt = tick(m, g);
      for (const v of m.d.chasers || []) driveBy(g, v, dt);
      if (m.d.van && m.d.van.dead) return 'La camionnette est détruite, et la marchandise avec.';
      return null;
    },
  },
  {
    id: 'm10', title: 'La chute du Baron', reward: 20000,
    steps: [
      dialog([
        [LULU, 'Vidal a son mandat. Le Baron a vidé ses coffres et file en voiture de sport, direction l’autoroute.'],
        [LULU, 'Deux berlines de gros bras l’escortent. Arrête-le avant qu’il ne quitte Lyon.'],
        [LULU, 'Vivant. Vidal le veut au tribunal, et un Baron en prison, c’est tout son marché qui nous revient.'],
      ]),
      save('Le Baron en fuite', custom({
        start(m, g) { baronConvoy(m, g, roadSpot(g, g.player.x, g.player.z, 120, 180, 3)); },
        update: () => true,
      })),
      custom({
        update(m, dt, g) {
          const v = m.d.boss, pl = g.player;
          const d = dist(v.x, v.z, pl.x, pl.z);
          if (!m.d.spotted && d < 45) { m.d.spotted = true; if (v.ai) { v.ai.mode = 'flee'; v.ai.cruise = 17; } g.hud.toast('Le Baron vous a vu ! Il écrase l’accélérateur.'); }
          m.setBlip(v, 2.5);
          g.hud.objective('Arrêtez la voiture du Baron : abîmez-la ou crevez ses pneus. Vivant !');
          g.hud.progress('Voiture du Baron', v.health / v.maxHealth);
          if (v.health < v.maxHealth * 0.45 || v.flat || v.dead) { baronOut(m, g); return true; }
          return false;
        },
      }),
      save('Face aux gros bras du Baron', custom({
        update(m, dt, g) {
          for (const e of m.d.escorts) if (!e.dead && e.ai && dist(e.x, e.z, m.d.boss.x, m.d.boss.z) < 40) bail(g, m, e, m.d.goons);
          const goons = m.d.goons.filter((p) => !p.dead && !p.downed);
          if (!goons.length) return true;
          m.setBlip(goons[0], 1.5);
          g.hud.objective(`Neutralisez les gros bras du Baron (encore ${goons.length}).`);
          return false;
        },
      }), {
        keep: (m) => ({ x: m.d.boss.x, z: m.d.boss.z }),
        back(m, g, at) {
          baronConvoy(m, g, at);
          m.d.boss.health = m.d.boss.maxHealth * 0.4;
          baronOut(m, g);
        },
      }),
      goto((g) => g.missions.active.d.baron, 'Approchez-vous du Baron.', { onFoot: true, radius: 2.4 }),
      custom({
        start(m, g) {
          const md = m.d.baron;
          const spot = roadSpot(g, md.x, md.z, 8, 25);
          const v = new Vehicle('police', spot.x, spot.z, g.traffic.roadDir(spot.x, spot.z));
          v.mission = true; v.siren = true;
          g.addVehicle(v); m.own(v);
        },
        update: () => true,
      }),
      dialog([
        [BARON, 'Un voleur de bonbons. Trente ans de métier, et je tombe à cause d’un voleur de bonbons.'],
        [BARON, 'Profite, petit. À Lyon, les rois ne durent jamais longtemps.'],
        [VIDAL, 'Antoine Castagne, vous êtes en état d’arrestation pour corruption de fonctionnaires, recel et association de malfaiteurs.'],
        [VIDAL, 'Toi, disparais avant que je me souvienne de ta tête.'],
        [LULU, 'Nicolito. Le Baron au trou, toute la praline de Lyon passe par nous. Bienvenue dans les affaires.'],
      ]),
    ],
    check(m, g) {
      const dt = tick(m, g);
      if (m.d.baron && m.d.baron.dead) return 'Le Baron est mort : Vidal le voulait vivant.';
      if (m.d.boss && m.step === 2) {
        for (const e of m.d.escorts) driveBy(g, e, dt, m.d.boss);
        if (dist(m.d.boss.x, m.d.boss.z, g.player.x, g.player.z) > 330) return 'Le Baron vous a échappé.';
      }
      return null;
    },
    finale: true,
  },
];

// ---- The duo's job (offered by Jo on the phone, outside the story) --------
// Nicolito and Jo take the Christmas stock of the Pralus shop rue de Brest:
// she keeps the engine running, he goes in, and on the way out they swap
// (U): she drives, he fires from the window.
const JO = 'Jo';
const pralusShop = (g) => g.interiors.shops.find((s) => s.def.id === 'pralus');
const duoCar = (g) => { const P = g.partner, v = P.p && P.p.inVehicle; return v && !v.dead ? v : null; };
export const DUO_JOB = {
  id: 'duo-pralus', title: 'Noël chez Pralus, à deux', reward: 3000, duo: true,
  // (Jo gone for good, or the car on fire before the getaway)
  check(m, g) {
    const P = g.partner;
    if (!P.active && !P.as) return 'Jo n’est plus là.';
    if (P.as && !P.active) return 'Nicolito n’est plus là.';
    return null;
  },
  steps: [
    custom({
      start(m, g) {
        if (!g.player.hasWeapon('pistol')) { g.player.giveWeapon('pistol', 36); g.hud.toast('Jo vous tend un pistolet : « Il est chargé. Évite de t’en servir. »'); }
        g.partner.keepWheel = true;
      },
      update: () => true,
    }),
    dialog([
      [JO, 'Lulu a un acheteur pour les ballotins de Noël. Et devine qui en a une réserve pleine jusqu’au plafond ? Pralus, rue de Brest.'],
      [JO, 'Le plan : tu trouves une caisse, je monte. Devant la boutique, je passe au volant et je laisse tourner le moteur.'],
      [JO, 'Toi, tu entres. La caisse, le comptoir, la réserve si t’as le temps. Pas de cadavre, la vendeuse a rien demandé.'],
      [JO, 'Tu ressors, tu montes côté passager. Et là on échange : je te laisse ma place, enfin la tienne… Bref. U. Tu comprendras.'],
    ]),
    custom({
      start(m) { m.clearBlip(); },
      update(m, dt, g) {
        const v = g.player.vehicle, P = g.partner;
        if (!v || v.def.bike || v.isBoat || v.isHeli || v.def.bus) { g.hud.objective('Trouvez une voiture (F) : Jo monte avec vous.'); return false; }
        if (!P.p || P.p.inVehicle !== v) { g.hud.objective('Attendez que Jo monte.'); return false; }
        m.d.car = v;
        return true;
      },
    }),
    goto('pralus', 'Garez-vous rue de Brest, devant Pralus.', { vehicle: true, radius: 22 }),
    custom({
      start(m) { m.clearBlip(); },
      update(m, dt, g) {
        const P = g.partner, D = P.drv;
        g.hud.objective('Descendez (F) : Jo passe au volant.');
        return !g.player.vehicle && D && D.wait && P.p && P.p.inVehicle;
      },
    }),
    custom({
      start(m, g) {
        const s = pralusShop(g);
        m.setBlip(s.door, 1.5);
        for (const t of s.B.tills) t.robbed = false;
        m.d.stock0 = g.stock.count;
      },
      update(m, dt, g) {
        const s = pralusShop(g), robbed = s.B.tills.some((t) => t.robbed);
        g.hud.objective(robbed ? 'Ressortez : Jo vous attend.' : 'Entrez chez Pralus et braquez la caisse (visez la vendeuse).');
        if (robbed && !g.interior) {
          const n = g.stock.count - m.d.stock0;
          if (n > 0) g.hud.toast(`Vous ressortez avec ${n} boîtes de pralines.`);
          return true;
        }
        return false;
      },
    }),
    custom({
      start(m) { m.clearBlip(); },
      update(m, dt, g) {
        const v = duoCar(g), pl = g.player;
        if (!v) { g.hud.objective('Rejoignez Jo.'); if (g.partner.p) m.setBlip(g.partner.p, 2); return false; }
        m.setBlip(v, 2);
        g.hud.objective('Montez côté passager (F) : Jo vient vous chercher.');
        if (pl.vehicle === v && v.driver !== 'player') { m.d.car = v; return true; }
        // (he took the wheel himself: fine too)
        if (pl.vehicle === v && v.driver === 'player') { m.d.car = v; m.d.drove = true; return true; }
        return false;
      },
    }),
    custom({
      start(m, g) { m.clearBlip(); if (!m.d.drove) g.hud.toast('U : changer de personnage. Jo prend le volant, Nicolito tire par la fenêtre.'); },
      update(m, dt, g) {
        const pl = g.player, P = g.partner;
        if (m.d.drove || (P.as && pl.vehicle && pl.vehicle.driver === 'player')) return true;
        g.hud.objective('Appuyez sur U : jouez Jo au volant.');
        return false;
      },
    }),
    lose('Semez la police (Nicolito tire par la fenêtre).'),
    goto('comptoir', 'Ramenez la marchandise au Comptoir du Palais.', { vehicle: true, radius: 8 }),
    custom({ start(m, g) { g.partner.keepWheel = false; }, update: () => true }),
    dialog([
      [LULU, 'Tiens, les deux tourtereaux. Jo au volant, Nicolito à la fenêtre, toute la Presqu’île en parle.'],
      [JO, 'On t’a pris la caisse et les ballotins. Le reste, c’est de la légende.'],
      [LULU, 'Trois mille pour vous deux. Partagez comme des grands. Et la vendeuse ?'],
      [JO, 'Elle a eu peur, c’est tout. Elle racontera ça à Noël.'],
    ]),
    stockStep(12, 'Les ballotins de Noël de la réserve'),
  ],
};

export class MissionSystem {
  constructor(game) {
    this.game = game;
    this.index = 0;
    this.active = null;
    this.blip = null;
    this.giverMarker = null;
    this.saves = null; // the checkpoints of the mission under way: { def, first, last, tries, t0 }
    this.failed = null; // the mission just lost, to be offered again
    this.blipMarker = markerMesh(0xe0559a);
    this.blipMarker.visible = false;
    game.scene.add(this.blipMarker);
  }

  init(index) {
    this.index = index;
    const g = this.game;
    this.giverMarker = markerMesh(0xe0559a);
    const p = g.world.pois.comptoir;
    this.giverMarker.position.set(p.x, 0, p.z);
    g.scene.add(this.giverMarker);
  }

  get giver() { return this.game.world.pois.comptoir; }

  start(i, def = MISSIONS[i]) {
    const g = this.game;
    // (the story is his: back to Nicolito if Jo was played)
    if (g.partner) g.partner.unswapNow();
    this.failed = null;
    this.saves = { def, first: null, last: null, tries: 0, t0: g.time };
    this.begin(def);
    g.hud.big(def.title, def.duo ? 'Un coup à deux' : `Mission ${i + 1} / ${MISSIONS.length}`, 3);
    this.next();
  }

  begin(def, step = -1) {
    this.active = {
      def, step, d: {}, owned: [],
      setBlip: (p, r = 3) => { this.blip = p ? { x: p.x, z: p.z, r } : null; },
      clearBlip: () => { this.blip = null; },
      own: (o) => this.active.owned.push(o),
    };
  }

  // ---- Checkpoints ----------------------------------------------------------
  // He got to a step marked save(): how he stands, noted.
  note(k, step) {
    const g = this.game, pl = g.player, m = this.active, S = this.saves, v = pl.vehicle;
    if (!S || S.def !== m.def || (S.last && S.last.step === k)) return; // (taken up again from here: as noted the first time)
    const car = v && v.driver === 'player' && !v.isBoat && !v.isHeli && !v.dead
      ? { type: v.type, paint: v.paint ?? null, heading: v.heading, mine: v === g.myCar.v, ref: v, key: Object.keys(m.d).find((n) => m.d[n] === v) || null } : null;
    S.last = {
      step: k, what: step.save.what, x: pl.x, z: pl.z, heading: v ? v.heading : pl.heading, yaw: g.cam.yaw,
      armor: pl.armor, ammo: JSON.stringify(pl.ammo), weapon: pl.weapon, money: g.money, stock: g.stock.count,
      wanted: g.police.wanted, left: m.d.deadline ? m.d.deadline - g.time : 0, car, kept: step.save.keep ? step.save.keep(m, g) : null,
    };
    S.first = S.first || S.last;
  }

  // The mission just lost: a promise of the checkpoint to take up (null: he
  // drops it), or null if there is nothing to offer. The screen is black.
  offer(quitText) {
    const f = this.failed, late = f && this.game.time - f.t > 90; // (an arrest that came to nothing, long ago)
    this.failed = null;
    if (!f || late) return null;
    return this.game.retry.ask(f, quitText).then((c) => (c === 'quit' ? null : f.saves[c]));
  }

  // Lost on his feet (too late, the van in pieces, the Baron gone): a
  // moment to read why, then the same offer.
  offerAlive() {
    const g = this.game;
    this.failed.busy = true;
    g.hud.fade(1, () => {
      if (!this.failed || g.player.dead) return null; // (killed meanwhile: endLife has it)
      const ask = this.offer('Continuer en ville, sans la mission');
      return ask && ask.then((S) => { if (S) g.comeBack('hopital', 0, '', null, S); });
    });
  }

  // Under the black, him already on his feet at the checkpoint, the town
  // calm (game.comeBack): the rest as it was.
  resume(S) {
    const g = this.game, pl = g.player, sv = this.saves, def = sv.def, n = sv.tries;
    sv.last = S;
    this.begin(def, S.step - 1);
    const m = this.active;
    g.money = S.money; g.stock.count = S.stock;
    pl.ammo = JSON.parse(S.ammo);
    pl.weapon = S.weapon === 'fists' || pl.ammo[S.weapon] ? S.weapon : 'fists';
    // (lost there again and again: Lulu sees to it)
    pl.health = 100; pl.armor = n > 2 ? 100 : S.armor;
    pl.heading = S.heading; g.cam.yaw = S.yaw;
    if (S.car) this.wheelAgain(m, S);
    if (S.left) m.d.deadline = g.time + Math.max(S.left, 45);
    const step = def.steps[S.step];
    if (step.save.back) step.save.back(m, g, S.kept);
    if (S.wanted) g.police.setWanted(S.wanted, pl.x, pl.z);
    g.hud.big(def.title, step.save.what, 2.5);
    if (n > 2) g.hud.toast('Lulu vous a fait passer un gilet pare-balles.');
    this.next();
  }

  // The car he was driving at the checkpoint, sound again, him at the wheel.
  wheelAgain(m, S) {
    const g = this.game, C = S.car, x = S.x, z = S.z;
    if (C.ref && !C.ref.removed) { if (C.mine) g.myCar.store(); g.removeVehicle(C.ref); }
    // (whoever drove or parked there since)
    for (const o of g.vehicles.slice()) if (o !== g.myCar.v && !o.mission && !o.isBoat && !o.isHeli && dist(o.x, o.z, x, z) < 7) g.removeVehicle(o);
    const put = (type, paint) => { const o = new Vehicle(type, x, z, C.heading, paint); g.addVehicle(o); return o; };
    // (his own, with its paint and parts)
    const v = (C.mine && g.myCar.deliver(put)) || put(C.type, C.paint);
    v.needsWire = false; v.playerOwned = true;
    if (C.key) { v.mission = true; m.d[C.key] = v; m.own(v); }
    C.ref = v;
    g.player.enterVehicle(v);
  }

  next() {
    const m = this.active, g = this.game;
    m.step++;
    g.hud.progress(null);
    if (m.step >= m.def.steps.length) { this.complete(); return; }
    const s = m.def.steps[m.step];
    if (s.save) this.note(m.step, s);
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
    const def = m.def, sv = this.saves;
    this.saves = null;
    this.cleanup(true);
    if (!def.duo) this.index = Math.max(this.index, MISSIONS.indexOf(def) + 1);
    else g.stats.duo = (g.stats.duo || 0) + 1;
    g.addMoney(def.reward);
    g.audio.pass();
    const s = Math.round(g.time - sv.t0), n = sv.tries;
    g.hud.big('MISSION RÉUSSIE', `${def.title} · +${def.reward.toLocaleString('fr-FR')} € · ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} · ${n ? `${n} reprise${n > 1 ? 's' : ''}` : 'du premier coup'}`, 5);
    g.persist();
    g.events.emit('missionComplete', def);
    if (def.finale) setTimeout(() => g.hud.credits(g), 4500);
  }

  // A dialog is on screen: Enter / Space skip lines, they must not open a door too.
  talking() {
    const m = this.active;
    return !!(m && m.def.steps[m.step] && m.def.steps[m.step].type === 'dialog');
  }

  fail(reason) {
    const g = this.game;
    if (!this.active) return;
    g.audio.fail();
    g.hud.big('MISSION ÉCHOUÉE', reason, 4);
    const S = this.saves;
    if (S && S.last) { S.tries++; this.failed = { def: S.def, reason, saves: S, t: g.time }; }
    this.cleanup(false);
  }

  update(dt) {
    const g = this.game, pl = g.player;
    const f = this.failed;
    // (dead, or in the back of the patrol car: game.endLife makes the offer)
    if (f && !f.busy && !pl.dead && !(g.arrest && g.arrest.A) && g.time - f.t > 2.4) this.offerAlive();
    // Giver marker.
    const giverOn = !this.active && this.index < MISSIONS.length;
    this.giverMarker.visible = giverOn;
    if (giverOn) {
      this.giverMarker.userData.arrow.rotation.y += dt * 2;
      const p = this.giver;
      if (dist(pl.x, pl.z, p.x, p.z) < 2.5 && !pl.vehicle && !pl.dead) {
        if (g.police.wanted > 0) g.hud.help('Semez d’abord la police avant de voir Lulu.');
        else if (g.interiors.lieux.has('comptoir')) { /* the mission is given inside the bar */ }
        else {
          g.hud.help(`E : mission « ${MISSIONS[this.index].title} »`);
          if (g.input.take('KeyE')) this.start(this.index);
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
