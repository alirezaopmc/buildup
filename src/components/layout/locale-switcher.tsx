"use client";

import { Button } from "@manovaspace/ui";
import { useTranslations } from "next-intl";

import { usePathname, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

export function LocaleSwitcher({ locale }: { locale: Locale }) {
  const t = useTranslations("locale");
  const router = useRouter();
  const pathname = usePathname();
  const nextLocale: Locale = locale === "fa" ? "en" : "fa";

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={t("label")}
      onClick={() => router.replace(pathname, { locale: nextLocale })}
    >
      {t("switchTo")}
    </Button>
  );
}
