// Loads the add-on files on the server: every indicator in shared/indicators/plugins and every strategy in
// shared/strategies/plugins. The browser finds the same files by itself (web/src/plugins.ts).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { IndicatorPlugin } from '../shared/indicators/api';
import type { StrategyPlugin } from '../shared/strategies/api';
import { registerStrategy, SETUPS } from '../shared/engine/backtest';
import { indicatorCard, strategyCard, type CatalogueItem } from '../shared/catalogue';
import { ROOT, log } from './store';

export const INDICATORS = new Map<string, IndicatorPlugin>();
async function folder<T>(dir: string, use: (m: T) => void): Promise<void> {
  let files: string[] = [];
  try { files = fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.ts')).sort(); } catch { return; }
  for (const f of files) {
    try { const m = (await import(pathToFileURL(path.join(ROOT, dir, f)).href)) as { default?: T }; if (m.default) use(m.default); }
    catch (e) { log(`add-on ${dir}/${f} did not load: ${(e as Error).message}`); } // one broken file never stops the rest
  }
}
let loading: Promise<void> | null = null;
/** Load every add-on file once. Safe to call as often as you like. */
export function loadAddons(): Promise<void> {
  return (loading ??= (async () => {
    await folder<IndicatorPlugin>('shared/indicators/plugins', (p) => { if (p.id && typeof p.compute === 'function') INDICATORS.set(p.id, p); });
    await folder<StrategyPlugin>('shared/strategies/plugins', registerStrategy);
  })());
}
/** Everything in the library, indicators first. */
export async function catalogue(): Promise<CatalogueItem[]> {
  await loadAddons();
  return [...[...INDICATORS.values()].map(indicatorCard), ...SETUPS.map(strategyCard)];
}
