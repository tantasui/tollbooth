// Payments per day or per week: one series, so no legend. Columns capped at 24px, square,
// in ink on a recessive grid, a hover/focus tooltip per column (hit target wider than the
// mark) and a table view with the same numbers.

import type { Bucket } from "@/lib/explorer";

const W = 720;
const H = 220;
const PAD = { top: 16, right: 12, bottom: 28, left: 36 };

function niceMax(n: number) {
  if (n <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(n));
  const step = [1, 2, 2.5, 5, 10].find((s) => (s * pow * 4) >= n) ?? 10;
  return step * pow * 4;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

export function ActivityChart({ unit, buckets }: { unit: "day" | "week"; buckets: Bucket[] }) {
  if (buckets.length === 0) return <p className="meta">No classified payments in this range.</p>;
  const what = unit === "day" ? "Day" : "Week of";
  const max = niceMax(Math.max(...buckets.map((d) => d.count)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / buckets.length;
  const bar = Math.min(24, Math.max(2, band * 0.7));
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const labelEvery = Math.ceil(buckets.length / 8);
  const first = buckets[0].start;
  const last = buckets[buckets.length - 1].start;

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Classified payments per ${unit}, ${first} to ${last}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? "base" : "grid"} />
            <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="axis">{Number.isInteger(t) ? t : t.toFixed(1)}</text>
          </g>
        ))}
        {buckets.map((d, i) => {
          const cx = PAD.left + band * i + band / 2;
          const h = (d.count / max) * plotH;
          const tipX = Math.min(Math.max(cx, PAD.left + 66), W - PAD.right - 66);
          const text = `${what} ${d.start}: ${d.count} payment${d.count === 1 ? "" : "s"}`;
          return (
            <g key={d.start} className="col" tabIndex={0} aria-label={text}>
              <title>{text}</title>
              <rect x={PAD.left + band * i} y={PAD.top} width={band} height={plotH} className="hit" />
              {h > 0 && <rect x={cx - bar / 2} y={PAD.top + plotH - h} width={bar} height={h} className="mark" />}
              {i % labelEvery === 0 && (
                <text x={cx} y={H - 8} textAnchor="middle" className={(i / labelEvery) % 2 ? "axis alt" : "axis"}>{label(d.start)}</text>
              )}
              <g className="tip" transform={`translate(${tipX},${Math.max(y(d.count) - 10, 22)})`}>
                <rect x={-64} y={-20} width={128} height={22} rx={2} className="tip-bg" />
                <text textAnchor="middle" y={-5} className="tip-text">{label(d.start)}: {d.count}</text>
              </g>
            </g>
          );
        })}
      </svg>
      <details className="table-view">
        <summary>Table view</summary>
        <table>
          <thead><tr><th>{what} (UTC)</th><th className="n">Payments</th></tr></thead>
          <tbody>{buckets.map((d) => <tr key={d.start}><td>{d.start}</td><td className="n">{d.count}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
