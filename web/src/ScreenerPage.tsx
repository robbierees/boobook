// The Screener page: pick a list, set ranges on the numbers that matter, and see what is left as a sortable table with small charts.
// A set-up can be kept under a name, run by itself on a schedule, and handed to the AI Watcher as its starting point.
import { useEffect, useMemo, useRef, useState } from 'react';
import { SECTIONS } from '../../shared/markets';
import { BIG_LISTS, SCREENS_MAX, applyScreen, isBigList, sectorsIn, type Screen } from '../../shared/scans';
import { typed, NUMS, SCREEN_RULES, sparkAt, type NumField, type NumKey, type ScreenResult, type ScreenRow } from '../../shared/screener';
import { formatTime } from '../../shared/sessions';
import { bigMoney } from '../../shared/sharedetails';
import { isShareList, shareDigits, shareMenu, shareSymbol } from '../../shared/sharelists';
import type { Tf } from '../../shared/types';
import { get } from './api';
import { IS_DEMO } from './backend';
import { downloadCsv } from './csv';
import { MarketIcon } from './MarketIcon';
import { BigBar, Schedules, SHORT } from './Screener';
import { YahooSwitch } from './ShareBits';
import { askConfirm, askText, marketMenu, setSettings, setSymbol, setTf, toast, useStore } from './store';

type Cur = Omit<Screen, 'id' | 'name'> & { id?: string };
type Ready = { name: string; about: string; shares?: boolean; tf?: Tf; rules?: string[]; f?: Screen['f']; sector?: string };
const MINERS = 'Mining and materials';
const READY: Ready[] = [
  { name: 'Strong up-trends', about: 'Trend score 80 or more and above the 200 average.', rules: ['above-200'], f: { score: [80, null] } },
  { name: 'Close to the year’s high', about: 'Within 5% of the year’s high, and up over three months.', f: { fromHigh: [null, 5], m3: [0, null] } },
  { name: 'Dips in an up-trend', about: 'Above the 200 average, with an RSI under 35.', rules: ['above-200'], f: { rsi: [null, 35] } },
  { name: 'Gone quiet', about: 'A squeeze is on: the range has become unusually small.', rules: ['squeeze'] },
  { name: 'Busy and rising', about: 'Up 2% or more on at least twice the usual volume.', f: { changePct: [2, null], relVol: [2, null] } },
  { name: 'Weekly trend buy signal', about: 'The trend-follower’s weekly rule: a new 20-week closing high after a run of 30% or more, above the 200 average.', tf: 'W', rules: ['high-20', 'strong-run', 'above-200'] },
  { name: 'Penny shares waking up', shares: true, about: 'Under $1, up 10% or more in a month, on at least twice the usual volume, with $50,000 or more traded a day.', f: { close: [null, 1], m1: [10, null], relVol: [2, null], turnover: [5e4, null] } },
  { name: 'Penny miners in an up-trend', shares: true, about: 'Mining shares under $1 with a trend score of 60 or more and $50,000 or more traded a day.', sector: MINERS, f: { close: [null, 1], score: [60, null], turnover: [5e4, null] } },
  { name: 'Beaten down, turning up', shares: true, about: 'Down 40% or more in a year, but up 10% or more in the last month.', f: { y1: [null, -40], m1: [10, null], turnover: [5e4, null] } },
  { name: 'Cheap with a dividend', shares: true, about: 'Price to earnings under 15, a dividend of 4% or more and worth $500 million or more.', f: { pe: [null, 15], yieldPct: [4, null], cap: [5e8, null] } },
];
const VIEWS: [string, NumKey[]][] = [
  ['Overview', ['close', 'changePct', 'm1', 'y1', 'score', 'relVol', 'turnover', 'cap']],
  ['Gains', ['close', 'changePct', 'w1', 'm1', 'm3', 'm6', 'ytd', 'y1']],
  ['Trend', ['close', 'changePct', 'score', 'rsi', 'atrPct', 'relVol', 'fromHigh', 'fromLow']],
  ['Company', ['close', 'changePct', 'cap', 'turnover', 'pe', 'pb', 'yieldPct']],
];
const FIELD = Object.fromEntries(NUMS.map((n) => [n.k, n])) as Record<NumKey, NumField>;
const GAIN = new Set<NumKey>(['changePct', 'w1', 'm1', 'm3', 'm6', 'ytd', 'y1']);
const KEY = 'boobook-screener-page', START: Cur = { universe: 'favourites', tf: 'D', rules: [], match: 'all', limit: 60, f: {} };
const load = (): { cur: Cur; view: number; sort: { col: string; down: boolean } } => { try { const x = JSON.parse(localStorage.getItem(KEY) || '{}'); return { cur: { ...START, ...x.cur }, view: VIEWS[x.view] ? x.view : 0, sort: x.sort?.col ? x.sort : { col: 'score', down: true } }; } catch { return { cur: START, view: 0, sort: { col: 'score', down: true } }; } };
/** $1.2b, $350m, $40k: short enough for a narrow column. */
const short = (n: number) => { const a = Math.abs(n); return a >= 1e12 ? `$${(n / 1e12).toFixed(2)}t` : a >= 1e9 ? `$${(n / 1e9).toFixed(1)}b` : a >= 1e6 ? `$${(n / 1e6).toFixed(a < 1e7 ? 1 : 0)}m` : a >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${+n.toFixed(3)}`; };
const plain = (f: NumField, v: number) => (f.unit === '$' ? (f.k === 'close' ? `$${v}` : short(v)) : `${v}${f.unit}`);
const rangeText = (f: NumField, [a, b]: [number | null, number | null]) => (a !== null && b !== null ? `${plain(f, a)} to ${plain(f, b)}` : a !== null ? `${plain(f, a)} or more` : `${plain(f, b!)} or less`);
const back = (v: number | null) => (v === null ? '' : Math.abs(v) >= 1e9 ? `${v / 1e9}b` : Math.abs(v) >= 1e6 ? `${v / 1e6}m` : Math.abs(v) >= 1e3 ? `${v / 1e3}k` : String(v));

function Spark({ s }: { s?: string }) {
  if (!s || s.length < 3) return <span className="sp-spark" />;
  const v = sparkAt(s), up = v[v.length - 1] >= v[0];
  return <svg className={`sp-spark ${up ? 'up' : 'down'}`} viewBox="0 0 100 26" preserveAspectRatio="none" role="img" aria-label={`The last ${v.length} closes: ${up ? 'higher' : 'lower'} than they started`}><path d={v.map((y, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * 100).toFixed(1)} ${(24 - y * 22).toFixed(1)}`).join('')} /></svg>;
}

/** One range filter: a button that says what it is set to, with a small box to change it. */
function Pill({ f, value, open, toggle, set }: { f: NumField; value?: [number | null, number | null]; open: boolean; toggle: () => void; set: (v: [number | null, number | null] | null) => void }) {
  const [lo, setLo] = useState(''), [hi, setHi] = useState('');
  useEffect(() => { if (open) { setLo(back(value?.[0] ?? null)); setHi(back(value?.[1] ?? null)); } }, [open]);
  const keep = (a: string, b: string) => { const x = typed(a), y = typed(b); set(x === null && y === null ? null : [x, y]); };
  return <span className="sp-pillwrap">
    <button className={`sp-pill${value ? ' on' : ''}`} aria-expanded={open} title={f.about} onClick={toggle}>{f.name}{value ? <b> {rangeText(f, value)}</b> : ''} <i aria-hidden="true">▾</i></button>
    {value && <button className="sp-x" aria-label={`Clear ${f.name}`} title={`Clear ${f.name}`} onClick={() => set(null)}>✕</button>}
    {open && <div className="sp-pop" role="dialog" aria-label={f.name}>
      <p>{f.about}</p>
      <form onSubmit={(e) => { e.preventDefault(); keep(lo, hi); toggle(); }}><label>From<input autoFocus inputMode="text" value={lo} placeholder="any" onChange={(e) => setLo(e.target.value)} /></label><label>To<input inputMode="text" value={hi} placeholder="any" onChange={(e) => setHi(e.target.value)} /></label><button className="primary">Set</button></form>
      <div className="sp-quick">{f.quick.map(([n, a, b]) => <button key={n} className={value && value[0] === a && value[1] === b ? 'on' : ''} onClick={() => { set([a, b]); toggle(); }}>{n}</button>)}{value && <button onClick={() => { set(null); toggle(); }}>Any</button>}</div>
    </div>}
  </span>;
}

export function ScreenerPage({ onClose, onChart }: { onClose: () => void; onChart: () => void }) {
  const replay = useStore((s) => !!s.workspace.replay?.active), tz = useStore((s) => s.settings.timezone), symbols = useStore((s) => s.symbols), mode = useStore((s) => s.status.mode);
  const mine = useStore((s) => s.settings.screens), watching = useStore((s) => s.settings.ai.watchScreen || ''), yahoo = useStore((s) => s.settings.companyYahoo === true);
  const first = useRef(load()).current, [o, setO] = useState<Cur>(first.cur), [view, setView] = useState(first.view), [sort, setSort] = useState(first.sort);
  const [d, setD] = useState<(ScreenResult & { error?: string }) | null>(null), [busy, setBusy] = useState(false), [open, setOpen] = useState(''), [shown, setShown] = useState(100), asked = useRef(0);
  const big = isBigList(o.universe), shares = big || isShareList(o.universe), saved = (mine || []).find((x) => x.id === o.id);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ cur: o, view, sort })); } catch { /* private browsing */ } setShown(100); }, [o, view, sort]);
  const run = (fresh = false) => {
    const me = ++asked.current; setBusy(true);
    get<ScreenResult & { error?: string }>(`/api/screener?${new URLSearchParams({ universe: o.universe, tf: o.tf, limit: String(o.limit || 60), ...(fresh ? { fresh: '1' } : {}) })}`)
      .then((x) => { if (me === asked.current) setD(x); }).catch((e) => { if (me === asked.current) setD({ error: String(e.message) } as ScreenResult & { error: string }); }).finally(() => { if (me === asked.current) setBusy(false); });
  };
  useEffect(() => { if (!replay) { setD(null); run(); } }, [o.universe, o.tf, o.limit, replay, mode, yahoo]); // filters work on what is already here: no new read
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (open) setOpen(''); else if (!document.querySelector('.modal-back')) onClose(); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose, open]);
  useEffect(() => { if (!open) return; const out = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.sp-pillwrap')) setOpen(''); }; window.addEventListener('pointerdown', out); return () => window.removeEventListener('pointerdown', out); }, [open]);
  const sectors = useMemo(() => sectorsIn(d?.rows || []), [d]);
  const rows = useMemo(() => {
    const val = (r: ScreenRow): number | string | undefined => (sort.col === 'symbol' ? r.symbol : sort.col === 'sector' ? r.sector || '' : (r[sort.col as NumKey] as number | null | undefined) ?? undefined);
    return applyScreen(d?.rows || [], o).sort((a, b) => { const x = val(a), y = val(b); if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined); const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number); return sort.down ? -c : c; }); // blanks always last
  }, [d, o, sort]);
  const edit = (x: Partial<Cur>) => setO((s) => ({ ...s, ...x }));
  const setRange = (k: NumKey, v: [number | null, number | null] | null) => setO((s) => { const f = { ...s.f }; if (v) f[k] = v; else delete f[k]; return { ...s, f }; });
  const fields = NUMS.filter((n) => !n.shares || shares), active = fields.filter((n) => o.f?.[n.k]), usual: NumKey[] = shares ? ['close', 'changePct', 'm1', 'score', 'turnover', 'cap', 'pe'] : ['changePct', 'm1', 'y1', 'score', 'rsi', 'atrPct'];
  const pills = fields.filter((n) => o.f?.[n.k] || usual.includes(n.k)), others = fields.filter((n) => !pills.includes(n)), filters = active.length + o.rules.length + (o.sector ? 1 : 0);
  const cols = VIEWS[view][1].filter((k) => !FIELD[k].shares || (shares && (d?.rows || []).some((r) => r[k] !== undefined))), views = VIEWS.map((v, i) => [v[0], i] as const).filter(([n]) => n !== 'Company' || shares);
  const price = (r: ScreenRow) => r.close.toFixed(d?.shares ? shareDigits(r.close) : symbols.find((s) => s.name === r.symbol)?.digits ?? 2);
  const show = (r: ScreenRow) => { setSymbol(d?.shares ? shareSymbol(r.symbol) : r.symbol); setTf(d!.tf); onChart(); };
  const same = (r: Ready) => JSON.stringify(r.f || {}) === JSON.stringify(o.f || {}) && (r.rules || []).join() === o.rules.join() && (r.sector || '') === (o.sector || '') && (!r.tf || r.tf === o.tf);
  const ready = READY.filter((r) => shares || !r.shares);
  const pack = (id: string, name: string): Screen => ({ id, name, universe: o.universe, tf: o.tf, rules: o.rules, match: o.match, limit: o.limit, ...(o.sector ? { sector: o.sector } : {}), ...(filters ? { f: o.f } : {}) });
  const saveAs = async () => {
    if ((mine || []).length >= SCREENS_MAX) { toast(`You can keep ${SCREENS_MAX} screens. Delete one first.`); return; }
    const name = (await askText('Name this screen', ''))?.slice(0, 50); if (!name) return;
    const id = `s${Date.now().toString(36)}`; setSettings((s) => { s.screens = [...(s.screens || []), pack(id, name)]; }); edit({ id });
  };
  const save = () => { if (!saved) return void saveAs(); setSettings((s) => { s.screens = (s.screens || []).map((x) => (x.id === saved.id ? pack(x.id, x.name) : x)); }); toast(`“${saved.name}” saved.`); };
  const drop = async () => { if (!saved || !(await askConfirm(`Delete “${saved.name}”?`, 'Only this saved screen goes. A schedule made from it stays.', 'Delete', true))) return; setSettings((s) => { s.screens = (s.screens || []).filter((x) => x.id !== saved.id); if (s.ai.watchScreen === saved.id) s.ai.watchScreen = ''; }); edit({ id: undefined }); };
  const changed = !!saved && JSON.stringify(pack(saved.id, saved.name)) !== JSON.stringify(saved);
  const th = (col: string, label: string, title: string, cls = '') => <th key={col} className={cls} aria-sort={sort.col === col ? (sort.down ? 'descending' : 'ascending') : undefined}><button title={title} onClick={() => setSort((s) => ({ col, down: s.col === col ? !s.down : col !== 'symbol' && col !== 'sector' }))}>{label}{sort.col === col ? (sort.down ? ' ▾' : ' ▴') : ''}</button></th>;
  const off = shares && !yahoo && !IS_DEMO;
  return <div className="dash an sp" role="region" aria-label="Screener">
    <div className="an-top"><h1>Screener</h1>
      <label className="sp-saved"><span className="sr-only">Your saved screens</span><select value={saved ? saved.id : ''} onChange={(e) => { const s = (mine || []).find((x) => x.id === e.target.value); setO(s ? { ...START, ...s, f: s.f || {} } : { ...o, id: undefined }); }}><option value="">{(mine || []).length ? 'My saved screens' : 'No saved screens yet'}</option>{(mine || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {saved && changed && <button className="primary" onClick={save}>Save changes</button>}<button onClick={saveAs}>{saved ? 'Save as new' : 'Save this screen'}</button>{saved && <button onClick={drop}>Delete</button>}
      {!IS_DEMO && saved && <label className="sp-watch" title="Each look the AI Watcher takes starts from what this screen matches, as well as the markets that best match your checklist. It uses no extra looks."><input type="checkbox" checked={watching === saved.id} onChange={(e) => { const on = e.target.checked; setSettings((s) => { s.ai.watchScreen = on ? saved.id : ''; }); toast(on ? 'The AI Watcher will look through this screen’s matches.' : 'The AI Watcher no longer uses this screen.'); }} />AI Watcher uses this screen</label>}
    </div>
    {replay ? <div className="an-note">The screener looks at live markets, so it is hidden during replay.</div> : <>
      <div className="sp-bar">
        <label>Markets <select value={o.universe} onChange={(e) => { const u = e.target.value; edit({ universe: u, sector: '', tf: (isBigList(u) || isShareList(u)) && o.tf !== 'W' ? 'D' : o.tf, f: Object.fromEntries(Object.entries(o.f || {}).filter(([k]) => !FIELD[k as NumKey]?.shares || isBigList(u) || isShareList(u))) }); }}>
          <option value="favourites">My favourites</option>{SECTIONS.map((s) => <option key={s} value={s}>{s}</option>)}<option value="all">Every market at my broker</option>
          {!IS_DEMO && <optgroup label="Whole share markets">{BIG_LISTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>}
          <optgroup label="Short share lists">{shareMenu().map(([id, name]) => <option key={id} value={id}>{name}</option>)}</optgroup>
        </select></label>
        <span className="seg" role="group" aria-label="Timeframe">{((shares ? ['D', 'W'] : ['15m', '1h', '4h', 'D', 'W']) as Tf[]).map((t) => <button key={t} className={o.tf === t ? 'on' : ''} onClick={() => edit({ tf: t })}>{t}</button>)}</span>
        {!shares && o.universe !== 'favourites' && <label title="A broker only hands out a couple of candle requests a second, so a longer list takes longer.">Check <select value={o.limit} onChange={(e) => edit({ limit: Number(e.target.value) })}>{[30, 60, 100, 150].map((n) => <option key={n} value={n}>up to {n}</option>)}</select></label>}
        {!big && !off && <button onClick={() => run(true)} disabled={busy}>{busy ? 'Reading…' : 'Read again'}</button>}
        {big && !off && <BigBar list={o.universe} onDone={() => run()} />}
      </div>
      {off ? <div className="sp-off"><h2>Share prices are switched off</h2><p>Share lists, penny shares and company figures come from Yahoo Finance. Read what that means, then decide.</p><YahooSwitch /></div> : <>
        <div className="sp-ready" role="group" aria-label="Ready-made screens">{ready.map((r) => <button key={r.name} title={r.about} className={same(r) ? 'on' : ''} onClick={() => edit(same(r) ? { rules: [], f: {}, sector: '' } : { rules: r.rules || [], match: 'all', f: r.f || {}, sector: r.sector || '', tf: r.tf || (shares || o.tf === 'W' ? 'D' : o.tf) })}>{r.name}</button>)}</div>
        <div className="sp-pills">
          {sectors.length > 1 && <label className={`sp-pill sp-sel${o.sector ? ' on' : ''}`}><span className="sr-only">Industry</span><select value={o.sector || ''} onChange={(e) => edit({ sector: e.target.value })}><option value="">Every industry</option>{o.sector && !sectors.includes(o.sector) && <option>{o.sector}</option>}{sectors.map((s) => <option key={s}>{s}</option>)}</select></label>}
          {pills.map((n) => <Pill key={n.k} f={n} value={o.f?.[n.k]} open={open === n.k} toggle={() => setOpen(open === n.k ? '' : n.k)} set={(v) => setRange(n.k, v)} />)}
          <span className="sp-pillwrap"><button className={`sp-pill${o.rules.length ? ' on' : ''}`} aria-expanded={open === 'rules'} title="Yes or no rules: new highs, averages crossing, squeezes and more" onClick={() => setOpen(open === 'rules' ? '' : 'rules')}>Chart signals{o.rules.length ? <b> {o.rules.length === 1 ? SHORT[o.rules[0]] : `${o.rules.length} chosen`}</b> : ''} <i aria-hidden="true">▾</i></button>
            {open === 'rules' && <div className="sp-pop sp-wide" role="dialog" aria-label="Chart signals">
              {o.rules.length > 1 && <div className="sp-quick"><button className={o.match === 'all' ? 'on' : ''} onClick={() => edit({ match: 'all' })}>Must match all</button><button className={o.match === 'any' ? 'on' : ''} onClick={() => edit({ match: 'any' })}>Any one is enough</button></div>}
              {(['Trend', 'Breakout', 'Momentum', 'Quiet'] as const).map((g) => <div key={g}><h3>{g}</h3><div className="sp-quick">{SCREEN_RULES.filter((r) => r.group === g).map((r) => <button key={r.id} title={r.about} className={o.rules.includes(r.id) ? 'on' : ''} onClick={() => edit({ rules: o.rules.includes(r.id) ? o.rules.filter((x) => x !== r.id) : [...o.rules, r.id] })}>{r.name}</button>)}</div></div>)}
            </div>}</span>
          {others.length > 0 && <span className="sp-pillwrap"><button className="sp-pill" aria-expanded={open === 'more'} onClick={() => setOpen(open === 'more' ? '' : 'more')}>＋ More filters</button>{open === 'more' && <div className="sp-pop"><div className="sp-list">{others.map((n) => <button key={n.k} title={n.about} onClick={() => { setRange(n.k, [n.quick[0][1], n.quick[0][2]]); setOpen(n.k); }}><b>{n.name}</b><span>{n.about}</span></button>)}</div></div>}</span>}
          {filters > 0 && <button className="sp-clear" onClick={() => edit({ rules: [], f: {}, sector: '', minTurnover: 0, top: 0 })}>Clear all</button>}
        </div>
        <div className="sp-tabs"><b className="sp-count" aria-live="polite">{d?.rows ? <>{rows.length.toLocaleString('en-AU')} <span>of {d.rows.length.toLocaleString('en-AU')} match</span></> : ''}</b>
          <span className="seg" role="group" aria-label="Columns">{views.map(([n, i]) => <button key={n} className={view === i ? 'on' : ''} onClick={() => setView(i)}>{n}</button>)}</span>
          {d?.rows && <span className="sp-when">{d.at ? `Read ${formatTime(d.at, tz)}` : ''}</span>}
          {rows.length > 0 && <button title="Every matching row and every number, to open in Excel, Numbers or Google Sheets" onClick={() => downloadCsv(`screener-${d!.tf}`, ['Market', 'Name', 'Industry', ...NUMS.map((n) => `${n.name}${n.unit === '%' ? ' %' : ''}`), 'Signals'], rows.map((r) => [r.symbol, d!.names?.[r.symbol] || '', r.sector, ...NUMS.map((n) => r[n.k] as number), r.hits.map((h) => SHORT[h] || h).join('; ')]))}>Spreadsheet</button>}
        </div>
        {d?.error && <div className="an-note">{d.error}</div>}
        {!d && <div className="an-note">{shares ? 'Reading the list…' : `Reading candles. About ${Math.max(2, Math.round((o.limit || 60) / (mode === 'crypto' ? 4 : mode === 'mock' ? 50 : 2)))} seconds the first time.`}</div>}
        {d?.note && <div className="an-note">{d.note}</div>}
        {d?.rows && rows.length > 0 && <div className="sp-scroll"><table className="sp-t">
          <thead><tr>{th('symbol', 'Market', 'Sort by name', 'sp-name')}<th className="sp-c" title="The last 40 closes">Last 40 closes</th>{cols.map((k) => th(k, FIELD[k].short, FIELD[k].about))}{sectors.length > 1 && th('sector', 'Industry', 'The industry it is in', 'sp-ind')}</tr></thead>
          <tbody>{rows.slice(0, shown).map((r) => <tr key={r.symbol} onClick={() => show(r)} onContextMenu={d.shares ? undefined : (e) => marketMenu(e, r.symbol)}>
            <td className="sp-name"><button className="linkish" title={`Open ${r.symbol} as a chart`} onClick={(e) => { e.stopPropagation(); show(r); }}><MarketIcon name={d.shares ? shareSymbol(r.symbol) : r.symbol} /><b>{r.symbol.replace(/\.AX$/, '')}</b><span>{d.names?.[r.symbol] && d.names[r.symbol] !== 'Shares' ? d.names[r.symbol] : ''}</span></button></td>
            <td className="sp-c"><Spark s={r.spark} /></td>
            {cols.map((k) => { const v = r[k] as number | null | undefined; return <td key={k} className={GAIN.has(k) && v && Math.abs(v) >= 0.05 ? (v > 0 ? 'up' : 'down') : ''}>{v === undefined || v === null ? '' : k === 'close' ? price(r) : FIELD[k].unit === '$' ? <span title={bigMoney(v)}>{short(v)}</span> : GAIN.has(k) ? `${v >= 0.05 ? '+' : ''}${Math.abs(v) < 0.05 ? '0.0' : v.toFixed(Math.abs(v) >= 1000 ? 0 : 1)}%` : k === 'score' ? <><i className="sp-meter" aria-hidden="true"><u style={{ width: `${v}%` }} /></i>{v}</> : `${v}${FIELD[k].unit}`}</td>; })}
            {sectors.length > 1 && <td className="sp-ind">{r.sector || ''}</td>}
          </tr>)}</tbody></table></div>}
        {rows.length > shown && <div className="sp-more"><button onClick={() => setShown((n) => n + 200)}>Show more ({(rows.length - shown).toLocaleString('en-AU')} left)</button></div>}
        {d?.rows && !rows.length && <div className="sp-off"><h2>Nothing matches</h2><p>{d.rows.length ? 'Take a filter off or widen a range. A market with no figure for a number you filter on is left out.' : big ? 'This list has not been read yet. Press “Read the whole market” above.' : 'There are no markets in this list.'}</p></div>}
        {(d?.problems?.length ?? 0) > 0 && <div className="an-note">Could not read: {d!.problems.join(', ')}</div>}
        {!IS_DEMO && <div className="sp-sched screener"><Schedules now={{ ...o, limit: o.limit || 60 }} /></div>}
        <div className="an-note">Worked out from finished candles, so a result does not flicker while a candle is forming.{shares ? ' Prices and company figures are from Yahoo Finance and can be late or wrong. Small shares can be hard to sell: check “Traded a day” first. A blank means there is no figure that can be trusted.' : ''} A match is something to look into, not advice.</div>
      </>}
    </>}
  </div>;
}
