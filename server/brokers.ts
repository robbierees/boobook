// Finds the drop-in broker files, keeps their keys, and remembers which have passed the order test.
//   brokers/        the ones that come with Boobook
//   data/brokers/   your own. Updates never touch this folder and it is never in git or in a copy you give away.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import type { BrokerView } from '../shared/brokers';
import { BrokerFeed, brokerFaults, type BrokerFetch, type BrokerFile } from './feed/broker';
import type { Feed } from './feed/types';
import type { Candle } from '../shared/types';
import { DATA, ROOT, load, log, save } from './store';

const FOLDERS = () => [{ dir: path.join(DATA, 'brokers'), mine: true }, { dir: path.join(ROOT, 'brokers'), mine: false }];
const NAME = /^[a-z][a-z0-9]{1,24}\.ts$/; // mybroker.example.ts and README.md are left alone
const KEYS = path.join(DATA, 'broker-keys.json');
export interface Found { id: string; file: string; mine: boolean }
export function findBrokers(): Found[] {
  const out: Found[] = [];
  for (const { dir, mine } of FOLDERS()) { let l: string[] = []; try { l = fs.readdirSync(dir).filter((f) => NAME.test(f)).sort(); } catch { /* no such folder yet */ } for (const f of l) { const id = f.slice(0, -3); if (!out.some((x) => x.id === id)) out.push({ id, file: path.join(dir, f), mine }); } }
  return out;
}
/** A broker file may only reach the outside through what Boobook hands it, so everything it sends passes the one gate. */
export function reaches(source: string): string[] {
  const s = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/.*$/gm, '$1'), out: string[] = [];
  if (/^\s*import\s+(?!type\b)/m.test(s) || /\bimport\s*\(|\brequire\s*\(|^\s*export\s+(\*|\{[^}]*\})\s*from\b/m.test(s)) out.push('It must be one file on its own: the only import allowed is "import type".');
  if (/(^|[^.\w])fetch\s*\(|\bnew\s+(WebSocket|XMLHttpRequest|EventSource|Function)\b|\beval\s*\(/.test(s)) out.push('It must send requests with kit.get, kit.send or kit.socket only, so Boobook can check each one.');
  if (/\b(process|globalThis|global)\s*[.[]/.test(s)) out.push('It must not use process or global settings.');
  return out;
}
const hashes = new Map<string, string>();
export async function readBroker(id: string): Promise<{ b: BrokerFile; hash: string }> {
  const f = findBrokers().find((x) => x.id === id); if (!f) throw new Error(`There is no broker file called ${id}.ts`);
  const source = fs.readFileSync(f.file, 'utf8'), hash = createHash('sha256').update(source).digest('hex').slice(0, 24), out = reaches(source); if (out.length) throw new Error(out.join(' '));
  let b: BrokerFile; try { b = ((await import(/* @vite-ignore */ `${pathToFileURL(f.file).href}?v=${hash}`)) as { default: BrokerFile }).default; } catch (e) { throw new Error(`The file has a mistake in it: ${(e as Error).message.split('\n')[0]}`); }
  const bad = brokerFaults(b, id); if (bad.length) throw new Error(bad.join(' ')); return { b, hash };
}

// ---- keys: a private file of their own. Never sent to the browser, never logged
const readKeys = (): Record<string, Record<string, string>> => { try { return JSON.parse(fs.readFileSync(KEYS, 'utf8')); } catch { return {}; } };
export async function saveBrokerKeys(id: string, given: Record<string, unknown>): Promise<string | null> {
  const { b } = await readBroker(id), all = readKeys(), mine = { ...(all[id] || {}) };
  for (const k of b.keys) {
    const v = given?.[k.id]; if (typeof v !== 'string' || !v.trim()) continue; const t = v.trim();
    if (t.length > 4000 || /[\x00-\x1f\x7f]/.test(t)) return `${k.label} has characters in it that cannot be right. Copy it again.`; if (k.options && !k.options.includes(t)) return `${k.label} is not one of the choices.`;
    mine[k.id] = t;
  }
  all[id] = mine; fs.writeFileSync(`${KEYS}.tmp`, JSON.stringify(all, null, 1), { mode: 0o600 }); fs.renameSync(`${KEYS}.tmp`, KEYS); return null;
}
export function forgetBrokerKeys(id: string): void { const all = readKeys(); delete all[id]; fs.writeFileSync(`${KEYS}.tmp`, JSON.stringify(all, null, 1), { mode: 0o600 }); fs.renameSync(`${KEYS}.tmp`, KEYS); }
const keysOf = (b: BrokerFile, id: string) => { const have = readKeys()[id] || {}; return Object.fromEntries(b.keys.map((k) => [k.id, have[k.id] || k.options?.[0] || '']).filter(([, v]) => v)); };

// ---- which exact file passed the order test. Change one letter of the file and it is view-only again
const passed = () => load<Record<string, { hash: string; at: number }>>('broker-passed', {});
export const markPassed = (id: string, hash: string): void => { save('broker-passed', { ...passed(), [id]: { hash, at: Math.floor(Date.now() / 1000) } }); log(`broker ${id}: order test passed on a demo account`); };
export const hashOf = (id: string) => hashes.get(id);

/** Candles already read from a broker that limits them, so they are never asked for twice, even after a restart. */
const keptFor = (id: string) => { const at = (k: string) => path.join(DATA, 'broker-candles', id, `${k.replace(/[^\w.-]/g, '_')}.json`); return {
  read: (k: string): Candle[] => { try { return (JSON.parse(fs.readFileSync(at(k), 'utf8')) as number[][]).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume })); } catch { return []; } },
  write: (k: string, l: Candle[]) => { try { fs.mkdirSync(path.dirname(at(k)), { recursive: true }); fs.writeFileSync(`${at(k)}.tmp`, JSON.stringify(l.map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume]))); fs.renameSync(`${at(k)}.tmp`, at(k)); } catch { /* only costs a repeat read */ } } }; };
const files = new WeakMap<Feed, BrokerFeed>();
export function ownFeed(id: string, fetchImpl?: BrokerFetch): BrokerFeed {
  let hash = '', file: BrokerFile | null = null; const sent = new Set((load<Record<string, string[]>>('broker-orders', {})[id]) || []);
  const f = new BrokerFeed({ id, name: id, kept: keptFor(id), fetch: fetchImpl, load: async () => { const r = await readBroker(id); hash = r.hash; file = r.b; hashes.set(id, hash); return r.b; }, keys: () => (file ? keysOf(file, id) : {}), proven: () => !!hash && passed()[id]?.hash === hash,
    mine: { has: (x) => sent.has(x), add: (x) => { sent.add(x); const all = load<Record<string, string[]>>('broker-orders', {}); save('broker-orders', { ...all, [id]: [...new Set([...(all[id] || []), x])].slice(-1000) }); } } });
  files.set(f, f); return f;
}
export const ownStarters = (f: Feed): string[] => files.get(f)?.file?.starters || [];

/** What the Settings screen shows. Says which keys are saved, never what they are. */
export async function brokerList(): Promise<BrokerView[]> {
  const have = readKeys(), ok = passed();
  return Promise.all(findBrokers().map(async ({ id, mine }): Promise<BrokerView> => {
    try {
      const { b, hash } = await readBroker(id), k = keysOf(b, id);
      return { id, mine, name: b.name, about: b.about, by: b.by, docs: /^https:\/\//.test(b.docs || '') ? b.docs : undefined, orders: !!b.orders?.length, passed: ok[id]?.hash === hash ? ok[id].at : undefined, ready: b.keys.every((x) => x.optional || k[x.id]),
        keys: b.keys.map((x) => ({ id: x.id, label: x.label, hint: x.hint, secret: x.secret !== false, optional: x.optional, options: x.options, saved: !!have[id]?.[x.id], choice: x.options ? k[x.id] : undefined })) };
    } catch (e) { return { id, mine, name: id, about: '', orders: false, ready: false, keys: [], fault: (e as Error).message }; }
  }));
}
