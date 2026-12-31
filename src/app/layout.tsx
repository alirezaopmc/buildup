import {
  OrbitFontsHead,
  OrbitTokensHead,
  resolveInitialBrandTokens,
} from "@manovaspace/ui/server";
import type { Viewport } from "next";
import { getLocale } from "next-intl/server";

import { PersistentProviders } from "@/app/persistent-providers";

import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1220" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const brandTokens = resolveInitialBrandTokens({
    brandFile: "brand.tokens.json",
  });
  const dir = locale === "fa" ? "rtl" : "ltr";

  return (
    <html lang={locale} dir={dir} suppressHydrationWarning>
      <head>
        <OrbitFontsHead locale={locale} />
      </head>
      <body>
        <OrbitTokensHead tokens={brandTokens} />
        <PersistentProviders brandTokens={brandTokens}>
          {children}
        </PersistentProviders>
      </body>
    </html>
  );
}
