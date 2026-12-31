import { setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";

export default async function AssistantThreadRedirectPage({
  params,
}: {
  params: Promise<{ locale: string; threadId: string }>;
}) {
  const { locale, threadId } = await params;
  setRequestLocale(locale);

  const trimmed = threadId.trim();
  const href = trimmed
    ? `/workspace/agent?conversation=${encodeURIComponent(trimmed)}`
    : "/workspace/agent";

  redirect({ href, locale });
}
