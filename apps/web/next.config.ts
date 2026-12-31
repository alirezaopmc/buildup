import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");
const workspaceRoot = path.resolve(import.meta.dirname, "../..");

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: workspaceRoot,
  devIndicators: false,
  transpilePackages: ["@manovaspace/ui", "@manovaspace/tokens"],
  allowedDevOrigins: ["buildup.demo.manova.space", "127.0.0.1", "172.18.0.1"],
  turbopack: {
    root: workspaceRoot,
  },
  experimental: {
    turbopackMemoryEviction: "auto",
  },
  async rewrites() {
    const apiTarget =
      process.env.API_INTERNAL_URL ??
      `http://${process.env.API_HOST ?? "127.0.0.1"}:${process.env.API_PORT ?? "10076"}`;
    return [
      {
        source: "/api/:path*",
        destination: `${apiTarget}/api/:path*`,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
