// What he carries, as in GTA 6: no more arsenal in the pockets. On him,
// two long guns at most (one slung across the back, one in the hands), two
// handguns and one blade; the rest waits in the boot of his car or on the
// rack at the hideout. Bought, handed over or found when he is full, a gun
// pushes the least useful one of its kind out: into the boot of the car he
// came in when it stands nearby, else back to the hideout. Behind a car
// he drove (or his own), E opens the boot: the guns lie on the carpet, he
// takes one, puts one away. A gun on the ground when he is full: E swaps
// it for the one of its kind he holds (the old one is left there).
//
// Stores are { id: { clip, reserve, sup } }, the same records as
// player.ammo: g.armory.home (saved), v.armory on a car (his own car's is
// saved with it, a stolen car's comes back to the hideout when the car is
// taken away, a burnt car's is lost).

import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER } from './weapons.js';
import { copyMods, modLabel, modKey } from './gunMods.js';
import { gunGeo, BODY_MAT } from '../entities/humanoid.js';
import { dist, dampAngle } from '../util.js';

export const SLOTS = {
  long: { ids: ['shotgun', 'rifle', 'sniper'], max: 2, one: 'arme longue', many: 'armes longues' },
  hand: { ids: ['pistol', 'smg', 'taser'], max: 2, one: 'arme de poing', many: 'armes de poing' },
  melee: { ids: ['bat', 'knife', 'baton'], max: 1, one: 'arme blanche', many: 'armes blanches' },
};
export const slotOf = (id) => {
  for (const k in SLOTS) if (SLOTS[k].ids.includes(id)) return k;
  return null; // (fists, grenades, molotovs, the jerrycan: no limit)
};

const LIE = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0));
const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const nameOf = (id) => lc(WEAPONS[id].name);
// (« le », « la » or « l’ » before a weapon's name)
const theW = (id) => {
  const n = nameOf(id);
  if (/^[aeiouhéè]/i.test(n)) return `l’${n}`;
  return `${/^(carabine|batte|grenade)/.test(n) ? 'la' : 'le'} ${n}`;
};
const carName = (v) => {
  const n = lc(v.def.name);
  if (n === 'police') return 'de la voiture de police';
  if (/^[aeiouhéè]/.test(n)) return `de l’${n}`;
  return /^(taxi|fourgon)/.test(n) ? `du ${n}` : `de la ${n}`;
};
const count = (S) => S ? Object.keys(S).filter((id) => WEAPONS[id]).length : 0;
const rounds = (r) => (r.clip || 0) + (r.reserve || 0);
// (the same gun twice: one magazine pile, the mods of both)
const merge = (a, b) => { a.reserve = (a.reserve || 0) + rounds(b); copyMods(b, a); return a; };
const take = (r) => copyMods(r, { clip: r.clip || 0, reserve: r.reserve || 0 });

export class Armory {
  constructor(game) {
    this.game = game;
    this.home = {}; // the hideout's rack
    this.cars = new Set(); // cars with something in the boot
    this.active = null; // the boot he stands at
    this.swapTo = null; // a gun on the ground he could swap for
    this.t = 0;
  }

  load(data) { this.home = data && typeof data === 'object' ? data : {}; }
  reset() { if (this.active) this.finish(true); this.swapTo = null; }

  // On him, in a slot.
  carried(slot) {
    const pl = this.game.player;
    return SLOTS[slot].ids.filter((id) => pl.ammo[id]);
  }
  room(id) {
    const s = slotOf(id);
    return !s || this.game.player.ammo[id] || this.carried(s).length < SLOTS[s].max;
  }
  // Where a gun of his lies, when not on him (the hideout, a boot).
  stored(id) {
    if (this.home[id]) return this.home;
    for (const v of this.cars) if (v.armory && v.armory[id] && !v.removed) return v.armory;
    const r = this.game.myCar && this.game.myCar.rec;
    if (r && r.armory && r.armory[id] && !r.wrecked) return r.armory;
    return null;
  }
  // (« au râtelier », « au coffre »: where the one not on him waits)
  whereOf(id) { const S = this.stored(id); return !S ? '' : S === this.home ? 'au râtelier' : 'au coffre'; }
  owns(id) { return this.game.player.hasWeapon(id) || !!this.stored(id); }
  addAmmo(id, n) {
    const pl = this.game.player;
    if (pl.ammo[id]) { pl.ammo[id].reserve += n; return; }
    const S = this.stored(id);
    if (S) S[id].reserve = (S[id].reserve || 0) + n;
  }

  // A gun just put in his hands (player.giveWeapon): the same gun kept
  // elsewhere joins it, and a full slot pushes one out.
  added(id) {
    const pl = this.game.player, S = this.stored(id);
    if (S && pl.ammo[id]) { merge(pl.ammo[id], S[id]); delete S[id]; }
    this.enforce(id);
  }

  // Which one of a full slot goes: not the one kept, if possible not the
  // one in his hands, the cheapest.
  victim(slot, keep) {
    const pl = this.game.player;
    const list = this.carried(slot).filter((id) => id !== keep);
    list.sort((a, b) => (a === pl.weapon) - (b === pl.weapon) || (WEAPONS[a].price || 0) - (WEAPONS[b].price || 0));
    return list[0] || null;
  }

  enforce(keep) {
    for (const slot in SLOTS) {
      let guard = 4;
      while (this.carried(slot).length > SLOTS[slot].max && guard-- > 0) {
        const id = this.victim(slot, keep);
        if (!id) break;
        const v = this.target();
        this.stow(id, v ? this.boot(v) : this.home);
        this.say(slot, id, v);
      }
    }
  }

  // The car he came in, standing near enough to walk the gun to its boot.
  target() {
    const g = this.game, pl = g.player;
    if (g.interior) return null;
    for (const v of [pl.vehicle, pl.lastVehicle, g.myCar && g.myCar.v]) {
      if (v && this.fits(v) && dist(v.x, v.z, pl.x, pl.z) < 45) return v;
    }
    return null;
  }
  fits(v) { return !!v && !v.removed && !v.dead && !v.isBoat && !v.def.bike && !v.def.bus && !v.def.heli && !v.tram; }
  boot(v) {
    if (!v.armory) v.armory = {};
    this.cars.add(v);
    return v.armory;
  }

  say(slot, id, v) {
    const g = this.game, S = SLOTS[slot];
    const where = v ? `dans le coffre ${carName(v)}` : 'au râtelier de la planque';
    g.hud.toast(`${S.max > 1 ? `Deux ${S.many}` : `Une ${S.one}`} sur vous, pas plus : ${theW(id)} ${v ? 'file' : 'part'} ${where}.`);
    if (!g.stats.armoryTold) {
      g.stats.armoryTold = true;
      setTimeout(() => g.hud.toast('Sur vous : deux armes longues, deux armes de poing, une arme blanche. Le reste attend dans le coffre de votre voiture (E derrière elle) ou au râtelier de la planque.'), 2600);
    }
  }

  stow(id, S) {
    const pl = this.game.player, r = pl.ammo[id];
    if (!r) return;
    delete pl.ammo[id];
    if (S[id]) merge(S[id], r); else S[id] = take(r);
    if (pl.weapon === id) pl.weapon = 'fists';
  }

  fetch(id, S) {
    const pl = this.game.player, r = S[id];
    if (!r) return;
    delete S[id];
    if (pl.ammo[id]) merge(pl.ammo[id], r); else pl.ammo[id] = take(r);
    pl.weapon = id;
    this.game.weapons.reloadT = 0;
  }

  // ---- A gun on the ground, his slot full: E swaps it (pickups.js).
  canSwap(it) {
    const id = it.data.weapon || it.kind;
    return !!WEAPONS[id] && !this.room(id) ? id : null;
  }
  swapHelp(it) {
    const pl = this.game.player, id = this.canSwap(it);
    if (!id) return '';
    const slot = slotOf(id), old = SLOTS[slot].ids.includes(pl.weapon) ? pl.weapon : this.victim(slot, id);
    return `E : prendre ${theW(id)} (laisser ${theW(old)})`;
  }
  swapGround(it) {
    const g = this.game, pl = g.player, id = this.canSwap(it);
    if (!id || !it.active) return false;
    const slot = slotOf(id);
    const old = SLOTS[slot].ids.includes(pl.weapon) ? pl.weapon : this.victim(slot, id);
    if (!old) return false;
    const r = pl.ammo[old];
    delete pl.ammo[old];
    if (pl.weapon === old) pl.weapon = 'fists';
    g.pickups.remove(it);
    pl.giveWeapon(id, it.data.rounds || 12);
    pl.weapon = id;
    g.pickups.dropCash(pl.x + Math.sin(pl.heading) * 0.5, pl.z + Math.cos(pl.heading) * 0.5, 0, old, pl.y || 0, Math.max(1, rounds(r)), copyMods(r));
    g.audio.pickup();
    g.hud.toast(`Vous laissez ${theW(old)} pour ${theW(id)}.`);
    this.swapTo = null;
    return true;
  }

  // ---- The boot: behind a car he drove, his own, or one holding his guns.
  bootNear(pl) {
    const g = this.game;
    let best = null, bd = 1.6;
    for (const v of g.vehicles) {
      if (!this.fits(v) || v.speed > 0.3 || (v.driver && v.driver !== 'player')) continue;
      if (!(v === pl.lastVehicle || v.personal || count(v.armory))) continue;
      const dx = v.x - pl.x, dz = v.z - pl.z;
      if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const bx = v.x - fx * (v.halfL + 0.5), bz = v.z - fz * (v.halfL + 0.5);
      const d = dist(bx, bz, pl.x, pl.z);
      if (d < bd) { bd = d; best = v; }
    }
    if (best && !count(best.armory) && !WEAPON_ORDER.some((id) => id !== 'fists' && pl.ammo[id])) return null;
    return best;
  }

  open(v) {
    const g = this.game, b = v.boot;
    if (b && !b.torn) { b.hold = b.max; b.holdT = 1e6; v.doorBusy = true; }
    this.active = { v, t: 0, phase: 'open' };
    this.boot(v);
    if (g.audio.door) g.audio.door();
    return true;
  }

  // Each frame while at the boot (Player.updateOnFoot): to the bumper,
  // lid up, the menu (the game pauses), lid down.
  updatePlayer(dt) {
    const g = this.game, pl = g.player, A = this.active, v = A.v;
    A.t += dt;
    if (v.removed || v.dead || pl.dead || pl.rag || pl.vehicle || (A.phase === 'open' && g.input.aiming())) { this.finish(true); return false; }
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const sx = v.x - fx * (v.halfL + 0.55), sz = v.z - fz * (v.halfL + 0.55);
    const k = Math.min(1, dt * 8);
    const nx = pl.x + (sx - pl.x) * k, nz = pl.z + (sz - pl.z) * k;
    if (g.grid.walkable(nx, nz)) { pl.x = nx; pl.z = nz; }
    pl.speed = 0; pl.vx = pl.vz = 0;
    pl.heading = dampAngle(pl.heading, Math.atan2(v.x - pl.x, v.z - pl.z), 10, dt);
    pl.h.gun.visible = false;
    if (A.phase === 'open' && A.t > 0.6) { A.phase = 'menu'; this.menu(v.armory, v); }
    else if (A.phase === 'menu' && !g.hud.shopOpen) { A.phase = 'close'; A.t = 0; }
    else if (A.phase === 'close') {
      if (A.t > 0.2 && v.boot && v.boot.hold) { v.boot.hold = 0; v.boot.holdT = 0; v.doorBusy = true; }
      if (A.t > 0.55) { this.finish(false); if (g.audio.door) g.audio.door(); }
    }
    pl.h.animate(dt, 0, A.phase === 'close' && A.t > 0.25 ? 'idle' : 'work');
    return true;
  }

  finish(quick) {
    const A = this.active;
    this.active = null;
    if (!A) return;
    const b = A.v.boot;
    if (b && b.hold) { b.hold = 0; b.holdT = 0; A.v.doorBusy = true; }
    if (quick && this.game.hud.shopOpen) this.game.hud.closeShop();
  }

  // The list: what lies there (take), what he has on him (put away).
  menu(S, v) {
    const g = this.game, pl = g.player, hud = g.hud;
    const items = [];
    const desc = () => Object.keys(SLOTS).map((k) => `${this.carried(k).length}/${SLOTS[k].max} ${SLOTS[k].max > 1 ? SLOTS[k].many : SLOTS[k].one}`).join(' · ');
    const again = () => { hud.closeShop(); this.menu(S, v); return false; };
    for (const id of WEAPON_ORDER) {
      const r = S[id];
      if (!r || !WEAPONS[id]) continue;
      const w = WEAPONS[id], slot = slotOf(id);
      const out = slot && !this.room(id) ? (SLOTS[slot].ids.includes(pl.weapon) ? pl.weapon : this.victim(slot, id)) : null;
      const n = w.melee || w.pour ? '' : w.throw ? ` × ${rounds(r)}` : ` · ${rounds(r)} cartouches`;
      items.push({ label: `Prendre ${theW(id)}${n}${modLabel(id, r) ? ` · ${modLabel(id, r)}` : ''}${out ? ` (ranger ${theW(out)})` : ''}`, tag: 'Prendre', action: () => {
        if (out) this.stow(out, S);
        this.fetch(id, S);
        g.audio.pickup();
        return again();
      } });
    }
    for (const id of WEAPON_ORDER) {
      if (id === 'fists' || !pl.ammo[id] || !WEAPONS[id]) continue;
      items.push({ label: `Ranger ${theW(id)}`, tag: 'Ranger', action: () => {
        this.stow(id, S);
        g.audio.noiseBurst(0.08, 400, 0.18);
        return again();
      } });
    }
    const title = v ? `Coffre ${carName(v)}` : 'Râtelier de la planque';
    hud.shop(title, `Sur vous : ${desc()}.${items.length ? '' : ' Rien à ranger, rien à prendre.'}`, items);
  }

  // The hideout's rack (lieuxDefs.js): the same list, no lid to lift.
  rack() { this.menu(this.home, null); }

  // ---- Every frame: the guns seen in open boots, cars gone, too much on him.
  update(dt) {
    const g = this.game;
    for (const v of this.cars) this.show(v);
    if ((this.t -= dt) > 0) return;
    this.t = 0.5;
    const pl = g.player;
    for (const v of this.cars) {
      if (!v.removed && !v.dead) continue;
      this.cars.delete(v);
      if (v.armoryMesh) { v.armoryMesh.removeFromParent(); v.armoryMesh = null; }
      const n = count(v.armory);
      if (!n) continue;
      if (v.dead) {
        if (g.myCar && g.myCar.rec && g.myCar.rec.armory === v.armory) g.myCar.rec.armory = null;
        g.hud.toast(n > 1 ? `Les ${n} armes du coffre ont brûlé avec la voiture.` : 'L’arme du coffre a brûlé avec la voiture.');
      } else if (v.personal && g.myCar && g.myCar.rec) {
        // (his own car: they stay in it, wherever Sami keeps it)
        g.myCar.rec.armory = v.armory;
        continue;
      } else {
        for (const id in v.armory) { if (this.home[id]) merge(this.home[id], v.armory[id]); else this.home[id] = v.armory[id]; }
        g.hud.toast(`La voiture où vous aviez laissé ${n > 1 ? `${n} armes est partie : Lulu les a fait` : 'une arme est partie : Lulu l’a fait'} remonter à la planque.`);
      }
      v.armory = null;
    }
    if (!pl.dead && !this.active && !g.hud.shopOpen && !(g.arrest && g.arrest.A)) this.enforce(null);
  }

  // Guns lying in the boot, seen when the lid is up.
  show(v) {
    const b = v.boot, open = b && !b.torn ? b.a > 0.3 : this.active && this.active.v === v;
    const n = count(v.armory);
    if (!open || !n || !v.mesh || v.removed) { if (v.armoryMesh) v.armoryMesh.visible = false; return; }
    const key = Object.keys(v.armory).map((id) => id + modKey(id, v.armory[id])).join(',');
    if (!v.armoryMesh || v.armoryMesh.userData.key !== key) {
      if (v.armoryMesh) v.armoryMesh.removeFromParent();
      const grp = new THREE.Group();
      grp.userData.key = key;
      Object.keys(v.armory).filter((id) => WEAPONS[id]).forEach((id, i) => {
        const mk = modKey(id, v.armory[id]);
        const m = new THREE.Mesh(gunGeo((WEAPONS[id].gun || 'pistol') + (mk ? ':' + mk : '')), BODY_MAT);
        // (lying across the boot floor, barrel to the side, sights up, one
        // behind the other: the gun's barrel is its −y, its top +z)
        m.quaternion.setFromRotationMatrix(LIE);
        const long = SLOTS.long.ids.includes(id);
        m.position.set(long ? 0.2 : 0.35 - (i % 2) * 0.5, 0.64 + i * 0.012, -v.halfL + 0.42 + i * 0.13);
        grp.add(m);
      });
      v.mesh.add(grp);
      v.armoryMesh = grp;
    }
    v.armoryMesh.visible = true;
  }
}
