// Decide whether a fresh `tollbooth-classify export` should replace the committed snapshot.
//
//   node .github/scripts/explorer-snapshot.mjs <committed.json> <fresh.json> [--max-age-hours 24]
//
// Exit 0 and print "write: <why>"  -> copy fresh over committed.
// Exit 3 and print "skip: <why>"   -> keep the committed file.
// Exit 1 and print "refuse: <why>" -> something is wrong; keep the committed file and fail.
//
// It refuses a fresh export that lost a payment the committed one has (the database was
// lost or a run went wrong: a human regenerates in that case) or that was cut off by the
// export limit. It writes when the payments changed, or when the committed file is older
// than --max-age-hours so the page's "what was read" stays current without a redeploy on
// every run.
import { readFileSync } from "node:fs";

const [committedPath, freshPath, ...rest] = process.argv.slice(2);
if (!committedPath || !freshPath) {
  console.error("usage: explorer-snapshot.mjs <committed.json> <fresh.json> [--max-age-hours N]");
  process.exit(64);
}
const i = rest.indexOf("--max-age-hours");
const maxAgeHours = i >= 0 ? Number(rest[i + 1]) : 24;

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const committed = read(committedPath);
const fresh = read(freshPath);

const done = (code, word, why) => {
  console.log(`${word}: ${why}`);
  process.exit(code);
};

if (fresh.network !== committed.network) {
  done(1, "refuse", `network ${fresh.network} does not match ${committed.network}`);
}
if (!Array.isArray(fresh.payments) || fresh.stats?.count !== fresh.payments.length) {
  done(1, "refuse", `export holds ${fresh.payments?.length} payments but stats count ${fresh.stats?.count} (export limit reached?)`);
}

const key = (p) => `${p.txHash}|${p.kind}|${p.confidence}|${p.payee}|${p.amount}`;
const before = new Set(committed.payments.map((p) => p.txHash));
const after = new Set(fresh.payments.map((p) => p.txHash));
const lost = [...before].filter((h) => !after.has(h));
if (lost.length > 0) {
  done(1, "refuse", `${lost.length} committed payment(s) missing from the fresh export, e.g. ${lost[0]}`);
}

const added = fresh.payments.length - committed.payments.length;
const changed = new Set(committed.payments.map(key));
const relabelled = fresh.payments.filter((p) => before.has(p.txHash) && !changed.has(key(p))).length;
if (added > 0 || relabelled > 0) {
  done(0, "write", `${added} new payment(s), ${relabelled} relabelled`);
}

const ageHours = (Date.now() - Date.parse(committed.generatedAt)) / 3_600_000;
if (!(ageHours < maxAgeHours)) {
  done(0, "write", `no new payments; committed snapshot is ${Math.round(ageHours)} h old`);
}
done(3, "skip", `no new payments; committed snapshot is ${Math.round(ageHours)} h old`);
