import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fetch as undiciFetch } from "undici";
import { agentFor, assertPublicUrl, guardedFetch, isPrivate, publicOnlyLookup, rateLimit } from "../lib/guard";

describe("isPrivate", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"])(
    "%s is private",
    (ip) => expect(isPrivate(ip)).toBe(true),
  );
  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])("%s is public", (ip) => expect(isPrivate(ip)).toBe(false));
});

describe("assertPublicUrl", () => {
  it("rejects non-http schemes and loopback hosts", async () => {
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(assertPublicUrl("http://127.0.0.1:8080/x")).rejects.toThrow();
    await expect(assertPublicUrl("http://localhost/x")).rejects.toThrow();
    await expect(assertPublicUrl("not a url")).rejects.toThrow();
  });
});

describe("rateLimit", () => {
  it("allows up to the limit in a window", () => {
    const key = `t:${Math.random()}`;
    expect([1, 2, 3, 4].map(() => rateLimit(key, 3, 60_000))).toEqual([true, true, true, false]);
  });
});

describe("guardedFetch (connect-time check, DNS rebinding)", () => {
  let server: Server;
  let port: number;
  let hits = 0;
  beforeAll(async () => {
    server = createServer((req, res) => {
      hits++;
      if (req.url === "/redirect") return void res.writeHead(302, { location: "http://example.com/" }).end();
      res.end("ok");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("refuses a hostname that resolves to loopback when it connects", async () => {
    // assertPublicUrl is not called here: this is the second lookup a rebinding attack targets.
    const before = hits;
    await expect(guardedFetch(`http://localhost:${port}/`)).rejects.toThrow();
    expect(hits).toBe(before);
  });

  it("refuses a private IP literal", async () => {
    const before = hits;
    await expect(guardedFetch(`http://127.0.0.1:${port}/`)).rejects.toThrow(/private/);
    expect(hits).toBe(before);
  });

  it("with TOLLBOOTH_WEB_ALLOW_PRIVATE=1 it connects but still does not follow redirects", async () => {
    vi.stubEnv("TOLLBOOTH_WEB_ALLOW_PRIVATE", "1");
    try {
      expect(await (await guardedFetch(`http://127.0.0.1:${port}/`)).text()).toBe("ok");
      expect((await guardedFetch(`http://127.0.0.1:${port}/redirect`)).status).toBe(302);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("falls back to the next address when the first one can't be reached", async () => {
    // A fake DNS answer: ::1 first (nothing listens there, like an AAAA record on a host
    // with no IPv6 route), then the IPv4 address the server is on.
    const lookup: typeof publicOnlyLookup = (_host, options, cb) => {
      const addrs = [{ address: "::1", family: 6 }, { address: "127.0.0.1", family: 4 }];
      if (options.all) cb(null, addrs);
      else cb(null, addrs[0]!.address, addrs[0]!.family);
    };
    const get = (autoSelect: boolean) =>
      undiciFetch(`http://dual.test:${port}/`, { dispatcher: agentFor(lookup, autoSelect) });
    expect(await (await get(true)).text()).toBe("ok");
    // The control: trying only the first address fails, which is the bug this fixes.
    await expect(get(false)).rejects.toThrow();
  });

  it("the lookup refuses private answers and passes public ones through", async () => {
    const run = (host: string) =>
      new Promise<{ err: NodeJS.ErrnoException | null; addr: unknown }>((r) => publicOnlyLookup(host, { all: true }, (err, addr) => r({ err, addr })));
    const local = await run("localhost");
    expect(local.err?.code).toBe("EPRIVATE");
    // An IP string resolves to itself without the network, so this stays offline.
    const pub = await run("8.8.8.8");
    expect(pub.err).toBeNull();
    expect(pub.addr).toEqual([{ address: "8.8.8.8", family: 4 }]);
  });
});
