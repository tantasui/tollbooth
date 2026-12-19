import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fixturesDir } from "@tollbooth/shared";
import { main } from "../src/cli.js";

describe("cli", () => {
  it("validates a good fixture", () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    expect(main(["validate", join(fixturesDir, "check-reports/synthetic-x402-pass.json")])).toBe(0);
  });
  it("rejects an invalid fixture", () => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(
      main(["validate", join(fixturesDir, "invalid/check-report-unknown-protocol.json")]),
    ).toBe(1);
  });
  it("says check is not implemented", () => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(main(["check", "https://example.com"])).toBe(2);
  });
});
