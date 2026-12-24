import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ClassifiedPayment } from "@tollbooth/shared/types";

export type Network = "pubnet" | "testnet";
export type Confidence = "low" | "medium" | "high";

/** Shape of `tollbooth-classify serve` /stats (crates/classifier/src/store.rs). */
export interface Stats {
  network: string;
  count: number;
  uniquePayers: number;
  uniquePayees: number;
  daily: { day: string; asset: string; count: number; volume: number }[];
  byAsset: { asset: string; count: number; volume: number; avgPrice: number }[];
  byFacilitator: { facilitator: string; count: number }[];
  byKind: { kind: string; confidence: string; count: number }[];
  topPayees: { payee: string; asset: string; count: number; volume: number; payers: number }[];
  topPayers: { payer: string; asset: string; count: number; volume: number; payees: number }[];
  coverage: { mode: string; fromLedger: number; toLedger: number; txsSeen: number; runs: number; lastRun: string }[];
  sponsoredTransfers: { total: number; unlabelled: number };
}

export interface ExplorerData {
  source: "api" | "snapshot" | "none";
  generatedAt?: string;
  stats: Stats | null;
  payments: ClassifiedPayment[];
  error?: string;
}

const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

export const atLeast = (p: ClassifiedPayment, min: Confidence) => RANK[p.confidence] >= RANK[min];

// Resolved from apps/web (the cwd for `next dev` / `next build`).
const SNAPSHOTS = join(process.cwd(), "../../shared/fixtures/explorer");

/** Recomputes the headline numbers for a confidence floor from the payment list. */
export function filterStats(stats: Stats, payments: ClassifiedPayment[], min: Confidence): Stats {
  if (min === "low") return stats;
  const kept = payments.filter((p) => atLeast(p, min));
  const group = <K extends string>(key: (p: ClassifiedPayment) => string, name: K) => {
    const m = new Map<string, ClassifiedPayment[]>();
    for (const p of kept) m.set(key(p), [...(m.get(key(p)) ?? []), p]);
    return [...m.entries()].map(([k, ps]) => ({ [name]: k, ps })) as ({ ps: ClassifiedPayment[] } & Record<K, string>)[];
  };
  const vol = (ps: ClassifiedPayment[]) => ps.reduce((s, p) => s + Number(p.amount), 0);
  return {
    ...stats,
    count: kept.length,
    uniquePayers: new Set(kept.map((p) => p.payer)).size,
    uniquePayees: new Set(kept.map((p) => p.payee)).size,
    daily: group((p) => `${p.closedAt.slice(0, 10)}|${p.asset}`, "k").map(({ k, ps }) => {
      const [day, asset] = k.split("|");
      return { day, asset, count: ps.length, volume: vol(ps) };
    }).sort((a, b) => a.day.localeCompare(b.day)),
    byAsset: group((p) => p.asset, "asset").map(({ asset, ps }) => ({ asset, count: ps.length, volume: vol(ps), avgPrice: vol(ps) / ps.length })),
    byFacilitator: group((p) => p.facilitator ?? "(unknown)", "facilitator").map(({ facilitator, ps }) => ({ facilitator, count: ps.length })),
    byKind: group((p) => `${p.kind}|${p.confidence}`, "k").map(({ k, ps }) => {
      const [kind, confidence] = k.split("|");
      return { kind, confidence, count: ps.length };
    }),
    topPayees: group((p) => `${p.payee}|${p.asset}`, "k").map(({ k, ps }) => {
      const [payee, asset] = k.split("|");
      return { payee, asset, count: ps.length, volume: vol(ps), payers: new Set(ps.map((p) => p.payer)).size };
    }).sort((a, b) => b.count - a.count).slice(0, 20),
    topPayers: group((p) => `${p.payer}|${p.asset}`, "k").map(({ k, ps }) => {
      const [payer, asset] = k.split("|");
      return { payer, asset, count: ps.length, volume: vol(ps), payees: new Set(ps.map((p) => p.payee)).size };
    }).sort((a, b) => b.count - a.count).slice(0, 20),
  };
}

/**
 * Live data from TOLLBOOTH_EXPLORER_API (a `tollbooth-classify serve`), else the
 * recorded snapshot in shared/fixtures/explorer (real data from a past run).
 */
export async function loadExplorer(network: Network): Promise<ExplorerData> {
  const api = process.env.TOLLBOOTH_EXPLORER_API;
  if (api) {
    try {
      const base = api.replace(/\/$/, "");
      const [s, p] = await Promise.all([
        fetch(`${base}/stats?network=${network}`, { cache: "no-store" }),
        fetch(`${base}/payments?network=${network}&limit=500`, { cache: "no-store" }),
      ]);
      if (!s.ok || !p.ok) throw new Error(`API answered ${s.status} / ${p.status}`);
      const stats = (await s.json()) as Stats;
      const { items } = (await p.json()) as { items: ClassifiedPayment[] };
      return { source: "api", stats, payments: items };
    } catch (e) {
      return { source: "none", stats: null, payments: [], error: `Explorer API unreachable: ${(e as Error).message}` };
    }
  }
  const file = join(SNAPSHOTS, `recorded-${network}-snapshot.json`);
  if (!existsSync(file)) return { source: "none", stats: null, payments: [] };
  const snap = JSON.parse(readFileSync(file, "utf8")) as { generatedAt: string; stats: Stats; payments: ClassifiedPayment[] };
  return { source: "snapshot", generatedAt: snap.generatedAt, stats: snap.stats, payments: snap.payments };
}

/** Amount in smallest units → display units (Stellar assets use 7 decimals). */
export const units = (n: number) => n / 1e7;

/** Circle USDC's asset contracts (same ids as the classifier's default_tokens and @x402/stellar). */
const KNOWN_ASSETS: Record<string, string> = {
  CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75: "USDC",
  CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA: "USDC",
  CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC: "XLM",
};

export const assetLabel = (a: string) =>
  a === "native" ? "XLM" : KNOWN_ASSETS[a] ?? (a.includes(":") ? a.split(":")[0] : `${a.slice(0, 4)}…${a.slice(-4)}`);

export const short = (s: string) => (s.length > 12 ? `${s.slice(0, 5)}…${s.slice(-4)}` : s);

/** The most recent payment by close time, or undefined for an empty list. */
export const latestPayment = (payments: ClassifiedPayment[]) =>
  payments.reduce<ClassifiedPayment | undefined>((a, p) => (!a || p.closedAt > a.closedAt ? p : a), undefined);

export const expertTx = (network: Network, tx: string) =>
  `https://stellar.expert/explorer/${network === "pubnet" ? "public" : "testnet"}/tx/${tx}`;

export const expertAccount = (network: Network, a: string) =>
  `https://stellar.expert/explorer/${network === "pubnet" ? "public" : "testnet"}/${a.startsWith("C") ? "contract" : "account"}/${a}`;

export interface Day {
  day: string;
  count: number;
}

/** Fills missing days with zero so gaps read as gaps. */
export function fillDays(days: Day[]): Day[] {
  if (days.length === 0) return [];
  const byDay = new Map(days.map((d) => [d.day, d.count]));
  const out: Day[] = [];
  const start = new Date(`${days[0].day}T00:00:00Z`);
  const end = new Date(`${days[days.length - 1].day}T00:00:00Z`);
  for (let t = start.getTime(); t <= end.getTime(); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, count: byDay.get(day) ?? 0 });
  }
  return out;
}

/** One bar of the activity chart: a day, or a week starting on Monday. */
export interface Bucket {
  start: string;
  count: number;
}

/** Ranges longer than this are shown per week, so nine sparse months don't become 270 hairlines. */
export const DAILY_LIMIT = 45;

/** Daily buckets for short ranges, Monday-based weekly buckets for long ones; gaps are zero. */
export function bucketDays(days: Day[]): { unit: "day" | "week"; buckets: Bucket[] } {
  const filled = fillDays([...days].sort((a, b) => a.day.localeCompare(b.day)));
  if (filled.length <= DAILY_LIMIT) return { unit: "day", buckets: filled.map((d) => ({ start: d.day, count: d.count })) };
  const weeks: Bucket[] = [];
  for (const d of filled) {
    const t = new Date(`${d.day}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    const start = t.toISOString().slice(0, 10);
    const last = weeks[weeks.length - 1];
    if (last?.start === start) last.count += d.count;
    else weeks.push({ start, count: d.count });
  }
  return { unit: "week", buckets: weeks };
}
