// Web server. Listens on 127.0.0.1 ONLY and refuses requests that come from other websites.
// On the home PC that is the whole story. For the ONLINE copy (MYCHARTS_PUBLIC_HOST etc. set), a separate
// HTTPS front door on the same machine passes requests in, and every request must carry the owner's sign-in.
import { ictScan } from './ict';
import { TradeHistory } from './history';
import { KIND_IDS } from '../shared/playout';
import { amendOf } from '../shared/orders';
import { isNoticeId } from './notices';
import { DrillTrack } from './drilltrack';
import { finishedDays, followUp } from '../shared/drilltrack';
import { ASX_OFF, isDrill, pickAnns } from '../shared/announcements';
import { brokerShare } from '../shared/earnings';
import { bulkList } from './yahoo';
import { weekly } from './shares';
import { cleanTicker } from '../shared/sharelists';
import { earningsKey, saveKeys, setupStatus } from './setup';
import { dividendReminders, dividendRows } from '../shared/dividends';
import type { ShareDetails } from '../shared/sharedetails';
import { BENCHMARKS, benchmarkIndex, holdingsHistory } from '../shared/holdings';
import { growthStats, rCurve, worthNoting } from '../shared/growth';
import { digestText, type DigestInput } from '../shared/digest';
import type { HoldingRow, HoldingTotals } from '../shared/holdings';
import { ShareDetailSource } from './sharedetails';
import { CompanySource } from './company';
import { Keepsake } from './keepsake';
import { Outside } from './outside';
import { runCheckup } from './checkup';
import { brokerList, findBrokers, forgetBrokerKeys, saveBrokerKeys } from './brokers';
import { checkBroker, checkOrders } from './brokercheck';
import type { BrokerCheck } from '../shared/brokers';
import { BACKUP_PARTS, readBackup, settingsForBackup, settingsFromBackup, type Backup } from '../shared/backup';
import { HOLDINGS_MAX, cleanHolding, holdingRows, mergeHoldings, type Holding } from '../shared/holdings';
import { BigScan } from './bigscan';
import { Scans } from './scans';
import { isBigList } from '../shared/scans';
import { SHARE_LISTS, isShareSymbol, shareName, tickerOf } from '../shared/sharelists';
import { communityPacks } from './library';
import { checkPlan } from '../shared/plan';
import { alertsWaiting, Watch } from './watch';
import { alertReady } from '../shared/wake';
import { lookHours, looksReleased, pickDue } from '../shared/looks';
import { dayIn, exchangeFor, tradesOn } from '../shared/specialdays';
import { ASIA_TIME, PLAN_TIME, planNote, sydneyAt, sydneyDay, sydneyDays, type OpenPlan } from '../shared/beforeopen';
import { YAHOO_OFF } from '../shared/yahoo';
import { ETFS, cheapShares, type AsxList, type CheapList } from '../shared/cheap';
import { asxDayView, type AsxDayView } from '../shared/asxday';
import { doubtDay, type EtfList } from '../shared/etfs';
import type { DivList, DivRow } from '../shared/divs';
import { readDividends } from './divs';
import { lossCheck } from './pastlosses';
import { SETUPS, type Setup } from '../shared/engine/backtest';
import { gradeBlockers, gradeCandles, gradeMarket } from './grade';
import { checklistSet, scanSet } from '../shared/yourai';
import { isEntryTf } from '../shared/engine/grade';
import { strategyScan } from './strategyscan';
import { GradeScan } from './gradescan';
import { CandleStore } from './candlestore';
import { Reader } from './reader';
import { DeepHistory } from './deephistory';
import { Memory } from './memory';
import { MarketBook } from './marketbook';
import { PaperBook } from './paper';
import { catalogue } from './addons';
import { AiJournal } from './aijournal';
import { SECTIONS, sectionOf } from '../shared/markets';
import { CONDITIONS, gradeBars } from '../shared/engine/grade';
import { loadAddons } from './addons';
import http from 'node:http';
import { drawChart } from './chartpic';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Candle, Tf } from '../shared/types';
import { TFS } from '../shared/types';
import { localDate } from '../shared/sessions';
import { App, accountAnalytics, isTf } from './app';
import { marketModels, tradeModels, wideModels } from './models';
import { Agent } from './agent';
import { economy } from './economy';
import { Macro } from './macro';
import { bankMarks } from '../shared/banks';
import { MyJournal } from './myjournal';
import { DATA, ROOT, appendLine, load, log, readLines, save, saveCache } from './store';
import { alertHistory } from './alerts';
import { newsMarks } from '../shared/newsmarks';
import { askOf } from '../shared/happened';
import { Auth, authConfig, FAILED_PAGE, LOGIN_PAGE, SENT_PAGE, finishPage } from './auth';

const HOST = '127.0.0.1';
const PORT = Number(process.env.MYCHARTS_PORT) || 4780;
const DIST = path.join(ROOT, 'dist');
const PUBLIC = authConfig(); // null on the home PC
const auth = PUBLIC ? new Auth(PUBLIC) : null;
const LOCAL_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const OK_HOSTS = PUBLIC ? new Set([PUBLIC.host]) : LOCAL_HOSTS;
const OK_ORIGINS = PUBLIC ? new Set([`https://${PUBLIC.host}`]) : new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.png': 'image/png', '.woff2': 'font/woff2' };

const firstStart = !fs.existsSync(path.join(DATA, 'settings.json')); // a brand new copy: nothing has been chosen yet
const app = new App();
if (firstStart && process.env.MYCHARTS_FIRST_FEED !== 'mock') app.startOnRealPrices();
const history = new TradeHistory(app);
const clients = new Set<WebSocket & { subs?: Set<string>; cid?: string }>();
const broadcast = (msg: unknown, except?: unknown) => { const s = JSON.stringify(msg); for (const c of clients) if (c !== except && c.readyState === 1) c.send(s); };
const agent = new Agent(app, PORT, (ev) => broadcast({ t: 'agent', ev }));
const reader = new Reader(app, agent, PORT, !PUBLIC);

app.on('bar', (symbol: string, tf: Tf, bar: Candle) => {
  const k = `${symbol}|${tf}`; const s = JSON.stringify({ t: 'bar', symbol, tf, bar });
  for (const c of clients) if (c.readyState === 1 && c.subs?.has(k)) c.send(s);
});
const watch = new Watch(app);
agent.journal = () => watch.journal();
const myJournal = new MyJournal();
/** The holdings table: each share's latest daily close, profit or loss and trend state. Prices come from the free share-price source. */
async function holdingsView() {
  const list = load<Holding[]>('holdings', []), daily: Record<string, Candle[] | string> = {}, now = Date.now() / 1000;
  for (const t of new Set(list.map((h) => h.ticker))) { try { daily[t] = await app.shares.candles(t, 'D'); } catch (e) { daily[t] = (e as Error).message; } }
  return { ...holdingRows(list, daily, now), at: Math.floor(now) };
}
/** Notes on markets: one short note per symbol, at most 300 markets. A blank note removes it. */
function cleanNotes(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}).slice(0, 300)) { const t = String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f<>]/g, '').trim().slice(0, 300); if (t && k.length <= 40) out[k] = t; }
  return out;
}
const withBanks = (list: ReturnType<typeof newsMarks>) => [...list, ...bankMarks(list)].sort((a, b) => a.time - b.time);
const localDay = () => { const d = localDate(app.settings.timezone, Date.now() / 1000); return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`; };
async function dividendView() {
  const list = load<Holding[]>('holdings', []), details: Record<string, ShareDetails | string> = {};
  for (const t of new Set(list.map((h) => h.ticker))) { try { details[t] = await shareDetails.details(t); } catch (e) { details[t] = (e as Error).message; } }
  return dividendRows(list, details, localDay());
}
const bigScan = new BigScan();
const shareDetails = new ShareDetailSource();
const company = new CompanySource(DATA);
const outside = new Outside();
// The ASX's website is read only when its owner has switched that on: the ASX asks for written permission first.
for (const reader of [bigScan, shareDetails, company, outside]) reader.asxOn = () => app.settings.asxAuto === true;
// The same for Yahoo Finance: one switch covers every use of it (shared/yahoo.ts has what the owner is told first).
for (const reader of [app.shares, bigScan, shareDetails, company, outside]) reader.yahooOn = () => app.settings.companyYahoo === true;
bigScan.bulk = (list) => bulkList(list);
// once an hour, what cannot be fetched again later is written down: the week's calendar and the ASX headlines
const kept = { calendar: new Keepsake('kept-calendar.jsonl', (e) => `${e.time}|${e.currency}|${e.title}`), asx: new Keepsake('kept-asx.jsonl', (a) => `${a.code}|${a.id}`) };
const writeDown = async () => { try { kept.calendar.add((await app.news.load()).calendar); } catch { /* next hour */ } try { kept.asx.add((await outside.announcements()).rows); } catch { /* next hour */ } };
setTimeout(writeDown, 120_000).unref(); setInterval(writeDown, 3_600_000).unref();
// rates, yields and results (server/macro.ts). Results are looked for every minute; nothing is asked for unless a release is due.
const macro = new Macro({ load: () => load('macro', null), save: (s) => saveCache('macro', s), kept: () => readLines('kept-calendar.jsonl'), candles: (s, tf, to, n) => app.candles(s, tf, to, n) });
setInterval(() => { void macro.look().catch(() => undefined); }, 60_000).unref();
const drillTrack = new DrillTrack();
/** Shares that count as the user's: starred, held, or traded through the broker (starred or open now). Written Yahoo's way: BHP.AX, AAPL. */
async function myShares(): Promise<string[]> {
  const t = [...app.settings.watchlist.filter(isShareSymbol).map(tickerOf), ...load<Holding[]>('holdings', []).map((h) => String(h.ticker).toUpperCase())].filter(Boolean);
  let open: string[] = [];
  try { open = (await app.trades()).positions.map((x) => x.symbol); } catch { /* no broker connection: starred and held shares still count */ }
  for (const sym of [...app.settings.watchlist, ...open]) { const x = brokerShare(sym); if (x) t.push(x); }
  return [...new Set(t)];
}
agent.extras = { bigResult: (l, tf) => bigScan.result(l, tf), holdings: () => holdingsView(), details: (t) => shareDetails.details(t), macro: { banks: () => macro.banks(), yields: () => macro.yields(), pair: (s) => macro.pair(s), results: () => macro.results() }, note: (sym) => load<Record<string, string>>('marketNotes', {})[sym] };
/** One list on one timeframe, for a scheduled scan. A whole-market list is read again first if it is more than 20 hours old. */
const scans = new Scans(async (u, tf) => {
  if (!isBigList(u)) return app.screen(u, tf, 150, true);
  if (tf !== 'D' && tf !== 'W') throw new Error('Share lists only have daily and weekly candles');
  if (Date.now() / 1000 - bigScan.status(u).at > 20 * 3600) await bigScan.start(u);
  return bigScan.result(u, tf);
}, (title, body, key) => { void watch.push(title, body, key, false); });
agent.myJournal = () => myJournal.list();
watch.onTrades = (t) => { if (myJournal.fill(t)) log('journal: filled in from the account'); };
// and shortly after any trade opens, changes or closes, so a trade that only lasts seconds is still seen with its stop
let journalSoon: NodeJS.Timeout | null = null;
app.on('trades', () => { if (!app.settings.journalAuto || journalSoon) return; journalSoon = setTimeout(() => { journalSoon = null; app.trades().then((t) => watch.onTrades?.(t)).catch(() => undefined); }, 1000); });
app.on('state', (key: string) => { if (key === 'settings') watch.ensureTopic(); });
app.on('status', (status) => broadcast({ t: 'status', status }));
app.on('state', (key: string, value: unknown, from?: unknown) => broadcast({ t: 'state', key, value: key === 'settings' ? publicSettings() : value }, from));
app.on('reconnected', () => broadcast({ t: 'reconnected' }));
app.on('trades', () => broadcast({ t: 'trades' }));

function publicSettings() { const { tokenFile: _hidden, ...rest } = app.settings; return rest; } // the key file path stays on the server

function json(res: http.ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(body));
}
/** the latest check of each drop-in broker, so the screen can follow it step by step */
const brokerChecks = new Map<string, BrokerCheck>();
function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks: Buffer[] = [];
    req.on('data', (d: Buffer) => { n += d.length; if (n > 20_000_000) { reject(new Error('too large')); req.destroy(); } else chunks.push(d); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

/** True only for requests made by this app's own page (or by the local agent bridge with its one-run token). */
function allowed(req: http.IncomingMessage): boolean {
  // the AI's tool bridge runs on this same machine and always calls the local address with its one-run token
  if (req.url?.startsWith('/agent-tools/reader/')) return req.method === 'POST' && LOCAL_HOSTS.has(String(req.headers.host)) && req.headers.origin === undefined && reader.ok(req.headers['x-reader-key']); // the owner's own AI program, reading only
  if (req.url?.startsWith('/agent-tools/')) return req.method === 'POST' && LOCAL_HOSTS.has(String(req.headers.host)) && req.headers.origin === undefined && agent.checkToken(req.headers['x-agent-token']);
  if (!OK_HOSTS.has(String(req.headers.host))) return false; // blocks DNS-rebinding tricks and wrong addresses
  const origin = req.headers.origin;
  if (origin !== undefined && !OK_ORIGINS.has(String(origin))) return false; // another website is calling
  // Opening the page itself from a link, bookmark or another app is fine (it only loads the screen, and still needs sign-in);
  // every data request and every change must come from our own page.
  const pageLoad = req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document' && !String(req.url).startsWith('/api/') && !String(req.url).startsWith('/ws');
  if (!pageLoad && req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(String(req.headers['sec-fetch-site']))) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (auth && (req.url === '/auth/start' || req.url === '/auth/key' || req.url === '/auth/finish' || req.url === '/auth/logout')) return origin !== undefined; // plain sign-in forms: must come from our own page
    if (req.headers['x-my-charts'] !== '1') return false; // a header other websites cannot send without permission
  }
  return true;
}

function html(res: http.ServerResponse, code: number, body: string, headers: Record<string, string> = {}) {
  res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'", ...headers });
  res.end(body);
}
function readForm(req: http.IncomingMessage): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks: Buffer[] = [];
    req.on('data', (d: Buffer) => { n += d.length; if (n > 10_000) { reject(new Error('too large')); req.destroy(); } else chunks.push(d); });
    req.on('end', () => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

const OPEN_FILES = new Set(['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/favicon.ico']);
/** Online copy only: the sign-in pages, and the gate that turns away anyone who is not signed in. Returns true when it answered. */
async function signInGate(req: http.IncomingMessage, res: http.ServerResponse, p: string, q: URLSearchParams): Promise<boolean> {
  if (!auth || p.startsWith('/agent-tools/')) return false;
  if (req.method === 'GET' && OPEN_FILES.has(p)) return false; // the app's name and icon: nothing private, and the browser fetches them without the sign-in
  if (p === '/login' && req.method === 'GET') { if (auth.signedIn(req.headers.cookie)) { res.writeHead(302, { location: '/' }); res.end(); } else html(res, 200, LOGIN_PAGE); return true; }
  if ((p.startsWith('/k/') && req.method === 'GET') || (p === '/auth/key' && req.method === 'POST')) {
    const ok = auth.keyOk(p.startsWith('/k/') ? p.slice(3) : (await readForm(req)).get('key') || '');
    log(`key sign-in ${ok ? 'accepted' : 'refused'}`);
    if (ok) { res.writeHead(303, { location: '/', 'set-cookie': auth.sessionCookie(), 'cache-control': 'no-store' }); res.end(); } else html(res, 403, FAILED_PAGE);
    return true;
  }
  if (p === '/auth/start' && req.method === 'POST') { await auth.start((await readForm(req)).get('email') || ''); html(res, 200, SENT_PAGE); return true; }
  if (p === '/auth/finish' && req.method === 'GET') { const code = q.get('oobCode') || ''; html(res, code ? 200 : 400, code ? finishPage(code) : FAILED_PAGE); return true; }
  if (p === '/auth/finish' && req.method === 'POST') {
    const ok = await auth.finish((await readForm(req)).get('oobCode') || '');
    log(`sign-in ${ok ? 'accepted' : 'refused'}`);
    if (ok) { res.writeHead(303, { location: '/', 'set-cookie': auth.sessionCookie(), 'cache-control': 'no-store' }); res.end(); } else html(res, 403, FAILED_PAGE);
    return true;
  }
  if (p === '/auth/logout' && req.method === 'POST') { res.writeHead(303, { location: '/login', 'set-cookie': auth.clearCookie() }); res.end(); return true; }
  if (auth.signedIn(req.headers.cookie)) return false;
  if (p.startsWith('/api/')) json(res, 401, { error: 'Please sign in' }); else { const n = q.get('n'); res.writeHead(302, { location: '/login', 'cache-control': 'no-store', ...(isNoticeId(n) ? { 'set-cookie': `bb_open=${n}; Path=/; Max-Age=1800; Secure; SameSite=Lax` } : {}) }); res.end(); } // the tapped message is remembered until after the sign-in
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    if (!allowed(req)) { json(res, 403, { error: 'Forbidden' }); return; }
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const p = url.pathname;
    const q = url.searchParams;
    if (await signInGate(req, res, p, q)) return;

    if (p.startsWith('/agent-tools/reader/')) {
      const body = await readBody(req); if (p === '/agent-tools/reader/list') { json(res, 200, { tools: reader.list() }); return; }
      if (p !== '/agent-tools/reader/call') { json(res, 404, { error: 'not found' }); return; }
      try { json(res, 200, { result: await reader.call(String(body.name), body.args && typeof body.args === 'object' ? body.args : {}) }); } catch (e) { json(res, 200, { error: (e as Error).message }); } return;
    }
    if (p.startsWith('/agent-tools/') && req.method === 'POST') {
      const body = await readBody(req);
      if (p === '/agent-tools/list') { json(res, 200, { tools: agent.toolDefs() }); return; }
      try { json(res, 200, { result: await agent.callTool(String(body.name), body.args || {}) }); }
      catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }

    if (p === '/api/boot') {
      json(res, 200, { online: !!PUBLIC, settings: publicSettings(), workspace: app.workspace, drawings: app.drawings, alerts: app.alerts, templates: app.templates, playbook: app.playbook, plan: app.plan, aiNotes: app.aiNotes, status: app.status(), symbols: await app.feed.symbols(), runsToday: app.runsToday(), agentBusy: agent.busy() });
      return;
    }
    if (p === '/api/alerts/history' && req.method === 'GET') { json(res, 200, { list: alertHistory() }); return; }
    if (p === '/api/newsmarks') { json(res, 200, { list: withBanks(newsMarks(readLines('kept-calendar.jsonl'), (await app.news.load()).calendar)) }); return; }
    if (p === '/api/quotes') { json(res, 200, app.latestQuotes(String(q.get('symbols') || '').split(','))); return; }
    if (p === '/api/symbols') { json(res, 200, await app.feed.symbols()); return; }
    if (p === '/api/candles') {
      const symbol = String(q.get('symbol')), tf = q.get('tf');
      if (!isTf(tf)) { json(res, 400, { error: 'bad timeframe' }); return; }
      const count = Math.max(1, Math.min(3000, Number(q.get('count')) || 500));
      const asof = Number(q.get('asof')) || 0;
      const to = Number(q.get('to')) || Math.floor(Date.now() / 1000) + 10 * 86400;
      try { json(res, 200, asof ? await app.candlesAsOf(symbol, tf, Math.min(asof, to), count, true) : await app.candles(symbol, tf, to, count, q.get('live') === '1' && !q.get('to'), q.get('quiet') === '1' ? 'soon' : true, true)); /* a person is waiting: ahead of the background scans */ }
      catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/myjournal' && req.method === 'GET') { json(res, 200, myJournal.list()); return; }
    if (p === '/api/myjournal' && req.method === 'POST') { try { const b = (await readBody(req)) as any; json(res, 200, { ok: true, entry: b?.id ? myJournal.change(b.id, b.change) : myJournal.put(b?.entry, b?.image), ...myJournal.list() }); } catch (e) { json(res, 200, { ok: false, error: (e as Error).message }); } return; }
    if (p === '/api/myjournal/delete' && req.method === 'POST') { const b = (await readBody(req)) as any; json(res, 200, { ok: myJournal.remove(String(b?.id || '')), ...myJournal.list() }); return; }
    if (p === '/api/myjournal/shot') { const img = myJournal.shot(String(q.get('id') || '')); if (!img) { json(res, 404, { error: 'no picture' }); return; } res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=60', 'x-content-type-options': 'nosniff' }); res.end(img); return; }
    if (p === '/api/journal') { json(res, 200, watch.journal()); return; }
    if (p === '/api/notices' && req.method === 'GET') { json(res, 200, watch.notices.view()); return; }
    if (p === '/api/notices/seen' && req.method === 'POST') { watch.notices.seen(); json(res, 200, { ok: true }); return; }
    if (p === '/api/notices/clear' && req.method === 'POST') { watch.notices.clear(); json(res, 200, { ok: true }); return; }
    if (p === '/api/push/test' && req.method === 'POST') {
      watch.ensureTopic();
      const before = watch.queued(), ok = await watch.push('Boobook test', 'Phone notifications are working.'), queued = watch.queued() > before;
      json(res, 200, { ok: ok && !queued, queued, error: queued ? `${watch.lastPushError} The test is waiting and will be tried again by itself.` : ok ? '' : watch.lastPushError || 'Notifications are switched off, or too many were sent this hour.' }); return;
    }
    if (p === '/api/earnings') {
      const asx = SHARE_LISTS.find((l) => l.id === (q.get('list') === 'shares-us' ? 'shares-us' : 'shares-asx'))?.tickers ?? [];   // the ready-made list shown under your own shares
      const mine = (await myShares()).slice(0, 40).map((t): [string, string] => [t, shareName(t)]);
      try { json(res, 200, await outside.earningsAll(earningsKey(), mine, asx)); } catch { json(res, 200, { ready: false, note: 'The earnings list could not be read.', from: '', to: '', total: 0, yours: [], coming: [] }); }
      return;
    }
    if (p === '/api/announcements') {
      const show = (['drill', 'sensitive', 'mine', 'all'] as const).find((x) => x === q.get('show')) ?? 'drill';
      if (!outside.asxOn()) { json(res, 200, { show, total: 0, readAt: 0, rows: [], off: true, note: ASX_OFF }); return; }
      try {
        const a = await outside.announcements(), tracked = new Set(drillTrack.list().map((e) => e.id));
        const rows = pickAnns(a.rows, show, show === 'mine' ? await myShares() : []);
        json(res, 200, { show, total: a.rows.length, readAt: a.readAt, problem: a.problem, rows: rows.slice(0, 150).map((r) => ({ ...r, drill: isDrill(r.headline), tracked: tracked.has(`a-${r.code}-${r.id}`) })) });
      } catch (e) { json(res, 200, { show, total: 0, readAt: 0, rows: [], problem: (e as Error).message }); }
      return;
    }
    if (p === '/api/tracker' && req.method === 'GET') {
      const list = drillTrack.list(), prices = new Map<string, Candle[] | null>();
      for (const code of [...new Set(list.map((e) => e.code))].slice(0, 60)) { try { prices.set(code, await app.shares.daily(`${code}.AX`)); } catch { prices.set(code, null); } }
      json(res, 200, { entries: list.map((e) => ({ ...e, after: prices.get(e.code) ? followUp(finishedDays(prices.get(e.code)!, Date.now() / 1000), e.time) : null })) });
      return;
    }
    if (p === '/api/tracker' && req.method === 'POST') { try { const b = (await readBody(req)) as any; json(res, 200, { ok: true, entry: drillTrack.put(b?.entry, b?.pdf, b?.pdfName) }); } catch (e) { json(res, 200, { ok: false, error: (e as Error).message }); } return; }
    if (p === '/api/tracker/delete' && req.method === 'POST') { const b = (await readBody(req)) as any; json(res, 200, { ok: drillTrack.remove(String(b?.id || '')) }); return; }
    if (p === '/api/tracker/file') {
      const d = drillTrack.doc(String(q.get('id') || ''));
      if (!d) { json(res, 404, { error: 'no document' }); return; }
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${d.name.replace(/"/g, '')}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" });
      res.end(d.bytes); return;
    }
    if (p === '/api/costs') { try { json(res, 200, await app.costs(String(q.get('symbol')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/positioning') { try { json(res, 200, await outside.positioning(String(q.get('symbol')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/volatility') { try { const [own, fear] = await Promise.all([app.volatility(String(q.get('symbol'))), outside.fearIndex()]); json(res, 200, { symbol: String(q.get('symbol')), own, fear }); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/money') { json(res, 200, await app.moneyInfo(String(q.get('symbol')))); return; }
    if (p === '/api/depth') { try { json(res, 200, await app.depth(String(q.get('symbol')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/ict' && req.method === 'GET') { // where ICT's steps have happened; `to` looks at a past moment
      try { const sy = q.get('symbol') || undefined, to = Number(q.get('to')) || undefined; if (sy && !(await app.feed.symbols()).some((s) => s.name === sy)) { json(res, 404, { error: 'No such market' }); return; } if (to && !sy) { json(res, 400, { error: 'A past moment needs a market' }); return; } json(res, 200, await ictScan(app, sy, to)); } catch (e) { json(res, 200, { error: (e as Error).message }); } return;
    }
    if (p === '/api/hours' && req.method === 'GET') { // the broker's own trading hours and holidays for a market
      try { json(res, 200, { hours: await app.marketHours(String(q.get('symbol') || '')) }); } catch (e) { json(res, 200, { error: (e as Error).message }); } return;
    }
    if (p === '/api/strategies' && req.method === 'GET') { // what each strategy has just fired, on its own documented chart
      try { const sy = q.get('symbol') || undefined; if (sy && !(await app.feed.symbols()).some((s) => s.name === sy)) { json(res, 404, { error: 'No such market' }); return; } json(res, 200, await strategyScan(app, sy)); } catch (e) { json(res, 200, { error: (e as Error).message }); } return;
    }
    if (p === '/api/levels') { try { json(res, 200, await app.levels(String(q.get('symbol')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/mood') { try { json(res, 200, await app.mood(String(q.get('universe') || 'favourites'), Number(q.get('limit')) || 60)); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/library') { try { json(res, 200, await communityPacks(app.settings.libraryRepo, fetch, Date.now(), q.get('fresh') === '1')); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/plan/write' && req.method === 'POST') { // the plan written down early, asked for by hand: only once the US night it goes on is over, and never after the open
      const d = await app.beforeOpen(), day = d.day; if (!day || !d.plan) { json(res, 200, { ok: false, error: 'There is no plan to write down yet' }); return; }
      if (d.plan.draft) {
        if (d.state === 'trading') { json(res, 200, { ok: false, error: 'Sydney has already opened' }); return; }
        const made = d.more ? undefined : await app.writePlan(day); if (!made) { json(res, 200, { ok: false, error: 'New York trades again before Sydney opens, so this can still change' }); return; }
        log(`plan before the open: written early by hand, ${made.items.length} sectors`); planTold(made, day);
      }
      json(res, 200, { ok: true, open: await app.beforeOpen() }); return;
    }
    if (p.startsWith('/api/macro/')) {
      const sym = String(q.get('symbol')), part = p.slice(11);
      try { json(res, 200, part === 'banks' ? await macro.banks() : part === 'yields' ? await macro.yields() : part === 'pair' ? await macro.pair(sym) : part === 'results' ? await macro.results() : part === 'handover' ? await app.handover(sym) : part === 'beforeopen' ? await app.beforeOpen() : part === 'cheap' ? cheapList() : part === 'asx' ? asxList() : part === 'asxday' ? { ...asxToday(), index: (await outside.asxIndex()) ?? undefined } : part === 'etfs' ? etfList() : part === 'etfcompare' ? await etfCompare(String(q.get('t') || '')) : part === 'divs' ? dividendList() : { error: 'Unknown page' }); } catch (e) { json(res, 200, { error: (e as Error).message }); } return;
    }
    if (p === '/api/economy') { try { json(res, 200, await economy(app.settings.economyCountries)); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/strength') { try { json(res, 200, await app.strength(String(q.get('tf') || 'D') as Tf)); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/seasons') { try { json(res, 200, await app.seasonsFor(String(q.get('symbol')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/screener' && isBigList(String(q.get('universe')))) { const tf = q.get('tf'); json(res, 200, tf === 'D' || tf === 'W' ? bigScan.result(String(q.get('universe')), tf) : { error: 'Share lists only have daily and weekly candles. Pick D or W.' }); return; }
    if (p === '/api/bigscan' && req.method === 'GET') { const l = String(q.get('list')); json(res, 200, isBigList(l) ? bigScan.status(l) : { error: 'That is not a whole-market list' }); return; }
    if (p === '/api/bigscan/start' && req.method === 'POST') { const b = (await readBody(req)) as any, l = String(b?.list); if (!isBigList(l)) { json(res, 200, { error: 'That is not a whole-market list' }); return; } bigScan.start(l).then((r) => log(`whole-market scan ${l}: ${r.kept} kept of ${r.done}`), (e) => log(`whole-market scan ${l} failed: ${(e as Error).message}`)); json(res, 200, bigScan.status(l)); return; }
    if (p === '/api/bigscan/stop' && req.method === 'POST') { const b = (await readBody(req)) as any; bigScan.stop(String(b?.list)); json(res, 200, { ok: true }); return; }
    if (p === '/api/checkup' && req.method === 'GET') {
      json(res, 200, await runCheckup({
        feed: () => app.status(),
        symbols: async () => (await app.feed.symbols()).length,
        candles: async () => (await app.candles(app.settings.defaultSymbol, '1h', Math.floor(Date.now() / 1000) + 3600, 50)).length,
        ai: () => ({ provider: app.settings.ai.provider, keySaved: !!process.env.MYCHARTS_AI_KEY_FILE || setupStatus(app.settings.tokenFile).ai, runsToday: app.runsToday(), maxPerDay: app.settings.ai.maxRunsPerDay, otherUrl: app.settings.ai.otherUrl }),
        news: async () => { const n = await app.news.load(); return { calendar: n.calendar.length, headlines: n.headlines.length, errors: n.errors }; },
        phone: () => ({ enabled: !!app.settings.push.enabled, hasTopic: !!app.settings.push.topic, lastError: watch.lastPushError, queued: watch.queued(), backup: !!app.settings.push.backupUrl }),
        shares: async () => (await app.shares.candles('SPY', 'D')).length,
        economy: async () => { const e = await economy(app.settings.economyCountries || 'AU,US'); const src = e.sources || []; return { ok: src.filter((x) => x.ok).map((x) => x.name), failed: src.filter((x) => !x.ok).map((x) => x.name) }; },
        exchangeLists: async () => { const asx = bigScan.asxOn(); return { which: asx ? 'ASX' : 'US', n: (await bigScan.tickers(asx ? 'shares-asx-all' : 'shares-us-all')).length }; },
        macro: async () => { const [b, y] = await Promise.all([macro.banks(), macro.yields()]); return { banks: b.rows.filter((r) => r.now).length, yields: y.rows.length, problems: [...b.problems, ...y.problems] }; },
        library: async () => (await communityPacks(app.settings.libraryRepo)).packs.length,
        disk: () => { save('checkup', { at: Date.now() }); },
        trading: () => !!app.settings.trading.enabled,
      }));
      return;
    }
    if (p === '/api/backup' && req.method === 'GET') {
      const backup: Backup = { boobook_backup: 1, madeAt: Math.floor(Date.now() / 1000), parts: { settings: settingsForBackup(app.settings), workspace: app.workspace, drawings: app.drawings.filter((d) => !d.replay), alerts: app.alerts, templates: app.templates, plan: app.plan, playbook: app.playbook, aiNotes: app.aiNotes, myjournal: myJournal.list().entries, scans: scans.list(), marketNotes: load<Record<string, string>>('marketNotes', {}), holdings: load<Holding[]>('holdings', []), drilltrack: drillTrack.list(), paper: paper.all(), aijournal: aiJournal.all() } };
      json(res, 200, backup); return;
    }
    if (p === '/api/backup/restore' && req.method === 'POST') {
      try {
        const b = (await readBody(req)) as any, backup = readBackup(b?.backup), want = new Set<string>(Array.isArray(b?.parts) ? b.parts.map(String) : Object.keys(backup.parts)), done: string[] = [], skipped: string[] = [];
        for (const [k, label] of BACKUP_PARTS) {
          const v = backup.parts[k];
          if (v === undefined || !want.has(k)) continue;
          let lost = 0;
          try {
            if (k === 'settings') app.setState('settings', { ...settingsFromBackup(v, app.settings), tokenFile: app.settings.tokenFile });
            else if (k === 'myjournal') { for (const e of (v as unknown[]).slice(0, 2000).reverse()) { try { myJournal.put(e); } catch { lost++; /* one bad entry does not stop the rest */ } } }
            else if (k === 'paper') paper.restore(v as unknown[]);
            else if (k === 'aijournal') aiJournal.restore(v);
            else if (k === 'drilltrack') { for (const e of (v as unknown[]).slice(0, 500).reverse()) { try { drillTrack.put(e); } catch { lost++; /* one bad entry does not stop the rest */ } } }
            else if (k === 'scans') { for (const old of scans.list()) scans.remove(old.id); for (const x of (v as any[]).slice(0, 12)) { try { scans.put({ ...x, id: undefined }); } catch { lost++; /* skip a bad or surplus one */ } } }
            else if (k === 'holdings') { const out: Holding[] = []; for (const x of (v as any[]).slice(0, HOLDINGS_MAX)) { try { out.push(cleanHolding(x, `h-${Date.now().toString(36)}${out.length}`)); } catch { lost++; /* skip a bad one */ } } save('holdings', out); }
            else if (k === 'marketNotes') save('marketNotes', cleanNotes(v));
            else app.setState(k, v);
            done.push(label); if (lost) skipped.push(`${lost} ${lost === 1 ? 'entry' : 'entries'} in ${label} that could not be read`);
          } catch (e) { skipped.push(`${label} (${(e as Error).message.slice(0, 80)})`); }
        }
        log(`backup restored: ${done.length} parts, ${skipped.length} skipped`);
        json(res, 200, { ok: true, done, skipped });
      } catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/notes' && req.method === 'GET') { json(res, 200, { notes: load<Record<string, string>>('marketNotes', {}) }); return; }
    if (p === '/api/notes' && req.method === 'POST') {
      const b = (await readBody(req)) as any, sym = String(b?.symbol || '').slice(0, 40), all = load<Record<string, string>>('marketNotes', {});
      if (!sym) { json(res, 200, { error: 'No market given' }); return; }
      const next = cleanNotes({ ...all, [sym]: String(b?.text ?? '') });
      save('marketNotes', next); broadcast({ t: 'notes', notes: next }); json(res, 200, { notes: next }); return;
    }
    if (p === '/api/dividends' && req.method === 'GET') { try { json(res, 200, { rows: await dividendView(), at: Math.floor(Date.now() / 1000) }); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/holdings/history' && req.method === 'GET') {
      try {
        const list = load<Holding[]>('holdings', []), cur = String(q.get('currency') || 'AUD'), now = Date.now() / 1000, daily: Record<string, Candle[] | string> = {};
        for (const t of new Set(list.map((h) => h.ticker))) { try { daily[t] = await app.shares.candles(t, 'D'); } catch (e) { daily[t] = (e as Error).message; } }
        const h = holdingsHistory(list, daily, now, cur), bm = BENCHMARKS[cur];
        let benchmark: { name: string; points: { time: number; value: number }[] } | null = null;
        if (bm && h.points.length) { try { benchmark = { name: bm.name, points: benchmarkIndex(await app.shares.candles(bm.ticker, 'D'), h.points) }; } catch { /* the chart still shows without the yardstick */ } }
        json(res, 200, { currency: cur, ...h, benchmark });
      } catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/scans/history' && req.method === 'GET') {
      try { json(res, 200, await scans.history(String(q.get('id')), async (u, tf) => (isBigList(u) ? bigScan.result(u, tf as 'D' | 'W') : app.screen(u, tf, 150)))); } catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/growth' && req.method === 'GET') {
      const key = balanceKey(), series = readLines<{ t: number; b: number; k: string }>('balance.jsonl').filter((x) => x.k === key).map((x) => ({ t: x.t, b: x.b }));
      json(res, 200, { account: key, series, stats: growthStats(series, app.settings.timezone), journal: rCurve(myJournal.list().entries) }); return;
    }
    if (p === '/api/digest/send' && req.method === 'POST') {
      try {
        const d = digestText(await digestInput()); if (!d) { json(res, 200, { ok: false, error: 'There is nothing to put in a digest yet.' }); return; }
        const before = watch.queued(), ok = await watch.push(d.title, d.body), queued = watch.queued() > before;
        json(res, 200, { ok: ok && !queued, queued, text: d.body, error: queued ? `${watch.lastPushError} The digest is waiting and will be tried again by itself.` : ok ? '' : !app.settings.push.enabled ? 'Phone notifications are switched off in Settings.' : watch.lastPushError || 'The message service did not answer.' });
      }
      catch (e) { json(res, 200, { ok: false, error: (e as Error).message }); }
      return;
    }
    if (p === '/api/share' && req.method === 'GET') { try { json(res, 200, await shareDetails.details(String(q.get('ticker')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/company' && req.method === 'GET') { try { json(res, 200, await company.about(String(q.get('ticker')), app.settings.companyYahoo === true)); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/company/find' && req.method === 'GET') { json(res, 200, { hits: await company.search(String(q.get('q') || '')).catch(() => []) }); return; }
    if (p === '/api/company/reports' && req.method === 'GET') { try { json(res, 200, await company.reports(String(q.get('ticker')))); } catch (e) { json(res, 200, { links: [], note: (e as Error).message }); } return; }
    if (p === '/api/company/report' && req.method === 'GET') {
      try { const file = await company.report(String(q.get('ticker')), String(q.get('id'))); res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': fs.statSync(file).size, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" }); fs.createReadStream(file).pipe(res); }
      catch (e) { json(res, 200, { error: (e as Error).message }); } return;
    }
    if (p === '/api/holdings' && req.method === 'GET') { json(res, 200, await holdingsView()); return; }
    if (p === '/api/holdings' && req.method === 'POST') {
      try {
        const b = (await readBody(req)) as any, all = load<Holding[]>('holdings', []), old = all.find((h) => h.id === b?.holding?.id);
        if (!old && all.length >= HOLDINGS_MAX) throw new Error(`You can track up to ${HOLDINGS_MAX} holdings.`);
        const h = cleanHolding(b?.holding, old ? old.id : `h-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`);
        save('holdings', old ? all.map((x) => (x.id === h.id ? h : x)) : [...all, h]);
        json(res, 200, await holdingsView());
      } catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/holdings/import' && req.method === 'POST') { try { const b = (await readBody(req)) as any; save('holdings', mergeHoldings(load<Holding[]>('holdings', []), b?.holdings, () => `h-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`)); json(res, 200, await holdingsView()); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/holdings/delete' && req.method === 'POST') { const b = (await readBody(req)) as any; save('holdings', load<Holding[]>('holdings', []).filter((h) => h.id !== String(b?.id))); json(res, 200, await holdingsView()); return; }
    if (p === '/api/scans' && req.method === 'GET') { json(res, 200, { scans: scans.list(), phone: !!app.settings.push.enabled, timezone: app.settings.timezone }); return; }
    if (p === '/api/scans' && req.method === 'POST') { try { const b = (await readBody(req)) as any; json(res, 200, { scan: scans.put(b?.scan), scans: scans.list() }); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/scans/delete' && req.method === 'POST') { const b = (await readBody(req)) as any; scans.remove(String(b?.id)); json(res, 200, { scans: scans.list() }); return; }
    if (p === '/api/scans/run' && req.method === 'POST') { const b = (await readBody(req)) as any; void scans.run(String(b?.id)).catch(() => undefined); json(res, 200, { started: true }); return; }
    if (p === '/api/screener' && q.get('soon') === '1') { try { json(res, 200, await app.screenSoon(String(q.get('universe') || 'favourites'))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/screener') { try { json(res, 200, await app.screen(String(url.searchParams.get('universe') || 'favourites'), String(url.searchParams.get('tf') || 'D') as Tf, Number(url.searchParams.get('limit')) || 60, url.searchParams.get('fresh') === '1')); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/scan') { try { json(res, 200, await app.scan()); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/analytics') { try { json(res, 200, await app.analytics(String(q.get('symbol')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/analytics/profile') { try { json(res, 200, await app.marketProfile(String(q.get('symbol')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/analytics/hours') { try { json(res, 200, await app.hourGroups()); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/analytics/markets') { try { json(res, 200, await marketBook.view(gradeScan.on)); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/analytics/before') { try { json(res, 200, await app.before({ symbol: String(q.get('symbol')), side: q.get('side') === 'sell' ? 'sell' : 'buy', entry: Number(q.get('entry')), stop: Number(q.get('stop')), target: Number(q.get('target')), size: Number(q.get('size')) || undefined, hold: q.get('hold') === 'week' ? 'week' : 'day' })); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/analytics/row') { json(res, 200, { row: marketBook.row(String(q.get('symbol'))) ?? null }); return; }
    if (p === '/api/analytics/alike') { try { json(res, 200, q.get('symbol') ? { partners: marketBook.partners(String(q.get('symbol'))) } : marketBook.matrix(String(q.get('symbols') || '').split(',').filter(Boolean))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/analytics/models') { try { const sym = String(q.get('symbol')), part = q.get('part'); json(res, 200, part === 'wide' ? await wideModels(app, marketBook, sym) : part === 'trades' ? await tradeModels(app, myJournal.list().entries, paper.all()) : await marketModels(app, sym)); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/losses') { try { json(res, 200, await lossCheck(app, String(q.get('symbol')), q.get('side') === 'short' ? 'short' : 'long', watch.journal().entries, myJournal.list().entries, paper.all(), q.get('from'))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/analytics/account') { try { json(res, 200, await accountAnalytics(app, myJournal.list().entries, paper.all())); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/timestats') { try { json(res, 200, { stats: await app.timeStats(String(q.get('symbol'))) }); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/backtest') {
      const tf = q.get('tf');
      if (!isTf(tf)) { json(res, 400, { error: 'bad timeframe' }); return; }
      const setup = String(q.get('setup'));
      await loadAddons();
      if (!SETUPS.some((s) => s.id === setup)) { json(res, 400, { error: 'bad setup' }); return; }
      const dir = q.get('direction');
      const rule = { setup: setup as Setup, direction: (dir === 'long' || dir === 'short' ? dir : 'both') as 'both' | 'long' | 'short', withTrend: q.get('withTrend') === '1', targetR: Number(q.get('targetR')), maxBars: Number(q.get('maxBars')), stopPadAtr: Number(q.get('stopPadAtr')), cost: Number(q.get('cost')) };
      try { json(res, 200, { result: await app.backtest(String(q.get('symbol')), tf, rule, Number(q.get('asof')) || undefined) }); }
      catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/news') {
      try { json(res, 200, await app.news.load()); } catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/outlook') {
      const tf = q.get('tf');
      if (!isTf(tf)) { json(res, 400, { error: 'bad timeframe' }); return; }
      try { json(res, 200, { outlook: await app.outlook(String(q.get('symbol')), tf, Number(q.get('asof')) || undefined) }); }
      catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/happened') { try { json(res, 200, await app.happened(String(q.get('symbol')), askOf(q.get('kind'), q.get('dir'), q.get('size'), q.get('what')))); } catch (e) { json(res, 200, { error: (e as Error).message }); } return; }
    if (p === '/api/history-says') {
      const tf = q.get('tf'); if (!isTf(tf)) { json(res, 400, { error: 'bad timeframe' }); return; }
      try { json(res, 200, await app.historySays(String(q.get('symbol')), tf, true)); } catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/measure') {
      const tf = q.get('tf');
      if (!isTf(tf)) { json(res, 400, { error: 'bad timeframe' }); return; }
      try { json(res, 200, await app.measure(String(q.get('symbol')), tf, Number(q.get('asof')) || undefined)); }
      catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/scorecard') { json(res, 200, await app.scorecard()); return; }
    if (p === '/api/history') { try { json(res, 200, await history.list(Number(q.get('days')) || 30)); } catch (e) { json(res, 200, { trades: [], loading: 0, error: (e as Error).message }); } return; }
    if (p === '/api/trades') {
      try { json(res, 200, await app.trades()); } catch (e) { json(res, 200, { error: (e as Error).message }); }
      return;
    }

    if (p === '/api/alerts' && req.method === 'POST') { const body = await readBody(req); json(res, 200, { alerts: app.changeAlerts(body.put, body.drop) }); return; }
    if (p.startsWith('/api/state/') && req.method === 'PUT') {
      const key = p.slice('/api/state/'.length);
      const body = await readBody(req);
      const from = [...clients].find((c) => c.cid && c.cid === req.headers['x-client-id']);
      app.setState(key, body.value, from);
      json(res, 200, { ok: true });
      return;
    }
    if (p === '/api/setup' && req.method === 'GET') { json(res, 200, setupStatus(app.settings.tokenFile)); return; }
    if (p === '/api/setup/keys' && req.method === 'POST') { // values go straight to the private keys file; nothing is echoed back or logged
      const err = saveKeys(app.settings.tokenFile, await readBody(req));
      outside.forgetEarnings();
      json(res, 200, err ? { ok: false, error: err } : { ok: true, ...setupStatus(app.settings.tokenFile) });
      return;
    }
    if (p === '/api/reader' && (req.method === 'GET' || req.method === 'POST')) { // the owner's own AI program: on or off, and how to add it. The key itself is never sent
      if (req.method === 'POST') { const b = await readBody(req); reader.set({ on: b.on, account: b.account }); }
      json(res, 200, { available: reader.available, on: reader.on, account: reader.account, asked: reader.asked, node: process.execPath, file: path.join(ROOT, 'server', 'mcp-boobook.mjs'), data: process.env.MYCHARTS_DATA ? DATA : undefined, tools: reader.on ? reader.list().length : 0 }); return;
    }
    if (p === '/api/brokers' && req.method === 'GET') { json(res, 200, { brokers: await brokerList(), checks: Object.fromEntries(brokerChecks) }); return; }
    if (p === '/api/brokers/keys' && req.method === 'POST') { // like the other keys: saved privately, never echoed back or logged
      const b = (await readBody(req)) as any, id = String(b?.id || '');
      try { if (b?.forget === true) forgetBrokerKeys(id); else { const err = await saveBrokerKeys(id, b?.keys || {}); if (err) { json(res, 200, { ok: false, error: err }); return; } } json(res, 200, { ok: true, brokers: await brokerList() }); } catch (e) { json(res, 200, { ok: false, error: (e as Error).message }); }
      return;
    }
    if (p === '/api/brokers/check' && req.method === 'POST') {
      const b = (await readBody(req)) as any, id = String(b?.id || ''), orders = b?.orders === true;
      if (!findBrokers().some((x) => x.id === id)) { json(res, 200, { ok: false, error: 'There is no broker file with that name.' }); return; }
      if ([...brokerChecks.values()].some((c) => c.running)) { json(res, 200, { ok: false, error: 'A check is already running. Wait for it to finish.' }); return; }
      if (orders && b?.confirm !== 'place test trades on my demo account') { json(res, 200, { ok: false, error: 'confirmation required' }); return; }
      const run = orders ? checkOrders : checkBroker; brokerChecks.set(id, { id, kind: orders ? 'orders' : 'read', running: true, at: Math.floor(Date.now() / 1000), items: [] });
      void run(id, { onStep: (c) => brokerChecks.set(id, { ...c, items: [...c.items] }), tradingOn: () => !!app.settings.trading.enabled }).then((c) => { brokerChecks.set(id, c); log(`broker ${id} ${c.kind} check: ${c.verdict}`); }, (e) => { brokerChecks.set(id, { id, kind: orders ? 'orders' : 'read', running: false, at: Math.floor(Date.now() / 1000), items: [], verdict: 'fail', summary: (e as Error).message }); });
      json(res, 200, { ok: true }); return;
    }
    if (p === '/api/feed' && req.method === 'POST') {
      const body = await readBody(req);
      const own = typeof body.mode === 'string' && body.mode.startsWith('own-') && findBrokers().some((b) => `own-${b.id}` === body.mode);
      if (!own && body.mode !== 'mock' && body.mode !== 'ctrader' && body.mode !== 'oanda' && body.mode !== 'crypto') { json(res, 400, { error: 'bad mode' }); return; }
      if (body.mode === 'ctrader' && body.confirm !== 'I understand this connects to cTrader') { json(res, 400, { error: 'confirmation required' }); return; }
      if (body.mode === 'oanda' && body.confirm !== 'I understand this connects to OANDA') { json(res, 400, { error: 'confirmation required' }); return; }
      if (own && body.confirm !== 'I understand this connects to my broker') { json(res, 400, { error: 'confirmation required' }); return; }
      app.useFeed(body.mode);
      broadcast({ t: 'state', key: 'settings', value: publicSettings() });
      broadcast({ t: 'state', key: 'workspace', value: app.workspace }); // charts may have been moved to a market the new source has
      broadcast({ t: 'reconnected' });
      json(res, 200, { ok: true });
      return;
    }
    if (p === '/api/order' && req.method === 'POST') { // placed by hand only; `send: true` must be given to reach the broker
      const body = await readBody(req);
      try { json(res, 200, await app.order(body.order || {}, body.send === true && body.confirm === 'send this order', body.ref ? String(body.ref).slice(0, 60) : undefined)); } catch (e) { json(res, 200, { ok: false, error: (e as Error).message }); }
      return;
    }
    if (p === '/api/order/result' && req.method === 'POST') { const body = await readBody(req); json(res, 200, await app.orderResult(String(body.ref || ''))); return; }
    if (p === '/api/order/amend' && req.method === 'POST') { const body = await readBody(req); json(res, 200, await app.amendOwn(String(body.id || ''), amendOf(body), body.seenStop == null ? undefined : Number(body.seenStop))); return; }
    if (p === '/api/order/close' && req.method === 'POST') { const body = await readBody(req); json(res, 200, await (body.half === true && body.check === true ? app.halfOf(String(body.id || '')) : app.closeOwn(String(body.id || ''), body.half === true, body.seen == null ? undefined : Number(body.seen)))); return; }
    if (p === '/api/agent/run' && req.method === 'POST') {
      const body = await readBody(req);
      json(res, 200, await agent.start({ prompt: String(body.prompt || '').slice(0, 12000), analyse: !!body.analyse, allowMore: !!body.allowMore }));
      return;
    }
    if (p === '/api/plan/today' && req.method === 'GET') { const day = await app.planDay(); json(res, 200, { day, check: checkPlan(app.plan, Math.floor(Date.now() / 1000), day) }); return; }
    if (p === '/api/briefs' && req.method === 'GET') { json(res, 200, { briefs: agent.listBriefs(), problem: agent.briefProblem, busy: agent.busy(), on: { day: !!app.settings.ai.brief, week: !!app.settings.ai.weekReview, time: app.settings.ai.briefTime }, runsToday: app.runsToday(), maxPerDay: app.settings.ai.maxRunsPerDay }); return; }
    if (p === '/api/briefs' && req.method === 'POST') { const b = (await readBody(req)) as any; json(res, 200, await agent.start({ prompt: '', analyse: false, allowMore: false, brief: b?.kind === 'week' ? 'week' : 'day' })); return; }
    if (p === '/api/setups' && req.method === 'GET') { const lh = lookHoursNow(); json(res, 200, { setups: agent.listSetups(), looks: agent.looks.slice(0, 8), watch: { on: !!app.settings.ai.watch, from: app.settings.ai.watchFrom ?? '07:00', to: app.settings.ai.watchTo ?? '23:00', open: lh.open, runsToday: agent.watchRunsSince(lh.countFrom), maxPerDay: app.settings.ai.watchMaxPerDay, instant: app.settings.ai.watchInstant !== false && app.settings.grade.allMarkets, instantToday: agent.instantRunsSince(lh.countFrom), instantPerDay: app.settings.ai.watchInstantPerDay ?? 8, everyMinutes: Math.max(15, app.settings.ai.watchEveryMinutes), aiAlerts: app.alerts.filter((a) => a.owner === 'ai' && a.active).length } }); return; }
    if (p === '/api/memory' && req.method === 'GET') { json(res, 200, { candles: candleStore.state, memory: memory.view() }); return; }
    if (p === '/api/aijournal' && req.method === 'GET') { const v = aiJournal.view(), used = new Set(v.daily.map((c) => c.strategy)); json(res, 200, { ...v, names: Object.fromEntries((await catalogue()).filter((x) => x.kind === 'strategy' && (used.has(x.id) || v.groups.some((g) => g.key === `strat:${x.id}`))).map((x) => [x.id, x.name])) }); return; }
    if (p === '/api/paper' && req.method === 'GET') { const want = String(url.searchParams.get('section') || ''); json(res, 200, paper.view((SECTIONS as readonly string[]).includes(want) ? want : '')); return; }
    if (p === '/api/gradescan' && req.method === 'GET') {
      // ?section=Forex keeps the list to one kind of market (a workspace about forex shows forex only)
      const want = String(url.searchParams.get('section') || ''), section = (SECTIONS as readonly string[]).includes(want) ? want : '';
      let only: ((symbol: string) => boolean) | undefined;
      if (section) { const descr = new Map((await app.feed.symbols()).map((s) => [s.name, s.description || ''])); only = (n) => sectionOf(n, descr.get(n)) === section; }
      json(res, 200, { status: gradeScan.status(), section, inSection: only ? gradeScan.countOf(only) : null, best: (await gradeScan.best(12, only)).map((x) => ({ symbol: x.symbol, at: x.at, direction: x.grade.direction, grade: x.grade.grade, met: x.grade.met, of: x.grade.of, missing: x.grade.missing, blockers: x.grade.blockers })) }); return;
    }
    if (p === '/api/refpic' && req.method === 'GET') { // the published example of a strategy, drawn from real prices
      const png = referencePicture(String(url.searchParams.get('id') || ''));
      if (!png) { json(res, 404, { error: 'No picture for that strategy' }); return; }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600' }); res.end(png); return;
    }
    if (p === '/api/chartpic' && req.method === 'GET') { // what the AI sees: one timeframe as a picture, or the picture kept with a reported set-up
      try {
        const id = String(url.searchParams.get('setup') || '');
        let png: Buffer;
        if (id) { if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('unknown set-up'); png = fs.readFileSync(path.join(DATA, 'setup-pics', `${id}.png`)); }
        else {
          const sym = String(url.searchParams.get('symbol') || ''), tf = String(url.searchParams.get('tf') || '15m') as Tf;
          if (!sym || !TFS.includes(tf)) throw new Error('symbol and tf are required');
          png = drawChart({ candles: await app.closedCandles(sym, tf, 500), tf, title: `${sym} ${tf} - what the AI sees`, engine: app.settings.engine }).png;
        }
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); res.end(png);
      } catch (e) { json(res, 404, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/grade' && req.method === 'GET') { // the checklist for one market, both directions, worked out by code (no AI)
      const sym = String(url.searchParams.get('symbol') || '');
      if (!sym || sym.startsWith('$')) { json(res, 400, { error: 'symbol is required (a broker market)' }); return; }
      const asked = url.searchParams.get('tf') || '15m'; if (!isEntryTf(asked)) { json(res, 400, { error: 'That is not an entry chart' }); return; }
      if (!scanSet(app.settings.grade)) { json(res, 200, { symbol: sym, unset: true }); return; }
      const entryTf = asked, usual = entryTf === '15m';
      try { const candles = await gradeCandles(app, sym, undefined, true, entryTf), blockers = await gradeBlockers(app, sym, Math.floor(Date.now() / 1000)); const long = await gradeMarket(app, sym, { direction: 'long', entryTf, noReward: true, candles, blockers }), short = await gradeMarket(app, sym, { direction: 'short', entryTf, noReward: true, candles, blockers }); json(res, 200, { symbol: sym, at: Math.floor(Date.now() / 1000), long, short, entryTf, ...(usual ? { pastYear: { long: pastYear(sym, 'long', long.play?.kind), short: pastYear(sym, 'short', short.play?.kind) }, records: Object.fromEntries(KIND_IDS.map((k) => [k, paper.record(k)])) } : {}) /* the records are for 15-minute entries only */, bars: gradeBars(long.of), conditions: CONDITIONS }); }
      catch (e) { json(res, 400, { error: (e as Error).message }); }
      return;
    }
    if (p === '/api/setups/clear' && req.method === 'POST') { agent.clearSetups(); json(res, 200, { ok: true }); return; }
    if (p === '/api/agent/watch' && req.method === 'POST') { // look now: over the favourites, or at one market only
      const only = String(((await readBody(req).catch(() => null)) as { symbol?: unknown } | null)?.symbol || ''), listed = only ? (await app.feed.symbols()).some((s) => s.name === only) : true;
      if (!listed) { json(res, 200, { ok: false, error: 'The broker does not list that market' }); return; }
      const r = await agent.start({ prompt: '', analyse: false, allowMore: false, watch: only ? { symbol: only, focus: true } : {} }); json(res, 200, r); return;
    }
    if (p === '/api/agent/pick' && req.method === 'POST') { // the paper pick, asked for by hand
      const asia = ((await readBody(req).catch(() => null)) as { asia?: unknown } | null)?.asia === true, only = app.settings.ai.watchOnly;
      if (app.workspace.replay?.active) { json(res, 200, { ok: false, error: 'Close replay first: a paper pick is made on live prices' }); return; }
      if (!agent.busy() && !(await agent.pickCanRun())) { json(res, 200, { ok: false, error: !only && gradeScan.on && !gradeScan.status().passes ? 'Your favourites are closed, and the rest of the broker\'s markets are still being read since the last restart. No AI run was used' : 'Nothing it may look at is open now, so no AI run was used' }); return; }
      const r = await agent.start({ prompt: '', analyse: false, allowMore: false, watch: { daily: true, ...(asia ? { asia: true } : {}), ...(only ? { symbol: only } : {}) } }); log(`${asia ? 'Asian session' : 'daily'} paper pick, asked for by hand: ${r.ok ? 'started' : r.error}`); json(res, 200, r); return;
    }
    if (p === '/api/agent/stop' && req.method === 'POST') { agent.stop(); json(res, 200, { ok: true }); return; }
    if (p === '/api/agent/reset' && req.method === 'POST') { agent.resetChat(); json(res, 200, { ok: true }); return; }
    if (p.startsWith('/api/')) { json(res, 404, { error: 'not found' }); return; }

    // the app itself (built files)
    let rel = decodeURIComponent(p === '/' ? '/index.html' : p);
    let file = path.normalize(path.join(DIST, rel));
    const found = file.startsWith(DIST) && fs.existsSync(file) && !fs.statSync(file).isDirectory();
    // a built file that is gone (the app was updated while a page was open) must not get the page instead: the page reloads itself on this
    if (!found && rel.startsWith('/assets/')) { res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); res.end('not found'); return; }
    if (!found) file = path.join(DIST, 'index.html');
    // built files carry a fingerprint in their name, so a browser may keep them for good; the page itself is always fetched fresh
    const keep = found && rel.startsWith('/assets/');
    if (!fs.existsSync(file)) { res.writeHead(503, { 'content-type': 'text/plain' }); res.end('App not built yet. Run: npm run build'); return; }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': keep ? 'private, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' " + (PUBLIC ? `wss://${PUBLIC.host}` : `ws://127.0.0.1:${PORT} ws://localhost:${PORT}`),
      ...(PUBLIC ? { 'strict-transport-security': 'max-age=31536000', 'referrer-policy': 'same-origin' } : {}),
    });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    log(`http error: ${(e as Error).message}`);
    if (!res.headersSent) json(res, 500, { error: 'server error' });
  }
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  if (!OK_HOSTS.has(String(req.headers.host)) || !OK_ORIGINS.has(String(req.headers.origin)) || !req.url?.startsWith('/ws') || (auth && !auth.signedIn(req.headers.cookie))) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const c = ws as WebSocket & { subs?: Set<string>; cid?: string };
    c.subs = new Set();
    c.cid = new URL(req.url!, `http://${HOST}`).searchParams.get('cid') || undefined;
    clients.add(c);
    c.send(JSON.stringify({ t: 'status', status: app.status() }));
    c.on('message', (data) => {
      let m: any; try { m = JSON.parse(String(data)); } catch { return; }
      if (m.t === 'subs' && Array.isArray(m.list)) {
        const next = new Set<string>();
        for (const s of m.list.slice(0, 48)) if (typeof s.symbol === 'string' && isTf(s.tf)) next.add(`${s.symbol}|${s.tf}`);
        for (const k of next) if (!c.subs!.has(k)) { const [sy, tf] = k.split('|'); if (!isShareSymbol(sy)) app.watchBars(sy, tf as Tf); }
        for (const k of c.subs!) if (!next.has(k)) { const [sy, tf] = k.split('|'); if (!isShareSymbol(sy)) app.unwatchBars(sy, tf as Tf); }
        c.subs = next;
      }
    });
    c.on('close', () => { for (const k of c.subs!) { const [sy, tf] = k.split('|'); if (!isShareSymbol(sy)) app.unwatchBars(sy, tf as Tf); } clients.delete(c); });
  });
});
// when the feed is swapped, re-register what each browser tab is watching
app.on('state', (key: string) => { if (key === 'settings') return; });
const origUse = app.useFeed.bind(app);
app.useFeed = (mode) => { origUse(mode); for (const c of clients) for (const k of c.subs || []) { const [sy, tf] = k.split('|'); if (!isShareSymbol(sy)) app.watchBars(sy, tf as Tf); } };

// The watcher (off unless switched on in Settings): the AI looks over the favourites on a timer, and straight away when one of its own alerts triggers.
const gradeScan = new GradeScan(app);
const candleStore = new CandleStore(app), memory = new Memory(), marketWords = new Map<string, string>(); candleStore.start(); app.remembered = (s, tf) => candleStore.read(s, tf);
const deepHistory = new DeepHistory(app); deepHistory.start(); app.deep = deepHistory; app.pastCalendar = () => readLines('kept-calendar.jsonl');
// the memory is brought up to date after the day's candles are in, and once soon after a start in case that was missed
candleStore.onDone = () => memory.learn(); void memory.start();
const nameMarkets = async () => { for (const s of await app.feed.symbols()) marketWords.set(s.name, s.description || ''); }; setTimeout(() => void nameMarkets().catch(() => undefined), 30000).unref(); setInterval(() => void nameMarkets().catch(() => undefined), 6 * 3600000).unref();
const pastYear = (symbol: string, direction: 'long' | 'short', kind?: string) => { try { return kind ? memory.recall(symbol, sectionOf(symbol, marketWords.get(symbol)), direction, kind)?.text : undefined; } catch (e) { log(`memory: ${(e as Error).message}`); return undefined; } };
agent.pastYear = pastYear;
/** The pictures stay with this copy of the app; without them the words and the link still show. */
const referencePicture = (id: string): Buffer | null => { try { return /^[a-z0-9-]{1,40}$/.test(id) ? fs.readFileSync(path.join(ROOT, 'server', 'refpics', `${id}.png`)) : null; } catch { return null; } };
agent.referencePicture = referencePicture;
const marketBook = new MarketBook(app); gradeScan.book = marketBook; agent.marketBook = marketBook;
const paper = new PaperBook(app), aiJournal = new AiJournal(app); agent.ownJournal = aiJournal;
gradeScan.paper = paper; agent.paperForAi = () => paper.forAi(); agent.kindRecord = (kind) => paper.record(kind); agent.losses = (symbol, side) => lossCheck(app, symbol, side, watch.journal().entries, myJournal.list().entries, paper.all()); agent.tradeModels = () => tradeModels(app, myJournal.list().entries, paper.all());
// a finished trade gets its best and worst price once, a couple at a time
setInterval(() => { void (async () => { for (const e of myJournal.toMeasure().slice(0, 2)) { try { myJournal.measured(e.id, await app.tradeExcursion(e)); } catch { /* the broker was busy: asked again next time */ } } })(); }, 3 * 60000);
setInterval(() => { if (!app.workspace.replay?.active) void paper.sweep().catch((e) => log(`paper: ${(e as Error).message}`)).then(() => aiJournal.sweep()).catch((e) => log(`ai journal: ${(e as Error).message}`)); }, 10 * 60000);
// the looks already on record go into the AI's journal once, when real prices are up
const seedTimer = setInterval(() => { if (app.feed.status().state !== 'live' || app.settings.feedMode === 'mock') return; clearInterval(seedTimer); void aiJournal.seed(agent.looks).catch((e) => log(`ai journal: ${(e as Error).message}`)); }, 60000); seedTimer.unref();
// with a daily loss limit in use, look at the account every five minutes so the day's starting point is set early in the day
setInterval(() => { if (app.plan.on && app.plan.maxDailyLossPct > 0 && app.feed.status().state === 'live') app.planDay().catch(() => undefined); }, 5 * 60000).unref();
agent.allMarkets = gradeScan; gradeScan.start();
watch.notices.onChange = (n) => broadcast(n ? { t: 'notice', n } : { t: 'notices', ...watch.notices.view() });
watch.publicHost = PUBLIC?.host;
agent.notify = (title, body, key, go) => { void watch.push(title, body, key, true, go); };
const lookHoursNow = () => lookHours(app.settings.ai.watchFrom ?? '07:00', app.settings.ai.watchTo ?? '23:00', app.settings.timezone, Math.floor(Date.now() / 1000));
// when each market was last looked at because one of the AI's own alerts was hit
const alertLooked = new Map<string, number>(Object.entries(load<Record<string, number>>('alert-looked', {}))); // on disk, so a restart neither forgets a waiting alert nor looks twice
let lastWatch = Date.now(), lastInstant = agent.lastInstantRun();
// alerts that were touched: plain code waits for the 15-minute candle to close where the AI asked, and only then is a look spent
let alertHit: import('../shared/types').Alert | undefined, checking = false; const alertChecked = new Map<string, number>();
async function checkAlerts() {
  const now = Math.floor(Date.now() / 1000), slot = Math.floor((now - 20) / 900); if (checking || alertHit) return; checking = true;
  try {
    const sectors = app.settings.ai.watchOnly ? null : await agent.sectors();
    for (const a of alertsWaiting(app.alerts, alertLooked, now)) {
      if (sectors && !sectors.fits(a.symbol)) continue; // an older alert outside the chosen sectors: it waits, and no look is spent on it
      const key = `${a.id}@${a.triggeredAt}`; if (alertChecked.get(key) === slot || (app.settings.ai.watchOnly && a.symbol !== app.settings.ai.watchOnly)) continue;
      const c = await app.closedCandles(a.symbol, '15m', 4); if (alertChecked.size > 200) alertChecked.clear(); alertChecked.set(key, slot);
      if (alertReady(a, c, now) === 'look') { alertHit = a; return; }
    }
  } catch (e) { log(`alert check: ${(e as Error).message}`); } finally { checking = false; }
}
let handedTried = 0;
setInterval(() => { void watchTick().catch((e) => log(`watcher: ${(e as Error).message}`)); }, 20000).unref();
async function watchTick() {
  const ai = app.settings.ai;
  if (!ai.watch || !checklistSet(app.settings.grade) || agent.busy() || app.workspace.replay?.active) return;
  const u = new Date(), dow = u.getUTCDay();
  if (dow === 6 || (dow === 0 && u.getUTCHours() < 21)) return; // markets are shut for the weekend
  // looks are only spent in the owner's hours, and are released evenly across them so a busy hour cannot use up the day
  const hours = lookHoursNow();
  if (!hours.open) return;
  const sectors = ai.watchOnly ? null : await agent.sectors();
  if (agent.busy()) return;
  // straight away: the background scan has just graded a market high enough to be sent, so the AI looks at that one chart now
  if (ai.watchInstant !== false && app.settings.grade.allMarkets && Date.now() - lastInstant >= 10 * 60000 && gradeScan.waiting() > 0) {
    if (agent.instantRunsSince(hours.countFrom) < looksReleased(hours, ai.watchInstantPerDay ?? 8) && app.runsToday() < ai.maxRunsPerDay) {
      const r = gradeScan.takeReady(undefined, ai.watchOnly || sectors?.fits);
      if (r) {
        lastInstant = Date.now();
        void gradeBlockers(app, r.symbol, Math.floor(Date.now() / 1000)).then((blocked) => {
          if (blocked.length) { log(`instant look skipped, ${r.symbol} is blocked: ${blocked.join('; ')}`); return; }
          return agent.start({ prompt: '', analyse: false, allowMore: false, scheduled: true, watch: { symbol: r.symbol, instant: { direction: r.direction, met: r.met, of: r.of } } }).then((x) => log(`instant look at ${r.symbol} ${r.direction} (${r.met} of ${r.of}): ${x.ok ? 'started' : x.error}`));
        }).catch((e) => log(`instant look failed: ${(e as Error).message}`));
        return;
      }
    }
  }
  const handed = agent.watchScreen(); // the screen the Watcher starts from: a whole-market one is read again once a day, so it never works from old prices
  const reread = handed && isBigList(handed.universe) ? handed.universe : sectors?.industries.length ? 'shares-asx-all' : '';
  if (reread) { const b = bigScan.status(reread); if (!b.off && !b.running && Date.now() / 1000 - Math.max(b.at, handedTried) > 20 * 3600) { handedTried = Math.floor(Date.now() / 1000); void bigScan.start(reread).catch((e) => log(`whole-market read for the watcher failed: ${(e as Error).message}`)); } }
  const most = Math.max(1, ai.watchMaxPerDay), used = agent.watchRunsSince(hours.countFrom), released = looksReleased(hours, most);
  if (used >= Math.min(most, released + 2)) return; // one of the AI's own alerts may borrow up to two looks from later in the day
  void checkAlerts();
  const hit = alertHit && alertsWaiting(app.alerts, alertLooked, Math.floor(Date.now() / 1000)).find((a) => a.id === alertHit!.id); alertHit = undefined;
  const due = Date.now() - lastWatch >= Math.max(15, ai.watchEveryMinutes) * 60000;
  if (!hit && (!due || used >= released)) return;
  lastWatch = Date.now();
  // every market in the chosen sectors is shut: a look would find nothing, so none is spent
  if (!hit && sectors && (!sectors.industries.length || app.settings.companyYahoo !== true) && !(await agent.anyOpen(sectors))) { log(`watch run skipped: nothing in ${sectors.words} is open`); return; }
  if (agent.busy()) return;
  if (hit) { alertLooked.set(hit.symbol, Math.floor(Date.now() / 1000)); save('alert-looked', Object.fromEntries([...alertLooked].filter(([, t]) => Date.now() / 1000 - t < 86400))); }
  agent.start({ prompt: '', analyse: false, allowMore: false, scheduled: true, watch: hit ? { symbol: hit.symbol, reason: `${hit.price}: ${hit.note || ''}` } : ai.watchOnly ? { symbol: ai.watchOnly, focus: true } : {} }).then((r) => log(`watch run${hit ? ` (alert on ${hit.symbol})` : ''}: ${r.ok ? 'started' : r.error}`));
}

// account growth: note the broker's own balance figure when it changes, and at least once a day
const balanceKey = () => (lastKey.startsWith(`${app.settings.feedMode}-`) ? lastKey : `${app.settings.feedMode}-${app.status().mode === 'mock' ? 'pretend' : 'account'}`);
let lastBalance: { t: number; b: number } | undefined;
let lastKey = '';
async function noteBalance() {
  const t = await app.trades(), now = Math.floor(Date.now() / 1000);
  if (typeof t.balance !== 'number' || !Number.isFinite(t.balance)) return;
  const key = `${app.settings.feedMode}-${t.accountKind === 'pretend' ? 'pretend' : 'account'}`;
  if (lastBalance && lastKey !== key) lastBalance = undefined;
  lastKey = key;
  if (!lastBalance) lastBalance = readLines<{ t: number; b: number; k: string }>('balance.jsonl').filter((x) => x.k === key).pop();
  if (worthNoting(lastBalance, t.balance, now)) { lastBalance = { t: now, b: t.balance }; appendLine('balance.jsonl', { t: now, b: t.balance, k: key }); }
}
setInterval(() => { noteBalance().catch(() => undefined); }, 5 * 60 * 1000).unref();
setTimeout(() => { noteBalance().catch(() => undefined); }, 30000).unref();

/** Everything the weekly digest needs, gathered from what Boobook already has. Nothing here costs an AI run. */
async function digestInput(): Promise<DigestInput> {
  const now = Date.now() / 1000, movers: DigestInput['movers'] = [];
  for (const sym of app.settings.watchlist.slice(0, 20)) {
    try { const c = await app.closedCandles(sym, 'D', 7); if (c.length >= 6) movers.push({ symbol: sym, weekPct: Number((((c[c.length - 1].close - c[c.length - 6].close) / c[c.length - 6].close) * 100).toFixed(2)) }); } catch { /* a market that will not load is left out */ }
  }
  const hv = await holdingsView().catch(() => ({ rows: [] as HoldingRow[], totals: [] as HoldingTotals[] }));
  const holdings = hv.totals.map((t) => {
    const rows = hv.rows.filter((r) => r.currency === t.currency && r.value !== null), withWeek = rows.filter((r) => r.weekPct !== null).sort((a, b) => b.weekPct! - a.weekPct!);
    const before = rows.reduce((a, r) => a + (r.weekPct === null ? r.value! : r.value! / (1 + r.weekPct / 100)), 0);
    return { currency: t.currency, value: t.value, weekPct: before ? Number((((t.value - before) / before) * 100).toFixed(2)) : null, best: withWeek[0] && { ticker: withWeek[0].ticker, weekPct: withWeek[0].weekPct! }, worst: withWeek.length ? { ticker: withWeek[withWeek.length - 1].ticker, weekPct: withWeek[withWeek.length - 1].weekPct! } : undefined, belowExit: rows.filter((r) => r.exit?.hit).map((r) => r.ticker) };
  });
  const news = await app.news.load().catch(() => null), tz = app.settings.timezone;
  const events = (news?.calendar || []).filter((e) => e.impact === 'High' && e.time > now && e.time < now + 8 * 86400).map((e) => ({ day: localDate(tz, e.time).weekday, currency: e.currency, title: e.title }));
  const key = balanceKey(), bal = readLines<{ t: number; b: number; k: string }>('balance.jsonl').filter((x) => x.k === key), last = bal[bal.length - 1], weekAgo = [...bal].reverse().find((x) => x.t <= now - 7 * 86400) || bal[0];
  return { movers, holdings, scans: scans.list().filter((s) => s.on && s.lastRun).map((s) => ({ name: s.name, matches: s.lastHits?.length || 0, fresh: s.lastNew || [] })), events, balance: last && weekAgo && last !== weekAgo && key.endsWith('account') ? { now: last.b, weekChange: last.b - weekAgo.b, weekPct: weekAgo.b ? ((last.b - weekAgo.b) / weekAgo.b) * 100 : 0 } : undefined };
}
// the weekly digest: one message each Saturday at the set time (display timezone), if phone notifications and the digest are both on
let digestDay = load<string>('digest-day', ''), digestTry = 0;
setInterval(() => {
  const p = app.settings.push;
  if (!p.enabled || !p.digest) return;
  const d = localDate(app.settings.timezone, Date.now() / 1000), day = `${d.y}-${d.m}-${d.d}`, hm = `${String(d.h).padStart(2, '0')}:${String(d.min).padStart(2, '0')}`;
  if (d.weekday !== 'Sat' || hm < (p.digestTime || '08:00') || digestDay === day || Date.now() - digestTry < 10 * 60 * 1000) return;
  digestTry = Date.now(); // if the message service is busy, try again every ten minutes for the rest of the day
  digestInput().then(async (i) => { const t = digestText(i); if (!t || (await watch.push(t.title, t.body))) { digestDay = day; save('digest-day', day); } else log(`weekly digest not sent: ${watch.lastPushError}`); }).catch((e) => log(`weekly digest: ${(e as Error).message}`));
}, 25000).unref();

// dividends on holdings: a phone reminder the day before a share goes ex-dividend and on the day it is paid (looked at every three hours)
setInterval(() => {
  if (!app.settings.push.enabled || !load<Holding[]>('holdings', []).length) return;
  dividendView().then((rows) => { for (const m of dividendReminders(rows, localDay())) void watch.push(m.title, m.body, m.key); }).catch((e) => log(`dividend reminders: ${(e as Error).message}`));
}, 3 * 3600 * 1000).unref();

// holdings with an exit rule: a phone message the first time a holding finishes a day below its exit (checked every half hour, once per day's close)
setInterval(() => {
  if (!app.settings.push.enabled || !load<Holding[]>('holdings', []).some((h) => h.rule)) return;
  holdingsView().then((v) => { for (const r of v.rows) if (r.exit?.hit) void watch.push(`${r.ticker} closed below your exit`, `${r.exit.text} You hold ${r.qty}. Information only, not advice.`, `exit:${r.id}:${r.exit.at}`, true); }).catch((e) => log(`holdings exit check: ${(e as Error).message}`));
}, 30 * 60 * 1000).unref();

// scheduled scans: each runs once on its day at its time (display timezone)
setInterval(() => {
  if (app.workspace.replay?.active) return;
  const d = localDate(app.settings.timezone, Date.now() / 1000);
  scans.tick({ weekday: d.weekday, h: d.h, min: d.min, day: `${d.y}-${d.m}-${d.d}` });
}, 25000).unref();

// optional briefings: a morning brief each weekday and a week in review on Saturday, at the time set in Settings (both off unless switched on)
let lastBrief = '';
setInterval(() => {
  const ai = app.settings.ai;
  if ((!ai.brief && !ai.weekReview) || agent.busy() || app.workspace.replay?.active) return;
  const d = localDate(app.settings.timezone, Date.now() / 1000);
  const day = `${d.y}-${d.m}-${d.d}`, hm = `${String(d.h).padStart(2, '0')}:${String(d.min).padStart(2, '0')}`;
  const kind = d.weekday === 'Sat' ? (ai.weekReview ? 'week' : null) : d.weekday === 'Sun' ? null : ai.brief ? 'day' : null;
  if (!kind || hm !== ai.briefTime || lastBrief === day) return;
  lastBrief = day;
  agent.start({ prompt: '', analyse: false, allowMore: false, scheduled: true, brief: kind }).then((r) => log(`${kind === 'week' ? 'week in review' : 'morning brief'}: ${r.ok ? 'started' : r.error}`));
}, 20000).unref();

// the AI's one paper trade a day (off unless switched on): it has to name its best, so it builds a record of its own picks
let pickShutLogged = 0;
async function pickTick() {
  const ai = app.settings.ai, now = Math.floor(Date.now() / 1000);
  if (agent.busy() || app.workspace.replay?.active || !checklistSet(app.settings.grade)) return;
  const syd = exchangeFor('AUS200')!, asia = !!ai.asiaPick && pickDue(ai.asiaPickTime || ASIA_TIME, syd.tz, now, agent.lastDailyPick(true)) && tradesOn(syd, dayIn(syd.tz, now)); // the Asian one waits for a day Sydney trades
  if (!asia && !(ai.dailyPick && pickDue(ai.dailyPickTime, app.settings.timezone, now, agent.lastDailyPick()))) return;
  if (!(await agent.pickCanRun())) { if (now - pickShutLogged > 4 * 3600) { pickShutLogged = now; log('daily paper pick: nothing it may look at is open, so no look was used'); } return; }
  if (agent.busy()) return;
  const r = await agent.start({ prompt: '', analyse: false, allowMore: false, scheduled: true, watch: { daily: true, ...(asia ? { asia: true } : {}), ...(ai.watchOnly ? { symbol: ai.watchOnly } : {}) } }); log(`${asia ? 'Asian session' : 'daily'} paper pick: ${r.ok ? 'started' : r.error}`);
}
setInterval(() => { void pickTick().catch((e) => log(`daily paper pick: ${(e as Error).message}`)); }, 60000).unref();

// cheap ASX shares: from the whole-market read, which is made again once Sydney has closed and its prices have settled
let cheapTried = 0;
function cheapList(): CheapList {
  const now = Math.floor(Date.now() / 1000), syd = exchangeFor('AUS200')!; if (app.settings.companyYahoo !== true) return { at: now, rows: [], note: YAHOO_OFF };
  const { last } = sydneyDays(now, (d) => tradesOn(syd, d)), s = bigScan.status('shares-asx-all'), settled = sydneyAt(last, '16:45')!, res = bigScan.result('shares-asx-all', 'D');
  if (!s.off && !s.running && s.at < settled && now >= settled && now - cheapTried > 1800) { cheapTried = now; void bigScan.start('shares-asx-all').then((r) => log(`cheap shares: whole ASX read, ${r.kept} kept`)).catch((e) => log(`cheap shares: ${(e as Error).message}`)); }
  const run = bigScan.status('shares-asx-all'), day = res.rows.some((r) => r.relVol !== undefined) ? res.rows.reduce((m, r) => (sydneyDay(r.time) > m ? sydneyDay(r.time) : m), '') : '';
  return { at: now, ...(day ? { day } : {}), ...(run.running ? { reading: { done: run.done, total: run.total } } : {}), rows: day ? cheapShares(res.rows, day) : [] };
}
function asxList(): AsxList { const c = cheapList(), e = bigScan.every('shares-asx-all'); if (c.note) return { at: c.at, rows: [], note: c.note }; // asking also starts the day's read when it is due
  if (!(e.rows.some((r) => r[2] === ETFS) && e.rows.some((r) => r[7])) && !bigScan.status('shares-asx-all').running && c.at - cheapTried > 1800) { cheapTried = c.at; void bigScan.start('shares-asx-all').catch((x) => log(`every ASX share: ${(x as Error).message}`)); } return { at: e.at, rows: e.rows }; }
// the ASX in one look. While Sydney is open the prices are read again every half hour, and only when somebody is looking.
let dayTried = 0; const dayMade = { at: -1, view: undefined as AsxDayView['view'] };
function asxToday(): AsxDayView {
  const l = asxList(); if (l.note) return { at: l.at, note: l.note };
  const syd = exchangeFor('AUS200')!, day = dayIn(syd.tz, l.at || 1), now = Math.floor(Date.now() / 1000), today = dayIn(syd.tz, now), open = tradesOn(syd, today) && now >= sydneyAt(today, '10:25')! && now < sydneyAt(today, '16:40')!;
  if (open && now - l.at > 1800 && now - dayTried > 600) { dayTried = now; void bigScan.again('shares-asx-all').catch((e) => log(`ASX prices: ${(e as Error).message}`)); }
  if (dayMade.at !== l.at) { dayMade.at = l.at; dayMade.view = asxDayView(l.rows); }
  return { at: l.at, view: dayMade.view, ...(dayMade.view?.day === day && l.at < sydneyAt(day, '16:35')! ? { open: true } : {}) };
}
function etfList(): EtfList {
  const l = asxList(); if (l.note) return { at: l.at, rows: [], note: l.note };
  const run = bigScan.status('shares-asx-all'), got = new Map(bigScan.result('shares-asx-all', 'D').rows.filter((r) => r.sector === ETFS).map((r) => [r.symbol, r])), ready = [...got.values()].filter((r) => r.paid !== undefined || r.y1 !== undefined);
  if (got.size && !ready.some((r) => r.paid !== undefined) && !run.running && Date.now() / 1000 - cheapTried > 1800) { cheapTried = Math.floor(Date.now() / 1000); void bigScan.start('shares-asx-all').catch((e) => log(`ETF returns: ${(e as Error).message}`)); } // kept from before returns were worked out
  return { at: l.at, ...(ready.length ? { day: ready.reduce((m, r) => (sydneyDay(r.time) > m ? sydneyDay(r.time) : m), '') } : {}), ...(run.running ? { reading: { done: run.done, total: run.total } } : {}),
    rows: l.rows.filter((r) => r[2] === ETFS).map((r) => { const g = got.get(r[0]); return [r[0], r[1], r[4], r[5], r[6], g?.m1 ?? null, g?.y1 ?? null, g?.y5 ?? null, g?.paid ?? null]; }) };
}
/** Up to four funds side by side: weekly closes with payments put back in. */
async function etfCompare(raw: string): Promise<{ lines: { ticker: string; points: [number, number][] }[] }> {
  const want = [...new Set(raw.split(',').map((t) => cleanTicker(t)).filter((t): t is string => !!t && t.endsWith('.AX')))].slice(0, 4);
  const rows = bigScan.result('shares-asx-all', 'D').rows;
  return { lines: await Promise.all(want.map(async (ticker) => {
    const daily = await app.shares.daily(ticker), doubt = [doubtDay(daily), rows.find((r) => r.symbol === `$${ticker}`)?.doubt].filter((d): d is string => !!d).sort().pop(); // start after any day whose figures do not add up
    return { ticker, points: weekly(doubt ? daily.filter((c) => sydneyDay(c.time) >= doubt) : daily).map((c): [number, number] => [c.time, +c.close.toPrecision(6)]) };
  })) };
}
// shares about to go ex-dividend: read once a trading day, when somebody looks
let divBusy = false, divTried = 0;
function dividendList(): DivList {
  const c = cheapList(), now = Math.floor(Date.now() / 1000), today = dayIn(exchangeFor('AUS200')!.tz, now); if (c.note) return { at: now, rows: [], note: c.note };
  const kept = load<{ day: string; at: number; asked: number; rows: DivRow[] } | null>('asx-dividends', null), all = bigScan.result('shares-asx-all', 'D').rows;
  if (kept?.day !== today && !divBusy && all.length > 50 && now - divTried > 1800) {
    divBusy = true; divTried = now;
    void readDividends(all.map((r) => ({ ticker: r.symbol, name: r.section, sector: r.sector, price: r.close, yieldPct: r.yieldPct, turnover: r.turnover })), today)
      .then((r) => { save('asx-dividends', { day: today, at: Math.floor(Date.now() / 1000), ...r }); log(`dividend dates: ${r.rows.length} coming, ${r.asked} shares read`); }).catch((e) => log(`dividend dates: ${(e as Error).message}`)).finally(() => { divBusy = false; });
  }
  return { at: kept?.at ?? 0, ...(divBusy ? { reading: true } : {}), ...(kept ? { asked: kept.asked } : {}), rows: (kept?.rows ?? []).filter((r) => r.ex >= today) };
}
// the plan for the day, written down half an hour before Sydney opens. Plain code: no AI run. Nothing is written once the market has opened.
async function planTick() {
  const syd = exchangeFor('AUS200')!, now = Math.floor(Date.now() / 1000), day = dayIn(syd.tz, now), at = sydneyAt(day, app.settings.openPlanTime || PLAN_TIME);
  if (at && now >= at - 3600 && now < at && tradesOn(syd, day)) cheapList(); // so the cheap shares are ready by then
  if (app.settings.companyYahoo !== true || !at || now < at || now >= sydneyAt(day, syd.open)! || !tradesOn(syd, day) || app.openPlans.some((p) => p.day === day)) return;
  const p = await app.writePlan(day); if (!p) return; log(`plan before the open: written, ${p.items.length} sectors`); planTold(p, day);
}
const planTold = (p: OpenPlan, day: string) => watch.notices.add('Your plan before the ASX opens', `${planNote(p)}`, `openplan:${day}`, false, undefined, undefined, undefined, 'beforeopen');
setInterval(() => { void planTick().catch((e) => log(`plan before the open: ${(e as Error).message}`)); }, 60000).unref();

// optional once-a-day run before the ASX open (off unless switched on in Settings)
let lastDaily = '';
setInterval(() => {
  const ai = app.settings.ai;
  if (!ai.dailyRun || agent.busy()) return;
  const d = localDate(app.settings.sessionTimezone, Date.now() / 1000);
  const day = `${d.y}-${d.m}-${d.d}`, hm = `${String(d.h).padStart(2, '0')}:${String(d.min).padStart(2, '0')}`;
  if (d.weekday === 'Sat' || d.weekday === 'Sun' || hm !== ai.dailyRunTime || lastDaily === day || app.workspace.replay?.active) return;
  lastDaily = day;
  const ws = structuredClone(app.workspace);
  for (const p of ws.panels) p.symbol = ai.dailyRunSymbol;
  app.setState('workspace', ws);
  agent.start({ prompt: '', analyse: true, allowMore: false, scheduled: true }).then((r) => log(`daily AI run: ${r.ok ? 'started' : r.error}`));
}, 20000).unref();

server.listen(PORT, HOST, () => log(PUBLIC ? `Boobook running for https://${PUBLIC.host} (sign-in required; listening on ${HOST}:${PORT} only)` : `Boobook running at http://${HOST}:${PORT} (this PC only)`));
