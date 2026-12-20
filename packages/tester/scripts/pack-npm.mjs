// Stages the publishable npm package `tollbooth-stellar` in packages/tester/npm/.
//
// The workspace package depends on the private @tollbooth/shared, which is not on npm.
// This script bundles shared into the tester (every real dependency stays external),
// copies the JSON schemas that shared's validators read at runtime, and points the
// type declarations at a local copy of shared's types.
//
//   pnpm --filter @tollbooth/tester pack:npm      # then: cd packages/tester/npm && npm publish
import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "tollbooth-stellar";
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, "..");
const shared = join(pkgDir, "..", "..", "shared");
const out = join(pkgDir, "npm");

const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
const sharedPkg = JSON.parse(readFileSync(join(shared, "package.json"), "utf8"));

const deps = { ...pkg.dependencies };
delete deps["@tollbooth/shared"];
Object.assign(deps, sharedPkg.dependencies);
for (const [k, v] of Object.entries(deps)) {
  if (String(v).startsWith("workspace:")) throw new Error(`workspace dependency left: ${k}`);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "dist"), { recursive: true });

// 1. JS: bundle, inlining only @tollbooth/shared.
const external = Object.keys(deps).flatMap((d) => [d, `${d}/*`]);
await build({
  entryPoints: { cli: join(pkgDir, "src/cli.ts"), index: join(pkgDir, "src/index.ts") },
  outdir: join(out, "dist"),
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "node",
  target: "node22",
  external,
  logLevel: "warning",
});

// 2. Types: tsc's declarations (run `build` first), with @tollbooth/shared → ./shared-types.js.
const tscDist = join(pkgDir, "dist");
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const dts = walk(tscDist).filter((f) => f.endsWith(".d.ts"));
if (!dts.length) throw new Error("no .d.ts in packages/tester/dist: run the tester build first");
for (const file of dts) {
  const rel = relative(tscDist, file);
  const target = join(out, "dist", rel);
  let shim = relative(dirname(target), join(out, "dist", "shared-types.js")).replaceAll("\\", "/");
  if (!shim.startsWith(".")) shim = `./${shim}`;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, readFileSync(file, "utf8").replaceAll('"@tollbooth/shared"', `"${shim}"`));
}
cpSync(join(shared, "dist", "types.d.ts"), join(out, "dist", "shared-types.d.ts"));

// 3. Schemas: shared resolves them as <bundle dir>/../schemas.
cpSync(join(shared, "schemas"), join(out, "schemas"), { recursive: true });

// 4. Manifest and README.
const manifest = {
  name: NAME,
  version: pkg.version,
  description: "Test x402 and MPP paid endpoints on Stellar end to end: check the 402 challenge, pay on testnet, verify on-chain.",
  keywords: ["stellar", "x402", "mpp", "agent-payments", "soroban", "testing", "cli"],
  type: "module",
  // No "./" prefix: npm 12 drops bin entries written as "./dist/cli.js" at publish.
  bin: { [NAME]: "dist/cli.js", tollbooth: "dist/cli.js", "stellar-tollbooth": "dist/cli.js" },
  main: "./dist/index.js",
  types: "./dist/index.d.ts",
  exports: { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } },
  files: ["dist", "schemas"],
  engines: { node: ">=22" },
  repository: { type: "git", url: "git+https://github.com/tantasui/tollbooth.git", directory: "packages/tester" },
  homepage: "https://github.com/tantasui/tollbooth#readme",
  bugs: "https://github.com/tantasui/tollbooth/issues",
  ...(pkg.license ? { license: pkg.license } : {}),
  dependencies: deps,
};
writeFileSync(join(out, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
cpSync(join(pkgDir, "npm-README.md"), join(out, "README.md"));
cpSync(join(pkgDir, "..", "..", "LICENSE"), join(out, "LICENSE"));
console.log(`staged ${NAME}@${pkg.version} in ${relative(process.cwd(), out) || "."}`);
