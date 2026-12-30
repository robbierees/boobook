// A small picture beside a market's name: a flag, two flags for a currency pair, a metal, oil, a coin, or a share's letters.
// All drawn here as simple shapes. shared/icons.ts decides which one a market gets.
import { memo, type ReactNode } from 'react';
import { iconFor } from '../../shared/icons';
import type { SymbolInfo } from '../../shared/types';
import { useStore } from './store';

const R = (x: number, y: number, w: number, h: number, fill: string) => <rect key={`${x},${y},${w},${h},${fill}`} x={x} y={y} width={w} height={h} fill={fill} />;
const rows = (...c: string[]) => c.map((f, i) => R(0, (24 / c.length) * i, 24, 24 / c.length + 0.1, f));
const cols = (...c: string[]) => c.map((f, i) => R((24 / c.length) * i, 0, 24 / c.length + 0.1, 24, f));
const dot = (x: number, y: number, r: number, fill: string) => <circle key={`${x},${y},${r},${fill}`} cx={x} cy={y} r={r} fill={fill} />;
const nordic = (bg: string, cross: string, inner?: string) => [R(0, 0, 24, 24, bg), R(7, 0, 5, 24, cross), R(0, 9.5, 24, 5, cross), ...(inner ? [R(8.4, 0, 2.2, 24, inner), R(0, 10.9, 24, 2.2, inner)] : [])];
const star = (x: number, y: number, r: number, fill: string) => <path key={`s${x},${y}`} fill={fill} d={`${Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.42 : r; return `${i ? 'L' : 'M'}${(x + q * Math.cos(a)).toFixed(2)} ${(y + q * Math.sin(a)).toFixed(2)}`; }).join('')}Z`} />;
const union = (w: number, h: number) => <g key="uj">{R(0, 0, w, h, '#1b2f7a')}<path d={`M0 0L${w} ${h}M${w} 0L0 ${h}`} stroke="#ffffff" strokeWidth={w * 0.2} /><path d={`M0 0L${w} ${h}M${w} 0L0 ${h}`} stroke="#d3202f" strokeWidth={w * 0.07} /><path d={`M${w / 2} 0V${h}M0 ${h / 2}H${w}`} stroke="#ffffff" strokeWidth={w * 0.32} /><path d={`M${w / 2} 0V${h}M0 ${h / 2}H${w}`} stroke="#d3202f" strokeWidth={w * 0.18} /></g>;

const FLAG: Record<string, () => ReactNode> = {
  US: () => [...rows('#d02a3a', '#ffffff', '#d02a3a', '#ffffff', '#d02a3a', '#ffffff', '#d02a3a'), R(0, 0, 13, 13.7, '#26408b'), star(4.4, 5, 2, '#ffffff'), star(9.4, 5, 2, '#ffffff'), star(6.9, 9.8, 2, '#ffffff')],
  EU: () => [R(0, 0, 24, 24, '#1f3fa8'), ...Array.from({ length: 12 }, (_, i) => dot(12 + 7 * Math.cos((i * Math.PI) / 6), 12 + 7 * Math.sin((i * Math.PI) / 6), 1.3, '#ffd23c'))],
  GB: () => union(24, 24),
  JP: () => [R(0, 0, 24, 24, '#ffffff'), dot(12, 12, 6, '#d3202f')],
  AU: () => [R(0, 0, 24, 24, '#1b2f7a'), <g key="j" transform="translate(1.5 2.5)">{union(11.5, 9)}</g>, star(7.5, 17.6, 3, '#ffffff'), star(17.6, 5.6, 1.9, '#ffffff'), star(14.8, 11.4, 1.6, '#ffffff'), star(20.4, 10.4, 1.7, '#ffffff'), star(17.6, 17.6, 2, '#ffffff')],
  NZ: () => [R(0, 0, 24, 24, '#1b2f7a'), <g key="j" transform="translate(1.5 2.5)">{union(11.5, 9)}</g>, star(17.6, 5.6, 2.1, '#e23546'), star(14.6, 11.6, 1.9, '#e23546'), star(20.4, 10.6, 1.9, '#e23546'), star(17.6, 17.8, 2.3, '#e23546')],
  CA: () => [R(0, 0, 24, 24, '#ffffff'), R(0, 0, 6, 24, '#d3202f'), R(18, 0, 6, 24, '#d3202f'), <path key="l" fill="#d3202f" d="M12 5.5l1.4 2.6 1.6-.7-.5 3.3 2.3-1.2-.6 2.6 1.1.9-3.6 2.2.2 1.5-1.5-.3V19h-.8v-2.6l-1.5.3.2-1.5-3.6-2.2 1.1-.9-.6-2.6 2.3 1.2-.5-3.3 1.6.7z" />],
  CH: () => [R(0, 0, 24, 24, '#d3202f'), R(10, 5.5, 4, 13, '#ffffff'), R(5.5, 10, 13, 4, '#ffffff')],
  SG: () => [...rows('#e23546', '#ffffff'), dot(8, 6.6, 3.8, '#ffffff'), dot(9.8, 6.6, 3.5, '#e23546'), dot(13, 5, 0.9, '#ffffff'), dot(15.4, 6.6, 0.9, '#ffffff'), dot(13, 8.4, 0.9, '#ffffff')],
  HK: () => [R(0, 0, 24, 24, '#d3202f'), ...[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="12" cy="7.6" rx="2.3" ry="3.9" fill="#ffffff" transform={`rotate(${a} 12 12)`} />)],
  CN: () => [R(0, 0, 24, 24, '#d3202f'), star(8.4, 10, 4.2, '#ffd23c'), star(15.4, 5.6, 1.5, '#ffd23c'), star(17.8, 9, 1.5, '#ffd23c'), star(17.6, 13, 1.5, '#ffd23c'), star(15, 16.2, 1.5, '#ffd23c')],
  NO: () => nordic('#d3202f', '#ffffff', '#1b2f7a'), SE: () => nordic('#1f5fa8', '#ffd23c'), DK: () => nordic('#d3202f', '#ffffff'), FI: () => nordic('#ffffff', '#1f3fa8'),
  MX: () => [...cols('#12744b', '#ffffff', '#d3202f'), dot(12, 12, 2.6, '#8a5a2b')],
  ZA: () => [...rows('#d9372c', '#1b2f7a'), <path key="w" d="M0 0L12 12L0 24M12 12H24" stroke="#ffffff" strokeWidth="8.5" fill="none" />, <path key="g" d="M0 0L12 12L0 24M12 12H24" stroke="#12744b" strokeWidth="5" fill="none" />, <path key="k" d="M0 5.5L6.5 12L0 18.5Z" fill="#000000" stroke="#ffc53c" strokeWidth="1.4" />],
  TR: () => [R(0, 0, 24, 24, '#d3202f'), dot(9.6, 12, 5.2, '#ffffff'), dot(11.2, 12, 4.2, '#d3202f'), star(16.2, 12, 2.6, '#ffffff')],
  PL: () => rows('#ffffff', '#d3202f'), HU: () => rows('#cd2a3e', '#ffffff', '#3d7a4e'), CZ: () => [...rows('#ffffff', '#d3202f'), <path key="t" d="M0 0L12 12L0 24Z" fill="#1b3f7a" />],
  TH: () => [R(0, 0, 24, 24, '#ffffff'), R(0, 0, 24, 4, '#c8283c'), R(0, 20, 24, 4, '#c8283c'), R(0, 8, 24, 8, '#2b2f63')],
  IL: () => [R(0, 0, 24, 24, '#ffffff'), R(0, 3.4, 24, 3, '#1f4fb8'), R(0, 17.6, 24, 3, '#1f4fb8'), <path key="d" d="M12 8.2L15.3 14H8.7ZM12 15.8L8.7 10H15.3Z" fill="none" stroke="#1f4fb8" strokeWidth="1.1" />],
  DE: () => rows('#111111', '#d3202f', '#ffce2e'), FR: () => cols('#1f3f98', '#ffffff', '#e0333f'), IT: () => cols('#12814b', '#ffffff', '#cd2a3e'), NL: () => rows('#b5273a', '#ffffff', '#26468b'),
  BE: () => cols('#111111', '#ffd93c', '#e0333f'), IE: () => cols('#169b62', '#ffffff', '#ff883e'), AT: () => rows('#d3202f', '#ffffff', '#d3202f'),
  ES: () => [R(0, 0, 24, 24, '#c0202b'), R(0, 6, 24, 12, '#ffc53c'), dot(8, 12, 2.4, '#c0202b')],
  PT: () => [R(0, 0, 24, 24, '#d3202f'), R(0, 0, 9.6, 24, '#12744b'), dot(9.6, 12, 4, '#ffd23c'), dot(9.6, 12, 2.2, '#d3202f')],
  IN: () => [...rows('#ff9a3c', '#ffffff', '#138a3c'), <circle key="c" cx="12" cy="12" r="2.8" fill="none" stroke="#1b2f8a" strokeWidth="1.2" />],
  BR: () => [R(0, 0, 24, 24, '#159a45'), <path key="r" d="M12 4L22 12L12 20L2 12Z" fill="#ffdc2e" />, dot(12, 12, 4, '#1f3f98')],
  KR: () => [R(0, 0, 24, 24, '#ffffff'), <path key="u" d="M7 12a5 5 0 0 1 10 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 0-5 0Z" fill="#cd2a3e" />, <path key="d" d="M17 12a5 5 0 0 1-10 0a2.5 2.5 0 0 1 5 0a2.5 2.5 0 0 0 5 0Z" fill="#1f4f98" />, ...[45, 135, 225, 315].map((a) => <path key={a} d="M9.8 3.2h4.4" stroke="#111111" strokeWidth="1.8" transform={`rotate(${a} 12 12)`} />)],
  TW: () => [R(0, 0, 24, 24, '#e0202f'), R(0, 0, 12.5, 12.5, '#1b2f8a'), dot(6.8, 7, 3, '#ffffff')],
};
const TONE = { gold: ['#f2c14e', '#a87410'], silver: ['#d5dbe3', '#7d8794'], white: ['#eceae4', '#8f8b80'], copper: ['#e2905a', '#8c4a22'], grey: ['#b9c0ca', '#626b78'] } as const;
const word = (t: string, fill: string, size = t.length > 2 ? 8.5 : t.length > 1 ? 10.5 : 15) => <text key="t" x="12" y="12.4" textAnchor="middle" dominantBaseline="central" fontFamily="Inter, Boobook Sans, system-ui, sans-serif" fontWeight="800" fontSize={size} fill={fill}>{t}</text>;
const Svg = ({ cls, children }: { cls: string; children: ReactNode }) => <svg viewBox="0 0 24 24" className={cls}>{children}</svg>;

const about = new WeakMap<SymbolInfo[], Map<string, string>>(); // the descriptions, looked up once per market list
function descriptionsOf(symbols: SymbolInfo[]) { let m = about.get(symbols); if (!m) { m = new Map(symbols.map((s) => [s.name, s.description ?? ''])); about.set(symbols, m); } return m; }

export const MarketIcon = memo(function MarketIcon({ name }: { name: string }) {
  const description = useStore((s) => descriptionsOf(s.symbols).get(name) ?? ''), x = iconFor(name, description);
  const round = (c: ReactNode) => <Svg cls="mi-a">{c}</Svg>;
  const pic = x.kind === 'flag' ? round(FLAG[x.a]?.())
    : x.kind === 'pair' ? <><Svg cls="mi-a mi-1">{FLAG[x.a]?.()}</Svg><Svg cls="mi-a mi-2">{FLAG[x.b]?.()}</Svg></>
      : x.kind === 'metal' ? round([dot(12, 12, 12, TONE[x.tone][1]), dot(12, 12, 10, TONE[x.tone][0]), word(x.text, '#111111')])
        : x.kind === 'oil' ? round([R(0, 0, 24, 24, '#33415c'), <path key="d" d="M12 4.5c3 4 5 6.6 5 9.4a5 5 0 0 1-10 0c0-2.8 2-5.400 5-9.400Z" fill="#ffffff" />])
          : x.kind === 'gas' ? round([R(0, 0, 24, 24, '#1f4f98'), <path key="f" d="M12.600 4c.6 3 4.900 5 4.900 9.600a5.500 5.500 0 0 1-11 0c0-2.200 1.200-3.600 2.200-4.800c.4 1.300 1 1.900 1.700 2.200c-.2-2.600.5-5.200 2.200-7Z" fill="#ffb03c" />])
            : x.kind === 'crop' ? round([R(0, 0, 24, 24, '#2c6b34'), <path key="l" d="M6 17C5 9 10 6 18.500 5.500C18.500 14 14 18.500 7.800 16.600L6.400 19" fill="#c8f08a" />])
              : x.kind === 'coin' ? round([R(0, 0, 24, 24, `hsl(${x.hue} 70% 36%)`), word(x.text, '#ffffff')])
                : <><Svg cls="mi-a mi-sq">{R(0, 0, 24, 24, `hsl(${x.hue} 55% 34%)`)}{x.a ? <g key="w" transform="translate(-1 -3.4)">{word(x.text, '#ffffff', 11.5)}</g> : word(x.text, '#ffffff', 12)}</Svg>{x.a && <Svg cls="mi-a mi-3">{FLAG[x.a]?.()}</Svg>}</>;
  return <span className="mi" aria-hidden="true">{pic}</span>;
});
