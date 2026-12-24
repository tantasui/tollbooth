import Link from "next/link";
import type { CheckReport } from "@tollbooth/shared/types";
import { expertTx } from "@/lib/explorer";
import { encodeReport } from "@/lib/share";

/** The checks a reader cares about most once money has moved, shown in this order. */
const HIGHLIGHTS = ["facilitator.verify", "paid.status-200", "onchain.transfer", "replay.rejected", "expiry.rejected"];

/**
 * A short version of the toll slip for the home page: the score, then the few lines that
 * show a payment went through. The full report is one link away.
 */
export function SampleSlip({ report: r }: { report: CheckReport }) {
  const passed = r.checks.filter((c) => c.status === "pass").length;
  const shown = HIGHLIGHTS.map((id) => r.checks.find((c) => c.id === id)).filter((c) => c !== undefined);
  const tone = r.score >= 80 ? "ok" : r.score >= 50 ? "warn" : "bad";
  const network = r.network === "stellar:pubnet" ? "pubnet" : "testnet";
  return (
    <section className="slip sample" aria-label="Example report">
      <div className="slip-head">
        <code className="target">{r.url}</code>
        <ul className="slip-facts meta">
          <li>{r.protocol}</li>
          <li>{r.network}</li>
          <li><time dateTime={r.checkedAt}>{r.checkedAt.slice(0, 10)}</time></li>
          {r.txHash && (
            <li className="tx">
              <a href={expertTx(network, r.txHash)}>tx <code>{r.txHash.slice(0, 8)}…</code></a>
            </li>
          )}
        </ul>
        <div className="slip-total">
          <span className="label">Score</span>
          <span className="leader" aria-hidden="true" />
          <span className={`score ${tone}`}>{r.score}<small>/100</small></span>
        </div>
        <p className="tally meta num">{passed} of {r.checks.length} checks passed</p>
      </div>
      <hr className="perf" />
      <div className="slip-body">
        <ol className="lines">
          {shown.map((c) => (
            <li key={c.id} className="line">
              <div className="line-main">
                <span className="line-title">{c.title}</span>
                <span className="leader" aria-hidden="true" />
                <span className={`status ${c.status === "pass" ? "ok" : c.status === "fail" ? "bad" : "warn"}`}>
                  {c.status.toUpperCase()}
                </span>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <p className="slip-foot meta">
        <Link href={`/check?r=${encodeReport(r)}`}>See the full report</Link>: all {r.checks.length} checks, with what each one read.
      </p>
    </section>
  );
}
