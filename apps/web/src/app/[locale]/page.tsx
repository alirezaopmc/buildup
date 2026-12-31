import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@manovaspace/ui";
import {
  ClipboardDocumentListIcon,
  CpuChipIcon,
  GlobeAltIcon,
} from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

export default function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = use(params);
  setRequestLocale(locale);

  return <HomeContent />;
}

function HomeContent() {
  const t = useTranslations("home");

  const highlights = [
    {
      key: "stack",
      icon: CpuChipIcon,
      title: t("cards.stackTitle"),
      description: t("cards.stackDescription"),
    },
    {
      key: "docs",
      icon: ClipboardDocumentListIcon,
      title: t("cards.docsTitle"),
      description: t("cards.docsDescription"),
    },
    {
      key: "env",
      icon: GlobeAltIcon,
      title: t("cards.envTitle"),
      description: t("cards.envDescription"),
    },
  ];

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col items-start gap-4">
        <Badge variant="secondary">{t("badge")}</Badge>
        <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          {t("title")}
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
          {t("description")}
        </p>
      </section>

      <Alert>
        <AlertTitle>{t("statusTitle")}</AlertTitle>
        <AlertDescription>{t("statusDescription")}</AlertDescription>
      </Alert>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {highlights.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.key}>
              <CardHeader>
                <Icon
                  className="mb-2 size-5 text-muted-foreground"
                  aria-hidden
                />
                <CardTitle>{item.title}</CardTitle>
                <CardDescription>{item.description}</CardDescription>
              </CardHeader>
            </Card>
          );
        })}
      </section>
    </div>
  );
}
