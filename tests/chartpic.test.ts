import { describe, expect, it } from 'vitest';
import http from 'node:http';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import type { Candle } from '../shared/types';
import { Canvas, drawChart } from '../server/chartpic';
import { analyse } from '../shared/engine';

// The chart picture the AI looks at: a real PNG, with the measured things drawn where they sit, handed over as a picture.

/** Turn a PNG back into its pixels, to check what was actually drawn. */
function pixels(png: Buffer) {
  expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20); let at = 8; const data: Buffer[] = [];
  while (at < png.length) { const len = png.readUInt32BE(at), type = png.toString('ascii', at + 4, at + 8); if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + len)); expect(zlib.crc32(png.subarray(at + 4, at + 8 + len)) >>> 0).toBe(png.readUInt32BE(at + 8 + len)); at += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(data));
  return { w, h, at: (x: number, y: number) => [...raw.subarray(y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 4 + x * 3)] };
}
function candles(n: number): Candle[] { // a steady climb with pullbacks, so there is a rising line through the lows
  const out: Candle[] = []; let p = 1000;
  for (let i = 0; i < n; i++) { const o = p, c = o + (i % 12 < 8 ? 4 : -5) + Math.sin(i) * 0.5, h = Math.max(o, c) + 1.5, l = Math.min(o, c) - 1.5; out.push({ time: 1750000000 + i * 900, open: o, high: h, low: l, close: c, volume: 1 }); p = c; }
  return out;
}

describe('the chart picture the AI sees', () => {
  it('is a valid picture of the asked size, with the entry, stop and target lines at their own prices', () => {
    const c = candles(300), px = c[c.length - 1].close;
    const pic = drawChart({ candles: c, tf: '15m', title: 'TEST 15m', entry: px, invalidation: px - 20, target: px + 40 });
    const im = pixels(pic.png); expect([im.w, im.h]).toEqual([1200, 680]);
    expect(pic.drawn.join(' | ')).toMatch(/entry .*white dashed line/); expect(pic.drawn.join(' | ')).toMatch(/stop .*red dashed line/); expect(pic.drawn.join(' | ')).toMatch(/target .*green dashed line/);
    // where each price sits on the picture, worked out again here from the layout rule: top 44, bottom 664, 6% padding
    const shown = c.slice(-160), lo0 = Math.min(...shown.map((k) => k.low), px - 20), hi0 = Math.max(...shown.map((k) => k.high), px + 40), pad = (hi0 - lo0) * 0.06, lo = lo0 - pad, hi = hi0 + pad;
    const y = (p: number) => Math.round(44 + ((hi - p) / (hi - lo)) * (664 - 44));
    const row = (yy: number) => { const seen = new Set<string>(); for (let x = 20; x < 800; x++) seen.add(im.at(x, yy).join(',')); return seen; };
    expect(row(y(px)).has('255,255,255')).toBe(true);        // entry: white
    expect(row(y(px - 20)).has('255,82,82')).toBe(true);     // stop: red
    expect(row(y(px + 40)).has('0,230,118')).toBe(true);     // target: green
    expect(pic.to).toBe(c[c.length - 1].time);
  });
  it('draws each measured trend line where the measuring code says it is', () => {
    let checked = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let r = seed; const rnd = () => { r = (r * 1664525 + 1013904223) % 4294967296; return r / 4294967296; };
      const c: Candle[] = []; let p = 8000, drift = 0;
      for (let k = 0; k < 400; k++) { if (k % 90 === 0) drift = (rnd() - 0.5) * 6; const o = p, cl = o + drift + (rnd() - 0.5) * 16, h = Math.max(o, cl) + rnd() * 7, l = Math.min(o, cl) - rnd() * 7; c.push({ time: 1750000000 + k * 3600, open: o, high: h, low: l, close: cl, volume: 1 }); p = cl; }
      const pic = drawChart({ candles: c, tf: '1h', title: 'T' }), im = pixels(pic.png);
      const shown = c.slice(-160), lo0 = Math.min(...shown.map((k) => k.low)), hi0 = Math.max(...shown.map((k) => k.high)), pad = (hi0 - lo0) * 0.06, lo = lo0 - pad, hi = hi0 + pad;
      const y = (price: number) => Math.round(44 + ((hi - price) / (hi - lo)) * (664 - 44));
      for (const m of analyse(c, '1h').measures.filter((q) => q.type === 'trendline' && q.level > lo0 && q.level < hi0)) {
        const colour = m.subtype === 'support' ? '0,230,118' : '244,143,177', word = m.subtype === 'support' ? 'rising (support)' : 'falling (resistance)';
        expect(pic.drawn.some((d) => d.startsWith(`${word} trend line`) && d.includes(`now at ${Number(m.level.toPrecision(7))}`)), `seed ${seed}: ${word} line at ${m.level} is in the list`).toBe(true);
        // the line's price at any candle, from its two anchor points; looked for at several candles because a label may sit over one of them
        const ia = c.findIndex((k) => k.time === m.anchors[0].time), ib = c.findIndex((k) => k.time === m.anchors[1].time), slope = (m.anchors[1].price - m.anchors[0].price) / (ib - ia);
        expect(m.anchors[0].price + slope * (399 - ia)).toBeCloseTo(m.level, 6);
        let hits = 0, tried = 0;
        for (const back of [0, 12, 24, 36, 48, 60]) {
          const i = 399 - back, price = m.anchors[0].price + slope * (i - ia); if (i < ia || price <= lo || price >= hi) continue;
          tried++; const xx = Math.round(12 + (i - 240 + 0.5) * ((1082 - 12) / 166));
          const near: string[] = []; for (let dx = -2; dx <= 2; dx++) for (let dy = -3; dy <= 3; dy++) near.push(im.at(xx + dx, y(price) + dy).join(','));
          if (near.includes(colour)) hits++;
        }
        expect(tried, `seed ${seed}`).toBeGreaterThan(0); expect(hits, `seed ${seed}: ${word} line is drawn along its own prices (${hits} of ${tried} places)`).toBeGreaterThanOrEqual(Math.ceil(tried / 2)); // a label can sit over part of a line; a line in the wrong place would match nowhere
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3);
  });
  it('writes text a reader can make out: each letter is drawn dot for dot', () => {
    const cv = new Canvas(120, 30); cv.text(4, 4, 'A1', [255, 255, 255], 1);
    const lit = (x: number, y: number) => cv.px[(y * 120 + x) * 3] === 255;
    // the letter A: top row lit only in its middle three columns, crossbar on the fourth row right across
    expect([0, 1, 2, 3, 4].map((col) => lit(4 + col, 4))).toEqual([false, true, true, true, false]);
    expect([0, 1, 2, 3, 4].map((col) => lit(4 + col, 8))).toEqual([true, true, true, true, true]);
  });
  it('reaches the AI as a picture, not as text', async () => {
    const png = drawChart({ candles: candles(120), tf: '15m', title: 'T' }).png.toString('base64');
    const server = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(req.url === '/agent-tools/list' ? { tools: [] } : { result: { __image: png, timeframe: '15m', shows: ['x'] } })); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const child = spawn(process.execPath, ['server/mcp-charts.mjs'], { env: { ...process.env, MYCHARTS_URL: `http://127.0.0.1:${(server.address() as any).port}`, MYCHARTS_AGENT_TOKEN: 't' } });
    const reply: any = await new Promise((resolve, reject) => { let buf = ''; child.stdout.on('data', (d) => { buf += d; if (buf.includes('\n')) resolve(JSON.parse(buf.split('\n')[0])); }); child.on('error', reject); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'see_chart', arguments: { timeframe: '15m' } } }) + '\n'); });
    child.kill(); server.close();
    expect(reply.result.content[0]).toEqual({ type: 'image', data: png, mimeType: 'image/png' });
    expect(JSON.parse(reply.result.content[1].text)).toEqual({ timeframe: '15m', shows: ['x'] }); // and the picture is not repeated as text
  }, 30000);
});
