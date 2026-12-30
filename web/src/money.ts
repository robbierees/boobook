// What a price move is worth in the account's own money, for every place on screen that suggests a size.
import { useEffect, useState } from 'react';
import { get } from './api';

/** `rate`: what 1.0 of price on one unit is worth in the account's currency. Missing when the broker gives no way to work it out. */
export interface MoneyInfo { rate?: number; from?: string; to?: string; step?: number; /** units in one lot, when the broker says */ lot?: number }

const KEEP = 60000;
const cache = new Map<string, { at: number; v: MoneyInfo }>();
const asking = new Map<string, Promise<void>>();

export const moneyNow = (symbol: string): MoneyInfo => cache.get(symbol)?.v || {};

function load(symbol: string): Promise<void> {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < KEEP) return Promise.resolve();
  let p = asking.get(symbol);
  if (!p) {
    p = get<MoneyInfo>(`/api/money?symbol=${encodeURIComponent(symbol)}`).then((v) => { cache.set(symbol, { at: Date.now(), v }); }).catch(() => undefined).finally(() => { asking.delete(symbol); });
    asking.set(symbol, p);
  }
  return p;
}

/** Keeps the figure fresh while something on screen needs it. Pass '' when nothing does. */
export function useMoney(symbol: string): MoneyInfo {
  const [, again] = useState(0);
  useEffect(() => {
    if (!symbol) return;
    let live = true;
    const go = () => void load(symbol).then(() => { if (live) again((n) => n + 1); });
    go();
    const t = setInterval(go, KEEP + 1000);
    return () => { live = false; clearInterval(t); };
  }, [symbol]);
  return symbol ? moneyNow(symbol) : {};
}
