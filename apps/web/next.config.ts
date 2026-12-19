import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fixtures live outside the app; read them at build time from the repo root.
  outputFileTracingRoot: new URL("../..", import.meta.url).pathname,
};

export default nextConfig;
