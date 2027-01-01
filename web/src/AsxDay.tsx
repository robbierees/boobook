// The whole ASX in one look, and the shares about to go ex-dividend.
import { useState } from 'react';
import { dayWords, type AsxDayView, type DayMover } from '../../shared/asxday';
import { centsWords, type DivList } from '../../shared/divs';
import { YAHOO_OFF } from '../../shared/yahoo';
import { useLive, Waiting } from './analyticsKit';
import { money, price } from './AsxList';
import { IS_DEMO } from './backend';
import { YahooSwitch } from './ShareBits';
import { setSymbol } from './store';

const pc = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`, tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : ''), n = (v: number) => v.toLocaleString('en-AU');
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }), shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
/** The note that stands in when share prices are off, or on the try-it site. */
const Off = ({ what }: { what: string }) => <div className="wg"><p className="mc-say">{IS_DEMO ? `On your own copy this shows ${what}. Share prices are not shown on this try-it site.` : `This shows ${what}. It needs share prices.`}</p>{!IS_DEMO && <YahooSwitch />}</div>;
const Code = ({ s }: { s: { symbol: string; name: string } }) => <button className="bo-sh" title={`${s.name}: open on the chart`} onClick={() => setSymbol(s.symbol)}><b>{s.symbol.slice(1, -3)}</b></button>;

export function AsxDayWidget() {
  const d = useLive<AsxDayView>('/api/macro/asxday', 60), [dollar, setDollar] = useState(true);
  if (d?.note === YAHOO_OFF || IS_DEMO) return <Off what="how many ASX shares rose and fell, which industries led and the biggest moves" />;
  if (!d) return <Waiting rows={6} />;
  const v = d.view; if (!v) return <div className="wg"><p className="mc-say">{d.error ? 'The ASX figures could not be read just now. This tries again by itself.' : 'Reading the whole ASX. This is ready in about half a minute.'}</p></div>;
  const all = v.up + v.down + v.same, most = Math.max(0.5, ...v.sectors.map((s) => Math.abs(s.typical))), m = dollar ? v.dollar : v.any;
  const list = (title: string, r: DayMover[]) => <div className="ad-list"><h3>{title}</h3>{r.map((x) => <div key={x.symbol} className="ad-m"><Code s={x} /><span title={x.name}>{x.name}</span><em title={`${money(x.value)} traded`}>{price(x.price)}</em><b className={tone(x.pct)}>{pc(x.pct)}</b></div>)}{!r.length && <p>None.</p>}</div>;
  const edge = (title: string, count: number, r: DayMover[]) => <div className="ad-edge"><span><b>{n(count)}</b> {title}</span><span className="ad-codes">{r.map((x) => <Code key={x.symbol} s={x} />)}</span></div>;
  return <div className="wg ad">
    <div className="ad-a">
      <p className="ad-say">{d.index?.day === v.day && <><b className={tone(d.index.pct)}>ASX 200 {pc(d.index.pct, 2)}</b> to {d.index.level.toLocaleString('en-AU', { maximumFractionDigits: 1 })}. </>}{dayWords(v)}</p>
      <p>{longDay(v.day)}{d.open ? ', so far. Prices are about 20 minutes old.' : ', at the close.'}</p>
      <div className="ad-split" role="img" aria-label={`${v.up} rose, ${v.same} did not change, ${v.down} fell`}><i className="u" style={{ flexGrow: v.up }} /><i style={{ flexGrow: v.same }} /><i className="d" style={{ flexGrow: v.down }} /></div>
      <div className="ad-nums"><span><b>{n(v.up)}</b> rose</span><span><b>{n(v.same)}</b> no change</span><span><b>{n(v.down)}</b> fell</span></div>
      {edge('touched a 52-week high', v.highN, v.highs)}{edge('touched a 52-week low', v.lowN, v.lows)}
      <p className="ad-foot">{n(all)} shares traded, {n(v.idle)} did not. Industries and moves count shares with $100,000 or more traded. No ETFs or bank hybrids. Groups are Yahoo’s, not the official S&P ones.</p>
    </div>
    <div className="ad-b"><h3>Industries <span>how the middle share did</span></h3>{v.sectors.map((s) => <div key={s.name} className="ad-s" title={`${s.up} of ${s.n} rose`}><span>{s.name}</span><div className="ad-bar"><i className={s.typical < 0 ? 'd' : 'u'} style={{ width: `${(50 * Math.abs(s.typical)) / most}%`, [s.typical < 0 ? 'right' : 'left']: '50%' }} /></div><b className={tone(s.typical)}>{pc(s.typical)}</b><em>{s.up} of {s.n} up</em></div>)}</div>
    <div className="ad-c"><div className="ad-pick"><h3>Biggest moves</h3><span className="seg"><button className={dollar ? '' : 'on'} aria-pressed={!dollar} onClick={() => setDollar(false)}>Any price</button><button className={dollar ? 'on' : ''} aria-pressed={dollar} onClick={() => setDollar(true)}>$1 and over</button></span></div><div className="ad-two">{list('Up', m.up)}{list('Down', m.down)}</div></div>
  </div>;
}

export function DividendsWidget() {
  const d = useLive<DivList>('/api/macro/divs', 60);
  if (d?.note === YAHOO_OFF || IS_DEMO) return <Off what="the ASX shares about to go ex-dividend and how much they pay" />;
  if (!d || !d.rows) return <Waiting rows={6} />;
  const wait = !d.at || (d.reading && !d.rows.length), days = [...new Set(d.rows.map((r) => r.ex))];
  return <div className="wg dv">
    {wait ? <p className="mc-say">{d.reading ? 'Reading the dates, one share at a time. This takes about four minutes, once a day.' : 'The dates are read after the ASX list, once a day.'}</p> : <>
      <p className="mc-say">{d.rows.length ? `${d.rows.length} ${d.rows.length === 1 ? 'date' : 'dates'} announced. To be paid, you must own the share before the date shown.` : 'No dates have been announced yet.'}</p>
      {days.map((day) => <section key={day}><h3>{shortDay(day)}</h3>{d.rows.filter((r) => r.ex === day).map((r) => <div key={r.ticker} className="dv-r"><Code s={{ symbol: `$${r.ticker}`, name: r.name }} /><span title={r.name}>{r.name}{r.ticker.length > 6 ? ' (hybrid)' : ''}</span><b>{r.amount ? centsWords(r.amount) : 'Amount not given'}</b><em>{r.pct ? `${r.pct.toFixed(1)}% of price` : ''}</em>{r.odd && <p>Not its usual size{r.usual ? ` (${centsWords(r.usual)})` : ''}. It may be a special or a one-off. Read the announcement.</p>}</div>)}</section>)}
      <p className="ad-foot">A share usually opens lower on the day, by about the dividend, so buying just to collect it seldom pays. The % is this one payment, not a year’s. Franking is not given here: look in the announcement. Dates come from Yahoo, for shares that already pay{d.asked ? ` (${d.asked} checked)` : ''}. ETFs are not covered. Most companies announce in February and August. Check the date in the company’s announcement before you act on it.</p></>}
  </div>;
}
