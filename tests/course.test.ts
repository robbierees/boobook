import { describe, expect, it } from 'vitest';
import { ASKS, averageTrade, candleWords, depositChange, doneLessons, fitOf, followStop, hundred, KINDS, LESSONS, losingRun, nextLesson, planNotes, playTrade, rideEnd, TRAITS, WORDS } from '../shared/course';
import { between, day, FRANC, joined, market, SHARES, type MarketId } from '../shared/coursedata';
import { bandsOf, closes, crossings, FALLS, fillOf, FLOOR, floorDays, francJump, macdOf, macdTries, ORDERS, pc, practice, regular, ROOM, rsiAfter, SCENES, stretch, STRETCHES, TOP, topDays, trendTries, vwapOf, warm, ZOOM, type Scene } from '../shared/coursescenes';
import { atr, sma } from '../shared/indicators/math';
import { hasFigure } from '../web/src/LearnFigures';

const c = (open: number, high: number, low: number, close: number) => ({ time: 0, open, high, low, close, volume: 1 });
describe("the beginners' course", () => {
  it('every question has one right answer and a reason for each choice; every lesson has something to do', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    for (const l of LESSONS) {
      if (l.id !== 'zoom') expect(l.steps.some((s) => s.kind === 'play'), l.id).toBe(true); expect(l.steps.at(-1)!.kind).toBe('ask');
      for (const s of l.steps) if (s.kind === 'ask') { expect(s.choices.filter((x) => x.ok)).toHaveLength(1); for (const x of s.choices) expect(x.why.length).toBeGreaterThan(20); }
    }
  });
  it('does not put the right answer in the same place every time', () => { const at = LESSONS.map((l) => { const s = l.steps.at(-1)!; return s.kind === 'ask' ? s.choices.findIndex((x) => x.ok) : -1; }); expect(new Set(at).size).toBe(3); });
  it('never promises profit or uses a long dash', () => { const all = JSON.stringify([LESSONS, WORDS]); expect(all).not.toContain('—'); expect(all).not.toMatch(/risk[- ]free|easy money/i); });
  it('borrowed money: 2% against you at 30 times takes 60%, and never more than all of it', () => { expect(depositChange(30, -2)).toBe(-60); expect(depositChange(30, -5)).toBe(-100); expect(depositChange(1, 3)).toBe(3); });
  it('ten losses in a row, by hand', () => { expect(losingRun(1, 10).left).toBeCloseTo(90.44, 2); expect(losingRun(10, 10).left).toBeCloseTo(34.87, 2); expect(losingRun(10, 10).need).toBeCloseTo(186.8, 1); });
  it('average trade: the 80% plan in the question loses, 40% with double wins makes money', () => { expect(averageTrade(80, 0.1)).toBeCloseTo(-0.12, 6); expect(averageTrade(40, 2)).toBeCloseTo(0.2, 6); expect(averageTrade(50, 1)).toBe(0); });
  it('100 trades comes out near the average over many runs', () => { let s = 0; for (let i = 0; i < 400; i++) s += Math.log(hundred(40, 2, i)[100] / 100); expect(s / 400 / 100).toBeCloseTo(0.4 * Math.log(1.02) + 0.6 * Math.log(0.99), 3); });
  it('each real stretch goes the way the answer says', () => { for (const s of STRETCHES) { const k = stretch(s), size = Math.max(...k.map((x) => x.high)) - Math.min(...k.map((x) => x.low)), m = (k.at(-1)!.close - k[0].open) / size; expect(k.length, s.from).toBeGreaterThan(46); if (s.way === 'up') expect(m, s.from).toBeGreaterThan(0.75); else if (s.way === 'down') expect(m, s.from).toBeLessThan(-0.75); else expect(Math.abs(m), s.from).toBeLessThan(0.2); } });
  it('2018: the support was reached in February, June and August, held on every close until mid November, then broke', () => {
    const d = floorDays(), months = new Set(d.held.filter((x) => x.low <= FLOOR.hi).map((x) => new Date(x.time * 1000).getUTCMonth())); for (const m of [1, 5, 7]) expect(months.has(m)).toBe(true);
    expect(Math.min(...d.held.map((x) => x.close))).toBeGreaterThan(FLOOR.lo); expect(d.all.at(-1)!.close).toBeLessThan(4000);
  });
  it('plays a trade fairly: stop first when both are touched, a jump closes at the open', () => {
    expect(playTrade([c(100, 111, 89, 100)], 'buy', 90, 110)).toEqual({ how: 'stop', at: 0, price: 90 });
    expect(playTrade([c(100, 101, 99, 100), c(85, 86, 84, 85)], 'buy', 90, 110)).toEqual({ how: 'stop', at: 1, price: 85 });
    expect(playTrade([c(100, 105, 89, 90)], 'sell', 110, 90)).toEqual({ how: 'target', at: 0, price: 90 });
    expect(playTrade([c(100, 101, 99, 100)], 'sell', 110, 90)).toEqual({ how: 'time', at: 0, price: 100 });
  });
  it('practice trades are real days, never run off the end, and lean to neither side too far', () => { let up = 0; for (let i = 1; i <= 1500; i++) { const p = practice(i); if (p.past.length !== 50 || p.next.length !== 60) throw new Error(String(i)); if (i < 30) expect(market(p.id)).toContain(p.next[0]); if (p.next.at(-1)!.close > p.past.at(-1)!.close) up++; } expect(up / 1500).toBeGreaterThan(0.42); expect(up / 1500).toBeLessThan(0.62); });
  it('notes judge the plan, and progress ignores unknown lessons', () => { expect(planNotes('buy', 100, 90, 105, 5).map((x) => x.ok)).toEqual([true, false, true]); expect(doneLessons(['danger', 'nope'])).toBe(1); expect(nextLesson(['danger'])!.id).toBe('scam'); const start = LESSONS.filter((x) => x.part === 'Before you start').map((x) => x.id); expect(nextLesson(start, 'invest')!.id).toBe('invest'); expect(nextLesson(start, 'day')!.id).toBe('candle'); expect(nextLesson(LESSONS.map((l) => l.id))).toBeUndefined(); });
  it('trader type: clear answers give each of the four, ties go slower, risky habits hold back day trading', () => {
    expect(fitOf([0, 3, 0, 1, 0, 0, 0, 0]).best).toBe('invest'); expect(fitOf([1, 2, 0, 0, 0, 1, 1, 1]).best).toBe('follow'); expect(fitOf([2, 1, 0, 1, 1, 1, 1, 1]).best).toBe('swing');
    const day = fitOf([3, 0, 1, 0, 2, 1, 2, 1]); expect(day.best).toBe('day'); expect(day.slower).toBe(false);
    const risky = fitOf([3, 0, 1, 3, 2, 2, 2, 2]); expect(risky.best).not.toBe('day'); expect(risky.slower).toBe(true); expect(risky.traits).toEqual(['watch', 'chase', 'thrill', 'panic']);
    expect(fitOf([0, 0, 0, 0, 0, 3, 0, 0]).notYet).toBe(true); expect(fitOf([]).best).toBe('invest');
    for (const a of ASKS) for (const x of a.a) if (x.trait) expect(TRAITS[x.trait]).toBeTruthy(); for (const k of Object.values(KINDS)) expect(LESSONS.some((l) => l.id === k.first)).toBe(true);
  });
  it('lessons of one part sit together', () => { const p = LESSONS.map((l) => l.part); expect(p.filter((x, i) => x !== p[i - 1])).toHaveLength(new Set(p).size); });
  it('the following stop never moves down, uses only earlier candles, and the real ride ends well ahead', () => {
    const k = between('eth', '2020-09-25', '2021-07-15'), first = Math.min(...k.slice(0, 20).map((x) => x.low)), a = k.findIndex((x, i) => i >= 20 && x.close > Math.max(...k.slice(i - 20, i).map((y) => y.high))), s = followStop(k, 20, first), e = rideEnd(k.slice(a + 1), s.slice(a + 1));
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThanOrEqual(s[i - 1]); expect(followStop(k.slice(0, 60), 20, first)).toEqual(s.slice(0, 60)); expect(k.at(-1)!.time).toBeGreaterThan(k[a + 1 + e.at].time); expect(e.price / k[a].close).toBeGreaterThan(1.5);
  });
  it('the three share falls are about 44%, 49% and 22%, and buying monthly is worth what the prices say', () => {
    expect(FALLS.map((f) => Math.round(f.pct))).toEqual([-44, -49, -22]); const r = regular(2000, 5, 100); expect(r).toHaveLength(60); expect(r.at(-1)!.paid).toBe(6000);
    const a = SHARES.findIndex((x) => x.time === day('2000-01-01')); let u = 0; for (let i = a; i < a + 60; i++) u += 100 / SHARES[i].v; expect(r.at(-1)!.worth).toBeCloseTo(u * SHARES[a + 59].v, 6);
    const five = Array.from({ length: 60 }, (_, i) => regular(1961 + i, 5, 100).at(-1)!).filter((x) => x.worth < x.paid).length; expect(five).toBeGreaterThan(1); // the exercise can be done
  });
  it('reads a candle in words', () => { expect(candleWords(c(100, 110, 99, 101), c(99, 101, 98, 100), 5)).toContain('pushed back down'); expect(candleWords(c(100, 103, 99.5, 102.8), c(99, 101, 98, 100), 3)).toMatch(/buyers won.*2\.80% above/s); });
  it('every figure named in a lesson exists, and every scene marks days and prices that are in it', () => {
    for (const l of LESSONS) for (const s of l.steps) if (s.kind === 'say') expect(hasFigure(s.pic), s.pic).toBe(true);
    for (const [name, f] of Object.entries(SCENES)) { const s: Scene = f(); expect(s.k.length, name).toBeGreaterThan(20); for (const m of s.marks ?? []) expect(s.k[m.i], `${name} ${m.t}`).toBeTruthy(); for (const o of s.over ?? []) expect(o.v.length, name).toBeLessThanOrEqual(s.k.length); for (const x of s.pane?.lines ?? []) expect(x.v.length, name).toBe(s.k.length); }
  });
  it('the real prices have no holes and every candle makes sense', () => {
    for (const id of ['btc', 'eth', 'eur', 'btcHour', 'eurNews', 'btcDay'] as MarketId[]) { const k = market(id), step = k[1].time - k[0].time; k.forEach((c, i) => { if ((i && (id === 'eur' ? c.time - k[i - 1].time > 6 * step || c.time <= k[i - 1].time : c.time - k[i - 1].time !== step)) || c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close) || c.low <= 0) throw new Error(`${id} ${i}`); }); }
    const z = ZOOM(); expect(z.day.length).toBeGreaterThan(10); const d = between('btc', '2024-02-25', '2024-02-25')[0], j = joined(market('btcHour'), 86400).find((c) => c.time === d.time)!; expect(j.high).toBeCloseTo(d.high, -1); expect(j.low).toBeCloseTo(d.low, -1); expect(francJump()).toMatchObject({ before: 1.201, after: 1.028 }); expect(FRANC.length).toBeGreaterThan(60);
  });
  it('order fills, by hand and on the real days', () => {
    const n = [c(100, 104, 98, 103), c(106, 108, 105, 107)]; expect(fillOf('market', 0, n)).toEqual({ at: 0, price: 100 }); expect(fillOf('limit', 99, n)).toEqual({ at: 0, price: 99 }); expect(fillOf('limit', 90, n)).toBeNull(); expect(fillOf('stop', 105, n)).toEqual({ at: 1, price: 106 });
    const k = between('btc', ORDERS.now, ORDERS.to).slice(1); expect(fillOf('limit', 8900, k)).toBeNull(); expect(fillOf('stop', 9500, k)!.price).toBeGreaterThanOrEqual(9500);
  });
  it('what the stop, room and trend lessons say is what the prices did', () => {
    const t = topDays(), a = t.findIndex((x) => x.time === day(TOP.bought)), buy = t[a].close; expect(t.findIndex((x, i) => i > a && x.low <= buy * 0.92)).toBeGreaterThan(a); expect(pc(buy, t.at(-1)!.close)).toBeLessThan(-60);
    const w = warm(ROOM.id, ROOM.from, ROOM.to, (k) => [atr(k, 14)]), b = w.k.findIndex((x) => x.time === day(ROOM.bought)), hit = (m: number) => w.k.some((x, i) => i > b && x.low <= w.k[b].close - m * w.v[0][b]); expect(hit(0.5)).toBe(true); expect(hit(3)).toBe(false);
    const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length; expect(mean(trendTries('btc'))).toBeGreaterThan(5); expect(mean(trendTries('eur'))).toBeLessThan(0);
  });
  it('indicator sums, by hand: bands, VWAP, crossings, MACD starts at 0 on a flat market', () => {
    const b = bandsOf([1, 2, 3, 4], 4, 2); expect(b.mid[3]).toBe(2.5); expect(b.hi[3]).toBeCloseTo(2.5 + 2 * Math.sqrt(1.25), 9); expect(b.mid[2]).toBeNaN();
    expect(vwapOf([{ ...c(10, 12, 8, 10), volume: 1 }, { ...c(20, 22, 18, 20), volume: 3 }])).toEqual([10, 17.5]); expect(crossings([c(1, 1, 1, 1), c(1, 3, 1, 3), c(1, 3, 1, 1)], [2, 2, 2])).toBe(2);
    const m = macdOf(Array<number>(60).fill(5)); expect(m.line.at(-1)).toBeCloseTo(0, 9); expect(m.signal.at(-1)).toBeCloseTo(0, 9); expect(sma([2, 4], 2)[1]).toBe(3); expect(closes([c(1, 1, 1, 9)])).toEqual([9]);
  });
  it('RSI and MACD lessons: the trend kept rising after overbought, and the two markets differ', () => {
    const up = rsiAfter('btc', '2020-10-01', '2021-03-01'), flat = rsiAfter('eur', '2023-11-01', '2024-08-01'); expect(up.hits.filter((h) => h.high && h.after < 0).length).toBeLessThan(up.hits.length / 2); for (const h of flat.hits) expect(Math.abs(h.after)).toBeLessThan(4);
    const avg = (v: { pct: number }[]) => v.reduce((a, x) => a + x.pct, 0) / v.length; expect(avg(macdTries('btc', '2020-10-01', '2021-03-01').tries)).toBeGreaterThan(20); expect(Math.abs(avg(macdTries('eur', '2023-11-01', '2024-08-01').tries))).toBeLessThan(1);
  });
});
