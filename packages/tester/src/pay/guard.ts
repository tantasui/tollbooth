import type { Network } from "@tollbooth/shared";
import type { CheckResult } from "../check.js";
import { Checks } from "../checks.js";
import { fromAtomic, toAtomic } from "../stellar/networks.js";

export interface PayOptions {
  /** Max price per payment, decimal token units (e.g. "0.05"). Required. */
  max: string;
  /** Network the user agreed to pay on. Paying on another network is refused. */
  network: Network;
  /** Pubnet payments need this explicit opt-in. */
  allowPubnet?: boolean;
  replayTest?: boolean;
  expiryTest?: boolean;
  /** Expiry used for the expiry test's payment (default 5 s x402, 1 s MPP). */
  shortExpirySeconds?: number;
  /**
   * x402 and MPP challenges without `expires`: how long to wait before sending the
   * short-expiry payment. MPP challenges with `expires`: the most the test may wait for the
   * challenge to expire before it is skipped (default 60 s).
   */
  expiryWaitMs?: number;
  /** MPP: extra wait after the challenge's `expires`, for ledger close (default 6000 ms). */
  expiryMarginMs?: number;
  /** How long to wait for the tx to show up on-chain. */
  txWaitMs?: number;
  txPollMs?: number;
  /** A check already run against the URL, to avoid fetching the challenge twice. */
  pre?: CheckResult;
}

/**
 * pay.guard — refuse to pay when the challenge's network differs from --network, when
 * paying on pubnet without --allow-pubnet, or when the price exceeds --max.
 * Every payment tollbooth makes (main, replay, expiry) is capped by the same --max.
 */
export function guardPayment(
  c: Checks,
  o: PayOptions,
  challenge: { network?: Network; amount?: bigint; decimals: number; symbol?: string },
): boolean {
  const id = "pay.guard";
  const title = "Payment is within limits";
  if (!challenge.network || challenge.amount === undefined) {
    c.fail(id, title, "Not paying: the challenge has no usable network or amount (see failures above).");
    return false;
  }
  if (challenge.network !== o.network) {
    c.fail(id, title, `Not paying: the endpoint asks for ${challenge.network} but --network is ${o.network}.`);
    return false;
  }
  if (challenge.network === "stellar:pubnet" && !o.allowPubnet) {
    c.fail(id, title, "Not paying on pubnet without --allow-pubnet (real money).");
    return false;
  }
  let cap: bigint;
  try {
    cap = toAtomic(o.max, challenge.decimals);
  } catch (e) {
    c.fail(id, title, `--max ${o.max}: ${(e as Error).message}`);
    return false;
  }
  const sym = challenge.symbol ?? "USDC";
  if (challenge.amount > cap) {
    c.fail(id, title, `Not paying: price ${fromAtomic(challenge.amount, challenge.decimals)} ${sym} exceeds --max ${o.max}.`);
    return false;
  }
  c.pass(id, title, `Paying ${fromAtomic(challenge.amount, challenge.decimals)} ${sym} on ${challenge.network} (cap ${o.max}).`);
  return true;
}
