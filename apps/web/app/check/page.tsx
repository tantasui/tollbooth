import type { Metadata } from "next";
import { runCheck } from "@tollbooth/tester";
import type { CheckReport } from "@tollbooth/shared/types";
import { assertPublicUrl, guardedFetch } from "@/lib/guard";
import { decodeReport, encodeReport } from "@/lib/share";
import { sampleReports } from "@/lib/fixtures";
import { CheckForm } from "./CheckForm";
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
      <h1>Check a paid endpoint</h1>
      <p className="lede">
        Paste an x402 or MPP endpoint on Stellar. Tollbooth walks every step an agent would take to pay it and
        scores the result.
      </p>
      <CheckForm url={report?.url ?? url} payEnabled={payEnabled} cap={cap} />
      {error && <p className="error" role="alert">{error}</p>}
      {report && <Report report={report} shareHref={`/check?r=${encodeReport(report)}`} />}
      {!report && !error && example && (
        <p className="meta after-form">
          No URL yet? <a href={`/check?r=${encodeReport(example.data)}`}>See a real report</a> (Stellar&apos;s x402 demo, recorded
          on testnet). Same checks from a terminal: <code>npx tollbooth-stellar check &lt;url&gt;</code>.
        </p>
      )}
    </>
  );
}
