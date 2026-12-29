// Your own short note on a market, shown on its chart. Kept on your server (in the browser on the try-it site).
import { useSyncExternalStore } from 'react';
import { get, send } from './api';
import { IS_DEMO } from './backend';

let notes: Record<string, string> = {}, loaded = false;
const subs = new Set<() => void>(), KEY = 'boobook-notes';
const emit = () => subs.forEach((f) => f());
export function notesFromServer(n: unknown) { notes = n && typeof n === 'object' ? (n as Record<string, string>) : {}; emit(); }
function load() {
  if (loaded) return; loaded = true;
  if (IS_DEMO) { try { notes = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { notes = {}; } return; }
  get<{ notes?: Record<string, string> }>('/api/notes').then((r) => { notes = r.notes || {}; emit(); }).catch(() => undefined);
}
export function useNote(symbol: string): string {
  load();
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => notes[symbol] || '');
}
export async function saveNote(symbol: string, text: string): Promise<void> {
  const t = text.trim().slice(0, 300);
  if (IS_DEMO) { notes = { ...notes }; if (t) notes[symbol] = t; else delete notes[symbol]; try { localStorage.setItem(KEY, JSON.stringify(notes)); } catch { /* private browsing */ } }
  else { const r = await send<{ notes?: Record<string, string> }>('POST', '/api/notes', { symbol, text: t }); if (r.notes) notes = r.notes; }
  emit();
}
export const noteFor = (symbol: string): string => notes[symbol] || '';
