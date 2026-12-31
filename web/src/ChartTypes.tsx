// The chart type menu: every way a chart can be drawn, in groups, each with a small picture of itself.
import { STYLES, isBrick } from '../../shared/charttypes';
import type { ChartStyle } from '../../shared/types';
import { setWorkspace, useStore } from './store';

const C = (x: number, a: number, b: number, w: number, z: number, hollow = false, s = 5) => <g key={x}><path d={`M${x} ${w}V${a}M${x} ${b}V${z}`} /><rect x={x - s / 2} y={a} width={s} height={b - a} fill={hollow ? 'none' : 'currentColor'} /></g>;
const PIC: Record<ChartStyle, React.ReactNode> = {
  candles: [C(6, 9, 16, 5, 19), C(14, 6, 13, 3, 16), C(22, 4, 10, 2, 14)],
  hollow: [C(6, 9, 16, 5, 19, true), C(14, 6, 13, 3, 16), C(22, 4, 10, 2, 14, true)],
  heikin: [C(5, 12, 18, 10, 19), C(11, 9, 15, 7, 17), C(17, 6, 12, 4, 13), C(23, 3, 9, 2, 10)],
  volume: [C(5, 9, 16, 5, 19, false, 3), C(13, 6, 13, 3, 16, false, 9), C(23, 4, 10, 2, 14, false, 5)],
  bars: <path d="M6 5V18M3 15H6M6 8H9M14 3V15M11 12H14M14 6H17M22 2V12M19 9H22M22 4H25" />,
  highlow: <><rect x="3" y="8" width="6" height="10" fill="currentColor" /><rect x="11" y="4" width="6" height="11" fill="currentColor" /><rect x="19" y="2" width="6" height="8" fill="currentColor" /></>,
  columns: <><rect x="4" y="11" width="4" height="8" fill="currentColor" /><rect x="10" y="7" width="4" height="12" fill="currentColor" /><rect x="16" y="9" width="4" height="10" fill="currentColor" /><rect x="22" y="3" width="4" height="16" fill="currentColor" /></>,
  line: <path d="M2 16L9 9L15 13L26 3" />,
  markers: <><path d="M3 16L10 9L16 13L25 4" />{[[3, 16], [10, 9], [16, 13], [25, 4]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.2" fill="currentColor" />)}</>,
  step: <path d="M2 16H8V10H14V13H20V4H26" />,
  area: <><path d="M2 14L9 8L15 11L26 3V19H2Z" fill="currentColor" fillOpacity="0.35" stroke="none" /><path d="M2 14L9 8L15 11L26 3" /></>,
  hlc: <><path d="M2 11L9 4L15 7L26 1V9L15 16L9 14L2 19Z" fill="currentColor" fillOpacity="0.3" stroke="none" /><path d="M2 11L9 4L15 7L26 1M2 15L9 9L15 12L26 5M2 19L9 14L15 16L26 9" /></>,
  baseline: <><path d="M2 10H26" strokeDasharray="3 2" /><path d="M2 16L8 10L14 4L19 10L26 15" /></>,
  renko: <><rect x="3" y="13" width="6" height="5" fill="currentColor" /><rect x="9" y="8" width="6" height="5" fill="currentColor" /><rect x="15" y="3" width="6" height="5" fill="currentColor" /><rect x="21" y="8" width="6" height="5" fill="none" /></>,
  linebreak: <><rect x="4" y="11" width="5" height="7" fill="currentColor" /><rect x="9" y="3" width="5" height="8" fill="currentColor" /><rect x="14" y="7" width="5" height="11" fill="none" /></>,
  kagi: <><path d="M4 18V6H10V13" /><path d="M10 13H16V3H22V12" strokeWidth="3" /></>,
  pnf: <><path d="M4 3L9 8M9 3L4 8M4 11L9 16M9 11L4 16" /><circle cx="19" cy="6" r="3" /><circle cx="19" cy="14" r="3" /></>,
  range: <path d="M6 8V18M3 16H6M6 9H9M14 4V14M11 12H14M14 5H17M22 4V14M19 6H22M22 13H25" />,
};
export const StylePic = ({ s }: { s: ChartStyle }) => <svg className="style-pic" viewBox="0 0 28 20" width="28" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">{PIC[s]}</svg>;
export const styleNow = (w: { chartStyle?: ChartStyle; heikin?: boolean }): ChartStyle => w.chartStyle ?? (w.heikin ? 'heikin' : 'candles');

const Pick = ({ label, tip, now, all, words, on }: { label: string; tip: string; now: number; all: number[]; words: (n: number) => string; on: (n: number) => void }) => (
  <div className="brick-pick" title={tip}><span>{label}</span>{all.map((n) => <button key={n} className={n === now ? 'on' : ''} aria-pressed={n === now} onClick={() => on(n)}>{words(n)}</button>)}</div>
);

export function ChartTypes({ close }: { close: () => void }) {
  const ws = useStore((s) => s.workspace), now = styleNow(ws), b = ws.brick ?? {};
  const put = (p: typeof b) => setWorkspace((w) => { w.brick = { ...w.brick, ...p }; });
  return (
    <div className="chart-types">
      {[...new Set(STYLES.map((s) => s.group))].map((g) => (
        <div key={g} role="group" aria-label={g}>
          <div className="ct-head">{g}</div>
          <div className="ct-grid">{STYLES.filter((s) => s.group === g).map((s) => (
            <button key={s.id} role="menuitemradio" aria-checked={now === s.id} className={now === s.id ? 'on' : ''} title={s.tip} onClick={() => { setWorkspace((w) => { w.chartStyle = s.id; w.heikin = s.id === 'heikin'; }); if (!isBrick(s.id)) close(); }}><StylePic s={s.id} />{s.name}</button>
          ))}</div>
        </div>
      ))}
      {isBrick(now) && <div className="ct-opts">
        {now !== 'linebreak' && <Pick label="Size" tip="Measured in average candles on this chart (ATR 14)" now={b.times ?? 1} all={[0.5, 1, 2, 3]} words={(n) => (n === 0.5 ? '½ candle' : n === 1 ? '1 candle' : `${n} candles`)} on={(times) => put({ times })} />}
        {now === 'linebreak' && <Pick label="Turns after" tip="How many blocks must be broken before the chart turns" now={b.lines ?? 3} all={[2, 3, 4, 5]} words={(n) => `${n} blocks`} on={(lines) => put({ lines })} />}
        {now === 'pnf' && <Pick label="Turns after" tip="How many boxes price must come back before a new column" now={b.turn ?? 3} all={[1, 2, 3, 5]} words={(n) => `${n} box${n > 1 ? 'es' : ''}`} on={(turn) => put({ turn })} />}
        <div className="ct-note">Built from finished candles. The dotted line shows the price now.</div>
      </div>}
    </div>
  );
}
