// Share one of the Watcher's set-ups on X. It makes the picture and the words; the person checks them and presses Post themselves.
import { useEffect, useMemo, useState } from 'react';
import { POST_MAX, SITE, mayShowPrices, postName, postLength, postLink, postText } from '../../shared/sharepost';
import { formatTime } from '../../shared/sessions';
import type { Tf, WatchSetup } from '../../shared/types';
import { fetchCandles } from './api';
import { toast, useStore } from './store';

const image = (src: string) => new Promise<HTMLImageElement | null>((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
/** A clean picture for a post: the candles as they stood when the set-up was found, and its three prices. 16 by 9, which X shows whole. */
async function draw(s: WatchSetup, digits: number, tz: string, color: { up: string; down: string }): Promise<HTMLCanvasElement> {
  const [all, owl] = await Promise.all([fetchCandles(s.symbol, s.tf as Tf, { to: s.time, count: 110 }), image('/icon-192.png')]), k = all.filter((c) => c.time <= s.time).slice(-90);
  if (k.length < 20) throw new Error('There are not enough candles to draw this one. The words still work.');
  await document.fonts?.load('600 30px "Boobook Sans"').catch(() => undefined);
  const W = 1600, H = 900, top = 104, foot = 132, axis = 150, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!, font = (w: number, px: number) => { g.font = `${w} ${px}px "Boobook Sans", "Segoe UI", sans-serif`; }, long = s.direction === 'long';
  const marks = ([['Objective', s.target, '#3ee08f'], ['Entry area', s.entry, '#ffffff'], [long ? 'Wrong below' : 'Wrong above', s.invalidation, '#ff6b81']] as [string, number | undefined, string][]).filter((m): m is [string, number, string] => m[1] !== undefined);
  const hi = Math.max(...k.map((x) => x.high), ...marks.map((m) => m[1])), lo = Math.min(...k.map((x) => x.low), ...marks.map((m) => m[1])), a = top + 34, b = H - foot - 30, y = (v: number) => a + ((hi - v) / (hi - lo || 1)) * (b - a), right = W - axis, st = (right - 24) / (k.length + 8);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.textBaseline = 'middle'; g.fillStyle = '#fff';
  font(600, 46); g.fillText(s.symbol, 32, top / 2); let x = 32 + g.measureText(s.symbol).width + 22;
  font(600, 26); const side = s.direction.toUpperCase(), w = g.measureText(side).width + 30; g.fillStyle = long ? '#0f8a5f' : '#b3263e'; g.fillRect(x, top / 2 - 22, w, 44); g.fillStyle = '#fff'; g.fillText(side, x + 15, top / 2 + 1); x += w + 22;
  font(500, 30); g.fillText(`${s.tf === 'D' ? 'Daily' : s.tf === 'W' ? 'Weekly' : s.tf} chart${s.grade ? `   Grade ${s.grade}, ${s.met} of ${s.of}` : ''}`, x, top / 2);
  g.textAlign = 'right'; font(600, 34); g.fillText('Boobook', W - 32, top / 2); if (owl) g.drawImage(owl, W - 32 - g.measureText('Boobook').width - 64, top / 2 - 25, 50, 50); g.textAlign = 'left';
  g.fillStyle = '#4a5570'; g.fillRect(0, top, W, 1); g.fillRect(0, H - foot, W, 1);
  k.forEach((q, i) => { const cx = Math.round(24 + (i + 0.5) * st), up = q.close >= q.open, bw = Math.max(3, Math.round(st * 0.68)); g.fillStyle = up ? color.up : color.down; g.fillRect(cx - 1, y(q.high), 2, Math.max(1, y(q.low) - y(q.high))); g.fillRect(cx - bw / 2, y(Math.max(q.open, q.close)), bw, Math.max(2, Math.abs(y(q.open) - y(q.close)))); });
  // names sit at the right, pushed apart if two prices are close
  const at = marks.map((m) => y(m[1])).map((v, i, v0) => (i && v - v0[i - 1] < 34 && v >= v0[i - 1] ? v0[i - 1] + 34 : v));
  marks.forEach(([, v, col], i) => { g.strokeStyle = col; g.lineWidth = 2; g.setLineDash([10, 8]); g.beginPath(); g.moveTo(24 + st * (k.length - 12), y(v)); g.lineTo(right, y(v)); g.stroke(); g.setLineDash([]); g.fillStyle = col; g.fillRect(right, at[i] - 16, axis - 8, 32); g.fillStyle = '#000'; font(600, 24); g.fillText(v.toFixed(digits), right + 10, at[i] + 1); });
  const f = H - foot; let px = 32; for (const [name, v, col] of marks) { g.fillStyle = col; g.fillRect(px, f + 24, 4, 78); g.fillStyle = '#fff'; font(500, 26); g.fillText(name, px + 18, f + 42); font(600, 38); g.fillText(v.toFixed(digits), px + 18, f + 84); px += Math.max(g.measureText(v.toFixed(digits)).width, 150) + 76; }
  g.textAlign = 'right'; font(500, 25); g.fillText(`Found ${formatTime(s.time, tz)}`, W - 32, f + 34); g.fillText(SITE.replace('https://', ''), W - 32, f + 67); g.fillText('Chart information, not advice', W - 32, f + 100);
  return c;
}

export function ShareX({ s, digits, onClose }: { s: WatchSetup; digits: number; onClose: () => void }) {
  const tz = useStore((x) => x.settings.timezone), colors = useStore((x) => x.settings.colors), [text, setText] = useState(() => postText(s, digits)), [pic, setPic] = useState<{ url: string; blob: Blob } | null>(null), [bad, setBad] = useState(''), [copied, setCopied] = useState(false);
  const priced = mayShowPrices(s), name = postName(s.symbol), n = postLength(text), long = n > POST_MAX;
  useEffect(() => {
    let on = true; if (!priced) return;
    draw(s, digits, tz, colors).then((c) => c.toBlob((blob) => { if (on && blob) setPic({ url: c.toDataURL('image/png'), blob }); }, 'image/png')).catch((e) => { if (on) setBad(String(e.message || e)); });
    return () => { on = false; };
  }, [s.id]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const file = useMemo(() => pic && new File([pic.blob], `boobook-${s.symbol.toLowerCase()}-${s.tf}.png`, { type: 'image/png' }), [pic]);
  const phone = useMemo(() => !!file && matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [file] }), [file]); // a phone can hand the picture straight to the X app
  const copy = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': pic!.blob })]); setCopied(true); toast('Picture copied. Paste it into your post.'); } catch { toast('This browser would not copy the picture. Save it instead.'); } };
  const save = () => { const a = document.createElement('a'); a.href = pic!.url; a.download = file!.name; a.click(); };
  return <div className="modal-back" onClick={(e) => { e.stopPropagation(); onClose(); }}>
    <div className="modal shx" role="dialog" aria-label={`Share ${name} on X`} onClick={(e) => e.stopPropagation()}>
      <div className="row"><h2>Share {name} on X</h2><span className="spacer" /><button onClick={onClose}>Close</button></div>
      <div className={`shx-body${priced ? '' : ' words'}`}>
        <div>{!priced ? <p>Share prices here come from Yahoo Finance and are for your own use only, so a post about a share has words and no picture or prices.</p> : pic ? <img src={pic.url} alt={`The ${name} ${s.tf} chart with the set-up drawn on it`} /> : <p>{bad || 'Making the picture…'}</p>}</div>
        <div>
          <label>Your post<textarea value={text} rows={9} onChange={(e) => setText(e.target.value)} /></label>
          <div className={`shx-n${long ? ' bad' : ''}`}>{n} of {POST_MAX}{long ? ': too long for a standard post' : ''}</div>
          <div className="shx-go">
            {phone ? <button className="primary" onClick={() => { void navigator.share({ files: [file!], text }).catch(() => undefined); }}>Share with the picture</button> : pic && <button className={copied ? '' : 'primary'} onClick={copy}>{copied ? '✓ Picture copied' : '1. Copy the picture'}</button>}
            <a className={`shx-x${copied || !pic ? ' primary' : ''}`} href={postLink(text)} target="_blank" rel="noreferrer">{pic && !phone ? '2. Open X with the words' : 'Open X with the words'}</a>
            {pic && <button onClick={save}>Save the picture</button>}
          </div>
          <p>{pic && !phone ? 'In X, click in the post and press Ctrl+V (Cmd+V on a Mac) to add the picture. ' : ''}Nothing is posted until you press Post there. Your balance, trades and web address are not included.</p>
          <p>In Australia, sharing trade ideas in public can count as giving financial advice, which needs a licence, even with “not advice” on it. <a href="https://asic.gov.au/regulatory-resources/financial-services/giving-financial-product-advice/discussing-financial-products-and-services-online/" target="_blank" rel="noreferrer">What ASIC says</a></p>
        </div>
      </div>
    </div>
  </div>;
}
