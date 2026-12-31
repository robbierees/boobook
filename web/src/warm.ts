// Loads the charts of your other workspaces in the background, two at a time and behind everything on screen, so they are ready when you open them.
import { TF_SECONDS } from '../../shared/timeframes';
import type { Tf } from '../../shared/types';
import { fetchCandles } from './api';
import { keepChart, lastChart } from './remember';
import { getState } from './store';

const MOST = 24, FIRST = 8000, AGAIN = 10 * 60 * 1000;
/** Every chart saved in a workspace that is not on screen now, once each. */
export function waiting(): { symbol: string; tf: Tf }[] {
  const w = getState().workspace, seen = new Set(w.panels.slice(0, w.layout).map((p) => `${p.symbol}|${p.tf}`)), out: { symbol: string; tf: Tf }[] = [];
  const sets = [w.desk ? w.home : undefined, ...(w.desks || []).filter((d) => d.id !== w.desk && d.addons.some((a) => a.type === 'charts')).map((d) => d.charts)];
  for (const s of sets) for (const p of s?.panels.slice(0, s.layout) ?? []) { const k = `${p.symbol}|${p.tf}`; if (!seen.has(k)) { seen.add(k); out.push({ symbol: p.symbol, tf: p.tf }); } }
  return out.slice(0, MOST);
}
let started = false;
export function warmCharts() {
  if (started) return; started = true;
  const round = async () => {
    if (document.visibilityState === 'visible' && !getState().workspace.replay?.active) { const list = waiting(), one = async () => { for (let c = list.shift(); c; c = list.shift()) {
      const mode = getState().settings.feedMode, key = `${mode}|${c.symbol}|${c.tf}`;
      if (lastChart(key, Math.min(TF_SECONDS[c.tf], 300))) continue; // seen in the last half hour
      try { const d = await fetchCandles(c.symbol, c.tf, { count: 600, quiet: true }); if (getState().settings.feedMode === mode) keepChart(key, d); } catch { /* it loads when it is opened */ }
    } }; await Promise.all([one(), one()]); }
    window.setTimeout(round, AGAIN);
  };
  window.setTimeout(round, FIRST);
}
