import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckReport } from "@tollbooth/shared";
import { judge, parseCanaryConfig, renderCanaryMarkdown, runCanary, type CanaryConfig } from "../src/canary.js";
import { runCli } from "../src/cli.js";
import { startMockX402 } from "./fixtures/mock-x402-server.js";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (closers.length) await closers.pop()!();
});

function report(score: number, fails: string[] = []): CheckReport {
  return {
    url: "https://api.example.test/paid",
    protocol: "x402",
    network: "stellar:testnet",
    checkedAt: "2026-12-20T00:00:00Z",
    checks: [
      { id: "challenge.status-402", title: "402", status: "pass", detail: "ok" },
      ...fails.map((f, i) => ({ id: `x.fail-${i}`, title: f, status: "fail" as const, detail: `${f} broke` })),
    ],
    timings: { challengeMs: 1, totalMs: 1 },
    score,
  };
}


describe("canary config", () => {
  it("accepts the repo's own canary file", () => {
    const raw = JSON.parse(readFileSync(new URL("../../../.github/canary.json", import.meta.url), "utf8"));
    const c = parseCanaryConfig(raw);
    expect(c.endpoints.length).toBeGreaterThan(0);
    expect(c.endpoints.every((e) => e.source?.startsWith("https://developers.stellar.org/"))).toBe(true);
  });
  it("lists every problem", () => {
    expect(() =>
      parseCanaryConfig({
        endpoints: [
          { name: "a", url: "nope" },
          { name: "a", url: "https://x.test", mode: "pay", network: "pubnet" },
          { name: "b", url: "ftp://x.test", minScore: 101, headers: { A: 1 } },
        ],
        sites: [{ url: "https://x.test" }],
      }),
    ).toThrow(/not a URL[\s\S]*duplicate name a[\s\S]*testnet only[\s\S]*http\(s\)[\s\S]*minScore[\s\S]*headers[\s\S]*needs a name/);
    expect(() => parseCanaryConfig({})).toThrow(/endpoints/);
  });
});

describe("canary run", () => {
  it("judges by failed checks and the minimum score", () => {
    expect(judge(report(100))).toEqual({ status: "up", problems: [] });
    expect(judge(report(85), [])).toEqual({ status: "up", problems: [] });
    const j = judge(report(49, ["Settlement"]), 90);
    expect(j.status).toBe("down");
    expect(j.problems).toEqual(["score 49 is below 90", "Settlement: Settlement broke"]);
  });

  it("marks errors down, skips pay without a secret, and reads site scores", async () => {
    const config: CanaryConfig = {
      endpoints: [
        { name: "good", url: "https://good.test" },
        { name: "low", url: "https://low.test", minScore: 90 },
        { name: "gone", url: "https://gone.test" },
        { name: "pay", url: "https://pay.test", mode: "pay" },
      ],
      sites: [
        { name: "site ok", url: "https://site.test/ok", minScore: 90 },
        { name: "site 500", url: "https://site.test/500" },
        { name: "site no score", url: "https://site.test/none", minScore: 90 },
      ],
    };
    const runEndpoint = vi.fn(async (e: { name: string }) => {
      if (e.name === "gone") throw new Error("fetch failed");
      return report(e.name === "low" ? 80 : 100);
    });
    const fetch = vi.fn(async (u: string | URL | Request) => {
      const url = String(u);
      if (url.endsWith("/ok")) return new Response('<div class="score ok" data-score="100">100</div>');
      if (url.endsWith("/500")) return new Response("oops", { status: 500 });
      return new Response("<p>error</p>");
    });
    const r = await runCanary(config, { runEndpoint, fetch: fetch as typeof globalThis.fetch });
    expect(r.map((x) => [x.name, x.status])).toEqual([
      ["good", "up"],
      ["low", "down"],
      ["gone", "down"],
      ["pay", "skipped"],
      ["site ok", "up"],
      ["site 500", "down"],
      ["site no score", "down"],
    ]);
    expect(runEndpoint).toHaveBeenCalledTimes(3); // never pays without a secret
    expect(r[2]!.problems).toEqual(["error: fetch failed"]);
    expect(r[4]!.score).toBe(100);
    expect(r[5]!.problems).toEqual(["HTTP 500"]);

    const md = renderCanaryMarkdown(r, "2026-12-20T00:00:00Z");
    expect(md).toContain("## Tollbooth canary: 4 down");
    expect(md).toContain("| [low](https://low.test) | check | ❌ down | 80 |");
    expect(md).toContain("⏭️ skipped");
  });

  it("pays only with a secret, and not with skipPay", async () => {
    const config: CanaryConfig = { endpoints: [{ name: "pay", url: "https://pay.test", mode: "pay" }] };
    const runEndpoint = vi.fn(async () => ({ ...report(100), txHash: "a".repeat(64) }));
    const skipped = await runCanary(config, { runEndpoint, secret: "S-test", skipPay: true });
    expect(skipped[0]!.status).toBe("skipped");
    expect(runEndpoint).not.toHaveBeenCalled();
    const paid = await runCanary(config, { runEndpoint, secret: "S-test" });
    expect(paid[0]).toMatchObject({ status: "up", txHash: "a".repeat(64) });
    expect(runEndpoint).toHaveBeenCalledWith(config.endpoints[0], { secret: "S-test" });
  });

  it("cli: checks a real (mock) endpoint and exits 1 when one is down", async () => {
    const good = await startMockX402("none");
    const bad = await startMockX402("no-402");
    closers.push(good.close, bad.close);
    const dir = mkdtempSync(join(tmpdir(), "canary-"));
    const file = join(dir, "canary.json");
    const md = join(dir, "summary.md");
    const out: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((s) => (out.push(String(s)), true));

    writeFileSync(file, JSON.stringify({ endpoints: [{ name: "mock", url: good.url, noRpc: true }] }));
    expect(await runCli(["canary", file, "--md-file", md])).toBe(0);
    expect(readFileSync(md, "utf8")).toContain("all up");

    writeFileSync(file, JSON.stringify({ endpoints: [{ name: "mock", url: good.url, noRpc: true }, { name: "free", url: bad.url, noRpc: true }] }));
    expect(await runCli(["canary", file])).toBe(1);
    expect(out.join("")).toContain("1 down");

    writeFileSync(file, "{}");
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(await runCli(["canary", file])).toBe(64);
  });
});
