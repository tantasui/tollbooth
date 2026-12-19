import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  facilitatorsPath,
  fixturesDir,
  validateCheckReport,
  validateClassifiedPayment,
  validateFacilitatorRegistry,
} from "../src/index.js";

const load = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const jsonIn = (dir: string) =>
  readdirSync(join(fixturesDir, dir)).filter((f) => f.endsWith(".json"));

describe("CheckReport fixtures", () => {
  it.each(jsonIn("check-reports"))("%s is valid", (file) => {
    const r = validateCheckReport(load(join(fixturesDir, "check-reports", file)));
    expect(r.ok ? [] : r.errors).toEqual([]);
  });
});

describe("ClassifiedPayment fixtures", () => {
  it.each(jsonIn("classified-payments"))("%s is valid", (file) => {
    const r = validateClassifiedPayment(load(join(fixturesDir, "classified-payments", file)));
    expect(r.ok ? [] : r.errors).toEqual([]);
  });
});

describe("invalid fixtures are rejected", () => {
  it.each(jsonIn("invalid"))("%s is rejected", (file) => {
    const data = load(join(fixturesDir, "invalid", file));
    const r = file.startsWith("check-report")
      ? validateCheckReport(data)
      : validateClassifiedPayment(data);
    expect(r.ok).toBe(false);
  });
});

describe("facilitators.json", () => {
  const registry = load(facilitatorsPath);

  it("matches its schema", () => {
    const r = validateFacilitatorRegistry(registry);
    expect(r.ok ? [] : r.errors).toEqual([]);
  });

  it("has unique ids and unique (network, address) pairs", () => {
    const r = validateFacilitatorRegistry(registry);
    if (!r.ok) throw new Error("invalid registry");
    const ids = new Set<string>();
    for (const [network, entries] of Object.entries(r.value.networks)) {
      const addrs = new Set<string>();
      for (const e of entries) {
        expect(ids.has(e.id), `duplicate id ${e.id}`).toBe(false);
        expect(addrs.has(e.address), `duplicate address ${e.address} on ${network}`).toBe(false);
        ids.add(e.id);
        addrs.add(e.address);
      }
    }
  });
});
