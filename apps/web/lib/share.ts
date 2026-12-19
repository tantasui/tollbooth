import { deflateRawSync, inflateRawSync } from "node:zlib";
import { validateCheckReport, type CheckReport } from "@tollbooth/shared";

/**
 * Shareable links carry the report itself (deflate + base64url) in `?r=`, so a result can be
 * shared without the site storing anything. Evidence is dropped to keep links short.
 */
export function encodeReport(r: CheckReport): string {
  const slim: CheckReport = { ...r, checks: r.checks.map(({ evidence: _e, ...c }) => c) };
  return deflateRawSync(Buffer.from(JSON.stringify(slim))).toString("base64url");
}

export function decodeReport(s: string): CheckReport | undefined {
  try {
    if (s.length > 20_000) return undefined;
    const data = JSON.parse(inflateRawSync(Buffer.from(s, "base64url"), { maxOutputLength: 200_000 }).toString());
    const v = validateCheckReport(data);
    return v.ok ? v.value : undefined;
  } catch {
    return undefined;
  }
}
