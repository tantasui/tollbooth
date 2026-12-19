import type { CheckStatus } from "@tollbooth/shared/types";
import { sampleReports } from "@/lib/fixtures";

const badge: Record<CheckStatus, string> = { pass: "ok", warn: "warn", fail: "bad", skip: "muted" };

export default function CheckPage() {
  const reports = sampleReports();
  return (
    <>
      <h1>Tester</h1>
      <p className="notice">
        Synthetic sample reports. Live checks are not implemented yet (<code>tollbooth check</code>).
      </p>
      {reports.map(({ file, data: r }) => (
        <section key={file} className="report">
          <div className="report-head">
            <div>
              <code>{r.url}</code>
              <div className="meta">
                {r.protocol} · {r.network} · {r.checkedAt} · {r.timings.totalMs} ms
              </div>
            </div>
            <div className={`score ${r.score >= 80 ? "ok" : r.score >= 50 ? "warn" : "bad"}`}>
              {r.score}
            </div>
          </div>
          <table>
            <tbody>
              {r.checks.map((c) => (
                <tr key={c.id}>
                  <td><span className={`badge ${badge[c.status]}`}>{c.status}</span></td>
                  <td>{c.title}<div className="meta">{c.detail}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="meta">fixture: {file}</div>
        </section>
      ))}
    </>
  );
}
