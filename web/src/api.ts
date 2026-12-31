import type { Candle, Tf } from '../../shared/types';
import { keepAnswer } from './remember';
import { demo } from './backend'; // null in the real app; the try-it copy answers everything inside the browser

export const CLIENT_ID = Math.random().toString(36).slice(2);
const HEADERS = { 'content-type': 'application/json', 'x-my-charts': '1', 'x-client-id': CLIENT_ID };

export async function get<T>(url: string): Promise<T> {
  if (demo) { const j: any = await demo.request('GET', url); if (j && j.error) throw new Error(j.error); keepAnswer(url, j); return j as T; }
  const r = await fetch(url);
  if (r.status === 401) { location.href = '/login'; throw new Error('Please sign in'); }
  const j = await r.json();
  if (j && j.error) throw new Error(j.error);
  keepAnswer(url, j);
  return j as T;
}
export async function send<T>(method: 'POST' | 'PUT', url: string, body: unknown): Promise<T> {
  if (demo) return (await demo.request(method, url, body)) as T;
  const r = await fetch(url, { method, headers: HEADERS, body: JSON.stringify(body) });
  if (r.status === 401) { location.href = '/login'; throw new Error('Please sign in'); }
  return (await r.json()) as T;
}

export function fetchCandles(symbol: string, tf: Tf, opts: { to?: number; count?: number; asof?: number; live?: boolean; /** nobody is waiting for it: goes behind everything on screen */ quiet?: boolean } = {}): Promise<Candle[]> {
  const q = new URLSearchParams({ symbol, tf, count: String(opts.count ?? 600) });
  if (opts.to) q.set('to', String(opts.to));
  if (opts.asof) q.set('asof', String(opts.asof));
  if (opts.live && !opts.asof) q.set('live', '1'); // the main chart: include the candle forming right now
  if (opts.quiet) q.set('quiet', '1');
  return get<Candle[]>(`/api/candles?${q}`);
}

type Handler = (msg: any) => void;
const handlers = new Set<Handler>();
let ws: WebSocket | null = null;
let wanted: { symbol: string; tf: Tf }[] = [];
let everOpen = false;

export function onMessage(h: Handler): () => void { handlers.add(h); return () => handlers.delete(h); }

export function setSubs(list: { symbol: string; tf: Tf }[]) {
  wanted = list;
  if (demo) { demo.subs(list); return; }
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'subs', list }));
}

export function connect() {
  if (demo) { demo.connect((m) => { for (const h of handlers) h(m); }); demo.subs(wanted); for (const h of handlers) h({ t: 'link', up: true }); return; }
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?cid=${CLIENT_ID}`);
  ws.onopen = () => {
    ws!.send(JSON.stringify({ t: 'subs', list: wanted }));
    for (const h of handlers) h({ t: 'link', up: true });
    if (everOpen) for (const h of handlers) h({ t: 'reconnected' }); // refill anything missed while the link was down
    everOpen = true;
  };
  ws.onmessage = (e) => { let m: any; try { m = JSON.parse(e.data); } catch { return; } for (const h of handlers) h(m); };
  ws.onclose = () => { for (const h of handlers) h({ t: 'link', up: false }); setTimeout(connect, 1500); };
}
