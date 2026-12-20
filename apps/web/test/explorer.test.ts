import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ClassifiedPayment } from "@tollbooth/shared/types";
import { assetLabel, fillDays, filterStats, type Stats, units } from "../lib/explorer";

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

describe("labels", () => {
  it("names assets and converts stroops", () => {
    expect(assetLabel("native")).toBe("XLM");
    expect(assetLabel("USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toBe("USDC");
    expect(assetLabel("CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75")).toBe("USDC");
    expect(assetLabel("CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR")).toBe("CADQ…P5KR");
    expect(units(100000)).toBe(0.01);
  });
});
