import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.js";
import { keygen, MAX_XLM_PER_USDC, parseUsdcAmount, type KeygenChain } from "../src/keygen.js";

const USDC = "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

/** In-memory testnet: Friendbot, balances, trustline, and a DEX that sells USDC at `price` XLM. */
function fakeChain(o: { price?: number; liquidity?: number; existing?: Record<string, string>; friendbotDown?: boolean; alreadyText?: string } = {}) {
  const price = o.price ?? 0.5;
  let liquidity = o.liquidity ?? 1000;
  const books = new Map<string, Record<string, string>>();
  if (o.existing) books.set("existing", { ...o.existing });
  const calls: string[] = [];
  const chain: KeygenChain = {
    async friendbot(address) {
      calls.push("friendbot");
      if (o.friendbotDown) return { ok: false, status: 502, text: "bad gateway" };
      if (books.has(address)) return { ok: false, status: 400, text: o.alreadyText ?? "op_already_exists createAccountAlreadyExist" };
      books.set(address, { native: "10000.0000000" });
      return { ok: true, status: 200, text: "{}" };
    },
    async balances(address) {
      const b = books.get(address);
      if (!b) throw new Error("Not Found");
      return { ...b };
    },
    async trustUsdc(kp) {
      calls.push("trust");
      books.get(kp.publicKey())![USDC] = "0.0000000";
      return "trust-tx";
    },
    async buyUsdc(kp, usdc, maxXlm) {
      calls.push(`buy ${usdc} max ${maxXlm}`);
      const cost = Number(usdc) * price;
      if (Number(usdc) > liquidity) throw new Error('Request failed {"operations":["op_too_few_offers"]}');
      if (cost > Number(maxXlm)) throw new Error('Request failed {"operations":["op_over_source_max"]}');
      liquidity -= Number(usdc);
      const b = books.get(kp.publicKey())!;
      b.native = (Number(b.native) - cost - 0.00001).toFixed(7);
      b[USDC] = (Number(b[USDC] ?? 0) + Number(usdc)).toFixed(7);
      return "buy-tx";
    },
  };
  return { chain, calls, books };
}

afterEach(() => vi.restoreAllMocks());

describe("keygen --fund", () => {
  it("funds, trusts and buys 1 USDC by default", async () => {
    const { chain, calls, books } = fakeChain();
    const r = await keygen({ fund: true, chain });
    expect(r.steps.map((s) => [s.step, s.ok])).toEqual([["friendbot", true], ["trustline", true], ["usdc", true]]);
    expect(calls).toEqual(["friendbot", "trust", `buy 1 max ${MAX_XLM_PER_USDC}`]);
    expect(r.steps[2]!.detail).toMatch(/Bought 1 test USDC on the testnet DEX for 0\.50001 XLM incl\. fee \(tx buy-tx\)/);
    expect(books.get(r.publicKey)![USDC]).toBe("1.0000000");
  });

  it("buys the amount asked for and caps the XLM it spends", async () => {
    const { chain, calls } = fakeChain();
    await keygen({ fund: true, usdc: "2.5", chain });
    expect(calls.at(-1)).toBe(`buy 2.5 max ${2.5 * MAX_XLM_PER_USDC}`);
  });

  it("tops up only the difference for an existing key", async () => {
    const { chain, calls } = fakeChain();
    const kp = Keypair.random();
    await keygen({ fund: true, secret: kp.secret(), usdc: "0.4", chain });
    const r = await keygen({ fund: true, secret: kp.secret(), usdc: "1", chain });
    expect(r.steps[0]!.detail).toBe("Account already exists.");
    expect(r.steps[1]!.detail).toBe("USDC trustline already present.");
    expect(calls.at(-1)).toBe("buy 0.6 max 12");
  });

  it("finishes a half-done setup whatever Friendbot says about an existing account", async () => {
    // Friendbot's reply as of 2026-12-24, when a key it funded had no trustline yet.
    const alreadyText = '{"title":"Bad Request","status":400,"detail":"account already funded to starting balance"}';
    const { chain, calls, books } = fakeChain({ alreadyText });
    const kp = Keypair.random();
    books.set(kp.publicKey(), { native: "10000.0000000" });
    const r = await keygen({ fund: true, secret: kp.secret(), chain });
    expect(r.steps.map((s) => [s.step, s.ok])).toEqual([["friendbot", true], ["trustline", true], ["usdc", true]]);
    expect(r.steps[0]!.detail).toBe("Account already exists.");
    expect(calls).toEqual(["friendbot", "trust", `buy 1 max ${MAX_XLM_PER_USDC}`]);
  });

  it("does not buy when the key already holds enough", async () => {
    const { chain, calls } = fakeChain();
    const kp = Keypair.random();
    await keygen({ fund: true, secret: kp.secret(), usdc: "3", chain });
    const r = await keygen({ fund: true, secret: kp.secret(), chain });
    expect(r.steps[2]).toEqual({ step: "usdc", ok: true, detail: "Already holds 3 USDC." });
    expect(calls.filter((c) => c.startsWith("buy"))).toHaveLength(1);
  });

  it("--usdc 0 skips the purchase and prints the faucet", async () => {
    const { chain, calls } = fakeChain();
    const r = await keygen({ fund: true, usdc: "0", chain });
    expect(calls).not.toContain(expect.stringMatching(/^buy/));
    expect(r.steps[2]!.ok).toBe(true);
    expect(r.steps[2]!.detail).toContain("faucet.circle.com");
  });

  it("falls back to the faucet when the order book can't fill it", async () => {
    const { chain } = fakeChain({ liquidity: 0 });
    const r = await keygen({ fund: true, chain });
    expect(r.steps[2]!.ok).toBe(false);
    expect(r.steps[2]!.detail).toMatch(/op_too_few_offers.*faucet\.circle\.com/);
  });

  it("refuses a price above the cap instead of overpaying", async () => {
    const { chain } = fakeChain({ price: MAX_XLM_PER_USDC + 1 });
    const r = await keygen({ fund: true, chain });
    expect(r.steps[2]!.ok).toBe(false);
    expect(r.steps[2]!.detail).toContain("op_over_source_max");
  });

  it("stops after Friendbot fails", async () => {
    const { chain, calls } = fakeChain({ friendbotDown: true });
    const r = await keygen({ fund: true, chain });
    expect(r.steps).toHaveLength(1);
    expect(r.steps[0]!.ok).toBe(false);
    expect(calls).toEqual(["friendbot"]);
  });

  it("without --fund only makes a key", async () => {
    const { chain, calls } = fakeChain();
    const r = await keygen({ chain });
    expect(r.steps).toEqual([]);
    expect(calls).toEqual([]);
    expect(Keypair.fromSecret(r.secret).publicKey()).toBe(r.publicKey);
  });
});

describe("--usdc parsing", () => {
  it("accepts 0..100 with up to 7 decimals", () => {
    for (const ok of ["0", "1", "0.0000001", "100"]) expect(parseUsdcAmount(ok)).toBe(ok);
    for (const bad of ["-1", "1e3", "abc", "0.00000001", "100.5", ""]) expect(() => parseUsdcAmount(bad)).toThrow();
  });
  it("is a usage error from the CLI, and needs --fund", async () => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    expect(await runCli(["keygen", "--fund", "--usdc", "lots"])).toBe(64);
    expect(await runCli(["keygen", "--usdc", "1"])).toBe(64);
  });
});
