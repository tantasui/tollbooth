import { Keypair } from "@stellar/stellar-sdk";
import { Transaction as Tx17, TransactionBuilder as TB17 } from "@stellar/stellar-sdk";
import { x402Client } from "@x402/core/client";
import type { PaymentPayload, PaymentRequired, PaymentRequirements } from "@x402/core/types";
import { createEd25519Signer, getNetworkPassphrase } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { Mppx } from "mppx/client";
import { stellar as stellarCharge } from "@stellar/mpp/charge/client";
import { stellar as stellarChannel } from "@stellar/mpp/channel/client";
import type { Network } from "@tollbooth/shared";

/**
 * Payment creation lives behind these interfaces so tests can swap in fakes.
 * The real implementations only call the official packages: @x402/core + @x402/stellar
 * for x402, mppx + @stellar/mpp for MPP. Tollbooth never builds signatures itself.
 */
export interface X402Payer {
  address: string;
  /** shortExpirySeconds: sign against a copy of the requirement with this maxTimeoutSeconds. */
  createPayload(pr: PaymentRequired, req: PaymentRequirements, o?: { shortExpirySeconds?: number }): Promise<PaymentPayload>;
}

export interface MppPayer {
  address: string;
  /** Returns the Authorization header value for a 402 response. */
  createCredential(res402: Response, o?: { shortTimeoutSeconds?: number; action?: "voucher" | "close" }): Promise<string>;
}

export function x402PayerFromSecret(secret: string, network: Network, rpcUrl?: string): X402Payer {
  const signer = createEd25519Signer(secret, network);
  const scheme = new ExactStellarScheme(signer, rpcUrl ? { url: rpcUrl } : undefined);
  const client = x402Client.fromConfig({ schemes: [{ network: "stellar:*", client: scheme }], spendControls: false });
  return {
    address: signer.address,
    async createPayload(pr, req, o = {}) {
      const target = o.shortExpirySeconds ? { ...req, maxTimeoutSeconds: o.shortExpirySeconds } : req;
      let p = await client.createPaymentPayload({ ...pr, accepts: [target] });
      if (o.shortExpirySeconds) p = { ...p, accepted: req };
      return withOneStroopClientFee(p, network);
    },
  };
}

/**
 * Same step as the Stellar x402 quickstart client ("Configure fee to 1 stroop, prevents
 * testnet facilitator limit issue"). The facilitator rebuilds the transaction and sets the
 * real fee, so this only changes the client's placeholder bid. Auth entries are untouched.
 */
function withOneStroopClientFee(p: PaymentPayload, network: Network): PaymentPayload {
  const xdr = (p.payload as { transaction?: unknown }).transaction;
  if (typeof xdr !== "string") return p;
  const networkPassphrase = getNetworkPassphrase(network);
  const tx = new Tx17(xdr, networkPassphrase);
  const envelope = tx.toEnvelope();
  if (envelope.type !== "envelopeTypeTx") return p;
  const txExt = envelope.value.tx.ext;
  const sorobanData = txExt.type === "sorobanData" ? txExt.value : undefined;
  if (!sorobanData) return p;
  const rebuilt = TB17.cloneFrom(tx, { fee: "1", sorobanData, networkPassphrase }).build().toXDR();
  return { ...p, payload: { ...p.payload, transaction: rebuilt } };
}

export function mppChargePayerFromSecret(secret: string, network: Network, rpcUrl?: string): MppPayer {
  const keypair = Keypair.fromSecret(secret);
  const make = (timeout?: number) =>
    Mppx.create({
      polyfill: false,
      methods: [
        stellarCharge.charge({
          keypair,
          mode: "pull",
          ...(timeout ? { timeout } : {}),
          ...(rpcUrl ? { rpcUrl } : {}),
        }),
      ],
    });
  const normal = make();
  void network;
  return {
    address: keypair.publicKey(),
    async createCredential(res402, o = {}) {
      const m = o.shortTimeoutSeconds ? make(o.shortTimeoutSeconds) : normal;
      return m.createCredential(res402);
    },
  };
}

/** commitmentSecret: S... secret or 64-hex raw ed25519 seed (the form Stellar's session guide uses). */
export function mppChannelPayer(commitmentSecret: string, network: Network, channel: string, rpcUrl?: string): MppPayer & { cumulative(): bigint } {
  const commitmentKey = /^[0-9a-f]{64}$/i.test(commitmentSecret)
    ? Keypair.fromRawEd25519Seed(Buffer.from(commitmentSecret, "hex"))
    : Keypair.fromSecret(commitmentSecret);
  let cumulative = 0n;
  const m = Mppx.create({
    polyfill: false,
    methods: [
      stellarChannel.channel({
        commitmentKey,
        network,
        allowedChannels: [channel],
        ...(rpcUrl ? { rpcUrl } : {}),
        onProgress(e) {
          if (e.type === "signed") cumulative = BigInt(e.cumulativeAmount);
        },
      }),
    ],
  });
  return {
    address: commitmentKey.publicKey(),
    cumulative: () => cumulative,
    async createCredential(res402, o = {}) {
      return m.createCredential(res402, o.action ? { action: o.action } : undefined);
    },
  };
}
