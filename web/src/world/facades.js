// Upper floors of the Lyon buildings, painted on canvas (BAYS bays x FLOORS
// floors per texture, tinted per building by vertex colours):
//   style 0: dressed stone, French windows with small panes, iron railings,
//            pediments over the noble floor (rue de la République)
//   style 1: rendered walls in the Lyon ochres, painted window surrounds,
//            folding metal shutters or louvred wooden ones (side streets)
//   style 2: the uniform Louis XVI fronts of Place Bellecour (pilasters,
//            tall French windows, keystones, an attic storey)
// Each window gets a recessed reveal, a sill with its rain streak, glass
// that mirrors the sky, and a life behind it: sheer curtains, drapes, a
// lowered blind, geraniums on the sill. Maps: colour, night emissive (lit
// rooms), relief (normal) and roughness (smooth glass and paint, rough stone;
// its red channel tells windowRooms.js where the room shows through).
// Every window painted is also listed (`windows`, in metres on the texture)
// with what was painted round it, for its relief (windowRelief.js).

import { makeRng } from '../util.js';
import { canvas, toTexture, deriveNormalMap, BAYS, FLOORS, BAY_W, FLOOR_H } from './textures.js';

const PX = 160; // pixels per bay (3.3 m) and per floor (3.2 m)

const gray = (v) => { const k = Math.round(Math.max(0, Math.min(1, v)) * 255); return `rgb(${k},${k},${k})`; };

export function makeFacade(style, seed) {
  const rng = makeRng(seed);
  const W = PX * BAYS, H = PX * FLOORS, fh = PX;
  const c = canvas(W, H), e = canvas(W, H), hc = canvas(W, H), rc = canvas(W, H), mc = canvas(W, H);
  const g = c.getContext('2d'), ex = e.getContext('2d'), hx = hc.getContext('2d'), rx = rc.getContext('2d');
  // How much of the room behind shows through (see windowRooms.js).
  const mx = mc.getContext('2d');
  mx.fillStyle = '#000'; mx.fillRect(0, 0, W, H);
  const see = (x, y, w, h, v) => { mx.fillStyle = gray(v); mx.fillRect(x, y, w, h); };
  const relief = (x, y, w, h, v) => { hx.fillStyle = gray(v); hx.fillRect(x, y, w, h); };
  const rough = (x, y, w, h, v) => { rx.fillStyle = gray(v); rx.fillRect(x, y, w, h); };
  const both = (x, y, w, h, col, hv, rv) => { g.fillStyle = col; g.fillRect(x, y, w, h); see(x, y, w, h, 0); if (hv != null) relief(x, y, w, h, hv); if (rv != null) rough(x, y, w, h, rv); };

  // ---- Wall ------------------------------------------------------------------
  g.fillStyle = ['#f3ede3', '#f6efe4', '#f5ead8'][style];
  g.fillRect(0, 0, W, H);
  hx.fillStyle = gray(0.5); hx.fillRect(0, 0, W, H);
  rx.fillStyle = gray(style === 1 ? 0.92 : 0.86); rx.fillRect(0, 0, W, H);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);
  // Mottling: patches of damp, sun-bleached render, soot.
  for (let i = 0; i < 70; i++) {
    const x = rng() * W, y = rng() * H, r = 20 + rng() * 110;
    const dark = rng() < 0.6;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.025 + rng() * 0.05;
    gr.addColorStop(0, dark ? `rgba(90,75,60,${a})` : `rgba(255,252,245,${a * 1.4})`);
    gr.addColorStop(1, dark ? 'rgba(90,75,60,0)' : 'rgba(255,252,245,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // The surface itself: tileable noise at three scales lifts and sinks the
  // relief a little (a dressed block is never quite flat, the sand of a
  // render catches the light) and shades the colour with it.
  surface(g, hx, W, H, style, rng);
  const windows = [];

  if (style === 0) {
    // Ashlar: courses of 0.64 m, blocks of 1 to 1.5 m in stretcher bond, each
    // a slightly different shade, with fine joints: a soft V in the relief and
    // a faint line of the grime they hold.
    const ch = fh / 5;
    const wrap = (ctx, x, y, w, h) => {
      x = ((x % W) + W) % W;
      for (const oy of y + h > H ? [0, -H] : [0]) { ctx.fillRect(x, y + oy, w, h); if (x + w > W) ctx.fillRect(x - W, y + oy, w, h); }
    };
    for (let row = 0; row < 5 * FLOORS; row++) {
      const y = row * ch + 4;
      const n = Math.round(W / 62), lens = [];
      let sum = 0;
      for (let k = 0; k < n; k++) { const l = 0.8 + rng() * 0.45; lens.push(l); sum += l; }
      let x = rng() * W;
      for (let k = 0; k < n; k++) {
        const l = (lens[k] * W) / sum, t = (rng() - 0.5) * 0.08;
        g.fillStyle = t < 0 ? `rgba(105,88,70,${-t})` : `rgba(255,252,244,${t})`;
        wrap(g, x, y, l, ch);
        g.fillStyle = 'rgba(112,96,78,0.11)'; wrap(g, x, y, 1, ch);
        hx.fillStyle = gray(0.47); wrap(hx, x - 1, y, 3, ch);
        hx.fillStyle = gray(0.42); wrap(hx, x, y, 1, ch);
        x += l;
      }
      g.fillStyle = 'rgba(112,96,78,0.13)'; g.fillRect(0, y, W, 1);
      relief(0, y - 1, W, 3, 0.47); relief(0, y, W, 1, 0.41);
    }
  } else if (style === 2) {
    // Rusticated joints and pilasters between the bays.
    for (let y = 4; y < H; y += fh / 6) { g.fillStyle = 'rgba(130,110,85,0.18)'; g.fillRect(0, y, W, 1.4); relief(0, y - 1.5, W, 4.4, 0.42); relief(0, y, W, 1.4, 0.3); }
    for (let b = 0; b <= BAYS; b++) {
      const x = b * PX;
      both(x - 12, 0, 24, H, 'rgba(255,253,248,0.35)', 0.68, 0.8);
      g.fillStyle = 'rgba(120,100,80,0.22)'; g.fillRect(x + 8, 0, 4, H);
      g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x - 12, 0, 3, H);
    }
  }

  for (let f = 0; f < FLOORS; f++) {
    const y0 = H - (f + 1) * fh; // top of the floor on the canvas
    const attic = style === 2 && f === FLOORS - 1;
    // String course at the floor line, with the grime it collects.
    {
      const band = style === 1 ? 9 : 7;
      both(0, y0 + fh - band, W, band, style === 1 ? 'rgba(255,255,255,0.55)' : 'rgba(255,253,246,0.5)', 0.72, 0.8);
      g.fillStyle = 'rgba(80,65,50,0.3)'; g.fillRect(0, y0 + fh - band - 2, W, 2);
      const drip = g.createLinearGradient(0, y0 + fh, 0, y0 + fh + 18);
      drip.addColorStop(0, 'rgba(70,58,45,0.16)'); drip.addColorStop(1, 'rgba(70,58,45,0)');
      g.fillStyle = drip; g.fillRect(0, y0 + fh - (f === 0 ? 0 : 0), W, 18);
    }
    for (let b = 0; b < BAYS; b++) {
      const x0 = b * PX;
      let ww, wh, wy;
      if (style === 2) { ww = PX * 0.4; wh = fh * (attic ? 0.5 : 0.7); wy = y0 + fh * (attic ? 0.3 : 0.12); }
      else if (style === 0) { ww = PX * 0.4; wh = fh * 0.65; wy = y0 + fh * 0.13; } // tall French windows
      else { ww = PX * 0.42; wh = fh * 0.62; wy = y0 + fh * 0.16; }
      const wx = x0 + (PX - ww) / 2;
      const rec = paintWindow({ g, ex, mx, hx, rx, see, relief, rough, both, rng, style, f, attic, wx, wy, ww, wh, fh });
      // Metres from the texture's left edge and from its foot (GROUND_H).
      windows.push({ ...rec, style, f, attic, x0: (wx * BAY_W) / PX, x1: ((wx + ww) * BAY_W) / PX, y0: ((H - wy - wh) * FLOOR_H) / PX, y1: ((H - wy) * FLOOR_H) / PX });
    }
  }
  // Rain streaks from the cornice down the whole wall, here and there.
  for (let i = 0; i < 10; i++) {
    const x = rng() * W, len = 60 + rng() * 260, w = 3 + rng() * 10;
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, 'rgba(70,60,50,0.1)'); gr.addColorStop(1, 'rgba(70,60,50,0)');
    g.fillStyle = gr; g.fillRect(x, 0, w, len);
  }
  // The see-through mask rides in the red channel of the roughness map.
  const rd = rx.getImageData(0, 0, W, H), md = mx.getImageData(0, 0, W, H);
  for (let i = 0; i < rd.data.length; i += 4) rd.data[i] = md.data[i];
  rx.putImageData(rd, 0, 0);
  return { map: toTexture(c), emissive: toTexture(e), normal: deriveNormalMap(hc, 3.4), roughness: toTexture(rc, true, false), windows };
}

const SHUTTER_COLS = ['#8a8f8c', '#c9c2b2', '#e8e4da', '#6f7f6a', '#7d8f9c', '#8a6f55', '#5e6d5a', '#a7a59a'];

function paintWindow(o) {
  const { g, ex, mx, hx, rx, see, relief, rough, both, rng, style, f, attic, wx, wy, ww, wh, fh } = o;
  // Surround: moulded stone (0, 2) or a painted band (1).
  const rec = { pediment: null, lintel: false, leaves: null, closed: 0, balcony: false };
  if (style === 1) {
    both(wx - 9, wy - 10, ww + 18, wh + 12, 'rgba(255,255,255,0.62)', 0.6, 0.6);
  } else {
    both(wx - 8, wy - 10, ww + 16, wh + 12, 'rgba(255,253,246,0.78)', 0.66, 0.8);
    g.strokeStyle = 'rgba(110,92,70,0.3)'; g.lineWidth = 1; g.strokeRect(wx - 5, wy - 7, ww + 10, wh + 6);
    // The noble floor of the stone fronts (over the first balcony): a small
    // cornice on consoles and a pediment, triangular and segmental by turns.
    if (style === 0 && f === 0) {
      const tri = Math.floor(wx / PX) % 2 === 0;
      rec.pediment = tri ? 'tri' : 'seg';
      const x0 = wx - 13, x1 = wx + ww + 13, yb = wy - 10;
      for (const [k2, col] of [[g, 'rgba(255,253,246,0.9)'], [hx, gray(0.8)], [rx, gray(0.8)]]) {
        k2.fillStyle = col;
        k2.beginPath();
        if (tri) { k2.moveTo(x0, yb); k2.lineTo((x0 + x1) / 2, yb - 9); k2.lineTo(x1, yb); }
        else { k2.moveTo(x0, yb); k2.quadraticCurveTo((x0 + x1) / 2, yb - 14, x1, yb); }
        k2.closePath(); k2.fill();
      }
      // Its tympanum a shade darker, the soffit of the ledge in shadow.
      g.fillStyle = 'rgba(120,100,78,0.14)';
      g.beginPath();
      if (tri) { g.moveTo(x0 + 8, yb - 1); g.lineTo((x0 + x1) / 2, yb - 6); g.lineTo(x1 - 8, yb - 1); }
      else { g.moveTo(x0 + 8, yb - 1); g.quadraticCurveTo((x0 + x1) / 2, yb - 10, x1 - 8, yb - 1); }
      g.closePath(); g.fill();
      both(x0 - 1, yb, x1 - x0 + 2, 4, 'rgba(255,253,246,0.95)', 0.82, 0.8);
      g.fillStyle = 'rgba(80,64,48,0.35)'; g.fillRect(x0 - 1, yb + 4, x1 - x0 + 2, 2);
      // Consoles either side of the window.
      for (const cx of [wx - 9, wx + ww + 4]) { both(cx, yb + 4, 5, 12, 'rgba(250,246,236,0.95)', 0.75, 0.8); g.fillStyle = 'rgba(80,64,48,0.25)'; g.fillRect(cx + 4, yb + 4, 1, 12); }
    } else if (style === 2 || rng() < 0.5) {
      // Lintel and keystone.
      rec.lintel = true;
      both(wx - 10, wy - 16, ww + 20, 6, 'rgba(255,253,246,0.85)', 0.75, 0.8);
      g.fillStyle = 'rgba(90,72,55,0.25)'; g.fillRect(wx - 10, wy - 10, ww + 20, 2);
      g.fillStyle = 'rgba(240,232,215,1)';
      g.beginPath(); g.moveTo(wx + ww / 2 - 8, wy - 16); g.lineTo(wx + ww / 2 + 8, wy - 16); g.lineTo(wx + ww / 2 + 5, wy); g.lineTo(wx + ww / 2 - 5, wy); g.fill();
      relief(wx + ww / 2 - 7, wy - 16, 14, 14, 0.8);
    }
  }
  // Sill and the dirty streak under it.
  both(wx - 7, wy + wh, ww + 14, 4, 'rgba(255,255,255,0.75)', 0.8, 0.75);
  g.fillStyle = 'rgba(60,50,40,0.35)'; g.fillRect(wx - 7, wy + wh + 4, ww + 14, 2.5);
  const sl = 30 + rng() * 50;
  const st = g.createLinearGradient(0, wy + wh + 6, 0, wy + wh + 6 + sl);
  st.addColorStop(0, 'rgba(70,58,45,0.14)'); st.addColorStop(1, 'rgba(70,58,45,0)');
  g.fillStyle = st; g.fillRect(wx - 2, wy + wh + 6, ww + 4, sl);
  for (let k = 0; k < 3; k++) { const dx = wx + rng() * ww; g.fillStyle = st; g.fillRect(dx, wy + wh + 6, 1.5, sl * 1.4); }

  // Reveal: the wall's thickness, in shade at the top and on one side.
  both(wx, wy, ww, wh, 'rgba(178,164,146,0.95)', 0.22, 0.85);
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(wx, wy, ww, 7); g.fillRect(wx, wy, 5, wh);
  const fx = wx + 5, fy = wy + 6, fw = ww - 9, fhh = wh - 6;

  // Shutters (style 1): folding metal ones in the reveal, or louvred wooden leaves on the wall.
  let closed = 0;
  let leaves = null;
  if (style === 1) {
    const col = rng.pick(SHUTTER_COLS);
    const metal = rng() < 0.6;
    const r = rng();
    closed = r < 0.14 ? 1 : r < 0.24 ? 0.5 : 0;
    if (metal) leaves = { kind: 'metal', col };
    else leaves = { kind: 'bois', col };
    rec.leaves = leaves; rec.closed = closed;
  }

  // Glass: sky reflection on a dark room.
  const gr = g.createLinearGradient(fx, fy, fx + fw * 0.4, fy + fhh);
  gr.addColorStop(0, '#7d8c9a'); gr.addColorStop(0.35, '#465260'); gr.addColorStop(1, '#1d232a');
  both(fx, fy, fw, fhh, gr, 0.3, 0.05);
  see(fx, fy, fw, fhh, 1);
  // Life behind the glass.
  const life = rng();
  const lit = rng() < 0.36;
  const warm = rng.pick(['#ffcf7a', '#ffd99a', '#ffe7c0', '#ffd08a', '#c8d8ff']);
  const tv = lit && rng() < 0.08;
  let blind = 0;
  if (life < 0.22) {
    // Sheer net curtains over the whole window.
    g.fillStyle = 'rgba(235,232,225,0.55)'; g.fillRect(fx + 1, fy + 1, fw - 2, fhh - 2);
    see(fx + 1, fy + 1, fw - 2, fhh - 2, 0.4);
    for (let k = fx + 2; k < fx + fw - 1; k += 3) { g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(k, fy + 1, 1, fhh - 2); }
  } else if (life < 0.5) {
    // Drapes pulled to the sides.
    const dc = rng.pick(['#8a2b2b', '#c9b48a', '#2b4a6b', '#e8e0d0', '#5a6b4a', '#b07a5a']);
    const dw = fw * (0.18 + rng() * 0.1);
    for (const sx of [fx + 1, fx + fw - 1 - dw]) {
      g.fillStyle = dc; g.globalAlpha = 0.85; g.fillRect(sx, fy + 1, dw, fhh - 2); g.globalAlpha = 1;
      see(sx, fy + 1, dw, fhh - 2, 0);
      for (let k = 0; k < dw; k += 3) { g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(sx + k, fy + 1, 1, fhh - 2); }
    }
  } else if (life < 0.66) {
    // A roller blind half down.
    blind = fhh * (0.2 + rng() * 0.5);
    g.fillStyle = rng.pick(['#e8e0cc', '#d8d2c4', '#f2efe8', '#c9b89a']); g.fillRect(fx + 1, fy + 1, fw - 2, blind);
    see(fx + 1, fy + 1, fw - 2, blind + 2, 0);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(fx + 1, fy + blind, fw - 2, 2);
  }
  // Mirror streak.
  g.fillStyle = 'rgba(255,255,255,0.08)';
  g.beginPath(); g.moveTo(fx + fw * 0.15, fy + fhh); g.lineTo(fx + fw * 0.35, fy + fhh); g.lineTo(fx + fw * 0.85, fy); g.lineTo(fx + fw * 0.65, fy); g.fill();

  // Night: the room lit behind the curtains.
  if (lit) {
    const eg = ex.createRadialGradient(fx + fw / 2, fy + fhh * 0.15, 2, fx + fw / 2, fy + fhh * 0.4, fhh * 0.9);
    eg.addColorStop(0, tv ? '#9fc4ff' : warm); eg.addColorStop(1, tv ? '#304a80' : shade(warm, 0.45));
    ex.fillStyle = eg; ex.globalAlpha = 0.75 + rng() * 0.25; ex.fillRect(fx, fy, fw, fhh); ex.globalAlpha = 1;
    if (life >= 0.22 && life < 0.5) { ex.fillStyle = 'rgba(0,0,0,0.55)'; ex.fillRect(fx, fy, fw * 0.24, fhh); ex.fillRect(fx + fw * 0.76, fy, fw * 0.24, fhh); }
    if (blind) { ex.fillStyle = 'rgba(0,0,0,0.45)'; ex.fillRect(fx, fy, fw, blind); }
  }

  // Frame: two casements with small panes (stone fronts) or one transom.
  const frameCol = style === 1 ? rng.pick(['#f2f0ea', '#f2f0ea', '#e6e2da', '#7a5a3e']) : '#efebe2';
  const bar = (x, y, w, h) => { both(x, y, w, h, frameCol, 0.55, 0.45); ex.fillStyle = '#000'; ex.fillRect(x, y, w, h); };
  bar(fx, fy, fw, 3); bar(fx, fy + fhh - 3, fw, 3); bar(fx, fy, 3, fhh); bar(fx + fw - 3, fy, 3, fhh);
  bar(fx + fw / 2 - 2, fy, 4, fhh);
  if (style === 1) bar(fx, fy + fhh * 0.3, fw, 3);
  else for (let k = 1; k < (attic ? 2 : 4); k++) bar(fx, fy + (k * fhh) / (attic ? 2 : 4), fw, 2);
  // Brass espagnolette.
  g.fillStyle = '#c9a35a'; g.fillRect(fx + fw / 2 - 0.5, fy + fhh * 0.45, 1.2, 8);

  // Iron guard rail across French windows where there is no stone balcony.
  const hasBalcony = style === 0 ? f % 4 === 0 || f % 4 === 3 : style === 2 ? f % 4 === 0 : false;
  rec.balcony = hasBalcony;
  if (!hasBalcony && !attic && (style !== 1 || rng() < 0.55)) {
    const ry = fy + fhh * 0.72, rh = fhh * 0.28;
    for (const [k2, col] of [[g, '#1e1e1e'], [mx, '#000']]) {
      k2.strokeStyle = col; k2.lineWidth = 2; k2.strokeRect(wx + 1, ry, ww - 2, rh);
      k2.lineWidth = 1.2;
      for (let k = wx + 4; k < wx + ww - 2; k += 5) { k2.beginPath(); k2.moveTo(k, ry); k2.lineTo(k, ry + rh); k2.stroke(); }
      k2.beginPath(); for (let k = wx + 4; k < wx + ww - 6; k += 10) { k2.moveTo(k + 9, ry + rh / 2); k2.arc(k + 5, ry + rh / 2, 4, 0, Math.PI * 2); } k2.stroke();
    }
    relief(wx + 1, ry, ww - 2, 2, 0.75); rough(wx + 1, ry, ww - 2, rh, 0.4);
  }
  // Geraniums on the sill.
  if (rng() < (style === 1 ? 0.22 : 0.1) && !closed) {
    both(wx + 2, wy + wh - 9, ww - 4, 8, '#9a5a3a', 0.7, 0.8);
    const blob = (col, x, y, r) => { for (const [k2, c2] of [[g, col], [mx, '#000']]) { k2.fillStyle = c2; k2.beginPath(); k2.arc(x, y, r, 0, Math.PI * 2); k2.fill(); } };
    for (let k = 0; k < 14; k++) blob(`rgba(${50 + rng() * 30},${100 + rng() * 40},50,0.95)`, wx + 5 + rng() * (ww - 10), wy + wh - 11 - rng() * 6, 2.6);
    const fl = rng.pick(['#e53935', '#f06292', '#ffffff', '#ff7043']);
    for (let k = 0; k < 10; k++) blob(fl, wx + 5 + rng() * (ww - 10), wy + wh - 13 - rng() * 7, 1.8);
  }

  // Shutters.
  if (leaves) {
    const col = leaves.col;
    const slats = (x, y, w, h) => {
      both(x, y, w, h, col, 0.6, 0.5);
      for (let k = y + 2; k < y + h; k += 4) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, k, w, 1.2); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, k + 1.2, w, 1); relief(x, k, w, 1.2, 0.35); }
      ex.fillStyle = '#000'; ex.fillRect(x, y, w, h);
    };
    if (leaves.kind === 'metal') {
      // Folded in the reveal when open; drawn across when closed.
      if (closed === 1) slats(wx + 1, wy + 1, ww - 2, wh - 1);
      else if (closed === 0.5) { slats(wx + 1, wy + 1, ww / 2 - 1, wh - 1); slats(wx + ww - 7, wy + 1, 6, wh - 1); }
      else { slats(wx + 1, wy + 1, 6, wh - 1); slats(wx + ww - 7, wy + 1, 6, wh - 1); }
    } else {
      const lw = ww / 2;
      if (closed === 1) { slats(wx, wy, lw, wh); slats(wx + lw, wy, lw, wh); g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(wx + lw - 0.5, wy, 1, wh); }
      else {
        slats(wx - 9 - lw, wy - 2, lw - 2, wh + 2);
        if (closed === 0.5) slats(wx + lw, wy, lw, wh); else slats(wx + ww + 11, wy - 2, lw - 2, wh + 2);
        g.fillStyle = '#2a2a2a'; g.fillRect(wx - 13, wy + wh * 0.5, 3, 4); g.fillRect(wx + ww + 10, wy + wh * 0.5, 3, 4);
      }
    }
    // Light through the slats of a closed shutter at night.
    if (lit && closed === 1) { ex.fillStyle = shade(warm, 0.7); for (let k = wy + 3; k < wy + wh; k += 4) ex.fillRect(wx + 2, k, ww - 4, 1); }
  }
  return rec;
}

// Tileable value noise in [-1, 1] on a wrapping lattice of `cell` pixels.
function tileNoise(W, H, cell, rng) {
  const nx = W / cell, ny = H / cell, lat = new Float32Array(nx * ny), out = new Float32Array(W * H);
  for (let i = 0; i < lat.length; i++) lat[i] = rng() * 2 - 1;
  for (let y = 0; y < H; y++) {
    const fy = y / cell, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty);
    const r0 = (iy % ny) * nx, r1 = ((iy + 1) % ny) * nx;
    for (let x = 0; x < W; x++) {
      const fx = x / cell, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx);
      const c0 = ix % nx, c1 = (ix + 1) % nx;
      const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * sx;
      const b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * sx;
      out[y * W + x] = a + (b - a) * sy;
    }
  }
  return out;
}

// Wall surface: relief (grey, 0.5 flat) and colour shading from the same
// noise, smooth for dressed stone, sandier for the rendered walls.
function surface(g, hx, W, H, style, rng) {
  const big = tileNoise(W, H, 64, rng), mid = tileNoise(W, H, 16, rng), fine = tileNoise(W, H, 4, rng);
  const render = style === 1;
  const [hb, hm, hf, hw] = render ? [0.04, 0.02, 0.018, 0.012] : [0.04, 0.012, 0.005, 0.004];
  const [cb, cm, cf, cw] = render ? [0.025, 0.02, 0.025, 0.05] : [0.02, 0.014, 0.01, 0.02];
  const hd = hx.getImageData(0, 0, W, H), cd = g.getImageData(0, 0, W, H);
  const h = hd.data, c = cd.data;
  for (let i = 0, o = 0; i < W * H; i++, o += 4) {
    const w = rng() - 0.5;
    const v = 0.5 + hb * big[i] + hm * mid[i] + hf * fine[i] + hw * w;
    h[o] = h[o + 1] = h[o + 2] = Math.round(v * 255);
    const k = 1 + cb * big[i] + cm * mid[i] + cf * fine[i] + cw * w;
    c[o] = Math.min(255, c[o] * k); c[o + 1] = Math.min(255, c[o + 1] * k); c[o + 2] = Math.min(255, c[o + 2] * k);
  }
  hx.putImageData(hd, 0, 0); g.putImageData(cd, 0, 0);
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${((n >> 16) & 255) * f | 0},${((n >> 8) & 255) * f | 0},${(n & 255) * f | 0})`;
}
