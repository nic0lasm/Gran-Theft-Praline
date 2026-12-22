// On-foot motion with weight: the body has momentum, so it speeds up and
// slows down over a stride or two, turns in arcs that widen with speed, plants
// and pivots on a sharp change of direction, and leans into turns and
// against braking. While aiming it strafes instead: it keeps facing the aim
// and steps sideways or backwards (the avatar turns its legs to the travel
// direction, see avatar.js).
//
// State kept on the mover `o`: heading, speed (m/s, along the heading or the
// strafe direction), vx/vz, turnRate (rad/s), pivot, strafeYaw, lean.

import { clamp, wrapAngle } from '../util.js';

// Accelerations (m/s²) and turn rates (rad/s).
// (a real runner takes 2 s to get going; at the keys that feels like
// wading. The body answers within a quarter of a second, the lean and the
// strides carry the weight.)
const ACC_WALK = 17, ACC_RUN = 14, ACC_SPRINT = 7;
const DEC_WALK = 18, DEC_RUN = 21, DEC_PIVOT = 30;
const TURN_SLOW = 17, TURN_FAST = 5.2;
const STRAFE_ACC = 17;

const approach = (a, b, d) => (a < b ? Math.min(b, a + d) : Math.max(b, a - d));

// want: travel direction (rad) or null; speed: wanted m/s; face: aim
// direction (rad) to keep facing while strafing, or null; air: off the ground.
export function stepMotion(o, dt, want, speed, face, air) {
  const h0 = o.heading, s0 = o.speed || 0;
  o.turnRate = o.turnRate || 0;
  if (face != null) {
    // Strafing: the body keeps facing the aim, the travel goes anywhere.
    o.pivot = false;
    o.heading += wrapAngle(face - o.heading) * (1 - Math.exp(-20 * dt));
    const tx = want == null ? 0 : Math.sin(want) * speed, tz = want == null ? 0 : Math.cos(want) * speed;
    const dx = tx - (o.vx || 0), dz = tz - (o.vz || 0), d = Math.hypot(dx, dz);
    const k = d > 1e-6 ? Math.min(1, ((air ? 2 : STRAFE_ACC) * dt) / d) : 0;
    o.vx = (o.vx || 0) + dx * k; o.vz = (o.vz || 0) + dz * k;
    o.speed = Math.hypot(o.vx, o.vz);
    if (o.speed > 0.25) o.strafeYaw = wrapAngle(Math.atan2(o.vx, o.vz) - o.heading);
  } else {
    o.strafeYaw = 0;
    let sp = s0;
    if (air) {
      // In the air: momentum carries, a little steering.
      if (want != null) o.heading += clamp(wrapAngle(want - o.heading), -2 * dt, 2 * dt);
    } else if (want == null) {
      o.pivot = false;
      sp = approach(sp, 0, (sp > 4.5 ? DEC_RUN : DEC_WALK) * dt);
      o.turnRate *= Math.exp(-12 * dt);
      o.heading += o.turnRate * dt;
    } else {
      const delta = wrapAngle(want - o.heading);
      if (!o.pivot && sp > 3 && Math.abs(delta) > 2.1) o.pivot = true;
      if (o.pivot) {
        // Sharp reversal at speed: brake on the planted foot, then swing round.
        sp = approach(sp, 0.6, DEC_PIVOT * dt);
        const rate = sp > 1.6 ? 4 : 18;
        o.turnRate = clamp(delta * 16, -rate, rate);
        o.heading += o.turnRate * dt;
        if (Math.abs(wrapAngle(want - o.heading)) < 0.45) o.pivot = false;
      } else {
        // Turn rate falls with speed: wide arcs at a sprint, tight at a walk.
        const wmax = TURN_SLOW + (TURN_FAST - TURN_SLOW) * clamp((sp - 1) / 6, 0, 1);
        const wantRate = clamp(delta * 14, -wmax, wmax);
        o.turnRate = approach(o.turnRate, wantRate, 190 * dt);
        o.heading += o.turnRate * dt;
        // Slower through tight turns.
        let tgt = speed * (1 - 0.35 * clamp((Math.abs(delta) - 0.6) / 1.2, 0, 1));
        // (setting off another way than he faces: he turns on the spot first)
        if (sp < 1.2 && Math.abs(delta) > 1) tgt = Math.min(tgt, 0.5);
        if (sp < tgt) sp = Math.min(tgt, sp + (sp < 2 ? ACC_WALK : sp < 4.6 ? ACC_RUN : ACC_SPRINT) * dt);
        else sp = approach(sp, tgt, (sp > 4.5 ? DEC_RUN : DEC_WALK) * dt);
      }
    }
    o.speed = sp;
    o.vx = Math.sin(o.heading) * sp;
    o.vz = Math.cos(o.heading) * sp;
  }
  o.heading = wrapAngle(o.heading);
  // Lean into the turn (centripetal) and against speed changes.
  const w = dt > 0 ? wrapAngle(o.heading - h0) / dt : 0;
  const acc = dt > 0 ? (o.speed - s0) / dt : 0;
  const L = o.lean || (o.lean = { roll: 0, pitch: 0 });
  // (and into the wind: systems/windPush.js sets o.wlP, o.wlR)
  const roll = air ? L.roll : clamp(-w * o.speed * 0.016, -0.2, 0.2) + (o.wlR || 0);
  const pitch = air ? 0 : (face != null ? 0 : clamp(acc * 0.0065, -0.11, 0.09)) + (o.wlP || 0);
  const k = 1 - Math.exp(-7 * dt);
  L.roll += (roll - L.roll) * k;
  L.pitch += (pitch - L.pitch) * k;
}

// Put the heading and lean on a root (rotation order YXZ: yaw, then the
// lean about the body's own axes, pivoting at the feet).
export function leanPose(root, heading, lean) {
  root.rotation.order = 'YXZ';
  root.rotation.set(lean ? lean.pitch : 0, heading, lean ? lean.roll : 0);
}

// Lean for a mover steered elsewhere (people): w = turn rate, speed in m/s.
export function turnLean(o, dt, w, speed) {
  const L = o.lean || (o.lean = { roll: 0, pitch: 0 });
  const k = 1 - Math.exp(-6 * dt);
  L.roll += (clamp(-w * speed * 0.02, -0.15, 0.15) + (o.wlR || 0) - L.roll) * k;
  L.pitch += ((o.wlP || 0) - L.pitch) * k;
}
