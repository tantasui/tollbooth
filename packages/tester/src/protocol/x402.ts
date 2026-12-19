import { decodePaymentRequiredHeader } from "@x402/core/http";
import { PaymentRequiredV2Schema } from "@x402/core/schemas";
import { HTTPFacilitatorClient } from "@x402/core/server";
import type { PaymentRequired, PaymentRequirements } from "@x402/core/types";
import type { Network } from "@tollbooth/shared";
import type { ChainFor } from "../stellar/chain.js";
import { parseNetwork } from "../stellar/networks.js";
import { Checks, errMsg, timed } from "../checks.js";
import { checkAsset, checkPayTo, checkRecipientTrustline, checkPrice, type AssetFacts } from "./common.js";

export interface X402Analysis {
  paymentRequired?: PaymentRequired;
  /** The Stellar option chosen from accepts[]. */
  requirements?: PaymentRequirements;
  network?: Network;
  asset?: AssetFacts;
}

export interface FacilitatorOptions {
  url?: string;
  /** Sent as `Authorization: Bearer <key>` (OpenZeppelin Channels needs one). */
  apiKey?: string;
}

/** Spec: x402 v2 transports (specs/transports-v2/http.md) and scheme_exact_stellar.md. */
export async function analyzeX402(
  c: Checks,
  headerValue: string,
  ctx: { url: string; preferNetwork?: Network; chainFor?: ChainFor; facilitator?: FacilitatorOptions },
): Promise<X402Analysis> {
  const out: X402Analysis = {};

  // x402.header.decode — base64 JSON object, via the official decoder.
  let decoded: unknown;
  try {
    decoded = decodePaymentRequiredHeader(headerValue);
    c.pass("x402.header.decode", "PAYMENT-REQUIRED header decodes", "Header is base64-encoded JSON.");
  } catch (e) {
    c.fail("x402.header.decode", "PAYMENT-REQUIRED header decodes", `Could not decode as base64 JSON: ${errMsg(e)}`, { header: headerValue.slice(0, 200) });
    return out;
  }
  const pr = decoded as Partial<PaymentRequired> & Record<string, unknown>;

  // x402.version
  if (pr.x402Version === 2) c.pass("x402.version", "x402Version is 2", "x402Version: 2.");
  else c.fail("x402.version", "x402Version is 2", `x402Version is ${JSON.stringify(pr.x402Version)}; the Stellar exact scheme is defined for v2 only.`);

  // x402.schema — required fields, via the official zod schema.
  const parsed = PaymentRequiredV2Schema.safeParse(decoded);
  if (parsed.success) c.pass("x402.schema", "Required fields present", "PaymentRequired matches the x402 v2 schema (@x402/core).");
  else
    c.fail("x402.schema", "Required fields present", parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; "), { decoded });

  // x402.resource
  const resUrl = (pr.resource as { url?: unknown } | undefined)?.url;
  if (typeof resUrl !== "string") c.fail("x402.resource", "resource.url names the endpoint", "resource.url is missing.");
  else {
    let same = false;
    try {
      const a = new URL(resUrl);
      const b = new URL(ctx.url);
      same = a.host === b.host && a.pathname === b.pathname;
    } catch {
      /* fall through */
    }
    if (same) c.pass("x402.resource", "resource.url names the endpoint", resUrl);
    else c.warn("x402.resource", "resource.url names the endpoint", `resource.url is ${resUrl} but the request went to ${ctx.url}. Usually a proxy/ingress rewrite; clients may show the wrong resource.`);
  }

  // accepts[] -> pick a Stellar option.
  const accepts = Array.isArray(pr.accepts) ? (pr.accepts as PaymentRequirements[]) : [];
  const stellar = accepts.filter((a) => typeof a?.network === "string" && a.network.startsWith("stellar:"));
  if (accepts.length === 0) {
    c.fail("x402.accepts", "accepts[] offers a Stellar option", "accepts[] is empty or missing.");
    return out;
  }
  if (stellar.length === 0) {
    c.fail("x402.accepts", "accepts[] offers a Stellar option", `None of the ${accepts.length} options is on a stellar:* network.`, { networks: accepts.map((a) => a?.network) });
    return out;
  }
  const req = stellar.find((a) => a.network === ctx.preferNetwork) ?? stellar[0]!;
  out.requirements = req;
  out.paymentRequired = pr as PaymentRequired;
  c.pass("x402.accepts", "accepts[] offers a Stellar option", `${stellar.length} of ${accepts.length} options on Stellar; checking ${req.scheme} on ${req.network}.`);

  // scheme
  if (req.scheme === "exact") c.pass("x402.scheme", "Scheme is supported", "scheme: exact (the only scheme defined for Stellar).");
  else c.fail("x402.scheme", "Scheme is supported", `scheme ${JSON.stringify(req.scheme)} is not defined for Stellar; only "exact" is.`);

  // network
  const network = parseNetwork(req.network);
  if (network && network === req.network) {
    out.network = network;
    c.pass("network.id", "Network id is valid", `${network} (CAIP-2).`);
  } else c.fail("network.id", "Network id is valid", `network ${JSON.stringify(req.network)} is not stellar:pubnet or stellar:testnet.`);

  out.asset = await checkAsset(c, req.asset, out.network, ctx.chainFor?.(out.network));
  checkPayTo(c, "payto.valid", req.payTo);
  await checkRecipientTrustline(c, out.asset, req.asset, req.payTo, ctx.chainFor?.(out.network));
  checkPrice(c, req.amount, out.asset.decimals, out.asset.symbol ?? "USDC");

  // timeout.sane — maxTimeoutSeconds drives the auth-entry expiration ledger.
  const t = req.maxTimeoutSeconds;
  if (typeof t !== "number" || !Number.isInteger(t) || t <= 0)
    c.fail("timeout.sane", "Timeout is sane", `maxTimeoutSeconds ${JSON.stringify(t)} must be a positive integer.`);
  else if (t < 10) c.warn("timeout.sane", "Timeout is sane", `maxTimeoutSeconds ${t}s is about ${Math.ceil(t / 5)} ledger(s); payments will often expire before settlement.`);
  else if (t > 600) c.warn("timeout.sane", "Timeout is sane", `maxTimeoutSeconds ${t}s keeps signed authorizations valid for a long time; a leaked payload stays spendable that long.`);
  else c.pass("timeout.sane", "Timeout is sane", `${t}s (≈${Math.ceil(t / 5)} ledgers).`);

  // fees sponsored — spec: extra.areFeesSponsored is "currently always true".
  const sponsored = (req.extra as Record<string, unknown> | undefined)?.areFeesSponsored;
  if (sponsored === true) c.pass("x402.fees-sponsored", "Fees are sponsored", "extra.areFeesSponsored: true.");
  else c.warn("x402.fees-sponsored", "Fees are sponsored", `extra.areFeesSponsored is ${JSON.stringify(sponsored)}; the Stellar exact scheme currently requires sponsored fees, so clients may refuse.`);

  await checkFacilitatorSupported(c, req, ctx.facilitator);
  return out;
}

/** facilitator.supported — GET {facilitator}/supported lists this x402Version/scheme/network. */
export async function checkFacilitatorSupported(c: Checks, req: PaymentRequirements, f: FacilitatorOptions | undefined) {
  const id = "facilitator.supported";
  const title = "Facilitator supports this network and scheme";
  if (!f?.url) {
    c.skip(id, title, "Skipped: the 402 response does not name its facilitator. Pass --facilitator <url> (e.g. https://www.x402.org/facilitator or https://channels.openzeppelin.com/x402/testnet).");
    return;
  }
  const headers: Record<string, string> = f.apiKey ? { Authorization: `Bearer ${f.apiKey}` } : {};
  const client = new HTTPFacilitatorClient({
    url: f.url,
    createAuthHeaders: async () => ({ verify: headers, settle: headers, supported: headers }),
  });
  try {
    const { value: supported, ms } = await timed(() => client.getSupported());
    const kind = supported.kinds.find((k) => k.x402Version === 2 && k.scheme === req.scheme && k.network === req.network);
    if (kind) c.pass(id, title, `${f.url}/supported lists x402 v2 ${req.scheme} on ${req.network} (${ms} ms).`, { kind });
    else
      c.fail(id, title, `${f.url}/supported does not list x402 v2 ${req.scheme} on ${req.network}.`, {
        kinds: supported.kinds.map((k) => `${k.x402Version}/${k.scheme}/${k.network}`),
      });
  } catch (e) {
    c.fail(id, title, `GET ${f.url}/supported failed: ${errMsg(e)}${f.apiKey ? "" : " (some facilitators need an API key: --facilitator-key)"}`);
  }
}
