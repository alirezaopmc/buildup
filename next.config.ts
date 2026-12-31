import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@manovaspace/ui", "@manovaspace/tokens"],
  allowedDevOrigins: ["buildup.demo.manova.space", "127.0.0.1", "172.18.0.1"],
  experimental: {
    turbopackMemoryEviction: "auto",
  },
};

export default withNextIntl(nextConfig);
