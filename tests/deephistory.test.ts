import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DeepHistory, deepMarkets } from '../server/deephistory';
import { auditDays } from '../shared/historyaudit';
import { releaseTimes, RELEASES } from '../shared/releases';
import { localDate } from '../shared/sessions';
import type { Candle } from '../shared/types';

const DAY = 86400, START = Date.UTC(2023, 10, 6) / 1000, NOW = Date.UTC(2024, 5, 14, 10, 7) / 1000;
const open = (t: number) => new Date(t * 1000).getUTCDay() % 6 !== 0 && !(t >= START + 70 * DAY && t < START + 100 * DAY); // weekends off, and one month shut
const p = (t: number) => Math.round((100 + 10 * Math.sin(t / 3e5) + Math.sin(t / 7000)) * 100) / 100;
const bar = (t: number): Candle => { const a = p(t), b = p(t + 900); return { time: t, open: a, high: Math.round((Math.max(a, b) + 0.05) * 100) / 100, low: Math.round((Math.min(a, b) - 0.05) * 100) / 100, close: b, volume: 5 }; };
const all: Candle[] = []; for (let t = START; t < NOW + 30 * DAY; t += 900) if (open(t)) all.push(bar(t));
const dayBars = (now: number) => { const m = new Map<number, Candle>(); for (const c of all) { if (c.time > now) break; const d = Math.floor(c.time / DAY) * DAY, x = m.get(d); if (!x) m.set(d, { ...c, time: d }); else { x.high = Math.max(x.high, c.high); x.low = Math.min(x.low, c.low); x.close = c.close; x.volume += c.volume; } } return [...m.values()]; };
function rig(opt: { lose?: (c: Candle) => boolean; failAt?: number; page?: number } = {}) {
  const clock = { t: NOW }, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-')), asked: { tf: string; to: number }[] = []; let calls = 0;
  const feed = { status: () => ({ state: 'live' }), symbols: async () => [{ name: 'AUS200', digits: 2 }], history: async (_s: string, tf: string, to: number, count: number) => {
    asked.push({ tf, to }); if (opt.failAt && ++calls === opt.failAt) throw new Error('dropped');
    const src = tf === 'D' ? dayBars(clock.t) : all, dur = tf === 'D' ? DAY : 900; return src.filter((c) => c.time < to && c.time >= to - count * dur * 1.6 && c.time <= clock.t && !(tf !== 'D' && opt.lose?.(c))).slice(-Math.min(count, opt.page ?? 1500));
  } };
  const mk = () => new DeepHistory({ feed, settings: { watchlist: ['AUS200'], feedMode: 'ctrader' } } as any, dir, () => clock.t, async () => undefined); return { clock, asked, mk, dir };
}
const held = (d: DeepHistory) => d.years('AUS200').flatMap((y) => d.year('AUS200', y));

describe('the history database', () => {
  it('goes all the way back across a month that was shut, with no holes, repeats or unfinished candle', async () => {
    const r = rig(), d = r.mk(); await d.fill('AUS200'); const want = all.filter((c) => c.time + 900 <= NOW);
    expect(held(d)).toEqual(want); expect(d.years('AUS200')).toEqual([2023, 2024]); const s = d.state('AUS200')!; expect(s.whole).toBe(true); expect(s.audit!.ok).toBe(true); expect(s.audit!.bad).toEqual([]); expect(s.audit!.candles).toBe(want.length);
  });
  it('carries on after a dropped connection without losing or repeating anything, then only asks for what is new', async () => {
    const r = rig({ failAt: 5 }), d = r.mk(); await expect(d.fill('AUS200')).rejects.toThrow('dropped'); const again = r.mk(); await again.fill('AUS200'); expect(held(again)).toEqual(all.filter((c) => c.time + 900 <= NOW));
    r.asked.length = 0; r.clock.t += 5 * DAY; const later = r.mk(); await later.fill('AUS200'); expect(held(later)).toEqual(all.filter((c) => c.time + 900 <= r.clock.t)); expect(r.asked.length).toBeLessThan(6); expect(later.state('AUS200')!.audit!.ok).toBe(true);
  });
  it('finds a day with missing candles and a day with a wrong price, and refuses a market with too many', async () => {
    const lost = Date.UTC(2024, 3, 9) / 1000, d = rig({ lose: (c) => c.time >= lost + 3 * 3600 && c.time < lost + 9 * 3600 }).mk(); await d.fill('AUS200'); expect(d.state('AUS200')!.audit!.bad).toEqual([lost]);
    const a = auditDays(dayBars(NOW)); a.add(all.filter((c) => c.time + 900 <= NOW).map((c) => (c.time === lost + 36000 ? { ...c, high: c.high + 9 } : c))); expect(a.done().bad).toEqual([lost]);
    const one = auditDays(dayBars(NOW)); one.add(all.filter((c) => c.time + 900 <= NOW && c.time !== lost + 12 * 3600)); expect(one.done().bad).toEqual([lost]); // one candle gone from the quiet middle of a day
    const old = auditDays(dayBars(NOW).map((x) => ({ ...x, volume: x.volume * 1.0015 }))); old.add(all.filter((c) => c.time + 900 <= NOW)); expect(old.done().bad).toEqual([]); // every candle there, trade counts a hair apart: fine
    const b = rig({ lose: (c) => Math.floor(c.time / 3600) % 24 === 5 }).mk(); await b.fill('AUS200'); expect(b.state('AUS200')!.audit!.ok).toBe(false);
  });
  it('takes favourites first and leaves shares out unless they are a favourite', () => {
    const s = ['EURUSD', 'BHP.AU', 'CBA.AU', 'USDTRY', 'AUS200'].map((name) => ({ name, digits: 2 })) as any, got = deepMarkets(s, ['BHP.AU']); expect(got[0]).toBe('BHP.AU'); expect(got).toContain('USDTRY'); expect(got).not.toContain('CBA.AU');
  });
});
describe('past release days', () => {
  it('are at the right clock time through daylight saving, in order, on weekdays, and the right number', () => {
    for (const r of RELEASES) { const t = releaseTimes(r.id); expect(new Set(t).size).toBe(t.length); expect(t.every((x, i) => !i || x - t[i - 1] > 10 * DAY)).toBe(true); for (const x of t) { const c = localDate(r.tz, x); expect([c.h, c.min]).toEqual([r.h, r.m]); expect(['Sat', 'Sun']).not.toContain(c.weekday); } }
    expect(RELEASES.map((r) => releaseTimes(r.id).length)).toEqual([143, 143, 95, 124]);
  });
  it('are added to by the kept calendar, with the right titles only', () => {
    const t = Date.UTC(2027, 0, 8, 13, 30) / 1000, cal = [{ title: 'Non-Farm Employment Change', currency: 'USD', time: t }, { title: 'ADP Non-Farm Employment Change', currency: 'USD', time: t - 2 * DAY }, { title: 'Core CPI m/m', currency: 'USD', time: t }, { title: 'CPI m/m', currency: 'USD', time: t + 5 * DAY }];
    expect(releaseTimes('us-jobs', cal).at(-1)).toBe(t); expect(releaseTimes('us-jobs', cal).length).toBe(144); expect(releaseTimes('us-cpi', cal).at(-1)).toBe(t + 5 * DAY); expect(releaseTimes('us-cpi', cal, t).length).toBe(143);
  });
});
