import { lookup as lookupCb, type LookupAddress, type LookupOptions } from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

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

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * DNS lookup for outgoing connections that refuses private addresses. It runs inside the
 * connection itself, so the address checked is the address connected to: a host that answers
 * public to `assertPublicUrl` and private a moment later (DNS rebinding) is still refused.
 */
export function publicOnlyLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  lookupCb(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return callback(err, []);
    const bad = addrs.find((a) => isPrivate(a.address));
    if (bad || addrs.length === 0) {
      const e: NodeJS.ErrnoException = new Error(`${hostname} resolves to a private address (${bad?.address ?? "none"}); refused.`);
      e.code = "EPRIVATE";
      return callback(e, []);
    }
    if (options.all) return callback(null, addrs);
    callback(null, addrs[0]!.address, addrs[0]!.family);
  });
}

/**
 * An Agent that resolves with `lookup` and tries every address it returns, IPv6 and IPv4
 * interleaved, until one connects (Happy Eyeballs, as Node's own fetch does). Without this
 * only the first address is tried, so a host whose AAAA record comes first times out on a
 * machine with no IPv6 route.
 *
 * Node gives up on an attempt when the attempt timeout passes and moves to the next address,
 * so the timeout must cover a slow connect: at Node's default of 250 ms a far-away IPv4 host
 * listed before an unreachable IPv6 one failed both ways. An address that fails at once
 * (ENETUNREACH, ECONNREFUSED) still moves on at once.
 */
export const agentFor = (lookup: typeof publicOnlyLookup, autoSelectFamily = true) =>
  new Agent({ connect: { lookup, autoSelectFamily, autoSelectFamilyAttemptTimeout: 2_000 } });

const publicAgent = agentFor(publicOnlyLookup);

/**
 * Fetch for user-supplied targets: no redirects (the tester already uses redirect: "manual"),
 * and every connection, not only the first URL, must go to a public address.
 */
export const guardedFetch: typeof fetch = async (input, init) => {
  if (process.env.TOLLBOOTH_WEB_ALLOW_PRIVATE === "1") return fetch(input, { ...init, redirect: "manual" });
  const url = new URL(input instanceof Request ? input.url : String(input));
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // IP literals never reach the DNS lookup, so check them here.
  if (isIP(host) && isPrivate(host)) throw new TypeError(`fetch failed: ${host} is a private address; refused.`);
  // undici's own fetch with its Agent; its Response type differs from the DOM one only nominally.
  return (await undiciFetch(input as Parameters<typeof undiciFetch>[0], {
    ...(init as Parameters<typeof undiciFetch>[1]),
    redirect: "manual",
    dispatcher: publicAgent,
  })) as unknown as Response;
};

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
