// Your own timeframes, alerts that repeat and end, news flags, the drawings list's hiding, and six and eight charts.
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aggregate, barEnd, baseOf, bucketStart, closedOnly, isAnyTf, isMade, readTf, showsOn, sortTfs, TF_SECONDS } from '../shared/timeframes';
import { endOf } from '../shared/alerts';
import { flags, newsMarks } from '../shared/newsmarks';
import { dividers, gridFor, keepSplit, moveDivider, stackTwo, tracks } from '../shared/grid';
import { TFS, fitPanels, type Candle, type PanelState, type Tf } from '../shared/types';

const utc = (s: string) => Date.parse(`${s}Z`) / 1000, iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16);

describe('your own timeframes', () => {
  it('reads what people type', () => {
    for (const [t, want] of [['45', '45m'], ['3m', '3m'], ['45 min', '45m'], ['3h', '3h'], ['3 hours', '3h'], ['180m', '3h'], ['60', '1h'], ['1.5h', '90m'], ['d', 'D'], ['1W', 'W'], ['M', 'M'], ['1m', '1m']]) expect(readTf(t), t).toBe(want);
    for (const t of ['', '0', '24h', '1440', '2.5m', 'abc', '-5', '3x']) expect(readTf(t), t).toBeNull();
  });
  it('is built from the biggest broker candle that fits, and never from the 2-hour or 4-hour one', () => {
    expect(['3m', '10m', '45m', '90m', '3h', '8h', '7m'].map((t) => baseOf(t as Tf))).toEqual(['1m', '5m', '15m', '30m', '1h', '1h', '1m']); for (const t of TFS) { expect(baseOf(t)).toBe(t); expect(isMade(t)).toBe(false); }
    for (const t of Object.keys(TF_SECONDS) as Tf[]) if (isMade(t)) expect(TF_SECONDS[t] % TF_SECONDS[baseOf(t)]).toBe(0);
    expect(isAnyTf('45m')).toBe(true); for (const x of ['60m', '0m', '24h', '1440m', 'constructor', null, 5]) expect(isAnyTf(x)).toBe(false);
    expect(sortTfs(['D', '45m', '1h', '3m', '45m'])).toEqual(['3m', '45m', '1h', 'D']);
  });
  it('counts from the start of the trading day, 5pm New York, summer and winter', () => {
    expect(iso(bucketStart(utc('2026-01-14T00:50'), '45m'))).toBe('2026-01-14T00:15'); // the day began at 22:00
    expect(iso(bucketStart(utc('2026-07-14T00:50'), '45m'))).toBe('2026-07-14T00:45'); // and at 21:00 in summer
    expect(iso(bucketStart(utc('2026-01-14T03:59'), '3h'))).toBe('2026-01-14T01:00');
  });
  it('the last one of the day is cut short where the day does not divide evenly', () => {
    const t = bucketStart(utc('2026-01-14T21:50'), '7h'); expect(iso(t)).toBe('2026-01-14T19:00'); expect(iso(barEnd(t, '7h'))).toBe('2026-01-14T22:00'); expect(iso(bucketStart(utc('2026-01-14T22:00'), '7h'))).toBe('2026-01-14T22:00');
  });
  it('every small candle lands in exactly one big one, over a clock change too', () => {
    const small: Candle[] = []; for (let t = utc('2026-03-06T00:00'), i = 0; t < utc('2026-03-11T00:00'); t += 900, i++) small.push({ time: t, open: i, high: i + 2, low: i - 2, close: i + 1, volume: 1 });
    for (const tf of ['45m', '90m', '3h', '7h'] as Tf[]) {
      const big = aggregate(small, tf); expect(big.reduce((s, c) => s + c.volume, 0)).toBe(small.length);
      big.forEach((c, i) => { const own = small.filter((x) => x.time >= c.time && x.time < barEnd(c.time, tf)); expect([own[0].open, own.at(-1)!.close, own.length]).toEqual([c.open, c.close, c.volume]); if (i) expect(c.time).toBeGreaterThanOrEqual(barEnd(big[i - 1].time, tf)); });
    }
  });
  it('a 45-minute candle still forming is not a finished one', () => { const t = bucketStart(utc('2026-01-14T10:00'), '45m'), c = [{ time: t, open: 1, high: 1, low: 1, close: 1, volume: 1 }]; expect(closedOnly(c, '45m', t + 2699)).toHaveLength(0); expect(closedOnly(c, '45m', t + 2700)).toHaveLength(1); });
  it('drawings follow the next usual timeframe up', () => { expect(showsOn(['15m', '1h'], '45m')).toBe(true); expect(showsOn(['15m', '30m'], '45m')).toBe(false); expect(showsOn(['45m'], '45m')).toBe(true); expect(showsOn(undefined, '45m')).toBe(true); expect(showsOn(['1h'], '15m')).toBe(false); });
});

describe('the server builds them', () => {
  let app: any, W: any, watch: any; const said: { body: string; key: string }[] = [];
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-5f-'));
    const { App } = await import('../server/app'); W = await import('../server/alerts'); app = new App();
    watch = new W.AlertWatch(app, async () => new Map(), (_t: string, body: string, key: string) => said.push({ body, key }));
  });
  it('gives the candles the smaller ones add up to, and carries the live one on', async () => {
    const now = Math.floor(Date.now() / 1000), got = await app.candles('AUS200', '45m', now + 864000, 200, true, true, true), small = await app.candles('AUS200', '15m', now + 864000, 900, true, true, true);
    expect(got).toHaveLength(200); const want = new Map<number, Candle>(aggregate(small, '45m').map((c: Candle) => [c.time, c]));
    for (const c of got.slice(0, -1)) expect(want.get(c.time)).toEqual(c);
    const live = small.at(-1), out: [string, Candle][] = []; app.on('bar', (_s: string, tf: string, b: Candle) => { if (tf === '45m') out.push([tf, b]); });
    app.feed.emit('bar', 'AUS200', '15m', { ...live, high: live.high + 500, close: live.high + 400 });
    expect(out.at(-1)![1]).toMatchObject({ time: got.at(-1).time, open: got.at(-1).open, high: live.high + 500, close: live.high + 400 });
  });
  it('looks back in replay without seeing past the moment asked for', async () => {
    const asof = bucketStart(Math.floor(Date.now() / 1000) - 5 * 86400, '45m') + 1200; const c = await app.candlesAsOf('AUS200', '45m', asof, 100);
    expect(c.length).toBeGreaterThan(20); for (const x of c) expect(x.time).toBeLessThanOrEqual(asof);
    const small = (await app.candlesAsOf('AUS200', '15m', asof, 300)); expect(c.at(-1).high).toBeLessThanOrEqual(Math.max(...small.slice(-4).map((x: Candle) => x.high)));
  });
  it('only ever asks the broker for its own timeframes', () => { const asked: string[] = []; const was = app.feed.subscribe; app.feed.subscribe = (_s: string, tf: string) => asked.push(tf); app.watchBars('AUS200', '45m'); app.watchBars('AUS200', 'D'); app.feed.subscribe = was; expect(asked).toEqual(['15m', 'D']); });

  const price = (id: string, more = {}) => app.setState('alerts', [{ id, symbol: 'X', kind: 'price', price: 100, active: true, seen: 99, ...more }]);
  it('an alert goes off once and stops, and is written in the history', () => {
    price('once'); said.length = 0; watch.onPrice('X', 99); watch.onPrice('X', 101); expect(app.alerts[0].active).toBe(false); expect(said).toHaveLength(1);
    watch.onPrice('X', 99); watch.onPrice('X', 101); expect(said).toHaveLength(1); expect(W.alertHistory()[0]).toMatchObject({ id: 'once', symbol: 'X' });
  });
  it('one set to repeat rests, then goes off again with its own message', () => {
    price('rep', { again: 15 }); said.length = 0; watch.onPrice('X', 99); watch.onPrice('X', 101); expect(app.alerts[0].active).toBe(true); expect(said).toHaveLength(1);
    watch.onPrice('X', 99); watch.onPrice('X', 101); expect(said).toHaveLength(1); // still resting
    app.setState('alerts', app.alerts.map((a: any) => ({ ...a, triggeredAt: a.triggeredAt - 901 }))); watch.onPrice('X', 99); watch.onPrice('X', 101);
    expect(said).toHaveLength(2); expect(said[0].key).toContain(':'); expect(app.alerts[0].active).toBe(true); expect(W.alertHistory().filter((h: any) => h.id === 'rep')).toHaveLength(2);
  });
  it('one past its end never goes off, and says it ended', () => {
    price('end', { until: Math.floor(Date.now() / 1000) - 5 }); said.length = 0; watch.onPrice('X', 99); watch.onPrice('X', 101); expect(said).toHaveLength(0); watch.expire(); expect(app.alerts[0]).toMatchObject({ active: false, expired: true });
  });
});

describe('when alerts end', () => {
  const B = 'Australia/Brisbane';
  it('is midnight on the owner\'s own clock', () => {
    expect(iso(endOf('day', B, Date.parse('2026-12-31T03:00Z'))!)).toBe('2026-12-31T14:00'); // Thursday 1pm: midnight tonight
    expect(iso(endOf('week', B, Date.parse('2026-12-31T03:00Z'))!)).toBe('2027-01-01T14:00'); expect(iso(endOf('week', B, Date.parse('2027-01-02T03:00Z'))!)).toBe('2027-01-08T14:00');
    expect(endOf('', B)).toBeUndefined(); expect(endOf('30', B, 0)).toBe(30 * 86400);
  });
  it('and right on the day the clocks change', () => { expect(iso(endOf('day', 'Australia/Sydney', Date.parse('2026-10-03T14:30Z'))!)).toBe('2026-10-04T13:00'); expect(iso(endOf('day', 'Australia/Sydney', Date.parse('2027-04-03T13:30Z'))!)).toBe('2027-04-04T14:00'); });
});

describe('news flags', () => {
  const e = (title: string, time: number, o = {}) => ({ title, currency: 'USD', time, impact: 'High', ...o });
  it('keeps the past weeks, trusts this week\'s calendar, and drops what was moved', () => {
    const day = 86400, kept = [e('Jobs', 10 * day, { seen: 1 }), e('Rates', 11 * day, { seen: 1 }), e('Rates', 11.5 * day, { seen: 10.5 * day }), e('Small', 10 * day, { seen: 1, impact: 'Low' }), e('Gone', 20.5 * day, { seen: 1 })];
    expect(newsMarks(kept, [e('Now', 20 * day), e('Later', 22 * day)]).map((x) => [x.title, x.time / day])).toEqual([['Jobs', 10], ['Rates', 11.5], ['Now', 20], ['Later', 22]]);
  });
  it('the same announcement every week stays, and nothing breaks with no calendar', () => { const kept = [e('Claims', 1e6, { seen: 1 }), e('Claims', 1e6 + 7 * 86400, { seen: 5e5 })]; expect(newsMarks(kept, [])).toHaveLength(2); expect(newsMarks([], [])).toEqual([]); });
  it('ones that would cover each other share a flag', () => {
    const f = flags([e('A', 1), e('B', 2), e('C', 50, { currency: 'AUD' }), e('D', 999)], (t) => (t === 999 ? null : t * 10), 600, (w) => w.length * 7); expect(f.map((x) => [x.label, x.events.length])).toEqual([['USD 2', 2], ['AUD', 1]]);
  });
});

describe('two charts', () => {
  const p = (...tfs: string[]) => tfs.map((tf) => ({ symbol: 'X', tf: tf as Tf })), pick = (tfs: string[], at: number) => stackTwo(p(...tfs), at).slice(0, 2).map((i) => tfs[i]);
  it('sit one above the other, the slower one on top, with the chart being worked on always there', () => {
    expect(gridFor(2, 1900, 950)).toEqual([1, 2]); expect(pick(['W', 'D', '1h', '15m'], 3)).toEqual(['1h', '15m']); expect(pick(['W', 'D', '1h', '15m'], 1)).toEqual(['W', 'D']); expect(pick(['W', 'D', '1h', '15m'], 0)).toEqual(['W', 'D']);
    expect(pick(['30m', '15m', '4h'], 1)).toEqual(['4h', '15m']); expect(pick(['5m', '5m'], 1)).toEqual(['5m', '5m']);
  });
  it('are the same market when there is a choice, and no chart is lost', () => { const q = [{ symbol: 'Y', tf: '1h' as Tf }, { symbol: 'X', tf: '4h' as Tf }, { symbol: 'X', tf: '15m' as Tf }]; expect(stackTwo(q, 2)).toEqual([1, 2, 0]); expect([...stackTwo(p('W', 'D', '1h', '15m'), 3)].sort()).toEqual([0, 1, 2, 3]); });
});
describe('six and eight charts', () => {
  it('go whichever way round suits the space', () => { expect(gridFor(6, 1900, 950)).toEqual([3, 2]); expect(gridFor(6, 1240, 1150)).toEqual([2, 3]); expect(gridFor(8, 2400, 1100)).toEqual([4, 2]); expect(gridFor(8, 1240, 1150)).toEqual([2, 4]); expect([1, 2, 4].map((n) => gridFor(n as 1, 1000, 500))).toEqual([[1, 1], [1, 2], [2, 2]]); expect(gridFor(6, 0, 0)).toEqual([3, 2]); });
  it('dividers keep their place, keep their distance and even out again', () => {
    expect(dividers(1, undefined, 0.5)).toEqual([]); expect(dividers(2, undefined, 0.3)).toEqual([0.3]); expect(dividers(3, [0.2, 0.6], 0.5)).toEqual([0.2, 0.6]); expect(dividers(4, [0.2, 0.6], 0.5)).toEqual([0.25, 0.5, 0.75]);
    expect(moveDivider([0.25, 0.5, 0.75], 1, 0.95)[1]).toBeCloseTo(0.65); expect(moveDivider([0.5], 0, 0)).toEqual([0.15]); expect(tracks([0.25, 0.5])).toContain('0.5000fr');
    expect(keepSplit({ x: 0.3, y: 0.4 }, 'x', [0.2, 0.6])).toMatchObject({ x: 0.3, y: 0.4, cols: [0.2, 0.6] }); expect(keepSplit({ x: 0.3, y: 0.4 }, 'x', null)).toMatchObject({ x: 0.5, y: 0.4 });
  });
  it('fills in the extra charts and never drops one', () => {
    const panels: PanelState[] = (['W', 'D', '1h', '15m'] as Tf[]).map((tf) => ({ symbol: 'GOLD', tf })), w = { layout: 8 as const, panels }; fitPanels(w); expect(w.panels).toHaveLength(8); expect(new Set(w.panels.map((p) => p.tf)).size).toBe(8); expect(w.panels.every((p) => p.symbol === 'GOLD')).toBe(true);
    const v = { layout: 2 as const, panels: w.panels }; fitPanels(v); expect(v.panels).toHaveLength(8);
  });
});
