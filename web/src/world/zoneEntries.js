// The ways into Lyon's pedestrian streets (tools/city/web_zones.py,
// zoneEntries.json, Métropole de Lyon): the retractable bollards of its
// CRITER traffic system (systems/bollards.js makes them rise and sink), the
// signs at the entrances of the pedestrian areas (B54, the end B55 on the
// back) and of the « zones de rencontre » (B52, B53), the « sens unique »
// signs (C12) where a driver turns into a one-way street, and the plates of
// the delivery hours under the entrance signs of a site with bollards
// (streetFurniture.js stands the signs).
//
// ?sanszones: none of it (a comparison).

import data from './zoneEntries.json';

const OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sanszones');
const TURN = Math.PI * 2;

// [{ x, z, ry (the way the sign faces), kind (0 pedestrian area, 1 zone de
// rencontre, 2 one way), plate (index in plateWords, -1 none), wall (set by
// the wall on the driver's right: no kerb there) }]
export function zoneSigns() {
  if (OFF) return [];
  return data.signs.map(([x, z, h, kind, plate, wall]) => ({ x: x / 100, z: z / 100, ry: (h / 256) * TURN, kind, plate, wall: !!wall }));
}

export const plateWords = data.plates || [];

// [{ x, z, out (heading out of the closed area), kind (0 lets the vehicles
// out only, 1 in only, 2 both ways), down: [from, to] (minutes of the day
// it stays down for the deliveries, or null), ztl }]
export function zoneBollards() {
  if (OFF) return [];
  return data.bollards.map(([x, z, h, kind, a, b, ztl]) => ({ x: x / 100, z: z / 100, out: (h / 256) * TURN, kind, down: a >= 0 && b > a ? [a, b] : null, ztl: !!ztl }));
}

// The faces of the signs, 256 px squares on one canvas: on the first row
// the entrance of a pedestrian area (B54), of a zone de rencontre (B52),
// the one-way sign (C12); under them their ends (B55, B53) and the grey
// back of a sign.
export const SIGN_CELLS = { ped: [0, 0], meet: [1, 0], one: [2, 0], pedEnd: [0, 1], meetEnd: [1, 1], back: [2, 1] };
export function drawZoneSigns(g) {
  const S = 256;
  const BLUE = '#1f56a8', WHITE = '#f4f4f0', RED = '#d42027';
  const frame = (cx, cy) => {
    // (the white rim with round corners, the blue field inside)
    const r = 26;
    const rr = (x, y, w, h, q) => { g.beginPath(); g.moveTo(x + q, y); g.arcTo(x + w, y, x + w, y + h, q); g.arcTo(x + w, y + h, x, y + h, q); g.arcTo(x, y + h, x, y, q); g.arcTo(x, y, x + w, y, q); g.closePath(); };
    g.fillStyle = WHITE; rr(cx * S + 2, cy * S + 2, S - 4, S - 4, r); g.fill();
    g.fillStyle = BLUE; rr(cx * S + 14, cy * S + 14, S - 28, S - 28, r - 10); g.fill();
  };
  const person = (x, y, h) => {
    // A standing figure, feet at y, h tall: head, body, arms, legs.
    const u = h / 10;
    g.fillStyle = WHITE;
    g.beginPath(); g.arc(x, y - h + u * 0.9, u * 0.9, 0, TURN); g.fill();
    g.beginPath(); g.moveTo(x - u * 1.3, y - h + u * 2.4); g.lineTo(x + u * 1.3, y - h + u * 2.4); g.lineTo(x + u * 1.1, y - u * 4.6); g.lineTo(x - u * 1.1, y - u * 4.6); g.closePath(); g.fill();
    g.lineCap = 'round'; g.strokeStyle = WHITE;
    g.lineWidth = u * 0.75;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * u * 1.35, y - h + u * 2.8); g.lineTo(x + s * u * 1.9, y - u * 4.4); g.stroke(); }
    g.lineWidth = u * 0.95;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * u * 0.55, y - u * 4.8); g.lineTo(x + s * u * 0.55, y - u * 0.4); g.stroke(); }
  };
  const child = (x, y, h) => {
    // A girl in a dress, an arm up to the grown-up's hand.
    const u = h / 10;
    g.fillStyle = WHITE;
    g.beginPath(); g.arc(x, y - h + u * 1.1, u * 1.1, 0, TURN); g.fill();
    g.beginPath(); g.moveTo(x - u * 0.9, y - h + u * 2.6); g.lineTo(x + u * 0.9, y - h + u * 2.6); g.lineTo(x + u * 2.0, y - u * 3.4); g.lineTo(x - u * 2.0, y - u * 3.4); g.closePath(); g.fill();
    g.lineCap = 'round'; g.strokeStyle = WHITE; g.lineWidth = u * 0.8;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * u * 0.7, y - u * 3.4); g.lineTo(x + s * u * 0.7, y - u * 0.4); g.stroke(); }
    g.beginPath(); g.moveTo(x - u * 0.9, y - h + u * 3); g.lineTo(x - u * 2.2, y - h + u * 1.2); g.stroke();
    g.beginPath(); g.moveTo(x + u * 0.9, y - h + u * 3); g.lineTo(x + u * 2.1, y - h + u * 5); g.stroke();
  };
  const walker = (x, y, h) => {
    // Walking, seen from the side.
    const u = h / 10;
    g.fillStyle = WHITE; g.strokeStyle = WHITE; g.lineCap = 'round';
    g.beginPath(); g.arc(x + u * 0.3, y - h + u * 0.9, u * 0.9, 0, TURN); g.fill();
    g.lineWidth = u * 1.5; g.beginPath(); g.moveTo(x, y - h + u * 2.5); g.lineTo(x - u * 0.4, y - u * 4.6); g.stroke();
    g.lineWidth = u * 0.8;
    g.beginPath(); g.moveTo(x - u * 0.4, y - u * 4.6); g.lineTo(x - u * 2.2, y - u * 0.2); g.stroke();
    g.beginPath(); g.moveTo(x - u * 0.4, y - u * 4.6); g.lineTo(x + u * 0.6, y - u * 2.6); g.lineTo(x + u * 2.2, y - u * 0.2); g.stroke();
    g.lineWidth = u * 0.6;
    g.beginPath(); g.moveTo(x, y - h + u * 2.8); g.lineTo(x - u * 1.6, y - u * 5.4); g.stroke();
    g.beginPath(); g.moveTo(x, y - h + u * 2.8); g.lineTo(x + u * 1.5, y - u * 6); g.lineTo(x + u * 2.6, y - u * 5.2); g.stroke();
  };
  const car = (x, y, w) => {
    // A car seen from the front.
    const u = w / 10;
    g.fillStyle = WHITE;
    g.fillRect(x - u * 5, y - u * 4.2, u * 10, u * 3.2);
    g.beginPath(); g.moveTo(x - u * 3.8, y - u * 4.2); g.lineTo(x - u * 2.8, y - u * 7.2); g.lineTo(x + u * 2.8, y - u * 7.2); g.lineTo(x + u * 3.8, y - u * 4.2); g.closePath(); g.fill();
    g.fillRect(x - u * 4.6, y - u * 1.2, u * 1.6, u * 1.6); g.fillRect(x + u * 3, y - u * 1.2, u * 1.6, u * 1.6);
    g.fillStyle = BLUE;
    g.beginPath(); g.moveTo(x - u * 3.1, y - u * 4.5); g.lineTo(x - u * 2.4, y - u * 6.5); g.lineTo(x + u * 2.4, y - u * 6.5); g.lineTo(x + u * 3.1, y - u * 4.5); g.closePath(); g.fill();
    g.beginPath(); g.arc(x - u * 3.4, y - u * 2.6, u * 0.8, 0, TURN); g.fill(); g.beginPath(); g.arc(x + u * 3.4, y - u * 2.6, u * 0.8, 0, TURN); g.fill();
  };
  const cyclist = (x, y, w) => {
    const u = w / 10;
    g.fillStyle = WHITE; g.strokeStyle = WHITE; g.lineCap = 'round';
    g.beginPath(); g.arc(x - u * 2.8, y - u * 2.2, u * 2.2, 0, TURN); g.fill();
    g.beginPath(); g.arc(x + u * 2.8, y - u * 2.2, u * 2.2, 0, TURN); g.fill();
    g.lineWidth = u * 0.9;
    g.beginPath(); g.moveTo(x - u * 0.6, y - u * 6); g.lineTo(x + u * 1.4, y - u * 4.6); g.lineTo(x + u * 0.2, y - u * 2.8); g.stroke();
    g.beginPath(); g.moveTo(x - u * 0.6, y - u * 6); g.lineTo(x + u * 1.6, y - u * 7.6); g.lineTo(x + u * 2.6, y - u * 6.2); g.stroke();
    g.beginPath(); g.arc(x + u * 1.4, y - u * 9, u * 0.9, 0, TURN); g.fill();
  };
  const limit = (x, y, r, ring) => {
    g.fillStyle = WHITE; g.beginPath(); g.arc(x, y, r, 0, TURN); g.fill();
    g.fillStyle = ring; g.beginPath(); g.arc(x, y, r * 0.92, 0, TURN); g.fill();
    g.fillStyle = WHITE; g.beginPath(); g.arc(x, y, r * 0.72, 0, TURN); g.fill();
    g.fillStyle = '#141414'; g.font = `bold ${Math.round(r * 0.95)}px 'Helvetica Neue', Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('20', x, y + r * 0.06);
  };
  const ped = (cx, cy) => {
    frame(cx, cy);
    const x0 = cx * S, y0 = cy * S;
    person(x0 + 102, y0 + 212, 160);
    child(x0 + 168, y0 + 212, 88);
  };
  const meet = (cx, cy, end) => {
    frame(cx, cy);
    const x0 = cx * S, y0 = cy * S;
    car(x0 + 92, y0 + 92, 60);
    cyclist(x0 + 168, y0 + 128, 50);
    walker(x0 + 82, y0 + 218, 110);
    limit(x0 + 184, y0 + 184, 40, end ? '#a9a9a9' : RED);
  };
  const bar = (cx, cy) => {
    // The end of the zone: a red bar from the lower left to the upper right.
    g.strokeStyle = RED; g.lineWidth = 26; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx * S + 30, cy * S + S - 30); g.lineTo(cx * S + S - 30, cy * S + 30); g.stroke();
  };
  g.clearRect(0, 0, 3 * S, 2 * S);
  ped(0, 0);
  meet(1, 0, false);
  // C12: the white arrow up on the blue square.
  {
    frame(2, 0);
    const x0 = 2 * S, y0 = 0;
    g.fillStyle = WHITE;
    g.beginPath();
    g.moveTo(x0 + 128, y0 + 44); g.lineTo(x0 + 210, y0 + 128); g.lineTo(x0 + 158, y0 + 126); g.lineTo(x0 + 158, y0 + 214);
    g.lineTo(x0 + 98, y0 + 214); g.lineTo(x0 + 98, y0 + 126); g.lineTo(x0 + 46, y0 + 128); g.closePath(); g.fill();
  }
  ped(0, 1); bar(0, 1);
  meet(1, 1, true); bar(1, 1);
  g.fillStyle = '#8a8f94'; g.fillRect(2 * S, S, S, S);
}

// A plate's face: the words, black on white with a black rim (an M9 plate).
export function drawPlate(g, w, h, words) {
  g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#141414'; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
  g.fillStyle = '#141414';
  let s = Math.round(h * 0.5);
  g.font = `bold ${s}px 'Helvetica Neue', Arial, sans-serif`;
  while (g.measureText(words).width > w - 28 && s > 10) { s -= 1; g.font = `bold ${s}px 'Helvetica Neue', Arial, sans-serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(words, w / 2, h / 2 + 2);
}
