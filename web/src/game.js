// Game: owns the renderer, the world and every system, and runs the loop.

import * as THREE from 'three';
import { World } from './world/world.js';
import { Sky, dateKey } from './world/sky.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Player, CameraRig } from './entities/player.js';
import { collideVehicles, REST_KEY, DENTS, updateLooseDoors } from './entities/vehicle.js';
import { BodyWorld } from './systems/physics.js';
import { PedSystem } from './systems/peds.js';
import { TrafficSystem } from './systems/traffic.js';
import { ParkedCars } from './systems/parkedCars.js';
import { PoliceSystem } from './systems/police.js';
import { NewsHeli } from './systems/news.js';
import { Buskers } from './systems/buskers.js';
import { Beggars } from './systems/beggars.js';
import { Chestnuts } from './systems/chestnuts.js';
import { Market } from './systems/market.js';
import { Nightlife } from './systems/nightlife.js';
import { Tram } from './systems/tram.js';
import { Wardens } from './systems/wardens.js';
import { Breath } from './systems/breath.js';
import { Waiters } from './systems/waiters.js';
import { Parking } from './systems/parking.js';
import { PizzaDelivery } from './systems/pizza.js';
import { StreetRace } from './systems/streetRace.js';
import { CashTransit } from './systems/cashTransit.js';
import { Petanque } from './systems/petanque.js';
import { Skaters } from './systems/skaters.js';
import { CrimeScenes } from './systems/crimeScene.js';
import { Couples } from './systems/couples.js';
import { Prams } from './systems/prams.js';
import { Suitcases } from './systems/suitcases.js';
import { Viral } from './systems/viral.js';
import { Plunge } from './systems/plunge.js';
import { Downed } from './systems/downed.js';
import { Taser } from './systems/taser.js';
import { Helis } from './systems/heli.js';
import { HeliCrash } from './systems/heliCrash.js';
import { KerbBumps } from './systems/kerbBumps.js';
import { Bollards } from './systems/bollards.js';
import { Parachute } from './systems/parachute.js';
import { Fishing } from './systems/fishing.js';
import { Wardrobe } from './systems/wardrobe.js';
import { MyCar } from './systems/myCar.js';
import { Partner } from './systems/partner.js';
import { BootBodies } from './systems/bootBodies.js';
import { Pickpocket } from './systems/pickpocket.js';
import { Loot } from './systems/loot.js';
import { Deals } from './systems/deals.js';
import { Bounty } from './systems/bounty.js';
import { Racket } from './systems/racket.js';
import { Fabrique } from './systems/fabrique.js';
import { Turf } from './systems/turf.js';
import { Burglary } from './systems/burglary.js';
import { CarExport } from './systems/carExport.js';
import { Cctv } from './systems/cctv.js';
import { FireHose } from './systems/fireHose.js';
import { Stunts } from './systems/stunts.js';
import { AtmRaid } from './systems/atmRaid.js';
import { Charges } from './systems/charges.js';
import { Custody } from './systems/custody.js';
import { CarMeet } from './systems/carMeet.js';
import { Stocks } from './systems/stocks.js';
import { Armory } from './systems/armory.js';
import { BankJob } from './systems/bankJob.js';
import { JewelJob } from './systems/jewelJob.js';
import { GunLight, GunBench } from './systems/gunGear.js';
import { PoolGame } from './systems/pool.js';
import { Arrest } from './systems/arrest.js';
import { TrafficStop } from './systems/trafficStop.js';
import { FootPatrol } from './systems/footPatrol.js';
import { Protest } from './systems/protest.js';
import { Garbage } from './systems/garbage.js';
import { Scooters } from './systems/scooters.js';
import { Towing } from './systems/towing.js';
import { WeaponSystem } from './systems/weapons.js';
import { copyMods } from './systems/gunMods.js';
import { CombatSystem } from './systems/combat.js';
import { FuelLeaks } from './systems/fuel.js';
import { TearGas } from './systems/tearGas.js';
import { LampShots } from './systems/lampShots.js';
import { TreeFall } from './systems/treeFall.js';
import { Downwash } from './systems/downwash.js';
import { Wind } from './systems/wind.js';
import { Hanging } from './systems/hanging.js';
import { WindPush } from './systems/windPush.js';
import { HAIR } from './entities/hair.js';
import { Waves } from './systems/waves.js';
import { FireSpread } from './systems/fireSpread.js';
import { CoverSystem } from './systems/cover.js';
import { Tactics } from './systems/tactics.js';
import { PickupSystem } from './systems/pickups.js';
import { Stock } from './systems/stock.js';
import { MissionSystem, MISSIONS } from './systems/missions.js';
import { Effects } from './systems/effects.js';
import { Hud } from './ui/hud.js';
import { Phone } from './ui/phone.js';
import { PerfOverlay } from './ui/perf.js';
import { RetryScreen } from './ui/retry.js';
import { Graphics } from './render/graphics.js';
import { canCompress, compressScene } from './render/compress.js';
import { Warmup } from './render/warmup.js';
import { releaseAfterUpload } from './render/release.js';
import { InteriorSystem } from './systems/interiors.js';
import { SafeGround } from './systems/safeGround.js';
import { RiverSystem } from './systems/river.js';
import { PropSystem } from './systems/props.js';
import { Attractions } from './systems/attractions.js';
import { Checkpoints } from './systems/checkpoints.js';
import { WeatherSystem, WEATHER } from './systems/weather.js';
import { SpeechSystem } from './systems/speech.js';
import { Belongings } from './systems/belongings.js';
import { SmallBits } from './systems/smallBits.js';
import { Shelter } from './systems/shelter.js';
import { leaveCar } from './systems/roadRage.js';
import { PigeonSystem } from './systems/pigeons.js';
import { DogSystem } from './systems/dogs.js';
import { ShotGlass } from './systems/shotGlass.js';
import { Encounters } from './systems/encounters.js';
import { Radio, StreetRadio } from './systems/radio.js';
import { Soundscape } from './audio/soundscape.js';
import { Score } from './audio/score.js';
import { buildLampMap } from './world/groundDetail.js';
import { NightLights } from './render/nightLights.js';
import { useNeutralToneMapping } from './render/toneMap.js';
import { LampHalos } from './render/lampHalos.js';
import { T } from './world/grid.js';
import { updateHeadlightFX, CAR_MAT } from './entities/carModels.js';
import { BODY_MAT } from './entities/humanoid.js';
import { dist, rand, clamp, formatMoney, drainGrowPool } from './util.js';
import { StreetDebris } from './systems/debris.js';
import { Geysers } from './systems/geyser.js';
import { Puddles } from './systems/puddles.js';
import { Surfaces, SURF } from './systems/surfaces.js';
import { Frost } from './systems/frost.js';
import { Snow } from './systems/snow.js';
import { Glazing } from './systems/glazing.js';
import { Exhaust } from './systems/exhaust.js';
import { CarryThrow } from './systems/carryThrow.js';
import { LooseWheels } from './systems/looseWheels.js';
import { LoosePanels } from './systems/loosePanels.js';
import { BikeSpills } from './systems/bikeSpills.js';
import { TaxiService } from './systems/taxi.js';
import { RescueService, FireBrigade } from './systems/rescue.js';

const SAVE_KEY = 'gran-theft-praline-save-v1';

class Events {
  constructor() { this.map = {}; }
  on(name, fn) {
    (this.map[name] = this.map[name] || []).push(fn);
    return () => { this.map[name] = this.map[name].filter((f) => f !== fn); };
  }
  emit(name, ...args) { for (const fn of this.map[name] || []) fn(...args); }
}

// The systems put back to their quiet state when he comes back from the
// hospital or the police station (comeBack).
const RESETS = [
  'police', 'news', 'buskers', 'beggars', 'chestnuts', 'market', 'nightlife', 'tram', 'wardens', 'waiters',
  'parking', 'pizza', 'streetRace', 'cashTransit', 'petanque', 'skaters', 'crimeScenes', 'couples', 'prams',
  'suitcases', 'viral', 'plunge', 'taser', 'partner', 'bootBodies', 'pickpocket', 'loot', 'deals', 'bounty',
  'racket', 'fabrique', 'turf', 'burglary', 'carExport', 'cctv', 'hose', 'stunts', 'carMeet', 'atmRaid',
  'charges', 'armory', 'bankJob', 'jewelJob', 'gunLight', 'para', 'fishing', 'arrest', 'trafficStop',
  'footPatrol', 'protest', 'garbage', 'scooters', 'towing', 'combat', 'fuel', 'tearGas', 'lampShots',
  'treeFall', 'downwash', 'puddles', 'surfaces', 'wind', 'hanging', 'windPush', 'exhaust', 'waves',
  'fireSpread', 'cover', 'tactics',
];

export class Game {
  constructor(container) {
    // (no samples nor depth on the canvas: the scene is drawn in targets
    // that have them, see SceneComposer and drawPlain in render/graphics.js)
    this.renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Khronos PBR Neutral: keeps the colours of paint, brick and foliage as
    // a camera would, where ACES shifts hues and washes out the sky (with a
    // toe that keeps the hue of dark colours: render/toneMap.js).
    useNeutralToneMapping(this.renderer);
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 2600);
    this.input = new Input(this.renderer.domElement);
    this.audio = new Audio();
    this.events = new Events();
    this.sky = new Sky(this.scene);
    this.world = new World(this.scene);
    this.world.sky = this.sky; // the shops' hours follow its clock and calendar
    this.world.renderer = this.renderer; // (compressed textures: what the GPU reads)
    this.gfx = new Graphics(this.renderer, this.scene, this.camera, this.sky);
    this.vehicles = [];
    this.time = 0;
    this.money = 0;
    this.state = 'loading';
    this.paused = false;
    this.pauseReason = null;
    this.alarms = new Set(); // cars whose alarm is going off
    this.debris = new StreetDebris(this);
    this.geysers = new Geysers(this); // broken hydrants' columns of water
    this.puddles = new Puddles(this); // the water standing on the street: tyres, splashes
    this.surfaces = new Surfaces(this); // what the tyres roll on: grip, ruts, gravel and dust
    this.frost = new Frost(this); // frost and ice: black ice, frozen puddles, hoarfrost
    this.snow = new Snow(this); // snow: falling, settling, tracks, grip
    this.glazing = new Glazing(this); // the cars' glass: frost, snow, drops, wipers, defrosting
    this.exhaust = new Exhaust(this); // what comes out of the exhaust pipes (white plumes in the cold)
    this.downwash = new Downwash(this); // the wind under a helicopter's rotor
    this.wind = new Wind(this); // the wind over the city (gusts, litter, terraces, umbrellas)
    this.hanging = new Hanging(this); // awnings and light strings in the wind (sensors, winding in)
    this.windPush = new WindPush(this); // the wind on people, riders, vehicles, loose pieces
    this.belongings = new Belongings(this); // bags swinging, and what people let go as they fall
    this.shelter = new Shelter(this); // what the sky reaches: rain and snow stopped by roofs, awnings, cars
    // (and on long hair: entities/hair.js)
    this.hair = HAIR;
    HAIR.air = (x, y, z, o) => this.wind.air(x, y, z, o);
    this.waves = new Waves(this); // waves on the rivers (the wind's sea, the boats' wakes)
    this.fireSpread = new FireSpread(this); // burning cars setting fire to their neighbours, downwind
    this.carry = new CarryThrow(this);
    this.looseWheels = new LooseWheels(this);
    this.loosePanels = new LoosePanels(this);
    this.spills = new BikeSpills(this);
    this.taxi = new TaxiService(this);
    this.rescue = new RescueService(this);
    this.fireBrigade = new FireBrigade(this);
    this.stats = { kills: 0, copKills: 0, cars: 0, carjacks: 0, shots: 0, traboules: 0 };
    this.save = { pralines: [], outfits: [] };
    this.stash = 0; // money in the hideout's safe (kept on death or arrest)
    this.stock = new Stock(this); // stolen praline boxes, sold to Lulu
    this.confiscated = {}; // weapons seized at the police station (ammo by weapon id)
    this.god = false;
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.gfx.resize();
    });
  }

  // progress: the loading bar (ui/loadProgress.js), given each step.
  async init(progress) {
    await this.world.load(progress);
    this.grid = this.world.grid;
    await progress.step('itineraires');
    this.grid.buildNav();
    this.bits = new SmallBits(this); // spent cases, magazines, crash debris: on the ground, kicked, blown
    this.effects = new Effects(this.scene, this.bits);
    DENTS.on = (v, x, y, z, ox, oz, k, glass, lamp) => {
      if (this.interior || dist(x, z, this.player.x, this.player.z) > 90) return;
      this.effects.carDebris(v, x, y, z, ox, oz, k, glass, lamp);
    };
    // A vehicle into a wall: a shop window there gives way (shotGlass.js).
    DENTS.wheelOff = (v, i, kick) => this.looseWheels.spawn(v, i, kick);
    DENTS.panelOff = (v, d, kick, lift) => this.loosePanels.spawn(v, d, kick, lift);
    DENTS.panelBack = (d) => this.loosePanels.forget(d);
    DENTS.panelWhy = () => this.loosePanels.why;
    // A bumper sprung, falling to hang, banging on the road or torn off
    // (vehicle.js): the crack of its plastic, the knock of it.
    DENTS.bumper = (v, b, kind, k = 1) => {
      if (this.interior) return;
      const d = dist(v.x, v.z, this.player.x, this.player.z);
      if (d > 50) return;
      if (kind === 'bang') this.audio.impact('plastic', v.x, v.z, clamp(k / 5, 0.2, 0.8));
      else this.audio.impact('plastic', v.x, v.z, kind === 'pop' ? 0.5 : 0.9);
    };
    DENTS.wall = (v, k) => { if (this.shotGlass && !this.interior) this.shotGlass.ram(v, k); };
    DENTS.shatter = (v, x, y, z, ox, oz) => {
      if (this.interior || dist(x, z, this.player.x, this.player.z) > 60) return;
      this.effects.windowShatter(v, x, y, z, ox, oz);
      this.audio.glass(x, z);
    };
    // What the end of a car ran into, for the shape of the crush
    // (Vehicle.crushEnd): the grid just past that end, across its width.
    // Nothing there (another car): null. A narrow obstacle (post, trunk,
    // bollard): a post at x0; else a wall, leaning (skew) towards the side
    // that took it.
    DENTS.face = (v, sgn) => {
      // (a post just snapped off by this car: the grid no longer has it)
      if (v.faceHint && v.faceHint.t === this.time) return v.faceHint.f;
      // (a trunk there: a post, whatever its cell looks like, systems/treeFall.js)
      const tree = this.treeFall && this.treeFall.postAt(v, sgn, 0);
      if (tree) return tree;
      const gr = this.grid, c = Math.cos(v.heading), s = Math.sin(v.heading);
      let n = 0, sx = 0;
      for (let i = 0; i < 9; i++) {
        const lx = (i / 4 - 1) * v.halfW * 0.95;
        for (const e of [0.25, 0.65, 1.1]) {
          const lz = sgn * (v.halfL + e);
          if (gr.blocked(v.x + lx * c + lz * s, v.z - lx * s + lz * c)) { n++; sx += lx; break; }
        }
      }
      if (!n) return null;
      if (n <= 3) return { post: true, x0: sx / n };
      return { post: false, skew: n >= 8 ? 0 : clamp((sx / n / v.halfW) * 1.2, -0.9, 0.9) };
    };
    // What a flank ran into (Vehicle.crushSide): the grid just outside
    // that side (sd, +1 left), along the car. A narrow obstacle (post,
    // trunk): a post at z0; a long one, a wall centred at z0, hw half its
    // length; nothing (a snapped post, a body): null.
    DENTS.side = (v, sd, pz) => {
      if (v.faceHint && v.faceHint.t === this.time && v.faceHint.f && v.faceHint.f.post) return { post: true, z0: pz };
      const tree = this.treeFall && this.treeFall.postAt(v, 0, sd);
      if (tree) return tree;
      const gr = this.grid, c = Math.cos(v.heading), s = Math.sin(v.heading);
      let n = 0, sz = 0, lo = 1e9, hi = -1e9;
      for (let i = 0; i < 11; i++) {
        const lz = (i / 5 - 1) * v.halfL * 0.95;
        for (const e of [0.25, 0.65, 1.1]) {
          const lx = sd * (v.halfW + e);
          if (gr.blocked(v.x + lx * c + lz * s, v.z - lx * s + lz * c)) { n++; sz += lz; lo = Math.min(lo, lz); hi = Math.max(hi, lz); break; }
        }
      }
      if (!n) return null;
      if (n <= 2 || hi - lo < 0.9) return { post: true, z0: sz / n };
      return { post: false, z0: (lo + hi) / 2, hw: (hi - lo) / 2 + 0.3 };
    };
    // A flank caved in: whoever sat on that side takes it.
    DENTS.sideHit = (v, sd, D, kind, near, door) => {
      const pl = this.player;
      if (v === pl.vehicle && !v.def.bike) {
        const seat = v.seats && v.seats[Math.min(pl.seatIdx || 0, v.seats.length - 1)];
        const mine = seat ? Math.sign(seat.x || 1) === sd : near;
        if (mine && D > 0.12 && pl.hurt) pl.hurt((D - 0.12) * 70);
        this.cam.shake = Math.min(0.7, (this.cam.shake || 0) + D * 0.8);
        if (mine && door > 0.13 && !v.jamTold) { v.jamTold = true; this.hud.toast('Portière coincée par le choc : vous sortirez par l’autre côté.'); }
      } else if (near && D > 0.3 && v.driver && v.driver !== 'player' && !v.driver.dead) {
        v.driver.damage(Math.min(120, (D - 0.3) * 260), null, 'crash');
      }
    };
    DENTS.bag = (v) => { if (!this.interior && dist(v.x, v.z, this.player.x, this.player.z) < 40) { this.audio.noiseBurst(0.09, 600, 0.45); this.audio.noiseBurst(0.5, 2200, 0.08, 0.6, 'highpass'); } };
    DENTS.slam = (v) => { if (!this.interior && dist(v.x, v.z, this.player.x, this.player.z) < 30) this.audio.carDoor(false, v.x, v.z); };
    this.weather = new WeatherSystem(this);
    buildLampMap(this.world);
    const w = this.weather, wo = this.world;
    // The player's car lights the street for real at night (one spot light,
    // always present so shaders never recompile).
    this.headSpot = new THREE.SpotLight(0xfff2dc, 0, 55, 0.5, 0.55, 1.3);
    this.scene.add(this.headSpot, this.headSpot.target);
    this.nightLights = new NightLights(this);
    this.lampHalos = new LampHalos(this);
    this.gfx.reflHidden.push(...[wo.groundMesh, wo.deckTopMesh, wo.roadMarkings, wo.roadPaint, w.rainMesh, w.splashes, w.spray].filter(Boolean));
    this.gfx.batcher.exclude(this.gfx.reflHidden);
    this.gfx.batcher.exclude(this.gfx.waterHidden);
    // The rivers' mirror must not see the water itself (nor the rain).
    this.gfx.waterMeshes = wo.waterMeshes || null;
    this.gfx.waterHidden.push(...(wo.waterMeshes || []), ...[w.rainMesh, w.splashes, w.spray].filter(Boolean));
    // The city probe sees the streets, not the rain nor the people and cars
    // (moving, and too close to the camera: a car would reflect itself).
    this.gfx.probeHidden.push(...[w.rainMesh, w.splashes, w.spray].filter(Boolean));
    // Nor do the mirrors and the probe need the stone round the windows.
    if (wo.windowRelief) for (const l of [this.gfx.probeHidden, this.gfx.reflHidden, this.gfx.waterHidden]) l.push(wo.windowRelief.group);
    if (wo.grassTufts) for (const l of [this.gfx.probeHidden, this.gfx.reflHidden, this.gfx.waterHidden]) l.push(wo.grassTufts.group);
    // The light squares of the photographed blocks far off (sliceBlocks.js): for the main view and the rivers' mirror only.
    if (wo.sliceBlocks && wo.sliceBlocks.hautGroup) for (const l of [this.gfx.probeHidden, this.gfx.reflHidden]) l.push(wo.sliceBlocks.hautGroup);
    this.gfx.probeActors = () => [this.player.h.root, this.player.vehicle?.mesh].filter(Boolean);
    // Spawn point: first on the square (facing Louis XIV), then moved
    // between the Fnac and the McDo once the shop doors are placed.
    const bc = this.world.bellecourCenter;
    this.bellecourSpot = { x: bc.x + 16, z: bc.z + 20 };
    this.spawnPoint = { ...this.bellecourSpot };
    await progress.step('habitants');
    this.player = new Player(this, this.spawnPoint.x, this.spawnPoint.z);
    this.cam = new CameraRig(this, this.camera);
    this.cam.yaw = Math.atan2(this.spawnPoint.x - bc.x, this.spawnPoint.z - bc.z);
    this.speech = new SpeechSystem(this);
    this.peds = new PedSystem(this);
    this.bodies = new BodyWorld(this);
    this.kerbs = new KerbBumps(this); // the kerb stones the wheels meet
    this.bodies.kerbStatics = (x0, z0, size, ids) => this.kerbs.statics(x0, z0, size, ids);
    this.traffic = new TrafficSystem(this);
    this.parkedCars = new ParkedCars(this); // along the kerbs, where the photographs show them
    this.bollards = new Bollards(this); // the retractable ones at the pedestrian streets and the ZTL
    this.world.bollards = this.bollards; // (the traffic's roadHeading looks there)
    this.police = new PoliceSystem(this);
    this.news = new NewsHeli(this);
    this.buskers = new Buskers(this);
    this.beggars = new Beggars(this);
    this.chestnuts = new Chestnuts(this);
    this.market = new Market(this);
    this.nightlife = new Nightlife(this);
    this.tram = new Tram(this); // the T1 on the left bank
    this.wardens = new Wardens(this);
    this.breath = new Breath(this);
    this.waiters = new Waiters(this);
    this.parking = new Parking(this);
    this.pizza = new PizzaDelivery(this);
    this.streetRace = new StreetRace(this);
    this.cashTransit = new CashTransit(this);
    this.petanque = new Petanque(this);
    this.skaters = new Skaters(this);
    this.crimeScenes = new CrimeScenes(this);
    this.couples = new Couples(this);
    this.prams = new Prams(this);
    this.suitcases = new Suitcases(this);
    this.viral = new Viral(this);
    this.plunge = new Plunge(this);
    this.downed = new Downed(this);
    this.taser = new Taser(this);
    this.helis = new Helis(this);
    this.heliCrash = new HeliCrash(this); // whichever helicopter goes down: the spin, the fall, the wreck
    this.para = new Parachute(this); // out of the helicopter in flight: free fall, canopy, landing
    this.fishing = new Fishing(this); // a rod over the parapet of the quais
    this.wardrobe = new Wardrobe(this); // his clothes: the city's clothes shops, the wardrobe at home
    this.myCar = new MyCar(this);
    this.partner = new Partner(this);
    this.bootBodies = new BootBodies(this);
    this.pickpocket = new Pickpocket(this);
    this.loot = new Loot(this);
    this.deals = new Deals(this); // street deals of the stolen pralines
    this.bounty = new Bounty(this); // Lulu's bad debts: bounty hunting
    this.racket = new Racket(this); // protection money from the shopkeepers
    this.fabrique = new Fabrique(this); // the dragée workshop: a business to buy and run
    this.turf = new Turf(this); // the war of the quarters: gang turf to take and hold
    this.burglary = new Burglary(this); // night burglaries of the city's flats, fenced by Sami
    this.carExport = new CarExport(this); // Sami's export orders: cars of a body and a colour, delivered intact
    this.cctv = new Cctv(this); // the city's video surveillance centre: real cameras, faces and plates on file
    this.hose = new FireHose(this); // a fire engine's roof monitor, its tank and hydrants, the CTA's calls
    this.stunts = new Stunts(this); // stunt jumps off the ramps of Lyon, slow motion, stunt bonuses
    this.stocks = new Stocks(this); // the Paris market on the phone, moved by his jobs, Édouard's tips
    this.atmRaid = new AtmRaid(this); // the banks' cash machines: gas attacks, skimmers, cloned cards
    this.charges = new Charges(this); // plastic explosive that sticks, the radio detonator
    this.custody = new Custody(this); // after an arrest: the cell, the hearing, the prisoner van
    this.carMeet = new CarMeet(this); // night car meets and rodeos: shows, drift contest, police raids
    this.armory = new Armory(this); // what he carries, the rest in the boot (GTA 6)
    this.bankJob = new BankJob(this); // the take of a bank job, until the police lose him
    this.jewelJob = new JewelJob(this); // the jewels of a smash and grab, until the fence buys them
    this.gunLight = new GunLight(this); // the tactical light on his gun (L)
    this.gunBench = new GunBench(this); // Marcel's bench: accessories and finishes
    this.pool = new PoolGame(this); // the pool table at Lulu's bar
    this.arrest = new Arrest(this);
    this.trafficStop = new TrafficStop(this);
    this.footPatrol = new FootPatrol(this);
    this.protest = new Protest(this);
    this.garbage = new Garbage(this);
    this.scooters = new Scooters(this);
    this.towing = new Towing(this);
    await progress.step('interieurs');
    this.weapons = new WeaponSystem(this);
    this.combat = new CombatSystem(this);
    this.fuel = new FuelLeaks(this);
    this.tearGas = new TearGas(this);
    this.lampShots = new LampShots(this);
    this.treeFall = new TreeFall(this);
    this.cover = new CoverSystem(this);
    this.tactics = new Tactics(this); // (armed men fighting together)
    this.pickups = new PickupSystem(this);
    this.missions = new MissionSystem(this);
    this.retry = new RetryScreen(this);
    this.interior = null;
    this.props = new PropSystem(this);
    this.interiors = new InteriorSystem(this);
    await this.interiors.buildStreets(progress);
    this.placeSpawn();
    await progress.step('derniers');
    drainGrowPool(); // (the town's geometry is built: its spare chunks go)
    this.river = new RiverSystem(this);
    this.attractions = new Attractions(this);
    this.checkpoints = new Checkpoints(this);
    // The town stands: which ground joins its streets, for every place the
    // player is set down and the watch that takes him out of a dead end.
    this.safeGround = new SafeGround(this);
    this.safeGround.refresh();
    this.interiors.pruneClothes();
    this.pigeons = new PigeonSystem(this);
    this.dogs = new DogSystem(this);
    this.shotGlass = new ShotGlass(this);
    this.encounters = new Encounters(this);
    this.radio = new Radio(this);
    this.streetRadio = new StreetRadio(this);
    this.soundscape = new Soundscape(this);
    this.score = new Score(this);
    // Doors of the cars he gets in and out of (not bikes, boats).
    const doorOf = (v) => v && !v.isBoat && !v.isHeli && v.def && !v.def.bike;
    this.events.on('enterVehicle', (v) => { if (doorOf(v)) { this.audio.carDoor(true, v.x, v.z); setTimeout(() => this.audio.carDoor(false, v.x, v.z), 650); } });
    this.events.on('exitVehicle', (v) => { if (doorOf(v)) { this.audio.carDoor(true, v.x, v.z); setTimeout(() => this.audio.carDoor(false, v.x, v.z), 550); } });
    this.hud = new Hud(this);
    this.phone = new Phone(this);
    this.perf = new PerfOverlay(this);
    // Shared materials whose meshes are drawn in batches (render/batcher.js).
    this.gfx.batcher.allow(BODY_MAT, CAR_MAT.glass, CAR_MAT.dark, CAR_MAT.trim, CAR_MAT.chrome, CAR_MAT.rim, CAR_MAT.tyre, CAR_MAT.under, CAR_MAT.lampBroken);
    this.state = 'title';
    this.titleAt = performance.now();
    this.titleDrawn = 0;
    document.addEventListener('pointerlockchange', () => {
      if (!this.input.locked && this.state === 'play' && !this.paused) this.setPaused(true, 'menu');
    });
    this.lastT = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
    // The big painted textures to BC1, in the background (compress.js).
    // (?bc1: also on software rendering, to check it)
    if (canCompress(this.renderer, this.gfx.software && !/[?&]bc1\b/.test(location.search))) {
      // (once the full ground map is in, painted in a worker: World.buildBellecour)
      this.texturesReady = Promise.resolve(this.world.groundMap).then(() => compressScene(this.scene, this.renderer)).then((b) => { this.texSaved = b; });
    } else {
      // (left uncompressed: its copy in the page let go once it is sent, render/release.js)
      Promise.resolve(this.world.groundMap).then(() => { const t = this.world.groundMaterial && this.world.groundMaterial.map; if (t && t.isDataTexture && t.userData.bc1 === 'ok') { releaseAfterUpload(t, this.renderer); this.renderer.initTexture(t); } });
    }
    // Shaders, vehicle bodies and textures made ready while the title
    // shows (warmup.js). (?warm: also on software rendering, to check it)
    if (!this.gfx.software || /[?&]warm\b/.test(location.search)) this.warmup = new Warmup(this);
  }

  // A new game starts in rue de la République, between the Fnac and the
  // McDo (their doors face each other across the pedestrian street),
  // looking down to place Bellecour.
  placeSpawn() {
    const door = (id) => { const s = this.interiors.shops.find((k) => k.def.id === id); return s && s.door; };
    const f = door('fnac'), m = door('mcdo');
    if (!f || !m) return;
    const want = { x: (f.x + m.x) / 2, z: (f.z + m.z) / 2 };
    const ok = (t) => t === T.OPEN || t === T.PLAZA;
    const p = this.grid.findNearest(want.x, want.z, ok, 6) || want;
    this.spawnPoint = { x: p.x, z: p.z };
    // The camera (4 m behind the player) looks towards the square.
    const t = this.world.bellecourCenter || { x: p.x - 100, z: p.z + 60 };
    const b = Math.atan2(t.x - p.x, -(t.z - p.z));
    this.spawnYaw = -b;
    this.player.x = p.x; this.player.z = p.z;
    this.player.heading = this.spawnYaw + Math.PI;
    this.cam.yaw = this.spawnYaw;
  }

  hasSave() {
    try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
  }

  newGame(load) {
    this.keepSave = !load && this.hasSave();
    this.savedT = this.time;
    this.gfx.batcher.enabled = true;
    if (this.tram) this.tram.reset();
    if (this.partner) this.partner.reset();
    if (this.plunge) this.plunge.reset();
    if (this.carry) this.carry.reset();
    if (this.belongings) this.belongings.reset();
    if (this.shelter) this.shelter.reset();
    if (this.bits) this.bits.reset();
    if (this.para) this.para.reset();
    if (this.heliCrash) this.heliCrash.reset();
    if (this.kerbs) { this.kerbs.reset(); this.kerbs.ready(); } // (the lines read now, behind the fade: ~80 ms once)
    if (this.fishing) this.fishing.reset();
    if (this.wardrobe) this.wardrobe.reset();
    if (this.bounty) { this.bounty.reset(); this.bounty.told = false; this.bounty.grudge = 0; }
    if (this.bankJob) { this.bankJob.takeOff(); this.bankJob.bag = null; }
    if (this.jewelJob) { this.jewelJob.takeOff(); this.jewelJob.pouch = null; }
    if (this.arrest) { this.arrest.reset(); this.player.cuffs = null; this.player.cuffed = null; }
    // (no frame drawn yet, tests: the meshes built once in cells now, their
    // arrays sent and let go, as the first frame does: chunker.js, freeCpu)
    if (!this.gfx.chunker.frame) { this.scene.updateMatrixWorld(); this.gfx.chunker.scan(); }
    let data = null;
    if (load && load.data) data = load.data; // (put aside as it stood: ui/recover.js)
    else if (load) {
      try { data = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { data = null; }
    }
    const pl = this.player;
    if (data) {
      this.money = data.money || 0;
      this.save.pralines = data.pralines || [];
      this.save.outfits = data.outfits || [];
      this.save.boatRace = data.boatRace || null;
      this.myCar.load(data.myCar);
      this.stash = data.stash || 0;
      this.stock.count = data.stock || 0;
      this.confiscated = data.confiscated || {};
      this.armory.load(data.armory);
      this.fishing.load(data.fishing);
      this.wardrobe.load(data.wardrobe);
      this.racket.load(data.racket);
      this.fabrique.load(data.fabrique);
      this.turf.load(data.turf);
      this.burglary.load(data.burglary);
      this.carExport.load(data.carExport);
      this.cctv.load(data.cctv);
      this.hose.load(data.hose);
      this.stunts.load(data.stunts);
      this.carMeet.load(data.carMeet);
      this.stocks.load(data.stocks);
      this.atmRaid.load(data.atmRaid);
      this.custody.load(data.custody);
      pl.ammo = data.ammo || {};
      pl.weapon = data.weapon && (data.weapon === 'fists' || pl.ammo[data.weapon]) ? data.weapon : 'fists';
      pl.armor = data.armor || 0;
      pl.health = Math.max(50, data.health || 100);
      this.sky.time = this.sky.lastTime = data.time ?? 10;
      if (data.date) { const d = new Date(data.date + 'T12:00:00'); if (!isNaN(d)) this.sky.date = d; }
      Object.assign(this.stats, data.stats || {});
    } else {
      this.money = 250;
      this.save.pralines = [];
      this.save.outfits = [];
      this.stash = 0;
      this.stock.count = 0;
      this.confiscated = {};
      this.armory.load(null);
      this.fishing.load(null);
      this.racket.load(null);
      this.fabrique.load(null);
      this.turf.load(null);
      this.burglary.load(null);
      this.carExport.load(null);
      this.cctv.load(null);
      this.hose.load(null);
      this.stunts.load(null);
      this.carMeet.newGame();
      this.stocks.load(null);
      this.atmRaid.load(null);
      this.custody.newGame();
      this.sky.time = this.sky.lastTime = 9.5;
    }
    pl.x = this.spawnPoint.x; pl.z = this.spawnPoint.z;
    if (load && load.data && Number.isFinite(load.x) && Number.isFinite(load.z)) { // (a place with no street near it: from the start)
      const p = this.grid.landing(load.x, load.z);
      if (p) { pl.x = p.x; pl.z = p.z; }
    }
    this.safeGround.land(pl, 'départ');
    if (this.spawnYaw !== undefined) { this.cam.yaw = this.spawnYaw; this.cam.pitch = 0.12; pl.heading = this.spawnYaw + Math.PI; }
    this.pickups.init(this.save.pralines);
    this.missions.init(data ? data.mission || 0 : 0);
    this.state = 'play';
    this.audio.start();
    this.input.lock();
    this.phone.welcome(!data);
    if (!data) {
      this.hud.big('GRAN THEFT PRALINE', 'Lyon, décembre. Trois ans à Corbas, et pas un sou en poche.', 5);
      setTimeout(() => this.hud.toast('Lulu, votre vieux receleur, vous attend au Comptoir du Palais : suivez le marqueur rose sur la minicarte.'), 5000);
    } else this.hud.toast('Partie chargée.');
    // (the street furniture is all down now: clothes shops whose way out
    // got hemmed in go, the rest keep their door)
    this.interiors.pruneClothes();
  }

  // The game as it stands, and where: what ui/recover.js puts aside when
  // the graphics card lets go of the page. (Indoors: at the door.)
  aside() {
    const pl = this.player, d = this.interior && this.interior.door;
    return { data: this.saveData(), x: d ? d.x + d.nx * 1.4 : pl.x, z: d ? d.z + d.nz * 1.4 : pl.z };
  }

  saveData() {
    const pl = this.player;
    return {
      money: this.money, pralines: this.save.pralines, ammo: pl.ammo, weapon: pl.weapon, armor: pl.armor,
      health: pl.health, time: this.sky.time, date: dateKey(this.sky.date), mission: this.missions.index, stats: this.stats, stash: this.stash, stock: this.stock.count, outfits: this.save.outfits, boatRace: this.save.boatRace || null, myCar: this.myCar ? (this.myCar.store(), this.myCar.rec) : null, confiscated: this.confiscated, armory: this.armory.home, fishing: this.fishing.store(), wardrobe: this.wardrobe.store(), racket: this.racket.store(), fabrique: this.fabrique.store(), turf: this.turf.store(), burglary: this.burglary.store(), carExport: this.carExport.store(), cctv: this.cctv.store(), hose: this.hose.store(), stunts: this.stunts.store(), stocks: this.stocks.store(), atmRaid: this.atmRaid.store(), custody: this.custody.store(), carMeet: this.carMeet.store(), savedAt: Date.now(),
    };
  }

  persist() {
    this.keepSave = false;
    this.savedT = this.time;
    const data = this.saveData();
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) { /* private mode */ }
  }

  // Nothing under way that a save would cut short: no mission, no police
  // after him, on his feet, out of custody.
  calm() {
    return this.state === 'play' && !this.player.dead && !this.player.cuffed && !this.missions.active
      && this.police.wanted === 0 && !this.custody.C;
  }

  // The game saves itself: every two minutes when things are calm, and when
  // the page is left (main.js). Not over an older save while a new game has
  // not been saved once on purpose (hideout, mission, menu...).
  autosave(every = 0) {
    if (this.keepSave || this.time - (this.savedT || 0) < every || !this.calm()) return;
    this.persist();
  }

  addMoney(n) {
    this.money = Math.max(0, this.money + n);
    if (n > 0) this.audio.cash();
  }

  addVehicle(v) {
    this.vehicles.push(v);
    this.scene.add(v.mesh);
    // (into the batches at once: render/batcher.js)
    if (this.state === 'play') this.gfx.batcher.adopt(v.mesh);
  }

  updateHeadSpot() {
    const v = this.player.vehicle, s = this.headSpot;
    const on = v && !v.isBoat && !v.dead && !v.def.bike && !v.headBroken && !this.interior && this.sky.night > 0.15;
    // (one lamp smashed: half the light, from its side)
    const one = v && v.headOut && v.headOut.length > 1 && v.headOut[0] !== v.headOut[1] ? (v.headOut[0] ? -1 : 1) : 0;
    s.intensity = on ? 90 * this.sky.night * (one ? 0.55 : 1) : 0;
    if (!on) return;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading) * one * v.halfW * 0.6, sz = -Math.sin(v.heading) * one * v.halfW * 0.6;
    s.position.set(v.x + fx * (v.halfL + 0.2) + sx, 0.75, v.z + fz * (v.halfL + 0.2) + sz);
    s.target.position.set(v.x + fx * 22 + sx, 0, v.z + fz * 22 + sz);
  }

  // Parked cars nobody touches go to sleep (Batcher.sleep): some 300 cars
  // and scooters of thirty meshes each leave the frame's work. One wakes as
  // soon as anything it shows would change: someone at the wheel, a push, a
  // dent, a shot, a new coat of paint.
  restVehicles() {
    const b = this.gfx.batcher, pl = this.player;
    this.restTick = ((this.restTick || 0) + 1) & 15;
    const px = pl.x, pz = pl.z;
    // (the cars not asleep, for next frame's loops that only care about
    // cars that drive or move: traffic, the passers-by dodging)
    const awake = this.awake || (this.awake = []);
    awake.length = 0;
    for (const v of this.vehicles) {
      let r = v.rest;
      if (!r) r = v.rest = { k: new Float64Array(REST_KEY).fill(NaN), t: new Float64Array(REST_KEY), n: 0, on: false };
      // (asleep and still: the full look is compared one frame in four,
      // one in sixteen past 150 m)
      if (r.on && ((v.id + this.restTick) & (Math.abs(v.x - px) + Math.abs(v.z - pz) > 150 ? 15 : 3)) && v !== pl.vehicle && v.resting) continue;
      v.sleepKey(r.t);
      const k = r.k, t = r.t;
      let same = true;
      for (let i = 0; i < REST_KEY; i++) if (t[i] !== k[i]) { same = false; break; }
      if (!same) k.set(t);
      const still = b.sleepOn && same && v.resting && v !== pl.vehicle && v.mesh.parent === this.scene && !(v.crew && v.crew.length);
      if (r.on) {
        if (!still) { b.wake(v.mesh); r.on = false; r.n = 0; }
      } else if (!still) r.n = 0;
      // (after a second at rest; a car that cannot sleep tries again later)
      else if (++r.n >= 60) { r.on = b.sleep(v.mesh); r.n = r.on ? 0 : -240; }
      if (!r.on) awake.push(v);
    }
  }

  // A parked car knocked or shot at: its alarm may go off.
  startAlarm(v, chance = 1, t = 20) {
    if (!v.parked || v.def.bike || v.isBoat || v.dead || v.alarmT > 0 || v.noAlarm) return;
    if (Math.random() > chance) { v.noAlarm = true; return; } // this one has none
    v.alarmT = t; this.alarms.add(v);
  }

  // Car alarms: they wail for a while, loudest for the nearest.
  updateAlarms(dt) {
    let lvl = 0;
    for (const v of this.alarms) {
      v.alarmT -= dt;
      if (v.alarmT <= 0 || v.removed || v.dead) { v.alarmT = 0; this.alarms.delete(v); continue; }
      lvl = Math.max(lvl, 1 - Math.min(1, dist(v.x, v.z, this.player.x, this.player.z) / 70));
    }
    this.alarmOn = this.alarms.size > 0;
    this.audio.carAlarm(this.interior ? lvl * 0.2 : lvl, this.time);
  }

  removeVehicle(v) {
    if (v.rest && v.rest.on) { this.gfx.batcher.wake(v.mesh); v.rest.on = false; }
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
    this.scene.remove(v.mesh);
    v.removed = true;
    if (v.driver && v.driver !== 'player' && v.driver.remove) v.driver.remove();
    for (const c of v.crew || []) if (c.inVehicle === v) c.remove();
    if (this.player.lastVehicle === v) this.player.lastVehicle = null;
  }

  setPaused(on, reason = 'menu') {
    this.paused = on;
    this.pauseReason = on ? reason : null;
    const menu = document.getElementById('pause');
    menu.style.display = on && reason === 'menu' ? 'flex' : 'none';
    if (this.radio) this.radio.mute(on);
    if (this.streetRadio) this.streetRadio.mute(on);
    if (this.audio.ctx) this.audio.muffle(on ? 1 : 0, 0.1);
    if (on) { this.input.unlock(); this.audio.engine(false, 0, 0); this.audio.siren(0, 0); this.audio.carAlarm(0, 0); this.audio.heli(0, 0); }
    else if (this.state === 'play') this.input.lock();
  }

  // ---- Death and arrest -------------------------------------------------
  wasted() { this.endLife('VOUS ÊTES MORT', 'hopital', 0.1, 'Hôpital : soins facturés'); }
  busted() { this.endLife('ARRÊTÉ', 'commissariat', 0.12, 'Commissariat : armes confisquées, amende payée'); }

  // (arrested: the garde à vue at the commissariat, systems/custody.js,
  // decides the fine; anything else ends a case under way)

  // opts.ride: driven off in the back of the patrol car (systems/arrest.js):
  // the title is already up, he stays in his seat until the screen is black.
  endLife(title, where, fine, sub, opts = {}) {
    const pl = this.player;
    if (pl.dead) return;
    pl.dead = true;
    if (title === 'ARRÊTÉ') pl.health = Math.max(pl.health, 1);
    const snap = where === 'commissariat' ? this.safe(() => this.custody.snapshot()) || null : null;
    if (!snap && this.custody.C && this.custody.C.ph !== 'loose') this.safe(() => this.custody.abort());
    if (!opts.ride) this.safe(() => {
      if (pl.vehicle) pl.exitVehicle(true);
      else if (title !== 'ARRÊTÉ') pl.startRag();
      if (this.missions.active) this.missions.fail(title === 'ARRÊTÉ' ? 'Vous avez été arrêté.' : 'Vous êtes mort.');
      this.hud.big(title, '', 4);
      this.audio.fail();
    });
    const back = (again) => this.comeBack(where, fine, sub, snap, again);
    setTimeout(() => {
      this.hud.fade(1.2, () => {
        // (a mission lost with a checkpoint: again from there, if he likes)
        const ask = this.missions.offer(where === 'hopital' ? 'Sortir de l’hôpital, soins facturés' : 'En garde à vue, armes confisquées');
        return ask ? ask.then(back) : back(null);
      });
    }, opts.ride ? 0 : 3500);
  }

  // Under the black: him back on his feet, at the hospital, at the station,
  // or (again: a checkpoint of the mission he lost, missions.js) where he
  // was then, nothing taken; everything under way in the town let go.
  comeBack(where, fine, sub, snap, again) {
    const pl = this.player;
    this.safe(() => { if (pl.vehicle) pl.exitVehicle(true); });
    this.safe(() => { if (this.interior) this.interiors.leave(true); });
    this.safe(() => this.attractions.stop());
    this.safe(() => pl.letGo());
    const poi = again || this.world.pois[where];
    if (!snap || again) this.safe(() => this.custody.abort());
    const cost = again || (snap && this.custody.station()) ? 0 : Math.max(100, Math.round(this.money * fine));
    this.money = Math.max(0, this.money - cost);
    if (where === 'commissariat' && !again) {
      // Seized: kept in the evidence room, to buy back or steal back.
      for (const [id, a] of Object.entries(pl.ammo)) {
        const c = this.confiscated[id] || { clip: 0, reserve: 0 };
        this.confiscated[id] = copyMods(a, copyMods(c, { clip: c.clip + (a.clip || 0), reserve: c.reserve + (a.reserve || 0) }));
      }
      pl.ammo = {};
    }
    pl.weapon = pl.hasWeapon(pl.weapon) ? pl.weapon : 'fists';
    pl.x = again ? poi.x : poi.x + poi.nx * 2; pl.z = again ? poi.z : poi.z + poi.nz * 2; pl.y = 0;
    this.safeGround.land(pl, again ? 'reprise de mission' : `réapparition ${where}`); // (never in a courtyard shut in by its block)
    pl.swim = false; pl.dive = null; pl.climb = null; pl.onCar = null; pl.climbCar = null;
    pl.health = 100; pl.armor = where === 'hopital' ? 0 : pl.armor;
    pl.dead = false;
    pl.surrender = false; pl.cuffed = null; pl.cuffs = null;
    pl.vx = pl.vz = 0;
    pl.h.fall = 0;
    if (pl.rag) pl.rag.dispose();
    pl.rag = null;
    pl.h.root.rotation.set(0, 0, 0); // the ragdoll tilted it
    pl.burnT = 0;
    pl.stains.clear(); // (cleaned up at the hospital, changed at the station)
    // (each on its own: an error in one must not leave him down for good)
    for (const k of RESETS) this.safe(() => this[k].reset());
    this.interiors.lateCall = null;
    this.safe(() => this.gunBench.close());
    this.safe(() => this.pool.stop('trouble'));
    this.safe(() => this.encounters.end());
    this.safe(() => this.effects.plumes.clear());
    this.hud.progress(null);
    this.hud.meter(null);
    if (again) { this.missions.resume(again); return; }
    this.cam.yaw = Math.atan2(poi.nx, poi.nz) + Math.PI / 2;
    if (snap && this.custody.begin(snap)) return;
    this.hud.toast(`${sub} : -${formatMoney(cost)}`);
    this.persist();
  }

  // A head-on crash at k m/s: the driver, no seat belt, may go out
  // through the windscreen (more likely the harder it was), carrying the
  // speed the car had before the blow (pvx, pvz). Not the player (his own
  // in Player.updateDriving), nor the police, missions' or rescue crews.
  ejectDriver(v, k, pvx, pvz) {
    const d = v.driver, pl = this.player;
    if (!d || d === 'player' || d.dead || v.def.bike || v.isBoat || v.mission || v.police || v.rescue) return false;
    if (Math.random() > clamp((k - 15) / 11, 0, 0.85) * 0.8) return false;
    if (!leaveCar(this, v, 'flee')) return false;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    d.x = v.x + fx * (v.halfL + 0.4); d.z = v.z + fz * (v.halfL + 0.4);
    if (this.grid.blocked(d.x, d.z)) { d.x = v.x + fx * v.halfL * 0.4; d.z = v.z + fz * v.halfL * 0.4; }
    let vx = pvx * 0.75, vz = pvz * 0.75;
    if (Math.hypot(vx, vz) < k * 0.3) { vx = fx * k * 0.5; vz = fz * k * 0.5; }
    d.fly = { vx, vz, vy: 2.2 + k * 0.05, spin: 4 };
    d.damage(Math.min(80, (k - 12) * 4), null, 'crash');
    v.punchScreen();
    if (dist(v.x, v.z, pl.x, pl.z) < 40) this.audio.glass(v.x, v.z);
    return true;
  }

  // ---- Vehicles: fire and explosions -----------------------------------
  // Two cars struck each other at k m/s (planar model or physics engine).
  onCarImpact(a, b, k) {
    const pl = this.player;
    const dmg = Math.max(0, k - 3) * 22;
    a.damage(dmg); b.damage(dmg);
    if (k > 3.5) { a.dent(b.x, b.z, k, false, true, b); b.dent(a.x, a.z, k, false, true, a); }
    if (k > 4 && dist(a.x, a.z, pl.x, pl.z) < 120) this.audio.crash(k, (a.x + b.x) / 2, (a.z + b.z) / 2);
    if (k > 7) this.peds.spectate((a.x + b.x) / 2, (a.z + b.z) / 2, 35, 3);
    if (k > 4) { this.startAlarm(a, 0.5); this.startAlarm(b, 0.5); }
    // A violent crash: a driver without a belt goes through the windscreen,
    // if the other car was ahead of his (a blow from the side or from
    // behind throws nobody forward).
    if (k > 16) for (const [v, o] of [[a, b], [b, a]]) {
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), ox = o.x - v.x, oz = o.z - v.z;
      if (ox * fx + oz * fz < 0.55 * Math.hypot(ox, oz)) continue;
      this.ejectDriver(v, k, v.vx, v.vz);
    }
    const mine = a === pl.vehicle ? b : b === pl.vehicle ? a : null;
    // A rider of the traffic in it (struck by any car, or striking one):
    // thrown with the speed he had (systems/bikeSpills.js).
    let rider = false;
    for (const [v, o] of [[a, b], [b, a]]) {
      if (k <= (v.def.cycle ? 4 : 4.5) || !BikeSpills.riding(v, o === pl.vehicle)) continue;
      rider = true;
      v.spillHit = { kind: 'crash', vx: v.preVx ?? v.vx, vz: v.preVz ?? v.vz, k, by: o === pl.vehicle ? 'player' : null };
    }
    if (!mine && !rider && k > 4.5 && k < 15) this.traffic.fenderBender(a, b);
    if (mine && k > 5) {
      // Whoever drove into whom: a cop ramming the player is no crime of his.
      const pv = pl.vehicle, nx = mine.x - pv.x, nz = mine.z - pv.z, nl = Math.hypot(nx, nz) || 1;
      const mineIn = (pv.vx * nx + pv.vz * nz) / nl >= -(mine.vx * nx + mine.vz * nz) / nl;
      if ((mine.police || mine.crew?.length) && mineIn) this.police.crime(2, mine.x, mine.z, 'cop');
      if (mine.def.bike && mine.driver && mine.driver !== 'player' && !mine.isBoat) {
        // A rider knocked off: over the bars, the bike on its side
        // (thrown above by its own speed; the push of the player's car too).
        if (mine.spillHit) {
          const s = mine.spillHit;
          s.vx = s.vx * 0.5 + pv.vx * 0.7; s.vz = s.vz * 0.5 + pv.vz * 0.7;
        }
      } else if (mine.ai && mine.driver && !mine.police && !mine.rescue && !mine.ai.reacted) {
        // Some get out to have it out with him, the others floor it.
        const ai = mine.ai;
        ai.reacted = true;
        if (!mine.mission && !mine.def.bus && !mine.def.bike && ai.mode !== 'follow' && k < 14 && rand() < 0.45) { ai.mode = 'rammed'; ai.rammedT = 0; }
        else ai.mode = 'panic';
      }
      this.events.emit('vehicleShot', mine);
      this.cam.shake = Math.min(0.5, k * 0.03);
    }
    // The player's own two-wheeler struck hard by (or into) a car: he goes
    // over the bars too, with the speed he had.
    const pb = pl.vehicle;
    if (pb && (pb === a || pb === b) && pb.def.bike && !pb.isBoat && pb.driver === 'player' && k > (pb.def.skate ? 3 : 6.5)) {
      pl.throwOff(pb, pb.preVx ?? pb.vx, pb.preVz ?? pb.vz, k);
    }
  }

  updateVehicles(dt) {
    const pl = this.player;
    collideVehicles(this.vehicles, (a, b, k) => this.onCarImpact(a, b, k));
    updateLooseDoors(dt, pl.x, pl.z);
    for (const v of this.vehicles) {
      // (going into the river: plunge.js has it)
      if (v.plunge) { v.visuals(dt, this.sky.night, this.time); continue; }
      // (a car asleep, still and sound: nothing below applies to it)
      if (v.rest && v.rest.on && v.vx === 0 && v.vz === 0 && !v.dead && !(v.burnTimer > 0) && v.health >= v.maxHealth * 0.4 && !(v.steamT > 0) && v !== pl.vehicle) continue;
      if (!v.driver && !v.ai && v !== pl.vehicle && !v.towBy) {
        // Unattended cars roll to a stop.
        // (one the player bailed out of coasts on for a while)
        if (v.coastT > 0) v.coastT -= dt;
        if (v.speed > 0.05) v.physics(dt, { throttle: 0, steer: 0, handbrake: !(v.coastT > 0) }, this.grid);
      }
      // On its roof and still: oil and fuel run where they should not, the
      // engine bay smokes, then catches; left there, the car burns (the
      // open-world rule: a car does not stay on its roof). Rocked back onto
      // its wheels in time, it is spared.
      if (v.dyn && !v.dead && !(v.burnTimer > 0) && v.upY < -0.3 && v.speed < 1.5 && !v.mission && !v.export && !v.personal && !v.isBoat) {
        v.flipT = (v.flipT || 0) + dt;
        if (v.flipT > 6) {
          if (v === pl.vehicle && !v.leakTold) { v.leakTold = true; this.hud.toast('Sur le toit, l’essence coule sur le moteur : sortez (F) ou remettez-la sur ses roues (Q / D)'); }
          v.leak = true;
          v.damage(dt * v.maxHealth / 16);
        }
      } else if (v.flipT && v.upY > 0.5) { v.flipT = 0; v.leakTold = false; }
      if (v.burnTimer > 0 && !v.dead) {
        v.burnTimer -= dt;
        if (Math.random() < dt * 25) this.effects.fire(new THREE.Vector3(v.x + rand.range(-0.5, 0.5), 1.2, v.z + rand.range(-0.5, 0.5)), 0.8);
        if (v.burnTimer <= 0) this.explodeVehicle(v);
      } else if (!v.dead && v.steamT > 0 && dist(v.x, v.z, pl.x, pl.z) < 80) {
        // A stalled engine's radiator burst in the crash: white steam out
        // of the crumpled nose, thinning as it empties.
        v.steamT -= dt;
        if (Math.random() < dt * 14 * Math.min(1, v.steamT / 4 + 0.25)) {
          const fx = Math.sin(v.heading), fz = Math.cos(v.heading), at = v.halfL - (v.crushF ? v.crushF.d : 0) - 0.3;
          this.effects.smoke(new THREE.Vector3(v.x + fx * at, (v.y || 0) + 0.9, v.z + fz * at), 0.92, 0.5);
        }
      } else if (!v.dead && v.health < v.maxHealth * 0.4 && dist(v.x, v.z, pl.x, pl.z) < 80) {
        v.smokeT -= dt;
        if (v.smokeT <= 0) {
          v.smokeT = 0.15;
          const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
          this.effects.smoke(new THREE.Vector3(v.x + fx * v.halfL * 0.8, 1.1, v.z + fz * v.halfL * 0.8), v.health < v.maxHealth * 0.2 ? 0.15 : 0.6, 0.6);
        }
      } else if (v.dead && v.wreckFire > 0) {
        // The wreck burns on until it burns out or the firefighters come.
        v.wreckFire -= dt;
        const d = dist(v.x, v.z, pl.x, pl.z);
        if (d < 110) {
          const k = Math.min(1, v.wreckFire / 15);
          if (Math.random() < dt * 22 * k) this.effects.fire(new THREE.Vector3(v.x + rand.range(-0.9, 0.9), 0.9 + rand() * 0.5, v.z + rand.range(-0.9, 0.9)), 0.8);
          if (Math.random() < dt * 5) this.effects.smoke(new THREE.Vector3(v.x, 2, v.z), 0.08, 1.3);
        }
        if (d < 2.4 && !pl.vehicle && !this.hose.proof) pl.hurt(dt * 14);
      } else if (v.dead && Math.random() < dt * 2 && dist(v.x, v.z, pl.x, pl.z) < 60) {
        this.effects.smoke(new THREE.Vector3(v.x, 1, v.z), 0.1, 0.8);
      }
      if (!v.rest || !v.rest.on) v.visuals(dt, this.sky.night, this.time);
      // Tyre smoke off each simulated wheel that spins or slides on the
      // road: a burnout fills the street, a drift leaves a trail.
      if (v.dyn && v.dyn.wheels && !v.def.bike && !v.dead && !v.isBoat && Math.abs(v.x - pl.x) + Math.abs(v.z - pl.z) < 110) this.wheelSmoke(v, dt);
      // Tyre marks and smoke when the car slides, spins its wheels or brakes hard.
      let marking = false;
      if (!v.def.bike && !v.dead && !v.towBy && v.speed > 3 && dist(v.x, v.z, pl.x, pl.z) < 90) {
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
        const vS = v.vx * sx + v.vz * sz;
        const slide = Math.abs(vS) > 2.2;
        const hardBrake = (v.handbrakeOn && v.speed > 5) || (v.throttle < -0.8 && v.forwardSpeed > 14);
        const wheelspin = v === pl.vehicle && v.throttle > 0.9 && v.speed < 7 && v.forwardSpeed > 0;
        if (slide || hardBrake || wheelspin) {
          marking = true;
          v.skidT = (v.skidT || 0) - dt;
          if (v.skidT <= 0) {
            v.skidT = 0.035;
            const k = Math.min(1, Math.abs(vS) / 8 + (hardBrake ? 0.5 : 0));
            const bz = v.halfL - 0.8, wx = v.halfW - 0.2;
            const pts = [];
            for (const s of [1, -1]) {
              pts.push([v.x - fx * bz + sx * wx * s, v.z - fz * bz + sz * wx * s]);
              if (slide) pts.push([v.x + fx * bz + sx * wx * s, v.z + fz * bz + sz * wx * s]);
            }
            // (no rubber on gravel or grass: the tyre ploughs a rut there
            // instead and throws up stones, surfaces.js)
            // (nor in snow: the tread prints its track there, snow.js)
            const soft = (q) => { if (v.surf && v.surf.snowy) return true; const t = this.surfaces.at(q[0], q[1]); return t === SURF.GRAVEL || t === SURF.GRASS; };
            if (v.skidLast && v.skidLast.length === pts.length) {
              pts.forEach((q, i) => { if (!soft(q)) this.effects.skid(v.skidLast[i][0], v.skidLast[i][1], q[0], q[1], k); });
            }
            v.skidLast = pts;
            if (!v.dyn && ((slide && Math.abs(vS) > 4) || wheelspin) && Math.random() < 0.55 && !(v.surf && (v.surf.loose || v.surf.snowy))) {
              this.effects.tyreCloud(v.x - fx * bz + (Math.random() - 0.5) * 1.4, 0.4, v.z - fz * bz + (Math.random() - 0.5) * 1.4, v.vx * 0.3, v.vz * 0.3, Math.min(1, Math.abs(vS) / 8));
            }
          }
        }
      }
      if (!marking) v.skidLast = null;
    }
  }

  wheelSmoke(v, dt) {
    const r = v.dyn, fx = Math.sin(v.heading), fz = Math.cos(v.heading), sx = Math.cos(v.heading), sz = -Math.sin(v.heading);
    const vF = v.vx * fx + v.vz * fz, vS = v.vx * sx + v.vz * sz;
    let any = false;
    v.smokeAcc = v.smokeAcc || [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const o = r.wheels[i], w = v.wheels[i];
      if (!o || !o.contact || !w) continue;
      // (gravel and grass give dust and stones, not smoke: surfaces.js)
      if (v.surf && (v.surf.s[i] === SURF.GRAVEL || v.surf.s[i] === SURF.GRASS || v.surf.sn[i])) continue;
      // (how fast the tread rubs on the road: spinning, locked or sideways)
      const spin = Math.abs(o.av * v.wheelR - vF);
      const side = i >= 2 ? Math.abs(vS) : Math.abs(vS) * 0.6;
      const rub = Math.max(spin - 4.5, side - 3.5);
      if (rub <= 0) { v.smokeAcc[i] = Math.min(v.smokeAcc[i], 0.5); continue; }
      any = true;
      const k = Math.min(1, rub / 9);
      v.smokeAcc[i] += dt * (6 + 30 * k) * (WEATHER.wet > 0.3 ? 0.35 : 1);
      if (v.smokeAcc[i] < 1) continue;
      const h = w.parent.position;
      const px = v.x + fx * h.z + sx * h.x, pz = v.z + fz * h.z + sz * h.x;
      // (thrown back by the spinning tread, outward a little)
      const back = Math.min(6, spin * 0.25) * Math.sign(o.av || 1);
      for (; v.smokeAcc[i] >= 1; v.smokeAcc[i]--) {
        this.effects.tyreCloud(px + sx * Math.sign(h.x) * 0.15 + rand.range(-0.2, 0.2), 0.35 + (v.y || 0), pz + sz * Math.sign(h.x) * 0.15 + rand.range(-0.2, 0.2),
          v.vx * 0.45 - fx * back + sx * Math.sign(h.x) * 0.6, v.vz * 0.45 - fz * back + sz * Math.sign(h.x) * 0.6, k);
      }
    }
    v.smoking = any;
  }

  explodeVehicle(v) {
    const pl = this.player;
    v.explode();
    // The wreck jumps on its own blast, tipping over a little.
    const dyn = this.bodies.dyn;
    if (dyn && v.dyn) {
      const m = v.dyn.mass, a = Math.random() * Math.PI * 2;
      dyn.push(v, 0, m * 6.5, 0, v.x + Math.cos(a) * 0.6, 0.3, v.z + Math.sin(a) * 0.9);
    }
    const p = new THREE.Vector3(v.x, 1, v.z);
    this.effects.explosion(p);
    if (!this.interior && !v.isBoat && !v.def.bike) {
      // Panels, plastic and glass thrown all round.
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.random();
        this.effects.carDebris(v, v.x + Math.sin(a) * v.halfW, (v.y || 0) + 0.8, v.z + Math.cos(a) * v.halfL * 0.8, Math.sin(a) * 2.2, Math.cos(a) * 2.2, 22, i === 0, 0);
      }
    }
    if (!this.interior && !v.isBoat) v.wreckFire = rand.range(50, 80);
    const dp = dist(v.x, v.z, pl.x, pl.z);
    this.audio.explosion(pl.vehicle === v ? undefined : v.x, v.z);
    this.cam.shake = Math.max(this.cam.shake, Math.max(0, 1 - dp / 40));
    if (v.driver && v.driver !== 'player' && v.driver.die) { v.driver.inVehicle = null; v.driver.x = v.x + 1; v.driver.die(null); }
    if (pl.vehicle === v) { pl.exitVehicle(true); pl.hurt(200); }
    else if (dp < 7) pl.hurt(90 * (1 - dp / 7));
    for (const ped of this.peds.list) {
      if (ped.inVehicle || ped.dead) continue;
      const d = dist(ped.x, ped.z, v.x, v.z);
      if (d < 6) ped.damage(200, v.lastHitBy || null);
      else if (d < 25 && !ped.cop) { ped.state = 'flee'; ped.threat = { x: v.x, z: v.z }; ped.timer = 10; }
    }
    for (const o of this.vehicles) {
      if (o === v) continue;
      const d = dist(o.x, o.z, v.x, v.z);
      if (d < 7) {
        o.damage(500 * (1 - d / 7));
        const k = (7 - d) * 1.5;
        if (o.dyn) dyn.push(o, ((o.x - v.x) / (d || 1)) * k * o.dyn.mass, k * 0.5 * o.dyn.mass, ((o.z - v.z) / (d || 1)) * k * o.dyn.mass, v.x + (o.x - v.x) * 0.8, 0.4, v.z + (o.z - v.z) * 0.8);
        else { o.vx += ((o.x - v.x) / (d || 1)) * k; o.vz += ((o.z - v.z) / (d || 1)) * k; }
      }
    }
    this.peds.spectate(v.x, v.z, 55, 4, 25);
    if (v.lastHitBy === 'player' || v.playerOwned) this.police.crime(v.police ? 3 : 2, v.x, v.z, 'explosion');
    this.events.emit('vehicleExploded', v);
    if (!v.isBoat) this.stocks.carBlown();
  }

  // ---- Main loop ---------------------------------------------------------
  frame() {
    const now = performance.now();
    let dt = (now - this.lastT) / 1000;
    this.lastT = now;
    if (this.perf) this.perf.frame(dt);
    // (with the main thread's time of the frame before: see Graphics.adapt)
    if (this.state === 'play' && !this.paused) this.gfx.adapt(dt, this.cpuT || 0);
    dt = Math.min(dt, 0.05);
    const input = this.input;
    input.pollPad();
    if (this.state === 'title' && this.gfx.software && (now - this.titleAt < 1500 || now - this.titleDrawn < 4000)) {
      // Software rendering: let the menu show and answer before the first
      // (shader-compiling) frame, then redraw the backdrop every few seconds.
      input.endFrame();
      return;
    }
    if (this.state === 'title') {
      this.titleDrawn = now;
      // Slow fly-over behind the menu.
      this.time += dt;
      const a = this.time * 0.05;
      this.camera.position.set(10 + Math.sin(a) * 60, 45, Math.cos(a) * 90);
      this.camera.lookAt(10, 8, 0);
      const st = this.sky.update(dt * 0.2, { x: 10, z: 0 });
      this.world.setNight(st.night);
      this.world.update(dt, this.time, st.night, this.camera, this.gfx.quality);
      this.world.backdrop.update(st.night);
    } else if (this.state === 'play') {
      const ph = this.phone;
      if (this.retry.open) this.retry.keys(input);
      else if (ph.open) ph.keys(input);
      else if (ph.camera && (input.hit('Escape') || input.hit('Backspace'))) ph.stopCamera();
      else if (input.hit('Escape') && (this.hud.shopOpen)) this.hud.closeShop();
      else if ((input.hit('KeyT') || input.hit('PadUp')) && !this.hud.shopOpen && !this.hud.mapOpen && !this.paused) {
        // (in garde à vue the phone is in a plastic bag at the front desk)
        if (this.custody.noPhone) this.hud.toast('Votre téléphone est sous scellés, à l’accueil.');
        else ph.toggle();
      }
      else if (input.hit('KeyM') && !this.hud.shopOpen) this.hud.toggleMap();
      else if (input.hit('Escape') && this.hud.mapOpen) this.hud.toggleMap();
      else if ((input.hit('KeyP')) && !this.hud.shopOpen && !this.hud.mapOpen) this.setPaused(!this.paused, 'menu');
      // (an error in one system must not stop the game on that frame for good)
      if (!this.paused) {
        try { this.update(dt * this.combat.timeScale); } catch (e) { this.logError(e); }
      }
    }
    // What rides with the camera stays sharp under the motion blur: the
    // player, or the car being driven.
    const pl = this.player, cp = this.camera.position;
    if (pl) {
      const v = pl.vehicle;
      this.gfx.blurNear = v ? Math.hypot(cp.x - v.x, cp.y - 1, cp.z - v.z) + (v.halfL || 2.3) + 1 : Math.hypot(cp.x - pl.x, cp.y - 1, cp.z - pl.z) + 1.2;
      // (None while aiming or taking a photo: the eye has to stay on target.)
      this.gfx.blurK = this.input.aiming() || (this.phone && this.phone.camera) ? 0 : 1;
    }
    // (Marcel's bench: the gun on show while the game waits)
    if (this.gunBench && this.gunBench.view) this.gunBench.frame(dt);
    // (before the mirror of a clothes shop or at the wardrobe: him on show)
    if (this.wardrobe && this.wardrobe.view) this.wardrobe.frame(dt);
    this.sound(dt);
    if (this.state !== 'loading') this.gfx.render(dt, this.sky.night, this.interior ? (this.interior.B.lightsOff ? 'dark' : true) : false);
    // Phone camera: grab the frame that was just drawn.
    if (this.phone && this.phone.snap) this.phone.capture(this.renderer.domElement);
    // (a passer-by filming him: the still of the clip)
    if (this.viral && this.viral.snapWant) this.viral.capture(this.renderer.domElement);
    input.endFrame();
    this.cpuT = (performance.now() - now) / 1000;
  }

  // Sound: the listener where the player is (his car), facing the camera;
  // city ambience, footsteps, music. (An error here never stops the frame.)
  sound(dt) {
    const pl = this.player;
    try {
      if (pl && this.audio.ctx) {
        const v = pl.vehicle, lx = v ? v.x : pl.x, lz = v ? v.z : pl.z;
        this.audio.listen(lx, (pl.y || 0) + 1.6, lz, this.cam ? this.cam.yaw : 0);
        if (this.state === 'play' && !this.paused) {
          this.soundscape.update(dt);
          if (!v && pl.h && !pl.swim && !pl.dead && !pl.rag && !pl.vy) this.soundscape.steps(pl.h.phase, pl.speed, pl.x, pl.z, this.interior ? this.soundscape.floorOf() : null);
        }
      }
      if (this.score) this.score.update(dt);
    } catch (e) { this.logError(e); }
  }

  logError(e) {
    const k = String(e && e.message);
    this.errors = this.errors || new Map();
    const n = (this.errors.get(k) || 0) + 1;
    this.errors.set(k, n);
    if (n === 1 || n === 100 || n === 10000) console.error(`Erreur dans la boucle de jeu (${n}×) :`, e);
  }

  // Something that must not stop what comes after it: its error is logged.
  safe(f) {
    try { return f(); } catch (e) { this.logError(e); return undefined; }
  }

  // One system's step: an error in one of them (logged) must not stop the
  // others, or the whole town would stand still behind it.
  run(s, dt) {
    try { s.update(dt); } catch (e) { this.logError(e); }
  }

  update(dt) {
    this.time += dt;
    HAIR.now = this.time;
    if (!this.input.locked && !this.paused && this.input.clicked) this.input.lock();
    this.phone.preUpdate(dt);
    this.combat.preUpdate();
    this.charges.preUpdate();
    // Wanted blip on bodies: subsystems.
    if (!this.attractions.riding) this.run(this.player, dt);
    this.run(this.safeGround, dt);
    this.run(this.parkedCars, dt);
    this.run(this.bollards, dt);
    if (!this.interior) {
      this.run(this.traffic, dt);
      this.run(this.police, dt);
      this.run(this.news, dt);
      this.run(this.buskers, dt);
      this.run(this.beggars, dt);
      this.run(this.chestnuts, dt);
      this.run(this.market, dt);
      this.run(this.wardens, dt);
      this.run(this.breath, dt);
      this.run(this.waiters, dt);
      this.run(this.parking, dt);
      this.run(this.streetRace, dt);
      this.run(this.cashTransit, dt);
      this.run(this.petanque, dt);
      this.run(this.skaters, dt);
      this.run(this.crimeScenes, dt);
      this.run(this.couples, dt);
      this.run(this.prams, dt);
      this.run(this.suitcases, dt);
      this.run(this.bootBodies, dt);
      this.run(this.pickpocket, dt);
      this.run(this.trafficStop, dt);
      this.run(this.footPatrol, dt);
      this.run(this.protest, dt);
      this.run(this.garbage, dt);
      this.run(this.scooters, dt);
      this.run(this.towing, dt);
    } else this.news.banner(null);
    this.run(this.checkpoints, dt);
    if (!this.interior) this.plunge.probe();
    if (!this.interior) { this.debris.pre(dt); this.treeFall.pre(); }
    this.run(this.frost, dt);
    this.run(this.snow, dt);
    if (!this.interior) this.run(this.glazing, dt);
    this.run(this.puddles, dt);
    this.run(this.surfaces, dt);
    this.run(this.bodies, dt);
    this.run(this.tactics, dt);
    this.run(this.peds, dt);
    if (!this.interior) { this.towing.carry(dt); this.updateVehicles(dt); this.garbage.carry(); this.run(this.plunge, dt); this.run(this.spills, dt); }
    this.run(this.partner, dt);
    this.run(this.nightlife, dt);
    this.run(this.tram, dt);
    if (!this.interior) this.run(this.debris, dt);
    this.run(this.treeFall, dt);
    this.run(this.geysers, dt);
    this.run(this.downwash, dt);
    this.run(this.wind, dt);
    this.run(this.windPush, dt);
    this.run(this.belongings, dt);
    this.run(this.hanging, dt);
    this.run(this.shelter, dt);
    this.run(this.exhaust, dt);
    this.run(this.carry, dt);
    this.run(this.looseWheels, dt);
    this.run(this.loosePanels, dt);
    this.run(this.taxi, dt);
    this.run(this.rescue, dt);
    this.run(this.pizza, dt);
    this.run(this.deals, dt);
    this.run(this.bounty, dt);
    this.run(this.racket, dt);
    this.run(this.fabrique, dt);
    this.run(this.turf, dt);
    this.run(this.burglary, dt);
    this.run(this.carExport, dt);
    this.run(this.cctv, dt);
    this.run(this.armory, dt);
    this.run(this.bankJob, dt);
    this.run(this.jewelJob, dt);
    this.run(this.gunLight, dt);
    this.run(this.fireBrigade, dt);
    this.run(this.hose, dt);
    this.run(this.stunts, dt);
    this.run(this.stocks, dt);
    this.run(this.atmRaid, dt);
    this.run(this.charges, dt);
    this.run(this.custody, dt);
    this.run(this.carMeet, dt);
    if (this.alarms.size || this.alarmOn) this.updateAlarms(dt);
    if (!this.interior) this.run(this.river, dt);
    else this.gfx.waterInView = false;
    this.run(this.combat, dt);
    this.run(this.fireSpread, dt);
    this.run(this.pickups, dt);
    if (!this.interior) this.run(this.missions, dt);
    this.run(this.interiors, dt);
    this.run(this.props, dt);
    this.run(this.attractions, dt);
    if (!this.attractions.riding) this.run(this.cam, dt);
    this.run(this.pool, dt); // (after the camera: the table's own views)
    this.run(this.para, dt); // (the canopy over him, where the body is now)
    this.run(this.fishing, dt);
    try { this.effects.update(dt, this); } catch (e) { this.logError(e); }
    this.run(this.bits, dt);
    this.effects.wheelSpray(this, dt, WEATHER.wet);
    this.effects.rimSparks(this, dt);
    if (!this.interior) this.run(this.fuel, dt);
    this.run(this.tearGas, dt);
    this.run(this.speech, dt);
    this.run(this.pigeons, dt);
    this.run(this.dogs, dt);
    if (!this.interior) this.run(this.shotGlass, dt);
    this.run(this.lampShots, dt);
    this.run(this.encounters, dt);
    this.radio.update();
    this.run(this.streetRadio, dt);
    this.run(this.weather, dt);
    updateHeadlightFX(this.sky.night, this.weather.rain, this.weather.overcast, this.interior ? 0 : this.weather.fog);
    this.updateHeadSpot();
    this.run(this.nightLights, dt);
    this.run(this.lampHalos, dt);
    const st = this.sky.update(dt, this.player);
    if (this.interior) {
      // Indoors: a fixed share of the daylight (not the outdoor sun/sky balance).
      const k = this.interior.B.lightsOff ? 0.05 : 1, day = this.sky.day ?? 1;
      this.sky.hemi.intensity = (0.5 + 0.65 * day) * 0.3 * k;
      this.sky.sun.intensity *= 0.16 * k;
    }
    this.world.setNight(st.night);
    this.world.update(dt, this.time, st.night, this.camera, this.gfx.quality);
    this.world.backdrop.update(st.night);
    this.run(this.hud, dt);
    this.run(this.phone, dt);
    this.run(this.viral, dt);
    this.run(this.taser, dt);
    if (!this.interior) this.run(this.helis, dt);
    if (!this.interior) this.run(this.heliCrash, dt);
    this.run(this.myCar, dt);
    if (!this.interior) this.restVehicles();
    this.safe(() => this.autosave(120));
    void MISSIONS;
  }
}
