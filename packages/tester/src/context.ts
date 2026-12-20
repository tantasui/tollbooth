import type { Network } from "@tollbooth/shared";
import { RpcChainReader, type ChainFor, type ChainReader } from "./stellar/chain.js";
import { NETWORKS } from "./stellar/networks.js";
import type { FacilitatorOptions } from "./protocol/x402.js";

export type FetchLike = typeof globalThis.fetch;

export interface RunOptions {
  /** HTTP method for the paid endpoint. Default GET. */
  method?: string;
  /** Request body for POST endpoints. */
  body?: string;
  headers?: Record<string, string>;
  /** Preferred network when several are offered. */
  network?: Network;
  /** Custom Stellar RPC URL (required for pubnet on-chain checks). */
  rpcUrl?: string;
  /** Disable all Stellar RPC access (offline mode). */
  noRpc?: boolean;
  facilitator?: FacilitatorOptions;
  /** Injected for tests and for the web app's SSRF-guarded fetch. */
  fetch?: FetchLike;
  /** Injected chain reader (tests). Overrides rpcUrl/noRpc. */
  chain?: ChainReader;
  /** Send one malformed payment to check it is refused cleanly (x402). Default true. */
  badPaymentTest?: boolean;
  /** Per-request HTTP timeout. Default 20 s. */
  timeoutMs?: number;
}

export function makeChainFor(o: RunOptions): ChainFor {
  const cache = new Map<Network, ChainReader>();
  return (network) => {
    if (o.chain) return o.chain;
    if (o.noRpc || !network) return undefined;
    const url = o.rpcUrl ?? NETWORKS[network].defaultRpcUrl;
    if (!url) return undefined;
    let r = cache.get(network);
    if (!r) cache.set(network, (r = new RpcChainReader(url, NETWORKS[network].passphrase)));
    return r;
  };
}

/**
 * fetch with a deadline for the response headers. The timer is cleared once headers arrive:
 * AbortSignal.timeout() would keep running and later abort an unread body, which surfaces as
 * an unhandled rejection (seen live during the expiry test's wait).
 * Default 20 s; pay commands pass a longer one because paid requests include settlement.
 */
export function makeFetch(o: RunOptions, defaultTimeoutMs = 20_000): FetchLike {
  const base = o.fetch ?? globalThis.fetch;
  const timeoutMs = o.timeoutMs ?? defaultTimeoutMs;
  return async (input, init) => {
    if (init?.signal) return base(input, init);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new DOMException(`no response within ${timeoutMs} ms`, "TimeoutError")), timeoutMs);
    try {
      return await base(input, { ...init, signal: ac.signal });
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Paid requests wait for on-chain settlement (@stellar/mpp polls up to 20 s by default). */
export const PAY_TIMEOUT_MS = 90_000;

export function requestInit(o: RunOptions, extra: Record<string, string> = {}): RequestInit {
  return {
    method: o.method ?? "GET",
    headers: { ...o.headers, ...extra },
    ...(o.body !== undefined ? { body: o.body } : {}),
    redirect: "manual",
  };
}
