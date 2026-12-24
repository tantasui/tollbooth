import { Challenge, Receipt } from "mppx";
import type { CheckReport } from "@tollbooth/shared";
import { Checks, errMsg, timed } from "../checks.js";
import { PAY_TIMEOUT_MS, makeChainFor, makeFetch, requestInit, type RunOptions } from "../context.js";
import { runCheck } from "../check.js";
import { computeScore } from "../score.js";
import { decodeEnvelope } from "../stellar/chain.js";
import { NETWORKS } from "../stellar/networks.js";
import { guardPayment, type PayOptions } from "./guard.js";
import { checkInclusionFee, verifyTransferOnChain, waitForTx } from "./onchain.js";
import type { MppPayer } from "./payers.js";
import { reasonSuffix, rejectionReason } from "../protocol/rejection.js";
import { replayTest } from "./x402.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HASH = /^[0-9a-f]{64}$/;

function base(url: string, o: RunOptions & PayOptions) {
  const t0 = performance.now() - (o.pre?.report.timings.totalMs ?? 0);
  return { t0, fetch: makeFetch(o, PAY_TIMEOUT_MS), checkP: o.pre ? Promise.resolve(o.pre) : runCheck(url, o) };
}

function readReceipt(c: Checks, res: Response, id: string): string | undefined {
  try {
    const r = Receipt.fromResponse(res);
    c.pass(id, "Payment-Receipt is present", `status=${r.status}, reference=${r.reference}.`, { receipt: r });
    return r.reference;
  } catch (e) {
    c.fail(id, "Payment-Receipt is present", `No valid Payment-Receipt header: ${errMsg(e)}`);
    return undefined;
  }
}

/** `tollbooth pay <url>` for MPP charge endpoints (pull mode, @stellar/mpp client). */
export async function payMppCharge(url: string, payer: MppPayer, o: RunOptions & PayOptions): Promise<CheckReport> {
  const { t0, fetch, checkP } = base(url, o);
  const check = await checkP;
  const c = new Checks();
  c.list.push(...check.report.checks);
  const a = check.mpp;
  const chain = makeChainFor(o)(a?.network);
  const finish = (extra: Partial<CheckReport["timings"]> = {}, txHash?: string): CheckReport => ({
    ...check.report,
    checks: c.list,
    timings: { ...check.report.timings, ...extra, totalMs: Math.round(performance.now() - t0) },
    ...(txHash ? { txHash } : {}),
    score: computeScore(c.list),
  });
  if (check.detected !== "mpp" || a?.intent !== "charge") return finish();
  if (!guardPayment(c, o, { ...(a.network ? { network: a.network } : {}), ...(a.amount !== undefined ? { amount: a.amount } : {}), decimals: a.asset?.decimals ?? 7, ...(a.asset?.symbol ? { symbol: a.asset.symbol } : {}) }))
    return finish();

  // Fresh challenge (ids are single-use), then sign with the official client.
  const challenge = await fetch(url, requestInit(o));
  let cred: string;
  let signMs: number;
  try {
    ({ value: cred, ms: signMs } = await timed(() => payer.createCredential(challenge)));
    c.pass("pay.sign", "Payment credential signed", `@stellar/mpp built and signed the transfer for ${payer.address} in ${signMs} ms.`);
  } catch (e) {
    c.fail("pay.sign", "Payment credential signed", `@stellar/mpp could not build the payment: ${errMsg(e)}`);
    return finish();
  }

  let paid: Response;
  let settleMs: number;
  try {
    ({ value: paid, ms: settleMs } = await timed(() => fetch(url, requestInit(o, { Authorization: cred }))));
  } catch (e) {
    c.fail("paid.status-200", "Paid request succeeds", `Paid request failed: ${errMsg(e)}`);
    return finish();
  }
  const paidReason = paid.ok ? undefined : await rejectionReason(paid);
  if (paid.ok) await paid.body?.cancel().catch(() => undefined);
  c.expect(paid.ok, "paid.status-200", "Paid request succeeds", `HTTP ${paid.status} after payment (${settleMs} ms incl. on-chain settlement).`, `HTTP ${paid.status} after payment${reasonSuffix(paidReason)}.`);
  const ref = paid.ok ? readReceipt(c, paid, "mpp.receipt") : undefined;
  const txHash = ref && HASH.test(ref) ? ref : undefined;
  if (ref && !txHash) c.warn("mpp.receipt.tx", "Receipt references the transaction", `Receipt reference ${ref} is not a transaction hash; cannot verify on-chain.`);

  if (txHash && a.network && a.assetId && a.recipient && a.amount !== undefined)
    await verifyTransferOnChain(c, chain, { hash: txHash, network: a.network, asset: a.assetId, from: payer.address, to: a.recipient, amount: a.amount }, { ...(o.txWaitMs ? { waitMs: o.txWaitMs } : {}), ...(o.txPollMs ? { pollMs: o.txPollMs } : {}) });
  else c.skip("onchain.tx-success", "Transaction succeeded on-chain", "Skipped: no settlement transaction hash.");

  if (o.replayTest !== false) await replayTest(c, () => fetch(url, requestInit(o, { Authorization: cred })));
  else c.skip("replay.rejected", "Replayed payment is rejected", "Skipped (--no-replay).");

  if (o.expiryTest !== false) {
    const id = "expiry.rejected";
    const title = "Expired payment is rejected";
    // @stellar/mpp clients bound the transaction by the challenge's `expires` when it has one,
    // and only fall back to the `timeout` option without it. So the honest test is: sign
    // against a fresh challenge, wait until it has expired, then send.
    // feePayer (sponsored) servers rebuild the tx; the auth entry then expires
    // ~ceil(timeout/5)+10 ledgers out (@stellar/mpp), so the no-expires wait is longer.
    const sponsored = (a.challenge?.request as { methodDetails?: { feePayer?: boolean } } | undefined)?.methodDetails?.feePayer === true;
    try {
      const ch2 = await fetch(url, requestInit(o));
      const expiresAt = Date.parse(Challenge.fromResponse(ch2).expires ?? "");
      const shortS = o.shortExpirySeconds ?? 1;
      let waitMs: number;
      let what: string;
      if (Number.isFinite(expiresAt)) {
        waitMs = Math.max(0, expiresAt - Date.now()) + (o.expiryMarginMs ?? 6_000);
        what = `A payment signed against a challenge that expires at ${new Date(expiresAt).toISOString()}, sent ${Math.round(waitMs / 1000)}s later`;
        const cap = o.expiryWaitMs ?? 60_000;
        if (waitMs > cap) {
          await ch2.body?.cancel().catch(() => undefined);
          c.skip(id, title, `Skipped: the challenge is valid for ${Math.round((expiresAt - Date.now()) / 1000)}s, and @stellar/mpp payments are bound to it, so the test must wait that long. Run with --expiry-wait ${Math.ceil(waitMs / 1000) * 1000 + 10_000} to include it.`);
          return finish({ settleMs }, txHash);
        }
      } else {
        waitMs = o.expiryWaitMs ?? (sponsored ? 90_000 : 30_000);
        what = `A payment signed with a ${shortS}s timeout and sent ${Math.round(waitMs / 1000)}s later`;
      }
      const stale = await payer.createCredential(ch2, { shortTimeoutSeconds: shortS });
      await sleep(waitMs);
      const r = await fetch(url, requestInit(o, { Authorization: stale }));
      await r.body?.cancel().catch(() => undefined);
      if (r.ok) c.fail(id, title, `${what} got HTTP ${r.status}.`);
      else c.pass(id, title, `${what} got HTTP ${r.status}.`);
    } catch (e) {
      c.warn(id, title, `Could not run the expiry test: ${errMsg(e)}`);
    }
  } else c.skip("expiry.rejected", "Expired payment is rejected", "Skipped: expiry test off (--no-expiry; the web tester never runs it).");

  return finish({ settleMs }, txHash);
}

export interface SessionOptions {
  vouchers: number;
  /** Ask the server to close the channel at the end and verify the close on-chain. */
  close?: boolean;
}

/**
 * `tollbooth pay <url> --session`: N vouchers over a channel the server already knows
 * (channels are deployed out of band; see docs), a replayed voucher, then a close
 * credential and on-chain verification of the close amount.
 */
export async function payMppSession(
  url: string,
  payer: MppPayer & { cumulative(): bigint },
  o: RunOptions & PayOptions & SessionOptions,
): Promise<CheckReport> {
  const { t0, fetch, checkP } = base(url, o);
  const check = await checkP;
  const c = new Checks();
  c.list.push(...check.report.checks);
  const a = check.mpp;
  const chain = makeChainFor(o)(a?.network);
  const finish = (extra: Partial<CheckReport["timings"]> = {}, txHash?: string): CheckReport => ({
    ...check.report,
    protocol: "mpp-session",
    checks: c.list,
    timings: { ...check.report.timings, ...extra, totalMs: Math.round(performance.now() - t0) },
    ...(txHash ? { txHash } : {}),
    score: computeScore(c.list),
  });
  if (check.detected !== "mpp" || a?.intent !== "channel") {
    c.fail("session.intent", "Endpoint offers a session (channel)", `Endpoint offers ${a?.intent ?? "no MPP"} intent, not channel.`);
    return finish();
  }
  if (a.channelFactory) {
    c.fail("session.intent", "Endpoint offers a session (channel)", `Endpoint asks the client to open a channel through factory ${a.channelFactory}. tollbooth pays sessions on an existing channel only (@stellar/mpp 0.7.1); factory channels are not supported yet.`);
    return finish();
  }
  const channel = (a.challenge!.request as { channel: string }).channel;
  if (!guardPayment(c, o, { ...(a.network ? { network: a.network } : {}), ...(a.amount !== undefined ? { amount: a.amount * BigInt(o.vouchers) } : {}), decimals: a.asset?.decimals ?? 7, ...(a.asset?.symbol ? { symbol: a.asset.symbol } : {}) }))
    return finish();

  let withdrawnBefore: bigint | undefined;
  if (chain) {
    try {
      withdrawnBefore = BigInt(String(await chain.readContract(channel, "withdrawn")));
    } catch {
      /* reported at close time */
    }
  }

  // Vouchers
  let accepted = 0;
  let lastCred: string | undefined;
  const voucherMs: number[] = [];
  for (let i = 0; i < o.vouchers; i++) {
    try {
      const ch = await fetch(url, requestInit(o));
      const { value: cred, ms: sMs } = await timed(() => payer.createCredential(ch));
      const { value: r, ms } = await timed(() => fetch(url, requestInit(o, { Authorization: cred })));
      await r.body?.cancel().catch(() => undefined);
      voucherMs.push(sMs + ms);
      // Only an accepted voucher is worth replaying: replaying a refused one proves nothing.
      if (r.ok) {
        accepted++;
        lastCred = cred;
      } else break;
    } catch (e) {
      c.fail("session.vouchers", "Vouchers are accepted", `Voucher ${i + 1} failed: ${errMsg(e)}`);
      return finish();
    }
  }
  const cumulative = payer.cumulative();
  c.expect(
    accepted === o.vouchers,
    "session.vouchers",
    "Vouchers are accepted",
    `${accepted}/${o.vouchers} vouchers accepted; cumulative commitment ${cumulative}. Avg ${Math.round(voucherMs.reduce((x, y) => x + y, 0) / Math.max(1, voucherMs.length))} ms per paid request.`,
    `Only ${accepted}/${o.vouchers} vouchers accepted.`,
    { voucherMs },
  );
  if (a.amount !== undefined)
    c.expect(cumulative === a.amount * BigInt(accepted), "session.cumulative", "Cumulative amount matches", `cumulative ${cumulative} = ${accepted} × ${a.amount}.`, `cumulative ${cumulative} ≠ ${accepted} × ${a.amount}.`);

  if (lastCred && o.replayTest !== false) await replayTest(c, () => fetch(url, requestInit(o, { Authorization: lastCred! })));
  else if (o.replayTest !== false) c.skip("replay.rejected", "Replayed payment is rejected", "Skipped: no voucher was accepted, so there is nothing to replay.");

  if (o.close === false) {
    c.skip("session.close", "Channel closes on-chain for the committed amount", "Skipped (--no-close).");
    return finish({ settleMs: voucherMs.reduce((x, y) => x + y, 0) });
  }

  // Close. The close request is itself a paid request: @stellar/mpp's client signs the
  // previous cumulative plus this request's amount, so the expected close amount is the
  // payer's cumulative after the close credential, not the voucher total.
  let closeHash: string | undefined;
  let closeMs = 0;
  let closeCommitment = cumulative;
  try {
    const ch = await fetch(url, requestInit(o));
    const cred = await payer.createCredential(ch, { action: "close" });
    closeCommitment = payer.cumulative();
    const r = await timed(() => fetch(url, requestInit(o, { Authorization: cred })));
    closeMs = r.ms;
    await r.value.body?.cancel().catch(() => undefined);
    if (!r.value.ok) c.fail("session.close", "Channel closes on-chain for the committed amount", `Close credential got HTTP ${r.value.status}. (Servers need a feePayer envelope signer to close.)`);
    else {
      const ref = readReceipt(c, r.value, "session.close.receipt");
      closeHash = ref && HASH.test(ref) ? ref : undefined;
    }
  } catch (e) {
    c.fail("session.close", "Channel closes on-chain for the committed amount", `Close failed: ${errMsg(e)}`);
  }
  if (closeHash && chain && a.network) {
    const tx = await waitForTx(chain, closeHash, o.txWaitMs ?? 30_000, o.txPollMs ?? 1_000);
    if (tx.status !== "SUCCESS" || !tx.envelopeXdr) c.fail("session.close", "Channel closes on-chain for the committed amount", `Close tx ${closeHash} is ${tx.status}.`);
    else {
      const d = decodeEnvelope(tx.envelopeXdr, NETWORKS[a.network].passphrase);
      const closeAmount = d.args[0];
      let withdrawnAfter: bigint | undefined;
      try {
        withdrawnAfter = BigInt(String(await chain.readContract(channel, "withdrawn")));
      } catch {
        /* ignore */
      }
      const problems: string[] = [];
      if (d.contract !== channel || d.fn !== "close") problems.push(`tx calls ${d.fn} on ${d.contract}, expected close on ${channel}`);
      if (closeAmount !== closeCommitment) problems.push(`close amount ${String(closeAmount)} ≠ signed close commitment ${closeCommitment}`);
      // Commitments are cumulative, so after close withdrawn() equals the last commitment.
      if (withdrawnAfter !== undefined && withdrawnAfter !== closeCommitment)
        problems.push(`withdrawn() is ${withdrawnAfter} (was ${String(withdrawnBefore)}), expected ${closeCommitment}`);
      const ev = { closeHash, closeAmount: String(closeAmount), cumulative: String(cumulative), closeCommitment: String(closeCommitment), withdrawnBefore: String(withdrawnBefore), withdrawnAfter: String(withdrawnAfter) };
      if (problems.length) c.fail("session.close", "Channel closes on-chain for the committed amount", problems.join("; ") + ".", ev);
      else
        c.pass(
          "session.close",
          "Channel closes on-chain for the committed amount",
          `close(${String(closeAmount)}) succeeded in ledger ${tx.ledger}: ${cumulative} in vouchers plus ${closeCommitment - cumulative} for the close request; withdrawn() = ${String(withdrawnAfter)}.`,
          ev,
        );
      await checkInclusionFee(c, chain, d, "session.close.fee");
    }
  } else if (closeHash) c.skip("session.close", "Channel closes on-chain for the committed amount", "Skipped: no Stellar RPC to verify the close.");
  return finish({ settleMs: closeMs }, closeHash);
}
