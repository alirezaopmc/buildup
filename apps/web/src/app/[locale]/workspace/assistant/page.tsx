import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { AgenticChatView } from "@/components/assistant/agentic-chat-view";

export default function AssistantPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = use(params);
  setRequestLocale(locale);

  return <AgenticChatView />;
}
