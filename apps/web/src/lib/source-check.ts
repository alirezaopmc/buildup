import type { SourceCheckResponse } from "@buildup/shared";
import { toast } from "@manovaspace/ui";

type SourceTranslate = (
  key: "reconnectError" | "checkLiveSuccess" | "checkNeedsAuth",
  values?: Record<string, string | number>,
) => string;

/**
 * Displays consistent toast feedback for a source connectivity check result.
 */
export function notifySourceCheckResult(
  result: SourceCheckResponse | null,
  t: SourceTranslate,
): void {
  if (!result) {
    toast({ variant: "destructive", title: t("reconnectError") });
    return;
  }
  if (result.reachable && result.source.status === "live") {
    toast({ title: t("checkLiveSuccess", { latency: result.latencyMs }) });
  } else if (result.source.status === "needs_reauth") {
    toast({ variant: "destructive", title: t("checkNeedsAuth") });
  } else {
    toast({
      variant: "destructive",
      title: result.error ?? t("reconnectError"),
    });
  }
}
