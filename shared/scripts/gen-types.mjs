// Generates shared/src/types.ts from shared/schemas/*.schema.json.
// Usage: node scripts/gen-types.mjs          write the file
//        node scripts/gen-types.mjs --check  fail if the file is out of date (CI)
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { compile } from "json-schema-to-typescript";

const schemasDir = fileURLToPath(new URL("../schemas/", import.meta.url));
const outFile = fileURLToPath(new URL("../src/types.ts", import.meta.url));

// One bundle schema that references every top-level contract, so shared
// definitions (Network, TxHash, ...) are emitted once.
const bundle = {
  $schema: "http://json-schema.org/draft-07/schema#",
  title: "TollboothContract",
  type: "object",
  additionalProperties: false,
  properties: {
    checkReport: { $ref: "check-report.schema.json" },
    classifiedPayment: { $ref: "classified-payment.schema.json" },
    facilitatorRegistry: { $ref: "facilitators.schema.json" },
  },
};

const banner =
  "/* eslint-disable */\n" +
  "// GENERATED FILE - do not edit by hand.\n" +
  "// Source: shared/schemas/*.schema.json. Regenerate with `pnpm gen:types`.\n";

let ts = await compile(bundle, "TollboothContract", {
  cwd: schemasDir,
  bannerComment: banner,
  additionalProperties: false,
  unreachableDefinitions: false,
  format: true,
  style: { singleQuote: false, semi: true, printWidth: 100 },
});

if (process.argv.includes("--check")) {
  const current = await readFile(outFile, "utf8").catch(() => "");
  if (current !== ts) {
    console.error("shared/src/types.ts is out of date. Run `pnpm gen:types` and commit the result.");
    process.exit(1);
  }
  console.log("shared/src/types.ts is up to date.");
} else {
  await writeFile(outFile, ts);
  console.log(`wrote ${outFile}`);
}
