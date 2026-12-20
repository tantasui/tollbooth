import { decodePaymentRequiredHeader } from "@x402/core/http";

/**
 * Why a server says it refused a payment. x402 v2 puts it in the `error` field of the
 * PAYMENT-REQUIRED header it answers with (base64 JSON), and often leaves the body as `{}`;
 * MPP servers answer with a problem+json body (`detail` / `title`). Reads the body, so call
 * it instead of cancelling it. Returns undefined when the server gives no reason.
 */
export async function rejectionReason(res: Response): Promise<string | undefined> {
  const header = res.headers.get("payment-required");
  if (header) {
    try {
      const err = (decodePaymentRequiredHeader(header) as { error?: unknown }).error;
      if (typeof err === "string" && err.trim()) {
        await res.body?.cancel().catch(() => undefined);
        return clip(err);
      }
    } catch {
      // Not decodable: fall through to the body.
    }
  }
  const text = await readCapped(res, 4096);
  if (!text.trim()) return undefined;
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    for (const k of ["error", "detail", "message", "title", "reason"]) {
      const v = j[k];
      if (typeof v === "string" && v.trim()) return clip(v);
    }
    return undefined;
  } catch {
    return /^\s*</.test(text) ? undefined : clip(text);
  }
}

/** " (server: <reason>)" or "" — for check details. */
export const reasonSuffix = (r: string | undefined) => (r ? ` (server: ${r})` : "");

/** Text that suggests an internal error leaked to the client (x402-foundation/x402#3171). */
export function looksLikeInternalError(s: string): boolean {
  return /\b(TypeError|ReferenceError|SyntaxError|RangeError)\b|Cannot (?:read|destructure|set) propert|is not a function|undefined is not|\n\s+at \S+ \(|Traceback \(most recent call last\)|panicked at/.test(s);
}

const clip = (s: string) => (s.length > 300 ? `${s.slice(0, 300)}…` : s).replace(/\s+/g, " ").trim();

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  try {
    while (n < max) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      n += value.length;
    }
  } catch {
    // Partial body is fine.
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, max));
}
