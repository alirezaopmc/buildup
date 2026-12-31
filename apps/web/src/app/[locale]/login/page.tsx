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

const SESSION_COOKIE_NAME = "buildup_session";

function getInternalApiBaseUrl(): string {
  const configured = process.env.API_INTERNAL_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const host = process.env.API_HOST ?? "127.0.0.1";
  const port = process.env.API_PORT ?? "10076";
  return `http://${host}:${port}`;
}

async function hasValidSession(sessionToken: string): Promise<boolean> {
  try {
    const res = await fetch(`${getInternalApiBaseUrl()}/api/auth/me`, {
      headers: {
        Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}`,
      },
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export default async function LoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (sessionToken && (await hasValidSession(sessionToken))) {
    redirect({ href: "/workspace", locale });
  }

  return (
    <section className="flex min-h-[calc(100dvh-10rem)] w-full items-start justify-center sm:items-center">
      <LoginForm />
    </section>
  );
}
