// Small share pieces used around the app: the details tag on a share chart, and last closes for shares kept in a watchlist.
import { useEffect, useState } from 'react';
import { ANN_LISTS, asxPage } from '../../shared/announcements';
import { bigMoney, detailLine, type ShareDetails } from '../../shared/sharedetails';
import { isShareSymbol, shareName, tickerOf } from '../../shared/sharelists';
import { fetchCandles, get } from './api';
import { IS_DEMO } from './backend';
import { saveNote, useNote } from './notes';
import { askText, setSettings, toast, useStore } from './store';
import { YAHOO_TERMS } from '../../shared/yahoo';

/** Pages on the ASX's own website, for the person to open. Used wherever the app is not reading that site itself. */
/** Links for a person to press. Nothing here is fetched: Market Index and the ASX both forbid programs reading their sites. */
export function AsxLinks({ code }: { code?: string }) {
  const a = (href: string, t: string) => <a href={href} target="_blank" rel="noreferrer">{t}</a>;
  return <span className="asx-links">{code && a(asxPage(code), `${code.replace('.AX', '')} on the ASX site`)}{a(ANN_LISTS.today, 'Today’s announcements')}{a(ANN_LISTS.previous, 'The day before')}{code ? a(`https://www.marketindex.com.au/asx/${code.replace('.AX', '').toLowerCase()}`, `${code.replace('.AX', '')} on Market Index`) : a('https://www.marketindex.com.au/asx/announcements', 'Market Index')}</span>;
}
/** The one switch for everything that comes from Yahoo Finance. Off in every new copy: what it means is shown, and has to be ticked, before it goes on. */
export function YahooSwitch() {
  const on = useStore((s) => s.settings.companyYahoo === true), [read, setRead] = useState(false); if (IS_DEMO) return null;
  const turn = (v: boolean) => { setSettings((s) => { s.companyYahoo = v; }); setRead(false); };
  if (on) return <label className="co-switch"><input type="checkbox" checked onChange={() => turn(false)} /><span><b>Share prices and company figures from Yahoo Finance</b><br />On. Share charts, penny shares, the whole-market screener, cash flow, debt, reporting dates and the VIX use it. For your own use only: Yahoo’s terms do not allow programs to collect its data. Untick to stop.</span></label>;
  return <div className="ya">
    <b>Share prices and company figures from Yahoo Finance</b>
    <p>Gives you share charts, penny shares, the whole-market screener, cash flow and debt, reporting dates and the VIX. Before you switch it on:</p>
    <ul>{YAHOO_TERMS.map((t) => <li key={t}>{t}</li>)}</ul>
    <label><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />I have read this, and it is my decision.</label>
    <button className="primary" disabled={!read} onClick={() => turn(true)}>Switch on Yahoo Finance</button>
  </div>;
}
/** The switch for reading the ASX's website. Off in every new copy. */
export function AsxSwitch() {
  const on = useStore((s) => s.settings.asxAuto === true); if (IS_DEMO) return null;
  return <label className="co-switch"><input type="checkbox" checked={on} onChange={(e) => { const v = e.target.checked; setSettings((s) => { s.asxAuto = v; }); }} /><span><b>Read the ASX’s website automatically</b><br />Brings in announcements, company pages and the list of every ASX company. The ASX’s terms do not allow programs to read its site without its written permission, so switch this on only once you have that. Without it you get links instead.</span></label>;
}

const detailCache = new Map<string, ShareDetails | null>();
/** The tag in a share chart's header: name, sector, company value and yield. Click it for the full details. */
export function ShareTag({ symbol }: { symbol: string }) {
  const ticker = tickerOf(symbol);
  const [d, setD] = useState<ShareDetails | null>(detailCache.get(ticker) ?? null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false); setD(detailCache.get(ticker) ?? null);
    if (IS_DEMO || detailCache.has(ticker)) return;
    let alive = true;
    get<ShareDetails & { error?: string }>(`/api/share?${new URLSearchParams({ ticker })}`).then((x) => { const v = x.error ? null : x; detailCache.set(ticker, v); if (alive) setD(v); }).catch(() => undefined);
    return () => { alive = false; };
  }, [ticker]);
  const line = d ? detailLine(d) : '';
  const row = (k: string, v: string | number | undefined | null) => (v === undefined || v === null || v === '' ? null : <div className="row"><span>{k}</span><b className="mono">{v}</b></div>);
  return (
    <span className="share-wrap">
      <button className="share-tag" title="A share chart from the free price source, not your broker: daily and weekly candles, at the prices that traded (adjusted for splits only), up to half an hour old. You cannot trade it from here. Click for details." onClick={(e) => { e.stopPropagation(); setOpen((x) => !x); }}>
        {d?.name || shareName(ticker) || 'Share'} · daily prices{line ? ` · ${line}` : ''}
      </button>
      {open && (
        <div className="share-card" onClick={(e) => e.stopPropagation()}>
          <div className="row"><b>{ticker}</b><button onClick={() => { setOpen(false); window.dispatchEvent(new Event('boobook-company')); }}>Company research</button><button onClick={() => setOpen(false)}>Close</button></div>
          {!d && <div className="note">{IS_DEMO ? 'Share details need your own copy of Boobook.' : 'No details for this share right now.'}</div>}
          {d && (<>
            {row('Name', d.name)}{row('Exchange', d.exchange)}{row('Sector', d.sector)}{d.industry && d.industry !== d.sector ? row('Industry', d.industry) : null}
            {row('Company value', d.marketCap ? `${bigMoney(d.marketCap)} ${d.currency || ''}` : undefined)}
            {row('Price to earnings', d.pe?.toFixed(1))}{row('Earnings per share', d.eps?.toFixed(2))}
            {row('Dividend yield', d.yieldPct ? `${d.yieldPct.toFixed(2)}%` : undefined)}
            {d.lastDividend && row('Last dividend', `${d.lastDividend.amount.toFixed(4)} ${d.lastDividend.currency || ''}`)}
            {row('Ex-dividend date', d.lastDividend?.exDate?.split('-').reverse().join('/'))}{row('Paid on', d.lastDividend?.payDate?.split('-').reverse().join('/'))}
            {row('Franking', d.lastDividend?.frankingPct !== undefined ? `${d.lastDividend.frankingPct}%` : undefined)}
            {row('Dividends in the last year', d.dividendsLastYear)}
            {row('52-week high', d.high52?.toFixed(2))}{row('52-week low', d.low52?.toFixed(2))}
            {/\.AX$/.test(ticker) && !d.announcements && <AsxLinks code={ticker} />}
            {d.announcements && d.announcements.length > 0 && (<>
              <div><b>Latest company announcements</b></div>
              {d.announcements.map((n, i) => <div key={i} className="ann"><span className="mono">{n.date.split('-').reverse().join('/')}</span> {n.priceSensitive ? <b title="Marked price sensitive by the exchange">⚑ </b> : null}{n.headline}</div>)}
            </>)}
            <div className="note">From the {d.source}. {d.note || ''} Earnings dates are not available from a free source. Information only, not advice.</div>
          </>)}
        </div>
      )}
    </span>
  );
}

const closeCache = new Map<string, { at: number; price: number; prev: number }>();
/** Last daily close and the one before it for every share in a list, so a watchlist can show shares beside live markets. */
export function useShareCloses(list: string[]): Record<string, { price: number; prev: number }> {
  const shares = list.filter(isShareSymbol).join(',');
  const [, bump] = useState(0);
  useEffect(() => {
    let alive = true;
    for (const s of shares ? shares.split(',') : []) {
      const hit = closeCache.get(s);
      if (hit && Date.now() - hit.at < 15 * 60 * 1000) continue;
      fetchCandles(s, 'D', { count: 3 }).then((c) => { if (c.length < 2) return; closeCache.set(s, { at: Date.now(), price: c[c.length - 1].close, prev: c[c.length - 2].close }); if (alive) bump((n) => n + 1); }).catch(() => undefined);
    }
    return () => { alive = false; };
  }, [shares]);
  const out: Record<string, { price: number; prev: number }> = {};
  for (const s of shares ? shares.split(',') : []) { const h = closeCache.get(s); if (h) out[s] = h; }
  return out;
}

/** Your own note on a market, in the chart header. Click to write, change or clear it. */
export function NoteTag({ symbol }: { symbol: string }) {
  const note = useNote(symbol);
  return (
    <button className={`note-tag${note ? ' has' : ''}`} aria-label={note ? undefined : `Add a note on ${symbol.replace(/^\$/, '')}`} title={note ? `${note}\n\nClick to change or clear your note.` : `Add a note on ${symbol.replace(/^\$/, '')}. It shows here whenever you open this market, and your AI can read it.`}
      onClick={async (e) => { e.stopPropagation(); const t = await askText(`Your note on ${symbol.replace(/^\$/, '')} (leave blank to clear)`, note, 'Save'); if (t !== null) saveNote(symbol, t).catch((err) => toast(String(err.message))); }}>
      {note ? `✎ ${note}` : '✎'}
    </button>
  );
}
