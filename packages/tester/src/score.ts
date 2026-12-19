import type { Check } from "@tollbooth/shared";

/**
 * Score a list of checks from 0 to 100.
 *
 * - pass counts 1, warn counts 0.5, fail counts 0; skip is left out entirely.
 * - Any fail caps the score at 49, so a broken endpoint can never look "mostly fine".
 * - No counted checks gives 0.
 */
export function computeScore(checks: readonly Pick<Check, "status">[]): number {
  let counted = 0;
  let points = 0;
  let failed = false;
  for (const { status } of checks) {
    if (status === "skip") continue;
    counted += 1;
    if (status === "pass") points += 1;
    else if (status === "warn") points += 0.5;
    else failed = true;
  }
  if (counted === 0) return 0;
  const score = Math.round((100 * points) / counted);
  return failed ? Math.min(score, 49) : score;
}
