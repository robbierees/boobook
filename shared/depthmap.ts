/** One look at the order book: what was waiting, and when. */
export interface BookSnap { t: number; bids: { price: number; size: number }[]; asks: { price: number; size: number }[] }
/** The last minute of the order book laid out as a grid: across is price (low to high), back to front is time (oldest first).
    Prices keep their place while time moves, so size that stays at one price makes a ridge. Each square is the size waiting in that slice of price. */
export function depthMap(snaps: BookSnap[], rows: number, cols: number) {
  const list = snaps.slice(-rows).filter((s) => s.bids.length + s.asks.length), ps = list.flatMap((s) => [...s.bids, ...s.asks].map((q) => q.price)); if (!ps.length) return null;
  const lo = Math.min(...ps), hi = Math.max(...ps), step = (hi - lo) / cols || 1, size = new Float64Array(rows * cols), side = new Int8Array(rows * cols), skip = rows - list.length; let most = 0;
  const slot = (p: number) => Math.max(0, Math.min(cols - 1, Math.floor((p - lo) / step)));
  list.forEach((s, r) => { for (const [q, w] of [...s.bids.map((x) => [x, 1] as const), ...s.asks.map((x) => [x, -1] as const)]) { const i = (skip + r) * cols + slot(q.price); size[i] += q.size; side[i] = w; most = Math.max(most, size[i]); } });
  return { lo, hi, step, size, side, most, rows, cols, /** seconds covered */ secs: Math.round((list[list.length - 1].t - list[0].t) / 1000), at: (i: number) => ({ price: lo + ((i % cols) + 0.5) * step, ago: Math.round((list[list.length - 1].t - (list[Math.floor(i / cols) - skip]?.t ?? NaN)) / 1000) }) };
}
