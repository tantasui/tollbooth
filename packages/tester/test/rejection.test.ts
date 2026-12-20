import { describe, expect, it } from "vitest";
import { encodePaymentRequiredHeader } from "@x402/core/http";
import { looksLikeInternalError, rejectionReason } from "../src/protocol/rejection.js";

describe("rejectionReason", () => {
  it("reads the x402 error from PAYMENT-REQUIRED even when the body is {}", async () => {
    const header = encodePaymentRequiredHeader({ x402Version: 2, resource: { url: "https://x.test" }, accepts: [], error: "invalid_exact_stellar_payload_expired" });
    expect(await rejectionReason(new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": header } }))).toBe("invalid_exact_stellar_payload_expired");
  });
  it("falls back to a problem+json or JSON body, then to plain text", async () => {
    expect(await rejectionReason(new Response('{"type":"x","detail":"credential already used"}', { status: 402 }))).toBe("credential already used");
    expect(await rejectionReason(new Response("payment expired", { status: 402 }))).toBe("payment expired");
  });
  it("gives nothing for an empty body, {} or an HTML page", async () => {
    expect(await rejectionReason(new Response("", { status: 402 }))).toBeUndefined();
    expect(await rejectionReason(new Response("{}", { status: 402 }))).toBeUndefined();
    expect(await rejectionReason(new Response("<html><body>Oops</body></html>", { status: 500 }))).toBeUndefined();
  });
  it("clips long reasons", async () => {
    expect((await rejectionReason(new Response("x".repeat(1000), { status: 402 })))!.length).toBeLessThanOrEqual(301);
  });
});

describe("looksLikeInternalError", () => {
  it.each([
    "TypeError: Cannot read properties of undefined (reading 'scheme')",
    "Error: boom\n    at handler (/app/server.js:10:5)",
    // Seen live on 2026-12-20 (see docs/sources.md):
    "Cannot destructure property 'extra' of 'accepted' as it is undefined.",
    "thread 'main' panicked at src/main.rs:1:1",
    "Traceback (most recent call last): ...",
  ])("flags %s", (s) => expect(looksLikeInternalError(s)).toBe(true));
  it.each(["invalid_payload", "invalid_exact_stellar_payload_expired", "credential already used"])("accepts %s", (s) =>
    expect(looksLikeInternalError(s)).toBe(false),
  );
});
