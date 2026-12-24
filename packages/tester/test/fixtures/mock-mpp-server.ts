import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import { Challenge, Receipt } from "mppx";
import { CHANNEL, FakeChain, PAYEE, PAYER, USDC_PUBNET, USDC_TESTNET } from "./fake-chain.js";
import { parseFake } from "./fake-payers.js";

/** A well-formed contract id that is no network's USDC (32 bytes of 0x07). Not a real token. */
export const OTHER_TOKEN = "CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR";

/**
 * A local MPP server that misbehaves on purpose. Challenges and receipts are serialized with
 * mppx (official); settlement writes synthetic transactions into a FakeChain.
 */
export type MppFault =
  | "none"
  | "bad-header"
  | "wrong-asset"
  | "other-token" // a SEP-41 token that is not USDC (allowed, warned)
  | "no-network"
  | "no-expires"
  | "expired-challenge"
  | "no-replay-protection"
  | "accepts-expired"
  | "min-fee"
  | "wrong-recipient-onchain"
  // session
  | "session"
  | "session-close-short" // closes for less than the cumulative commitment
  | "session-no-close" // cannot close (no envelope signer)
  | "session-refuses-vouchers" // answers every voucher with 402, as @stellar/mpp 0.7.1's server did live (its on-chain state check fails)
  | "session-factory"; // factory-based channel request (client opens the channel), as seen live on Stellar's MPP demo

export interface MockMpp {
  url: string;
  chain: FakeChain;
  close(): Promise<void>;
}

export async function startMockMpp(fault: MppFault = "none", chain = new FakeChain(), o: { challengeTtlMs?: number } = {}): Promise<MockMpp> {
  const session = fault.startsWith("session");
  const amount = session ? "10000" : "100000";
  if (session) chain.contracts.set(CHANNEL, { token: USDC_TESTNET, to: PAYEE.publicKey(), withdrawn: 0n });
  const seen = new Set<string>();
  let cumulative = 0n;

  const challenge = () => {
    const request: Record<string, unknown> = fault === "session-factory"
      ? { channelFactory: CHANNEL, deposit: "10000000", recipient: PAYEE.publicKey(), refundWaitingPeriod: 24, token: USDC_TESTNET }
      : session
      ? { amount, channel: CHANNEL, methodDetails: { network: "stellar:testnet", cumulativeAmount: String(cumulative) } }
      : {
          amount,
          currency: fault === "wrong-asset" ? USDC_PUBNET : fault === "other-token" ? OTHER_TOKEN : USDC_TESTNET,
          recipient: PAYEE.publicKey(),
          ...(fault === "no-network" ? {} : { methodDetails: { network: "stellar:testnet" } }),
        };
    const expires =
      fault === "no-expires" ? undefined : new Date(Date.now() + (fault === "expired-challenge" ? -60_000 : (o.challengeTtlMs ?? 300_000))).toISOString();
    return Challenge.serialize(
      Challenge.from({ id: randomUUID(), realm: "mock-mpp", method: "stellar", intent: session ? "channel" : "charge", request, ...(expires ? { expires } : {}) }),
    );
  };

  const server: Server = createServer((req, res) => {
    const auth = req.headers.authorization;
    const send402 = () =>
      void res.writeHead(402, { "WWW-Authenticate": fault === "bad-header" ? "Payment this is not a challenge" : challenge() }).end();
    if (!auth) return send402();
    const fake = parseFake(auth);
    if (!fake) return send402();
    if (fault === "session-refuses-vouchers") return send402();
    if (fault !== "no-replay-protection" && seen.has(auth)) return send402();
    if (fault !== "accepts-expired" && Date.now() > fake.exp) return send402();
    seen.add(auth);

    let reference: string;
    if (!session) {
      reference = chain.addTransfer({
        asset: USDC_TESTNET,
        from: PAYER.publicKey(),
        to: fault === "wrong-recipient-onchain" ? USDC_TESTNET : PAYEE.publicKey(),
        amount: BigInt(amount),
        inclusionFee: fault === "min-fee" ? 100 : 10_000,
      });
    } else if (fake.action === "close") {
      if (fault === "session-no-close") return void res.writeHead(500).end("no envelope signer");
      const closeAmount = fault === "session-close-short" ? fake.cumulative - 1n : fake.cumulative;
      reference = chain.addInvocation({
        contract: CHANNEL,
        fn: "close",
        args: [nativeToScVal(closeAmount, { type: "i128" }), nativeToScVal(Buffer.alloc(64), { type: "bytes" })],
        source: PAYEE.publicKey(),
        inclusionFee: 100, // @stellar/mpp builds close txs with DEFAULT_FEE (100)
      });
      chain.contracts.get(CHANNEL)!.withdrawn = closeAmount;
    } else {
      cumulative = fake.cumulative;
      reference = randomUUID();
    }
    const receipt = Receipt.serialize(Receipt.from({ method: "stellar", reference, status: "success", timestamp: new Date().toISOString() }));
    res.writeHead(200, { "Payment-Receipt": receipt, "content-type": "application/json" }).end('{"ok":true}');
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  void Address;
  return { url: `http://127.0.0.1:${port}/paid`, chain, close: () => new Promise((r) => server.close(() => r())) };
}
