import { createHash } from "node:crypto";
import {
  Account,
  Address,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  nativeToScVal,
} from "@stellar/stellar-sdk";
import { Address as Address17, type xdr } from "stellar-sdk-17";
import { ContractCallError, type ChainReader, type ChainTx, type SorobanFeeStats } from "../../src/stellar/chain.js";
import { NETWORKS } from "../../src/stellar/networks.js";

/** Deterministic synthetic accounts for tests. Not real participants. */
export const kp = (n: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n));
export const PAYER = kp(1);
export const PAYEE = kp(2);
export const FACILITATOR = kp(3);
export const USDC_TESTNET = NETWORKS["stellar:testnet"].usdcContract;
export const USDC_PUBNET = NETWORKS["stellar:pubnet"].usdcContract;
export const CHANNEL = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"; // testnet XLM SAC id, used only as a well-formed C... address

/**
 * In-memory ChainReader. Transactions are real Soroban envelopes built with the Stellar SDK
 * (unsigned; nothing is submitted), so the tester's XDR decoding runs for real.
 */
export class FakeChain implements ChainReader {
  txs = new Map<string, ChainTx>();
  contracts = new Map<string, Record<string, unknown>>([
    [USDC_TESTNET, { decimals: 7, symbol: "USDC", name: "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" }],
    [USDC_PUBNET, { decimals: 7, symbol: "USDC", name: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" }],
  ]);
  /** Accounts that hold a USDC trustline. balance() of anyone else fails like the real SAC (#13). */
  trustlines = new Set<string>([PAYER.publicKey(), PAYEE.publicKey()]);
  feeStats: SorobanFeeStats = { min: 100, p50: 120, p90: 1000, max: 5000, latestLedger: 1000 };
  ledger = 1000;

  async getTransaction(hash: string): Promise<ChainTx> {
    return this.txs.get(hash) ?? { hash, status: "NOT_FOUND" };
  }
  async getFeeStats() {
    return this.feeStats;
  }
  async getLatestLedger() {
    return { sequence: this.ledger };
  }
  async readContract(contractId: string, fn: string, args: xdr.ScVal[] = []): Promise<unknown> {
    const c = this.contracts.get(contractId);
    if (c && fn === "balance" && args[0]) {
      const who = Address17.fromScVal(args[0]).toString();
      if (who.startsWith("G") && !this.trustlines.has(who))
        throw new ContractCallError(`simulate balance() on ${contractId} failed: HostError: Error(Contract, #13)`);
      return 0n;
    }
    if (!c || !(fn in c)) throw new ContractCallError(`HostError: contract ${contractId} has no ${fn}`);
    return c[fn];
  }

  /** Records a successful contract call and returns its (synthetic) hash. */
  addInvocation(o: {
    contract: string;
    fn: string;
    args: ReturnType<typeof nativeToScVal>[];
    source?: string;
    inclusionFee?: number;
    resourceFee?: number;
    status?: ChainTx["status"];
  }): string {
    const resourceFee = o.resourceFee ?? 50_000;
    const tx = new TransactionBuilder(new Account(o.source ?? FACILITATOR.publicKey(), "1"), {
      fee: String(o.inclusionFee ?? 10_000), // the SDK adds the resource fee from sorobanData
      networkPassphrase: NETWORKS["stellar:testnet"].passphrase,
    })
      .addOperation(Operation.invokeContractFunction({ contract: o.contract, function: o.fn, args: o.args }))
      .setSorobanData(new SorobanDataBuilder().setResourceFee(resourceFee).build())
      .setTimeout(30)
      .build();
    const envelopeXdr = tx.toEnvelope().toXDR("base64");
    const hash = createHash("sha256").update(envelopeXdr + this.txs.size).digest("hex");
    this.txs.set(hash, { hash, status: o.status ?? "SUCCESS", ledger: ++this.ledger, closedAt: new Date().toISOString(), envelopeXdr });
    return hash;
  }

  addTransfer(o: { asset: string; from: string; to: string; amount: bigint; inclusionFee?: number }): string {
    return this.addInvocation({
      contract: o.asset,
      fn: "transfer",
      args: [new Address(o.from).toScVal(), new Address(o.to).toScVal(), nativeToScVal(o.amount, { type: "i128" })],
      ...(o.inclusionFee !== undefined ? { inclusionFee: o.inclusionFee } : {}),
    });
  }
}
