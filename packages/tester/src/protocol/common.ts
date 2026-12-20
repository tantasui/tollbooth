import type { Network } from "@tollbooth/shared";
import { Address } from "stellar-sdk-17";
import { ContractCallError, type ChainReader } from "../stellar/chain.js";
import { NETWORKS, fromAtomic, isAccount, isContract, isMuxed } from "../stellar/networks.js";
import { Checks, errMsg } from "../checks.js";

export interface AssetFacts {
  decimals: number;
  symbol?: string;
  name?: string;
  /** true if decimals/symbol/name were read from the contract on-chain. */
  onChain: boolean;
}

/**
 * asset.strkey, asset.usdc, asset.sep41
 * The USDC rule: the right USDC contract for the network passes; the *other* network's
 * USDC contract fails (a classic misconfiguration); any other valid SEP-41 token warns,
 * since x402/MPP on Stellar allow any SEP-41 token but USDC is the documented default.
 */
export async function checkAsset(
  c: Checks,
  asset: unknown,
  network: Network | undefined,
  chain: ChainReader | undefined,
): Promise<AssetFacts> {
  const facts: AssetFacts = { decimals: 7, onChain: false };
  if (!isContract(asset)) {
    c.fail("asset.strkey", "Asset is a contract address", `asset ${JSON.stringify(asset)} is not a valid Soroban contract strkey (C...). Stellar x402/MPP use SEP-41 token contracts, not classic CODE:ISSUER assets.`);
    c.skip("asset.usdc", "Asset is the network's USDC", "Skipped: asset is not a contract address.");
    c.skip("asset.sep41", "Asset implements SEP-41", "Skipped: asset is not a contract address.");
    return facts;
  }
  c.pass("asset.strkey", "Asset is a contract address", `${asset} is a valid contract strkey.`);

  if (!network) {
    c.skip("asset.usdc", "Asset is the network's USDC", "Skipped: network unknown.");
  } else {
    const own = NETWORKS[network].usdcContract;
    const other = Object.values(NETWORKS).find((n) => n.id !== network && n.usdcContract === asset);
    if (asset === own) c.pass("asset.usdc", "Asset is the network's USDC", `USDC contract for ${network}.`);
    else if (other) c.fail("asset.usdc", "Asset is the network's USDC", `${asset} is the USDC contract for ${other.id}, but the challenge says ${network}. Payments will fail or go to the wrong token.`, { expected: own });
    else c.warn("asset.usdc", "Asset is the network's USDC", `${asset} is not USDC (${network} USDC is ${own}). Allowed — any SEP-41 token works — but agents default to USDC and may refuse other tokens.`, { expectedUsdc: own });
  }

  if (!chain) {
    c.skip("asset.sep41", "Asset implements SEP-41", "Skipped: no Stellar RPC available (offline or --no-rpc). Shape-only check done.");
    return facts;
  }
  try {
    const [decimals, symbol, name] = await Promise.all([
      chain.readContract(asset, "decimals"),
      chain.readContract(asset, "symbol"),
      chain.readContract(asset, "name"),
    ]);
    facts.decimals = Number(decimals);
    facts.symbol = String(symbol);
    facts.name = String(name);
    facts.onChain = true;
    c.pass("asset.sep41", "Asset implements SEP-41", `decimals()=${facts.decimals}, symbol()=${facts.symbol}, name()=${facts.name} read on-chain.`);
  } catch (e) {
    if (e instanceof ContractCallError)
      c.fail("asset.sep41", "Asset implements SEP-41", `Could not read decimals/symbol/name from ${asset}: ${errMsg(e)}`);
    else c.skip("asset.sep41", "Asset implements SEP-41", `Skipped: Stellar RPC unreachable (${errMsg(e)}). Use --rpc-url, or --no-rpc for shape-only checks.`);
  }
  return facts;
}

/** payto.valid — G account or C contract. Muxed (M) addresses are flagged. */
export function checkPayTo(c: Checks, id: string, payTo: unknown) {
  if (isAccount(payTo)) c.pass(id, "Recipient address is valid", `${payTo} is a valid account address.`);
  else if (isContract(payTo)) c.pass(id, "Recipient address is valid", `${payTo} is a contract address (C...).`);
  else if (isMuxed(payTo)) c.warn(id, "Recipient address is valid", `${payTo} is a muxed (M...) address; SEP-41 transfer recipients are G or C addresses, so payers may fail to build the transfer.`);
  else c.fail(id, "Recipient address is valid", `${JSON.stringify(payTo)} is not a valid Stellar address.`);
}

/** Error code the Stellar Asset Contract returns when an account has no trustline. */
const SAC_TRUSTLINE_MISSING = /Error\(Contract, #13\)/;

/**
 * payto.trustline — a G... recipient must hold a trustline for the asset, or the SAC
 * transfer fails at settlement with op_no_trust (Stellar agentic-payments skill, x402.md
 * "Trustline missing on the recipient"). Probed by simulating balance(payTo).
 */
export async function checkRecipientTrustline(c: Checks, asset: AssetFacts, assetId: unknown, payTo: unknown, chain: ChainReader | undefined) {
  const id = "payto.trustline";
  const title = "Recipient can receive the asset";
  if (!isAccount(payTo) || !isContract(assetId)) {
    c.skip(id, title, isContract(payTo) ? "Skipped: recipient is a contract; no trustline needed." : "Skipped: recipient or asset is not a valid address.");
    return;
  }
  if (!chain || !asset.onChain) {
    c.skip(id, title, "Skipped: asset contract was not read on-chain (offline, RPC unreachable or not SEP-41).");
    return;
  }
  try {
    await chain.readContract(assetId, "balance", [new Address(payTo).toScVal()]);
    c.pass(id, title, asset.symbol === "native" ? `${payTo} exists and can hold native XLM (no trustline needed).` : `${payTo} holds a ${asset.symbol ?? "token"} trustline (balance() answered).`);
  } catch (e) {
    if (e instanceof ContractCallError && SAC_TRUSTLINE_MISSING.test(e.message))
      c.fail(id, title, `${payTo} has no ${asset.symbol ?? "asset"} trustline (or does not exist). Every payment will fail at settlement with op_no_trust. Add a changeTrust for the asset to the recipient account.`);
    else if (e instanceof ContractCallError) c.warn(id, title, `balance(${payTo}) failed: ${errMsg(e)}`);
    else c.skip(id, title, `Skipped: Stellar RPC unreachable (${errMsg(e)}).`);
  }
}

/** price.sane — positive integer atomic amount; warns above 1 unit of the token. */
export function checkPrice(c: Checks, amount: unknown, decimals: number, symbol = "units"): bigint | undefined {
  if (typeof amount !== "string" || !/^\d+$/.test(amount)) {
    c.fail("price.sane", "Price is sane", `amount ${JSON.stringify(amount)} is not an integer string in atomic units.`);
    return undefined;
  }
  const v = BigInt(amount);
  const human = `${fromAtomic(v, decimals)} ${symbol}`;
  if (v === 0n) c.fail("price.sane", "Price is sane", "amount is 0.");
  else if (v > 10n ** BigInt(decimals)) c.warn("price.sane", "Price is sane", `${human} per request is high for a micropayment (> 1 ${symbol}). Check the amount is in atomic units (${decimals} decimals), not whole tokens.`, { atomic: amount });
  else c.pass("price.sane", "Price is sane", `${human} per request (${amount} atomic).`);
  return v;
}

export { errMsg };
