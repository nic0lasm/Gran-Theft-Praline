// What stands in the shops behind the glass, so that the rooms have depth
// seen from the pavement and not only their painted back wall:
//   - the clothes shops: headless mannequins dressed in the window, rails of
//     garments on hangers running back into the shop, a table of folded
//     piles; the shoe shops a table of pairs and low stools;
//   - the cafés and restaurants: a row of tables and chairs along the window
//     (checked cloths in the bouchons);
//   - the jewellers: plinths of dark velvet in the window under the glass.
// All of it goes into the rooms' mesh, its colours taken from swatches of
// the display atlas (FABRIC, PROP), so it glows with the room at night.

// Swatch colours, painted by displayAtlas (realShops.js).
export const FABRIC = ['#1c1c1e', '#f1efe9', '#2b3a55', '#7a1f2b', '#c9b48a', '#5b6b4a', '#8e9aa6', '#d8a7a0', '#3c2f2a', '#b5643c', '#e4d9c4', '#4a5a78', '#9b2335'];
export const PROP = ['#d9dadb', '#232323', '#9a7350', '#f1f0ec', '#e6dccd', '#3a1f2a'];
const [CHROME, BLACK, OAK, LACQUER, SKIN, VELVET] = PROP.map((_, i) => i);

// Tapered prism round a vertical axis at (u, d): rx along the wall, rd
// into the room, at y0 and y1; smooth sides, a lid on top if asked.
function prism(acc, F, u, d, y0, y1, r0, r1, uv, lid = false, sides = 8) {
  const { P } = F, [a0, b0, a1, b1] = uv;
  const at = (k, y, r) => { const t = (k / sides) * Math.PI * 2; return P(u + Math.cos(t) * r[0], y, d + Math.sin(t) * r[1]); };
  const nrm = (k) => { const t = (k / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); return [F.T[0] * c + F.N[0] * s, 0, F.T[2] * c + F.N[2] * s]; };
  for (let k = 0; k < sides; k++) {
    const q = [at(k, y0, r0), at(k + 1, y0, r0), at(k + 1, y1, r1), at(k, y1, r1)];
    const n0 = nrm(k), n1 = nrm(k + 1), us = [a0 + ((a1 - a0) * k) / sides, a0 + ((a1 - a0) * (k + 1)) / sides];
    const uvq = [[us[0], b0], [us[1], b0], [us[1], b1], [us[0], b1]], nq = [n0, n1, n1, n0];
    // Wound to face out.
    const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
    const out = (e1[1] * e2[2] - e1[2] * e2[1]) * (n0[0] + n1[0]) + (e1[0] * e2[1] - e1[1] * e2[0]) * (n0[2] + n1[2]);
    for (const i of out >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      acc.p.push(...q[i]); acc.n.push(...nq[i]); acc.uv.push(...uvq[i]); acc.c.push(1, 1, 1);
    }
  }
  if (lid) {
    const c = P(u, y1, d);
    for (let k = 0; k < sides; k++) {
      const a = at(k, y1, r1), b = at(k + 1, y1, r1);
      const e1 = [a[0] - c[0], a[2] - c[2]], e2 = [b[0] - c[0], b[2] - c[2]];
      const tri = e1[1] * e2[0] - e1[0] * e2[1] >= 0 ? [c, a, b] : [c, b, a];
      for (const p of tri) { acc.p.push(...p); acc.n.push(0, 1, 0); acc.uv.push((a0 + a1) / 2, (b0 + b1) / 2); acc.c.push(1, 1, 1); }
    }
  }
}

// Box in the front's frame (u along the wall, d out of it, so negative in
// the room), every face, one swatch.
function block(acc, F, u0, u1, y0, y1, d0, d1, uv) {
  const { P } = F, q = (pts, n) => acc.quad(pts, n, [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]], [1, 1, 1]);
  q([P(u0, y0, d1), P(u1, y0, d1), P(u1, y1, d1), P(u0, y1, d1)], F.N);
  q([P(u0, y0, d0), P(u1, y0, d0), P(u1, y1, d0), P(u0, y1, d0)], F.B);
  q([P(u0, y0, d0), P(u0, y0, d1), P(u0, y1, d1), P(u0, y1, d0)], F.L);
  q([P(u1, y0, d1), P(u1, y0, d0), P(u1, y1, d0), P(u1, y1, d1)], F.T);
  q([P(u0, y1, d1), P(u1, y1, d1), P(u1, y1, d0), P(u0, y1, d0)], F.U);
}

// A garment on its hanger, its broad face square to the rail (which runs
// into the room along d): narrower at the shoulders.
function garment(acc, F, u, d, top, len, wid, uv) {
  const { P } = F, t = 0.03, s = wid * 0.38, b = wid / 2, y0 = top - len;
  const front = [P(u - b, y0, d + t), P(u + b, y0, d + t), P(u + s, top, d + t), P(u - s, top, d + t)];
  const back = [P(u - b, y0, d - t), P(u + b, y0, d - t), P(u + s, top, d - t), P(u - s, top, d - t)];
  const q = (pts, n, w) => acc.quad(pts, n, w, [1, 1, 1]);
  const full = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
  q(front, F.N, full); q(back, F.B, full);
  const edge = [[uv[0], uv[1]], [uv[0] + 0.15 * (uv[2] - uv[0]), uv[1]], [uv[0] + 0.15 * (uv[2] - uv[0]), uv[3]], [uv[0], uv[3]]];
  q([back[0], front[0], front[3], back[3]], F.L, edge); q([front[1], back[1], back[2], front[2]], F.T, edge);
}

// A headless mannequin on its stand, in trousers or a dress, facing out.
function mannequin(acc, F, u, d, sw, rng) {
  const top = sw.fabric(), bottom = rng() < 0.4 ? null : sw.fabric(), body = sw.prop(rng() < 0.6 ? LACQUER : rng() < 0.5 ? SKIN : BLACK);
  prism(acc, F, u, d, 0.0, 0.025, [0.18, 0.18], [0.18, 0.18], sw.prop(BLACK), true, 10);
  prism(acc, F, u, d - 0.02, 0.025, 0.12, [0.012, 0.012], [0.012, 0.012], sw.prop(CHROME), false, 5);
  if (bottom) {
    for (const s of [-1, 1]) prism(acc, F, u + s * 0.07, d, 0.12, 0.92, [0.05, 0.05], [0.075, 0.07], bottom, false, 6);
    prism(acc, F, u, d, 0.88, 1.05, [0.17, 0.11], [0.15, 0.1], bottom, false);
  } else {
    // A dress from the chest down to the knees, the legs below it.
    for (const s of [-1, 1]) prism(acc, F, u + s * 0.065, d, 0.12, 0.55, [0.035, 0.035], [0.045, 0.045], body, false, 6);
    prism(acc, F, u, d, 0.5, 1.05, [0.25, 0.18], [0.15, 0.1], top, false);
  }
  prism(acc, F, u, d, 1.05, 1.18, [0.15, 0.1], [0.135, 0.095], top, false);
  prism(acc, F, u, d, 1.18, 1.43, [0.135, 0.095], [0.19, 0.11], top, false);
  prism(acc, F, u, d, 1.43, 1.5, [0.19, 0.11], [0.08, 0.06], top, true);
  prism(acc, F, u, d, 1.5, 1.57, [0.045, 0.045], [0.04, 0.04], body, true, 6);
}

// o: the room ({g0, g1, d0, d1, dIn, dBack, ceil}) and the swatches; rng
// apart from the front's own.
export function furnish(f, acc, F, o, sw, rng) {
  const { g0, g1, d0, d1, dIn, dBack } = o, depth = dIn - dBack, width = g1 - g0;
  const clearOfDoor = (u, r) => u + r < d0 - 0.35 || u - r > d1 + 0.35;
  if (f.g === 'clothes' || f.g === 'shoes') {
    // The window: mannequins, a pace behind the glass.
    if (f.g === 'clothes') {
      const n = Math.min(width > 6 ? 3 : 2, Math.floor(width / 1.3));
      for (let i = 0; i < n; i++) {
        const u = g0 + ((i + 0.5) * width) / n + (rng() - 0.5) * 0.3;
        if (clearOfDoor(u, 0.25)) mannequin(acc, F, u, dIn - 0.75 - rng() * 0.3, sw, rng);
      }
    }
    // Rails into the shop on chrome uprights, garments of a few colours.
    if (depth > 2.4 && width > 2.6) {
      const ra = dIn - 1.6, rb = Math.max(dBack + 0.6, ra - 3.2), rails = width > 4.6 ? [-0.9, 0.9] : [0];
      for (const k of rails) {
        const u = (g0 + g1) / 2 + k + (rng() - 0.5) * 0.3, y = 1.55 + rng() * 0.15;
        if (f.g === 'shoes') break;
        block(acc, F, u - 0.012, u + 0.012, y, y + 0.025, rb - 0.05, ra + 0.05, sw.prop(CHROME));
        for (const d of [ra, rb]) block(acc, F, u - 0.015, u + 0.015, 0, y, d - 0.015, d + 0.015, sw.prop(CHROME));
        const cols = [sw.fabric(), sw.fabric(), sw.fabric()], long = rng() < 0.4;
        for (let d = ra - 0.1; d > rb + 0.1; d -= 0.1 + rng() * 0.06) {
          garment(acc, F, u, d, y - 0.02, (long ? 0.95 : 0.65) + rng() * 0.2, 0.42 + rng() * 0.08, cols[Math.floor(rng() * cols.length)]);
        }
      }
    }
    // A table of folded piles (or of pairs), and stools in the shoe shops.
    if (depth > 2 && width > 2.4) {
      const u = (g0 + g1) / 2 + (rng() - 0.5) * 0.4, d = dIn - (depth > 4 ? 3.4 : 1.5), w = 0.6, l = 0.45;
      if (clearOfDoor(u, w) || depth > 3) {
        const top = sw.prop(rng() < 0.5 ? OAK : LACQUER);
        block(acc, F, u - w, u + w, 0.72, 0.76, d - l, d + l, top);
        for (const a of [-1, 1]) block(acc, F, u + a * (w - 0.06) - 0.03, u + a * (w - 0.06) + 0.03, 0, 0.72, d - l + 0.04, d + l - 0.04, top);
        for (let i = 0; i < 6; i++) {
          const pu = u - w + 0.2 + (i % 3) * ((2 * w - 0.4) / 2), pd = d + (i < 3 ? -0.2 : 0.2);
          if (f.g === 'shoes') {
            const c = sw.fabric();
            for (const s of [-0.055, 0.055]) block(acc, F, pu + s - 0.04, pu + s + 0.04, 0.76, 0.86, pd - 0.13, pd + 0.13, c);
          } else {
            const c = sw.fabric(), h = 0.08 + Math.floor(rng() * 4) * 0.035;
            block(acc, F, pu - 0.15, pu + 0.15, 0.76, 0.76 + h, pd - 0.12, pd + 0.12, c);
          }
        }
        if (f.g === 'shoes') for (const s of [-1, 1]) prism(acc, F, u + s * (w + 0.45), d, 0, 0.42, [0.2, 0.2], [0.2, 0.2], sw.fabric(), true, 10);
      }
    }
    return;
  }
  if (f.g === 'bouchon' || f.g === 'cafe' || f.g === 'fastfood') {
    if (depth < 1.8) return;
    const d = dIn - 0.85, cloth = f.g === 'bouchon' ? sw.fabric(rng() < 0.7 ? 12 : 1) : null;
    const wood = sw.prop(f.g === 'fastfood' ? LACQUER : OAK), metal = sw.prop(BLACK);
    for (let u = g0 + 0.6; u <= g1 - 0.6; u += 1.5) {
      if (!clearOfDoor(u, 0.45)) continue;
      // Table: a top (or its cloth), a pedestal, a foot.
      if (cloth) block(acc, F, u - 0.37, u + 0.37, 0.6, 0.76, d - 0.37, d + 0.37, cloth);
      else block(acc, F, u - 0.35, u + 0.35, 0.72, 0.76, d - 0.35, d + 0.35, wood);
      prism(acc, F, u, d, 0.02, 0.72, [0.035, 0.035], [0.035, 0.035], metal, false, 6);
      block(acc, F, u - 0.22, u + 0.22, 0, 0.03, d - 0.22, d + 0.22, metal);
      // Two chairs, across the table along the window.
      for (const s of [-1, 1]) {
        const cu = u + s * 0.55;
        block(acc, F, cu - 0.2, cu + 0.2, 0.44, 0.48, d - 0.2, d + 0.2, wood);
        block(acc, F, cu + s * 0.17, cu + s * 0.21, 0.48, 0.9, d - 0.19, d + 0.19, wood);
        for (const a of [-1, 1]) block(acc, F, cu + a * 0.17 - 0.012, cu + a * 0.17 + 0.012, 0, 0.44, d - 0.17, d + 0.17, metal);
      }
    }
    return;
  }
  if (f.g === 'jewels') {
    // Plinths in the window, a piece on each.
    const n = Math.max(1, Math.floor(width / 0.9));
    for (let i = 0; i < n; i++) {
      const u = g0 + ((i + 0.5) * width) / n, h = 0.75 + rng() * 0.35;
      if (!clearOfDoor(u, 0.2)) continue;
      block(acc, F, u - 0.17, u + 0.17, 0, h, dIn - 0.55, dIn - 0.21, sw.prop(rng() < 0.6 ? VELVET : BLACK));
      prism(acc, F, u, dIn - 0.38, h, h + 0.16, [0.05, 0.05], [0.035, 0.035], sw.prop(VELVET), true, 6);
      block(acc, F, u - 0.03, u + 0.03, h + 0.1, h + 0.14, dIn - 0.395, dIn - 0.365, sw.prop(CHROME));
    }
  }
}
