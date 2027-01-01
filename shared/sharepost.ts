// The words for sharing one of the Watcher's set-ups. They describe what was found on the chart; they never tell anyone to buy or sell,
// and they carry nothing about the person: no balance, no trade, no address of their copy.
import type { WatchSetup } from './types';
import { isShareSymbol, tickerOf } from './sharelists';

export const SITE = 'https://boobook-demo.web.app';
export const POST_MAX = 280;
/** How X counts: any web address is 23 characters, whatever its length. */
export const postLength = (t: string): number => [...t.replace(/https?:\/\/\S+/g, 'x'.repeat(23))].length;
/** The page X gives for a post that is filled in and waiting for the person to send it (docs.x.com, Web Intent). */
export const postLink = (text: string): string => `https://x.com/intent/tweet?${new URLSearchParams({ text })}`;
/** Share prices come from a source that is for personal use only, so a share's prices and picture stay out of a post. */
export const mayShowPrices = (s: Pick<WatchSetup, 'symbol'>): boolean => !isShareSymbol(s.symbol);

/** ASX:SMI for an Australian share, the market's own name for the rest. */
export const postName = (symbol: string): string => { if (!isShareSymbol(symbol)) return symbol; const t = tickerOf(symbol); return t.endsWith('.AX') ? `ASX:${t.slice(0, -3)}` : t; };
export function postText(s: WatchSetup, digits: number): string {
  const name = postName(s.symbol), frame = ({ D: 'daily', W: 'weekly', M: 'monthly' } as Record<string, string>)[s.tf] ?? s.tf, n = (v: number) => v.toFixed(digits), prices = mayShowPrices(s);
  const levels = prices ? [s.entry !== undefined ? `entry area ${n(s.entry)}` : '', s.invalidation ? `wrong ${s.direction === 'long' ? 'below' : 'above'} ${n(s.invalidation)}` : '', s.target !== undefined ? `objective ${n(s.target)}` : ''].filter(Boolean).join(', ') : '';
  const head = (title: string) => `${name}, ${frame} chart (${s.direction}): ${title}`, rest = [
    s.grade && s.met !== undefined ? `Grade ${s.grade}: ${s.met} of ${s.of} checklist conditions met.` : '',
    levels ? `${levels[0].toUpperCase()}${levels.slice(1)}.` : '',
    `\nFound by the AI Watcher in Boobook. Chart information, not advice.\n${SITE}`,
  ].filter(Boolean).join('\n');
  const room = POST_MAX - postLength(`${head('')}\n${rest}`), title = s.title.replace(/\s+/g, ' ').trim();
  return `${head(title.length <= room ? title : `${title.slice(0, Math.max(0, room - 1)).replace(/\s+\S*$/, '')}…`)}\n${rest}`;
}
