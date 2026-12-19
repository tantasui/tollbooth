/**
 * A real MPP charge server on Stellar testnet, built only from the official packages
 * (@stellar/mpp charge server + mppx), shaped like the README's "Server (charge)" example.
 * Use it as a live target for `tollbooth pay` when no public MPP charge endpoint is available.
 *
 *   STELLAR_RECIPIENT=G... npx tsx scripts/live-mpp-charge-server.ts [--currency xlm|usdc] [--port 8788]
 *
 * XLM (the native asset contract) lets a Friendbot-funded payer pay without test USDC.
 * Payments are real testnet transactions. Do not point this at pubnet.
 */
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { Mppx, Store, stellar } from "@stellar/mpp/charge/server";
import { USDC_SAC_TESTNET, XLM_SAC_TESTNET } from "@stellar/mpp";

const { values } = parseArgs({
  options: { currency: { type: "string", default: "xlm" }, port: { type: "string", default: "8788" }, amount: { type: "string", default: "0.01" } },
});
const recipient = process.env.STELLAR_RECIPIENT;
if (!recipient) {
  console.error("Set STELLAR_RECIPIENT to a funded testnet G... account.");
  process.exit(64);
}

const mppx = Mppx.create({
  secretKey: process.env.MPP_SECRET_KEY ?? randomBytes(32).toString("base64"),
  methods: [
    stellar.charge({
      recipient,
      currency: values.currency === "usdc" ? USDC_SAC_TESTNET : XLM_SAC_TESTNET,
      network: "stellar:testnet",
      store: Store.memory(), // replay protection
    }),
  ],
});

const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const request = new Request(`http://${req.headers.host}${req.url}`, {
    method: req.method ?? "GET",
    headers,
    ...(chunks.length && req.method !== "GET" ? { body: Buffer.concat(chunks) } : {}),
  });
  const result = await mppx.charge({ amount: values.amount, description: "tollbooth live test" })(request);
  const response: Response = result.status === 402 ? result.challenge : result.withReceipt(Response.json({ data: "paid content" }));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});
server.listen(Number(values.port), "127.0.0.1", () => console.log(`http://127.0.0.1:${values.port}/paid`));
