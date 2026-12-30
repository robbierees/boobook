import type { Visual } from '../../shared/visuals';

// Draws one picture-library entry as a small candle diagram, in the same colours as the charts.
// With `gutter`, line names sit in their own space on the right, clear of the candles.
export function Diagram({ v, gutter = false }: { v: Visual; gutter?: boolean }) {
  const W = 460, H = 230, padL = 10, padR = gutter ? 58 : 10, padT = 22, padB = 16;
  const n = v.bars.length;
  let hi = -Infinity, lo = Infinity;
  for (const [, h, l] of v.bars) { hi = Math.max(hi, h); lo = Math.min(lo, l); }
  for (const m of v.marks) {
    if (m.type === 'box') { hi = Math.max(hi, m.top); lo = Math.min(lo, m.bottom); }
    else if (m.type === 'line' || m.type === 'label') { hi = Math.max(hi, m.price); lo = Math.min(lo, m.price); }
  }
  const pad = (hi - lo) * 0.1; hi += pad; lo -= pad;
  const step = (W - padL - padR) / n, bw = Math.min(22, step * 0.55);
  const x = (i: number) => padL + step * (i + 0.5);
  const y = (p: number) => padT + ((hi - p) / (hi - lo)) * (H - padT - padB);
  const txt = { fill: '#ffffff', fontSize: 14, paintOrder: 'stroke' as const, stroke: '#000000', strokeWidth: 3 };
  return (
    <svg className="diagram" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={v.title}>
      <rect x="0" y="0" width={W} height={H} fill="#000000" />
      {v.marks.map((m, i) => m.type === 'box' && (
        <g key={`b${i}`}>
          <rect x={x(m.from) - step / 2} y={y(m.top)} width={x(m.to ?? n - 1) - x(m.from) + step} height={y(m.bottom) - y(m.top)} fill={m.color} fillOpacity="0.22" stroke={m.color} strokeOpacity="0.9" />
        </g>
      ))}
      {v.bars.map(([o, h, l, c], i) => {
        const col = c >= o ? '#2962ff' : '#ffffff';
        return (
          <g key={i}>
            <line x1={x(i)} x2={x(i)} y1={y(h)} y2={y(l)} stroke={col} strokeWidth="1.5" />
            <rect x={x(i) - bw / 2} y={y(Math.max(o, c))} width={bw} height={Math.max(1.5, Math.abs(y(o) - y(c)))} fill={col} />
          </g>
        );
      })}
      {v.marks.map((m, i) => {
        if (m.type === 'line') {
          const x1 = m.from === undefined ? padL : x(m.from) - step / 2, x2 = m.to === undefined ? W - padR : x(m.to) + step / 2;
          return (
            <g key={`l${i}`}>
              <line x1={x1} x2={x2} y1={y(m.price)} y2={y(m.price)} stroke={m.color || '#ffffff'} strokeWidth="1.2" strokeDasharray={m.dashed ? '5 4' : undefined} />
              {m.label && <text x={gutter ? x2 + 6 : x2 - 4} y={y(m.price) + (gutter ? 5 : -4)} textAnchor={gutter ? 'start' : 'end'} {...txt}>{m.label}</text>}
            </g>
          );
        }
        if (m.type === 'path') {
          const last = m.points[m.points.length - 1];
          return (
            <g key={`p${i}`}>
              <polyline points={m.points.map(([a, p]) => `${x(a)},${y(p)}`).join(' ')} fill="none" stroke={m.color || '#ffffff'} strokeWidth="1.6" />
              {m.label && <text x={x(last[0])} y={y(last[1]) + 14} textAnchor="end" {...txt}>{m.label}</text>}
            </g>
          );
        }
        if (m.type === 'label') {
          const anchor = m.at <= 1 ? 'start' : m.at >= n - 2 ? 'end' : 'middle';
          return <text key={`t${i}`} x={x(m.at)} y={m.below ? y(m.price) + 14 : y(m.price) - 6} textAnchor={anchor} {...txt}>{m.text}</text>;
        }
        return m.label ? <text key={`bl${i}`} x={x(m.from) - step / 2 + 4} y={y(m.top) + 13} {...txt}>{m.label}</text> : null;
      })}
      <text x={padL} y={15} {...txt} fontWeight="700">{v.title}</text>
    </svg>
  );
}
