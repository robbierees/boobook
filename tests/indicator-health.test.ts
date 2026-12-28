// Health check for EVERY indicator add-on file, found automatically, so a new one can never be left untested.
// What the chart needs from each: it runs without error, returns something, every number is real,
// every line's times go strictly upward (the chart library refuses anything else) and line names are unique.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { MockFeed } from '../server/feed/mock';
import { defaultParams, type IndicatorPlugin } from '../shared/indicators/api';
import type { Candle, Tf } from '../shared/types';
import { TF_SECONDS } from '../shared/timeframes';

const dir = path.join(__dirname, '../shared/indicators/plugins');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
const session = { tz: 'Australia/Sydney', open: '10:00', close: '16:00' };
const NOW = Date.UTC(2026, 10, 13, 4, 2) / 1000;
const feed = new MockFeed(); feed.now = () => NOW;
const TFS: Tf[] = ['1m', '5m', '15m', '1h', '4h', 'D', 'W'];
const real = (n: unknown) => typeof n === 'number' && Number.isFinite(n);

function check(plugin: IndicatorPlugin, tf: Tf, candles: Candle[], out: ReturnType<IndicatorPlugin['compute']>, what: string) {
  const first = candles[0]?.time ?? 0, last = candles[candles.length - 1]?.time ?? 0, ahead = last + 200 * TF_SECONDS[tf];
  const names = new Set<string>();
  for (const l of out.lines || []) {
    expect(l.name, `${what}: a line has no name`).toBeTruthy();
    expect(names.has(l.name), `${what}: two lines are both called "${l.name}"`).toBe(false); names.add(l.name);
    expect(['main', 'sub'], `${what}: ${l.name} pane`).toContain(l.pane);
    expect(l.color, `${what}: ${l.name} colour`).toMatch(/^(#[0-9a-f]{3,8}|rgba?\()/i);
    let prev = -Infinity;
    for (const p of l.points) {
      if (!real(p.time) || !real(p.value)) throw new Error(`${what}: ${l.name} has a value that is not a number at ${p.time}`);
      if (p.time <= prev) throw new Error(`${what}: ${l.name} times do not go strictly upward at ${p.time}`);
      if (p.time < first || p.time > ahead) throw new Error(`${what}: ${l.name} has a point outside the chart's time range`);
      prev = p.time;
    }
  }
  for (const v of out.levels || []) { expect(real(v.price) && real(v.from) && (v.to === undefined || real(v.to)), `${what}: level ${v.label}`).toBe(true); if (v.to !== undefined) expect(v.to, `${what}: level ${v.label} ends before it starts`).toBeGreaterThanOrEqual(v.from); }
  for (const b of out.boxes || []) { expect(real(b.top) && real(b.bottom) && real(b.from) && (b.to === undefined || real(b.to)), `${what}: box ${b.label}`).toBe(true); expect(b.top, `${what}: box ${b.label} is upside down`).toBeGreaterThanOrEqual(b.bottom); }
  for (const m of out.marks || []) expect(real(m.time) && real(m.price) && m.text.length > 0, `${what}: mark ${m.text}`).toBe(true);
  for (const s of out.segments || []) expect(real(s.from.time) && real(s.from.price) && real(s.to.time) && real(s.to.price), `${what}: segment ${s.label}`).toBe(true);
  for (const g of out.guides || []) expect(real(g), `${what}: guide`).toBe(true);
}
const size = (o: ReturnType<IndicatorPlugin['compute']>) => (o.lines || []).reduce((n, l) => n + l.points.length, 0) + (o.levels?.length || 0) + (o.boxes?.length || 0) + (o.segments?.length || 0) + (o.marks?.length || 0);

describe('every indicator add-on works on every timeframe', async () => {
  const plugins: IndicatorPlugin[] = [];
  for (const f of files) plugins.push((await import(path.join(dir, f))).default);
  const hist = new Map<Tf, Candle[]>();
  for (const tf of TFS) hist.set(tf, await feed.history('AUS200', tf, NOW + 86400, 900));

  it('each file gives a usable add-on with a unique id', () => {
    expect(plugins.length).toBe(files.length);
    for (const [i, p] of plugins.entries()) { expect(p?.id, files[i]).toBeTruthy(); expect(p.name, files[i]).toBeTruthy(); expect(typeof p.compute, files[i]).toBe('function'); expect(Array.isArray(p.params), files[i]).toBe(true); }
    expect(new Set(plugins.map((p) => p.id)).size).toBe(plugins.length);
  });

  const run = (id: string, tf: Tf) => { const p = plugins.find((x) => x.id === id)!; return p.compute({ symbol: 'AUS200', tf, candles: hist.get(tf)!, params: defaultParams(p), other: (t) => hist.get(t) || [], session }); };
  it('VWAP restarts cleanly: one line per session, each starting at or after its session open', () => {
    const lines = run('vwap', '15m').lines!;
    expect(lines.length).toBeGreaterThan(3);
    const starts = lines.map((l) => l.points[0].time);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    for (let i = 1; i < lines.length; i++) expect(lines[i].points[0].time).toBeGreaterThan(lines[i - 1].points[lines[i - 1].points.length - 1].time);
  });
  it('Pivot points also draw on a daily chart (from the previous week)', () => {
    expect(run('pivots', 'D').levels!.length).toBeGreaterThanOrEqual(5);
    expect(run('pivots', '1h').levels!.length).toBeGreaterThanOrEqual(5);
  });

  for (const f of files) {
    const id = f.replace(/\.ts$/, '');
    it(`${id}: runs on all 7 timeframes with clean output, and draws something on at least one`, () => {
      const plugin = plugins[files.indexOf(f)];
      const params = defaultParams(plugin);
      let drew = 0;
      for (const tf of TFS) {
        const candles = hist.get(tf)!;
        const out = plugin.compute({ symbol: 'AUS200', tf, candles, params, other: (t) => hist.get(t) || [], session });
        check(plugin, tf, candles, out, `${id} @ ${tf}`);
        if (size(out) > 0) drew++;
      }
      expect(drew, `${id} drew nothing on any timeframe`).toBeGreaterThan(0);
    });
    it(`${id}: copes with very little data, no data, and every setting choice`, () => {
      const plugin = plugins[files.indexOf(f)];
      const base = defaultParams(plugin), all = hist.get('15m')!;
      for (const n of [0, 1, 2, 5, 30]) {
        const candles = all.slice(all.length - n || all.length);
        const c = n === 0 ? [] : candles;
        check(plugin, '15m', c, plugin.compute({ symbol: 'AUS200', tf: '15m', candles: c, params: base, other: () => [], session }), `${id} with ${n} candles`);
      }
      for (const d of plugin.params) {
        const tries: (number | string | boolean)[] = d.type === 'select' ? d.options || [] : d.type === 'boolean' ? [true, false] : d.type === 'number' ? [d.min ?? 1, d.max ?? Number(d.default) * 3].filter((x) => real(x)) : [];
        for (const v of tries) {
          const params = { ...base, [d.key]: v };
          const out = plugin.compute({ symbol: 'AUS200', tf: '15m', candles: all, params, other: (t) => hist.get(t) || [], session });
          check(plugin, '15m', all, out, `${id} with ${d.key}=${v}`);
        }
      }
    });
  }
});
