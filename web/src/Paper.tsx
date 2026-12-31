// The paper-trade record: every set-up the checklist graded A or B, written down as if taken and scored by code.
// Nothing here is a real order. On a workspace about one kind of market it shows that kind only.
import { deskMarket } from '../../shared/desktemplates';
import type { PaperGroup, PaperTrade } from '../../shared/paper';
import { formatTime } from '../../shared/sessions';
import { setSymbol, useStore } from './store';
import { usePoll, Wait, type WidgetProps } from './Widgets';

interface View { rules: { stopAtr: number; targetR: number; expireBars: number; breakeven: number; small: number }; section: string; since: number; open: number; closed: number; groups: PaperGroup[]; recent: PaperTrade[]; waiting: PaperTrade[]; note?: string }

const pct = (g: PaperGroup) => (g.rate === null ? '·' : `${Math.round(g.rate * 100)}%`);

export function PaperWidget({ face }: WidgetProps) {
  const kind = useStore((s) => { const w = s.workspace; return deskMarket(w?.desk ? (w.desks || []).find((x) => x.id === w.desk) : null); });
  const tz = useStore((s) => s.settings.timezone), risk = useStore((s) => s.riskPct) || 1, signed = (n: number) => `${n >= 0 ? '+' : ''}${(n * risk).toFixed(2)}%`; // of the balance, at the risk you normally take
  const { d, failed } = usePoll<View>(`/api/paper${kind ? `?section=${encodeURIComponent(kind)}` : ''}`, 60);
  if (!d?.groups) return <Wait failed={failed} what="the paper record" />;
  if (d.note) return <div className="wg-note">{d.note}</div>;
  const all = d.groups[0], be = Math.round(d.rules.breakeven * 100);
  const head = (
    <div className="wg-row"><b>{kind ? `${kind}: ` : ''}{d.closed} closed</b><span>{d.open} still open</span><span className="spacer" />
      {all.n > 0 && <span className="mono" title={`Average result of every closed set-up, as a per cent of your balance if each one risked ${risk}%. ${pct(all)} of the decided ones reached target; ${be}% is break-even.`}>{pct(all)} won · {signed(all.avgR)}</span>}
    </div>);
  if (face === 'small') return <div className="wg">{head}{!d.closed && <div className="wg-note">Nothing has closed yet.</div>}</div>;
  return (
    <div className="wg wg-cq">
      {head}
      {!d.closed && <div className="wg-note">{d.open ? `${d.open} set-ups are written down and being followed. ` : 'Set-ups are written down as the scan grades them A or B. '}Results appear here as each one reaches its target, its stop, or runs out of time.</div>}
      {d.closed > 0 && (
        <>
          <div className="wg-pap wg-pap-head"><span>Kind of set-up</span><span>Closed</span><span>Target</span><span>Stop</span><span>Timed out</span><span>Won</span><span>Average</span></div>
          {d.groups.map((g) => (
            <div key={g.key} className="wg-pap" title={g.n < d.rules.small ? `Only ${g.n} closed: too few to rely on (under ${d.rules.small}).` : `${g.n} closed set-ups.`}>
              <span>{g.label}{g.n < d.rules.small && <b className="wg-tag">small sample</b>}</span>
              <span className="mono">{g.n}</span><span className="mono">{g.win}</span><span className="mono">{g.loss}</span><span className="mono">{g.expired}</span>
              <span className="mono">{pct(g)}</span><span className={`mono ${g.avgR > 0 ? 'up' : g.avgR < 0 ? 'down' : ''}`}>{signed(g.avgR)}</span>
            </div>))}
        </>)}
      {face === 'large' && d.recent.length > 0 && (
        <>
          <div className="wg-row"><b>Latest results</b></div>
          {d.recent.slice(0, 12).map((t) => (
            <div key={t.id} className="wg-row">
              <button className="wg-link" title={`Open ${t.symbol} on the chart`} onClick={() => setSymbol(t.symbol)}>{t.symbol}</button>
              <span className={t.direction === 'long' ? 'up' : 'down'}>{t.direction === 'long' ? '▲ buy' : '▼ sell'}</span><span className="mono">grade {t.grade}</span>
              <span className="spacer" /><span>{t.status === 'win' ? 'reached target' : t.status === 'loss' ? 'hit the stop' : 'ran out of time'}</span>
              <span className={`mono ${(t.r ?? 0) > 0 ? 'up' : (t.r ?? 0) < 0 ? 'down' : ''}`}>{signed(t.r ?? 0)}</span><span className="mono">{t.closedAt ? formatTime(t.closedAt, tz).slice(0, 10) : ''}</span>
            </div>))}
        </>)}
      <div className="wg-foot">
        Results are per cent of your balance if each one risked {risk}%, the risk set in your size helper. Practice only: no order is ever sent. Each set-up is entered at the 15-minute close, with the stop {d.rules.stopAtr} × the 1-hour average range away and the target {d.rules.targetR} × that risk.
        A candle touching both counts as the stop. Winning {be}% of the decided ones is break-even. The AI is given this record before each look. It shows what has happened, not what will.
      </div>
    </div>
  );
}
