import { setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";

export default async function AssistantRedirectPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ prompt?: string | string[] }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const query = await searchParams;
  const rawPrompt = Array.isArray(query.prompt)
    ? query.prompt[0]
    : query.prompt;
  const trimmed = rawPrompt?.trim();
  const href = trimmed
    ? `/workspace/agent?prompt=${encodeURIComponent(trimmed)}`
    : "/workspace/agent";

  redirect({ href, locale });
}
