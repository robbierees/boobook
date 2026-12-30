// Pictures of the charts on screen, for the trade journal. Each chart pane registers itself here.
import type { IChartApi } from 'lightweight-charts';

const panes = new Map<number, { chart: IChartApi; overlay: () => HTMLCanvasElement | null }>();
export function registerChart(index: number, chart: IChartApi, overlay: () => HTMLCanvasElement | null): () => void {
  const entry = { chart, overlay };
  panes.set(index, entry);
  return () => { if (panes.get(index) === entry) panes.delete(index); };
}
/** A JPEG of one chart with its drawings, as a data address, no wider than `maxWidth`. Null when that chart is not on screen. */
export function snapChart(index: number, label: string, maxWidth = 1100): string | null {
  const p = panes.get(index);
  if (!p) return null;
  try {
    const shot = p.chart.takeScreenshot(true), over = p.overlay();
    if (!shot.width || !shot.height) return null;
    const k = Math.min(1, maxWidth / shot.width), out = document.createElement('canvas');
    out.width = Math.round(shot.width * k); out.height = Math.round(shot.height * k);
    const g = out.getContext('2d')!;
    g.drawImage(shot, 0, 0, out.width, out.height);
    if (over && over.width && over.height) g.drawImage(over, 0, 0, out.width, out.height); // trend lines, zones and trade plans sit on their own layer
    g.font = '600 14px Inter, Segoe UI, Boobook Sans, sans-serif'; g.fillStyle = '#ffffff'; g.textBaseline = 'top';
    g.fillText(label, 10, 8);
    return out.toDataURL('image/jpeg', 0.82);
  } catch { return null; }
}
