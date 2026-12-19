import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fixturesDir, type CheckReport } from "@tollbooth/shared";
import { computeScore } from "../src/score.js";

const s = (...statuses: CheckReport["checks"][number]["status"][]) =>
  computeScore(statuses.map((status) => ({ status })));

describe("computeScore", () => {
  it("is 0 with nothing counted", () => {
    expect(s()).toBe(0);
    expect(s("skip", "skip")).toBe(0);
  });
  it("is 100 when everything passes", () => expect(s("pass", "pass", "skip")).toBe(100));
  it("counts warn as half", () => expect(s("pass", "warn")).toBe(75));
  it("caps at 49 on any fail", () => {
    expect(s("pass", "pass", "pass", "fail")).toBe(49);
    expect(s("fail")).toBe(0);
  });
});

describe("fixture scores agree with computeScore", () => {
  const dir = join(fixturesDir, "check-reports");
  it.each(readdirSync(dir).filter((f) => f.endsWith(".json")))("%s", (file) => {
    const report = JSON.parse(readFileSync(join(dir, file), "utf8")) as CheckReport;
    expect(computeScore(report.checks)).toBe(report.score);
  });
});
