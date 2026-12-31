import { setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";

export default async function AssistantThreadRedirectPage({
  params,
}: {
  params: Promise<{ locale: string; threadId: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  redirect({ href: "/workspace/agent", locale });
}
