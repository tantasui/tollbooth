import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeReport, encodeReport } from "../lib/share";

const dir = join(__dirname, "../../../shared/fixtures/check-reports");
const reports = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));

describe("share codec", () => {
  it("round-trips fixture reports without evidence", () => {
    for (const r of reports) {
      const back = decodeReport(encodeReport(r));
      expect(back?.score).toBe(r.score);
      expect(back?.checks.length).toBe(r.checks.length);
      expect(back?.checks.every((c) => c.evidence === undefined)).toBe(true);
    }
  });
  it("rejects garbage and non-reports", () => {
    expect(decodeReport("!!!")).toBeUndefined();
    expect(decodeReport(Buffer.from("{}").toString("base64url"))).toBeUndefined();
  });
});
