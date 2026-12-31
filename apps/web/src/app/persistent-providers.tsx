"use client";

import type { ResolvedBrandTokens } from "@manovaspace/tokens/runtime";
import {
  ThemeColorSync,
  ThemeProvider,
  Toaster,
  TokenProvider,
} from "@manovaspace/ui";
import type { ReactNode } from "react";

export function PersistentProviders({
  children,
  brandTokens,
}: {
  children: ReactNode;
  brandTokens: ResolvedBrandTokens;
}) {
  return (
    <TokenProvider brandTokens={brandTokens} overridePath="/brand.tokens.json">
      <ThemeProvider>
        <ThemeColorSync />
        <Toaster />
        {children}
      </ThemeProvider>
    </TokenProvider>
  );
}
