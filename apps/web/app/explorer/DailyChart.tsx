// Daily count of classified payments: one series, so no legend; columns
// capped at 24px with a 4px rounded top, a recessive grid, a hover tooltip
// per column (with a hit target wider than the mark) and a table view.
// Colour: categorical slot 1 of the dataviz reference palette (validated).

import { type Day, fillDays } from "@/lib/explorer";

const W = 720;
const H = 220;
const PAD = { top: 16, right: 12, bottom: 28, left: 36 };

function niceMax(n: number) {
  if (n <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(n));
  const step = [1, 2, 2.5, 5, 10].find((s) => (s * pow * 4) >= n) ?? 10;
  return step * pow * 4;
}

export function DailyChart({ days }: { days: Day[] }) {
  const data = fillDays(days);
  if (data.length === 0) return <p className="meta">No classified payments in this range.</p>;
  const max = niceMax(Math.max(...data.map((d) => d.count)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / data.length;
  const bar = Math.min(24, Math.max(2, band * 0.6));
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const labelEvery = Math.ceil(data.length / 8);

  return (
    <figure className="viz-root chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Classified payments per day, ${data[0].day} to ${data[data.length - 1].day}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="axis">{Number.isInteger(t) ? t : t.toFixed(1)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = PAD.left + band * i + band / 2;
          const h = (d.count / max) * plotH;
          const r = Math.min(4, bar / 2, h);
          const x0 = cx - bar / 2;
          const yb = PAD.top + plotH;
          // Rounded data end, square at the baseline.
          const path = h > 0
            ? `M${x0},${yb} V${yb - h + r} Q${x0},${yb - h} ${x0 + r},${yb - h} H${x0 + bar - r} Q${x0 + bar},${yb - h} ${x0 + bar},${yb - h + r} V${yb} Z`
            : "";
          const tipX = Math.min(Math.max(cx, PAD.left + 60), W - PAD.right - 60);
          return (
            <g key={d.day} className="col" tabIndex={0} aria-label={`${d.day}: ${d.count} payments`}>
              <title>{`${d.day}: ${d.count} payments`}</title>
              <rect x={PAD.left + band * i} y={PAD.top} width={band} height={plotH} className="hit" />
              {path && <path d={path} className="mark" />}
              {i % labelEvery === 0 && (
                <text x={cx} y={H - 8} textAnchor="middle" className="axis">{d.day.slice(5)}</text>
              )}
              <g className="tip" transform={`translate(${tipX},${Math.max(y(d.count) - 10, 22)})`}>
                <rect x={-58} y={-20} width={116} height={22} rx={4} className="tip-bg" />
                <text textAnchor="middle" y={-5} className="tip-text">{d.day}: {d.count}</text>
              </g>
            </g>
          );
        })}
      </svg>
      <details className="table-view">
        <summary>Table view</summary>
        <table>
          <thead><tr><th>Day (UTC)</th><th>Payments</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.day}><td>{d.day}</td><td>{d.count}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
