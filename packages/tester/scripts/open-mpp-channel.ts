/**
 * Opens a one-way payment channel on Stellar testnet, for a live `tollbooth pay --session`.
 * It deploys an instance of the one-way-channel contract whose wasm is already installed
 * on testnet (hash below, the build behind the session opens the explorer fingerprints;
 * see shared/fixtures/rpc-txs/recorded-mpp-session-open-testnet.source.md), with the
 * constructor `__constructor(token, from, commitment_key, to, amount, refund_waiting_period)`
 * read from that wasm's spec. The funder signs and pays the deposit.
 *
 *   TOLLBOOTH_SECRET=S...(funder) COMMITMENT_PUBLIC=G... STELLAR_RECIPIENT=G... \
 *     npx tsx scripts/open-mpp-channel.ts [--deposit 1] [--refund-ledgers 120]
 *
 * Prints the channel contract id and the deploy tx. Testnet only; deposits test XLM.
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { Address, Keypair, nativeToScVal, Networks, Operation, rpc, StrKey, TransactionBuilder, scValToNative } from "stellar-sdk-17";

const WASM = "fa20901bbf72ffb32f8ffbf366b0b713191708ba93fac2e3127c18e6f7277bc4";
const XLM_SAC_TESTNET = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const RPC = "https://soroban-testnet.stellar.org";

const { values } = parseArgs({ options: { deposit: { type: "string", default: "1" }, "refund-ledgers": { type: "string", default: "120" } } });
const secret = process.env.TOLLBOOTH_SECRET;
const commitment = process.env.COMMITMENT_PUBLIC;
const recipient = process.env.STELLAR_RECIPIENT;
if (!secret || !commitment || !recipient) {
  console.error("Set TOLLBOOTH_SECRET (funder), COMMITMENT_PUBLIC (G... of the commitment key) and STELLAR_RECIPIENT.");
  process.exit(64);
}
const funder = Keypair.fromSecret(secret);
const deposit = BigInt(Math.round(Number(values.deposit) * 1e7));
if (!(deposit > 0n) || deposit > 100n * 10_000_000n) {
  console.error("--deposit must be between 0 and 100 XLM.");
  process.exit(64);
}

const server = new rpc.Server(RPC);
const account = await server.getAccount(funder.publicKey());
const op = Operation.createCustomContract({
  address: Address.fromString(funder.publicKey()),
  wasmHash: Buffer.from(WASM, "hex"),
  salt: randomBytes(32),
  constructorArgs: [
    Address.fromString(XLM_SAC_TESTNET).toScVal(),
    Address.fromString(funder.publicKey()).toScVal(),
    nativeToScVal(StrKey.decodeEd25519PublicKey(commitment), { type: "bytes" }),
    Address.fromString(recipient).toScVal(),
    nativeToScVal(deposit, { type: "i128" }),
    nativeToScVal(Number(values["refund-ledgers"]), { type: "u32" }),
  ],
});
const tx = await server.prepareTransaction(
  new TransactionBuilder(account, { fee: "1000000", networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(120).build(),
);
tx.sign(funder);
const sent = await server.sendTransaction(tx);
if (sent.status === "ERROR") {
  console.error("send failed:", sent.errorResult?.toXDR("base64"));
  process.exit(1);
}
const done = await server.pollTransaction(sent.hash, { attempts: 30 });
if (done.status !== "SUCCESS") {
  console.error(`tx ${sent.hash} is ${done.status}`);
  process.exit(1);
}
const channel = scValToNative(done.returnValue!) as string;
console.log(`channel ${channel}`);
console.log(`tx ${sent.hash} (ledger ${done.ledger}), deposit ${values.deposit} XLM, refund period ${values["refund-ledgers"]} ledgers`);
