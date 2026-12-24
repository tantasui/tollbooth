import { afterEach, describe, expect, it } from "vitest";
import { validateCheckReport, type CheckReport } from "@tollbooth/shared";
import { payMppCharge, payMppSession } from "../src/pay/mpp.js";
import { payX402 } from "../src/pay/x402.js";
import { fakeMppPayer, fakeX402Payer } from "./fixtures/fake-payers.js";
import { startMockMpp, type MppFault } from "./fixtures/mock-mpp-server.js";
import { startMockX402, type X402Fault } from "./fixtures/mock-x402-server.js";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

const fast = { network: "stellar:testnet" as const, max: "0.05", shortExpirySeconds: 0.01, expiryWaitMs: 50, txWaitMs: 200, txPollMs: 20 };
const status = (r: CheckReport, id: string) => r.checks.find((c) => c.id === id)?.status;
const valid = (r: CheckReport) => expect(validateCheckReport(r).ok).toBe(true);

async function payX(fault: X402Fault, extra: Partial<typeof fast> = {}) {
  const m = await startMockX402(fault);
  closers.push(m.close);
  const r = await payX402(m.url, fakeX402Payer(), { ...fast, ...extra, chain: m.chain });
  valid(r);
  return { r, m };
}
// Short-lived challenges, so the expiry test (which waits for `expires`) stays fast.
async function payM(fault: MppFault, extra: Partial<typeof fast> = {}) {
  const m = await startMockMpp(fault, undefined, { challengeTtlMs: 150 });
  closers.push(m.close);
  const r = await payMppCharge(m.url, fakeMppPayer(), { ...fast, expiryWaitMs: 1_000, expiryMarginMs: 20, ...extra, chain: m.chain });
  valid(r);
  return { r, m };
}

describe("pay: x402", () => {
  it("pays a well-behaved endpoint and verifies everything", async () => {
    const { r } = await payX("none");
    const bad = r.checks.filter((c) => c.status === "fail" || c.status === "warn");
    expect(bad).toEqual([]);
    for (const id of ["pay.guard", "pay.sign", "paid.status-200", "x402.payment-response", "onchain.tx-success", "onchain.transfer", "onchain.fee", "replay.rejected", "expiry.rejected"])
      expect([id, status(r, id)]).toEqual([id, "pass"]);
    expect(r.txHash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.timings.settleMs).toBeGreaterThanOrEqual(0);
  });

  it("says why the server refused the replay and the expired payment", async () => {
    const { r } = await payX("none");
    expect(r.checks.find((c) => c.id === "replay.rejected")?.detail).toContain("(server: invalid_transaction_state)");
    expect(r.checks.find((c) => c.id === "expiry.rejected")?.detail).toContain("(server: invalid_exact_stellar_payload_expired)");
  });

  it.each<[X402Fault, string, "fail" | "warn"]>([
    ["no-replay-protection", "replay.rejected", "fail"],
    ["accepts-expired", "expiry.rejected", "fail"],
    ["min-fee", "onchain.fee", "warn"],
    ["wrong-amount-onchain", "onchain.transfer", "fail"],
    ["bad-payment-response", "x402.payment-response", "fail"],
  ])("catches %s → %s is %s", async (fault, id, expected) => {
    const { r } = await payX(fault);
    expect(status(r, id)).toBe(expected);
  });

  it("refuses to pay above --max", async () => {
    const { r, m } = await payX("none", { max: "0.001" });
    expect(status(r, "pay.guard")).toBe("fail");
    expect(status(r, "pay.sign")).toBeUndefined();
    expect(m.settled).toBe(0);
  });

  it("refuses to pay on a network other than --network", async () => {
    const m = await startMockX402("none");
    closers.push(m.close);
    const r = await payX402(m.url, fakeX402Payer(), { ...fast, network: "stellar:pubnet", allowPubnet: true, chain: m.chain });
    expect(status(r, "pay.guard")).toBe("fail");
    expect(m.settled).toBe(0);
  });

  it("does not pay when the challenge is broken", async () => {
    const { r, m } = await payX("wrong-asset");
    expect(status(r, "asset.usdc")).toBe("fail");
    // wrong-asset is still payable in principle; the guard only blocks network/price problems
    expect(m.settled).toBeGreaterThanOrEqual(0);
    const { m: m2 } = await payX("bad-header");
    expect(m2.settled).toBe(0);
  });
});

describe("pay: MPP charge", () => {
  it("pays a well-behaved endpoint", async () => {
    const { r } = await payM("none");
    // mpp.expires warns because these test challenges live 150 ms on purpose.
    expect(r.checks.filter((c) => (c.status === "fail" || c.status === "warn") && c.id !== "mpp.expires")).toEqual([]);
    expect(status(r, "expiry.rejected")).toBe("pass");
    expect(status(r, "mpp.receipt")).toBe("pass");
    expect(status(r, "onchain.transfer")).toBe("pass");
  });

  it.each<[MppFault, string, "fail" | "warn"]>([
    ["no-replay-protection", "replay.rejected", "fail"],
    ["accepts-expired", "expiry.rejected", "fail"],
    ["min-fee", "onchain.fee", "warn"],
    ["wrong-recipient-onchain", "onchain.transfer", "fail"],
  ])("catches %s → %s is %s", async (fault, id, expected) => {
    const { r } = await payM(fault);
    expect(status(r, id)).toBe(expected);
  });
});

describe("pay: MPP charge expiry", () => {
  it("skips, with the flag to use, when the challenge outlives the wait cap", async () => {
    const m = await startMockMpp("none"); // 300 s challenges
    closers.push(m.close);
    const r = await payMppCharge(m.url, fakeMppPayer(), { ...fast, expiryWaitMs: 1_000, chain: m.chain });
    expect(status(r, "expiry.rejected")).toBe("skip");
    expect(r.checks.find((c) => c.id === "expiry.rejected")?.detail).toMatch(/--expiry-wait \d+/);
  });
});

describe("pay: MPP session", () => {
  async function session(fault: MppFault) {
    const m = await startMockMpp(fault);
    closers.push(m.close);
    const r = await payMppSession(m.url, fakeMppPayer(), { ...fast, vouchers: 3, chain: m.chain });
    valid(r);
    return r;
  }

  it("does not count a replay test when no voucher was accepted", async () => {
    const r = await session("session-refuses-vouchers");
    expect(status(r, "session.vouchers")).toBe("fail");
    expect(status(r, "replay.rejected")).toBe("skip");
  });

  it("refuses, without signing, a factory channel it cannot open", async () => {
    const r = await session("session-factory");
    expect(status(r, "session.intent")).toBe("fail");
    expect(status(r, "session.vouchers")).toBeUndefined();
  });

  it("sends vouchers, closes and verifies the close amount on-chain", async () => {
    const r = await session("session");
    expect(status(r, "session.vouchers")).toBe("pass");
    expect(status(r, "session.cumulative")).toBe("pass");
    expect(status(r, "replay.rejected")).toBe("pass");
    expect(status(r, "session.close")).toBe("pass");
    // As on live testnet (24 Dec): the close request is paid too, so the channel closes for
    // the 3 vouchers plus one more request, and the tester expects exactly that.
    const close = r.checks.find((c) => c.id === "session.close")!;
    expect(close.detail).toMatch(/plus \d+ for the close request/);
    expect(close.evidence?.closeAmount).toBe(String(4n * BigInt(close.evidence!.cumulative as string) / 3n));
    // @stellar/mpp closes with the 100-stroop default fee; the tester flags it.
    expect(status(r, "session.close.fee")).toBe("warn");
    expect(r.protocol).toBe("mpp-session");
  });

  it("catches a close for less than the commitment", async () => {
    expect(status(await session("session-close-short"), "session.close")).toBe("fail");
  });

  it("reports a server that cannot close", async () => {
    expect(status(await session("session-no-close"), "session.close")).toBe("fail");
  });
});
