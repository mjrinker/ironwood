import { useState } from 'react';

/* Small hand-rolled SVG charts — no chart lib, so they look like the rest of the app. */

const H = 150;
const PAD_L = 4;
const PAD_R = 40;
const PAD_B = 18;

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * p;
}

function shortNum(v: number) {
  if (v >= 10000) return Math.round(v / 1000) + 'k';
  if (v >= 1000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(v * 10) / 10);
}

export interface Point {
  label: string;
  value: number;
  sub?: string;
}

export function BarChart({ data, format = shortNum, onSelect }: { data: Point[]; format?: (v: number) => string; onSelect?: (i: number | null) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  const W = 340;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const innerW = W - PAD_L - PAD_R;
  const slot = innerW / Math.max(1, data.length);
  const bw = Math.min(22, slot * 0.58);
  const y = (v: number) => (H - PAD_B) * (1 - v / max);
  const pick = (i: number) => {
    const n = sel === i ? null : i;
    setSel(n);
    onSelect?.(n);
  };
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={PAD_L} x2={W - PAD_R} y1={y(max * f)} y2={y(max * f)} stroke="var(--line)" strokeDasharray={f === 0 ? undefined : '3 4'} />
            <text x={W - PAD_R + 6} y={y(max * f) + 3.5}>
              {format(max * f)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = PAD_L + slot * i + (slot - bw) / 2;
          const h = Math.max(d.value > 0 ? 2 : 0, H - PAD_B - y(d.value));
          const on = sel === i;
          return (
            <g key={i} onClick={() => pick(i)} style={{ cursor: 'pointer' }}>
              <rect x={PAD_L + slot * i} y={0} width={slot} height={H} fill="transparent" />
              <rect x={x} y={H - PAD_B - h} width={bw} height={h} rx={3} fill="var(--accent)" opacity={sel == null || on ? 1 : 0.35} />
              {(data.length <= 8 || i % Math.ceil(data.length / 6) === 0) && (
                <text x={x + bw / 2} y={H - 4} textAnchor="middle">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function LineChart({ data, format = shortNum }: { data: Point[]; format?: (v: number) => string }) {
  const [sel, setSel] = useState<number | null>(null);
  const W = 340;
  if (data.length === 0) return <div className="empty" style={{ padding: 30 }}>No data yet</div>;
  const vals = data.map((d) => d.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || hi * 0.1 || 1;
  const min = Math.max(0, lo - span * 0.15);
  const max = hi + span * 0.15;
  const innerW = W - PAD_L - PAD_R - 8;
  const x = (i: number) => PAD_L + 4 + (data.length === 1 ? innerW / 2 : (innerW * i) / (data.length - 1));
  const y = (v: number) => 10 + (H - PAD_B - 14) * (1 - (v - min) / (max - min));
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join('');
  const cur = sel ?? data.length - 1;
  return (
    <div className="chart">
      <div className="chart-summary" style={{ margin: '0 0 6px' }}>
        <span className="v">{format(data[cur].value)}</span>
        <span className="k">{data[cur].sub ?? data[cur].label}</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        style={{ height: H }}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          data.forEach((_, i) => {
            if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
          });
          setSel(best);
        }}
        onPointerLeave={() => setSel(null)}
      >
        {[0, 0.5, 1].map((f) => {
          const v = min + (max - min) * f;
          return (
            <g key={f}>
              <line x1={PAD_L} x2={W - PAD_R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray="3 4" />
              <text x={W - PAD_R + 6} y={y(v) + 3.5}>
                {format(v)}
              </text>
            </g>
          );
        })}
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {data.map((d, i) => (
          <circle key={i} cx={x(i)} cy={y(d.value)} r={i === cur ? 4 : data.length > 30 ? 0 : 2.5} fill={i === cur ? 'var(--accent)' : 'var(--bg)'} stroke="var(--accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        ))}
        <text x={x(0)} y={H - 3}>
          {data[0].label}
        </text>
        {data.length > 1 && (
          <text x={x(data.length - 1)} y={H - 3} textAnchor="end">
            {data[data.length - 1].label}
          </text>
        )}
      </svg>
    </div>
  );
}

export { shortNum };
