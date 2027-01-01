// The Company page: understand a share before trading it. What it earns, how healthy it is, what it costs against its own
// past and similar companies, and what today's price is counting on. All the sums are in shared/company.ts.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FIELD_WORDS, YEARS_OUT, big, freeCash, growthNeeded, middle, plainWords, worthNow, type Company, type Year } from '../../shared/company';
import { isShareSymbol, shareSymbol, tickerOf } from '../../shared/sharelists';
import { Plot, Section, Waiting, useLive } from './analyticsKit';
import { get } from './api';
import { FIRST_COMPANY, IS_DEMO } from './backend';
import { AsxLinks, AsxSwitch, YahooSwitch } from './ShareBits';
import { later } from './later';
import { setSettings, setSymbol, useStore } from './store';

const ReportPart = later(() => import('./ReportReader'), 'ReportPart');
const au = (d: string) => d.split('-').reverse().join('/'), one = (n: number) => n.toFixed(1), price = (n: number) => n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 3 : 2 });
const short = (n: number) => { const a = Math.abs(n), s = n < 0 ? '-' : '', f = (x: number, w: string) => `${s}${x >= 100 ? x.toFixed(0) : x.toFixed(1)}${w}`; return a >= 1e12 ? f(a / 1e12, 't') : a >= 999.5e6 ? f(a / 1e9, 'b') : a >= 1e6 ? f(a / 1e6, 'm') : a >= 1e3 ? f(a / 1e3, 'k') : `${s}${a.toFixed(0)}`; };

/** One measure over the years: the newest figure and its change up top, then a bar a year with the newest one lit. Below the line is a loss. */
function Bars({ name, rows, say = short, change = true }: { name: string; rows: { label: string; v: number | null | undefined; none?: string }[]; say?: (n: number) => string; change?: boolean }) {
  const [at, setAt] = useState<number | null>(null), vs = rows.flatMap((r) => (typeof r.v === 'number' ? [r.v] : [])); if (!vs.length) return null;
  const hi = Math.max(0, ...vs), lo = Math.min(0, ...vs), H = 172, T = 24, B = lo < 0 ? 44 : 24, y = (v: number) => T + ((hi - v) / (hi - lo || 1)) * (H - T - B), end = rows.length - 1, i = at ?? end, v = rows[i].v, was = rows[i - 1]?.v;
  const move = change && typeof v === 'number' && typeof was === 'number' && was > 0 && v > 0 ? 100 * (v / was - 1) : null;
  return <div className="co-bars" onPointerLeave={() => setAt(null)}><h3><span>{name}</span><b className="mono">{typeof v === 'number' ? say(v) : rows[i].none || '–'}</b>{move !== null && <span className="mono">{move > 0 ? '▲' : move < 0 ? '▼' : ''} {Math.abs(move).toFixed(1)}% on {rows[i - 1].label}</span>}</h3><Plot height={H} label={`${name}: ${rows.map((r) => `${r.label} ${typeof r.v === 'number' ? say(r.v) : r.none || 'no figure'}`).join(', ')}`}>{(w) => { const step = w / rows.length, bw = Math.min(64, step * 0.6), thin = step < 44; return (<>
    {rows.map((r, k) => { const x = step * (k + 0.5), n = r.v, lit = k === i; return <g key={r.label} onPointerEnter={() => setAt(k)}><rect x={x - step / 2} width={step} height={H} fill="transparent" />{typeof n === 'number' ? <><rect x={Math.round(x - bw / 2)} width={Math.round(bw)} y={Math.min(y(0), y(n))} height={Math.max(1.5, Math.abs(y(n) - y(0)))} className={`${n < 0 ? 'co-loss' : 'co-gain'}${lit ? ' on' : ''}`} />{(!thin || k % 2 === end % 2) && <text x={x} y={n < 0 ? y(n) + 17 : y(n) - 7} textAnchor="middle" className={lit ? 'on' : ''}>{say(n)}</text>}</> : <text x={x} y={y(0) - 7} textAnchor="middle">{r.none || '–'}</text>}{(!thin || k % 2 === end % 2) && <text x={x} y={H - 5} textAnchor="middle" className={lit ? 'on' : ''}>{r.label}</text>}</g>; })}
    <line className="pk-zero" x1={0} x2={w} y1={Math.round(y(0)) + 0.5} y2={Math.round(y(0)) + 0.5} />
  </>); }}</Plot></div>;
}
const of = (ys: Year[], f: (y: Year) => number | undefined) => ys.map((y) => ({ label: y.end.slice(0, 4), v: f(y) }));
const Fact = ({ k, children }: { k: string; children: ReactNode }) => (children === undefined || children === null || children === '' ? null : <div><dt>{k}</dt><dd className="mono">{children}</dd></div>);

function Search({ pick }: { pick: (ticker: string) => void }) {
  const [q, setQ] = useState(''), [hits, setHits] = useState<{ ticker: string; name: string }[]>([]), [open, setOpen] = useState(false);
  useEffect(() => { if (q.trim().length < 2) { setHits([]); return; } let on = true; const t = window.setTimeout(() => { get<{ hits: { ticker: string; name: string }[] }>(`/api/company/find?q=${encodeURIComponent(q)}`).then((r) => { if (on) setHits(r.hits || []); }).catch(() => undefined); }, 220); return () => { on = false; window.clearTimeout(t); }; }, [q]);
  const go = (t: string) => { pick(t); setQ(''); setOpen(false); };
  return <div className="search co-search"><input aria-label="Find a company" placeholder="Find a company or code" value={q} onFocus={() => setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 180)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) { go(hits[0].ticker); (e.target as HTMLInputElement).blur(); } }} />
    {open && q.trim().length >= 2 && <div className="dropdown">{hits.map((h) => <div key={h.ticker} className="row" onMouseDown={() => go(h.ticker)}><b>{h.ticker}</b> <span>{h.name}</span></div>)}{!hits.length && <div className="row">Nothing found yet. For a US share, type its code, such as AAPL.</div>}</div>}</div>;
}

/** What the price is counting on. The person chooses every number; nothing here is a tip. */
function CountingOn({ c }: { c: Company }) {
  const was = middle(c.past.flatMap((p) => (p.pe && p.pe < 60 ? [p.pe] : []))), start = Math.round(Math.min(25, Math.max(8, was ?? 15)));
  const [growth, setGrowth] = useState(5), [want, setWant] = useState(9), [after, setAfter] = useState(start);
  if (!c.price) return <Section className="an-full w-8" title="What is the price counting on?" answer="This needs today’s share price, which is not available here. See “Where this comes from” below." />;
  if (!c.price || !c.eps || c.eps <= 0) return <Section className="an-full w-8" title="What is the price counting on?" answer="This needs a profit to work from, and the company did not make one over the latest 12 months. Look at how much cash it holds and how fast it is spending it instead." />;
  const payout = Math.min(1, Math.max(0, ((c.yieldPct ?? 0) / 100) * (c.price / c.eps))), base = { eps: c.eps, want, later: after, payout }, need = growthNeeded(c.price, base), worth = worthNow({ ...base, growth }), gap = (worth / c.price - 1) * 100;
  const dial = (label: string, v: number, set: (n: number) => void, lo: number, hi: number, unit: string, about: string) => <label className="co-dial"><span>{label}<b className="mono">{v}{unit}</b></span><input type="range" min={lo} max={hi} step={1} value={v} onChange={(e) => set(+e.target.value)} /><small>{about}</small></label>;
  return <Section className="an-full w-8" title="What is the price counting on?"
    answer={need === null ? 'With these choices no sensible growth rate fits today’s price.' : <>At {price(c.price)} {c.priceIn}, profit has to {need >= 0 ? 'grow' : 'shrink no faster than'} about <b>{one(Math.abs(need))}% a year for {YEARS_OUT} years</b> for you to make {want}% a year.</>}
    foot={<>This starts from the latest profit for each share ({price(c.eps)} {c.priceIn}), grows it at your rate for {YEARS_OUT} years, adds the dividends at today’s share of profit ({Math.round(payout * 100)}%), and sells at the price to earnings you choose. All of it is brought back to today at the return you want. Small changes to your choices move the answer a lot, and a company at a high or low point of its cycle will look wrong. It is a calculator, not a forecast or advice.</>}>
    <div className="co-calc"><div>{dial('Profit grows each year by', growth, setGrowth, -10, 30, '%', 'Your own guess. Compare it with the growth above.')}{dial('You want to make each year', want, setWant, 4, 20, '%', 'What would make the risk worth it to you.')}{dial('Later, people pay', after, setAfter, 5, 50, '× profit', was ? `Its own middle figure at past year ends was ${one(was)}.` : 'The price to earnings when you sell.')}</div>
      <div className="co-worth"><span>On your numbers it would be worth</span><b className="mono">{price(worth)} {c.priceIn}</b><span>{Math.abs(gap) < 3 ? 'About the same as today’s price.' : `${Math.abs(gap).toFixed(0)}% ${gap > 0 ? 'above' : 'below'} today’s price of ${price(c.price)}.`}</span></div></div>
  </Section>;
}

function Figures({ c }: { c: Company }) {
  const y = c.years, last = y[y.length - 1], cur = c.moneyIn, m = (n: number | undefined) => (n === undefined ? undefined : big(n, cur)), spare = y.some((x) => freeCash(x) !== undefined), was = c.past.flatMap((p) => (p.pe ? [p.pe] : [])), debts = y.some((x) => x.debt !== undefined), peers = c.peers.flatMap((p) => (p.pe ? [p.pe] : []));
  return <>
    <Section className="an-a w-3" title="In plain words" foot={<>These sentences are put together by plain code from the figures on this page, not by the AI.</>}>
      <ul className="co-words">{plainWords(c).map((w) => <li key={w}>{w}</li>)}</ul>{c.about && <details className="co-about"><summary>What the company does</summary><p>{c.about}</p></details>}
    </Section>
    <Section className="an-b w-5" title="What it sells and what it keeps" answer={undefined} foot={<>Each bar is one financial year, in {cur}.{c.accountsIn !== cur ? ` The company writes its accounts in ${c.accountsIn}. Each year is changed to ${cur} at that year’s average exchange rate, so part of any rise or fall can be the currency.` : ''} Profit is after tax and includes one-off gains and losses.</>}>
      <div className="co-pair"><Bars name="Sales" rows={of(y, (x) => x.sales)} /><Bars name="Profit" rows={of(y, (x) => x.profit)} /></div>
    </Section>
    <Section className={c.lender ? 'an-full w-4' : 'an-a co-half w-4'} title="Is it healthy?" answer={c.lender ? 'Banks and insurers borrow and lend for a living, so their debt and cash flow are not a warning sign and are left out here.' : undefined} foot={<>Debt includes leases, such as shops and offices it rents for years. Cash includes term deposits. Spare cash is the cash from the business less what it spent on equipment and buildings.</>}>
      {last?.assets === undefined && !c.asxOff && <p className="co-line">What it owns and owes is not shown: the ASX does not say which currency those totals are in, so they could be wrong. Yahoo Finance or the company’s own report has them.</p>}
      {!c.lender && <dl className="an-facts"><Fact k="Owns in total">{m(last?.assets)}</Fact><Fact k="Owes in total">{m(last?.liabilities)}</Fact><Fact k="Debt, with leases">{m(last?.debt)}</Fact><Fact k={FIELD_WORDS.cash}>{m(last?.cash)}</Fact></dl>}
      {c.lender && <dl className="an-facts"><Fact k="Owns in total">{m(last?.assets)}</Fact><Fact k="Owes in total">{m(last?.liabilities)}</Fact></dl>}
    </Section>
    {!c.lender && <Section className="an-b co-half w-4" title="Where the cash goes" answer={spare || debts ? undefined : 'Cash flow and debt are not available for this company yet. See “Where this comes from” below.'} foot={<>A company can show a profit and still run short of cash. Below the line means it spent more than it brought in.</>}>
      <div className="co-pair">{spare && <Bars name="Spare cash" rows={of(y, freeCash)} />}{debts && <Bars name="Debt, with leases" rows={of(y, (x) => x.debt)} />}</div>
    </Section>}
    {IS_DEMO ? <Section className="an-full w-12" title="What it keeps and what it pays out" foot={<>Profit from each $100 of sales shows how much room the company has before costs or discounts hurt. Dividends are the cash it paid to its owners in the year. Banks count sales differently, so compare a bank only with other banks.</>}>
      <div className="co-pair"><Bars name="Profit from each $100 of sales" rows={of(y, (x) => (x.sales && x.profit !== undefined ? (x.profit / x.sales) * 100 : undefined))} say={(n) => `$${n.toFixed(1)}`} change={false} /><Bars name="Dividends paid" rows={of(y, (x) => x.paid)} /></div>
    </Section> : <>
    <Section className={`an-a co-half co-wide ${c.lender ? 'w-8' : 'w-4'}`} title="Dear or cheap against its past?" answer={c.pe ? <>You pay <b>{one(c.pe)}</b> times the latest 12 months’ profit.</> : !c.price ? 'This needs today’s share price, which is not available here.' : 'It made no profit over the latest 12 months, so there is no price to earnings.'} foot={<>Price to earnings is the share price divided by a year’s profit for each share. The past bars use the price and that year’s profit on the last day of each financial year. A high figure can mean dear, or that people expect growth. There are only {was.length} past figures here, so treat it as a guide.</>}>
      <Bars name="Price to earnings" rows={[...c.past.map((p) => ({ label: p.end.slice(0, 4), v: p.pe, none: 'loss' })), { label: 'Now', v: c.pe ?? null, none: 'loss' }]} say={one} change={false} />
    </Section>
    <Section className="an-b co-half co-wide w-4" title="Against similar companies" answer={!c.peers.length ? (c.asxOff ? 'Similar companies come from the ASX’s own list, which is switched off. See “Where this comes from” below.' : 'Similar companies are only available for ASX shares.') : c.pe && peers.length >= 3 ? <>It is priced {c.pe > middle(peers)! * 1.1 ? 'above' : c.pe < middle(peers)! * 0.9 ? 'below' : 'close to'} the middle of these, which is <b>{one(middle(peers)!)}</b>.</> : undefined} foot={<>The five companies closest in size in the ASX’s “{c.peerGroup}” group. That is a broad group, so some can be in quite a different business.</>}>
      {c.peers.length > 0 && <div className="co-scroll"><table className="co-table"><thead><tr><th>Company</th><th>Value</th><th>Price to earnings</th><th>Dividend</th><th>Keeps as profit</th><th>Sales growth</th></tr></thead><tbody>
        {[{ ticker: c.ticker, name: c.name, value: c.value, pe: c.pe, yieldPct: c.yieldPct, margin: last?.sales && last.profit !== undefined ? (last.profit / last.sales) * 100 : undefined, growth: grew(c) }, ...c.peers].map((p, i) => <tr key={p.ticker} className={i ? '' : 'on'}><td><b>{p.name}</b> {p.ticker.replace('.AX', '')}</td><td>{p.value ? short(p.value) : '–'}</td><td>{p.pe ? one(p.pe) : 'loss'}</td><td>{p.yieldPct ? `${one(p.yieldPct)}%` : '–'}</td><td>{p.margin !== undefined ? `${p.margin.toFixed(0)}%` : '–'}</td><td>{p.growth !== undefined ? `${p.growth.toFixed(0)}%` : '–'}</td></tr>)}
      </tbody></table></div>}
    </Section>
    <CountingOn key={c.ticker} c={c} />
    <Section className="an-a co-half w-4" title="Dividends" answer={c.yieldPct || c.dividend ? undefined : !c.price ? 'This needs today’s share price, which is not available here.' : 'No recent dividend.'}>
      <dl className="an-facts"><Fact k="Dividends a year, against the price">{c.yieldPct ? `${c.yieldPct.toFixed(1)}%` : undefined}</Fact><Fact k="Last dividend, each share">{c.dividend ? `${c.dividend.amount.toFixed(3)} ${c.dividend.currency}` : undefined}</Fact><Fact k="Declared as">{c.dividend?.declared}</Fact><Fact k="Tax already paid (franking)">{c.dividend?.frankingPct !== undefined ? `${c.dividend.frankingPct}%` : undefined}</Fact><Fact k="Had to own it before">{c.dividend?.exDate ? au(c.dividend.exDate) : undefined}</Fact><Fact k="Paid on">{c.dividend?.payDate ? au(c.dividend.payDate) : undefined}</Fact></dl>
    </Section>
    <Section className="an-b co-half w-4" title="Latest announcements" answer={c.news.length ? undefined : c.asxOff ? 'Open them on the ASX’s own site, or on Market Index:' : 'Announcements are shown for ASX shares.'}>
      {c.asxOff && <AsxLinks code={c.ticker} />}
      <ul className="co-news">{c.news.map((n) => <li key={n.date + n.headline}><span className="mono">{au(n.date)}</span> {n.priceSensitive && <b title="The ASX marked this as likely to move the price">Price sensitive</b>} {n.headline}</li>)}</ul>
    </Section>
    </>}
  </>;
}
const grew = (c: Company) => { const y = c.years, a = y[y.length - 2]?.sales, b = y[y.length - 1]?.sales; return a && b && a > 0 ? (b / a - 1) * 100 : undefined; };

function FromPart({ c }: { c: Company }) {
  const clash = c.clashes.slice(-6);
  return <Section className="an-full w-12" title="Where this comes from" answer={c.compared ? <>{c.compared} figures were given by two sources. {c.clashes.length ? <><b>{c.compared - c.clashes.length}</b> agree and <b>{c.clashes.length}</b> do not.</> : 'They all agree.'}</> : undefined}>
    <p className="co-line">Sources: {c.sources.join(', ') || 'none'}.</p>
    {clash.length > 0 && <ul className="co-news">{clash.map((x) => <li key={x.end + x.field}>{FIELD_WORDS[x.field]} {x.end.slice(0, 4)}: {x.a} says {big(x.av, c.accountsIn)}, {x.b} says {big(x.bv, c.accountsIn)}. This page uses {x.a}. The company’s own report has the final say.</li>)}</ul>}
    <ul className="co-news">{c.missing.map((x) => <li key={x}>{x}</li>)}</ul>
    <YahooSwitch />
    <AsxSwitch />
  </Section>;
}

export function CompanyPage({ onClose }: { onClose: () => void }) {
  const chart = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol || ''), yahoo = useStore((s) => s.settings.companyYahoo === true), asx = useStore((s) => s.settings.asxAuto === true), replay = useStore((s) => !!s.workspace.replay?.active);
  const [picked, setPicked] = useState<string | null>(() => { try { return localStorage.getItem('boobook-company'); } catch { return null; } }), fromChart = isShareSymbol(chart) ? tickerOf(chart) : /^[A-Z0-9]{3,4}\.AU$/.test(chart) ? chart.replace(/\.AU$/, '.AX') : null, [ticker, setTicker] = useState(fromChart ?? picked ?? FIRST_COMPANY ?? 'BHP.AX'), page = useRef<HTMLDivElement>(null);
  const pick = (t: string) => { setTicker(t); setPicked(t); try { localStorage.setItem('boobook-company', t); } catch { /* private browsing */ } page.current?.scrollTo(0, 0); };
  const c = useLive<Company>(replay ? null : `/api/company?ticker=${encodeURIComponent(ticker)}&y=${yahoo ? 1 : 0}&a=${asx ? 1 : 0}`, 3600);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const ok = c && !c.error ? c : null;
  return <div className="dash an co" role="region" aria-label="Company" ref={page}>
    <div className="an-top"><h1>{ok ? ok.name : ticker}</h1>{ok && <span className="co-id">{ticker.replace('.AX', '')}{ok.exchange ? ` · ${ok.exchange}` : ''}{ok.sector ? ` · ${ok.sector}` : ''}</span>}{ok?.price && <span className="mono an-live">{price(ok.price)} {ok.priceIn}</span>}{ok?.value && <span className="co-id">Worth {big(ok.value, ok.priceIn)}</span>}
      <Search pick={pick} />{ok && !IS_DEMO && <button onClick={() => { setSymbol(shareSymbol(ticker)); onClose(); }}>Open the chart</button>}</div>
    {replay ? <div className="an-note">This page shows today’s figures, so it is hidden during replay.</div> : <div className="an-gridwrap">
      {!c && <Section className="an-full" title={`Reading ${ticker}`} answer="Collecting the accounts, the price and similar companies. The first time takes a few seconds."><Waiting rows={6} /></Section>}
      {c?.error && <div className="an-note">{c.error}</div>}
      {ok && (ok.years.length ? <Figures c={ok} /> : <div className="an-note">{ok.asxOff && !yahoo ? <><p>Yearly figures for ASX companies need one of the two switches below. You can also add the company’s own report and read it here.</p><AsxLinks code={ticker} /></> : 'No yearly figures are available for this share.'}</div>)}
      <ReportPart key={ticker} ticker={ticker} company={ok} />
      {ok && <FromPart c={ok} />}
      <div className="an-note">Information only, not advice. Figures are from past accounts and can be corrected later. Check anything that matters in the company’s own report.</div>
    </div>}
  </div>;
}
