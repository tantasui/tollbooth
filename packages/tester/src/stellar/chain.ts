import {
  Account,
  Address,
  Contract,
  FeeBumpTransaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

/**
 * Everything the tester reads from the chain goes through this interface, so tests can
 * replace it with a fixture-backed fake (the cloud build has no Stellar network access).
 */
export interface ChainReader {
  getTransaction(hash: string): Promise<ChainTx>;
  getFeeStats(): Promise<SorobanFeeStats>;
  getLatestLedger(): Promise<{ sequence: number }>;
  /** Read-only contract call via simulation. Throws if the simulation fails. */
  readContract(contractId: string, fn: string, args?: xdr.ScVal[]): Promise<unknown>;
}

/** Returns a reader for a network, or undefined when no RPC is configured/allowed. */
export type ChainFor = (network: import("@tollbooth/shared").Network | undefined) => ChainReader | undefined;

export interface ChainTx {
  hash: string;
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  ledger?: number;
  closedAt?: string;
  /** Base64 TransactionEnvelope XDR. */
  envelopeXdr?: string;
}

/** Soroban inclusion fee percentiles in stroops, from Stellar RPC getFeeStats. */
export interface SorobanFeeStats {
  min: number;
  p50: number;
  p90: number;
  max: number;
  latestLedger: number;
}

/**
 * The contract call itself failed (simulation error, missing function, missing contract).
 * Anything else thrown by readContract is a transport problem: the RPC could not be reached.
 */
export class ContractCallError extends Error {
  override name = "ContractCallError";
}

// All-zeros account; simulation does not need a real source (same trick as @stellar/mpp).
const SIM_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export class RpcChainReader implements ChainReader {
  private readonly server: rpc.Server;

  constructor(
    readonly url: string,
    private readonly passphrase: string,
  ) {
    this.server = new rpc.Server(url, { allowHttp: url.startsWith("http://") });
  }

  async getTransaction(hash: string): Promise<ChainTx> {
    const res = await this.server.getTransaction(hash);
    if (res.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return { hash, status: "NOT_FOUND" };
    return {
      hash,
      status: res.status === rpc.Api.GetTransactionStatus.SUCCESS ? "SUCCESS" : "FAILED",
      ledger: res.ledger,
      closedAt: new Date(Number(res.createdAt) * 1000).toISOString(),
      envelopeXdr: res.envelopeXdr.toXDR("base64"),
    };
  }

  async getFeeStats(): Promise<SorobanFeeStats> {
    const s = await this.server.getFeeStats();
    const f = s.sorobanInclusionFee;
    return {
      min: Number(f.min),
      p50: Number(f.p50),
      p90: Number(f.p90),
      max: Number(f.max),
      latestLedger: s.latestLedger,
    };
  }

  async getLatestLedger(): Promise<{ sequence: number }> {
    const l = await this.server.getLatestLedger();
    return { sequence: l.sequence };
  }

  async readContract(contractId: string, fn: string, args: xdr.ScVal[] = []): Promise<unknown> {
    const tx = new TransactionBuilder(new Account(SIM_SOURCE, "0"), {
      fee: "100",
      networkPassphrase: this.passphrase,
    })
      .addOperation(new Contract(contractId).call(fn, ...args))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
      const err = "error" in sim ? String(sim.error) : "no result";
      throw new ContractCallError(`simulate ${fn}() on ${contractId} failed: ${err}`);
    }
    return scValToNative(sim.result.retval);
  }
}

/** What a settled transfer-style transaction looks like once decoded. */
export interface DecodedInvocation {
  /** Envelope source account (the submitter / fee payer of the inner tx). */
  source: string;
  feeBump: boolean;
  /** Fee-bump payer, if any. */
  feeSource?: string;
  operationCount: number;
  /** Max fee bid in stroops (outer fee for fee-bump transactions). */
  feeBid: bigint;
  /** Soroban resource fee declared in sorobanData, stroops. */
  resourceFee: bigint;
  /** Inclusion fee bid per operation, stroops: (feeBid - resourceFee) / (ops [+1 for fee bump]). */
  inclusionFeePerOp: bigint;
  contract?: string;
  fn?: string;
  args: unknown[];
}

export function decodeEnvelope(envelopeXdr: string, passphrase: string): DecodedInvocation {
  const parsed = TransactionBuilder.fromXDR(envelopeXdr, passphrase);
  const feeBump = parsed instanceof FeeBumpTransaction;
  const inner = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed;
  const feeBid = BigInt(parsed.fee);
  const env = inner.toEnvelope();
  const ext = env.type === "envelopeTypeTx" ? env.value.tx.ext : undefined;
  const resourceFee = ext?.type === "sorobanData" ? BigInt(ext.value.resourceFee.toString()) : 0n;
  const ops = inner.operations.length;
  const slots = BigInt(ops + (feeBump ? 1 : 0));
  const result: DecodedInvocation = {
    source: inner.source,
    feeBump,
    ...(parsed instanceof FeeBumpTransaction ? { feeSource: parsed.feeSource } : {}),
    operationCount: ops,
    feeBid,
    resourceFee,
    inclusionFeePerOp: slots > 0n ? (feeBid - resourceFee) / slots : 0n,
    args: [],
  };
  const op = inner.operations[0];
  if (op?.type === "invokeHostFunction" && op.func.type === "hostFunctionTypeInvokeContract") {
    const ic = op.func.invokeContract;
    result.contract = Address.fromScAddress(ic.contractAddress).toString();
    result.fn = ic.functionName.toString();
    result.args = ic.args.map((a) => scValToNative(a));
  }
  return result;
}

export { nativeToScVal };
