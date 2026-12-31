import { setRequestLocale } from "next-intl/server";
import { Suspense, use } from "react";

import { AgenticChatView } from "@/components/assistant/agentic-chat-view";

export default function AgentPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = use(params);
  setRequestLocale(locale);

  return (
    <Suspense fallback={null}>
      <AgenticChatView />
    </Suspense>
  );
}
