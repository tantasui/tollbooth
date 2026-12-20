import { afterEach, describe, expect, it } from "vitest";
import { validateCheckReport } from "@tollbooth/shared";
import { runCheck } from "../src/check.js";
import { FakeChain, USDC_TESTNET } from "./fixtures/fake-chain.js";
import { OTHER_TOKEN, startMockMpp, type MppFault } from "./fixtures/mock-mpp-server.js";
import { startMockX402, type X402Fault } from "./fixtures/mock-x402-server.js";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function x402(fault: X402Fault, o: { noChain?: boolean } = {}) {
  const m = await startMockX402(fault);
  closers.push(m.close);
  const r = await runCheck(m.url, o.noChain ? { noRpc: true } : { chain: m.chain });
  expect(validateCheckReport(r.report).ok).toBe(true);
  return r;
}
async function mpp(fault: MppFault) {
  const m = await startMockMpp(fault);
  closers.push(m.close);
  const r = await runCheck(m.url, { chain: m.chain });
  expect(validateCheckReport(r.report).ok).toBe(true);
  return r;
}
const status = (r: Awaited<ReturnType<typeof x402>>, id: string) => r.report.checks.find((c) => c.id === id)?.status;

describe("check: x402", () => {
  it("passes a well-behaved endpoint", async () => {
    const r = await x402("none");
    expect(r.detected).toBe("x402");
    const notPass = r.report.checks.filter((c) => c.status !== "pass" && c.id !== "facilitator.supported");
    expect(notPass).toEqual([]);
    expect(status(r, "facilitator.supported")).toBe("skip");
    expect(r.report.protocol).toBe("x402");
    expect(r.report.network).toBe("stellar:testnet");
  });

  it.each<[X402Fault, string, "fail" | "warn"]>([
    ["no-402", "challenge.status-402", "fail"],
    ["bad-header", "x402.header.decode", "fail"],
    ["missing-fields", "x402.schema", "fail"],
    ["v1-body", "protocol.detected", "fail"],
    ["wrong-asset", "asset.usdc", "fail"],
    ["classic-asset", "asset.strkey", "fail"],
    ["bad-payto", "payto.valid", "fail"],
    ["zero-price", "price.sane", "fail"],
    ["bad-network", "network.id", "fail"],
    ["short-timeout", "timeout.sane", "warn"],
    ["not-sponsored", "x402.fees-sponsored", "warn"],
    ["crash-on-bad-payment", "x402.bad-payment", "fail"],
    ["serve-bad-payment", "x402.bad-payment", "fail"],
    ["leak-on-bad-payment", "x402.bad-payment", "warn"],
  ])("catches %s → %s is %s", async (fault, id, expected) => {
    const r = await x402(fault);
    expect(status(r, id)).toBe(expected);
  });

  it("names the server's reason when it refuses a malformed payment", async () => {
    const r = await x402("none");
    expect(r.report.checks.find((c) => c.id === "x402.bad-payment")?.detail).toBe("Refused with HTTP 402 (server: invalid_payload).");
    const leak = await x402("leak-on-bad-payment");
    expect(leak.report.checks.find((c) => c.id === "x402.bad-payment")?.detail).toContain("TypeError: Cannot read properties of undefined");
  });

  it("can skip the malformed-payment request", async () => {
    const m = await startMockX402("serve-bad-payment");
    closers.push(m.close);
    const r = await runCheck(m.url, { chain: m.chain, badPaymentTest: false });
    expect(status(r, "x402.bad-payment")).toBeUndefined();
  });

  it("skips the on-chain SEP-41 probe offline but still checks the address", async () => {
    const r = await x402("none", { noChain: true });
    expect(status(r, "asset.strkey")).toBe("pass");
    expect(status(r, "asset.sep41")).toBe("skip");
  });

  it("fails SEP-41 when the contract does not answer", async () => {
    const m = await startMockX402("none", Object.assign(new FakeChain(), { contracts: new Map() }));
    closers.push(m.close);
    const r = await runCheck(m.url, { chain: m.chain });
    expect(status(r, "asset.sep41")).toBe("fail");
  });

  it("skips (does not fail) SEP-41 when the RPC itself is unreachable", async () => {
    const down = Object.assign(new FakeChain(), {
      readContract: async () => {
        throw new TypeError("fetch failed");
      },
    });
    const m = await startMockX402("none", down);
    closers.push(m.close);
    const r = await runCheck(m.url, { chain: m.chain });
    expect(status(r, "asset.sep41")).toBe("skip");
    expect(r.report.checks.find((c) => c.id === "asset.sep41")?.detail).toMatch(/RPC unreachable/);
  });

  it("fails when payTo has no USDC trustline (op_no_trust at settlement)", async () => {
    const chain = new FakeChain();
    chain.trustlines.clear();
    const m = await startMockX402("none", chain);
    closers.push(m.close);
    const r = await runCheck(m.url, { chain: m.chain });
    expect(status(r, "payto.trustline")).toBe("fail");
    expect(r.report.score).toBeLessThanOrEqual(49);
  });

  it("reports an unreachable endpoint", async () => {
    const r = await runCheck("http://127.0.0.1:9/nothing", { noRpc: true, timeoutMs: 2000 });
    expect(status(r, "http.reachable")).toBe("fail");
    expect(r.report.score).toBe(0);
  });
});

describe("check: MPP", () => {
  it("passes a well-behaved charge endpoint", async () => {
    const r = await mpp("none");
    expect(r.detected).toBe("mpp");
    expect(r.report.protocol).toBe("mpp-charge");
    expect(r.report.checks.filter((c) => c.status !== "pass")).toEqual([]);
  });

  it("fails when the charge recipient has no USDC trustline", async () => {
    const chain = new FakeChain();
    chain.trustlines.clear();
    const m = await startMockMpp("none", chain);
    closers.push(m.close);
    const r = await runCheck(m.url, { chain: m.chain });
    expect(status(r, "payto.trustline")).toBe("fail");
  });

  it("warns (not fails) on a factory-based channel request and still checks its fields", async () => {
    const r = await mpp("session-factory");
    expect(r.report.protocol).toBe("mpp-session");
    expect(status(r, "mpp.schema")).toBe("warn");
    expect(status(r, "mpp.channel")).toBe("pass");
    expect(status(r, "asset.usdc")).toBe("pass");
    expect(status(r, "payto.trustline")).toBe("pass");
    expect(r.report.checks.filter((c) => c.status === "fail")).toEqual([]);
  });

  it("names the actual asset when it warns that it is not USDC", async () => {
    const r = await mpp("other-token");
    const c = r.report.checks.find((x) => x.id === "asset.usdc")!;
    expect(c.status).toBe("warn");
    expect(c.detail).toMatch(new RegExp(`^${OTHER_TOKEN} is not USDC \\(stellar:testnet USDC is ${USDC_TESTNET}\\)`));
  });

  it("recognises a session (channel) endpoint", async () => {
    const r = await mpp("session");
    expect(r.report.protocol).toBe("mpp-session");
    expect(status(r, "mpp.channel.state")).toBe("pass");
    expect(r.report.checks.filter((c) => c.status === "fail")).toEqual([]);
  });

  it.each<[MppFault, string, "fail" | "warn"]>([
    ["bad-header", "mpp.header.parse", "fail"],
    ["wrong-asset", "asset.usdc", "fail"],
    ["no-network", "network.id", "warn"],
    ["no-expires", "mpp.expires", "warn"],
    ["expired-challenge", "mpp.expires", "fail"],
  ])("catches %s → %s is %s", async (fault, id, expected) => {
    const r = await mpp(fault);
    expect(status(r, id)).toBe(expected);
  });
});
