import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");
const workspaceRoot = path.resolve(import.meta.dirname, "../..");

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: workspaceRoot,
  transpilePackages: ["@manovaspace/ui", "@manovaspace/tokens"],
  allowedDevOrigins: ["buildup.demo.manova.space", "127.0.0.1", "172.18.0.1"],
  turbopack: {
    root: workspaceRoot,
  },
  experimental: {
    turbopackMemoryEviction: "auto",
  },
};

export default withNextIntl(nextConfig);
