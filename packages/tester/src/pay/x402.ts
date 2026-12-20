import { decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { reasonSuffix, rejectionReason } from "../protocol/rejection.js";
import { HTTPFacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import type { CheckReport } from "@tollbooth/shared";
import { Checks, errMsg, timed } from "../checks.js";
import { PAY_TIMEOUT_MS, makeChainFor, makeFetch, requestInit, type RunOptions } from "../context.js";
import { runCheck } from "../check.js";
import { computeScore } from "../score.js";
import { guardPayment, type PayOptions } from "./guard.js";
import { verifyTransferOnChain } from "./onchain.js";
import type { X402Payer } from "./payers.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HASH = /^[0-9a-f]{64}$/;

/** `tollbooth pay <url>` for x402 endpoints. */
export async function payX402(url: string, payer: X402Payer, o: RunOptions & PayOptions): Promise<CheckReport> {
  const t0 = performance.now() - (o.pre?.report.timings.totalMs ?? 0);
  const base = o.pre ?? (await runCheck(url, o));
  const report = base.report;
  const c = new Checks();
  c.list.push(...report.checks);
  const fetch = makeFetch(o, PAY_TIMEOUT_MS);
  const chain = makeChainFor(o)(base.x402?.network);
  const a = base.x402;
  const finish = (extra: Partial<CheckReport["timings"]> = {}, txHash?: string): CheckReport => ({
    ...report,
    checks: c.list,
    timings: { ...report.timings, ...extra, totalMs: Math.round(performance.now() - t0) },
    ...(txHash ? { txHash } : {}),
    score: computeScore(c.list),
  });

  if (base.detected !== "x402" || !a?.requirements || !a.paymentRequired) return finish();
  const req = a.requirements;
  const decimals = a.asset?.decimals ?? 7;
  if (!guardPayment(c, o, { ...(a.network ? { network: a.network } : {}), amount: safeBig(req.amount), decimals, ...(a.asset?.symbol ? { symbol: a.asset.symbol } : {}) }))
    return finish();

  // Sign (official client).
  let payload: PaymentPayload;
  let signMs: number;
  try {
    ({ value: payload, ms: signMs } = await timed(() => payer.createPayload(a.paymentRequired!, req)));
    c.pass("pay.sign", "Payment payload signed", `Auth entries signed by ${payer.address} with @x402/stellar in ${signMs} ms.`);
  } catch (e) {
    c.fail("pay.sign", "Payment payload signed", `@x402/stellar could not build the payment: ${errMsg(e)}`);
    return finish();
  }

  // Optional direct facilitator /verify (read-only per spec) to time verification.
  let verifyMs: number | undefined;
  if (o.facilitator?.url) {
    const h: Record<string, string> = o.facilitator.apiKey ? { Authorization: `Bearer ${o.facilitator.apiKey}` } : {};
    const fc = new HTTPFacilitatorClient({ url: o.facilitator.url, createAuthHeaders: async () => ({ verify: h, settle: h, supported: h }) });
    try {
      const r = await timed(() => fc.verify(payload, req));
      verifyMs = r.ms;
      if (r.value.isValid) c.pass("facilitator.verify", "Facilitator verifies the payload", `/verify isValid=true in ${r.ms} ms.`);
      else c.fail("facilitator.verify", "Facilitator verifies the payload", `/verify rejected it: ${r.value.invalidReason ?? "no reason"}.`, { response: r.value });
    } catch (e) {
      c.fail("facilitator.verify", "Facilitator verifies the payload", `/verify failed: ${errMsg(e)}`);
    }
  } else c.skip("facilitator.verify", "Facilitator verifies the payload", "Skipped: pass --facilitator to time /verify separately (otherwise verify+settle happen inside the paid request).");

  // Paid request: server verifies + settles via its facilitator.
  const sigHeader = encodePaymentSignatureHeader(payload);
  let paid: Response;
  let settleMs: number;
  try {
    ({ value: paid, ms: settleMs } = await timed(() => fetch(url, requestInit(o, { "PAYMENT-SIGNATURE": sigHeader }))));
  } catch (e) {
    c.fail("paid.status-200", "Paid request succeeds", `Paid request failed: ${errMsg(e)}`);
    return finish(verifyMs !== undefined ? { verifyMs } : {});
  }
  const paidReason = paid.ok ? undefined : await rejectionReason(paid);
  if (paid.ok) await paid.body?.cancel().catch(() => undefined);
  const timings = { ...(verifyMs !== undefined ? { verifyMs } : {}), settleMs };
  c.expect(paid.ok, "paid.status-200", "Paid request succeeds", `HTTP ${paid.status} after payment (${settleMs} ms incl. settlement).`, `HTTP ${paid.status} after payment${reasonSuffix(paidReason)}.`);

  // PAYMENT-RESPONSE
  const prHeader = paid.headers.get("payment-response");
  let txHash: string | undefined;
  if (!prHeader) c.fail("x402.payment-response", "PAYMENT-RESPONSE matches the payment", "No PAYMENT-RESPONSE header on the paid response.");
  else {
    try {
      const s = decodePaymentResponseHeader(prHeader);
      const problems: string[] = [];
      if (s.success !== true) problems.push(`success=${String(s.success)}${s.errorReason ? ` (${s.errorReason})` : ""}`);
      if (!HASH.test(s.transaction ?? "")) problems.push(`transaction ${JSON.stringify(s.transaction)} is not a 64-hex hash`);
      if (s.network !== req.network) problems.push(`network ${s.network} ≠ ${req.network}`);
      if (s.payer && s.payer !== payer.address) problems.push(`payer ${s.payer} ≠ ${payer.address}`);
      if (s.amount !== undefined && s.amount !== req.amount) problems.push(`amount ${s.amount} ≠ ${req.amount}`);
      if (HASH.test(s.transaction ?? "")) txHash = s.transaction;
      if (problems.length) c.fail("x402.payment-response", "PAYMENT-RESPONSE matches the payment", problems.join("; ") + ".", { settlement: s });
      else c.pass("x402.payment-response", "PAYMENT-RESPONSE matches the payment", `success, tx ${s.transaction}.`, { settlement: s });
    } catch (e) {
      c.fail("x402.payment-response", "PAYMENT-RESPONSE matches the payment", `Could not decode PAYMENT-RESPONSE: ${errMsg(e)}`);
    }
  }

  if (txHash && a.network) {
    await verifyTransferOnChain(c, chain, { hash: txHash, network: a.network, asset: req.asset, from: payer.address, to: req.payTo, amount: BigInt(req.amount) }, { ...(o.txWaitMs ? { waitMs: o.txWaitMs } : {}), ...(o.txPollMs ? { pollMs: o.txPollMs } : {}) });
  } else c.skip("onchain.tx-success", "Transaction succeeded on-chain", "Skipped: no settlement transaction hash.");

  if (o.replayTest !== false) await replayTest(c, () => fetch(url, requestInit(o, { "PAYMENT-SIGNATURE": sigHeader })));
  else c.skip("replay.rejected", "Replayed payment is rejected", "Skipped (--no-replay).");

  if (o.expiryTest !== false) await expiryTestX402(c, url, payer, a.paymentRequired, req, o);
  else c.skip("expiry.rejected", "Expired payment is rejected", "Skipped: expiry test off (--no-expiry; the web tester never runs it).");

  return finish(timings, txHash);
}

/** replay.rejected — resending the exact same payment must not be served again. */
export async function replayTest(c: Checks, send: () => Promise<Response>) {
  try {
    const r = await send();
    if (r.ok) {
      await r.body?.cancel().catch(() => undefined);
      c.fail("replay.rejected", "Replayed payment is rejected", `Resending the same payment got HTTP ${r.status}: the server served the resource again without a new payment (no replay protection).`);
    } else c.pass("replay.rejected", "Replayed payment is rejected", `Resending the same payment got HTTP ${r.status}${reasonSuffix(await rejectionReason(r))}.`);
  } catch (e) {
    c.warn("replay.rejected", "Replayed payment is rejected", `Replay request failed at the transport level: ${errMsg(e)}`);
  }
}

async function expiryTestX402(c: Checks, url: string, payer: X402Payer, pr: NonNullable<Parameters<X402Payer["createPayload"]>[0]>, req: PaymentRequirements, o: RunOptions & PayOptions) {
  const id = "expiry.rejected";
  const title = "Expired payment is rejected";
  const shortS = o.shortExpirySeconds ?? 5;
  const waitMs = o.expiryWaitMs ?? 30_000;
  let p: PaymentPayload;
  try {
    p = await payer.createPayload(pr, req, { shortExpirySeconds: shortS });
  } catch (e) {
    c.warn(id, title, `Could not sign the short-expiry payment: ${errMsg(e)}`);
    return;
  }
  await sleep(waitMs);
  try {
    const r = await makeFetch(o, PAY_TIMEOUT_MS)(url, requestInit(o, { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(p) }));
    if (r.ok) {
      await r.body?.cancel().catch(() => undefined);
      c.fail(id, title, `A payment whose authorization expired (~${shortS}s expiry, sent ${Math.round(waitMs / 1000)}s later) got HTTP ${r.status}.`);
    } else c.pass(id, title, `Authorization signed with a ~${shortS}s expiry and sent ${Math.round(waitMs / 1000)}s later got HTTP ${r.status}${reasonSuffix(await rejectionReason(r))}.`);
  } catch (e) {
    c.warn(id, title, `Expired-payment request failed at the transport level: ${errMsg(e)}`);
  }
}

function safeBig(s: unknown): bigint | undefined {
  return typeof s === "string" && /^\d+$/.test(s) ? BigInt(s) : undefined;
}
