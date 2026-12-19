import { samplePayments } from "@/lib/fixtures";

const short = (s: string) => (s.length > 12 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s);

export default function ExplorerPage() {
  const payments = samplePayments();
  return (
    <>
      <h1>Explorer</h1>
      <p className="notice">
        Synthetic sample payments with made-up addresses. Mainnet scanning is not implemented yet.
      </p>
      <table className="wide">
        <thead>
          <tr>
            <th>Closed</th><th>Kind</th><th>Confidence</th><th>Payer → Payee</th>
            <th>Submitter</th><th>Amount</th><th>Why</th>
          </tr>
        </thead>
        <tbody>
          {payments.map(({ file, data: p }) => (
            <tr key={file}>
              <td>{p.closedAt}<div className="meta">ledger {p.ledger}</div></td>
              <td>{p.kind}</td>
              <td><span className={`badge ${p.confidence === "high" ? "ok" : p.confidence === "medium" ? "warn" : "muted"}`}>{p.confidence}</span></td>
              <td><code>{short(p.payer)}</code> → <code>{short(p.payee)}</code></td>
              <td><code>{short(p.submitter)}</code>{p.facilitator && <div className="meta">{p.facilitator}</div>}</td>
              <td>{p.amount}<div className="meta">{short(p.asset)}</div></td>
              <td><ul>{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
