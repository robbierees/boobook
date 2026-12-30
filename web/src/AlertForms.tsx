// The two alert forms that the server checks for you: a per cent move, and a rule on any indicator in the list.
import { useEffect, useMemo, useState } from 'react';
import { COND_LABEL, COND_VALUE, indChoices, moveHit, moveText, type IndChoices, type IndicatorCond, type IndOp, type IndPart, type MoveRule } from '../../shared/alerts';
import { cleanParams } from '../../shared/indicators/api';
import { TFS, type Alert, type Candle, type Tf } from '../../shared/types';
import { sharedCandles } from './ChartPane';
import { PLUGINS } from './plugins';
import { getState, setAlerts, toast, useStore } from './store';

const add = (a: Omit<Alert, 'id' | 'active'>, said: string) => { setAlerts([...getState().alerts, { ...a, id: `a-${Date.now().toString(36)}`, active: true }]); toast(said); };

export function MoveAlert({ symbol, share }: { symbol: string; share: boolean }) {
  const [pct, setPct] = useState('1'), [mins, setMins] = useState(0), [dir, setDir] = useState<MoveRule['dir']>('either');
  const now = useStore((s) => s.prices[symbol]), close = useStore((s) => s.prevClose[symbol]), today = now !== undefined && close ? ((now - close) / close) * 100 : undefined;
  const rule: MoveRule = { pct: Number(pct), mins: share ? 0 : mins, dir };
  return (
    <div className="card">
      <b>Per cent move on {symbol}</b>
      <label className="setting">Moves by (%)<input type="number" min="0.05" step="0.1" value={pct} onChange={(e) => setPct(e.target.value)} /></label>
      <label className="setting">Which way<select value={dir} onChange={(e) => setDir(e.target.value as MoveRule['dir'])}><option value="either">Up or down</option><option value="up">Up</option><option value="down">Down</option></select></label>
      <label className="setting">Over<select value={share ? 0 : mins} disabled={share} onChange={(e) => setMins(Number(e.target.value))}><option value={0}>The day (since the last daily close)</option><option value={15}>15 minutes</option><option value={60}>1 hour</option><option value={240}>4 hours</option></select></label>
      {today !== undefined && <div className="note">Today so far: <b>{today >= 0 ? '+' : ''}{today.toFixed(2)}%</b> since the last daily close ({close}).</div>}
      <button onClick={() => {
        if (!(rule.pct >= 0.01 && rule.pct <= 100)) { toast('Type a per cent between 0.01 and 100'); return; }
        if (!rule.mins && today !== undefined && moveHit(rule, today)) { toast(`${symbol} has already moved ${today >= 0 ? '+' : ''}${today.toFixed(2)}% today, so this would go off straight away. Pick a bigger move or the other direction.`); return; }
        add({ symbol, kind: 'move', move: rule }, `Alert added: ${symbol} ${moveText(rule)}`); }}>Add move alert</button>
    </div>
  );
}

const QUICK = '';
const OPS: Record<IndPart, [IndOp, string][]> = {
  line: [['price_above', 'Price closes above it'], ['price_below', 'Price closes below it'], ['above', 'It rises above a number'], ['below', 'It falls below a number'], ['over', 'It crosses above another line'], ['under', 'It crosses below another line']],
  level: [['price_above', 'Price closes above it'], ['price_below', 'Price closes below it']],
  zone: [['enter', 'Price closes inside it'], ['new', 'A new one appears']],
  signal: [['new', 'A new one appears']],
};

export function IndicatorAlert({ symbol, share, tfNow }: { symbol: string; share: boolean; tfNow: Tf }) {
  const mine = useStore((s) => s.workspace.indicators);
  const session = useStore((s) => s.settings);
  const [src, setSrc] = useState(QUICK); // empty = the quick list; "on:<id>" = one on my chart with my settings; otherwise an indicator with its usual settings
  const [tf, setTf] = useState<Tf | ''>('');
  const at: Tf = share ? (tf === 'W' || (!tf && tfNow === 'W') ? 'W' : 'D') : tf || tfNow;
  const [cond, setCond] = useState<IndicatorCond>('ema_cross_up'), [val, setVal] = useState('');
  const [got, setGot] = useState<IndChoices | null | string>(null);
  const [pick, setPick] = useState(''), [op, setOp] = useState<IndOp>('price_above'), [other, setOther] = useState('');
  const inst = src.startsWith('on:') ? mine.find((i) => i.id === src.slice(3)) : undefined, plugin = PLUGINS[inst ? inst.plugin : src];
  const params = useMemo(() => (plugin ? cleanParams(plugin, inst?.params) : {}), [plugin, inst]);
  const onChart = mine.filter((i) => PLUGINS[i.plugin]), rest = Object.values(PLUGINS).sort((a, b) => a.name.localeCompare(b.name));

  useEffect(() => { // work the indicator out once, to list what it draws and what each line says now
    setGot(null); setPick('');
    if (!plugin) return;
    let live = true;
    (async () => {
      const candles = await sharedCandles(symbol, at, 600), others = new Map<Tf, Candle[]>();
      for (const t of plugin.needs?.(params, at) || []) others.set(t, await sharedCandles(symbol, t, plugin.needsCount || (t === 'D' || t === 'W' ? 400 : 1500)));
      const c = indChoices(plugin.compute({ symbol, tf: at, candles, params, other: (t) => others.get(t) || [], session: { tz: session.sessionTimezone, open: session.sessionOpen, close: session.sessionClose } }), candles[candles.length - 1]?.time);
      if (!live) return;
      setGot(c);
      const first = c.lines[0] ? `line|${c.lines[0].name}` : c.levels[0] ? `level|${c.levels[0].name}` : c.zones.length ? 'zone|' : c.signals.length ? 'signal|' : '';
      setPick(first); setOp(first ? (c.lines[0] && !c.lines[0].onPrice ? 'above' : OPS[first.split('|')[0] as IndPart][0][0]) : 'new');
    })().catch((e) => { if (live) setGot(String((e as Error).message || e)); });
    return () => { live = false; };
  }, [plugin, params, symbol, at]);

  const cut = pick.indexOf('|'), part = (cut > 0 ? pick.slice(0, cut) : 'line') as IndPart, key = cut > 0 ? pick.slice(cut + 1) : '';
  const data = got && typeof got === 'object' ? got : null, line = part === 'line' ? data?.lines.find((l) => l.name === key) : undefined;
  const ops = OPS[part].filter(([o]) => (o === 'price_above' || o === 'price_below' ? part !== 'line' || line?.onPrice : o === 'over' || o === 'under' ? (data?.lines.length || 0) > 1 : true));
  const needsNumber = op === 'above' || op === 'below', needsOther = op === 'over' || op === 'under';
  const others = (data?.lines || []).filter((l) => l.name !== key);
  const show = (n: number | undefined) => (n === undefined || !Number.isFinite(n) ? '' : ` (now ${Number(n.toPrecision(6))})`);

  const save = () => {
    const base = { symbol, kind: 'indicator' as const, tf: at };
    if (!plugin) {
      const need = COND_VALUE[cond] !== undefined, v = val ? Number(val) : COND_VALUE[cond];
      if (need && !Number.isFinite(v)) { toast('Type a number first'); return; }
      if (cond.startsWith('rsi') && !(v! > 0 && v! < 100)) { toast('RSI only runs from 0 to 100'); return; }
      if (cond.includes('ema') && need && !(v! >= 2 && v! <= 500)) { toast('The EMA length must be between 2 and 500'); return; }
      add({ ...base, cond, value: need ? v : undefined }, 'Indicator alert added. It is checked each time a candle closes.'); return;
    }
    if (needsNumber && (val === '' || !Number.isFinite(Number(val)))) { toast('Type the number first'); return; }
    add({ ...base, ind: { plugin: plugin.id, name: plugin.name, params, part, key, op, ...(needsNumber ? { value: Number(val) } : {}), ...(needsOther ? { other: other || others[0]?.name } : {}) } }, 'Indicator alert added. It is checked each time a candle closes.');
  };

  return (
    <div className="card">
      <b>Indicator alert on {symbol}</b>
      <label className="setting">Indicator<select value={src} onChange={(e) => { setSrc(e.target.value); setVal(''); }}>
        <option value={QUICK}>Quick list: EMA, RSI, MACD</option>
        {onChart.length > 0 && <optgroup label="On your chart, with your settings">{onChart.map((i) => <option key={i.id} value={`on:${i.id}`}>{PLUGINS[i.plugin].name}</option>)}</optgroup>}
        <optgroup label="Every indicator, usual settings">{rest.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
      </select></label>
      <label className="setting">On timeframe<select value={at} onChange={(e) => setTf(e.target.value as Tf)}>{(share ? (['D', 'W'] as Tf[]) : TFS).map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
      {!plugin && <label className="setting">When<select value={cond} onChange={(e) => { setCond(e.target.value as IndicatorCond); setVal(''); }}>{(Object.keys(COND_LABEL) as IndicatorCond[]).map((k) => <option key={k} value={k}>{COND_LABEL[k]}{COND_VALUE[k] !== undefined ? ' …' : ''}</option>)}</select></label>}
      {!plugin && COND_VALUE[cond] !== undefined && <label className="setting">{cond.startsWith('rsi') ? 'RSI level' : 'EMA length'}<input type="number" placeholder={String(COND_VALUE[cond])} value={val} onChange={(e) => setVal(e.target.value)} /></label>}
      {plugin && got === null && <div className="note">Working out what it draws…</div>}
      {plugin && typeof got === 'string' && <div className="err">{got}</div>}
      {plugin && data && !pick && <div className="note">This indicator has nothing on this chart that an alert can be set on right now. For a trend line, draw your own line over it and use “Alert on touch”.</div>}
      {plugin && data && pick && (<>
        <label className="setting">Which part<select value={pick} onChange={(e) => { setPick(e.target.value); const p = e.target.value.split('|')[0] as IndPart, l = data.lines.find((x) => `line|${x.name}` === e.target.value); setOp(p === 'line' && !l?.onPrice ? 'above' : OPS[p][0][0]); }}>
          {data.lines.map((l) => <option key={`l${l.name}`} value={`line|${l.name}`}>{l.title}{show(l.last)}</option>)}
          {data.levels.map((l) => <option key={`v${l.name}`} value={`level|${l.name}`}>{l.name}{show(l.price)}</option>)}
          {data.zones.length > 0 && <option value="zone|">Any of its zones</option>}
          {data.zones.length > 1 && data.zones.map((z) => <option key={`z${z}`} value={`zone|${z}`}>Zone: {z}</option>)}
          {data.signals.length > 0 && <option value="signal|">Any of its signals</option>}
          {data.signals.length > 1 && data.signals.map((z) => <option key={`s${z}`} value={`signal|${z}`}>Signal: {z}</option>)}
        </select></label>
        <label className="setting">When<select value={op} onChange={(e) => setOp(e.target.value as IndOp)}>{ops.map(([o, t]) => <option key={o} value={o}>{t}</option>)}</select></label>
        {needsNumber && <label className="setting">Number<input type="number" step="any" value={val} onChange={(e) => setVal(e.target.value)} /></label>}
        {needsOther && <label className="setting">Other line<select value={other || others[0]?.name} onChange={(e) => setOther(e.target.value)}>{others.map((l) => <option key={l.name} value={l.name}>{l.title}{show(l.last)}</option>)}</select></label>}
      </>)}
      <button disabled={!!plugin && !pick} onClick={save}>Add indicator alert</button>
      <div className="note">Checked on finished candles only, once a minute, by the app's server, so it works with this screen closed.</div>
    </div>
  );
}
