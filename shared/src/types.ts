/* eslint-disable */
// GENERATED FILE - do not edit by hand.
// Source: shared/schemas/*.schema.json. Regenerate with `pnpm gen:types`.

/**
 * Payment protocol the endpoint speaks.
 */
export type Protocol = "x402" | "mpp-charge" | "mpp-session";
/**
 * Stellar network as a CAIP-2 identifier.
 */
export type Network = "stellar:pubnet" | "stellar:testnet";
export type CheckStatus = "pass" | "warn" | "fail" | "skip";
/**
 * Stellar transaction hash: 64 lowercase hex characters.
 */
export type TxHash = string;
export type PaymentKind = "x402" | "mpp-charge" | "mpp-session-open" | "mpp-session-close";
/**
 * high: matched a verified facilitator or an unambiguous protocol marker. medium: structural match only. low: heuristic.
 */
export type Confidence = "high" | "medium" | "low";
/**
 * StrKey address: account (G...), contract (C...) or muxed account (M...). The pattern checks shape only, not the checksum.
 */
export type StellarAddress = string;
/**
 * facilitator: submits x402 settlements. relayer / channel-account: shared submit infrastructure that also carries non-x402 traffic. x402-payee: an x402 resource server's payTo. mpp-service: an MPP server's recipient.
 */
export type FacilitatorRole =
  "facilitator" | "relayer" | "channel-account" | "x402-payee" | "mpp-service";

export interface TollboothContract {
  checkReport?: CheckReport;
  classifiedPayment?: ClassifiedPayment;
  facilitatorRegistry?: FacilitatorRegistry;
}
/**
 * Result of testing one paid endpoint (x402 or MPP) end to end. Produced by packages/tester, rendered by apps/web/app/check. txHash is the settlement transaction, present only if the test paid and settled.
 */
export interface CheckReport {
  /**
   * The endpoint that was tested.
   */
  url: string;
  protocol: Protocol;
  network: Network;
  /**
   * When the check started (RFC 3339, UTC).
   */
  checkedAt: string;
  checks: Check[];
  timings: Timings;
  txHash?: TxHash;
  /**
   * Overall score, 0 (broken) to 100 (every check passed).
   */
  score: number;
}
export interface Check {
  /**
   * Stable identifier, dot-separated lowercase, e.g. "challenge.status-402".
   */
  id: string;
  title: string;
  status: CheckStatus;
  /**
   * Human-readable explanation of the result.
   */
  detail: string;
  /**
   * Raw material backing the result (headers, decoded payloads, Horizon/RPC responses). Free-form.
   */
  evidence?: {
    [k: string]: unknown;
  };
}
/**
 * Wall-clock durations in milliseconds.
 */
export interface Timings {
  challengeMs: number;
  verifyMs?: number;
  settleMs?: number;
  totalMs: number;
}
/**
 * One on-chain Stellar transaction classified as an x402 or MPP payment. Produced by crates/classifier, rendered by apps/web/app/explorer. payer: account or contract the funds came from. payee: account or contract the funds went to. submitter: source account of the transaction envelope (the fee payer; often a facilitator or relayer).
 */
export interface ClassifiedPayment {
  txHash: TxHash;
  /**
   * Ledger sequence the transaction closed in.
   */
  ledger: number;
  /**
   * Ledger close time (RFC 3339, UTC).
   */
  closedAt: string;
  network: Network;
  kind: PaymentKind;
  confidence: Confidence;
  payer: StellarAddress;
  payee: StellarAddress;
  submitter: StellarAddress;
  /**
   * "native" for XLM, "CODE:ISSUER" for a classic asset, or a contract address (C...) for a Soroban token.
   */
  asset: string;
  /**
   * Amount in the asset's smallest unit (stroops for 7-decimal assets), as a decimal integer string to avoid float loss.
   */
  amount: string;
  /**
   * id of the matching entry in shared/facilitators.json, if any.
   */
  facilitator?: string;
  /**
   * Why the classifier chose this kind and confidence, one fact per string.
   *
   * @minItems 1
   */
  reasons: [string, ...string[]];
}
/**
 * Known facilitator, relayer and channel-account addresses per network, plus known paid-API payees (x402 payTo, MPP recipient). Every entry must cite a source a reviewer can open.
 */
export interface FacilitatorRegistry {
  $schema?: string;
  version: 1;
  networks: {
    "stellar:pubnet": FacilitatorEntry[];
    "stellar:testnet": FacilitatorEntry[];
  };
}
export interface FacilitatorEntry {
  /**
   * Unique, stable slug referenced by ClassifiedPayment.facilitator.
   */
  id: string;
  /**
   * Operator or product name.
   */
  name: string;
  role: FacilitatorRole;
  address: StellarAddress;
  /**
   * Public URL where the address is published (operator docs, repo, announcement).
   */
  source: string;
  /**
   * true only if a maintainer confirmed the address at the source URL; false if it is plausible but unconfirmed.
   */
  verified: boolean;
  /**
   * Date the entry was added (YYYY-MM-DD).
   */
  addedAt: string;
  notes?: string;
}
