import Link from "next/link";
import type { ClassifiedPayment } from "@tollbooth/shared/types";
import { ActivityChart } from "./ActivityChart";
import {
  assetLabel,
  atLeast,
  bucketDays,
  type Confidence,
  expertAccount,
  expertTx,
  filterStats,
  loadExplorer,
  type Network,
  short,
  type Stats,
  units,
} from "@/lib/explorer";

export const dynamic = "force-dynamic";

const KIND_LABEL: Record<ClassifiedPayment["kind"], string> = {
  x402: "x402",
  "mpp-charge": "MPP charge",
  "mpp-session-open": "MPP session open",
  "mpp-session-close": "MPP session close",
};

const WHY: Record<ClassifiedPayment["kind"], string> = {
  x402: "Why x402",
  "mpp-charge": "Why an MPP charge",
  "mpp-session-open": "Why an MPP session open",
  "mpp-session-close": "Why an MPP session close",
};

const MARKS: Record<Confidence, string> = { low: "■□□", medium: "■■□", high: "■■■" };

/** Confidence is a scale, not a status: the word, with marks for scanning. No status colour. */
function Conf({ level }: { level: Confidence }) {
  return <span className="conf"><span className="marks" aria-hidden="true">{MARKS[level]}</span>{level}</span>;
}

function fmt(n: number) {
  if (n === 0) return "0";
  if (n >= 100) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  // Stellar amounts have 7 decimals; keep tiny ones visible (1 stroop = 0.0000001).
  return n.toLocaleString("en-US", { maximumFractionDigits: n < 0.001 ? 7 : 4 });
}

function Addr({ network, a }: { network: Network; a: string }) {
  return <a href={expertAccount(network, a)} title={a}><code>{short(a)}</code></a>;
}

export default async function ExplorerPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const network: Network = sp.network === "testnet" ? "testnet" : "pubnet";
  const min: Confidence = sp.min === "high" || sp.min === "medium" ? sp.min : "low";
  const data = await loadExplorer(network);
  const payments = data.payments.filter((p) => atLeast(p, min));
  const stats = data.stats ? filterStats(data.stats, data.payments, min) : null;
  const perDay = new Map<string, number>();
  for (const d of stats?.daily ?? []) perDay.set(d.day, (perDay.get(d.day) ?? 0) + d.count);
  const activity = bucketDays([...perDay.entries()].map(([day, count]) => ({ day, count })));
  const link = (o: { network?: Network; min?: Confidence }) =>
    `/explorer?network=${o.network ?? network}&min=${o.min ?? min}`;

  return (
    <>
      <h1>Agent payments on Stellar</h1>
      <p className="lede">
        x402 and MPP payments found by fingerprinting transactions. Every label is a heuristic with its reasons
        attached. <Link href="/explorer/methodology">How it works, and where it is wrong</Link>.
      </p>

      <div className="filters">
        <div className="seg" role="group" aria-labelledby="f-net">
          <span id="f-net">Network</span>
          <span className="seg-links">
            {(["pubnet", "testnet"] as const).map((n) => (
              <Link key={n} href={link({ network: n })} aria-current={n === network}>{n === "pubnet" ? "Mainnet" : "Testnet"}</Link>
            ))}
          </span>
        </div>
        <div className="seg" role="group" aria-labelledby="f-conf">
          <span id="f-conf">Confidence</span>
          <span className="seg-links">
            {(["low", "medium", "high"] as const).map((c) => (
              <Link key={c} href={link({ min: c })} aria-current={c === min}>{c === "low" ? "All" : c === "medium" ? "Medium+" : "High"}</Link>
            ))}
          </span>
        </div>
      </div>

      {data.error && <p className="notice error" role="alert">{data.error}</p>}
      {data.source === "snapshot" && (
        <div className="source meta">
          Recorded on {data.generatedAt?.slice(0, 16).replace("T", " ")} UTC, not live. Payments outside what was read are not counted.
          {stats && stats.coverage.length > 0 && (
            <details>
              <summary>What was read</summary>
              <ul>{stats.coverage.map((c) => <li key={c.mode}>{coverageText(c)}</li>)}</ul>
              {(stats.coverage.length > 1 || stats.coverage.some((c) => c.mode === "events")) && (
                <p>Coverage is uneven, so read a tall bar as &ldquo;read in full&rdquo;, not as &ldquo;busier&rdquo;.</p>
              )}
            </details>
          )}
        </div>
      )}
      {data.source === "none" && !data.error && (
        <p className="notice">No data for this network yet. Run <code>tollbooth-classify ingest</code> and set <code>TOLLBOOTH_EXPLORER_API</code>.</p>
      )}

      {stats && (
        <>
          <dl className="headline" aria-label="Headline numbers">
            <div><dt>payments</dt><dd>{stats.count}</dd></div>
            <div><dt>payers (agents)</dt><dd>{stats.uniquePayers}</dd></div>
            <div><dt>payees (paid APIs)</dt><dd>{stats.uniquePayees}</dd></div>
            {stats.byAsset.slice(0, 2).map((a) => (
              <div key={a.asset}>
                <dt>{assetLabel(a.asset)} paid, avg {fmt(units(a.avgPrice))} each</dt>
                <dd>{fmt(units(a.volume))}</dd>
              </div>
            ))}
          </dl>

          <h2>Payments per {activity.unit}</h2>
          <ActivityChart unit={activity.unit} buckets={activity.buckets} />

          <div className="two-col">
            <section>
              <h2>Top payees <span className="meta">paid APIs</span></h2>
              <div className="scroll">
                <table>
                  <thead><tr><th>Payee</th><th className="n">Payments</th><th className="n">Payers</th><th className="n">Volume</th></tr></thead>
                  <tbody>
                    {stats.topPayees.slice(0, 10).map((r) => (
                      <tr key={r.payee + r.asset}><td><Addr network={network} a={r.payee} /></td><td className="n">{r.count}</td><td className="n">{r.payers}</td><td className="n">{fmt(units(r.volume))} <span className="meta">{assetLabel(r.asset)}</span></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section>
              <h2>Top payers <span className="meta">agents</span></h2>
              <div className="scroll">
                <table>
                  <thead><tr><th>Payer</th><th className="n">Payments</th><th className="n">Payees</th><th className="n">Volume</th></tr></thead>
                  <tbody>
                    {stats.topPayers.slice(0, 10).map((r) => (
                      <tr key={r.payer + r.asset}><td><Addr network={network} a={r.payer} /></td><td className="n">{r.count}</td><td className="n">{r.payees}</td><td className="n">{fmt(units(r.volume))} <span className="meta">{assetLabel(r.asset)}</span></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <p className="meta">
            By kind: {stats.byKind.map((k) => `${KIND_LABEL[k.kind as ClassifiedPayment["kind"]] ?? k.kind} (${k.confidence}) ${k.count}`).join(" · ") || "none"}.
            {" "}By facilitator: {stats.byFacilitator.map((f) => `${f.facilitator} ${f.count}`).join(" · ") || "none"}.
            {" "}Sponsored transfers seen but not labelled: {stats.sponsoredTransfers.unlabelled}.
          </p>
        </>
      )}

      <h2>Payments</h2>
      {payments.length === 0 ? <p className="meta">None at this confidence. Try All, or the other network.</p> : (
        <div className="scroll" role="region" aria-label="Payments" tabIndex={0}>
          <table className="ledger">
            <thead>
              <tr><th>Closed (UTC)</th><th>Kind</th><th>Confidence</th><th>Payer → payee</th><th>Submitter</th><th className="n">Amount</th></tr>
            </thead>
            <tbody>
              {payments.slice(0, 200).map((p) => (
                <tr key={p.txHash}>
                  <td className="when" data-label="Closed (UTC)"><span className="num">{p.closedAt.slice(0, 16).replace("T", " ")}</span><div className="meta"><a href={expertTx(network, p.txHash)} title={p.txHash}><code>{p.txHash.slice(0, 8)}…</code></a></div></td>
                  <td data-label="Kind">{KIND_LABEL[p.kind]}</td>
                  <td data-label="Confidence"><Conf level={p.confidence} /></td>
                  <td data-label="Payer → payee">
                    <Addr network={network} a={p.payer} /> → <Addr network={network} a={p.payee} />
                    <details className="why">
                      <summary>{WHY[p.kind]}</summary>
                      <ul>{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                    </details>
                  </td>
                  <td data-label="Submitter"><Addr network={network} a={p.submitter} />{p.facilitator && <div className="meta">{p.facilitator}</div>}</td>
                  <td className="n" data-label="Amount">{fmt(units(Number(p.amount)))} <span className="meta">{assetLabel(p.asset)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {payments.length > 200 && <p className="meta">Showing 200 of {payments.length}.</p>}
    </>
  );
}

type Coverage = Stats["coverage"][number];
function coverageText(c: Coverage): string {
  if (c.mode === "events") return `events ledgers ${c.fromLedger}–${c.toLedger} (watched payees and channel events only)`;
  if (c.mode === "horizon")
    return `full history of transfers to registered payees from Horizon, ledgers ${c.fromLedger}–${c.toLedger} (${c.txsSeen.toLocaleString("en-US")} transactions)`;
  return `${c.mode} ledgers ${c.fromLedger}–${c.toLedger} (${c.txsSeen.toLocaleString("en-US")} transactions read)`;
}
