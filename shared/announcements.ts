// Company announcements, straight from the ASX's own public lists ("Today's announcements" and "Previous business day").
// Nothing here judges an announcement: it says an announcement exists, when, and whether the ASX marked it price sensitive.
import { zonedToUnix } from './sessions';

export interface Ann { id: string; code: string; /** when it was released, unix seconds */ time: number; headline: string; /** the ASX's own "price sensitive" mark */ sensitive: boolean; url: string; pages: number | null }
export const ANN_LISTS = { today: 'https://www.asx.com.au/asx/v2/statistics/todayAnns.do', previous: 'https://www.asx.com.au/asx/v2/statistics/prevBusDayAnns.do' } as const;
/** For people to open themselves. Nothing here is read by the app. */
export const asxPage = (code: string) => `https://www.asx.com.au/markets/company/${encodeURIComponent(code.replace(/\.AX$/, ''))}`;
export const ASX_OFF = 'Reading the ASX’s website automatically is switched off, because the ASX asks for its written permission first. You can open its pages yourself.';
export const annUrl = (id: string) => `https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=${id.replace(/\D/g, '')}`;

const text = (h: string) => h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
/**
 * Reads the ASX list page. Each row is: code | date and time (Sydney) | a price-sensitive mark, when there is one | the headline, linking to the PDF.
 * A row that does not have all of that is left out. Everything is treated as plain text.
 */
export function parseAnns(html: string): Ann[] {
  const out: Ann[] = [], seen = new Set<string>();
  for (const row of String(html || '').split(/<tr[\s>]/i).slice(1)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 3) continue;
    const code = text(cells[0]).toUpperCase(), when = /(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(am|pm)/i.exec(text(cells[1]));
    const link = /href="[^"]*displayAnnouncement\.do\?[^"]*idsId=(\d{6,12})[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(row);
    if (!/^[A-Z0-9]{3,6}$/.test(code) || !when || !link || seen.has(`${code}:${link[1]}`)) continue;   // one document can be lodged under several companies: each keeps its row
    let hour = Number(when[4]) % 12; if (/pm/i.test(when[6])) hour += 12;
    const headline = text(link[2].split(/<br\s*\/?>/i)[0]).slice(0, 200), pages = /class="page"[^>]*>\s*(\d+)/i.exec(link[2]);
    if (!headline) continue;
    seen.add(`${code}:${link[1]}`);
    out.push({ id: link[1], code, time: zonedToUnix('Australia/Sydney', Number(when[3]), Number(when[2]), Number(when[1]), hour, Number(when[5])), headline, sensitive: /class="pricesens"/i.test(row), url: annUrl(link[1]), pages: pages ? Number(pages[1]) : null });
  }
  return out.sort((a, b) => b.time - a.time);
}

/**
 * Does the headline read like drilling or assay results? A match on the wording only: it will catch a gas well's "drilling update"
 * and miss results with an unusual headline, so the screen calls it a headline match. Plainly administrative ones are left out.
 */
const METAL = '(gold|copper|silver|lithium|uranium|nickel|zinc|tin|tungsten|antimony|graphite|cobalt|niobium|gallium|rare earths?|ree|pge|iron ore|manganese|vanadium|mineral sands?)';
const DRILL = new RegExp([
  '\\b(drill(s|ed|ing|hole|holes)?|assays?|intercept(s|ed)?|intersect(s|ed|ion|ions)?|high[- ]grade|bonanza|mineralis(ation|ed)|mineraliz(ation|ed)|g\\/t|rock chips?|trench(es|ing)?)\\b',
  '\\b(maiden\\b[\\w\\s-]{0,30}\\bresource|resource (estimate|upgrade|update)|mineral resource)\\b',
  `\\b${METAL}\\b[\\w\\s-]{0,30}\\b(zones?|lodes?|hits?|discover(y|ies|ed)|results?)\\b`,
].join('|'), 'i');
const NOT_RESULTS = /\b(permit|permits|contract|contractor|rig (arrives|mobilis|secured)|presentation|cleansing|appendix|notice of|placement|funding)\b/i;
export const isDrill = (headline: string): boolean => DRILL.test(headline) && !NOT_RESULTS.test(headline);

export type AnnShow = 'drill' | 'sensitive' | 'mine' | 'all';
export function pickAnns(list: Ann[], show: AnnShow, mine: string[] = []): Ann[] {
  const want = new Set(mine.map((c) => c.toUpperCase().replace(/\.AX$/, '')));
  return list.filter((a) => (show === 'drill' ? isDrill(a.headline) : show === 'sensitive' ? a.sensitive : show === 'mine' ? want.has(a.code) : true));
}
