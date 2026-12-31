import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { DemoAgentView } from "@/components/demo-agent/demo-agent-view";

export default function DemoAgentPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = use(params);
  setRequestLocale(locale);

  return <DemoAgentView />;
}
