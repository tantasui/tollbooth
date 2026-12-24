import type { MppPayer, X402Payer } from "../../src/pay/payers.js";
import { PAYER } from "./fake-chain.js";

/**
 * Fake payers. They do NOT sign anything: the "transaction" is a marker string the mock
 * servers understand (`fake:<n>:<expiresAtMs>`). Real signing is only done by the official
 * packages in src/pay/payers.ts and is exercised live, not in these offline tests.
 */
let n = 0;
export function fakeX402Payer(): X402Payer {
  return {
    address: PAYER.publicKey(),
    async createPayload(_pr, req, o = {}) {
      const exp = Date.now() + (o.shortExpirySeconds ?? req.maxTimeoutSeconds) * 1000;
      return { x402Version: 2, accepted: req, payload: { transaction: `fake:${++n}:${exp}`, from: PAYER.publicKey() } };
    },
  };
}

export function fakeMppPayer(): MppPayer & { cumulative(): bigint } {
  let cumulative = 0n;
  return {
    address: PAYER.publicKey(),
    cumulative: () => cumulative,
    async createCredential(res402, o = {}) {
      const wa = res402.headers.get("www-authenticate") ?? "";
      const id = /id="([^"]+)"/.exec(wa)?.[1] ?? "none";
      const amount = BigInt(/"amount":"(\d+)"/.exec(Buffer.from(/request="([^"]+)"/.exec(wa)?.[1] ?? "", "base64url").toString())?.[1] ?? "0");
      // Like @stellar/mpp 0.7.1's channel client: every credential, close included, commits
      // the previous cumulative plus this request's amount (the close request is paid too).
      cumulative += amount;
      // Like @stellar/mpp: the challenge's `expires` wins over the timeout option.
      const expires = Date.parse(/expires="([^"]+)"/.exec(wa)?.[1] ?? "");
      const exp = Number.isFinite(expires) ? expires : Date.now() + (o.shortTimeoutSeconds ?? 180) * 1000;
      return `Payment fake:${id}:${++n}:${exp}:${o.action ?? "voucher"}:${cumulative}`;
    },
  };
}

export function parseFake(s: string): { key: string; exp: number; action: string; cumulative: bigint } | undefined {
  const m = /fake:([^\s]+)$/.exec(s);
  if (!m) return undefined;
  const parts = m[1]!.split(":");
  // x402: n:exp      mpp: id:n:exp:action:cumulative
  if (parts.length === 2) return { key: s, exp: Number(parts[1]), action: "pay", cumulative: 0n };
  return { key: s, exp: Number(parts[2]), action: parts[3]!, cumulative: BigInt(parts[4]!) };
}
