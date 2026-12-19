"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { payMppCharge, payX402, runCheck, x402PayerFromSecret, mppChargePayerFromSecret } from "@tollbooth/tester";
import { assertPublicUrl, guardedFetch, rateLimit } from "@/lib/guard";
import { encodeReport } from "@/lib/share";

/** Hard ceiling on what the site's own key will pay per request, whatever the env says. */
const HARD_CAP = 0.05;

export interface ActionState {
  error?: string;
}

export async function payAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const raw = String(form.get("url") ?? "").trim();
  const secret = process.env.TOLLBOOTH_WEB_SECRET;
  if (!secret) return { error: "Paying is disabled on this deployment (no TOLLBOOTH_WEB_SECRET)." };
  const max = Math.min(Number(process.env.TOLLBOOTH_WEB_MAX ?? "0.01"), HARD_CAP).toString();

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!rateLimit(`ip:${ip}`, 3, 3_600_000) || !rateLimit("global", 30, 3_600_000))
    return { error: "Rate limit reached for test payments. Try again later, or run `tollbooth pay` yourself." };

  let target: URL;
  try {
    target = await assertPublicUrl(raw);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const url = target.toString();
  const base = { fetch: guardedFetch, network: "stellar:testnet" as const, max, expiryTest: false };
  const pre = await runCheck(url, base);
  let report;
  if (pre.detected === "mpp") {
    if (pre.mpp?.intent !== "charge") return { error: "The web tester pays MPP charge endpoints only. Use the CLI (--session) for sessions." };
    report = await payMppCharge(url, mppChargePayerFromSecret(secret, "stellar:testnet"), { ...base, pre });
  } else report = await payX402(url, x402PayerFromSecret(secret, "stellar:testnet"), { ...base, pre });
  redirect(`/check?r=${encodeReport(report)}`);
}
