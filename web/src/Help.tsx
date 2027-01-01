// Three small helpers: the position size calculator, the keyboard shortcut sheet and the quick tour.
import { useMemo, useState } from 'react';
import { positionSize, type SizeOut } from '../../shared/sizing';
import { isShareSymbol } from '../../shared/sharelists';
import { useStore } from './store';
import { useMoney } from './money';

function Box({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="modal-back" onClick={onClose}>
      <div className={`modal${wide ? ' modal-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2>{title}</h2><button onClick={onClose}>Close</button></div>
        {children}
      </div>
    </div>
  );
}
const money = (n: number) => n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function SizeModal({ onClose }: { onClose: () => void }) {
  const symbol = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol) || '';
  const price = useStore((s) => s.prices[symbol]);
  const balance = useStore((s) => s.botTrades?.balance);
  const risk0 = useStore((s) => s.riskPct);
  const share = isShareSymbol(symbol);
  const [f, setF] = useState({ account: balance !== undefined ? String(Math.round(balance)) : '', risk: String(risk0 || 1), entry: price !== undefined ? String(price) : '', stop: '', target: '', vpp: '', step: '' });
  const m = useMoney(share ? '' : symbol), vpp0 = m.rate ?? 1, step0 = share ? 1 : m.step ?? 0.1; // used until something else is typed
  const num = (x: string) => (x.trim() === '' ? NaN : Number(x));
  const res = useMemo((): { out?: SizeOut; why?: string } => {
    if (!f.entry || !f.stop) return { why: 'Type the entry and the stop to see the size.' };
    try { return { out: positionSize({ account: num(f.account), riskPct: num(f.risk), entry: num(f.entry), stop: num(f.stop), target: f.target ? num(f.target) : undefined, valuePerPoint: f.vpp ? num(f.vpp) : vpp0, step: f.step ? num(f.step) : step0 }) }; }
    catch (e) { return { why: (e as Error).message }; }
  }, [f, vpp0, step0]);
  const field = (k: keyof typeof f, label: string, title?: string, hint?: string) => <label className="setting" title={title}>{label}<input inputMode="decimal" value={f[k]} placeholder={hint} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  const o = res.out;
  return (
    <Box title="Position size" onClose={onClose}>
      <div className="note">How many to buy or sell so that hitting your stop loses only what you chose to risk. Nothing is ordered from here. {symbol ? `Filled in from ${symbol.replace(/^\$/, '')}.` : ''}</div>
      <div className="card">
        {field('account', 'Account size')}
        {field('risk', 'Risk on this trade (% of the account)')}
        {field('entry', 'Entry price')}
        {field('stop', 'Stop price')}
        {field('target', 'Target price (optional)')}
        <label className="setting" title="Whole shares, or the smallest lot step your broker allows">Smallest size step<select value={f.step} onChange={(e) => setF({ ...f, step: e.target.value })}><option value="">{step0} (this market)</option><option value="1">1 (whole shares or units)</option><option value="0.1">0.1</option><option value="0.01">0.01</option></select></label>
        {!share && field('vpp', `Money per unit when price moves 1.0${m.to ? ` (${m.to})` : ''}`, m.rate !== undefined ? 'Left empty, it is worked out from the live exchange rate to your account\'s currency.' : 'Leave empty for 1. Your broker\'s contract details give this for each market.', String(Number(vpp0.toPrecision(5))))}
      </div>
      <div className="card size-out">
        {res.why && <div className="note">{res.why}</div>}
        {o && (<>
          <div className="row"><span>{o.side === 'buy' ? 'Buy' : 'Sell'}</span><b className="mono" style={{ fontSize: 26 }}>{o.units.toLocaleString('en-AU')}</b></div>
          <div className="row"><span>Money you chose to risk</span><b className="mono">{money(o.riskMoney)}</b></div>
          <div className="row"><span>Loss if the stop is hit</span><b className="mono">{money(o.actualRisk)} ({o.actualRiskPct.toFixed(2)}%)</b></div>
          <div className="row"><span>Loss for each unit</span><b className="mono">{money(o.lossPerUnit)}</b></div>
          <div className="row"><span>Size of the position</span><b className="mono">{money(o.positionValue)} ({o.pctOfAccount.toFixed(0)}% of the account)</b></div>
          {o.reward !== undefined && <div className="row"><span>Gain if the target is hit</span><b className="mono">{money(o.reward)} ({o.rr!.toFixed(2)} times the risk)</b></div>}
          {o.note && <div className="note">{o.note}</div>}
        </>)}
      </div>
      <div className="note">Costs, slippage and gaps are not counted: a market can open past your stop. The Buy and Sell tools on the chart size a broker trade for you from the same risk setting. Information only, not advice.</div>
    </Box>
  );
}

export function ShortcutsModal({ onClose, tools }: { onClose: () => void; tools: { label: string; tip: string; key: string }[] }) {
  const rows: [string, string][] = [
    ['/', 'Jump to the market search'], ['1 to 7', 'Timeframe: 1m, 5m, 15m, 1h, 4h, D, W'],
    ...tools.map((t): [string, string] => [t.key.toUpperCase(), t.tip]),
    ['D', 'Every drawing tool'], ['E', 'Eraser'], ['Enter', 'Finish a path or polyline'], ['Delete', 'Remove the selected drawing'], ['Ctrl + Z', 'Undo'], ['Ctrl + Y', 'Redo'], ['Esc', 'Close a window, or put the drawing tool down'],
    ['Right-click', 'On a chart, a market or a line: alerts and more'], ['Double-click a chart header', 'Make that chart full size'], ['?', 'Show this sheet'],
  ];
  return (
    <Box title="Keyboard shortcuts" onClose={onClose}>
      <table className="keys"><tbody>{rows.map(([k, what]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{what}</td></tr>)}</tbody></table>
      <div className="note">Shortcuts work when you are not typing in a box.</div>
    </Box>
  );
}

const STEPS: [string, string][] = [
  ['Welcome to Boobook', 'A two-minute look at where things are. You can open this again any time from Tools, Quick tour.'],
  ['Find a market', 'Type in the search box at the top left, or press /. A company name or $ and a ticker ($BHP.AX, $AAPL) opens a share. The star keeps a market in your list.'],
  ['Charts and timeframes', 'Pick a timeframe along the top, from 1 minute to monthly, and choose 1, 2 or 4 charts. View switches between candles, bars, a line and a log price scale. Drag a chart header to swap charts; double-click it to make one full size.'],
  ['Draw and plan', 'The drawing tools (down the left, or along the bottom on a phone) draw lines, boxes and fibs. All tools opens the full set of 85; the star puts your favourites on the bar. To trade, right-click the chart (press and hold on a phone) and choose Buy or Sell at that price, or now. Drag any line to change it: the size and target follow. Alerts and notes are in the same menu. The Alerts tab also sets alerts on a per cent move or on any indicator.'],
  ['The side panel', 'Panel (on the right, or the Panel button on a phone) holds the AI, your market lists, the scan of your favourites, news and alerts. Ask the AI in plain words, or press Analyse.'],
  ['Your AI, your rules', 'The AI in Boobook is yours, not ours. You connect it with your own account, and it does what you tell it. Your checklist starts empty on purpose: nothing is graded and the AI watcher does not run until you tick your own conditions under Settings, Set-up checklist. You can also write your own rules in plain words in Playbook, and change or switch off any of it whenever you like. A grade only counts your ticks. It is not advice.'],
  ['Tools', 'Tools holds the screener, holdings, position size, compare, account growth, journal (it writes your trades in by itself), back-tester and the set-up check with backup.'],
  ['Make it yours', 'Settings changes colours, the timezone, phone notifications and what the AI may do. Workspaces along the top save whole screen layouts. That is the tour.'],
];
export function TourModal({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0), last = i === STEPS.length - 1;
  return (
    <Box title={STEPS[i][0]} onClose={onClose}>
      <div className="tour-text">{STEPS[i][1]}</div>
      <div className="row">
        <span className="mono">{i + 1} of {STEPS.length}</span><span className="spacer" />
        {i > 0 && <button onClick={() => setI(i - 1)}>Back</button>}
        <button className="primary" onClick={() => (last ? onClose() : setI(i + 1))}>{last ? 'Start using Boobook' : 'Next'}</button>
      </div>
    </Box>
  );
}
