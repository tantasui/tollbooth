import type { CheckReport } from "@tollbooth/shared";
import { runCheck } from "./check.js";
import type { FetchLike, RunOptions } from "./context.js";
import { payMppCharge } from "./pay/mpp.js";
import { mppChargePayerFromSecret, x402PayerFromSecret } from "./pay/payers.js";
import { payX402 } from "./pay/x402.js";
import { parseNetwork } from "./stellar/networks.js";

/**
 * Canary: run `check` (and optionally a testnet `pay`) against a list of endpoints on a
 * schedule and say which ones are down. A facilitator that stops settling, an endpoint that
 * drops its 402, or a site that stops rendering shows up as "down" with the failing checks.
 */

export interface CanaryEndpoint {
  name: string;
  url: string;
  /** `check` never pays. `pay` pays once on testnet (needs a secret) and verifies on-chain. */
  mode?: "check" | "pay";
  network?: "testnet" | "pubnet";
  method?: string;
  headers?: Record<string, string>;
  data?: string;
  facilitator?: string;
  /** Stellar RPC for on-chain checks (pubnet has no default). Overrides --rpc-url. */
  rpcUrl?: string;
  /** Skip every on-chain read (check only). */
  noRpc?: boolean;
  /** Down below this score. Default 80. */
  minScore?: number;
  /** `pay`: price cap per payment in token units. Default 0.05. */
  max?: string;
  /** `pay`: skip the expiry test (saves ~30 s per run). */
  noExpiry?: boolean;
  /** Where this endpoint is documented. */
  source?: string;
}

export interface CanarySite {
  name: string;
  /** A page of a deployed Tollbooth web app, e.g. https://host/check?url=<endpoint>. */
  url: string;
  /** Down if the page shows a report scoring below this (read from `data-score`). */
  minScore?: number;
}

export interface CanaryConfig {
  endpoints: CanaryEndpoint[];
  sites?: CanarySite[];
}

export type CanaryStatus = "up" | "down" | "skipped";

export interface CanaryResult {
  name: string;
  kind: "endpoint" | "site";
  url: string;
  mode: "check" | "pay" | "page";
  status: CanaryStatus;
  score?: number;
  /** Why it is down or skipped: failing checks, HTTP errors. */
  problems: string[];
  txHash?: string;
  ms: number;
}

export interface CanaryDeps {
  /** Runs one endpoint. Default: the real check / pay. */
  runEndpoint?: (e: CanaryEndpoint, o: { secret?: string; rpcUrl?: string }) => Promise<CheckReport>;
  fetch?: FetchLike;
  /** Payer key for `pay` endpoints. Without it they are skipped, not down. */
  secret?: string;
  rpcUrl?: string;
  /** Skip `pay` endpoints (e.g. on the frequent schedule). */
  skipPay?: boolean;
  now?: () => number;
}

const MODES = new Set(["check", "pay"]);

/** Validates a canary config file's parsed JSON. Throws with every problem found. */
export function parseCanaryConfig(raw: unknown): CanaryConfig {
  const errs: string[] = [];
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!obj(raw) || !Array.isArray(raw.endpoints)) throw new Error("canary config: needs an `endpoints` array");
  const names = new Set<string>();
  const url = (where: string, v: unknown) => {
    try {
      const u = new URL(String(v));
      if (u.protocol !== "https:" && u.protocol !== "http:") errs.push(`${where}: url must be http(s)`);
    } catch {
      errs.push(`${where}: not a URL: ${String(v)}`);
    }
  };
  const common = (where: string, e: Record<string, unknown>) => {
    if (typeof e.name !== "string" || !e.name) errs.push(`${where}: needs a name`);
    else if (names.has(e.name)) errs.push(`${where}: duplicate name ${e.name}`);
    else names.add(e.name);
    url(where, e.url);
    if (e.minScore !== undefined && (typeof e.minScore !== "number" || e.minScore < 0 || e.minScore > 100))
      errs.push(`${where}: minScore must be 0-100`);
  };
  raw.endpoints.forEach((e, i) => {
    const where = `endpoints[${i}]`;
    if (!obj(e)) return errs.push(`${where}: not an object`);
    common(where, e);
    if (e.mode !== undefined && !MODES.has(String(e.mode))) errs.push(`${where}: mode must be check or pay`);
    if (e.network !== undefined && !parseNetwork(String(e.network))) errs.push(`${where}: network must be testnet or pubnet`);
    if (e.noRpc !== undefined && typeof e.noRpc !== "boolean") errs.push(`${where}: noRpc must be true or false`);
    if (e.mode === "pay" && e.noRpc) errs.push(`${where}: pay needs on-chain reads (drop noRpc)`);
    if (e.mode === "pay" && e.network === "pubnet") errs.push(`${where}: the canary pays on testnet only`);
    if (e.headers !== undefined && (!obj(e.headers) || Object.values(e.headers).some((h) => typeof h !== "string")))
      errs.push(`${where}: headers must map names to strings`);
    for (const k of ["method", "data", "facilitator", "rpcUrl", "max", "source"] as const)
      if (e[k] !== undefined && typeof e[k] !== "string") errs.push(`${where}: ${k} must be a string`);
    return undefined;
  });
  if (raw.sites !== undefined) {
    if (!Array.isArray(raw.sites)) errs.push("sites must be an array");
    else
      raw.sites.forEach((s, i) => {
        if (!obj(s)) return errs.push(`sites[${i}]: not an object`);
        common(`sites[${i}]`, s);
        return undefined;
      });
  }
  if (errs.length) throw new Error(`canary config:\n  ${errs.join("\n  ")}`);
  return raw as unknown as CanaryConfig;
}

/** The real runner: `check`, or one testnet payment through the official payers. */
export async function defaultRunEndpoint(e: CanaryEndpoint, o: { secret?: string; rpcUrl?: string; fetch?: FetchLike }): Promise<CheckReport> {
  const network = parseNetwork(e.network ?? "testnet") ?? "stellar:testnet";
  const run: RunOptions = {
    ...(e.method ? { method: e.method.toUpperCase() } : {}),
    ...(e.data !== undefined ? { body: e.data } : {}),
    headers: e.headers ?? {},
    network,
    ...(e.rpcUrl ?? o.rpcUrl ? { rpcUrl: e.rpcUrl ?? o.rpcUrl } : {}),
    ...(e.facilitator ? { facilitator: { url: e.facilitator } } : {}),
    ...(e.noRpc ? { noRpc: true } : {}),
    ...(o.fetch ? { fetch: o.fetch } : {}),
  };
  if (e.mode !== "pay") return (await runCheck(e.url, run)).report;
  if (!o.secret) throw new Error("no payer secret");
  const rpcUrl = e.rpcUrl ?? o.rpcUrl;
  const pay = { ...run, network, max: e.max ?? "0.05", ...(e.noExpiry ? { expiryTest: false } : {}) };
  const pre = await runCheck(e.url, pay);
  if (pre.detected === "mpp") return payMppCharge(e.url, mppChargePayerFromSecret(o.secret, network, rpcUrl), { ...pay, pre });
  return payX402(e.url, x402PayerFromSecret(o.secret, network, rpcUrl), { ...pay, pre });
}

export function judge(report: CheckReport, minScore = 80): { status: CanaryStatus; problems: string[] } {
  const problems = report.checks.filter((c) => c.status === "fail").map((c) => `${c.title}: ${c.detail}`);
  if (report.score < minScore) problems.unshift(`score ${report.score} is below ${minScore}`);
  return { status: problems.length ? "down" : "up", problems };
}

export async function runCanary(config: CanaryConfig, deps: CanaryDeps = {}): Promise<CanaryResult[]> {
  const now = deps.now ?? (() => performance.now());
  const doFetch = deps.fetch ?? globalThis.fetch;
  const runEndpoint = deps.runEndpoint ?? ((e, o) => defaultRunEndpoint(e, { ...o, ...(deps.fetch ? { fetch: deps.fetch } : {}) }));
  const out: CanaryResult[] = [];

  for (const e of config.endpoints) {
    const mode = e.mode ?? "check";
    const base = { name: e.name, kind: "endpoint" as const, url: e.url, mode };
    if (mode === "pay" && (deps.skipPay || !deps.secret)) {
      out.push({ ...base, status: "skipped", problems: [deps.skipPay ? "pay runs on the daily schedule only" : "no payer secret (TOLLBOOTH_SECRET) set"], ms: 0 });
      continue;
    }
    const t0 = now();
    try {
      const report = await runEndpoint(e, { ...(deps.secret ? { secret: deps.secret } : {}), ...(deps.rpcUrl ? { rpcUrl: deps.rpcUrl } : {}) });
      const j = judge(report, e.minScore);
      out.push({ ...base, ...j, score: report.score, ...(report.txHash ? { txHash: report.txHash } : {}), ms: Math.round(now() - t0) });
    } catch (err) {
      out.push({ ...base, status: "down", problems: [`error: ${(err as Error).message}`], ms: Math.round(now() - t0) });
    }
  }

  for (const s of config.sites ?? []) {
    const base = { name: s.name, kind: "site" as const, url: s.url, mode: "page" as const };
    const t0 = now();
    const problems: string[] = [];
    let score: number | undefined;
    try {
      const res = await doFetch(s.url, { redirect: "follow", signal: AbortSignal.timeout(60_000) });
      const html = await res.text();
      if (!res.ok) problems.push(`HTTP ${res.status}`);
      const m = /data-score="(\d{1,3})"/.exec(html);
      if (m) score = Number(m[1]);
      if (s.minScore !== undefined) {
        if (score === undefined) problems.push("the page shows no report score");
        else if (score < s.minScore) problems.push(`report score ${score} is below ${s.minScore}`);
      }
    } catch (err) {
      problems.push(`error: ${(err as Error).message}`);
    }
    out.push({ ...base, status: problems.length ? "down" : "up", problems, ...(score !== undefined ? { score } : {}), ms: Math.round(now() - t0) });
  }
  return out;
}

const ICON: Record<CanaryStatus, string> = { up: "✅ up", down: "❌ down", skipped: "⏭️ skipped" };
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

export function renderCanaryMarkdown(results: CanaryResult[], when: string): string {
  const down = results.filter((r) => r.status === "down");
  const lines = [
    `## Tollbooth canary: ${down.length ? `${down.length} down` : "all up"}`,
    "",
    `Run at ${when}.`,
    "",
    "| Target | Mode | Status | Score | Time | Notes |",
    "|---|---|---|---|---|---|",
    ...results.map((r) => {
      const notes = [...r.problems, ...(r.txHash ? [`tx \`${r.txHash}\``] : [])].join("; ");
      return `| [${cell(r.name)}](${r.url}) | ${r.mode} | ${ICON[r.status]} | ${r.score ?? "–"} | ${r.status === "skipped" ? "–" : `${(r.ms / 1000).toFixed(1)} s`} | ${cell(notes) || "–"} |`;
    }),
    "",
  ];
  return lines.join("\n");
}
