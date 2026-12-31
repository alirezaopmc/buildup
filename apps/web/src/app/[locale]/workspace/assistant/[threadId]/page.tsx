import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { AssistantView } from "@/components/workspace/assistant-view";

export default function AssistantThreadPage({
  params,
}: {
  params: Promise<{ locale: string; threadId: string }>;
}) {
  const { locale, threadId } = use(params);
  setRequestLocale(locale);

  return <AssistantView threadId={decodeURIComponent(threadId)} />;
}
