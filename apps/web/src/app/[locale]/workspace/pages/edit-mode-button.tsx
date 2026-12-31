"use client";

import { Button } from "@manovaspace/ui";
import { SlidersIcon } from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";

export function EditModeButton({
  editing,
  onToggle,
}: {
  editing: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("common");
  return (
    <Button
      type="button"
      variant={editing ? "secondary" : "outline"}
      size="sm"
      onClick={onToggle}
    >
      <SlidersIcon className="size-3.5" aria-hidden />
      <span>{editing ? t("confirm") : t("edit")}</span>
    </Button>
  );
}
