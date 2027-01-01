// The phone's home page and bottom menu. Home is your markets: price, the last day as a small line, and Sell and Buy with the live prices.
// Sell and Buy put a plan on the chart (and open the ticket when trading is on). Nothing is ever sent from this page.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { dayChange, sparkPath, spreadWords, type Quote } from '../../shared/homerow';
import { isShareSymbol, shareDigits } from '../../shared/sharelists';
import { switchList } from '../../shared/watchlists';
import { fetchCandles, get } from './api';
import { ListSections, newCategory } from './ListSections';
import { MarketIcon } from './MarketIcon';
import { MarketsPanel } from './panels';
import { PHONE, onPhone } from './phone';
import { planMarket } from './plans';
import { useShareCloses } from './ShareBits';
import { marketMenu, setSettings, setSymbol, toast, useStore } from './store';

export function usePhone() {
  const [is, setIs] = useState(onPhone);
  useEffect(() => { const m = matchMedia(PHONE), f = () => setIs(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return is;
}

// ---- the small lines: read one at a time, only for rows on screen, and kept for ten minutes
const lines = new Map<string, { at: number; v: number[] }>(), waiting: { name: string; done: () => void }[] = [];
let reading = false;
async function readLines() {
  if (reading) return; reading = true;
  for (let x = waiting.shift(); x; x = waiting.shift()) {
    const hit = lines.get(x.name);
    if (!hit || Date.now() - hit.at > 600000) { try { const c = await fetchCandles(x.name, isShareSymbol(x.name) ? 'D' : '15m', { count: isShareSymbol(x.name) ? 30 : 96 }); if (Array.isArray(c) && c.length > 1) lines.set(x.name, { at: Date.now(), v: c.map((b) => b.close) }); } catch { /* the row still works without its line */ } }
    x.done();
  }
  reading = false;
}
export function Spark({ name, price, dir }: { name: string; price?: number; dir: string }) {
  const box = useRef<HTMLSpanElement>(null), [, again] = useState(0);
  useEffect(() => {
    let live = true, seen = false; const mine = { name, done: () => { if (live) again((n) => n + 1); } };
    const ask = () => { if (live && seen && !waiting.includes(mine)) { waiting.push(mine); void readLines(); } };
    const io = new IntersectionObserver((e) => { seen = e.some((x) => x.isIntersecting); ask(); }); io.observe(box.current!);
    const t = window.setInterval(ask, 600000);
    return () => { live = false; io.disconnect(); window.clearInterval(t); const i = waiting.indexOf(mine); if (i >= 0) waiting.splice(i, 1); };
  }, [name]);
  const v = lines.get(name)?.v, d = v ? sparkPath(price === undefined ? v : [...v, price]) : '';
  return <span ref={box} className={`ph-spark ${dir}`}>{d && <svg viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label={`${name}, about the last day`}><path className="fill" d={`${d}L100 30L0 30Z`} /><path d={d} /></svg>}</span>;
}

function Row({ name, quote, last }: { name: string; quote?: Quote; last?: { price: number; prev: number } }) {
  const own = useStore((s) => s.prices[name]), before = useStore((s) => s.prevClose[name]), range = useStore((s) => s.dayRange[name]);
  const digits = useStore((s) => s.symbols.find((x) => x.name === name)?.digits), share = isShareSymbol(name), replay = useStore((s) => !!s.workspace.replay?.active), dp = digits ?? 2;
  const price = own ?? last?.price, ch = dayChange(price, before || last?.prev), dir = ch === null ? '' : ch >= 0 ? 'up' : 'down', label = name.replace(/^\$/, '');
  const open = () => { setSymbol(name); window.dispatchEvent(new CustomEvent('boobook-charts')); };
  const deal = (side: 'long' | 'short', word: string, p?: number) => <button className={`ph-deal ${side}`} aria-label={`${word} ${label}: plan it on the chart`} onClick={() => void planMarket(name, side)}><span>{word}</span><b className="mono">{p === undefined ? '' : p.toFixed(dp)}</b></button>;
  return (
    <div className="ph-row" onContextMenu={(e) => marketMenu(e, name)}>
      <button className="ph-open" aria-label={`Open the ${label} chart`} onClick={open}>
        <span className="ph-name"><MarketIcon name={name} />{label}</span>
        <Spark name={name} price={own} dir={dir} />
        <span className={`mono ph-chg ${dir}`}>{ch === null ? '' : `${ch >= 0 ? '▲' : '▼'} ${Math.abs(ch).toFixed(2)}%`}</span>
      </button>
      <div className="ph-side">
        <div className="ph-facts">{range && !share ? <><span>High <b className="mono">{range[0].toFixed(dp)}</b></span><span>Low <b className="mono">{range[1].toFixed(dp)}</b></span></> : <span />}
          <button className="ph-more" aria-label={`More for ${label}`} onClick={(e) => marketMenu(e, name)}>⋯</button></div>
        {share || replay || digits === undefined ? <button className="ph-deal one" onClick={open}><span>{share ? 'Last close' : replay ? 'Replay is on' : 'Not on this feed'}</span><b className="mono">{price === undefined ? '' : price.toFixed(share ? shareDigits(price) : dp)}</b></button>
          : <div className="ph-deals">{deal('short', 'Sell', quote?.bid)}{deal('long', 'Buy', quote?.ask)}</div>}
        {quote && !share && !replay && <div className="ph-spread">Spread <b className="mono">{spreadWords(quote, dp)}</b></div>}
      </div>
    </div>
  );
}

export function PhoneMarkets({ onChart }: { onChart: () => void }) {
  const list = useStore((s) => s.settings.watchlist), listName = useStore((s) => s.settings.listName) || 'Favourites', others = useStore((s) => s.settings.otherLists) || [];
  const current = useStore((s) => s.workspace.panels[s.active].symbol), closes = useShareCloses(list), [all, setAll] = useState(false), [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const names = list.filter((n) => !isShareSymbol(n)).slice(0, 48).join(',');
  useEffect(() => { // the server already has these prices streaming, so asking costs the broker nothing
    if (all || !names) return; let on = true, t = 0;
    const go = async () => { if (!document.hidden) { try { const q = await get<Record<string, Quote>>(`/api/quotes?symbols=${encodeURIComponent(names)}`); if (on) setQuotes(q); } catch { if (on) setQuotes({}); } } if (on) t = window.setTimeout(go, 1500); };
    void go(); return () => { on = false; window.clearTimeout(t); };
  }, [names, all]);
  return (
    <div className="ph-page">
      <div className="ph-top">
        <div className="group seg" role="group" aria-label="Which markets"><button className={all ? '' : 'on'} onClick={() => setAll(false)}>★ Mine</button><button className={all ? 'on' : ''} onClick={() => setAll(true)}>All markets</button></div>
        {!all && <select aria-label="Watchlist" value={listName} onChange={(e) => setSettings((s) => { try { switchList(s, e.target.value); } catch (x) { toast((x as Error).message); } })}>{[listName, ...others.map((l) => l.name)].map((n) => <option key={n}>{n}</option>)}</select>}
      </div>
      {all ? <MarketsPanel onPick={onChart} /> : <>
        <ListSections names={list} current={current} row={(n) => <Row name={n} quote={quotes[n]} last={closes[n]} />} />
        {!list.length && <div className="note">This list is empty. Press All markets, then ★ beside the ones you want here.</div>}
        <button className="ph-new" onClick={() => void newCategory()}>＋ New category</button>
      </>}
    </div>
  );
}

// ---- the bottom menu, and the page behind More
const ico = (d: string) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
export type PhoneTab = 'markets' | 'charts' | 'trades' | 'ai' | 'more';
const TABS: [PhoneTab, string, ReactNode][] = [
  ['markets', 'Markets', ico('M4 6h16M4 12h16M4 18h10')],
  ['charts', 'Charts', ico('M7 4v3M7 15v4M5 7h4v8H5zM17 3v4M17 14v6M15 7h4v7h-4z')],
  ['trades', 'Trades', ico('M4 8h13l-3-3M20 16H7l3 3')],
  ['ai', 'AI', ico('M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z')],
  ['more', 'More', ico('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z')],
];
export function PhoneNav({ on, go }: { on: PhoneTab; go: (t: PhoneTab) => void }) {
  const open = useStore((s) => (s.botTrades?.positions || []).filter((p) => p.kind === 'position').length);
  return <nav className="ph-nav only-phone" aria-label="Main menu">{TABS.map(([id, name, icon]) => <button key={id} className={on === id ? 'on' : ''} aria-current={on === id ? 'page' : undefined} onClick={() => go(id)}>{icon}<span>{name}</span>{id === 'trades' && open > 0 && <b className="ph-count" aria-label={`${open} open`}>{open}</b>}</button>)}</nav>;
}
export type MoreGroup = { name: string; items: { label: string; about: string; fn: () => void }[] };
export function PhoneMore({ groups }: { groups: MoreGroup[] }) {
  return <div className="ph-page ph-all">{groups.map((g) => <section key={g.name}><h2>{g.name}</h2>{g.items.map((i) => <button key={i.label} onClick={i.fn}><b>{i.label}</b><span>{i.about}</span></button>)}</section>)}</div>;
}
