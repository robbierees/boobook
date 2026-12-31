/** Round numbers to rule a graph with: about `want` of them from lo to hi, always 1, 2, 2.5 or 5 times a power of ten apart. */
export function ticks(lo: number, hi: number, want = 4): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return [];
  const raw = (hi - lo) / Math.max(1, want), p = 10 ** Math.floor(Math.log10(raw)), step = p * ([1, 2, 2.5, 5].find((m) => m * p >= raw * 0.999) ?? 10), out: number[] = [];
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9; i++) out.push(+(i * step).toPrecision(12) || 0);
  return out;
}
/** Decimals needed so neighbouring ticks never read the same. */
export function tickDigits(t: number[]): number { if (t.length < 2) return 0; for (let d = 0; d < 8; d++) if (t.every((v) => Math.abs(+v.toFixed(d) - v) < Math.abs(t[1] - t[0]) * 1e-6)) return d; return 8; }
