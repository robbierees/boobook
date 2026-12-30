// Past losses first: what trades like this one did before, shown on the plan card and the order ticket. It warns, it never blocks.
import { trendSide, type PastLosses } from '../../shared/pastlosses';
import { formatTime } from '../../shared/sessions';
import { useLive } from './analyticsKit';
import { setSettings, useStore } from './store';

const SIDE = { with: 'with the daily trend', against: 'against the daily trend', flat: 'no clear daily trend' };
export function PastLossesPart({ symbol, side, small }: { symbol: string; side: 'long' | 'short'; small?: boolean }) {
  const from = useStore((s) => s.settings.lossesFrom || 0), d = useLive<PastLosses>(`/api/losses?symbol=${encodeURIComponent(symbol)}&side=${side}&from=${from}`, 120), tz = useStore((s) => s.settings.timezone);
  if (!d || d.error || (!d.trades && !d.paper && !from)) return null;
  if (small) return d.warnings.length ? <div className="warnline">{d.warnings[0]}</div> : null;
  return <div className="pl">
    {d.warnings.map((w) => <div key={w} className="warnline">{w}</div>)}
    <details><summary>{d.losses.length ? 'Your past losses like this' : 'How trades like this went'}</summary>
      {d.groups.map((g) => <div key={g.key}>{g.text}.</div>)}
      {d.paper && <div>{d.paper.text}.</div>}
      {d.losses.length > 0 && <ul>{d.losses.map((t, i) => { const s = trendSide(t.side, t.trendD); return <li key={i}><b>{t.symbol} {t.side === 'long' ? 'buy' : 'sell'}</b>{t.pct !== undefined && <b className="neg"> {t.pct.toFixed(2)}%</b>} · {formatTime(t.at, tz).slice(0, 10)}{s && ` · ${SIDE[s]}`}</li>; })}</ul>}
      <div className="pl-row"><button title="Counts only trades opened from now on. Nothing is deleted" onClick={() => setSettings((s) => { s.lossesFrom = Math.floor(Date.now() / 1000); })}>Start fresh from now</button>{from > 0 && <button onClick={() => setSettings((s) => { s.lossesFrom = 0; })}>Count older trades too</button>}</div>
      <div>{d.trades || 'No'} finished {d.trades === 1 ? 'trade' : 'trades'} on this account{from > 0 && ` since your fresh start on ${formatTime(from, tz).slice(0, 10)}`}{d.trades > 0 && d.trades < 30 ? ', which is still a small number' : ''}. It counts what happened. It does not say what this trade will do.</div>
    </details>
  </div>;
}
