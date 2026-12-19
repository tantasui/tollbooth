import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";
import addFormatsModule from "ajv-formats";

export type * from "./types.js";
import type { CheckReport, ClassifiedPayment, FacilitatorRegistry } from "./types.js";

/** Absolute path to shared/schemas/. */
export const schemasDir = fileURLToPath(new URL("../schemas/", import.meta.url));
/** Absolute path to shared/fixtures/. */
export const fixturesDir = fileURLToPath(new URL("../fixtures/", import.meta.url));
/** Absolute path to shared/facilitators.json. */
export const facilitatorsPath = fileURLToPath(new URL("../facilitators.json", import.meta.url));

const SCHEMA_FILES = [
  "common.schema.json",
  "check-report.schema.json",
  "classified-payment.schema.json",
  "facilitators.schema.json",
] as const;

const ID_BASE = "https://tollbooth.dev/schemas/";

// ajv-formats ships CJS with a default export; normalise the interop shape.
const addFormats = ((addFormatsModule as unknown as { default?: unknown }).default ??
  addFormatsModule) as (ajv: Ajv) => Ajv;

function buildAjv(): Ajv {
  const ajv = new Ajv({ allErrors: true, strict: true });
  addFormats(ajv);
  for (const file of SCHEMA_FILES) {
    ajv.addSchema(JSON.parse(readFileSync(schemasDir + file, "utf8")));
  }
  return ajv;
}

let ajv: Ajv | undefined;
function getValidator(file: (typeof SCHEMA_FILES)[number]): ValidateFunction {
  ajv ??= buildAjv();
  const fn = ajv.getSchema(ID_BASE + file);
  if (!fn) throw new Error(`schema not loaded: ${file}`);
  return fn;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: string[] };

function run<T>(file: (typeof SCHEMA_FILES)[number], data: unknown): ValidationResult<T> {
  const validate = getValidator(file);
  if (validate(data)) return { ok: true, value: data as T };
  return { ok: false, errors: formatErrors(validate.errors ?? []) };
}

function formatErrors(errors: ErrorObject[]): string[] {
  return errors.map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`.trim());
}

export const validateCheckReport = (data: unknown) =>
  run<CheckReport>("check-report.schema.json", data);
export const validateClassifiedPayment = (data: unknown) =>
  run<ClassifiedPayment>("classified-payment.schema.json", data);
export const validateFacilitatorRegistry = (data: unknown) =>
  run<FacilitatorRegistry>("facilitators.schema.json", data);
