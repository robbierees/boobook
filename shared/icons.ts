// Which little picture stands for a market. Worked out from its name and description alone, so nothing is fetched from anywhere and
// no company or coin logo is used. web/src/MarketIcon.tsx draws them.
import { exchangeOf, sectionOf } from './markets';

export type MarketIconSpec =
  | { kind: 'flag'; a: string } | { kind: 'pair'; a: string; b: string }
  | { kind: 'metal'; text: string; tone: 'gold' | 'silver' | 'white' | 'copper' | 'grey' }
  | { kind: 'oil' } | { kind: 'gas' } | { kind: 'crop' } | { kind: 'coin'; text: string; hue: number }
  | { kind: 'share'; text: string; hue: number; a?: string };

/** Every flag MarketIcon.tsx can draw. */
export const FLAGS = 'US EU GB JP AU NZ CA CH SG HK CN NO SE DK FI MX ZA TR PL HU CZ TH IL DE FR ES IT NL BE PT IE AT IN BR KR TW'.split(' ');
const OF_CCY: Record<string, string> = { USD: 'US', EUR: 'EU', GBP: 'GB', JPY: 'JP', AUD: 'AU', NZD: 'NZ', CAD: 'CA', CHF: 'CH', SGD: 'SG', HKD: 'HK', CNH: 'CN', CNY: 'CN', NOK: 'NO', SEK: 'SE', DKK: 'DK', MXN: 'MX', ZAR: 'ZA', TRY: 'TR', PLN: 'PL', HUF: 'HU', CZK: 'CZ', THB: 'TH', ILS: 'IL' };
const OF_WORD: [RegExp, string][] = [[/singapore/, 'SG'], [/taiwan/, 'TW'], [/korea/, 'KR'], [/hong kong|hang seng/, 'HK'], [/china/, 'CN'], [/japan/, 'JP'], [/australia/, 'AU'], [/canad/, 'CA'], [/swiss|switzerland/, 'CH'], [/netherlands|dutch/, 'NL'], [/german/, 'DE'], [/france|french/, 'FR'], [/spain|spanish/, 'ES'], [/ital/, 'IT'], [/india/, 'IN'], [/brazil/, 'BR'], [/norw/, 'NO'], [/swed/, 'SE'], [/south africa/, 'ZA']];
const OF_INDEX: [RegExp, string][] = [
  [/^(AUS|ASX|SPI)/, 'AU'], [/^(HK|HSTECH|HSI|CHINAH)/, 'HK'], [/^(CN|CHN|CHINA)/, 'CN'], [/^(JPN|JP|NIK)/, 'JP'], [/^(EUSTX|EUR|EU|STOXX|ESTX)/, 'EU'], [/^(UK|FTSE)/, 'GB'],
  [/^(GER|DAX|DE)/, 'DE'], [/^(FRA|CAC)/, 'FR'], [/^(SPA|ESP|IBEX)/, 'ES'], [/^(ITA|MIB)/, 'IT'], [/^(NETH|NED|AEX)/, 'NL'], [/^(SWI|SMI)/, 'CH'], [/^(CA|TSX)/, 'CA'], [/^(KR|KOSPI)/, 'KR'], [/^(TWN|TW|TAIEX)/, 'TW'],
  [/^(SG|SING)/, 'SG'], [/^(IND|NIFTY)/, 'IN'], [/^(NOR|OBX)/, 'NO'], [/^(SWE|OMX)/, 'SE'], [/^(SA|ZA)\d/, 'ZA'], [/^(US|NAS|SPX|SP5|DJ|WALL|RUSS|VIX|DXY)/, 'US'],
];
/** The same text always gives the same colour, so a market keeps its look everywhere. */
const hueOf = (s: string): number => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

export function iconFor(raw: string, description = ''): MarketIconSpec {
  const share = raw.startsWith('$'), name = raw.replace(/^\$/, ''), n = name.toUpperCase().replace(/[^A-Z0-9]/g, ''), d = description.toLowerCase(), section = share ? 'Shares and other' : sectionOf(name, description);
  if (section === 'Forex') return { kind: 'pair', a: OF_CCY[n.slice(0, 3)] ?? 'US', b: OF_CCY[n.slice(3, 6)] ?? 'US' };
  if (section === 'Indices') {
    const a = OF_INDEX.find(([re]) => re.test(n))?.[1] ?? OF_WORD.find(([re]) => re.test(d))?.[1];
    return a ? { kind: 'flag', a } : { kind: 'share', text: n.slice(0, 2), hue: hueOf(n) };
  }
  if (section === 'Metals') {
    if (/^XAG|SILVER/.test(n)) return { kind: 'metal', text: 'Ag', tone: 'silver' };
    if (/^XPT|PLATINUM/.test(n)) return { kind: 'metal', text: 'Pt', tone: 'white' };
    if (/^XPD|PALLADIUM/.test(n)) return { kind: 'metal', text: 'Pd', tone: 'white' };
    if (/COPPER/.test(n)) return { kind: 'metal', text: 'Cu', tone: 'copper' };
    return { kind: 'metal', text: 'Au', tone: 'gold' };
  }
  if (section === 'Energy') return /GAS(?!OLINE)|^XNG/.test(n) ? { kind: 'gas' } : { kind: 'oil' };
  if (section === 'Crypto') {
    const c = n.match(/^([A-Z0-9]+?)(USDT|USDC|USD|AUD|EUR|GBP|JPY|CNPERP|PERP)/)?.[1] ?? n;
    return c === 'BTC' ? { kind: 'coin', text: '₿', hue: 28 } : c === 'ETH' ? { kind: 'coin', text: 'Ξ', hue: 235 } : { kind: 'coin', text: c.slice(0, c.length > 3 ? 2 : 3), hue: hueOf(c) };
  }
  const metal = ({ ALUMINIUM: 'Al', ALUMINUM: 'Al', NICKEL: 'Ni', ZINC: 'Zn', LEAD: 'Pb' } as Record<string, string>)[n];
  if (metal) return { kind: 'metal', text: metal, tone: 'grey' };
  if (/^(CATTLE|COCOA|COFFEE|CORN|COTTON|LEANHOGS|OJ|ORANGE|SOY|SUGAR|WHEAT|LUMBER|RICE|OATS)/.test(n) && !name.includes('.')) return { kind: 'crop' };
  // A share: its first letters, and its exchange's flag. A code that is only a number (0700.HK) uses the company's name instead.
  const [head, tail = ''] = name.toUpperCase().split('.'), code = head.replace(/[^A-Z0-9]/g, '');
  const ex = share ? (tail ? ({ AX: 'AU', L: 'GB', TO: 'CA', NZ: 'NZ', HK: 'HK' } as Record<string, string>)[tail] : 'US') : exchangeOf(name), a = ex === 'UK' ? 'GB' : ex;
  const words = description.replace(/[^A-Za-z ]/g, ' ').trim(), text = (/^\d+$/.test(code) && words ? words : code).slice(0, 2).toUpperCase();
  return { kind: 'share', text, hue: hueOf(code), ...(a && FLAGS.includes(a) ? { a } : {}) };
}
