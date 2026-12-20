import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't let `next dev` write its own AGENTS.md into the app.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Fixtures live outside the app; read them at build time from the repo root.
  outputFileTracingRoot: new URL("../..", import.meta.url).pathname,
  // The tester and the Stellar SDKs run server-side only; load them from node_modules as-is.
  serverExternalPackages: [
    "@tollbooth/tester", "@tollbooth/shared",
    "@stellar/stellar-sdk",
    "stellar-sdk-17",
    "@x402/core",
    "@x402/stellar",
    "@stellar/mpp",
    "mppx",
  ],
};

export default nextConfig;
