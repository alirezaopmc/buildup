"use client";

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Field,
  FieldMessage,
  Input,
  Spinner,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  ChartBarIcon,
  LockIcon,
} from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { useRouter } from "@/i18n/navigation";

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function LoginForm() {
  const t = useTranslations("login");
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const trimmedEmail = email.trim();
    let hasError = false;

    if (!trimmedEmail) {
      setEmailError(t("emailRequired"));
      hasError = true;
    } else if (!isValidEmail(trimmedEmail)) {
      setEmailError(t("emailInvalid"));
      hasError = true;
    } else {
      setEmailError(null);
    }

    if (!password) {
      setPasswordError(t("passwordRequired"));
      hasError = true;
    } else {
      setPasswordError(null);
    }

    if (hasError) {
      return;
    }

    setIsSubmitting(true);
    let succeeded = false;
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          email: trimmedEmail,
          password,
        }),
      });

      if (res.ok) {
        succeeded = true;
        router.replace("/workspace");
        return;
      }

      if (res.status === 400 || res.status === 401) {
        setFormError(t("invalidCredentials"));
      } else {
        setFormError(t("networkError"));
      }
    } catch {
      setFormError(t("networkError"));
    } finally {
      if (!succeeded) {
        setIsSubmitting(false);
      }
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col items-stretch gap-5 pt-4 sm:pt-8">
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <ChartBarIcon className="size-5" aria-hidden />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-foreground">
          {t("title")}
        </h1>
        <p className="max-w-xs text-xs leading-relaxed text-muted-foreground sm:text-sm">
          {t("subtitle")}
        </p>
      </div>

      <section className="w-full rounded-2xl border border-border/70 bg-card p-5 text-card-foreground shadow-xs">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-4"
        >
          {formError ? (
            <Alert variant="destructive">
              <div className="flex items-start gap-2.5">
                <AlertTriangleIcon
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <AlertTitle>{t("errorTitle")}</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </div>
              </div>
            </Alert>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Field label={t("emailLabel")} htmlFor="login-email" required>
              <Input
                id="login-email"
                name="email"
                type="email"
                dir="ltr"
                size="touch"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={t("emailPlaceholder")}
                value={email}
                aria-invalid={Boolean(emailError) || undefined}
                aria-describedby={emailError ? "login-email-error" : undefined}
                disabled={isSubmitting}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (emailError) {
                    setEmailError(null);
                  }
                }}
              />
            </Field>
            {emailError ? (
              <FieldMessage id="login-email-error" variant="error">
                {emailError}
              </FieldMessage>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Field label={t("passwordLabel")} htmlFor="login-password" required>
              <Input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                dir="ltr"
                size="touch"
                autoComplete="current-password"
                placeholder={t("passwordPlaceholder")}
                value={password}
                aria-invalid={Boolean(passwordError) || undefined}
                aria-describedby={
                  passwordError ? "login-password-error" : undefined
                }
                disabled={isSubmitting}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (passwordError) {
                    setPasswordError(null);
                  }
                }}
                endAddon={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={
                      showPassword
                        ? t("hidePasswordLabel")
                        : t("showPasswordLabel")
                    }
                    aria-pressed={showPassword}
                    disabled={isSubmitting}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? t("hidePassword") : t("showPassword")}
                  </Button>
                }
              />
            </Field>
            {passwordError ? (
              <FieldMessage id="login-password-error" variant="error">
                {passwordError}
              </FieldMessage>
            ) : null}
          </div>

          <Button
            type="submit"
            size="touch"
            className="mt-1 w-full"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Spinner size="sm" decorative />
                <span>{t("submitting")}</span>
              </>
            ) : (
              <span>{t("submit")}</span>
            )}
          </Button>
        </form>
      </section>

      <div className="flex items-start justify-center gap-2 px-2 text-center text-xs leading-relaxed text-muted-foreground">
        <LockIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>{t("readOnlyNote")}</span>
      </div>
    </div>
  );
}
