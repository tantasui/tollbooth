import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * The web app fetches user-supplied URLs server-side, so it refuses private, loopback and
 * link-local targets (SSRF). Set TOLLBOOTH_WEB_ALLOW_PRIVATE=1 for local development
 * against the mock servers.
 */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("Not a valid URL.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http(s) URLs.");
  if (process.env.TOLLBOOTH_WEB_ALLOW_PRIVATE === "1") return u;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addrs.length === 0) throw new Error(`Cannot resolve ${host}.`);
  for (const { address } of addrs) if (isPrivate(address)) throw new Error(`${host} resolves to a private address (${address}); refused.`);
  return u;
}

export function isPrivate(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fe80") || v.startsWith("fc") || v.startsWith("fd")) return true;
    const m = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    return m ? isPrivate(m[1]!) : false;
  }
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

/** Fetch that refuses redirects (the tester already uses redirect: "manual"). */
export const guardedFetch: typeof fetch = (input, init) => fetch(input, { ...init, redirect: "manual" });

/** Very small in-memory rate limiter for the pay button (per process). */
const hits = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) return false;
  list.push(now);
  hits.set(key, list);
  return true;
}
