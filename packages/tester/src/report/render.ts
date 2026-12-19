import type { CheckReport, CheckStatus } from "@tollbooth/shared";

const ICON: Record<CheckStatus, string> = { pass: "✔", warn: "▲", fail: "✖", skip: "○" };
const COLOR: Record<CheckStatus, string> = { pass: "32", warn: "33", fail: "31", skip: "90" };

function counts(r: CheckReport) {
  const n = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const c of r.checks) n[c.status]++;
  return n;
}

function timingLine(r: CheckReport): string {
  const t = r.timings;
  return [
    `challenge ${t.challengeMs} ms`,
    t.verifyMs !== undefined ? `verify ${t.verifyMs} ms` : undefined,
    t.settleMs !== undefined ? `settle ${t.settleMs} ms` : undefined,
    `total ${t.totalMs} ms`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function renderTerminal(r: CheckReport, color = process.stdout.isTTY ?? false): string {
  const paint = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const n = counts(r);
  const scoreColor = r.score >= 80 ? "32" : r.score >= 50 ? "33" : "31";
  const lines = [
    "",
    `${paint("1", "Tollbooth")}  ${r.url}`,
    `${r.protocol} · ${r.network} · ${r.checkedAt}`,
    "",
  ];
  for (const c of r.checks) {
    lines.push(`  ${paint(COLOR[c.status], ICON[c.status])} ${c.title} ${paint("90", `[${c.id}]`)}`);
    lines.push(`    ${paint(c.status === "pass" ? "90" : COLOR[c.status], c.detail)}`);
  }
  lines.push("");
  lines.push(`  ${timingLine(r)}`);
  if (r.txHash) lines.push(`  tx ${r.txHash}`);
  lines.push(`  ${n.pass} pass · ${n.warn} warn · ${n.fail} fail · ${n.skip} skip   score ${paint(`1;${scoreColor}`, String(r.score))}/100`);
  lines.push("");
  return lines.join("\n");
}

const MD_ICON: Record<CheckStatus, string> = { pass: "✅", warn: "⚠️", fail: "❌", skip: "⏭️" };
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function renderMarkdown(r: CheckReport): string {
  const n = counts(r);
  const out = [
    `## Tollbooth: ${r.score}/100 — \`${r.url}\``,
    "",
    `**${r.protocol}** on **${r.network}** · ${r.checkedAt} · ${n.pass} pass, ${n.warn} warn, ${n.fail} fail, ${n.skip} skip`,
    "",
    "| | Check | Detail |",
    "|---|---|---|",
    ...r.checks.map((c) => `| ${MD_ICON[c.status]} | ${esc(c.title)} <sub>\`${c.id}\`</sub> | ${esc(c.detail)} |`),
    "",
    `Timings: ${timingLine(r)}`,
  ];
  if (r.txHash) out.push("", `Transaction: \`${r.txHash}\``);
  out.push("");
  return out.join("\n");
}
