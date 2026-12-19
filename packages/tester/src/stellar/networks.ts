import { StrKey } from "@stellar/stellar-sdk";
import {
  STELLAR_PUBNET_CAIP2,
  STELLAR_TESTNET_CAIP2,
  USDC_PUBNET_ADDRESS,
  USDC_TESTNET_ADDRESS,
  getNetworkPassphrase,
} from "@x402/stellar";
import type { Network } from "@tollbooth/shared";

/**
 * Per-network facts. Sources (see docs/sources.md):
 * - USDC contract ids: `@x402/stellar` constants, cross-checked against the tables on
 *   developers.stellar.org/docs/build/agentic-payments/x402 ("Supported Assets").
 * - USDC issuers: same docs page.
 * - Default testnet RPC: `@x402/stellar` DEFAULT_TESTNET_RPC_URL. Mainnet has no public
 *   default; the @x402/stellar README says "Mainnet requires custom RPC URL".
 * - Friendbot: Stellar Lab / Stellar docs (testnet only).
 *
 * Note: `@stellar/mpp` 0.7.1 exports USDC_SAC_MAINNET with a truncated id (54 chars,
 * not a valid contract strkey). Do not use it.
 */
export interface NetworkInfo {
  id: Network;
  passphrase: string;
  usdcContract: string;
  usdcIssuer: string;
  defaultRpcUrl?: string;
  friendbotUrl?: string;
}

export const NETWORKS: Record<Network, NetworkInfo> = {
  "stellar:testnet": {
    id: STELLAR_TESTNET_CAIP2,
    passphrase: getNetworkPassphrase(STELLAR_TESTNET_CAIP2),
    usdcContract: USDC_TESTNET_ADDRESS,
    usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    defaultRpcUrl: "https://soroban-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org",
  },
  "stellar:pubnet": {
    id: STELLAR_PUBNET_CAIP2,
    passphrase: getNetworkPassphrase(STELLAR_PUBNET_CAIP2),
    usdcContract: USDC_PUBNET_ADDRESS,
    usdcIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  },
};

/** Accepts CAIP-2 ids and the short names the MPP SDK and users type. */
export function parseNetwork(value: string | undefined): Network | undefined {
  switch (value) {
    case "stellar:testnet":
    case "testnet":
      return "stellar:testnet";
    case "stellar:pubnet":
    case "pubnet":
    case "mainnet":
    case "public":
      return "stellar:pubnet";
    default:
      return undefined;
  }
}

export const isAccount = (s: unknown): s is string =>
  typeof s === "string" && StrKey.isValidEd25519PublicKey(s);
export const isContract = (s: unknown): s is string =>
  typeof s === "string" && StrKey.isValidContract(s);
export const isMuxed = (s: unknown): s is string =>
  typeof s === "string" && StrKey.isValidMed25519PublicKey(s);

/** Stellar's protocol minimum inclusion fee per operation, in stroops. */
export const MIN_INCLUSION_FEE = 100;

/** Atomic units <-> decimal strings, without floats. */
export function toAtomic(decimal: string, decimals: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(decimal.trim());
  if (!m) throw new Error(`not a decimal amount: ${decimal}`);
  const frac = (m[2] ?? "").padEnd(decimals, "0");
  if (frac.length > decimals) throw new Error(`${decimal} has more than ${decimals} decimals`);
  return BigInt(m[1]! + frac);
}

export function fromAtomic(atomic: bigint | string, decimals: number): string {
  const v = BigInt(atomic);
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(decimals + 1, "0");
  const int = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return `${neg ? "-" : ""}${int}${frac ? `.${frac}` : ""}`;
}
