import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.MYCHARTS_DATA = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'mycharts-anns-')); });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { annUrl, isDrill, parseAnns, pickAnns } from '../shared/announcements';
import { cleanTrack, finishedDays, followUp } from '../shared/drilltrack';
import { zonedToUnix } from '../shared/sessions';
import { Outside } from '../server/outside';
import type { Candle } from '../shared/types';

// Rows copied from the ASX's own "Today's announcements" page (30/12/2026), layout untouched.
const row = (code: string, when: string, time: string, sens: boolean, id: string, head: string, pages = 2) => `<tr>
  <td>${code}</td>
  <td>
      ${when}<br>
      <span class="dates-time">${time}</span>
  </td>
  ${sens ? `<td class="pricesens" style="vertical-align: middle">
      <img src="/asx/v2/markets/image/icon-price-sensitive.svg" height="12.5" width="6" class="pricesens" alt="asterix" title="price sensitive">
  </td>` : '<td></td>'}
  <td>
      <a style="text-decoration: none;" target="_blank" href="/asx/v2/statistics/displayAnnouncement.do?display=pdf&amp;idsId=${id}">
          ${head}<br>
          <!--
          <span style="background-color: #ed1c24; color:#FFF;">PDF</span>
           -->
          <img src="/asx/v2/markets/image/pdf_icon.png" height="16" width="16">
          <span class="page">${pages}
              pages
          </span>
          <span class="filesize">698.3KB</span>
      </a>
  </td>
</tr>`;
const PAGE = `<html><table><thead><tr><th>ASX Code</th><th>Date</th><th>Price sens.</th><th>Headline</th></tr></thead><tbody>
${row('SER', '30/12/2026', '9:56 am', true, '03183406', 'Canobie Diamond Drill Program Results', 8)}
${row('CUE', '30/12/2026', '9:21 am', false, '03183390', 'Palm Valley Drilling update')}
${row('ECH', '30/12/2026', '9:10 am', true, '03183385', 'CTP: Palm Valley Drilling Update')}
${row('CTP', '30/12/2026', '9:10 am', true, '03183385', 'Palm Valley Drilling Update')}
${row('PIM', '30/12/2026', '8:49 am', false, '03183370', 'Drilling Permit Applications Filed for Hero Tungsten Project', 3)}
${row('BHP', '30/12/2026', '12:05 pm', false, '03183500', 'Change of Director&#39;s Interest Notice &amp; Appendix 3Y', 1)}
${row('XYZ', '30/12/2026', '4:35 pm', true, '03183600', 'Trading Halt', 1)}
</tbody></table></html>`;

describe('ASX announcements list', () => {
  const rows = parseAnns(PAGE);
  it('reads every row, newest first, with the code, the Sydney time, the mark and the link', () => {
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.code)).toEqual(['XYZ', 'BHP', 'SER', 'CUE', 'ECH', 'CTP', 'PIM']);
    const ser = rows.find((r) => r.code === 'SER')!;
    expect(ser).toMatchObject({ id: '03183406', headline: 'Canobie Diamond Drill Program Results', sensitive: true, pages: 8, url: 'https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03183406' });
    expect(ser.time).toBe(zonedToUnix('Australia/Sydney', 2026, 12, 30, 9, 56));
    expect(new Date(ser.time * 1000).toISOString()).toBe('2026-12-29T22:56:00.000Z');   // 9:56 am in Sydney in summer is 22:56 UTC the day before
    expect(rows.find((r) => r.code === 'BHP')!.time).toBe(zonedToUnix('Australia/Sydney', 2026, 12, 30, 12, 5));   // 12:05 pm is midday, not midnight
    expect(rows.find((r) => r.code === 'XYZ')!.time).toBe(zonedToUnix('Australia/Sydney', 2026, 12, 30, 16, 35));
  });
  it('keeps one row per company when a document is lodged under several', () => {
    expect(rows.filter((r) => r.id === '03183385').map((r) => r.code).sort()).toEqual(['CTP', 'ECH']);
  });
  it('takes the price-sensitive mark from the row itself and nothing else', () => {
    expect(rows.filter((r) => r.sensitive).map((r) => r.code).sort()).toEqual(['CTP', 'ECH', 'SER', 'XYZ']);
  });
  it('turns the page\'s character codes back into plain text and drops the hidden comment', () => {
    expect(rows.find((r) => r.code === 'BHP')!.headline).toBe("Change of Director's Interest Notice & Appendix 3Y");
  });
  it('leaves out rows it cannot read fully, and never throws on rubbish', () => {
    expect(parseAnns('<tr><td>BHP</td><td>not a date</td><td><a href="/asx/v2/statistics/displayAnnouncement.do?idsId=03183406">x</a></td></tr>')).toEqual([]);
    expect(parseAnns('<tr><td>TOOLONGCODE</td><td>30/12/2026 9:00 am</td><td><a href="/asx/v2/statistics/displayAnnouncement.do?idsId=03183406">x</a></td></tr>')).toEqual([]);
    expect(parseAnns('')).toEqual([]); expect(parseAnns(null as unknown as string)).toEqual([]);
  });
  it('builds the document link only from digits', () => { expect(annUrl('0318"><script>3406')).toBe('https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03183406'); });
});

describe('the drill-results headline match', () => {
  it('matches real results headlines', () => {
    for (const h of ['Canobie Diamond Drill Program Results', 'Palm Valley Drilling Update', 'Clarification Regarding Kameelburg Assay Announcement', 'Lydia Mineral Resource Estimate Increases', 'PIRACANJUBA DELIVERS SUBSTANTIAL MAIDEN RARE EARTH RESOURCE', 'New Shallow Gold-Copper Zones at Kopsa West', 'High-Grade Intercepts Extend Lode', '42m at 3.1 g/t Au from 18m'])
      expect(isDrill(h), h).toBe(true);
  });
  it('leaves out administrative and unrelated ones', () => {
    for (const h of ['Drilling Permit Applications Filed for Hero Tungsten Project', '$2 Million Placement to Fund Saraya Exploration', 'Notification regarding unquoted securities - ORE', 'Trading Halt', '75th Copper Concentrate Shipment Dispatched from Sohar Port', 'Drilling Contract Awarded', 'Investor Presentation - Drilling Results', 'Appendix 3Y', 'Half Year Results'])
      expect(isDrill(h), h).toBe(false);
  });
  it('picks by view', () => {
    const rows = parseAnns(PAGE);
    expect(pickAnns(rows, 'drill').map((r) => r.code)).toEqual(['SER', 'CUE', 'ECH', 'CTP']);
    expect(pickAnns(rows, 'sensitive')).toHaveLength(4);
    expect(pickAnns(rows, 'mine', ['BHP.AX', 'ser']).map((r) => r.code)).toEqual(['BHP', 'SER']);
    expect(pickAnns(rows, 'mine', [])).toEqual([]);
    expect(pickAnns(rows, 'all')).toHaveLength(7);
  });
});

describe('reading the lists from the ASX', () => {
  const answer = (body: string, status = 200) => ({ ok: status === 200, status, text: async () => body }) as unknown as Response;
  it('joins today and the day before, and asks each address once while the answer is fresh', async () => {
    const asked: string[] = []; let now = 1_000_000;
    const o = new Outside((async (u: string) => { asked.push(String(u)); return answer(String(u).includes('today') ? PAGE : `<table>${row('NMG', '29/12/2026', '8:24 am', true, '03183001', 'Lydia Mineral Resource Estimate Increases', 38)}</table>`); }) as unknown as typeof fetch, () => now);
    const a = await o.announcements();
    expect(a.rows).toHaveLength(8); expect(a.rows[a.rows.length - 1].code).toBe('NMG'); expect(a.problem).toBeUndefined();
    await o.announcements(); expect(asked).toHaveLength(2);
    now += 91_000; await o.announcements(); expect(asked).toHaveLength(3); expect(asked[2]).toContain('todayAnns');
  });
  it('says so plainly when the ASX cannot be read, and keeps what it last read', async () => {
    let fail = false, now = 1_000_000;
    const o = new Outside((async () => { if (fail) return answer('', 503); return answer(PAGE); }) as unknown as typeof fetch, () => now);
    await o.announcements(); fail = true; now += 4_000_000;
    const a = await o.announcements();
    expect(a.problem).toMatch(/could not be read/); expect(a.rows.length).toBeGreaterThan(0);
  });
});

describe('results tracker', () => {
  const now = 1_800_000_000;
  it('tidies an entry and refuses one with no code or headline', () => {
    const e = cleanTrack({ code: ' nst.ax ', headline: ' Big hit ', rating: 9, url: 'https://evil.example/x', intercepts: '42 m at 3.1 g/t', time: now - 86400 }, now);
    expect(e).toMatchObject({ code: 'NST', headline: 'Big hit', rating: 5, url: undefined, intercepts: '42 m at 3.1 g/t', time: now - 86400 });
    expect(cleanTrack({ code: 'NST', headline: 'x', url: 'https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=1' }, now).url).toContain('asx.com.au');
    expect(() => cleanTrack({ code: '../etc', headline: 'x' }, now)).toThrow(/code/);
    expect(() => cleanTrack({ code: 'NST', headline: '  ' }, now)).toThrow(/headline/);
    expect(cleanTrack({ id: '../../x', code: 'NST', headline: 'x' }, now).id).toMatch(/^t-\d+/);   // an id can never be a path
  });

  // Daily candles stamped at the 10:00 am Sydney open, Mon 21/12 to Thu 31/12/2026 with the holidays (25th, 28th) and weekend missing.
  const D = (d: number, close: number): Candle => ({ time: zonedToUnix('Australia/Sydney', 2026, 12, d, 10, 0), open: close, high: close, low: close, close, volume: 1 });
  const daily = [D(21, 1.0), D(22, 1.1), D(23, 1.0), D(24, 2.0), D(29, 2.5), D(30, 2.4), D(31, 3.0)];
  const at = (d: number, h: number, m = 0) => zonedToUnix('Australia/Sydney', 2026, 12, d, h, m);
  it('measures from the last close before the announcement to the close of the day it could first be traded', () => {
    const f = followUp(daily, at(29, 8, 25));                       // before the open on the 29th
    expect(f).toMatchObject({ base: 2.0, baseDate: '2026-12-24', day: 25, now: 50, lastDate: '2026-12-31', week: null, month: null });
    expect(followUp(daily, at(29, 13)).day).toBe(25);                // during the session: same day counts
  });
  it('counts an announcement after the 4:10 pm close from the next trading day', () => {
    const f = followUp(daily, at(29, 16, 35));
    expect(f).toMatchObject({ base: 2.5, baseDate: '2026-12-29', day: -4 });
    expect(followUp(daily, at(29, 16, 9)).base).toBe(2.0);
  });
  it('rolls a weekend or holiday announcement to the next trading day', () => {
    expect(followUp(daily, at(26, 11))).toMatchObject({ base: 2.0, baseDate: '2026-12-24', day: 25 });
  });
  it('gives the 1 week and 1 month figures only once those closes exist, counted in trading days', () => {
    const f = followUp(daily, at(21, 9));                            // no close before it: nothing to measure from
    expect(f.base).toBeNull();
    const g = followUp(daily, at(22, 9));                            // first day 22nd (index 1); five trading days later is index 6 (31st)
    expect(g).toMatchObject({ base: 1.0, day: 10, week: 200, month: null });
  });
  it('does not count today as a close until 5 pm Sydney time', () => {
    expect(finishedDays(daily, at(31, 12)).map((c) => c.close)).toEqual([1.0, 1.1, 1.0, 2.0, 2.5, 2.4]);
    expect(finishedDays(daily, at(30, 12)).map((c) => c.close)).toEqual([1.0, 1.1, 1.0, 2.0, 2.5]);   // midday on the 31st: the 31st is still trading
    expect(finishedDays(daily, at(31, 16, 59))).toHaveLength(6);
    expect(finishedDays(daily, at(31, 17))).toHaveLength(7);
    expect(finishedDays(daily, zonedToUnix('Australia/Sydney', 2027, 1, 1, 9, 0))).toHaveLength(7);
    expect(followUp(finishedDays(daily, at(30, 12)), at(30, 9, 56))).toMatchObject({ base: 2.5, baseDate: '2026-12-29', day: null, now: null });   // announced this morning: no close yet
    expect(finishedDays([], at(31, 12))).toEqual([]);
  });
  it('shows nothing past the base while it has not traded since, and nothing at all without prices', () => {
    expect(followUp(daily, at(31, 17))).toMatchObject({ base: 3.0, baseDate: '2026-12-31', day: null, week: null, now: null, lastDate: null });
    expect(followUp([], at(29, 9)).base).toBeNull();
  });
});

describe('the tracker on disk', () => {
  it('keeps only real PDFs, serves them only for a known entry, and removes the file with the entry', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trk-'));
    const { DrillTrack } = await import('../server/drilltrack');
    const t = new DrillTrack(path.join(dir, 'files'), `trk-test-${Date.now()}`);
    const pdf = `data:application/pdf;base64,${Buffer.from('%PDF-1.4 hello').toString('base64')}`;
    const e = t.put({ code: 'NST', headline: 'Big hit' }, pdf, '../../evil name.pdf');
    expect(e.file).toEqual({ name: '....evil name.pdf', size: 14 });
    expect(t.doc(e.id)!.bytes.toString()).toBe('%PDF-1.4 hello');
    expect(t.doc('../../etc/passwd')).toBeNull();
    expect(() => t.put({ code: 'NST', headline: 'x' }, `data:application/pdf;base64,${Buffer.from('<html>').toString('base64')}`)).toThrow(/not a PDF/);
    expect(() => t.put({ code: 'NST', headline: 'x' }, 'data:text/html;base64,AAAA')).toThrow(/Only PDF/);
    const again = t.put({ ...e, note: 'my note' });                  // saving notes keeps the document
    expect(again.file).toEqual(e.file); expect(t.list()).toHaveLength(1);
    expect(t.remove(e.id)).toBe(true); expect(fs.existsSync(path.join(dir, 'files', `${e.id}.pdf`))).toBe(false); expect(t.list()).toHaveLength(0);
  });
});
