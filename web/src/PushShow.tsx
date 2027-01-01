// "Watch how Push works": the chart's own real candles played one at a time, with the normal size for that time of day drawn round each one and a plain sentence when something changes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { marketTz } from '../../shared/analytics';
import { PUSH, pushBase, pushRead, type PushRead } from '../../shared/engine/boobook';
import { TF_SECONDS } from '../../shared/timeframes';
import type { Candle, Tf } from '../../shared/types';
import { Plot, Waiting } from './analyticsKit';
import { fetchCandles } from './api';
import { useStore } from './store';

interface Film { symbol: string; tf: Tf; k: (Candle & PushRead)[]; say: { t: string; hold: number }[] }
const SHOW = 46;
const timeOf = (t: number, tz: string) => new Intl.DateTimeFormat('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(t * 1000).replace(':00', '');
/** The stretch to play: the latest one with buyers and sellers, bright bars and dark ones. */
function stretch(k: Film['k']): Film['k'] {
  let best = Math.max(0, k.length - SHOW), top = -1;
  for (let s = k.length - SHOW; s >= 0 && s > k.length - 500; s -= 6) { const w = k.slice(s, s + SHOW), n = (f: (x: PushRead) => boolean) => Math.min(6, w.filter(f).length), v = n((x) => x.big && x.push > 25) + n((x) => x.big && x.push < -25) + n((x) => !x.big && x.push > 0) + n((x) => !x.big && x.push < 0); if (v > top) { top = v; best = s; } }
  return k.slice(best, best + SHOW);
}
/** What to say at each candle. Most say nothing new, so each sentence stays up long enough to read. */
function words(k: Film['k'], tf: Tf, tz: string): Film['say'] {
  const normal = (c: Candle) => (TF_SECONDS[tf] < 86400 ? `normal for ${timeOf(c.time, tz)}` : 'normal lately'); let last = '', since = 99, side = 0, brights = 0;
  return k.map((c, i) => {
    let t = ''; since++;
    if (i === 0) t = 'These are real candles from your chart. Each one gets a bar underneath.';
    else if (i === 2) t = `The dashed box is the normal size of a candle ${TF_SECONDS[tf] < 86400 ? 'at that time of day' : 'lately'}.`;
    else if (i === 5) { side = Math.sign(c.push); t = side > 0 ? 'The bars are above the middle: buyers have been pushing.' : 'The bars are below the middle: sellers have been pushing.'; }
    else if (i > 5 && since >= 3) {
      const way = Math.sign(c.close - c.open), now = Math.abs(c.push) > 12 && way === Math.sign(c.push) ? way : side; // said on a candle that is going that way, so the words match the picture
      if (now !== side) t = now > 0 ? 'Buyers are pushing now, so the bars go above the middle.' : 'Sellers are pushing now, so the bars go below the middle.';
      else if (c.big && brights < 5) { brights++; t = `This candle is ${c.size.toFixed(1)} times the size that is ${normal(c)}, so its bar is bright.`; }
      else if (!c.big && c.size < 0.8 && last.includes('bright')) t = `Smaller than ${normal(c)}, so the bar is dark. Not much behind it.`;
      if (now !== side) side = now;
    }
    if (i === k.length - 1) t = 'Up or down: who is pushing. Tall: how hard. Bright: a big candle for that time.';
    if (t) { last = t; since = 0; } return { t: last, hold: t ? 3400 : 420 };
  });
}
export function PushShow({ onClose }: { onClose: () => void }) {
  const panel = useStore((s) => s.workspace.panels[s.active] ?? s.workspace.panels[0]), tz = useStore((s) => s.settings.timezone), colors = useStore((s) => s.settings.colors), symbol = panel.symbol, first = panel.tf;
  const [film, setFilm] = useState<Film | null | 'none'>(null), still = useMemo(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, []), [i, setI] = useState(0), [grow, setGrow] = useState(1), [going, setGoing] = useState(!still), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let off = false; void (async () => {
      for (const tf of [...new Set<Tf>([first, '15m', '1h', 'D'])]) {
        try {
          const day = TF_SECONDS[tf] >= 86400, bt = pushBase(tf), base = await fetchCandles(symbol, bt, { count: day ? 400 : 2500 }), c = bt === tf ? base : await fetchCandles(symbol, tf, { count: 600 }), done = c.slice(0, -1), read = pushRead(done, day ? [] : base, tf, marketTz(symbol)), by = new Map(done.map((x) => [x.time, x])), k = read.map((r) => ({ ...by.get(r.time)!, ...r }));
          if (off) return; if (k.length < SHOW) continue; const w = stretch(k); setFilm({ symbol, tf, k: w, say: words(w, tf, tz) }); return;
        } catch { /* this timeframe could not be read: try the next */ }
      }
      if (!off) setFilm('none');
    })(); return () => { off = true; };
  }, [symbol, first, tz]);
  const ready = film && film !== 'none' ? film : null, end = ready ? ready.k.length - 1 : 0;
  useEffect(() => {
    if (!ready || !going) return; let raf = 0; const t0 = performance.now(), hold = ready.say[i].hold, rise = Math.min(600, hold * 0.8);
    const step = (now: number) => { const p = Math.min(1, (now - t0) / rise); setGrow(1 - (1 - p) ** 3); if (now - t0 < hold) raf = requestAnimationFrame(step); else if (i < end) { setGrow(0); setI(i + 1); } else setGoing(false); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [ready, going, i, end]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }; window.addEventListener('keydown', key, true); box.current?.focus(); return () => window.removeEventListener('keydown', key, true); }, [onClose]);
  const go = (n: number) => { setGoing(false); setGrow(1); setI(Math.max(0, Math.min(end, n))); };
  return <div className="modal-back" onMouseDown={onClose}><div className="modal psh" role="dialog" aria-label="How Push works" tabIndex={-1} ref={box} onMouseDown={(e) => e.stopPropagation()}>
    <h2>How Push works <button onClick={onClose}>Close</button></h2>
    {film === 'none' ? <p className="psh-sub">There are not enough past candles for {symbol} yet. Put another market on the chart and open this again.</p> : !ready ? <Waiting rows={6} /> : <>
      <p className="psh-say" aria-live="polite">{ready.say[i].t}</p>
      <p className="psh-sub">{ready.symbol}, {({ D: 'daily', W: 'weekly', M: 'monthly' } as Record<string, string>)[ready.tf] ?? ready.tf}, {new Intl.DateTimeFormat('en-AU', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(ready.k[i].time * 1000)}{TF_SECONDS[ready.tf] < 86400 && `, ${timeOf(ready.k[i].time, tz)}`}</p>
      <Plot height={window.innerWidth < 760 ? 400 : 440} label={`Candles for ${ready.symbol} with the Push bars underneath`}>{(w) => {
        const k = ready.k, H = window.innerWidth < 760 ? 400 : 440, main = Math.round(H * 0.6), right = w - 62, s = right / k.length, hi = Math.max(...k.map((c) => c.high)), lo = Math.min(...k.map((c) => c.low)), y = (p: number) => 12 + ((hi - p) / (hi - lo || 1)) * (main - 24), mid = main + (H - main) / 2 + 4, tall = (H - main) / 2 - 12, now = k[i], c0 = (now.high + now.low) / 2;
        return <g><rect width={w} height={H} fill="#000" /><rect className="psh-now" x={i * s} width={s} y={0} height={H} /><line className="psh-rule" x1={0} x2={w} y1={main} y2={main} /><line className="psh-mid" x1={0} x2={right} y1={mid} y2={mid} />
          <text x={right + 6} y={mid - tall / 2 + 5}>Buyers</text><text x={right + 6} y={mid + tall / 2 + 5}>Sellers</text>
          {k.slice(0, i + 1).map((c, n) => { const g = n === i ? grow : 1, close = c.open + (c.close - c.open) * g, top = c.open + (c.high - c.open) * g, bot = c.open + (c.low - c.open) * g, x = (n + 0.5) * s, b = Math.max(2, s * 0.66), col = c.close >= c.open ? colors.up : colors.down, h = (Math.abs(c.push) / 100) * tall * g;
            return <g key={c.time}><line x1={x} x2={x} y1={y(top)} y2={y(bot)} stroke={col} strokeWidth={1.5} /><rect x={x - b / 2} width={b} y={y(Math.max(c.open, close))} height={Math.max(1, Math.abs(y(c.open) - y(close)))} fill={col} /><rect x={x - b / 2} width={b} y={c.push >= 0 ? mid - h : mid} height={Math.max(1, h)} fill={c.push >= 0 ? (c.big ? '#3ee08f' : '#1d6b46') : c.big ? '#ff6b81' : '#7d3441'} /></g>; })}
          {i >= 2 && <rect className="psh-box" x={(i + 0.5) * s - Math.max(8, s * 0.75)} width={Math.max(16, s * 1.5)} y={y(c0 + now.usual / 2)} height={Math.max(4, y(c0 - now.usual / 2) - y(c0 + now.usual / 2))} />}</g>; }}</Plot>
      <ul className="psh-key"><li><i style={{ background: '#3ee08f' }} /><i style={{ background: '#ff6b81' }} />Bright: {PUSH.big} times normal or more</li><li><i style={{ background: '#1d6b46' }} /><i style={{ background: '#7d3441' }} />Dark: normal or small</li><li><i style={{ border: '2px dashed var(--key)' }} />Normal size</li></ul>
      <div className="psh-btns"><button className="primary" onClick={() => { if (i >= end) { setI(0); setGrow(0); setGoing(true); } else setGoing(!going); }}>{i >= end ? 'Play again' : going ? 'Pause' : 'Play'}</button><button onClick={() => go(i - 1)} disabled={!i}>Back one</button><button onClick={() => go(i + 1)} disabled={i >= end}>Next one</button><input type="range" aria-label="Where in the animation" min={0} max={end} value={i} onChange={(e) => go(Number(e.target.value))} /></div>
    </>}
  </div></div>;
}
