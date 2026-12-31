import { Badge, persianizeDigits } from "@manovaspace/ui";
import {
  BoltIcon,
  ChartBarIcon,
  ChatBubbleLeftIcon,
  GlobeAltIcon,
  LockIcon,
  ScaleIcon,
} from "@manovaspace/ui/icons";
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

  const workflowSteps = [
    {
      key: "connect",
      icon: GlobeAltIcon,
      title: t("workflow.step1Title"),
      description: t("workflow.step1Desc"),
    },
    {
      key: "agent",
      icon: BoltIcon,
      title: t("workflow.step2Title"),
      description: t("workflow.step2Desc"),
    },
    {
      key: "dashboard",
      icon: ChartBarIcon,
      title: t("workflow.step3Title"),
      description: t("workflow.step3Desc"),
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
            <div className="flex flex-col gap-1 text-start">
              <h2 className="text-sm font-semibold leading-snug text-foreground sm:text-[15px]">
                {t("workflow.title")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {t("workflow.subtitle")}
              </p>
            </div>

            <ol className="flex flex-col gap-3">
              {workflowSteps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <li
                    key={step.key}
                    className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/25 p-3 text-start"
                  >
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="size-4" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                        <span className="tabular-nums text-muted-foreground">
                          {isRtl ? persianizeDigits(index + 1) : index + 1}.
                        </span>
                        <span>{step.title}</span>
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {step.description}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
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
