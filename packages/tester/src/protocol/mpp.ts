import { Challenge } from "mppx";
import { charge as chargeMethod } from "@stellar/mpp/charge";
import { channel as channelMethod } from "@stellar/mpp/channel";
import type { Network } from "@tollbooth/shared";
import { ContractCallError, type ChainFor } from "../stellar/chain.js";
import { isContract, parseNetwork } from "../stellar/networks.js";
import { Checks, errMsg } from "../checks.js";
import { checkAsset, checkPayTo, checkPrice, type AssetFacts } from "./common.js";

type AnyChallenge = Challenge.Challenge;

export interface MppAnalysis {
  challenge?: AnyChallenge;
  intent?: "charge" | "channel";
  network?: Network;
  asset?: AssetFacts;
  /** charge: currency contract; channel: the channel's token (read on-chain). */
  assetId?: string;
  recipient?: string;
  amount?: bigint;
}

type SafeParse = (v: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } };

/**
 * Spec: HTTP Payment Authentication (WWW-Authenticate: Payment ...) as implemented by mppx,
 * the `stellar` method's `charge` intent (draft-stellar-charge-00) and the @stellar/mpp
 * `channel` intent (what Stellar's docs call the "session" intent).
 */
export async function analyzeMpp(
  c: Checks,
  headers: Headers,
  ctx: { preferNetwork?: Network; chainFor?: ChainFor; preferIntent?: "charge" | "channel" },
): Promise<MppAnalysis> {
  const out: MppAnalysis = {};
  let all: AnyChallenge[];
  try {
    all = Challenge.fromHeadersList(headers);
    c.pass("mpp.header.parse", "WWW-Authenticate: Payment parses", `${all.length} challenge(s) parsed (mppx).`);
  } catch (e) {
    c.fail("mpp.header.parse", "WWW-Authenticate: Payment parses", `mppx could not parse the challenge: ${errMsg(e)}`, {
      header: headers.get("www-authenticate")?.slice(0, 300),
    });
    return out;
  }

  const stellar = all.filter((ch) => ch.method === "stellar");
  if (stellar.length === 0) {
    c.fail("mpp.method", "A challenge uses the stellar method", `Methods offered: ${all.map((ch) => ch.method).join(", ") || "none"}.`);
    return out;
  }
  const ch =
    stellar.find((x) => x.intent === ctx.preferIntent) ??
    stellar.find((x) => parseNetwork((x.request as { methodDetails?: { network?: string } }).methodDetails?.network) === ctx.preferNetwork) ??
    stellar[0]!;
  out.challenge = ch;
  c.pass("mpp.method", "A challenge uses the stellar method", `method="stellar", intent="${ch.intent}", realm="${ch.realm}".`);

  // challenge id/realm presence is enforced by mppx's schema; expires is optional there.
  if (!ch.expires) c.warn("mpp.expires", "Challenge has a sane expiry", "No expires parameter: a captured challenge can be answered at any time later.");
  else {
    const ms = Date.parse(ch.expires) - Date.now();
    if (Number.isNaN(ms)) c.fail("mpp.expires", "Challenge has a sane expiry", `expires ${JSON.stringify(ch.expires)} is not a date.`);
    else if (ms <= 0) c.fail("mpp.expires", "Challenge has a sane expiry", `Challenge already expired at ${ch.expires}.`);
    else if (ms < 10_000) c.warn("mpp.expires", "Challenge has a sane expiry", `Expires in ${Math.round(ms / 1000)}s; too short to simulate, sign and send.`);
    else if (ms > 3_600_000) c.warn("mpp.expires", "Challenge has a sane expiry", `Expires in ${Math.round(ms / 60000)} min; long-lived challenges widen the replay window.`);
    else c.pass("mpp.expires", "Challenge has a sane expiry", `Expires in ${Math.round(ms / 1000)}s (${ch.expires}).`);
  }

  if (ch.intent !== "charge" && ch.intent !== "channel") {
    c.fail("mpp.intent", "Intent is supported", `intent "${ch.intent}" is not charge or channel (session).`);
    return out;
  }
  out.intent = ch.intent;
  c.pass("mpp.intent", "Intent is supported", ch.intent === "charge" ? "charge (one-time transfer)." : "channel (session over a one-way payment channel).");

  const schema = (ch.intent === "charge" ? chargeMethod : channelMethod).schema.request as unknown as { safeParse: SafeParse };
  const parsed = schema.safeParse(ch.request);
  if (parsed.success) c.pass("mpp.schema", "Request has the required fields", `request matches the @stellar/mpp ${ch.intent} schema.`);
  else
    c.fail("mpp.schema", "Request has the required fields", (parsed.error?.issues ?? []).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; "), { request: ch.request });

  const req = ch.request as Record<string, unknown> & { methodDetails?: Record<string, unknown> };
  const netRaw = req.methodDetails?.network;
  const network = parseNetwork(typeof netRaw === "string" ? netRaw : undefined);
  if (network && netRaw === network) {
    out.network = network;
    c.pass("network.id", "Network id is valid", `${network}.`);
  } else if (network) {
    out.network = network;
    c.warn("network.id", "Network id is valid", `methodDetails.network is "${String(netRaw)}"; the spec form is "${network}".`);
  } else if (netRaw === undefined) {
    c.warn("network.id", "Network id is valid", "methodDetails.network is missing; clients have to guess the network (the @stellar/mpp server default is stellar:testnet).");
    out.network = ctx.preferNetwork;
  } else c.fail("network.id", "Network id is valid", `methodDetails.network ${JSON.stringify(netRaw)} is not stellar:pubnet or stellar:testnet.`);

  const chain = ctx.chainFor?.(out.network);
  if (ch.intent === "charge") {
    out.assetId = typeof req.currency === "string" ? req.currency : undefined;
    out.asset = await checkAsset(c, req.currency, out.network, chain);
    out.recipient = typeof req.recipient === "string" ? req.recipient : undefined;
    checkPayTo(c, "payto.valid", req.recipient);
    out.amount = checkPrice(c, req.amount, out.asset.decimals, out.asset.symbol ?? "USDC");
    const fp = req.methodDetails?.feePayer;
    c.pass("mpp.fee-payer", "Fee sponsorship is declared", fp === true ? "Server sponsors fees (methodDetails.feePayer: true); pull mode only." : "Client pays network fees (no feePayer).");
  } else {
    // channel: the channel contract fixes token, funder and recipient on-chain.
    const chan = req.channel;
    if (!isContract(chan)) c.fail("mpp.channel", "Channel is a contract address", `channel ${JSON.stringify(chan)} is not a contract strkey.`);
    else c.pass("mpp.channel", "Channel is a contract address", String(chan));
    if (chain && isContract(chan)) {
      try {
        const [token, to] = await Promise.all([chain.readContract(chan, "token"), chain.readContract(chan, "to")]);
        out.assetId = String(token);
        out.recipient = String(to);
        c.pass("mpp.channel.state", "Channel contract answers", `token=${String(token)}, to=${String(to)}.`);
      } catch (e) {
        if (e instanceof ContractCallError)
          c.fail("mpp.channel.state", "Channel contract answers", `Could not read token()/to() from the channel: ${errMsg(e)}`);
        else c.skip("mpp.channel.state", "Channel contract answers", `Skipped: Stellar RPC unreachable (${errMsg(e)}).`);
      }
    } else c.skip("mpp.channel.state", "Channel contract answers", "Skipped: no Stellar RPC available.");
    out.asset = out.assetId
      ? await checkAsset(c, out.assetId, out.network, chain)
      : { decimals: 7, onChain: false };
    if (out.recipient) checkPayTo(c, "payto.valid", out.recipient);
    else c.skip("payto.valid", "Recipient address is valid", "Skipped: recipient is fixed in the channel contract and could not be read.");
    out.amount = checkPrice(c, req.amount, out.asset.decimals, out.asset.symbol ?? "USDC");
  }
  return out;
}
