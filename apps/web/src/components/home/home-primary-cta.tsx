"use client";

import { Button } from "@manovaspace/ui";
import { ArrowLeftIcon, ArrowRightIcon } from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Link } from "@/i18n/navigation";
import { apiClient } from "@/lib/api-client";

export function HomePrimaryCta({ isRtl }: { isRtl: boolean }) {
  const t = useTranslations("home");
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(() => {
        if (active) setSignedIn(true);
      })
      .catch(() => {
        // Signed-out visitors stay on the Sign in CTA.
      });
    return () => {
      active = false;
    };
  }, []);

  const CtaIcon = isRtl ? ArrowLeftIcon : ArrowRightIcon;

  return (
    <Button asChild size="lg" className="w-full sm:w-auto">
      <Link href={signedIn ? "/workspace" : "/login"}>
        <span>{signedIn ? t("secondaryAction") : t("primaryAction")}</span>
        <CtaIcon className="size-4 shrink-0" aria-hidden />
      </Link>
    </Button>
  );
}
