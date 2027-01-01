import { knownUniverse } from '../shared/scans';
import { describe, expect, it } from 'vitest';
import { GENERAL_TEMPLATES, MARKET_TEMPLATES, deskMarket, openOn, openShare, templateCharts, type TemplateBox } from '../shared/desktemplates';
import { ADDON_TYPES } from '../shared/packs';
import { SECTIONS } from '../shared/markets';
import { COLS, ROWS, settle } from '../shared/widgets';

describe('market templates', () => {
  it('has one for each kind of market, with ids and names that do not repeat', () => {
    expect(MARKET_TEMPLATES.map((t) => t.section).filter(Boolean).sort()).toEqual(['Crypto', 'Energy', 'Forex', 'Indices', 'Metals']);
    expect(new Set(MARKET_TEMPLATES.map((t) => t.id)).size).toBe(MARKET_TEMPLATES.length);
    expect(new Set(MARKET_TEMPLATES.map((t) => t.name)).size).toBe(MARKET_TEMPLATES.length);
    for (const t of MARKET_TEMPLATES) if (t.section) expect(SECTIONS).toContain(t.section);
  });
  const layouts: { name: string; boxes: TemplateBox[]; charts: number }[] = [...MARKET_TEMPLATES.map((t) => ({ name: t.name, boxes: t.boxes, charts: 1 })),
    ...GENERAL_TEMPLATES.filter((t) => t.boxes.length).flatMap((t) => [{ name: t.name, boxes: t.boxes, charts: t.id === 'overview' ? 0 : 1 }, ...(t.lite ? [{ name: `${t.name} on the try-it site`, boxes: t.lite, charts: t.id === 'overview' ? 0 : 1 }] : [])])];
  for (const t of layouts) {
    it(`${t.name}: every widget exists, sits inside the grid, and none overlap`, () => {
      const boxes = t.boxes.map(([type, x, y, w, h], i) => ({ id: `${type}${i}`, type, x, y, w, h }));
      expect(boxes.filter((b) => b.type === 'charts')).toHaveLength(t.charts);
      for (const b of boxes) { expect(ADDON_TYPES, b.type).toContain(b.type); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.w).toBeLessThanOrEqual(COLS); expect(b.w).toBeGreaterThanOrEqual(2); }
      // settling an already tidy screen moves nothing: so nothing overlaps and there are no gaps above a widget
      expect(settle(boxes).map((b) => [b.x, b.y, b.w, b.h])).toEqual(boxes.map((b) => [b.x, b.y, b.w, b.h]));
      const first = boxes.filter((b) => b.y < ROWS), tall = Math.max(...boxes.map((b) => b.y + b.h)), area = (l: typeof boxes) => l.reduce((n, b) => n + b.w * b.h, 0);
      expect(Math.max(...first.map((b) => b.y + b.h))).toBe(ROWS); expect(area(first)).toBe(COLS * ROWS);   // the first screen is exactly full, with no holes
      expect(tall).toBeLessThanOrEqual(ROWS * 2); expect(area(boxes)).toBe(COLS * tall);                    // anything more starts below it, also with no holes
    });
  }
  it('asks only for a number of charts the screen can lay out', () => { for (const t of [...MARKET_TEMPLATES, ...GENERAL_TEMPLATES]) if (t.tfs) expect([1, 2, 4, 6, 8]).toContain(t.tfs.length); });
  it('starts the movers lists on a list the server knows', () => {
    for (const t of layouts) for (const b of t.boxes) if (b[0] === 'movers') expect(knownUniverse(b[5]!.list)).toBe(true);
  });

  // Names as a real broker lists them (Pepperstone on cTrader, 30/12/2026), in the broker's own order.
  const broker = ['AG.US', 'AUDUSD', 'EURUSD', 'AUS200', 'US500', 'Brent-F', 'BRENTOIL-PERP', 'Crude-F', 'NatGas', 'SpotBrent', 'SpotCrude', 'Copper', 'GOLD-PERP', 'XAGUSD', 'XAUUSD', 'ADAUSD', 'BTCUSD', 'ETHUSD'].map((name) => ({ name, description: name === 'AG.US' ? 'First Majestic Silver Corp' : '' }));
  const T = (id: string) => MARKET_TEMPLATES.find((t) => t.id === id)!;
  it('opens on the usual market for each template when you have no favourite there', () => {
    const fav = ['AUS200', 'US500', 'AUDUSD'];
    expect(openOn(T('m-metals'), fav, broker)).toBe('XAUUSD');      // not the silver miner's share, and not copper
    expect(openOn(T('m-energy'), fav, broker)).toBe('SpotCrude');
    expect(openOn(T('m-crypto'), fav, broker)).toBe('BTCUSD');      // not whichever coin comes first in the alphabet
  });
  it('puts your own favourite in that market first', () => {
    expect(openOn(T('m-forex'), ['AUS200', 'AUDUSD'], broker)).toBe('AUDUSD');
    expect(openOn(T('m-indices'), ['AUDUSD', 'AUS200', 'US500'], broker)).toBe('AUS200');
    expect(openOn(T('m-crypto'), ['ETHUSD'], broker)).toBe('ETHUSD');
    expect(openOn(T('m-metals'), ['AG.US'], broker)).toBe('XAUUSD');   // a starred share does not count as the metal
  });
  it('falls back to the broker\'s first market of that kind, and to nothing when there is none', () => {
    const few = [{ name: 'AG.US', description: 'First Majestic Silver Corp' }, { name: 'XAGUSD' }, { name: 'NatGas' }];
    expect(openOn(T('m-metals'), [], few)).toBe('XAGUSD');
    expect(openOn(T('m-energy'), [], few)).toBe('NatGas');
    expect(openOn(T('m-crypto'), [], few)).toBeNull();
    expect(openOn(T('m-forex'), [], [])).toBeNull();
  });
  it('opens an ASX template on a share, never on a market that has nothing to do with it', () => {
    const own = [{ name: 'BHP.AU' }, { name: 'CBA.AU' }, { name: 'AUS200' }, { name: 'AG.US' }];
    expect(openShare(['AG.US', 'CBA.AU'], own, false)).toBe('CBA.AU'); expect(openShare(['AUDUSD'], own, true)).toBe('BHP.AU');
    expect(openShare(['$FMG.AX'], [], true)).toBe('$FMG.AX'); expect(openShare(['$FMG.AX'], [], false)).toBeNull();
    expect(openShare([], [{ name: 'AUS200' }], true)).toBe('$BHP.AX'); expect(openShare([], [{ name: 'AUS200' }], false)).toBe('AUS200');
  });
  it('gives the charts the template\'s own timeframes, and a share from the free source only the ones it has', () => {
    const p = [{ symbol: 'AUDUSD', tf: '1h' as const }, { symbol: 'AUDUSD', tf: '5m' as const }];
    expect(templateCharts(p, 'XAUUSD', ['4h', '15m'])).toEqual({ layout: 2, panels: [{ symbol: 'XAUUSD', tf: '4h' }, { symbol: 'XAUUSD', tf: '15m' }] });
    expect(templateCharts(p, '$BHP.AX', ['1h', '5m'])!.layout).toBe(1); expect(templateCharts(p, '$BHP.AX', ['W', 'D'])!.panels.map((x) => x.tf)).toEqual(['W', 'D']);
    expect(templateCharts(p, null, ['W', 'D', '4h', '15m'])!.panels).toHaveLength(4); expect(templateCharts(p, 'X', undefined)).toBeNull();
  });
  it('finds a preferred name whatever its capitals', () => { expect(openOn(T('m-energy'), [], [{ name: 'spotcrude' }])).toBe('spotcrude'); });
  it('reads the kind of market from a workspace name when it has not been told', () => {
    expect(deskMarket({ name: 'FX' })).toBe('Forex');
    expect(deskMarket({ name: 'Forex majors' })).toBe('Forex');
    expect(deskMarket({ name: 'Gold and metals' })).toBe('Metals');
    expect(deskMarket({ name: 'Oil and energy' })).toBe('Energy');
    expect(deskMarket({ name: 'Crypto' })).toBe('Crypto');
    expect(deskMarket({ name: 'Indices' })).toBe('Indices');
    for (const name of ['ASX shares', 'ASX ETFs', 'ASX shares and miners']) expect(deskMarket({ name })).toBe('Shares and other');
    expect(deskMarket({ name: 'Trading desk' })).toBeNull();
    expect(deskMarket({ name: 'News desk' })).toBeNull();
    expect(deskMarket(null)).toBeNull();
  });
  it('lets your own choice beat the name, including choosing any market', () => {
    expect(deskMarket({ name: 'FX', section: '' })).toBeNull();
    expect(deskMarket({ name: 'FX', section: 'Indices' })).toBe('Indices');
    expect(deskMarket({ name: 'My screen', section: 'Crypto' })).toBe('Crypto');
    expect(deskMarket({ name: 'My screen', section: 'made up' })).toBeNull();
  });
});
