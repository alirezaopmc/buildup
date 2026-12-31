import { cookies } from "next/headers";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { LoginForm } from "@/components/auth/login-form";
import { redirect } from "@/i18n/navigation";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "login" });

  return {
    title: t("metaTitle"),
  };
}

export default async function LoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const cookieStore = await cookies();
  if (cookieStore.has("buildup_session")) {
    redirect({ href: "/workspace", locale });
  }

  return (
    <section className="flex min-h-[calc(100dvh-10rem)] w-full items-start justify-center sm:items-center">
      <LoginForm />
    </section>
  );
}
