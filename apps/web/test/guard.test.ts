import { describe, expect, it } from "vitest";
import { assertPublicUrl, isPrivate, rateLimit } from "../lib/guard";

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
