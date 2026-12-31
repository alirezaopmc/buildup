"use client";

import type { SourceAuthType, SourceSummary } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Checkbox,
  Field,
  FieldMessage,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@manovaspace/ui";
import { ResponsiveSheet } from "@manovaspace/ui/experimental";
import { AlertTriangleIcon, LockIcon } from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { isValidHttpUrl, normalizeSourceUrlInput } from "@/lib/source-prompts";

import { useWorkspace } from "./workspace-context";

export function AddSourceDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (source: SourceSummary) => void;
}) {
  const t = useTranslations("sources");
  const tCommon = useTranslations("common");
  const { addSource, openAgentForSource } = useWorkspace();

  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [authType, setAuthType] = useState<SourceAuthType>("user_pass");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [connectWithAgent, setConnectWithAgent] = useState(true);
  const [nameError, setNameError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const needsUserPass = authType === "user_pass";

  function resetForm() {
    setName("");
    setBaseUrl("");
    setAuthType("user_pass");
    setUsername("");
    setPassword("");
    setShowPassword(false);
    setConnectWithAgent(true);
    setNameError(null);
    setUrlError(null);
    setUsernameError(null);
    setPasswordError(null);
    setSubmitError(null);
  }

  function closeDialog() {
    if (submitting) return;
    resetForm();
    onOpenChange(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    const rawUrl = baseUrl.trim();
    const normalizedUrl = normalizeSourceUrlInput(rawUrl);
    let invalid = false;

    setSubmitError(null);

    if (!trimmedName) {
      setNameError(t("form.nameRequired"));
      invalid = true;
    } else {
      setNameError(null);
    }

    if (!rawUrl) {
      setUrlError(t("form.urlRequired"));
      invalid = true;
    } else if (!isValidHttpUrl(rawUrl)) {
      setUrlError(t("form.urlInvalid"));
      invalid = true;
    } else {
      setUrlError(null);
    }

    const trimmedUsername = username.trim();
    if (needsUserPass) {
      if (!trimmedUsername) {
        setUsernameError(t("form.usernameRequired"));
        invalid = true;
      } else {
        setUsernameError(null);
      }
      if (!password) {
        setPasswordError(t("form.passwordRequired"));
        invalid = true;
      } else {
        setPasswordError(null);
      }
    } else {
      setUsernameError(null);
      setPasswordError(null);
    }

    if (invalid || submitting) return;

    setSubmitting(true);
    const { source: created, error } = await addSource(
      {
        name: {
          fa: trimmedName,
          en: trimmedName,
        },
        baseUrl: normalizedUrl,
        authType,
        status: "configured",
        packId: "web-dynamic",
        ...(needsUserPass
          ? {
              credentials: {
                username: trimmedUsername,
                password,
              },
            }
          : {}),
      },
      { suppressErrorToast: true },
    );
    setSubmitting(false);

    if (!created) {
      setSubmitError(error ?? t("form.submitErrorFallback"));
      return;
    }

    const shouldLaunchAgent = connectWithAgent;

    resetForm();
    onOpenChange(false);
    onCreated?.(created);

    if (shouldLaunchAgent) {
      openAgentForSource(created);
    }
  }

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(next) => {
        if (!submitting) {
          onOpenChange(next);
          if (!next) resetForm();
        }
      }}
      presentation="modal"
      title={t("form.title")}
      description={t("form.description")}
      closeLabel={tCommon("close")}
      className="sm:max-w-md"
      footer={
        <div className="flex flex-col-reverse gap-2 px-1 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={closeDialog}
          >
            {tCommon("cancel")}
          </Button>
          <Button type="submit" form="add-source-form" disabled={submitting}>
            {submitting ? (
              <>
                <Spinner size="sm" decorative />
                <span>{t("form.submitting")}</span>
              </>
            ) : (
              <span>
                {connectWithAgent
                  ? t("form.submitAndConnect")
                  : t("form.submit")}
              </span>
            )}
          </Button>
        </div>
      }
    >
      <form
        id="add-source-form"
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-col gap-4"
      >
        {submitError ? (
          <Alert variant="destructive">
            <div className="flex items-start gap-2.5">
              <AlertTriangleIcon
                className="mt-0.5 size-4 shrink-0"
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <AlertTitle>{t("form.submitErrorTitle")}</AlertTitle>
                <AlertDescription>{submitError}</AlertDescription>
              </div>
            </div>
          </Alert>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Field label={t("form.nameLabel")} htmlFor="source-name" required>
            <Input
              id="source-name"
              value={name}
              placeholder={t("form.namePlaceholder")}
              disabled={submitting}
              aria-invalid={Boolean(nameError) || undefined}
              onChange={(event) => {
                setName(event.target.value);
                if (nameError) setNameError(null);
                if (submitError) setSubmitError(null);
              }}
              autoFocus
            />
          </Field>
          {nameError ? (
            <FieldMessage variant="error">{nameError}</FieldMessage>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <Field label={t("form.urlLabel")} htmlFor="source-url" required>
            <Input
              id="source-url"
              type="url"
              dir="ltr"
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              value={baseUrl}
              placeholder={t("form.urlPlaceholder")}
              disabled={submitting}
              aria-invalid={Boolean(urlError) || undefined}
              onChange={(event) => {
                setBaseUrl(event.target.value);
                if (urlError) setUrlError(null);
                if (submitError) setSubmitError(null);
              }}
            />
          </Field>
          {urlError ? (
            <FieldMessage variant="error">{urlError}</FieldMessage>
          ) : (
            <FieldMessage>{t("form.urlHint")}</FieldMessage>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="source-auth-type">{t("form.authTypeLabel")}</Label>
          <Select
            value={authType}
            onValueChange={(value) => {
              const next = value as SourceAuthType;
              setAuthType(next);
              if (next !== "user_pass") {
                setUsername("");
                setPassword("");
                setShowPassword(false);
                setUsernameError(null);
                setPasswordError(null);
              }
            }}
            disabled={submitting}
          >
            <SelectTrigger id="source-auth-type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="user_pass">
                {t("authTypes.user_pass")}
              </SelectItem>
              <SelectItem value="phone_otp">
                {t("authTypes.phone_otp")}
              </SelectItem>
              <SelectItem value="interactive_session">
                {t("authTypes.interactive_session")}
              </SelectItem>
              <SelectItem value="api_key">{t("authTypes.api_key")}</SelectItem>
              <SelectItem value="oauth2">{t("authTypes.oauth2")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {needsUserPass ? (
          <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/25 p-3">
            <div className="flex flex-col gap-1.5">
              <Field
                label={t("form.usernameLabel")}
                htmlFor="source-username"
                required
              >
                <Input
                  id="source-username"
                  name="sourceUsername"
                  type="text"
                  dir="ltr"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  placeholder={t("form.usernamePlaceholder")}
                  disabled={submitting}
                  aria-invalid={Boolean(usernameError) || undefined}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (usernameError) setUsernameError(null);
                    if (submitError) setSubmitError(null);
                  }}
                />
              </Field>
              {usernameError ? (
                <FieldMessage variant="error">{usernameError}</FieldMessage>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Field
                label={t("form.passwordLabel")}
                htmlFor="source-password"
                required
              >
                <Input
                  id="source-password"
                  name="sourcePassword"
                  type={showPassword ? "text" : "password"}
                  dir="ltr"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={password}
                  placeholder={t("form.passwordPlaceholder")}
                  disabled={submitting}
                  aria-invalid={Boolean(passwordError) || undefined}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (passwordError) setPasswordError(null);
                    if (submitError) setSubmitError(null);
                  }}
                  endAddon={
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={submitting}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword
                        ? t("form.hidePassword")
                        : t("form.showPassword")}
                    </Button>
                  }
                />
              </Field>
              {passwordError ? (
                <FieldMessage variant="error">{passwordError}</FieldMessage>
              ) : null}
            </div>

            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
              <LockIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{t("form.credentialsSecurityNote")}</span>
            </p>
          </div>
        ) : null}

        <div className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/30 p-3">
          <Checkbox
            id="source-connect-agent"
            checked={connectWithAgent}
            disabled={submitting}
            onCheckedChange={(checked) => setConnectWithAgent(checked === true)}
          />
          <Label htmlFor="source-connect-agent" className="cursor-pointer">
            <span className="text-xs leading-relaxed font-normal text-foreground">
              {t("form.launchAgentAfterAdd")}
            </span>
          </Label>
        </div>
      </form>
    </ResponsiveSheet>
  );
}
