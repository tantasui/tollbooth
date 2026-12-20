import Link from "next/link";
import type { ClassifiedPayment } from "@tollbooth/shared/types";
import { DailyChart } from "./DailyChart";
import {
  assetLabel,
  atLeast,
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
  x402: "Why we think this is x402",
  "mpp-charge": "Why we think this is an MPP charge",
  "mpp-session-open": "Why we think this opens an MPP session",
  "mpp-session-close": "Why we think this closes an MPP session",
};

const badge = (c: string) => (c === "high" ? "ok" : c === "medium" ? "warn" : "muted");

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
  const link = (o: { network?: Network; min?: Confidence }) =>
    `/explorer?network=${o.network ?? network}&min=${o.min ?? min}`;

  return (
    <>
      <h1>Explorer</h1>
      <p className="lede">
        x402 and MPP payments found on Stellar by fingerprinting transactions. Every label is a
        heuristic with its reasons attached. <Link href="/explorer/methodology">How it works, and where it is wrong</Link>.
      </p>

      <div className="filters" role="group" aria-label="Filters">
        <span className="meta">Network</span>
        {(["pubnet", "testnet"] as const).map((n) => (
          <Link key={n} href={link({ network: n })} className={`chip ${n === network ? "on" : ""}`} aria-current={n === network}>{n === "pubnet" ? "Mainnet" : "Testnet"}</Link>
        ))}
        <span className="meta">Confidence</span>
        {(["low", "medium", "high"] as const).map((c) => (
          <Link key={c} href={link({ min: c })} className={`chip ${c === min ? "on" : ""}`} aria-current={c === min}>{c === "low" ? "all" : `${c}+`}</Link>
        ))}
      </div>

      {data.error && <p className="notice error">{data.error}</p>}
      {data.source === "snapshot" && (
        <p className="notice">
          Recorded snapshot from {data.generatedAt?.slice(0, 16).replace("T", " ")} UTC, not live. Coverage:{" "}
          {stats?.coverage.map(coverageText).join("; ") || "unknown"}.
          {" "}Payments outside that range are not counted.
        </p>
      )}
      {data.source === "none" && !data.error && (
        <p className="notice">No data for this network yet. Run <code>tollbooth-classify ingest</code> and set <code>TOLLBOOTH_EXPLORER_API</code>.</p>
      )}

      {stats && (
        <>
          <section className="tiles" aria-label="Headline numbers">
            <div className="tile"><div className="meta">Payments</div><div className="big">{stats.count}</div></div>
            <div className="tile"><div className="meta">Unique payers (agents)</div><div className="big">{stats.uniquePayers}</div></div>
            <div className="tile"><div className="meta">Unique payees (paid APIs)</div><div className="big">{stats.uniquePayees}</div></div>
            {stats.byAsset.slice(0, 2).map((a) => (
              <div className="tile" key={a.asset}>
                <div className="meta">Volume, {assetLabel(a.asset)}</div>
                <div className="big">{fmt(units(a.volume))}</div>
                <div className="meta">avg {fmt(units(a.avgPrice))} per payment</div>
              </div>
            ))}
          </section>

          <h2>Payments per day</h2>
          <DailyChart days={[...perDay.entries()].map(([day, count]) => ({ day, count }))} />
          {(stats.coverage.length > 1 || stats.coverage.some((c) => c.mode === "events")) && (
            <p className="meta">
              Coverage is uneven: {stats.coverage.map((c) => c.mode === "scan"
                ? `every transaction was read for ledgers ${c.fromLedger}–${c.toLedger}`
                : c.mode === "horizon"
                  ? `for payees in the registry, their whole history was read from Horizon (ledgers ${c.fromLedger}–${c.toLedger})`
                  : `elsewhere only transfers to watched payees and channel open/close events were read (ledgers ${c.fromLedger}–${c.toLedger})`).join("; ")}.
              {" "}Read a tall day as "scanned in full", not as "busier".
            </p>
          )}

          <div className="two-col">
            <section>
              <h2>Top payees <span className="meta">(paid APIs)</span></h2>
              <table>
                <thead><tr><th>Payee</th><th>Payments</th><th>Payers</th><th>Volume</th></tr></thead>
                <tbody>
                  {stats.topPayees.slice(0, 10).map((r) => (
                    <tr key={r.payee + r.asset}><td><Addr network={network} a={r.payee} /></td><td>{r.count}</td><td>{r.payers}</td><td>{fmt(units(r.volume))} {assetLabel(r.asset)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section>
              <h2>Top payers <span className="meta">(agents)</span></h2>
              <table>
                <thead><tr><th>Payer</th><th>Payments</th><th>Payees</th><th>Volume</th></tr></thead>
                <tbody>
                  {stats.topPayers.slice(0, 10).map((r) => (
                    <tr key={r.payer + r.asset}><td><Addr network={network} a={r.payer} /></td><td>{r.count}</td><td>{r.payees}</td><td>{fmt(units(r.volume))} {assetLabel(r.asset)}</td></tr>
                  ))}
                </tbody>
              </table>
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
      {payments.length === 0 ? <p className="meta">None at this confidence.</p> : (
        <table className="wide">
          <thead>
            <tr><th>Closed (UTC)</th><th>Kind</th><th>Confidence</th><th>Payer → payee</th><th>Submitter</th><th>Amount</th></tr>
          </thead>
          <tbody>
            {payments.slice(0, 200).map((p) => (
              <tr key={p.txHash}>
                <td>{p.closedAt.slice(0, 16).replace("T", " ")}<div className="meta"><a href={expertTx(network, p.txHash)}>{p.txHash.slice(0, 8)}…</a></div></td>
                <td>{KIND_LABEL[p.kind]}</td>
                <td><span className={`badge ${badge(p.confidence)}`}>{p.confidence}</span></td>
                <td>
                  <Addr network={network} a={p.payer} /> → <Addr network={network} a={p.payee} />
                  <details className="why">
                    <summary>{WHY[p.kind]}</summary>
                    <ul>{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  </details>
                </td>
                <td><Addr network={network} a={p.submitter} />{p.facilitator && <div className="meta">{p.facilitator}</div>}</td>
                <td>{fmt(units(Number(p.amount)))} {assetLabel(p.asset)}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
