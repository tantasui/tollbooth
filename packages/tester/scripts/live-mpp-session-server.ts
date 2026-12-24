/**
 * A real MPP session (channel) server on Stellar testnet, built only from the official
 * packages (@stellar/mpp channel server + mppx), shaped like the README's "Server (channel)"
 * example. Use it as a live target for `tollbooth pay --session`: Stellar's own MPP demo
 * uses factory channels, which @stellar/mpp 0.7.1 does not support.
 *
 * Open a channel first with scripts/open-mpp-channel.ts, then:
 *
 *   MPP_CHANNEL=C... COMMITMENT_PUBLIC=G... STELLAR_RECIPIENT=G... FEE_PAYER_SECRET=S... \
 *     npx tsx scripts/live-mpp-session-server.ts [--amount 0.01] [--port 8789]
 *
 * FEE_PAYER_SECRET signs and pays for the on-chain close (the recipient's key works).
 * Prices are in XLM, the channel's token. Do not point this at pubnet.
 *
 * --no-state-check sets `checkOnChainState: false`. Workaround, not a recommendation: on
 * @stellar/mpp 0.7.1 the server reads channel state with stellar-sdk 15, which can't parse
 * current testnet ledger data ("XDR Read Error: unknown StellarValueType member for value
 * 3"), so every voucher is refused. Without the check the server can't see a dispute
 * (close_start) or a token/recipient mismatch on chain.
 */
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { Mppx, Store, stellar } from "@stellar/mpp/channel/server";
import { XLM_SAC_TESTNET } from "@stellar/mpp";

const { values } = parseArgs({ options: {
    port: { type: "string", default: "8789" },
    amount: { type: "string", default: "0.01" },
    "no-state-check": { type: "boolean", default: false },
  } });
const { MPP_CHANNEL: channel, COMMITMENT_PUBLIC: commitmentKey, STELLAR_RECIPIENT: recipient, FEE_PAYER_SECRET: feePayer } = process.env;
if (!channel || !commitmentKey || !recipient || !feePayer) {
  console.error("Set MPP_CHANNEL, COMMITMENT_PUBLIC, STELLAR_RECIPIENT and FEE_PAYER_SECRET.");
  process.exit(64);
}

const mppx = Mppx.create({
  secretKey: process.env.MPP_SECRET_KEY ?? randomBytes(32).toString("base64"),
  methods: [
    stellar.channel({
      channel,
      commitmentKey,
      recipient, // reject a channel that pays out elsewhere
      currency: XLM_SAC_TESTNET, // and one that settles in another token
      feePayer: { envelopeSigner: feePayer },
      network: "stellar:testnet",
      checkOnChainState: !values["no-state-check"],
      store: Store.memory(), // cumulative amounts + replay protection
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
  const result = await mppx.channel({ amount: values.amount, description: "tollbooth live session test" })(request);
  const response: Response = result.status === 402 ? result.challenge : result.withReceipt(Response.json({ data: "paid content" }));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});
server.listen(Number(values.port), "127.0.0.1", () => console.log(`http://127.0.0.1:${values.port}/paid`));
