import { useEffect, useState } from 'react';
import { formatTime } from '../../shared/sessions';
import { get, send } from './api';
import { askConfirm, toast, useStore } from './store';

interface View { available: boolean; on: boolean; account: boolean; asked: { at: number; what: string }[]; node: string; file: string; data?: string; tools: number }
const quoted = (s: string) => (/[\s&()]/.test(s) ? `"${s}"` : s);

/** Lets the owner's own AI program read this Boobook. Off until switched on, reading only, and only on this computer. */
export function OwnAi() {
  const [v, setV] = useState<View | null>(null), tz = useStore((x) => x.settings.timezone), on = !!v?.on;
  useEffect(() => { let here = true; const load = () => get<View>('/api/reader').then((x) => { if (here && typeof x.on === 'boolean') setV(x); }).catch(() => { /* older server, or the try-it site */ }); void load(); if (!on) return () => { here = false; }; const t = setInterval(load, 5000); return () => { here = false; clearInterval(t); }; }, [on]);
  if (!v?.available) return null;
  const set = async (x: { on?: boolean; account?: boolean }) => { try { setV(await send<View>('POST', '/api/reader', x)); } catch (e) { toast(`Not changed: ${(e as Error).message}`); } };
  const copy = async (text: string, said: string) => { try { await navigator.clipboard.writeText(text); toast(said); } catch { toast('Your browser would not copy it. Select the text in the box and copy it by hand.'); } };
  const env = v.data ? { MYCHARTS_DATA: v.data } : undefined, code = `claude mcp add --scope user boobook ${env ? `-e MYCHARTS_DATA=${quoted(v.data!)} -- ` : ''}${quoted(v.node)} ${quoted(v.file)}`;
  const config = JSON.stringify({ mcpServers: { boobook: { command: v.node, args: [v.file], ...(env ? { env } : {}) } } }, null, 2);
  const share = async () => { if (v.account) { await set({ account: false }); return; } if (await askConfirm('Share your account with your AI?', 'Your AI will also be able to read your balance, open trades, trade journal, trading plan and share holdings. What it reads goes to the company that runs your AI. It still cannot place, change or close anything.', 'Share it')) await set({ account: true }); };
  return (
    <div className="card">
      <b>Let your own AI read Boobook: {v.on ? 'on' : 'off'}</b>
      <div className="note">Use Claude, or another AI program on this computer that accepts MCP connections, and ask it about your markets. "What level is gold near?" "Show me the daily chart of AUDUSD." It looks here instead of guessing. It can only read: it has no way to trade, set alerts or change anything.</div>
      <div className="row brk-row">
        <button className={v.on ? '' : 'primary'} onClick={() => void set({ on: !v.on })}>{v.on ? 'Switch it off' : 'Switch it on'}</button>
        {v.on && <button onClick={() => void share()}>{v.account ? 'Stop sharing my account' : 'Also share my account'}</button>}
      </div>
      {v.on && <>
        <div className="note own-ai-step"><b>Claude desktop app.</b> Open Settings, Developer, Edit Config. Paste this in, save, then close Claude fully and open it again. If the file already lists other connections, add only the "boobook" part to them.</div>
        <pre className="own-ai-code" tabIndex={0} aria-label="Text for the Claude desktop app">{config}</pre>
        <div className="row"><button onClick={() => void copy(config, 'Copied. Paste it into the file Claude opens.')}>Copy for Claude desktop</button></div>
        <div className="note own-ai-step"><b>Claude Code.</b> Run this once in a terminal.</div>
        <pre className="own-ai-code" tabIndex={0} aria-label="Command for Claude Code">{code}</pre>
        <div className="row"><button onClick={() => void copy(code, 'Copied. Paste it into a terminal and press Enter.')}>Copy for Claude Code</button></div>
        <div className="note own-ai-step"><b>{v.asked.length ? 'What it asked last' : 'Nothing asked yet.'}</b>{v.asked.length ? null : ' Each question your AI asks is listed here.'}</div>
        {v.asked.length > 0 && <ul className="own-ai-asked">{v.asked.map((a, i) => <li key={`${a.at}-${i}`}><span>{formatTime(a.at, tz)}</span> {a.what}</li>)}</ul>}
      </>}
    </div>);
}
