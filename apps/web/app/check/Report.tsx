import type { CheckReport, CheckStatus } from "@tollbooth/shared/types";

const LABEL: Record<CheckStatus, string> = { fail: "Fail", warn: "Warn", pass: "Pass", skip: "Skipped" };
const ORDER: CheckStatus[] = ["fail", "warn", "pass", "skip"];
const BADGE: Record<CheckStatus, string> = { pass: "ok", warn: "warn", fail: "bad", skip: "muted" };

export function Report({ report: r, shareHref }: { report: CheckReport; shareHref: string }) {
  const n = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const c of r.checks) n[c.status]++;
  const t = r.timings;
  return (
    <section className="report" aria-label="Check report">
      <div className="report-head">
        <div>
          <code className="target">{r.url}</code>
          <div className="meta">
            {r.protocol} · {r.network} · {new Date(r.checkedAt).toUTCString()}
          </div>
          <div className="meta">
            challenge {t.challengeMs} ms{t.verifyMs !== undefined && ` · verify ${t.verifyMs} ms`}
            {t.settleMs !== undefined && ` · settle ${t.settleMs} ms`} · total {t.totalMs} ms
          </div>
          {r.txHash && (
            <div className="meta">
              tx <code>{r.txHash}</code>
            </div>
          )}
        </div>
        <div className="score-box">
          <div className={`score ${r.score >= 80 ? "ok" : r.score >= 50 ? "warn" : "bad"}`} data-score={r.score}>{r.score}</div>
          <div className="meta">
            {n.pass} pass · {n.warn} warn · {n.fail} fail
          </div>
        </div>
      </div>
      {ORDER.filter((s) => n[s] > 0).map((s) => (
        <div key={s}>
          <h3 className={`group ${BADGE[s]}`}>
            {LABEL[s]} ({n[s]})
          </h3>
          <div className="cards">
            {r.checks
              .filter((c) => c.status === s)
              .map((c) => (
                <article key={c.id} className={`check-card ${BADGE[s]}`}>
                  <header>
                    <span className={`badge ${BADGE[s]}`}>{c.status}</span>
                    <strong>{c.title}</strong>
                  </header>
                  <p>{c.detail}</p>
                  <code className="meta">{c.id}</code>
                </article>
              ))}
          </div>
        </div>
      ))}
      <p className="share">
        Share this result: <a href={shareHref}>permalink</a> (the report is stored in the link; nothing is kept on the server)
      </p>
    </section>
  );
}
