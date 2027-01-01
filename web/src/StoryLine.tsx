import { useEffect, useState } from 'react';
import { storyOf, type Story } from '../../shared/story';
import { isShareSymbol, shareDigits } from '../../shared/sharelists';
import { closedOnly } from '../../shared/timeframes';
import type { Candle, Tf } from '../../shared/types';
import { fetchCandles } from './api';
import { useStore } from './store';

/** What a chart is saying, on one line under its title. */
export function StoryLine({ s }: { s: Story }) {
  return <div className="story" title={`${s.text}\n\nMeasured from finished candles: the trend, the nearest levels on this chart and the last turning point. It is a description, not a forecast. Switch it off in View.`}><b className={s.way}>{s.way === 'up' ? '▲' : s.way === 'down' ? '▼' : '◆'} {s.head}</b>{s.parts.map((p) => <span key={p}>{p}</span>)}</div>;
}
/** The same for a widget, which has no lines of its own to go by: it uses the market's earlier highs and lows. */
export function useStory(symbol: string, tf: Tf, given?: Candle[] | null): Story | null {
  const digits = useStore((s) => s.symbols.find((x) => x.name === symbol)?.digits ?? 2), tz = useStore((s) => s.settings.timezone), replay = useStore((s) => !!s.workspace.replay?.active), [own, setOwn] = useState<Candle[] | null>(null);
  useEffect(() => { setOwn(null); if (given !== undefined || !symbol || replay) return; let on = true; const load = () => fetchCandles(symbol, tf, { count: 300, quiet: true }).then((c) => { if (on) setOwn(c); }).catch(() => undefined); void load(); const t = window.setInterval(load, 60000); return () => { on = false; window.clearInterval(t); }; }, [symbol, tf, replay, given === undefined]);
  const c = given ?? own; if (!c?.length || replay) return null;
  return storyOf(closedOnly(c, tf, Date.now() / 1000), tf, c[c.length - 1].close, [], isShareSymbol(symbol) ? shareDigits(c[c.length - 1].close) : digits, tz);
}
