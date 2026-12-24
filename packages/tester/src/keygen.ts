import { Asset, Horizon, Keypair, Networks, Operation, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { NETWORKS } from "./stellar/networks.js";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const FAUCET = "https://faucet.circle.com";
/** Most test XLM we spend per test USDC. Friendbot gives 10 000 XLM; offers sit near 0.5–10. */
export const MAX_XLM_PER_USDC = 20;
/** Upper bound for --usdc, so one run cannot sweep the testnet order book. */
export const MAX_USDC = 100;

export interface KeygenResult {
  publicKey: string;
  secret: string;
  steps: { step: string; ok: boolean; detail: string }[];
}

/** The testnet calls keygen makes. Tests replace it with a fake; see test/keygen.test.ts. */
export interface KeygenChain {
  friendbot(address: string): Promise<{ ok: boolean; status: number; text: string }>;
  /** Balances by "native" or "CODE:ISSUER", as decimal strings. Throws if the account is missing. */
  balances(address: string): Promise<Record<string, string>>;
  /** Adds a USDC trustline; returns the tx hash. */
  trustUsdc(kp: Keypair): Promise<string>;
  /** Path payment to self: receive exactly `usdc`, spend at most `maxXlm`. Returns the tx hash. */
  buyUsdc(kp: Keypair, usdc: string, maxXlm: string): Promise<string>;
}

export class HorizonKeygenChain implements KeygenChain {
  private server = new Horizon.Server(HORIZON_TESTNET);
  private usdc = new Asset("USDC", NETWORKS["stellar:testnet"].usdcIssuer);
  constructor(private f: typeof fetch = fetch) {}

  async friendbot(address: string) {
    const url = `${NETWORKS["stellar:testnet"].friendbotUrl}?addr=${encodeURIComponent(address)}`;
    const r = await this.f(url);
    return { ok: r.ok, status: r.status, text: await r.text() };
  }

  async balances(address: string) {
    const acct = await this.server.loadAccount(address);
    const out: Record<string, string> = {};
    for (const b of acct.balances) {
      if (b.asset_type === "native") out.native = b.balance;
      else if ("asset_code" in b && "asset_issuer" in b) out[`${b.asset_code}:${b.asset_issuer}`] = b.balance;
    }
    return out;
  }

  trustUsdc(kp: Keypair) {
    return this.submit(kp, Operation.changeTrust({ asset: this.usdc }));
  }

  buyUsdc(kp: Keypair, usdc: string, maxXlm: string) {
    return this.submit(
      kp,
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: maxXlm,
        destination: kp.publicKey(),
        destAsset: this.usdc,
        destAmount: usdc,
        path: [],
      }),
    );
  }

  /** Builds, signs (Stellar SDK) and submits one operation. Fee: Horizon fee_charged p90, capped. */
  private async submit(kp: Keypair, op: xdr.Operation) {
    const account = await this.server.loadAccount(kp.publicKey());
    const { fee_charged } = await this.server.feeStats();
    const fee = String(Math.min(Number(fee_charged.p90), 100_000));
    const tx = new TransactionBuilder(account, { fee, networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(30).build();
    tx.sign(kp);
    try {
      return (await this.server.submitTransaction(tx)).hash;
    } catch (e) {
      // Horizon puts the reason (e.g. op_too_few_offers) in the response body, not the message.
      const codes = (e as { response?: { data?: { extras?: { result_codes?: unknown } } } }).response?.data?.extras?.result_codes;
      throw new Error(codes ? `${(e as Error).message} ${JSON.stringify(codes)}` : (e as Error).message);
    }
  }
}

/** Parses --usdc: a decimal with at most 7 places, 0 ≤ x ≤ MAX_USDC. */
export function parseUsdcAmount(s: string): string {
  if (!/^\d+(\.\d{1,7})?$/.test(s) || Number(s) > MAX_USDC) throw new Error(`--usdc must be a number from 0 to ${MAX_USDC} with at most 7 decimals, got ${s}`);
  return s;
}

const fmt = (n: number) => n.toFixed(7).replace(/\.?0+$/, "");

/**
 * `tollbooth keygen [--fund] [--usdc <amount>]`: testnet only.
 * Funding follows the Stellar x402 quickstart: Friendbot for XLM, then a USDC trustline. Then it
 * buys `usdc` test USDC (default 1) on the testnet DEX with test XLM, so no captcha faucet is
 * needed. If the order book can't fill it, it prints Circle's faucet link instead.
 * Every transaction is built and signed with the Stellar SDK.
 */
export async function keygen(
  o: { fund?: boolean; secret?: string; usdc?: string; chain?: KeygenChain; fetch?: typeof fetch } = {},
): Promise<KeygenResult> {
  const kp = o.secret ? Keypair.fromSecret(o.secret) : Keypair.random();
  const res: KeygenResult = { publicKey: kp.publicKey(), secret: kp.secret(), steps: [] };
  if (!o.fund) return res;
  const chain = o.chain ?? new HorizonKeygenChain(o.fetch);
  const usdcKey = `USDC:${NETWORKS["stellar:testnet"].usdcIssuer}`;
  const faucet = `${FAUCET} (select Stellar Testnet, paste ${kp.publicKey()})`;

  const fb = await chain.friendbot(kp.publicKey());
  // Friendbot's wording for an existing account has changed over time ("createAccountAlreadyExist",
  // now "account already funded to starting balance"), so ask Horizon instead of matching text.
  // This lets a rerun finish a setup that stopped part way, e.g. on a network error.
  const already = !fb.ok && (await chain.balances(kp.publicKey()).then(() => true, () => false));
  res.steps.push({ step: "friendbot", ok: fb.ok || already, detail: fb.ok ? "Funded with testnet XLM." : already ? "Account already exists." : `Friendbot HTTP ${fb.status}: ${fb.text.slice(0, 200)}` });
  if (!fb.ok && !already) return res;

  let have: Record<string, string>;
  try {
    have = await chain.balances(kp.publicKey());
    if (usdcKey in have) res.steps.push({ step: "trustline", ok: true, detail: "USDC trustline already present." });
    else {
      const hash = await chain.trustUsdc(kp);
      res.steps.push({ step: "trustline", ok: true, detail: `USDC trustline created (tx ${hash}).` });
    }
  } catch (e) {
    res.steps.push({ step: "trustline", ok: false, detail: `Trustline failed: ${(e as Error).message}` });
    return res;
  }

  const want = Number(o.usdc ?? "1");
  if (want === 0) {
    res.steps.push({ step: "usdc", ok: true, detail: `Skipped (--usdc 0). Get testnet USDC at ${faucet}.` });
    return res;
  }
  const held = Number(have[usdcKey] ?? "0");
  if (held >= want) {
    res.steps.push({ step: "usdc", ok: true, detail: `Already holds ${fmt(held)} USDC.` });
    return res;
  }
  const buy = fmt(want - held);
  const maxXlm = fmt(Number(buy) * MAX_XLM_PER_USDC);
  try {
    const hash = await chain.buyUsdc(kp, buy, maxXlm);
    const after = await chain.balances(kp.publicKey()).catch(() => undefined);
    const spent = after && have.native !== undefined && after.native !== undefined ? ` for ${fmt(Number(have.native) - Number(after.native))} XLM incl. fee` : "";
    res.steps.push({ step: "usdc", ok: true, detail: `Bought ${buy} test USDC on the testnet DEX${spent} (tx ${hash}).` });
  } catch (e) {
    res.steps.push({
      step: "usdc",
      ok: false,
      detail: `Could not buy ${buy} USDC on the testnet DEX for at most ${maxXlm} XLM (${(e as Error).message}). Get it at ${faucet}.`,
    });
  }
  return res;
}
