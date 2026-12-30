import { useEffect, useState } from 'react';
import { get, send } from './api';
import { toast } from './store';

interface Setup {
  own: boolean; broker: { clientId: boolean; clientSecret: boolean; accessToken: boolean; account: boolean }; brokerReady: boolean; env: 'demo' | 'live'; ai: boolean;
  oanda?: { token: boolean; account: boolean }; oandaReady?: boolean; oandaEnv?: 'practice' | 'live'; aiOther?: boolean; earnings?: boolean;
}
const BLANK = { clientId: '', clientSecret: '', accessToken: '', account: '', aiKey: '', aiOtherKey: '', oandaToken: '', oandaAccount: '', finnhubKey: '' };
const CTRADER_KEYS = ['clientId', 'clientSecret', 'accessToken', 'account', 'aiKey'] as const;

/** Your own broker and AI keys. What you type is saved in a private file on the computer running Boobook and never shown again. */
export function Connections() {
  const [s, setS] = useState<Setup | null>(null);
  const [f, setF] = useState(BLANK);
  const [env, setEnv] = useState<'demo' | 'live'>('demo');
  const [oEnv, setOEnv] = useState<'practice' | 'live'>('practice');
  useEffect(() => { get<Setup>('/api/setup').then((x) => { setS(x); setEnv(x.env); setOEnv(x.oandaEnv || 'practice'); }).catch(() => { /* older server */ }); }, []);
  if (!s || (!s.own && !s.oanda)) return null;
  const field = (key: keyof typeof BLANK, label: string, saved: boolean, hint: string) => (
    <label>{label} {saved && <span className="conn-ok">saved</span>}
      <input type={key === 'account' || key === 'oandaAccount' ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder={saved ? 'Leave blank to keep the saved one' : hint} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>);
  const save = async (body: Record<string, string>, done: string) => {
    const r = await send<{ ok: boolean; error?: string } & Setup>('POST', '/api/setup/keys', body).catch((e) => ({ ok: false, error: String(e.message || e) } as any));
    if (!r.ok) { toast(`Not saved: ${r.error}`); return; }
    setS(r); setF(BLANK); toast(done);
  };
  return (<>
    {s.own && (
      <div className="card">
        <b>Connections: {s.brokerReady ? 'cTrader details saved' : 'add your cTrader details'}{s.ai ? ', AI key saved' : ''}</b>
        <div className="note">These stay in a private file on this computer and are never shown again or sent anywhere except to cTrader and the AI. The README file has the steps for getting each one. The cTrader access token lasts about 30 days: paste a new one here when the app says LOGIN EXPIRED.</div>
        <div className="conn-grid">
          {field('clientId', 'cTrader Client ID', s.broker.clientId, 'From openapi.ctrader.com, Applications, View')}
          {field('clientSecret', 'cTrader Client Secret', s.broker.clientSecret, 'Same place as the Client ID')}
          {field('accessToken', 'cTrader access token', s.broker.accessToken, 'From the Playground button, Get token')}
          {field('account', 'Account number', s.broker.account, 'The number shown in cTrader')}
          <label>Account type<select value={env} onChange={(e) => setEnv(e.target.value as 'demo' | 'live')}><option value="demo">Demo</option><option value="live">Live</option></select></label>
          {field('aiKey', 'AI key (optional)', s.ai, 'An Anthropic API key, for the AI panel')}
        </div>
        <div className="row"><button className="primary" onClick={() => save({ ...Object.fromEntries(CTRADER_KEYS.map((k) => [k, f[k]])), env }, 'Saved on this computer. Now press "Connect to cTrader" below for real prices.')}>Save</button></div>
      </div>)}
    <div className="card">
      <b>Another AI (ChatGPT, Gemini, a local model): {s.aiOther ? 'key saved' : 'optional'}</b>
      <div className="note">The AI panel uses Claude by default. To use a different AI, paste its API key here, then in Settings under AI agent set <b>AI provider</b> to <b>other</b> and fill in its address and model. Any service that speaks the OpenAI format works: OpenAI <b>https://api.openai.com/v1</b>, Google Gemini <b>https://generativelanguage.googleapis.com/v1beta/openai</b>, OpenRouter <b>https://openrouter.ai/api/v1</b>, or Ollama on this computer <b>http://127.0.0.1:11434/v1</b> (no key needed). It gets the same chart tools and can never place trades. Web search stays a Claude-only extra.</div>
      <div className="conn-grid">{field('aiOtherKey', 'Key for the other AI', !!s.aiOther, 'From that AI service')}</div>
      <div className="row"><button onClick={() => save({ aiOtherKey: f.aiOtherKey }, 'Saved. Now set AI provider to "other" in Settings, AI agent.')}>Save AI key</button></div>
    </div>
    <div className="card">
      <b>Earnings calendar: {s.earnings ? 'key saved' : 'optional'}</b>
      <div className="note">The Earnings calendar widget already shows your own shares and the 50 largest ASX or US companies with no key. This key is an optional extra: it adds every US company reporting in the next two weeks. It is a free key from <b>finnhub.io</b>: sign up there, copy the API key from your dashboard and paste it here. The key is kept on your own server and only ever sent to finnhub.io.</div>
      <div className="conn-grid">{field('finnhubKey', 'Finnhub API key', !!s.earnings, 'From finnhub.io, Dashboard')}</div>
      <div className="row"><button onClick={() => save({ finnhubKey: f.finnhubKey }, 'Saved. Add the Earnings calendar widget to a workspace to see it.')}>Save earnings key</button></div>
    </div>
    {s.oanda && (
      <div className="card">
        <b>OANDA: {s.oandaReady ? 'details saved' : 'add your OANDA details'}</b>
        <div className="note">Boobook reads prices, candles, your balance and your trades from OANDA. Orders stay off unless you switch Trading on in Settings. In your OANDA account open My Services, Manage API Access, and make a personal access token. Start with a practice account. The token and account number stay in a private file on the computer running Boobook and are only ever sent to OANDA.</div>
        <div className="conn-grid">
          {field('oandaToken', 'OANDA access token', s.oanda.token, 'From Manage API Access')}
          {field('oandaAccount', 'OANDA account number', s.oanda.account, 'Looks like 101-011-1234567-001')}
          <label>Account type<select value={oEnv} onChange={(e) => setOEnv(e.target.value as 'practice' | 'live')}><option value="practice">Practice</option><option value="live">Live</option></select></label>
        </div>
        <div className="row"><button className="primary" onClick={() => save({ oandaToken: f.oandaToken, oandaAccount: f.oandaAccount, oandaEnv: oEnv }, 'Saved. Now press "Connect to OANDA" below for real prices.')}>Save OANDA details</button></div>
      </div>)}
  </>);
}
