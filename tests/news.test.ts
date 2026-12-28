import { describe, expect, it } from 'vitest';
import { News, parseCalendar, parseFeed, plain } from '../server/news';

const RSS = `<rss><channel><title>Feed</title>
<item><title><![CDATA[RBA holds <b>rates</b> &amp; waits]]></title><link>https://example.com/a?x=1&amp;y=2</link><pubDate>Mon, 28 Dec 2026 01:00:00 GMT</pubDate></item>
<item><title>Bad link <script>alert(1)</script></title><link>javascript:alert(1)</link><pubDate>Mon, 28 Dec 2026 02:00:00 GMT</pubDate></item>
<item><title>No date</title><link>https://example.com/b</link></item></channel></rss>`;
const RDF = `<rdf:RDF><item rdf:about="x"><title>Media release</title><link>https://example.org/mr</link><dc:date>2026-12-10T15:45+10:00</dc:date></item></rdf:RDF>`;

describe('news and calendar', () => {
  it('reads titles, links and dates, and strips all markup', () => {
    const h = parseFeed(RSS, 'T');
    expect(h).toHaveLength(2);
    expect(h[0]).toMatchObject({ source: 'T', title: 'RBA holds rates & waits', link: 'https://example.com/a?x=1&y=2', time: Date.UTC(2026, 11, 28, 1) / 1000 });
    expect(h[1].title).not.toMatch(/[<>]/);
    expect(h[1].link).toBe(''); // only https links are kept
    expect(parseFeed(RDF, 'RBA')[0]).toMatchObject({ title: 'Media release', time: Date.UTC(2026, 11, 10, 5, 45) / 1000 });
    expect(plain('a &lt;script&gt; b')).not.toMatch(/[<>]/);
  });
  it('reads the calendar and sorts it by time', () => {
    const c = parseCalendar(JSON.stringify([
      { title: 'CPI y/y', country: 'AUD', date: '2026-12-30T19:30:00-05:00', impact: 'High', forecast: '2.8%', previous: '2.7%' },
      { title: 'Bank Holiday', country: 'NZD', date: '2026-12-27T15:00:00-05:00', impact: 'Holiday', forecast: '', previous: '' },
      { title: 'Broken', country: 'USD', date: 'not a date', impact: 'High' },
    ]));
    expect(c.map((e) => e.title)).toEqual(['Bank Holiday', 'CPI y/y']);
    expect(c[1]).toMatchObject({ currency: 'AUD', impact: 'High', forecast: '2.8%', time: Date.UTC(2026, 11, 31, 0, 30) / 1000 });
  });
  it('keeps going when a feed fails, reports the error, and does not ask again too soon', async () => {
    let calls = 0, t = 1_800_000_000;
    const n = new News(async (url) => { calls++; if (url.includes('faireconomy')) return '[]'; if (url.includes('abc.net.au')) return RSS.replace(/2026/g, '2020'); throw new Error('HTTP 503'); }, () => t);
    const a = await n.load();
    expect(a.headlines.length).toBe(2);
    expect(a.errors.some((e) => e.startsWith('RBA: HTTP 503'))).toBe(true);
    const first = calls; t += 60; await n.load();
    expect(calls).toBe(first); // served from memory
    t += 700; await n.load();
    expect(calls).toBeGreaterThan(first); // headlines refreshed after 10 minutes
  });
});
