import { Asset, Horizon, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORKS } from "./stellar/networks.js";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";

export interface KeygenResult {
  publicKey: string;
  secret: string;
  steps: { step: string; ok: boolean; detail: string }[];
}

/**
 * `tollbooth keygen [--fund]` — testnet only.
 * Funding follows the Stellar x402 quickstart: Friendbot for XLM, then a USDC trustline
 * (fee = Horizon fee_charged p90, capped), signed with the Stellar SDK. Testnet USDC itself
 * comes from Circle's faucet, which is a web form with no API, so we print the link.
 */
export async function keygen(o: { fund?: boolean; secret?: string; fetch?: typeof fetch } = {}): Promise<KeygenResult> {
  const kp = o.secret ? Keypair.fromSecret(o.secret) : Keypair.random();
  const res: KeygenResult = { publicKey: kp.publicKey(), secret: kp.secret(), steps: [] };
  if (!o.fund) return res;
  const f = o.fetch ?? fetch;
  const net = NETWORKS["stellar:testnet"];

  const fb = await f(`${net.friendbotUrl}?addr=${encodeURIComponent(kp.publicKey())}`);
  const fbText = await fb.text();
  const already = !fb.ok && /createAccountAlreadyExist|already exist/i.test(fbText);
  res.steps.push({ step: "friendbot", ok: fb.ok || already, detail: fb.ok ? "Funded with testnet XLM." : already ? "Account already exists." : `Friendbot HTTP ${fb.status}: ${fbText.slice(0, 200)}` });
  if (!fb.ok && !already) return res;

  try {
    const server = new Horizon.Server(HORIZON_TESTNET);
    const account = await server.loadAccount(kp.publicKey());
    const usdc = new Asset("USDC", net.usdcIssuer);
    const has = account.balances.some((b) => "asset_code" in b && b.asset_code === "USDC" && "asset_issuer" in b && b.asset_issuer === net.usdcIssuer);
    if (has) res.steps.push({ step: "trustline", ok: true, detail: "USDC trustline already present." });
    else {
      const { fee_charged } = await server.feeStats();
      const fee = String(Math.min(Number(fee_charged.p90), 100_000));
      const tx = new TransactionBuilder(account, { fee, networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.changeTrust({ asset: usdc }))
        .setTimeout(30)
        .build();
      tx.sign(kp);
      const sub = await server.submitTransaction(tx);
      res.steps.push({ step: "trustline", ok: true, detail: `USDC trustline created (tx ${sub.hash}).` });
    }
  } catch (e) {
    res.steps.push({ step: "trustline", ok: false, detail: `Trustline failed: ${(e as Error).message}` });
    return res;
  }
  res.steps.push({
    step: "usdc",
    ok: true,
    detail: `Get testnet USDC at https://faucet.circle.com (select Stellar Testnet, paste ${kp.publicKey()}). Circle's faucet has no API, so this step is manual.`,
  });
  return res;
}
