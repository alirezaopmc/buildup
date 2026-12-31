import { Badge } from "@manovaspace/ui";
import { ChatBubbleLeftIcon, LockIcon, ScaleIcon } from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

import { HomePrimaryCta } from "@/components/home/home-primary-cta";

export default function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = use(params);
  setRequestLocale(locale);

  return <HomeContent isRtl={locale === "fa"} />;
}

function HomeContent({ isRtl }: { isRtl: boolean }) {
  const t = useTranslations("home");

  const previewItems = [
    {
      key: "provider-a",
      label: t("preview.providerALabel"),
      description: t("preview.providerADesc"),
      pct: 62,
      valueLabel: t("preview.providerAValue"),
    },
    {
      key: "provider-b",
      label: t("preview.providerBLabel"),
      description: t("preview.providerBDesc"),
      pct: 38,
      valueLabel: t("preview.providerBValue"),
    },
  ];

  const highlights = [
    {
      key: "readOnly",
      icon: LockIcon,
      title: t("cards.readOnlyTitle"),
      description: t("cards.readOnlyDescription"),
    },
    {
      key: "math",
      icon: ScaleIcon,
      title: t("cards.mathTitle"),
      description: t("cards.mathDescription"),
    },
    {
      key: "pages",
      icon: ChatBubbleLeftIcon,
      title: t("cards.pagesTitle"),
      description: t("cards.pagesDescription"),
    },
  ];

  return (
    <div className="flex flex-col gap-8 sm:gap-12">
      <section className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-10">
        <div className="flex min-w-0 flex-col items-start gap-4 text-start lg:col-span-7">
          <Badge variant="secondary">
            <LockIcon className="size-3.5 shrink-0" aria-hidden />
            <span>{t("badge")}</span>
          </Badge>

          <h1 className="max-w-xl whitespace-pre-line text-start text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-4xl lg:text-[42px]">
            {t("title")}
          </h1>

          <p className="max-w-xl text-start text-sm leading-relaxed text-muted-foreground sm:text-base">
            {t("description")}
          </p>

          <div className="w-full pt-1 sm:w-auto">
            <HomePrimaryCta isRtl={isRtl} />
          </div>
        </div>

        <div className="min-w-0 lg:col-span-5">
          <section className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-sm sm:p-5">
            <div className="flex flex-col gap-2 text-start">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">{t("preview.sampleBadge")}</Badge>
                <Badge variant="warning">{t("preview.snapshotBadge")}</Badge>
              </div>
              <div className="flex flex-col gap-0.5">
                <h2 className="text-sm font-semibold leading-snug text-foreground sm:text-[15px]">
                  {t("preview.title")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t("preview.subtitle")}
                </p>
              </div>
            </div>

            <ol
              aria-label={t("preview.listLabel")}
              className="flex flex-col gap-3"
            >
              {previewItems.map((item) => (
                <li key={item.key} className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <div className="min-w-0 text-start">
                      <div className="truncate text-foreground">
                        {item.label}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {item.description}
                      </div>
                    </div>
                    <span className="shrink-0 font-medium text-foreground tabular-nums">
                      {item.valueLabel}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      aria-hidden="true"
                      className="h-full rounded-full bg-primary"
                      style={{ inlineSize: `${item.pct}%` }}
                    />
                  </div>
                </li>
              ))}
            </ol>

            <div className="flex flex-col gap-1 border-t border-border/60 pt-3 text-start">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-muted-foreground">
                  {t("preview.footerTotalLabel")}
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {t("preview.footerTotalValue")}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {t("preview.footerNote")}
              </p>
            </div>
          </section>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
        {highlights.map((item) => {
          const Icon = item.icon;
          return (
            <section
              key={item.key}
              className="flex flex-col gap-2.5 rounded-2xl border border-border/70 bg-card p-4 text-start text-card-foreground shadow-xs"
            >
              <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-4 shrink-0" aria-hidden />
              </div>
              <h3 className="text-sm font-semibold text-foreground">
                {item.title}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {item.description}
              </p>
            </section>
          );
        })}
      </section>
    </div>
  );
}
