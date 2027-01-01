import { SECTIONS } from '../../shared/markets';
import { ASX_INDUSTRIES, asxPick, cleanSectors, sectorWord } from '../../shared/watchsectors';
import { Fold } from './Fold';
import { setSettings, useStore } from './store';

/** Which sectors the AI Watcher is kept inside. Nothing chosen = it looks everywhere. */
export function WatchSectors() {
  const saved = useStore((s) => s.settings.ai.watchSectors), only = useStore((s) => s.settings.ai.watchOnly || ''), yahoo = useStore((s) => s.settings.companyYahoo === true), scan = useStore((s) => s.settings.grade.allMarkets);
  const picks = cleanSectors(saved), words = picks.map(sectorWord);
  const flip = (p: string) => setSettings((s) => { const had = cleanSectors(s.ai.watchSectors); s.ai.watchSectors = had.includes(p) ? had.filter((x) => x !== p) : [...had, p]; });
  const pill = (p: string, label: string, off = false) => <button key={p} className={picks.includes(p) ? 'on' : ''} aria-pressed={picks.includes(p)} disabled={off && !picks.includes(p)} onClick={() => flip(p)}>{label}</button>;
  const asx = picks.some((p) => p.startsWith('asx:'));
  return (
    <Fold id="sectors" title="Sectors the AI looks in" sum={only ? `${only} only` : !picks.length ? 'Everywhere' : words.length > 2 ? `${words.length} chosen` : words.join(', ')}>
      {only && <div className="warnline">The Watcher is staying on {only} only, and that comes first. <button onClick={() => setSettings((s) => { s.ai.watchOnly = ''; })}>Use sectors instead</button></div>}
      <div>{picks.length ? <>Every look stays inside: <b>{words.join(', ')}</b>.</> : 'Nothing chosen, so it looks everywhere. Press the ones you trade.'}</div>
      <div className="ws-set" role="group" aria-label="Markets at your broker"><b>At your broker</b><div className="ws-pills">{SECTIONS.map((s) => pill(s, sectorWord(s)))}</div></div>
      <div className="ws-set" role="group" aria-label="ASX industries"><b>ASX shares by industry</b><div className="ws-pills">{ASX_INDUSTRIES.map((s) => pill(asxPick(s), s, !yahoo))}</div></div>
      {!yahoo && <div className="note">ASX industries use Yahoo data, which is switched off. You can switch it on from the Screener.</div>}
      {asx && yahoo && <div className="note">ASX shares use daily and weekly charts, and only ones trading $100,000 a day or more. The whole market is read again once a day.</div>}
      {picks.length > 0 && !scan && !asx && <div className="note">The whole-account scan is off, so only your favourites in these sectors are looked at. It is under Settings, Set-up checklist.</div>}
      {picks.length > 0 && <div className="row"><button onClick={() => setSettings((s) => { s.ai.watchSectors = []; })}>Look everywhere</button></div>}
      <div className="note">This covers looks by itself, straight-away looks, and its own alerts. Asking about one market still works for any market.</div>
    </Fold>);
}
