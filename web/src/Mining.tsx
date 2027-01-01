// Two widgets for following company results on the ASX: the announcements list (straight from the ASX's own public list)
// and the results tracker (the ones you chose to keep, your notes on them, and what the share price did afterwards).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ann, AnnShow } from '../../shared/announcements';
import { TRACK_FILE_MAX, type FollowUp, type TrackEntry } from '../../shared/drilltrack';
import { formatTime } from '../../shared/sessions';
import { shareSymbol } from '../../shared/sharelists';
import { get, send } from './api';
import { IS_DEMO } from './backend';
import { lastAnswer } from './remember';
import { setSymbol, useStore } from './store';
import { AsxLinks, AsxSwitch } from './ShareBits';
import type { WidgetProps } from './Widgets';

interface AnnRow extends Ann { drill: boolean; tracked: boolean }
interface AnnList { show: AnnShow; total: number; readAt: number; rows: AnnRow[]; problem?: string; note?: string; off?: boolean }
interface Tracked extends TrackEntry { after: FollowUp | null }

/** Loads a list now and every so often, with a way to load it again straight after a change. */
function useLoad<T>(url: string, seconds: number) {
  const [d, setD] = useState<T | null>(null), [failed, setFailed] = useState(false), live = useRef(true);
  const reload = useCallback(() => get<T>(url).then((x) => { if (live.current) { setD(x); setFailed(false); } }).catch(() => { if (live.current) setFailed(true); }), [url]);
  useEffect(() => { live.current = true; setD(lastAnswer<T>(url)); reload(); const t = window.setInterval(reload, seconds * 1000); return () => { live.current = false; window.clearInterval(t); }; }, [reload, seconds]);
  return { d, failed, reload };
}
const SHOWS: [AnnShow, string][] = [['drill', 'Drill and assay results'], ['sensitive', 'All price-sensitive'], ['mine', 'My shares only'], ['all', 'Everything']];
const Code = ({ code }: { code: string }) => <button className="wg-link mono" title={`Open ${code} on the chart`} onClick={() => setSymbol(shareSymbol(`${code}.AX`))}>{code}</button>;
const pct = (v: number | null | undefined) => (v == null ? <span className="mono" title="Not known yet">·</span> : <b className={`mono ${v > 0 ? 'up' : v < 0 ? 'down' : ''}`}>{v > 0 ? '+' : ''}{v.toFixed(1)}%</b>);

export function AnnsWidget({ a, face, save }: WidgetProps) {
  const show = (SHOWS.find(([k]) => k === a.opt?.show)?.[0] ?? 'drill') as AnnShow, tz = useStore((s) => s.settings.timezone);
  const { d, failed, reload } = useLoad<AnnList>(`/api/announcements?show=${show}&asx=${useStore((s) => (s.settings.asxAuto ? 1 : 0))}`, 120);
  const [busy, setBusy] = useState('');
  if (!d) return <div className="wg-note">{failed ? 'Could not load the announcements. It will try again.' : 'Loading the ASX announcements…'}</div>;
  if (d.note) return <div className="wg wg-scroll asx-off">{!d.off && face !== 'small' && <p>{d.note}</p>}<AsxLinks />{d.off && <div className="asx-more"><button title="Four short lessons: metres and grade, headlines, resources, and cash" onClick={() => window.dispatchEvent(new CustomEvent('boobook-learn', { detail: 'drill' }))}>How to read a result</button>{!IS_DEMO && <details><summary>Show them here instead</summary><AsxSwitch /></details>}</div>}</div>;
  const track = async (r: AnnRow) => {
    setBusy(r.code + r.id);
    await send('POST', '/api/tracker', { entry: { id: `a-${r.code}-${r.id}`, code: r.code, time: r.time, headline: r.headline, url: r.url, sensitive: r.sensitive } }).catch(() => undefined);
    setBusy(''); reload(); window.dispatchEvent(new Event('boobook-tracker'));
  };
  if (face === 'small') { const n = d.rows[0]; return <div className="wg"><div className="wg-head"><b className="wg-big mono">{d.rows.length}</b><span>{SHOWS.find(([k]) => k === show)![1].toLowerCase()}</span></div>{n && <div className="wg-foot wg-clip"><b className="mono">{n.code}</b> {n.headline}</div>}</div>; }
  return (
    <div className="wg wg-cq">
      <div className="wg-head">
        <label className="wg-pick"><select aria-label="Which announcements to show" value={show} onChange={(e) => save((x) => { x.opt = { ...x.opt, show: e.target.value }; })}>{SHOWS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <span>{d.rows.length} of {d.total} today and the day before</span><span className="spacer" /><button title="Four short lessons: metres and grade, headlines, resources, and cash" onClick={() => window.dispatchEvent(new CustomEvent('boobook-learn', { detail: 'drill' }))}>How to read a result</button>
      </div>
      <div className="wg-scroll">
        {d.rows.map((r) => (
          <div className="wg-ann" key={r.code + r.id}>
            <Code code={r.code} />
            <span className="mono wg-when">{formatTime(r.time, tz)}</span>
            {r.sensitive && <b className="wg-tag" title="The ASX marked this announcement price sensitive">price sensitive</b>}
            <a className="wg-headline" href={r.url} target="_blank" rel="noopener noreferrer" title="Open the announcement on the ASX website">{r.headline}{r.pages ? ` (${r.pages} page${r.pages === 1 ? '' : 's'})` : ''}</a>
            {r.tracked ? <span className="wg-tag">tracked</span> : <button disabled={busy === r.code + r.id} title="Keep this in your results tracker and follow the share price afterwards" onClick={() => track(r)}>Track</button>}
          </div>
        ))}
        {!d.rows.length && <div className="wg-foot">{show === 'mine' ? 'Nothing from the shares you hold or have starred, today or the day before.' : 'Nothing matching, today or the day before.'}</div>}
      </div>
      <div className="wg-foot">{d.problem ? `${d.problem} ` : ''}From the ASX's own announcements list.{show === 'drill' ? ' This view is a match on the headline wording only: it can include things that are not results and miss ones with unusual headlines.' : ''} It does not say whether a result is good. Read the document.</div>
    </div>
  );
}

const day = (t: number) => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(t * 1000));
const readPdf = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('The file could not be read')); r.readAsDataURL(f); });

export function TrackerWidget({ a, face, save }: WidgetProps) {
  const { d, failed, reload } = useLoad<{ entries: Tracked[]; note?: string }>('/api/tracker', 300);
  const [open, setOpen] = useState(''), [adding, setAdding] = useState(false), [msg, setMsg] = useState(''), [over, setOver] = useState(false), [dropped, setDropped] = useState<File | null>(null);
  useEffect(() => { const f = () => { reload(); }; window.addEventListener('boobook-tracker', f); return () => window.removeEventListener('boobook-tracker', f); }, [reload]);
  if (!d) return <div className="wg-note">{failed ? 'Could not load your tracker. It will try again.' : 'Loading your tracker…'}</div>;
  if (d.note) return <div className="wg-note">{d.note}</div>;
  const codes = [...new Set(d.entries.map((e) => e.code))].sort(), only = codes.includes(String(a.opt?.code)) ? String(a.opt?.code) : '';
  const rows = d.entries.filter((e) => !only || e.code === only);
  const put = async (entry: Partial<TrackEntry>, file?: File | null) => {
    setMsg('');
    try {
      if (file && file.type !== 'application/pdf') throw new Error('Only PDF documents can be uploaded');
      if (file && file.size > TRACK_FILE_MAX) throw new Error('That PDF is bigger than 8 MB');
      const r = await send<{ ok: boolean; error?: string; entry?: TrackEntry }>('POST', '/api/tracker', { entry, ...(file ? { pdf: await readPdf(file), pdfName: file.name } : {}) });
      if (!r.ok) throw new Error(r.error || 'It could not be saved');
      await reload(); return r.entry ?? null;
    } catch (e) { setMsg((e as Error).message); return null; }
  };
  const remove = async (e: Tracked) => { await send('POST', '/api/tracker/delete', { id: e.id }).catch(() => undefined); setOpen(''); reload(); window.dispatchEvent(new Event('boobook-tracker')); };
  if (face === 'small') { const n = rows[0]; return <div className="wg"><div className="wg-head"><b className="wg-big mono">{rows.length}</b><span>result{rows.length === 1 ? '' : 's'} tracked</span></div>{n && <div className="wg-foot wg-clip"><b className="mono">{n.code}</b> {pct(n.after?.now)} since {day(n.time)}</div>}</div>; }
  return (
    <div className={`wg wg-cq${over ? ' wg-drop' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (!f) return; e.preventDefault(); setOver(false); setAdding(true); setDropped(f); }}>
      <div className="wg-head">
        <label className="wg-pick"><select aria-label="Which company to show" value={only} onChange={(e) => save((x) => { x.opt = { ...x.opt, code: e.target.value }; })}><option value="">All companies</option>{codes.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
        <span>{rows.length} tracked</span><span className="spacer" />
        <button title="Four short lessons: metres and grade, headlines, resources, and cash" onClick={() => window.dispatchEvent(new CustomEvent('boobook-learn', { detail: 'drill' }))}>How to read a result</button>
        <button onClick={() => { setAdding(!adding); setMsg(''); }}>{adding ? 'Close' : 'Add your own'}</button>
      </div>
      {adding && <AddOwn file={dropped} onDone={async (entry, file) => { if (await put(entry, file)) { setAdding(false); setDropped(null); } }} />}
      {msg && <div className="wg-foot down" role="alert">{msg}</div>}
      <div className="wg-scroll">
        {rows.length > 0 && <div className="wg-trk wg-trk-head"><span>Company</span><span>Announced</span><span className="wg-headline">Result</span><span title="Change from the close before the announcement to the close of the first day it could be traded">1 day</span><span title="To the close 5 trading days later">1 week</span><span title="To the close 21 trading days later">1 month</span><span title="To the latest close">Now</span></div>}
        {rows.map((e) => (
          <div key={e.id} className="wg-trk-item">
            <div className="wg-trk" role="button" tabIndex={0} title="Show your notes" onClick={() => setOpen(open === e.id ? '' : e.id)} onKeyDown={(k) => { if (k.key === 'Enter') setOpen(open === e.id ? '' : e.id); }}>
              <span onClick={(c) => c.stopPropagation()}><Code code={e.code} /></span>
              <span className="mono">{day(e.time)}</span>
              <span className="wg-headline">{e.rating ? `${'★'.repeat(e.rating)} ` : ''}{e.project ? `${e.project}: ` : ''}{e.headline}</span>
              {e.after ? <>{pct(e.after.day)}{pct(e.after.week)}{pct(e.after.month)}{pct(e.after.now)}</> : <span className="wg-nop">no price found</span>}
            </div>
            {open === e.id && <Edit e={e} onSave={(x, f) => put(x, f)} onRemove={() => remove(e)} />}
          </div>
        ))}
        {!rows.length && <div className="wg-foot">Found a result worth following? Press "Add your own" or drop its PDF here, and Boobook follows the share price from that day.</div>}
      </div>
      {rows.length > 0 && <div className="wg-foot">Price changes are worked out from daily closes, measured from the last close before the announcement could be traded. A dot means that day has not closed yet. Your notes and PDFs stay on your own server.</div>}
    </div>
  );
}

const todayIso = () => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); return p; };
/** Midday Sydney time on a typed date: a result you add yourself counts from that day's trading. */
const noonOn = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return y && m && d ? Math.floor(Date.UTC(y, m - 1, d, 2, 0) / 1000) : Math.floor(Date.now() / 1000); };

function AddOwn({ file, onDone }: { file: File | null; onDone: (e: Partial<TrackEntry>, f: File | null) => void }) {
  const [code, setCode] = useState(''), [date, setDate] = useState(todayIso()), [headline, setHeadline] = useState(file ? file.name.replace(/\.pdf$/i, '') : ''), [pdf, setPdf] = useState<File | null>(file);
  useEffect(() => { if (file) { setPdf(file); setHeadline((h) => h || file.name.replace(/\.pdf$/i, '')); } }, [file]);
  return (
    <form className="wg-form wg-sep" onSubmit={(e) => { e.preventDefault(); onDone({ code, time: noonOn(date), headline }, pdf); }}>
      <label>ASX code<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. NST" maxLength={6} required /></label>
      <label>Date announced<input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} required /></label>
      <label className="wg-span">Headline<input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="What the result was" maxLength={200} required /></label>
      <label className="wg-span">PDF (optional, up to 8 MB)<input type="file" accept="application/pdf" onChange={(e) => setPdf(e.target.files?.[0] ?? null)} />{pdf && <span>{pdf.name}</span>}</label>
      <button type="submit">Save to tracker</button>
    </form>
  );
}

function Edit({ e, onSave, onRemove }: { e: Tracked; onSave: (x: Partial<TrackEntry>, f?: File | null) => Promise<unknown>; onRemove: () => void }) {
  const [project, setProject] = useState(e.project), [intercepts, setIntercepts] = useState(e.intercepts), [note, setNote] = useState(e.note), [rating, setRating] = useState(e.rating);
  const [pdf, setPdf] = useState<File | null>(null), [saved, setSaved] = useState(false), [sure, setSure] = useState(false);
  const f = e.after;
  return (
    <form className="wg-form wg-edit" onSubmit={async (x) => { x.preventDefault(); setSaved(!!(await onSave({ ...e, project, intercepts, note, rating }, pdf))); setPdf(null); }}>
      <label>Project<input value={project} onChange={(x) => { setProject(x.target.value); setSaved(false); }} placeholder="e.g. Kopsa West" maxLength={80} /></label>
      <label>Your rating<select value={rating} onChange={(x) => { setRating(Number(x.target.value)); setSaved(false); }}>{[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n ? `${n} star${n === 1 ? '' : 's'}` : 'Not rated'}</option>)}</select></label>
      <label className="wg-span">Key intercepts, as you read them<textarea value={intercepts} onChange={(x) => { setIntercepts(x.target.value); setSaved(false); }} placeholder="e.g. 42 m at 3.1 g/t gold from 18 m" maxLength={1000} rows={2} /></label>
      <label className="wg-span">Your notes<textarea value={note} onChange={(x) => { setNote(x.target.value); setSaved(false); }} maxLength={2000} rows={2} /></label>
      <label className="wg-span">{e.file ? 'Replace the PDF' : 'Attach a PDF (up to 8 MB)'}<input type="file" accept="application/pdf" onChange={(x) => { setPdf(x.target.files?.[0] ?? null); setSaved(false); }} /></label>
      <div className="wg-span wg-row">
        <button type="submit">Save</button>{saved && <b className="up">Saved</b>}
        {e.url && <a href={e.url} target="_blank" rel="noopener noreferrer">ASX announcement</a>}
        {e.file && <a href={`/api/tracker/file?id=${encodeURIComponent(e.id)}`} target="_blank" rel="noopener noreferrer">Your PDF ({e.file.name})</a>}
        <span className="spacer" />
        {sure ? <><b>Remove it and its PDF?</b><button type="button" onClick={onRemove}>Yes, remove</button><button type="button" onClick={() => setSure(false)}>Keep</button></> : <button type="button" onClick={() => setSure(true)}>Remove</button>}
      </div>
      <div className="wg-span wg-foot">{f?.base != null ? `Measured from the close of ${f.base} on ${f.baseDate!.split('-').reverse().join('/')}.${f.lastDate ? ` Latest close used: ${f.lastDate.split('-').reverse().join('/')}.` : ' It has not traded since the announcement yet.'}` : 'No daily prices were found for this code, so the price follow-up is blank.'}</div>
    </form>
  );
}
