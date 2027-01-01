// Collects the real price history the beginners' course teaches from and writes shared/coursedata.json. Run: node scripts/course-data.mjs
// Sources: Bitstamp's public price history (Bitcoin, Ether, euro), the European Central Bank's daily reference rates (euro against the Swiss franc)
// and the OECD's monthly index of Australian share prices, read through FRED. Nothing here needs a key.
import fs from 'node:fs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), at = (s) => Date.parse(`${s}Z`) / 1000;
async function bitstamp(pair, step, from, to, scale) {
  const out = []; let t = at(from); const end = at(to);
  while (t < end) {
    const r = await fetch(`https://www.bitstamp.net/api/v2/ohlc/${pair}/?step=${step}&limit=1000&start=${t}`); if (!r.ok) throw new Error(`${pair} ${r.status}`);
    const d = (await r.json()).data.ohlc; if (!d.length) break;
    for (const c of d) { const time = Number(c.timestamp); if (time >= end || (out.length && time <= out.at(-1)[0])) continue; if (out.length && time - out.at(-1)[0] !== step) throw new Error(`${pair} has a hole at ${time}`); out.push([time, c.open, c.high, c.low, c.close].map((v, i) => (i ? Math.round(Number(v) * scale) : v)).concat(Math.round(Number(c.volume)))); }
    t = Number(d.at(-1).timestamp) + step; await wait(200);
  }
  return { from: out[0][0], step, scale, v: out.flatMap((c) => c.slice(1)) };
}
/**
 * Euro days that match the wider currency market. Few people trade the euro on Bitstamp, so a single stray order can leave a spike that never happened anywhere else.
 * Days run from 5pm to 5pm New York like other currency charts. A spike well beyond the hours on both sides of it is trimmed. Every day was compared with a broker's own
 * history on 1/1/2027: a usual day is within 0.08%, years outside 2021 to 2024 were not good enough to teach from, and the seven days below were more than 0.6% away.
 */
const AWAY = ['2022-11-02', '2023-03-13', '2023-03-14', '2023-03-15', '2024-02-12', '2024-04-15', '2024-05-21'];
async function euroDays(from, to, scale) {
  const p = await bitstamp('eurusd', 3600, from, to, scale), h = Array.from({ length: p.v.length / 5 }, (_, i) => [p.from + i * 3600, ...p.v.slice(i * 5, i * 5 + 5)]), mid = (v) => [...v].sort((a, b) => a - b)[v.length >> 1], days = new Map();
  const ny = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
  h.forEach((c, i) => {
    const d = ny.format((c[0] + 7 * 3600) * 1000), wd = new Date(`${d}T00:00Z`).getUTCDay(); if (wd === 0 || wd === 6 || AWAY.includes(d)) return;
    const near = h.slice(Math.max(0, i - 1), i + 2), room = Math.max(1.2 * mid(h.slice(Math.max(0, i - 36), i + 37).map((x) => x[2] - x[3])), 0.0006 * c[4]), hi = Math.round(Math.min(c[2], Math.max(...near.map((x) => Math.max(x[1], x[4]))) + room)), lo = Math.round(Math.max(c[3], Math.min(...near.map((x) => Math.min(x[1], x[4]))) - room)), b = days.get(d);
    if (!b) days.set(d, [c[1], hi, lo, c[4], c[5], 1]); else { b[1] = Math.max(b[1], hi); b[2] = Math.min(b[2], lo); b[3] = c[4]; b[4] += c[5]; b[5]++; }
  });
  const k = [...days].filter(([, b]) => b[5] >= 20); return { from: at(`${k[0][0]}T00:00`), step: 86400, scale, at: k.map(([d]) => (at(`${d}T00:00`) - at(`${k[0][0]}T00:00`)) / 86400), v: k.flatMap(([, b]) => b.slice(0, 5)) };
}
const text = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return (await r.text()).trim().split(/\r?\n/).slice(1); };
const last = '2026-12-31T00:00', data = {
  btc: await bitstamp('btcusd', 86400, '2017-01-01T00:00', last, 1), eth: await bitstamp('ethusd', 86400, '2019-01-01T00:00', last, 10), eur: await euroDays('2021-06-28T00:00', '2024-10-31T21:00', 1e5),
  btcHour: await bitstamp('btcusd', 3600, '2024-02-19T00:00', '2024-03-05T00:00', 1), eurNews: await bitstamp('eurusd', 900, '2022-11-10T06:00', '2022-11-10T20:00', 1e5), btcDay: await bitstamp('btcusd', 900, '2024-02-28T00:00', '2024-02-29T00:00', 1),
  chf: (await text('https://data-api.ecb.europa.eu/service/data/EXR/D.CHF.EUR.SP00.A?startPeriod=2014-10-15&endPeriod=2015-02-27&format=csvdata')).map((l) => l.match(/(\d{4}-\d\d-\d\d),([\d.]+)/)).map((m) => [m[1], Number(m[2])]),
  asx: (await text('https://fred.stlouisfed.org/graph/fredgraph.csv?id=SPASTT01AUM661N')).map((l) => l.split(',')).filter((x) => x[1] && x[1] !== '.').map(([d, v]) => [d.slice(0, 7), Number(Number(v).toFixed(2))]),
};
fs.writeFileSync('shared/coursedata.json', JSON.stringify(data)); for (const [k, x] of Object.entries(data)) console.log(k, Array.isArray(x) ? x.length : x.v.length / 5);
