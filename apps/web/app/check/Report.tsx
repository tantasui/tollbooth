import type { CheckReport, CheckStatus } from "@tollbooth/shared/types";

const GROUP: Record<CheckStatus, string> = { fail: "Failed", warn: "Warnings", pass: "Passed", skip: "Skipped" };
const ORDER: CheckStatus[] = ["fail", "warn", "pass", "skip"];
const TONE: Record<CheckStatus, string> = { pass: "ok", warn: "warn", fail: "bad", skip: "muted" };

/** A check report printed like a toll slip: the score on top, then one line per check. */
export function Report({ report: r, shareHref }: { report: CheckReport; shareHref: string }) {
  const n = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const c of r.checks) n[c.status]++;
  const t = r.timings;
  const tone = r.score >= 80 ? "ok" : r.score >= 50 ? "warn" : "bad";
  return (
    <section className="slip" aria-label="Check report">
      <div className="slip-head">
        <code className="target">{r.url}</code>
        <ul className="slip-facts meta">
          <li>{r.protocol}</li>
          <li>{r.network}</li>
          <li><time dateTime={r.checkedAt}>{new Date(r.checkedAt).toUTCString()}</time></li>
          <li className="num">challenge {t.challengeMs} ms</li>
          {t.verifyMs !== undefined && <li className="num">verify {t.verifyMs} ms</li>}
          {t.settleMs !== undefined && <li className="num">settle {t.settleMs} ms</li>}
          <li className="num">total {t.totalMs} ms</li>
          {r.txHash && <li className="tx">tx <code>{r.txHash}</code></li>}
        </ul>
        <div className="slip-total">
          <span className="label">Score</span>
          <span className="leader" aria-hidden="true" />
          <span className={`score ${tone}`} data-score={r.score}>{r.score}<small>/100</small></span>
        </div>
        <p className="tally meta num">{n.pass} pass · {n.warn} warn · {n.fail} fail{n.skip > 0 && ` · ${n.skip} skipped`}</p>
      </div>
      <hr className="perf" />
      <div className="slip-body">
        {ORDER.filter((s) => n[s] > 0).map((s) => (
          <section key={s} aria-labelledby={`group-${s}`}>
            <h3 id={`group-${s}`} className="slip-group">{GROUP[s]} ({n[s]})</h3>
            <ol className="lines">
              {r.checks
                .filter((c) => c.status === s)
                .map((c) => (
                  <li key={c.id} className="line">
                    <div className="line-main">
                      <span className="line-title">{c.title}</span>
                      <span className="leader" aria-hidden="true" />
                      <span className={`status ${TONE[s]}`}>{c.status.toUpperCase()}</span>
                    </div>
                    <p className="line-detail">{c.detail}</p>
                    <code className="line-id">{c.id}</code>
                  </li>
                ))}
            </ol>
          </section>
        ))}
      </div>
      <p className="slip-foot meta">
        <a href={shareHref}>Permalink to this report</a>. The report lives in the link; nothing is kept on the server.
      </p>
    </section>
  );
}
