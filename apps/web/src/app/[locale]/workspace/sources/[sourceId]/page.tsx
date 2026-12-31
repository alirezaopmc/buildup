import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { SourceInspectorView } from "@/components/workspace/source-inspector-view";

export default function SourceInspectorPage({
  params,
}: {
  params: Promise<{ locale: string; sourceId: string }>;
}) {
  const { locale, sourceId } = use(params);
  setRequestLocale(locale);

  return (
    <SourceInspectorView
      sourceId={decodeURIComponent(sourceId)}
      syncTabWithUrl
    />
  );
}
