// Alerts must go off when a trader looking at the chart would say so: today's levels today, every finished candle, and on the line as drawn.
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { candleIndex, lineValueAt } from '../shared/lines';
import type { Candle } from '../shared/types';

const H = 3600, D = 86400;
const bar = (time: number, close: number, o: Partial<Candle> = {}): Candle => ({ time, open: close, high: close, low: close, close, volume: 1, ...o });

describe('a line alert sits where the line is drawn', () => {
  const ray = (a: [number, number], b: [number, number]) => ({ type: 'ray', points: [{ time: a[0], price: a[1] }, { time: b[0], price: b[1] }] }) as any;
  it('on a per cent scale the line bends in price, exactly as the chart shows it', () => {
    const d = ray([0, 100], [100, 400]); expect(lineValueAt(d, 50)).toBe(250); expect(lineValueAt(d, 50, { log: true })).toBeCloseTo(200); expect(lineValueAt(d, 200, { log: true })).toBeCloseTo(1600);
  });
  it('nights and weekends take no room, so the line does not run ahead over a gap', () => {
    const times = [0, 1, 2, 3, 63, 64, 65].map((x) => x * H), d = ray([0, 100], [2 * H, 102]); // 1 a candle, then a 60-hour weekend
    expect(lineValueAt(d, 65 * H, { times, tf: '1h' })).toBe(106); expect(lineValueAt(d, 65 * H)).toBe(165);
    expect(lineValueAt(d, 120 * H, { times, tf: '1h' })).toBe(107); // shut again: the next candle comes straight after the last
    expect(candleIndex(times, '1h', 63 * H)).toBe(4);
  });
});

describe('the checker', () => {
  let app: any, watch: any, W: any; const said: string[] = [];
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-al-'));
    const { App } = await import('../server/app'); W = await import('../server/alerts'); const { INDICATORS, loadAddons } = await import('../server/addons'); await loadAddons();
    app = new App(); app.feed.stop(); watch = new W.AlertWatch(app, async () => INDICATORS, (_t: string, b: string) => said.push(b));
  });
  it("today's previous-day high exists today, before today has finished", async () => {
    const now = Math.floor(Date.now() / 1000), hour = Math.floor((now - 60) / H) * H, start = hour - 5 * H; // the day began five candles ago
    const days = [bar(start - 2 * D, 90, { high: 95, low: 85 }), bar(start - D, 100, { high: 110, low: 90 })];
    let hours = Array.from({ length: 30 }, (_, i) => bar(hour - (30 - i) * H, 105));
    app.closedCandles = async (_s: string, tf: string) => (tf === 'D' ? days : tf === 'W' ? [] : hours);
    app.setState('alerts', [{ id: 'l1', symbol: 'AUS200', kind: 'indicator', tf: '1h', active: true, ind: { plugin: 'prev-levels', name: 'Previous day', params: { week: false }, part: 'level', key: 'PDH', op: 'price_above' } }]);
    await watch.checkIndicators(); expect(app.alerts[0].active).toBe(true);
    hours = [...hours.slice(0, -1), { ...hours[29], close: 112 }]; app.alerts[0].lastBar = hours[28].time; await watch.checkIndicators();
    expect(app.alerts[0].active).toBe(false); expect(said.at(-1)).toMatch(/closes above Previous day: PDH/);
    expect(W.withToday(days, 'D', hours).at(-1)).toMatchObject({ time: start, close: 112 }); expect(W.withToday(days, 'D', hours.slice(0, 20))).toBe(days);
  });
  it('a cross two candles ago is not missed when the server was away', async () => {
    const end = Math.floor(Date.now() / 1000) - 60, c = [...Array(60).fill(100), 120, 119, 118].map((x, i) => bar(end - (63 - i) * H, x)); app.closedCandles = async () => c;
    app.setState('alerts', [{ id: 'c1', symbol: 'AUS200', kind: 'indicator', tf: '1h', active: true, cond: 'price_above_ema', value: 20, lastBar: c[58].time }]);
    await watch.checkIndicators(); expect(app.alerts[0]).toMatchObject({ active: false, triggeredAt: c[60].time + H }); expect(said.at(-1)).toMatch(/2 candles ago/);
  });
  it('a candle is left alone until the broker has had time to finish it', async () => {
    const now = Math.floor(Date.now() / 1000), c = Array.from({ length: 60 }, (_, i) => bar(now - 5 - (60 - i) * H, 100)); app.closedCandles = async () => c;
    app.setState('alerts', [{ id: 'g1', symbol: 'AUS200', kind: 'indicator', tf: '1h', active: true, cond: 'price_above_ema', value: 20 }]); await watch.checkIndicators(); expect(app.alerts[0].lastBar).toBe(c[58].time);
  });
  it('the day move is measured from the last finished day, straight after the day begins', async () => {
    const now = Math.floor(Date.now() / 1000); app.closedCandles = async () => [bar(now - 3 * D, 50), bar(now - D - 60, 100)]; let mins = [bar(now - 120, 100.5), bar(now - 60, 100.4)]; app.candles = async () => mins;
    app.setState('alerts', [{ id: 'd1', symbol: 'AUS200', kind: 'move', active: true, move: { pct: 1, mins: 0, dir: 'up' } }]); await watch.checkMoves(); expect(app.alerts[0].active).toBe(true);
    mins = [bar(now - 60, 100.6, { high: 101.2 })]; await watch.checkMoves(); expect(app.alerts[0].active).toBe(false); expect(said.at(-1)).toMatch(/rose 1\.20%/);
  });
  it('a share does not fire a second time when its latest candle gets a new time stamp', async () => {
    const t = Math.floor(Date.now() / 1000), at = (s: number) => [bar(t - 2 * D, 100), bar(s, 105)]; app.candles = async () => at(t - 500);
    app.setState('alerts', [{ id: 'x1', symbol: '$BHP.AX', kind: 'move', active: true, move: { pct: 2, mins: 0, dir: 'either' } }]); await watch.checkMoves(); expect(app.alerts[0].active).toBe(false);
    app.candles = async () => at(t - 100); app.setState('alerts', [{ ...app.alerts[0], active: true }]); await watch.checkMoves(); expect(app.alerts[0].active).toBe(true);
  });
  it('a fib alert goes off at the first level price reaches and says which; a channel alert on either side', () => {
    const now = Math.floor(Date.now() / 1000), draw = (id: string, type: string, pts: number[][]) => ({ id, owner: 'user', symbol: 'AUS200', type, createdTf: '1h', points: pts.map(([h, price]) => ({ time: now + h * H, price })) });
    const go = (d: any, from: number, to: number) => { app.drawings = [d]; watch.onPrice('AUS200', from); app.setState('alerts', [{ id: `t${d.id}${to}`, symbol: 'AUS200', kind: 'drawing', drawingId: d.id, active: true }]); watch.onPrice('AUS200', to); return app.alerts[0]; };
    const fib = draw('f', 'fib', [[-20, 100], [-10, 200]]);
    expect(go(fib, 155, 151).active).toBe(true); expect(go(fib, 151, 149)).toMatchObject({ active: false, hitAt: 150 }); expect(said.at(-1)).toMatch(/touched your line at 150 \(50%\)/);
    const ch = draw('c', 'channel', [[-20, 100], [-10, 100], [-15, 80]]);
    expect(go(ch, 90, 95).active).toBe(true); expect(go(ch, 95, 101).hitAt).toBe(100); expect(go(ch, 90, 79).hitAt).toBe(80);
  });
  it('a screen can never undo an alert that has gone off, or lose one it has not heard of', () => {
    app.setState('alerts', [{ id: 'a', symbol: 'X', kind: 'price', price: 1, active: false, triggeredAt: 9 }, { id: 'ai', symbol: 'X', kind: 'price', price: 2, active: true, owner: 'ai' }]);
    app.changeAlerts([{ id: 'b', symbol: 'X', kind: 'price', price: 3, active: true }, { id: 'bad', symbol: 'X', kind: 'price', price: -5 }], []);
    expect(app.alerts.map((x: any) => [x.id, x.active])).toEqual([['a', false], ['ai', true], ['b', true]]); app.changeAlerts([], ['a']); expect(app.alerts).toHaveLength(2);
  });
});
