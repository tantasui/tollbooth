import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckReport, ClassifiedPayment } from "@tollbooth/shared/types";

// Resolved from apps/web (the cwd for `next dev` / `next build`).
const FIXTURES = join(process.cwd(), "../../shared/fixtures");

function readAll<T>(dir: string): { file: string; data: T }[] {
  const full = join(FIXTURES, dir);
  return readdirSync(full)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file) => ({ file, data: JSON.parse(readFileSync(join(full, file), "utf8")) as T }));
}

export const sampleReports = () => readAll<CheckReport>("check-reports");
export const samplePayments = () => readAll<ClassifiedPayment>("classified-payments");
