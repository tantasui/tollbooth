#!/usr/bin/env node
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { validateCheckReport, type CheckReport } from "@tollbooth/shared";
import { parseCanaryConfig, renderCanaryMarkdown, runCanary } from "./canary.js";
import { runCheck } from "./check.js";
import type { RunOptions } from "./context.js";
import { keygen, parseUsdcAmount } from "./keygen.js";
import { payMppCharge, payMppSession } from "./pay/mpp.js";
import { mppChannelPayer, mppChargePayerFromSecret, x402PayerFromSecret } from "./pay/payers.js";
import { payX402 } from "./pay/x402.js";
import { renderMarkdown, renderTerminal } from "./report/render.js";
import { computeScore } from "./score.js";
import { parseNetwork } from "./stellar/networks.js";

const HELP = `tollbooth — test x402 and MPP paid endpoints on Stellar
(also installed as stellar-tollbooth, so \`stellar tollbooth ...\` works as a Stellar CLI plugin)

Usage:
  tollbooth check <url> [options]          Inspect the 402 challenge. Never pays.
  tollbooth pay <url> --max <amount> [options]
                                           Pay once on testnet and verify everything on-chain.
  tollbooth pay <url> --session --max <amount> [--vouchers N]
                                           MPP session: N vouchers, then close and verify on-chain.
  tollbooth keygen [--fund] [--usdc N]     New testnet key; --fund: Friendbot XLM, USDC trustline,
                                           and N test USDC bought with test XLM (default 1; 0 skips).
  tollbooth validate <report.json>         Validate a CheckReport file.
  tollbooth canary <canary.json> [--skip-pay]
                                           Check every endpoint (and site) in the file; exit 1 if
                                           any is down. \`pay\` endpoints need TOLLBOOTH_SECRET.

Output:
  --json                 Print the CheckReport as JSON
  --md                   Print a Markdown report
  --json-file <path>     Also write JSON to a file
  --md-file <path>       Also write Markdown to a file (e.g. $GITHUB_STEP_SUMMARY)
  --ci                   Exit 1 if any check fails (add --fail-on-warn to fail on warnings)

Request:
  --method <M>  --data <body>  --header 'K: V' (repeatable)  --timeout <ms>
  --no-bad-payment           x402: don't send the malformed payment (one extra request; never pays)

Stellar:
  --network testnet|pubnet   Preferred network (check) / required network (pay; default testnet)
  --rpc-url <url>            Stellar RPC (required for pubnet on-chain checks)
  --no-rpc                   Offline: skip all on-chain reads
  --facilitator <url>        x402 facilitator for /supported and /verify
  --facilitator-key <key>    Bearer key for the facilitator (or TOLLBOOTH_FACILITATOR_KEY)

Pay:
  --max <amount>             Max price per payment in token units (e.g. 0.05). Required.
  --allow-pubnet             Allow paying on pubnet (real money)
  --no-replay                Skip the replay test
  --no-expiry                Skip the expiry test (costs one more payment if the server is broken)
  --expiry-wait <ms>         Wait before sending the expired payment (default 30000; 90000 if fee-sponsored MPP)
  --vouchers <n>             Session vouchers (default 3)
  --no-close                 Session: don't close the channel

Environment:
  TOLLBOOTH_SECRET             Payer secret key (S...), testnet. Use \`tollbooth keygen --fund\`.
  TOLLBOOTH_COMMITMENT_SECRET  Session commitment key (S... or 64-hex seed) for the channel.

Exit codes: 0 ok · 1 failed checks with --ci · 64 usage error · 70 internal error
`;

class UsageError extends Error {}

export async function main(argv: string[]): Promise<number> {
  if (argv[0] === "--") argv = argv.slice(1);
  const { values: v, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      md: { type: "boolean" },
      "json-file": { type: "string" },
      "md-file": { type: "string" },
      ci: { type: "boolean" },
      "fail-on-warn": { type: "boolean" },
      method: { type: "string" },
      data: { type: "string" },
      header: { type: "string", multiple: true },
      timeout: { type: "string" },
      network: { type: "string" },
      "rpc-url": { type: "string" },
      "no-rpc": { type: "boolean" },
      facilitator: { type: "string" },
      "facilitator-key": { type: "string" },
      max: { type: "string" },
      "allow-pubnet": { type: "boolean" },
      "no-replay": { type: "boolean" },
      "no-expiry": { type: "boolean" },
      "expiry-wait": { type: "string" },
      session: { type: "boolean" },
      vouchers: { type: "string" },
      "no-close": { type: "boolean" },
      fund: { type: "boolean" },
      usdc: { type: "string" },
      "skip-pay": { type: "boolean" },
      "no-bad-payment": { type: "boolean" },
    },
  });
  const [cmd, target] = positionals;
  if (v.help || !cmd || cmd === "help") {
    process.stdout.write(HELP);
    return 0;
  }

  if (cmd === "validate") return validate(target);
  if (cmd === "canary") {
    if (!target) throw new UsageError("usage: tollbooth canary <canary.json>");
    let config;
    try {
      config = parseCanaryConfig(JSON.parse(readFileSync(target, "utf8")));
    } catch (e) {
      throw new UsageError((e as Error).message);
    }
    const secret = process.env.TOLLBOOTH_SECRET;
    const results = await runCanary(config, {
      ...(secret ? { secret } : {}),
      ...(v["rpc-url"] ? { rpcUrl: v["rpc-url"] } : {}),
      ...(v["skip-pay"] ? { skipPay: true } : {}),
    });
    const md = renderCanaryMarkdown(results, new Date().toISOString());
    if (v["json-file"]) writeFileSync(v["json-file"], JSON.stringify(results, null, 2) + "\n");
    if (v["md-file"]) writeFileSync(v["md-file"], md, { flag: "a" });
    if (v.json) process.stdout.write(JSON.stringify(results, null, 2) + "\n");
    else process.stdout.write(md);
    return results.some((r) => r.status === "down") ? 1 : 0;
  }
  if (cmd === "keygen") {
    let usdc: string | undefined;
    if (v.usdc !== undefined) {
      if (!v.fund) throw new UsageError("--usdc only works with --fund");
      try {
        usdc = parseUsdcAmount(v.usdc);
      } catch (e) {
        throw new UsageError((e as Error).message);
      }
    }
    const r = await keygen({
      ...(v.fund ? { fund: true } : {}),
      ...(usdc !== undefined ? { usdc } : {}),
      ...(process.env.TOLLBOOTH_SECRET ? { secret: process.env.TOLLBOOTH_SECRET } : {}),
    });
    process.stdout.write(`Public key: ${r.publicKey}\n`);
    if (!process.env.TOLLBOOTH_SECRET) process.stdout.write(`Secret (testnet only, keep it out of git):\n  export TOLLBOOTH_SECRET=${r.secret}\n`);
    for (const s of r.steps) process.stdout.write(`${s.ok ? "✔" : "✖"} ${s.step}: ${s.detail}\n`);
    return r.steps.every((s) => s.ok) ? 0 : 1;
  }
  if (cmd !== "check" && cmd !== "pay") throw new UsageError(`unknown command: ${cmd}`);
  if (!target) throw new UsageError(`usage: tollbooth ${cmd} <url>`);
  try {
    new URL(target);
  } catch {
    throw new UsageError(`not a URL: ${target}`);
  }

  const network = v.network ? parseNetwork(v.network) : undefined;
  if (v.network && !network) throw new UsageError(`--network must be testnet or pubnet, got ${v.network}`);
  const headers: Record<string, string> = {};
  for (const h of v.header ?? []) {
    const i = h.indexOf(":");
    if (i < 1) throw new UsageError(`--header must be 'Name: value', got ${h}`);
    headers[h.slice(0, i).trim()] = h.slice(i + 1).trim();
  }
  const facKey = v["facilitator-key"] ?? process.env.TOLLBOOTH_FACILITATOR_KEY;
  const run: RunOptions = {
    ...(v.method ? { method: v.method.toUpperCase() } : {}),
    ...(v.data !== undefined ? { body: v.data } : {}),
    headers,
    ...(v.timeout ? { timeoutMs: Number(v.timeout) } : {}),
    ...(v["rpc-url"] ? { rpcUrl: v["rpc-url"] } : {}),
    ...(v["no-rpc"] ? { noRpc: true } : {}),
    ...(v["no-bad-payment"] ? { badPaymentTest: false } : {}),
    ...(v.facilitator ? { facilitator: { url: v.facilitator, ...(facKey ? { apiKey: facKey } : {}) } } : {}),
  };

  let report: CheckReport;
  if (cmd === "check") report = (await runCheck(target, { ...run, ...(network ? { network } : {}) })).report;
  else {
    if (!v.max) throw new UsageError("pay needs --max <amount> (price cap per payment, e.g. 0.05)");
    const payNet = network ?? "stellar:testnet";
    const pay = {
      ...run,
      network: payNet,
      max: v.max,
      ...(v["allow-pubnet"] ? { allowPubnet: true } : {}),
      ...(v["no-replay"] ? { replayTest: false } : {}),
      ...(v["no-expiry"] ? { expiryTest: false } : {}),
      ...(v["expiry-wait"] ? { expiryWaitMs: Number(v["expiry-wait"]) } : {}),
    };
    const pre = await runCheck(target, pay);
    if (v.session) {
      const commitment = process.env.TOLLBOOTH_COMMITMENT_SECRET;
      if (!commitment) throw new UsageError("--session needs TOLLBOOTH_COMMITMENT_SECRET (the funder's commitment key for the channel).");
      const channel = (pre.mpp?.challenge?.request as { channel?: string } | undefined)?.channel ?? "";
      const payer = mppChannelPayer(commitment, payNet, channel, v["rpc-url"]);
      report = await payMppSession(target, payer, { ...pay, pre, vouchers: Number(v.vouchers ?? 3), ...(v["no-close"] ? { close: false } : {}) });
    } else {
      const secret = process.env.TOLLBOOTH_SECRET;
      if (!secret) throw new UsageError("pay needs TOLLBOOTH_SECRET (a funded testnet key; run `tollbooth keygen --fund`).");
      if (pre.detected === "mpp") report = await payMppCharge(target, mppChargePayerFromSecret(secret, payNet, v["rpc-url"]), { ...pay, pre });
      else report = await payX402(target, x402PayerFromSecret(secret, payNet, v["rpc-url"]), { ...pay, pre });
    }
  }

  if (v["json-file"]) writeFileSync(v["json-file"], JSON.stringify(report, null, 2) + "\n");
  if (v["md-file"]) writeFileSync(v["md-file"], renderMarkdown(report), { flag: "a" });
  if (v.json) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  else if (v.md) process.stdout.write(renderMarkdown(report));
  else process.stdout.write(renderTerminal(report));

  if (v.ci) {
    const bad = report.checks.some((c) => c.status === "fail" || (v["fail-on-warn"] && c.status === "warn"));
    return bad ? 1 : 0;
  }
  return 0;
}

function validate(file: string | undefined): number {
  if (!file) throw new UsageError("usage: tollbooth validate <report.json>");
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

export async function runCli(argv: string[]): Promise<number> {
  try {
    return await main(argv);
  } catch (e) {
    if (e instanceof UsageError || (e as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
      process.stderr.write(`${(e as Error).message}\n\nRun \`tollbooth --help\` for usage.\n`);
      return 64;
    }
    process.stderr.write(`tollbooth: ${(e as Error).stack ?? String(e)}\n`);
    return 70;
  }
}

// Run when executed directly (node dist/cli.js, the bin symlinks, or tsx src/cli.ts).
const self = fileURLToPath(import.meta.url);
const invoked = process.argv[1] ? safeRealpath(process.argv[1]) : "";
if (invoked === self) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
function safeRealpath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}
