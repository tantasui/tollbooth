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

export function makeFetch(o: RunOptions): FetchLike {
  const base = o.fetch ?? globalThis.fetch;
  const timeoutMs = o.timeoutMs ?? 20_000;
  return (input, init) => base(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(timeoutMs) });
}

export function requestInit(o: RunOptions, extra: Record<string, string> = {}): RequestInit {
  return {
    method: o.method ?? "GET",
    headers: { ...o.headers, ...extra },
    ...(o.body !== undefined ? { body: o.body } : {}),
    redirect: "manual",
  };
}
