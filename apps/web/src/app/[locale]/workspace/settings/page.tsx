import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { SettingsPageView } from "@/components/workspace/settings-page-view";

export default function SettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = use(params);
  setRequestLocale(locale);

  return <SettingsPageView />;
}
