import { useEffect, useState } from 'react';
import { get, send } from './api';
import { toast } from './store';

interface Setup { own: boolean; broker: { clientId: boolean; clientSecret: boolean; accessToken: boolean; account: boolean }; brokerReady: boolean; env: 'demo' | 'live'; ai: boolean }
const BLANK = { clientId: '', clientSecret: '', accessToken: '', account: '', aiKey: '' };

/** Your own broker and AI keys. Only shown on a copy that keeps its own keys. What you type is saved on this computer and never shown again. */
export function Connections() {
  const [s, setS] = useState<Setup | null>(null);
  const [f, setF] = useState(BLANK);
  const [env, setEnv] = useState<'demo' | 'live'>('demo');
  useEffect(() => { get<Setup>('/api/setup').then((x) => { setS(x); setEnv(x.env); }).catch(() => { /* older server */ }); }, []);
  if (!s?.own) return null;
  const field = (key: keyof typeof BLANK, label: string, saved: boolean, hint: string) => (
    <label>{label} {saved && <span className="conn-ok">saved</span>}
      <input type={key === 'account' ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder={saved ? 'Leave blank to keep the saved one' : hint} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>);
  const save = async () => {
    const r = await send<{ ok: boolean; error?: string } & Setup>('POST', '/api/setup/keys', { ...f, env }).catch((e) => ({ ok: false, error: String(e.message || e) } as any));
    if (!r.ok) { toast(`Not saved: ${r.error}`); return; }
    setS(r); setF(BLANK); toast('Saved on this computer. Now press "Connect to cTrader" below for real prices.');
  };
  return (
    <div className="card">
      <b>Connections: {s.brokerReady ? 'broker details saved' : 'add your broker details'}{s.ai ? ', AI key saved' : ''}</b>
      <div className="note">These stay in a private file on this computer and are never shown again or sent anywhere except to cTrader and the AI. The README file has the steps for getting each one. The cTrader access token lasts about 30 days: paste a new one here when the app says LOGIN EXPIRED.</div>
      <div className="conn-grid">
        {field('clientId', 'cTrader Client ID', s.broker.clientId, 'From openapi.ctrader.com, Applications, View')}
        {field('clientSecret', 'cTrader Client Secret', s.broker.clientSecret, 'Same place as the Client ID')}
        {field('accessToken', 'cTrader access token', s.broker.accessToken, 'From the Playground button, Get token')}
        {field('account', 'Account number', s.broker.account, 'The number shown in cTrader')}
        <label>Account type<select value={env} onChange={(e) => setEnv(e.target.value as 'demo' | 'live')}><option value="demo">Demo</option><option value="live">Live</option></select></label>
        {field('aiKey', 'AI key (optional)', s.ai, 'An Anthropic API key, for the AI panel')}
      </div>
      <div className="row"><button className="primary" onClick={save}>Save</button></div>
    </div>
  );
}
