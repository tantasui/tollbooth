import type { CheckReport, Network } from "@tollbooth/shared";
import { Checks, errMsg, timed } from "./checks.js";
import { makeChainFor, makeFetch, requestInit, type FetchLike, type RunOptions } from "./context.js";
import { analyzeMpp, type MppAnalysis } from "./protocol/mpp.js";
import { looksLikeInternalError, reasonSuffix, rejectionReason } from "./protocol/rejection.js";
import { analyzeX402, type X402Analysis } from "./protocol/x402.js";
import { computeScore } from "./score.js";

export type Detected = "x402" | "mpp" | "none";

export interface CheckResult {
  report: CheckReport;
  detected: Detected;
  x402?: X402Analysis;
  mpp?: MppAnalysis;
}

/** Detects the protocol from response headers. x402 wins if both are present. */
export function detectProtocol(headers: Headers): Detected {
  if (headers.get("payment-required")) return "x402";
  const wa = headers.get("www-authenticate") ?? "";
  if (/(^|,)\s*Payment\b/i.test(wa)) return "mpp";
  return "none";
}

/** `tollbooth check <url>`: no payment. One unpaid request, then static + read-only checks. */
export async function runCheck(url: string, opts: RunOptions = {}): Promise<CheckResult> {
  const c = new Checks();
  const checkedAt = new Date().toISOString();
  const fetch = makeFetch(opts);
  const chainFor = makeChainFor(opts);
  const t0 = performance.now();

  let res: Response;
  let challengeMs = 0;
  try {
    const r = await timed(() => fetch(url, requestInit(opts)));
    res = r.value;
    challengeMs = r.ms;
    c.pass("http.reachable", "Endpoint is reachable", `${opts.method ?? "GET"} ${url} answered HTTP ${res.status} in ${r.ms} ms.`);
  } catch (e) {
    c.fail("http.reachable", "Endpoint is reachable", `${opts.method ?? "GET"} ${url} failed: ${errMsg(e)}`);
    return finish(c, { url, checkedAt, protocol: "x402", network: opts.network ?? "stellar:testnet", challengeMs, t0 }, "none");
  }

  c.expect(
    res.status === 402,
    "challenge.status-402",
    "Unpaid request returns 402",
    "HTTP 402 Payment Required.",
    `HTTP ${res.status}; an unpaid request must get 402 Payment Required.${res.status >= 300 && res.status < 400 ? ` Redirects to ${res.headers.get("location")}.` : ""}`,
  );

  const detected = detectProtocol(res.headers);
  const both = detected === "x402" && /(^|,)\s*Payment\b/i.test(res.headers.get("www-authenticate") ?? "");
  if (detected === "none") {
    const body = await res.text().catch(() => "");
    const v1 = /"x402Version"\s*:\s*1/.test(body);
    c.fail(
      "protocol.detected",
      "Payment protocol detected",
      v1
        ? "Body carries an x402 v1 PaymentRequired but no PAYMENT-REQUIRED header. The Stellar exact scheme is x402 v2 only."
        : "No PAYMENT-REQUIRED header (x402 v2) and no WWW-Authenticate: Payment header (MPP).",
      { headers: Object.fromEntries(res.headers) },
    );
    return finish(c, { url, checkedAt, protocol: "x402", network: opts.network ?? "stellar:testnet", challengeMs, t0 }, "none");
  }
  c.pass("protocol.detected", "Payment protocol detected", detected === "x402" ? `x402 (PAYMENT-REQUIRED header)${both ? "; the server also offers MPP" : ""}.` : "MPP (WWW-Authenticate: Payment).");
  await res.body?.cancel().catch(() => undefined);

  if (detected === "x402") {
    const x402 = await analyzeX402(c, res.headers.get("payment-required")!, {
      url,
      ...(opts.network ? { preferNetwork: opts.network } : {}),
      chainFor,
      ...(opts.facilitator ? { facilitator: opts.facilitator } : {}),
    });
    if (opts.badPaymentTest !== false) await badPaymentTest(c, url, opts, fetch);
    const r = finish(c, { url, checkedAt, protocol: "x402", network: x402.network ?? opts.network ?? "stellar:testnet", challengeMs, t0 }, "x402");
    return { ...r, x402 };
  }
  const mpp = await analyzeMpp(c, res.headers, { ...(opts.network ? { preferNetwork: opts.network } : {}), chainFor });
  const protocol = mpp.intent === "channel" ? "mpp-session" : "mpp-charge";
  const r = finish(c, { url, checkedAt, protocol, network: mpp.network ?? opts.network ?? "stellar:testnet", challengeMs, t0 }, "mpp");
  return { ...r, mpp };
}

function finish(
  c: Checks,
  m: { url: string; checkedAt: string; protocol: CheckReport["protocol"]; network: Network; challengeMs: number; t0: number },
  detected: Detected,
): CheckResult {
  const report: CheckReport = {
    url: m.url,
    protocol: m.protocol,
    network: m.network,
    checkedAt: m.checkedAt,
    checks: c.list,
    timings: { challengeMs: m.challengeMs, totalMs: Math.round(performance.now() - m.t0) },
    score: computeScore(c.list),
  };
  return { report, detected };
}

/**
 * x402.bad-payment — a malformed payment must be refused cleanly. Sends a PAYMENT-SIGNATURE
 * that decodes but has no `accepted` field (the input behind x402-foundation/x402#3171, where
 * the server answered with a raw TypeError). Costs nothing: nothing is signed.
 */
export async function badPaymentTest(c: Checks, url: string, opts: RunOptions, fetch: FetchLike) {
  const id = "x402.bad-payment";
  const title = "Malformed payment is refused cleanly";
  const junk = Buffer.from(JSON.stringify({ x402Version: 2, payload: {} })).toString("base64");
  let r: Response;
  try {
    r = await fetch(url, requestInit(opts, { "PAYMENT-SIGNATURE": junk }));
  } catch (e) {
    c.warn(id, title, `The request with a malformed payment failed at the transport level: ${errMsg(e)}`);
    return;
  }
  if (r.ok) {
    await r.body?.cancel().catch(() => undefined);
    c.fail(id, title, `A malformed payment (no \`accepted\`, no signature) got HTTP ${r.status}: the server served the resource without a valid payment.`);
    return;
  }
  const reason = await rejectionReason(r);
  if (r.status >= 500) c.fail(id, title, `A malformed payment got HTTP ${r.status}${reasonSuffix(reason)}. It should be refused with 402 and a reason, not crash.`);
  else if (reason && looksLikeInternalError(reason))
    c.warn(id, title, `Refused with HTTP ${r.status}, but the reason leaks an internal error: "${reason}". See x402-foundation/x402#3171.`);
  else if (r.status === 402) c.pass(id, title, `Refused with HTTP 402${reasonSuffix(reason)}.`);
  else c.warn(id, title, `Refused with HTTP ${r.status}${reasonSuffix(reason)}; x402 servers answer an invalid payment with 402.`);
}
