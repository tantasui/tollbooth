import type { Metadata } from "next";
import { runCheck } from "@tollbooth/tester";
import type { CheckReport } from "@tollbooth/shared/types";
import { assertPublicUrl, guardedFetch } from "@/lib/guard";
import { decodeReport, encodeReport } from "@/lib/share";
import { sampleReports } from "@/lib/fixtures";
import { PayForm } from "./PayButton";
import { Report } from "./Report";

export const metadata: Metadata = { title: "Tester · Tollbooth" };
export const dynamic = "force-dynamic";

type Search = Promise<{ url?: string; r?: string }>;

export default async function CheckPage({ searchParams }: { searchParams: Search }) {
  const { url = "", r } = await searchParams;
  let report: CheckReport | undefined;
  let error: string | undefined;

  if (r) {
    report = decodeReport(r);
    if (!report) error = "This share link is damaged or not a valid report.";
  } else if (url) {
    try {
      const target = await assertPublicUrl(url);
      report = (await runCheck(target.toString(), { fetch: guardedFetch })).report;
    } catch (e) {
      error = (e as Error).message;
    }
  }

  const payEnabled = Boolean(process.env.TOLLBOOTH_WEB_SECRET);
  const cap = Math.min(Number(process.env.TOLLBOOTH_WEB_MAX ?? "0.01"), 0.05).toString();
  // A real recorded run (shared/fixtures/check-reports/recorded-*), not synthetic data.
  const example = sampleReports().find((r) => r.file === "recorded-x402-stellar-demo-check.json");

  return (
    <>
      <h1>Tester</h1>
      <p className="lede">
        Paste an x402 or MPP endpoint. <strong>Check</strong> reads the 402 challenge and never pays.{" "}
        <strong>Pay on testnet</strong> makes one real testnet payment and verifies it on-chain.
      </p>
      <form method="get" action="/check" className="url-form">
        <input type="url" name="url" required placeholder="https://api.example.com/paid" defaultValue={report?.url ?? url} aria-label="Endpoint URL" />
        <button type="submit">Check</button>
      </form>
      <PayForm url={report?.url ?? url} enabled={payEnabled} cap={cap} />
      {error && <p className="error">{error}</p>}
      {report && <Report report={report} shareHref={`/check?r=${encodeReport(report)}`} />}
      {!report && !error && example && (
        <p className="meta">
          No URL yet? <a href={`/check?r=${encodeReport(example.data)}`}>See a real report</a> (Stellar&apos;s x402 demo, recorded
          on testnet). Same checks from a terminal: <code>pnpm tester check &lt;url&gt;</code>.
        </p>
      )}
    </>
  );
}
