#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { validateCheckReport } from "@tollbooth/shared";
import { computeScore } from "./score.js";

const HELP = `tollbooth - test x402 / MPP paid endpoints on Stellar

Usage:
  tollbooth check <url> [--network stellar:testnet|stellar:pubnet]
      Run the end-to-end check against a live endpoint. (NOT IMPLEMENTED YET)
  tollbooth validate <report.json>
      Validate a CheckReport file against shared/schemas and re-check its score.
  tollbooth --help
`;

export function main(argv: string[]): number {
  const [cmd, ...rest] = argv[0] === "--" ? argv.slice(1) : argv;
  switch (cmd) {
    case undefined:
    case "-h":
    case "--help":
      process.stdout.write(HELP);
      return 0;
    case "check":
      process.stderr.write(
        "tollbooth check is not implemented yet. See README 'What's done / mocked'.\n",
      );
      return 2;
    case "validate":
      return validate(rest[0]);
    default:
      process.stderr.write(`unknown command: ${cmd}\n\n${HELP}`);
      return 64;
  }
}

function validate(file: string | undefined): number {
  if (!file) {
    process.stderr.write("usage: tollbooth validate <report.json>\n");
    return 64;
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    process.stderr.write(`cannot read ${file}: ${(err as Error).message}\n`);
    return 1;
  }
  const result = validateCheckReport(data);
  if (!result.ok) {
    process.stderr.write(`${file}: INVALID\n${result.errors.map((e) => `  ${e}`).join("\n")}\n`);
    return 1;
  }
  const expected = computeScore(result.value.checks);
  if (expected !== result.value.score) {
    process.stderr.write(`${file}: score is ${result.value.score}, checks imply ${expected}\n`);
    return 1;
  }
  process.stdout.write(`${file}: valid CheckReport, score ${expected}\n`);
  return 0;
}

// Run only when executed directly, not when imported by tests.
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("cli.ts")) {
  process.exitCode = main(process.argv.slice(2));
}
