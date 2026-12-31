"use client";

import { Badge, persianizeDigits } from "@manovaspace/ui";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@manovaspace/ui/experimental";
import { ChevronDownIcon } from "@manovaspace/ui/icons";
import { useLocale } from "next-intl";
import { type ComponentType, type ReactNode, useEffect, useState } from "react";

import { Link } from "@/i18n/navigation";

function formatNavBadge(badge: string | number, locale: string): string {
  const raw = String(badge);
  return locale === "fa" ? persianizeDigits(raw) : raw;
}

export interface NavMenuSubItem {
  key: string;
  href: string;
  label: ReactNode;
  active?: boolean;
  badge?: string | number;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}

const itemBaseClass =
  "flex w-full items-center gap-2.5 rounded-e-md border-s-2 px-3 py-2 text-start text-sm font-medium outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring";

const subItemBaseClass =
  "flex w-full items-center gap-2 rounded-e-md border-s-2 py-2 pe-3 ps-9 text-start text-sm outline-hidden transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring";

function itemStateClass(active: boolean): string {
  return active
    ? "border-primary bg-primary/10 text-foreground"
    : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground";
}

function sectionTriggerStateClass(active: boolean): string {
  return active
    ? "border-transparent text-foreground hover:bg-muted/60"
    : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground";
}

function subItemStateClass(active: boolean): string {
  return active
    ? "border-primary bg-primary/10 font-medium text-foreground"
    : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground";
}

export function NavMenuLink({
  href,
  label,
  icon: Icon,
  active = false,
  badge,
  onNavigate,
}: {
  href: string;
  label: ReactNode;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  active?: boolean;
  badge?: string | number;
  onNavigate?: () => void;
}) {
  const locale = useLocale();
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`${itemBaseClass} ${itemStateClass(active)}`}
    >
      {Icon ? (
        <Icon
          className={`size-4 shrink-0 ${active ? "text-primary" : ""}`}
          aria-hidden
        />
      ) : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge !== undefined ? (
        <Badge variant="neutral">{formatNavBadge(badge, locale)}</Badge>
      ) : null}
    </Link>
  );
}

export function NavMenuAction({
  label,
  icon: Icon,
  active = false,
  onClick,
}: {
  label: ReactNode;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${itemBaseClass} cursor-pointer ${itemStateClass(active)}`}
    >
      {Icon ? (
        <Icon
          className={`size-4 shrink-0 ${active ? "text-primary" : ""}`}
          aria-hidden
        />
      ) : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

export function NavMenuSubAction({
  label,
  icon: Icon,
  onClick,
}: {
  label: ReactNode;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${subItemBaseClass} cursor-pointer ${subItemStateClass(false)}`}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden /> : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

export function NavMenuSection({
  label,
  icon: Icon,
  active = false,
  defaultOpen = false,
  items,
  action,
  onNavigate,
}: {
  label: ReactNode;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  active?: boolean;
  defaultOpen?: boolean;
  items: NavMenuSubItem[];
  action?: ReactNode;
  onNavigate?: () => void;
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(defaultOpen || active);

  useEffect(() => {
    if (active) {
      setOpen(true);
    }
  }, [active]);

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col">
      <CollapsibleTrigger
        type="button"
        className={`${itemBaseClass} cursor-pointer ${sectionTriggerStateClass(active)}`}
      >
        {Icon ? (
          <Icon
            className={`size-4 shrink-0 ${active ? "text-primary" : ""}`}
            aria-hidden
          />
        ) : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronDownIcon
          className={`size-4 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </CollapsibleTrigger>

      <CollapsibleContent>
        <ul className="mt-0.5 flex flex-col gap-0.5 pb-1">
          {items.map((sub) => {
            const SubIcon = sub.icon;
            return (
              <li key={sub.key}>
                <Link
                  href={sub.href}
                  onClick={onNavigate}
                  aria-current={sub.active ? "page" : undefined}
                  className={`${subItemBaseClass} ${subItemStateClass(Boolean(sub.active))}`}
                >
                  {SubIcon ? (
                    <SubIcon
                      className={`size-3.5 shrink-0 ${sub.active ? "text-primary" : ""}`}
                      aria-hidden
                    />
                  ) : null}
                  <span className="min-w-0 flex-1 truncate">{sub.label}</span>
                  {sub.badge !== undefined ? (
                    <Badge variant="neutral">
                      {formatNavBadge(sub.badge, locale)}
                    </Badge>
                  ) : null}
                </Link>
              </li>
            );
          })}
          {action ? <li>{action}</li> : null}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
