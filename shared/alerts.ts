// Indicator alerts: plain rules checked on CLOSED candles only, so an alert can never fire on a candle that later changes.
import { ema, rsi } from './indicators/math';

export type IndicatorCond = 'rsi_above' | 'rsi_below' | 'ema_cross_up' | 'ema_cross_down' | 'macd_cross_up' | 'macd_cross_down' | 'price_above_ema' | 'price_below_ema';
export const COND_LABEL: Record<IndicatorCond, string> = {
  rsi_above: 'RSI (14) crosses above', rsi_below: 'RSI (14) crosses below',
  ema_cross_up: 'EMA 20 crosses above EMA 50', ema_cross_down: 'EMA 20 crosses below EMA 50',
  macd_cross_up: 'MACD crosses above its signal', macd_cross_down: 'MACD crosses below its signal',
  price_above_ema: 'A candle closes above the EMA of length', price_below_ema: 'A candle closes below the EMA of length',
};
/** Conditions that need a number from the user, with its default. */
export const COND_VALUE: Partial<Record<IndicatorCond, number>> = { rsi_above: 70, rsi_below: 30, price_above_ema: 50, price_below_ema: 50 };

const crossed = (a0: number, b0: number, a1: number, b1: number, up: boolean) => [a0, b0, a1, b1].every(Number.isFinite) && (up ? a0 <= b0 && a1 > b1 : a0 >= b0 && a1 < b1);

/** True when the rule became true on the LAST candle given (pass closed candles only). */
export function indicatorHit(cond: IndicatorCond, closes: number[], value?: number): boolean {
  const n = closes.length; if (n < 3) return false;
  const i = n - 1, v = value ?? COND_VALUE[cond] ?? 0;
  if (cond === 'rsi_above' || cond === 'rsi_below') { const r = rsi(closes, 14); return crossed(r[i - 1], v, r[i], v, cond === 'rsi_above'); }
  if (cond === 'ema_cross_up' || cond === 'ema_cross_down') { const a = ema(closes, 20), b = ema(closes, 50); return crossed(a[i - 1], b[i - 1], a[i], b[i], cond === 'ema_cross_up'); }
  if (cond === 'price_above_ema' || cond === 'price_below_ema') { const e = ema(closes, Math.max(2, Math.round(v))); return crossed(closes[i - 1], e[i - 1], closes[i], e[i], cond === 'price_above_ema'); }
  const f = ema(closes, 12), s = ema(closes, 26), m = closes.map((_, k) => f[k] - s[k]);
  const st = m.findIndex(Number.isFinite); if (st < 0) return false;
  const sig = new Array<number>(n).fill(NaN); ema(m.slice(st), 9).forEach((x, k) => { sig[st + k] = x; });
  return crossed(m[i - 1], sig[i - 1], m[i], sig[i], cond === 'macd_cross_up');
}

export function condText(cond: IndicatorCond, value?: number): string {
  return COND_VALUE[cond] !== undefined ? `${COND_LABEL[cond]} ${value ?? COND_VALUE[cond]}` : COND_LABEL[cond];
}
