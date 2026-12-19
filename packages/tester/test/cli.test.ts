import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixturesDir } from "@tollbooth/shared";
import { runCli } from "../src/cli.js";
import { startMockX402 } from "./fixtures/mock-x402-server.js";

afterEach(() => vi.restoreAllMocks());
const quiet = () => {
  const out: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((s) => (out.push(String(s)), true));
  vi.spyOn(process.stderr, "write").mockImplementation((s) => (out.push(String(s)), true));
  return out;
};

describe("cli", () => {
  it("validates a good fixture", async () => {
    quiet();
    expect(await runCli(["validate", join(fixturesDir, "check-reports/synthetic-x402-pass.json")])).toBe(0);
  });
  it("rejects an invalid fixture", async () => {
    quiet();
    expect(await runCli(["validate", join(fixturesDir, "invalid/check-report-unknown-protocol.json")])).toBe(1);
  });
  it("returns 64 on usage errors", async () => {
    quiet();
    expect(await runCli(["pay", "https://example.com"])).toBe(64);
    expect(await runCli(["check", "not a url"])).toBe(64);
    expect(await runCli(["frobnicate"])).toBe(64);
  });
  it("--json prints a CheckReport; --ci exits 1 on failures", async () => {
    const m = await startMockX402("wrong-asset");
    try {
      const out = quiet();
      expect(await runCli(["check", m.url, "--json", "--no-rpc"])).toBe(0);
      const report = JSON.parse(out.join(""));
      expect(report.checks.find((c: { id: string }) => c.id === "asset.usdc").status).toBe("fail");
      quiet();
      expect(await runCli(["check", m.url, "--ci", "--no-rpc"])).toBe(1);
    } finally {
      await m.close();
    }
  });
  it("--md prints markdown", async () => {
    const m = await startMockX402("none");
    try {
      const out = quiet();
      await runCli(["check", m.url, "--md", "--no-rpc"]);
      expect(out.join("")).toMatch(/^## Tollbooth: \d+\/100/);
    } finally {
      await m.close();
    }
  });
});
