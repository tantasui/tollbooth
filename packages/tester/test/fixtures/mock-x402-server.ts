import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentRequired, PaymentRequirements } from "@x402/core/types";
import { FakeChain, PAYEE, USDC_PUBNET, USDC_TESTNET } from "./fake-chain.js";
import { parseFake } from "./fake-payers.js";

/**
 * A local x402 resource server that misbehaves on purpose. Headers are encoded with the
 * official @x402/core helpers; "settlement" writes a synthetic tx into a FakeChain.
 */
export type X402Fault =
  | "none"
  | "no-402" // serves the resource for free
  | "bad-header" // PAYMENT-REQUIRED is not base64 JSON
  | "missing-fields" // no payTo / maxTimeoutSeconds
  | "v1-body" // x402 v1 in the body, no header
  | "wrong-asset" // pubnet USDC advertised on testnet
  | "classic-asset" // CODE:ISSUER instead of a contract
  | "bad-payto"
  | "zero-price"
  | "bad-network" // "stellar:mainnet"
  | "short-timeout"
  | "not-sponsored"
  | "no-replay-protection" // accepts the same payment twice
  | "accepts-expired" // ignores authorization expiry
  | "min-fee" // settles with the 100-stroop minimum inclusion fee
  | "wrong-amount-onchain" // settles a smaller amount than required
  | "bad-payment-response" // PAYMENT-RESPONSE lies about the network
  | "crash-on-bad-payment" // 500 on a payload without `accepted` (x402#3171)
  | "leak-on-bad-payment" // 402, but the reason is a raw TypeError (x402#3171 as shipped)
  | "serve-bad-payment"; // serves the resource for a payload without `accepted`

export interface MockX402 {
  url: string;
  chain: FakeChain;
  requirements: PaymentRequirements;
  settled: number;
  close(): Promise<void>;
}

export async function startMockX402(fault: X402Fault = "none", chain = new FakeChain()): Promise<MockX402> {
  const requirements: PaymentRequirements = {
    scheme: "exact",
    network: fault === "bad-network" ? ("stellar:mainnet" as PaymentRequirements["network"]) : "stellar:testnet",
    amount: fault === "zero-price" ? "0" : "100000", // 0.01 USDC
    asset: fault === "wrong-asset" ? USDC_PUBNET : fault === "classic-asset" ? "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" : USDC_TESTNET,
    payTo: fault === "bad-payto" ? "GNOTANADDRESS" : PAYEE.publicKey(),
    maxTimeoutSeconds: fault === "short-timeout" ? 3 : 60,
    extra: { areFeesSponsored: fault !== "not-sponsored" },
  };
  const seen = new Set<string>();
  const state = { settled: 0 };

  const server: Server = createServer((req, res) => {
    const url = `http://${req.headers.host}${req.url}`;
    if (fault === "no-402") return void res.writeHead(200, { "content-type": "application/json" }).end('{"free":true}');
    const sig = req.headers["payment-signature"];
    const pr: PaymentRequired = { x402Version: 2, resource: { url }, accepts: [requirements] };
    const challenge = (error?: string) => {
      if (fault === "v1-body")
        return void res.writeHead(402, { "content-type": "application/json" }).end(JSON.stringify({ x402Version: 1, accepts: [] }));
      let header = encodePaymentRequiredHeader(error ? { ...pr, error } : pr);
      if (fault === "bad-header") header = "%%% not base64 %%%";
      if (fault === "missing-fields") {
        const { payTo: _p, maxTimeoutSeconds: _m, ...rest } = requirements;
        header = Buffer.from(JSON.stringify({ ...pr, accepts: [rest] })).toString("base64");
      }
      res.writeHead(402, { "PAYMENT-REQUIRED": header, "content-type": "application/json" }).end("{}");
    };
    if (typeof sig !== "string") return challenge();

    const payload = decodePaymentSignatureHeader(sig);
    if (!(payload as { accepted?: unknown }).accepted) {
      const leak = "TypeError: Cannot read properties of undefined (reading 'scheme')";
      if (fault === "crash-on-bad-payment") return void res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: leak }));
      if (fault === "leak-on-bad-payment") return challenge(leak);
      if (fault === "serve-bad-payment") return void res.writeHead(200, { "content-type": "application/json" }).end('{"data":"free"}');
    }
    const fake = parseFake(String((payload.payload as { transaction?: string }).transaction));
    if (!fake) return challenge("invalid_payload");
    if (fault !== "no-replay-protection" && seen.has(sig)) return challenge("invalid_transaction_state");
    if (fault !== "accepts-expired" && Date.now() > fake.exp) return challenge("invalid_exact_stellar_payload_expired");
    seen.add(sig);

    const amount = fault === "wrong-amount-onchain" ? BigInt(requirements.amount) / 2n : BigInt(requirements.amount);
    const hash = chain.addTransfer({
      asset: requirements.asset,
      from: (payload.payload as { from?: string }).from ?? "GAIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCF6M",
      to: requirements.payTo,
      amount,
      inclusionFee: fault === "min-fee" ? 100 : 10_000,
    });
    state.settled++;
    const settle = {
      success: true,
      transaction: hash,
      network: fault === "bad-payment-response" ? "stellar:pubnet" : requirements.network,
      payer: (payload.payload as { from?: string }).from,
    };
    res.writeHead(200, { "PAYMENT-RESPONSE": encodePaymentResponseHeader(settle as never), "content-type": "application/json" }).end('{"secret":"valuable"}');
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/paid`,
    chain,
    requirements,
    get settled() {
      return state.settled;
    },
    close: () => new Promise((r) => server.close(() => r())),
  };
}
