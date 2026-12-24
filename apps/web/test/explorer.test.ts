import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ClassifiedPayment } from "@tollbooth/shared/types";
import { assetLabel, bucketDays, fillDays, filterStats, latestPayment, type Stats, units } from "../lib/explorer";

const snap = JSON.parse(
  readFileSync(join(__dirname, "../../../shared/fixtures/explorer/recorded-testnet-snapshot.json"), "utf8"),
) as { stats: Stats; payments: ClassifiedPayment[] };

describe("filterStats", () => {
  it("keeps the API numbers for 'all'", () => {
    expect(filterStats(snap.stats, snap.payments, "low")).toBe(snap.stats);
  });

  it("recomputes headline numbers for a confidence floor", () => {
    const high = filterStats(snap.stats, snap.payments, "high");
    const expected = snap.payments.filter((p) => p.confidence === "high");
    expect(high.count).toBe(expected.length);
    expect(high.uniquePayers).toBe(new Set(expected.map((p) => p.payer)).size);
    expect(high.daily.reduce((s, d) => s + d.count, 0)).toBe(expected.length);
    expect(high.byKind.every((k) => k.confidence === "high")).toBe(true);
    // Coverage is about the scan, not the filter.
    expect(high.coverage).toEqual(snap.stats.coverage);
  });

  it("matches the classifier's own stats on the full list", () => {
    const recomputed = filterStats({ ...snap.stats }, snap.payments, "medium");
    const mediumUp = snap.payments.filter((p) => p.confidence !== "low").length;
    expect(recomputed.count).toBe(mediumUp);
    expect(snap.stats.count).toBe(snap.payments.length);
  });
});

describe("fillDays", () => {
  it("fills gaps with zero and keeps order", () => {
    expect(fillDays([{ day: "2026-12-30", count: 2 }, { day: "2027-01-02", count: 1 }])).toEqual([
      { day: "2026-12-30", count: 2 },
      { day: "2026-12-31", count: 0 },
      { day: "2027-01-01", count: 0 },
      { day: "2027-01-02", count: 1 },
    ]);
    expect(fillDays([])).toEqual([]);
  });
});

describe("bucketDays", () => {
  it("keeps days for a short range", () => {
    const r = bucketDays([{ day: "2026-12-14", count: 3 }, { day: "2026-12-13", count: 1 }]);
    expect(r).toEqual({ unit: "day", buckets: [{ start: "2026-12-13", count: 1 }, { start: "2026-12-14", count: 3 }] });
  });

  it("groups a long range into Monday weeks without losing a payment", () => {
    const days = [{ day: "2026-03-09", count: 7 }, { day: "2026-03-15", count: 2 }, { day: "2026-03-16", count: 1 }, { day: "2026-06-01", count: 4 }];
    const r = bucketDays(days);
    expect(r.unit).toBe("week");
    expect(r.buckets[0]).toEqual({ start: "2026-03-09", count: 9 }); // Mon 9 Mar to Sun 15 Mar
    expect(r.buckets[1]).toEqual({ start: "2026-03-16", count: 1 });
    expect(r.buckets.at(-1)).toEqual({ start: "2026-06-01", count: 4 });
    expect(r.buckets.reduce((s, b) => s + b.count, 0)).toBe(14);
    expect(new Set(r.buckets.map((b) => new Date(`${b.start}T00:00:00Z`).getUTCDay()))).toEqual(new Set([1]));
  });
});

describe("labels", () => {
  it("names assets and converts stroops", () => {
    expect(assetLabel("native")).toBe("XLM");
    expect(assetLabel("USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toBe("USDC");
    expect(assetLabel("CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75")).toBe("USDC");
    expect(assetLabel("CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR")).toBe("CADQ…P5KR");
    expect(units(100000)).toBe(0.01);
  });
});

describe("latestPayment", () => {
  it("picks the payment that closed last, whatever the list order", () => {
    const latest = latestPayment([...snap.payments].reverse());
    const max = snap.payments.map((p) => p.closedAt).sort().at(-1);
    expect(latest?.closedAt).toBe(max);
    expect(latest?.txHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is undefined for no payments", () => {
    expect(latestPayment([])).toBeUndefined();
  });
});
