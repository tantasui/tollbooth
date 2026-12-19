import type { Network } from "@tollbooth/shared";
import { decodeEnvelope, type ChainReader, type ChainTx, type DecodedInvocation } from "../stellar/chain.js";
import { MIN_INCLUSION_FEE, NETWORKS } from "../stellar/networks.js";
import { Checks, errMsg } from "../checks.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls getTransaction until the tx is found or the deadline passes. */
export async function waitForTx(chain: ChainReader, hash: string, timeoutMs = 30_000, pollMs = 1_000): Promise<ChainTx> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const tx = await chain.getTransaction(hash);
    if (tx.status !== "NOT_FOUND" || Date.now() >= deadline) return tx;
    await sleep(pollMs);
  }
}

export interface ExpectedTransfer {
  hash: string;
  network: Network;
  /** SEP-41 token contract. */
  asset: string;
  from?: string;
  to: string;
  amount: bigint;
}

/**
 * onchain.tx-success, onchain.transfer, onchain.fee
 * Reads the settled transaction from Stellar RPC and checks it is the transfer the
 * challenge asked for. Returns the decoded invocation when found.
 */
export async function verifyTransferOnChain(
  c: Checks,
  chain: ChainReader | undefined,
  exp: ExpectedTransfer,
  opts: { waitMs?: number; pollMs?: number } = {},
): Promise<DecodedInvocation | undefined> {
  if (!chain) {
    for (const [id, t] of [
      ["onchain.tx-success", "Transaction succeeded on-chain"],
      ["onchain.transfer", "Transfer matches the challenge"],
      ["onchain.fee", "Inclusion fee is above the minimum"],
    ] as const)
      c.skip(id, t, "Skipped: no Stellar RPC available.");
    return undefined;
  }
  let tx: ChainTx;
  try {
    tx = await waitForTx(chain, exp.hash, opts.waitMs, opts.pollMs);
  } catch (e) {
    c.fail("onchain.tx-success", "Transaction succeeded on-chain", `getTransaction(${exp.hash}) failed: ${errMsg(e)}`);
    return undefined;
  }
  if (tx.status !== "SUCCESS" || !tx.envelopeXdr) {
    c.fail("onchain.tx-success", "Transaction succeeded on-chain", tx.status === "NOT_FOUND" ? `${exp.hash} not found on ${exp.network} within ${Math.round((opts.waitMs ?? 30_000) / 1000)}s.` : `${exp.hash} is ${tx.status} on-chain.`);
    c.skip("onchain.transfer", "Transfer matches the challenge", "Skipped: no successful transaction.");
    c.skip("onchain.fee", "Inclusion fee is above the minimum", "Skipped: no successful transaction.");
    return undefined;
  }
  c.pass("onchain.tx-success", "Transaction succeeded on-chain", `${exp.hash} SUCCESS in ledger ${tx.ledger}.`, { ledger: tx.ledger, closedAt: tx.closedAt });

  let d: DecodedInvocation;
  try {
    d = decodeEnvelope(tx.envelopeXdr, NETWORKS[exp.network].passphrase);
  } catch (e) {
    c.fail("onchain.transfer", "Transfer matches the challenge", `Could not decode the envelope: ${errMsg(e)}`);
    return undefined;
  }
  const [from, to, amount] = d.args as [unknown, unknown, unknown];
  const problems: string[] = [];
  if (d.fn !== "transfer") problems.push(`calls ${d.fn ?? "no contract function"}, not transfer`);
  if (d.contract !== exp.asset) problems.push(`token contract is ${d.contract}, expected ${exp.asset}`);
  if (to !== exp.to) problems.push(`recipient is ${String(to)}, expected payTo ${exp.to}`);
  if (typeof amount !== "bigint" || amount !== exp.amount) problems.push(`amount is ${String(amount)}, expected ${exp.amount}`);
  if (exp.from && from !== exp.from) problems.push(`payer is ${String(from)}, expected ${exp.from}`);
  const ev = { contract: d.contract, fn: d.fn, from: String(from), to: String(to), amount: String(amount), submitter: d.source };
  if (problems.length) c.fail("onchain.transfer", "Transfer matches the challenge", problems.join("; ") + ".", ev);
  else c.pass("onchain.transfer", "Transfer matches the challenge", `transfer(${String(from)} → ${String(to)}, ${String(amount)}) on ${d.contract}.`, ev);

  await checkInclusionFee(c, chain, d);
  return d;
}

/**
 * onchain.fee — The inclusion fee bid is what competes for ledger space. A bid at the
 * 100-stroop protocol minimum is a known cause of settlement timeouts on mainnet when
 * Soroban surge pricing kicks in; we WARN on it and when the bid is under the current p50.
 */
export async function checkInclusionFee(c: Checks, chain: ChainReader, d: DecodedInvocation, id = "onchain.fee") {
  const bid = d.inclusionFeePerOp;
  const ev: Record<string, unknown> = {
    feeBid: String(d.feeBid),
    resourceFee: String(d.resourceFee),
    inclusionFeePerOp: String(bid),
    feeBump: d.feeBump,
  };
  let stats;
  try {
    stats = await chain.getFeeStats();
    ev.sorobanInclusionFee = stats;
  } catch (e) {
    ev.feeStatsError = errMsg(e);
  }
  const title = "Inclusion fee is above the minimum";
  if (bid <= BigInt(MIN_INCLUSION_FEE))
    c.warn(id, title, `Inclusion fee bid is ${bid} stroops, the ${MIN_INCLUSION_FEE}-stroop minimum. Under surge pricing such transactions wait or time out (a known cause of mainnet settlement timeouts).${stats ? ` Current Soroban inclusion fee p50=${stats.p50}, p90=${stats.p90}.` : ""}${stats && stats.p90 <= MIN_INCLUSION_FEE ? " The network is quiet right now (typical on testnet), so this passes today; size the bid from getFeeStats before mainnet." : ""}`, ev);
  else if (stats && bid < BigInt(stats.p50))
    c.warn(id, title, `Inclusion fee bid ${bid} stroops is below the current Soroban p50 (${stats.p50}).`, ev);
  else c.pass(id, title, `Inclusion fee bid ${bid} stroops${stats ? ` (current p50=${stats.p50}, p90=${stats.p90})` : ""}.`, ev);
}
