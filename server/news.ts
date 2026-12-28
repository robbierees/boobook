// News headlines and the economic calendar. Read-only, from a fixed list of public feeds: nothing about the
// user or the account is ever sent, only a plain "give me the feed" request. Results are kept for a while so
// the feeds are not asked too often. Everything that comes back is treated as plain text.
export interface CalendarEvent { title: string; currency: string; time: number; impact: 'High' | 'Medium' | 'Low' | 'Holiday'; forecast: string; previous: string }
export interface Headline { source: string; title: string; link: string; time: number }
export interface NewsData { calendar: CalendarEvent[]; headlines: Headline[]; errors: string[]; fetchedAt: number; sources: string[] }

const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json'; // Forex Factory's free weekly export
export const FEEDS: { name: string; url: string }[] = [
  { name: 'ABC Business', url: 'https://www.abc.net.au/news/feed/51892/rss.xml' },
  { name: 'RBA', url: 'https://www.rba.gov.au/rss/rss-cb-media-releases.xml' },
  { name: 'ForexLive', url: 'https://www.forexlive.com/feed/news' }, // FXStreet refuses requests from cloud computers
  { name: 'CNBC Markets', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html' },
  { name: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
];
const CALENDAR_TTL = 60 * 60, NEWS_TTL = 10 * 60, MAX_BYTES = 1_500_000;

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; feed-reader)', accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('feed too large');
  return text;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Feed text to plain text: no markup survives. */
export function plain(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) || 32)).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d) || 32))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m).replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Minimal RSS / RDF / Atom reader: titles, links and dates only. */
export function parseFeed(xml: string, source: string): Headline[] {
  const out: Headline[] = [];
  for (const m of xml.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/g)) {
    const block = m[0];
    const tag = (n: string) => block.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`))?.[1] ?? '';
    const title = plain(tag('title')).slice(0, 220);
    let link = plain(tag('link')) || (block.match(/<link[^>]*href="([^"]+)"/)?.[1] ?? '');
    link = link.replace(/&amp;/g, '&');
    if (!/^https:\/\/[^\s"'<>]+$/.test(link)) link = '';
    const time = Math.floor(Date.parse(plain(tag('pubDate') || tag('dc:date') || tag('updated') || tag('published'))) / 1000);
    if (title && Number.isFinite(time)) out.push({ source, title, link, time });
  }
  return out;
}

export function parseCalendar(json: string): CalendarEvent[] {
  const rows = JSON.parse(json);
  if (!Array.isArray(rows)) throw new Error('unexpected calendar format');
  const out: CalendarEvent[] = [];
  for (const r of rows) {
    const time = Math.floor(Date.parse(String(r?.date)) / 1000);
    const impact = ['High', 'Medium', 'Low', 'Holiday'].includes(r?.impact) ? r.impact : 'Low';
    if (!Number.isFinite(time) || !r?.title) continue;
    out.push({ title: plain(String(r.title)).slice(0, 140), currency: plain(String(r.country || '')).slice(0, 6), time, impact, forecast: plain(String(r.forecast ?? '')).slice(0, 24), previous: plain(String(r.previous ?? '')).slice(0, 24) });
  }
  return out.sort((a, b) => a.time - b.time);
}

export class News {
  private cal: { at: number; data: CalendarEvent[] } | null = null;
  private heads: { at: number; data: Headline[] } | null = null;
  private errors = new Map<string, string>();
  private busy: Promise<NewsData> | null = null;
  constructor(private get: (url: string) => Promise<string> = fetchText, private now: () => number = () => Date.now() / 1000) {}

  load(): Promise<NewsData> {
    if (!this.busy) this.busy = this.refresh().finally(() => { this.busy = null; });
    return this.busy;
  }
  private async refresh(): Promise<NewsData> {
    const now = this.now();
    if (!this.cal || now - this.cal.at > CALENDAR_TTL) {
      try { this.cal = { at: now, data: parseCalendar(await this.get(CALENDAR_URL)) }; this.errors.delete('Calendar'); }
      catch (e) { this.errors.set('Calendar', (e as Error).message); if (this.cal) this.cal.at = now - CALENDAR_TTL + 300; } // keep the old copy, try again in 5 minutes
    }
    if (!this.heads || now - this.heads.at > NEWS_TTL) {
      const all = await Promise.all(FEEDS.map(async (f) => {
        try { const h = parseFeed(await this.get(f.url), f.name); this.errors.delete(f.name); return h; }
        catch (e) { this.errors.set(f.name, (e as Error).message); return this.heads?.data.filter((x) => x.source === f.name) ?? []; }
      }));
      const seen = new Set<string>();
      const data = all.flat().filter((h) => h.time <= now + 3600 && !seen.has(h.title) && !!seen.add(h.title)).sort((a, b) => b.time - a.time).slice(0, 80);
      this.heads = { at: now, data };
    }
    return { calendar: this.cal?.data ?? [], headlines: this.heads.data, errors: [...this.errors].map(([k, v]) => `${k}: ${v}`), fetchedAt: Math.floor(now), sources: ['Forex Factory calendar', ...FEEDS.map((f) => f.name)] };
  }
}
