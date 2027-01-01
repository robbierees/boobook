// The ASX's terms ask for written permission before a program reads its website. With the switch off (every new copy), nothing may reach it.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { BigScan } from '../server/bigscan';
import { CompanySource } from '../server/company';
import { Outside } from '../server/outside';
import { ShareDetailSource } from '../server/sharedetails';
import { asxPage } from '../shared/announcements';
import { DEFAULT_SETTINGS } from '../shared/types';

const T = Math.floor(Date.now() / 1000), asked: string[] = [];
const fake = (async (url: string) => {
  asked.push(String(url)); if (/asx\.com\.au|markitdigital/.test(String(url))) return new Response('{}');
  const t = Array.from({ length: 60 }, (_, i) => T - (60 - i) * 7 * 86400);
  return new Response(JSON.stringify({ chart: { result: [{ meta: { currency: 'AUD', longName: 'BHP Group Limited', regularMarketPrice: 45, fullExchangeName: 'ASX' }, timestamp: t, indicators: { quote: [{ close: t.map(() => 45) }] }, events: {} }] } }));
}) as any;
const off = () => false, toAsx = () => asked.filter((x) => /asx\.com\.au|markitdigital/.test(x));
describe('reading the ASX’s website', () => {
  it('is off in a new copy', () => expect(DEFAULT_SETTINGS.asxAuto).toBe(false));
  it('asks the ASX for nothing while the switch is off', async () => {
    const o = new Outside(fake), b = new BigScan(fake, 0, { load: ((_: string, d: unknown) => d) as any, save: () => undefined }), s = new ShareDetailSource(fake), c = new CompanySource(os.tmpdir(), fake, Date.now, async () => ['93.184.216.34']);
    for (const x of [o, b, s, c]) x.asxOn = off;
    await expect(o.announcements()).rejects.toThrow(/permission/); await expect(b.tickers('shares-asx-all')).rejects.toThrow(/permission/); expect(b.status('shares-asx-all').off).toBeTruthy(); expect(b.status('shares-us-all').off).toBeUndefined();
    expect((await s.details('BHP.AX')).name).toBe('BHP Group Limited'); expect((await c.search('BHP')).length).toBeGreaterThan(0); expect((await c.reports('BHP.AX')).links).toEqual([]);
    const a = await c.about('BHP.AX', false); expect(a).toMatchObject({ asxOff: true, moneyIn: 'AUD', priceIn: 'AUD', price: 45, news: [], peers: [] }); expect(toAsx()).toEqual([]);
  });
  it('shows an ASX company’s Yahoo figures in Australian dollars, and knows a bank by its code', async () => {
    const c = new CompanySource(os.tmpdir(), fake, Date.now, async () => []); c.asxOn = off; expect((await c.about('ANZ.AX', false)).lender).toBe(true); expect((await c.about('BHP.AX', false)).lender).toBe(false);
  });
  it('reads it again once switched on', async () => { const s = new ShareDetailSource(fake); await s.details('RIO.AX').catch(() => undefined); expect(toAsx().length).toBeGreaterThan(0); });
  it('links to the company’s page', () => expect(asxPage('BHP.AX')).toBe('https://www.asx.com.au/markets/company/BHP'));
});
