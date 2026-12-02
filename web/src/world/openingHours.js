// Opening hours as OpenStreetMap writes them ("Mo-Sa 10:00-19:00; Su off",
// "Tu-Fr 12:00-14:00,19:00-22:30", "Mo-Su 19:00-01:00", "24/7"…), read into
// a week: for each day (Monday first) its open ranges in hours, a range
// past midnight ending after 24. Rules separated by ";" replace the days
// they name, those added with "," or "||" add to them. What cannot be read
// falls back on the usual hours of the trade.

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const DAY_RE = /^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/;
const RANGE_RE = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})\+?$/;

function days(sel) {
  const out = new Set();
  for (const part of sel.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = DAY_RE.exec(part);
    if (!m) { if (part === 'PH' || part === 'SH') continue; return null; }
    const a = DAYS.indexOf(m[1]), b = m[2] ? DAYS.indexOf(m[2]) : a;
    for (let d = a; ; d = (d + 1) % 7) { out.add(d); if (d === b) break; }
  }
  return out;
}

function ranges(spec) {
  const out = [];
  for (const part of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = RANGE_RE.exec(part);
    if (!m) return null;
    const a = +m[1] + m[2] / 60;
    let b = +m[3] + m[4] / 60;
    if (b <= a) b += 24;
    out.push([a, b]);
  }
  return out;
}

// The week of an opening-hours string, or null.
export function parseHours(s) {
  if (!s) return null;
  s = s.trim();
  if (s === '24/7') return DAYS.map(() => [[0, 24]]);
  const week = DAYS.map(() => []);
  // Rules: ";" replaces, "||" and a "," before another day list add.
  const rules = [];
  for (const [i, chunk] of s.split('||').entries()) {
    chunk.split(';').forEach((r, k) => {
      r.split(/(?<=\d)\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)\b)/).forEach((q, j) => rules.push({ text: q.replace(/"[^"]*"/g, '').trim(), add: i > 0 || j > 0 || k === 0 }));
    });
  }
  let any = false;
  for (const { text, add } of rules) {
    if (!text) continue;
    const toks = text.split(/\s+/);
    // Leading day list (it may hold spaces after its commas: "Mo-We, Fr").
    let k = 0, sel = '';
    while (k < toks.length && /^(Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)/.test(toks[k])) sel += toks[k++];
    const set = sel ? days(sel) : new Set([0, 1, 2, 3, 4, 5, 6]);
    if (!set) return null;
    const rest = toks.slice(k).filter((t) => t !== 'open').join('');
    let rs;
    if (rest === 'off' || rest === 'closed') rs = [];
    else if (rest === '' && sel) rs = [[0, 24]];
    else { rs = ranges(rest); if (!rs) return null; }
    for (const d of set) week[d] = add && week[d].length ? week[d].concat(rs) : rs.slice();
    any = true;
  }
  return any ? week : null;
}

// The usual hours of a trade (window display key of realShops.js).
const USUAL = {
  bouchon: 'Mo-Su 11:45-14:30,19:00-23:00', fastfood: 'Mo-Su 11:00-23:00', cafe: 'Mo-Su 07:30-01:00',
  bread: 'Tu-Su 07:00-19:30', pharma: 'Mo-Sa 08:30-20:00', bank: 'Tu-Fr 09:00-12:30,13:45-17:30; Sa 09:00-12:30',
  press: 'Mo-Sa 07:00-20:00', grocery: 'Mo-Sa 08:30-21:00; Su 09:00-13:00', chocolate: 'Mo-Sa 09:30-19:00',
  salon: 'Tu-Sa 09:00-19:00', listings: 'Mo-Fr 09:30-12:30,14:00-19:00; Sa 10:00-17:00', gym: 'Mo-Fr 06:30-22:30; Sa-Su 09:00-19:00',
  laundry: 'Mo-Su 07:00-22:00',
};
export function usualHours(goods) {
  return parseHours(USUAL[goods] || 'Mo-Sa 10:00-19:00');
}

// Open on day d (Monday 0) at hour t?
export function isOpen(week, d, t) {
  for (const [a, b] of week[d]) if (t >= a && t < b) return true;
  for (const [, b] of week[(d + 6) % 7]) if (b > 24 && t < b - 24) return true;
  return false;
}

// Within the day's trading, from its first opening to its last closing (a
// shop closed for lunch keeps its shutter up)?
export function isTrading(week, d, t) {
  const day = week[d];
  if (day.length) {
    let a = 24, b = 0;
    for (const r of day) { a = Math.min(a, r[0]); b = Math.max(b, r[1]); }
    if (t >= a && t < b) return true;
  }
  for (const [, b] of week[(d + 6) % 7]) if (b > 24 && t < b - 24) return true;
  return false;
}

// The sales in France: from the second Wednesday of January and the last
// one of June, four weeks (near enough).
export function onSale(d) {
  const m = d.getMonth(), day = d.getDate();
  return (m === 0 && day >= 8) || (m === 1 && day <= 4) || (m === 5 && day >= 24) || (m === 6 && day <= 21);
}
