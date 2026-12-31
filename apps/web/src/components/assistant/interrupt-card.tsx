"use client";

import type {
  AgentInterrupt,
  InterruptField,
  SecretInterruptResponseResult,
} from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  Checkbox,
  Field,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  CheckIcon,
  InformationCircleIcon,
  LockIcon,
  XMarkIcon,
} from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { type FormEvent, useMemo, useState } from "react";

import {
  ApiError,
  cancelInterrupt,
  respondInterrupt,
  respondSecretInterrupt,
} from "@/lib/api-client";

export interface InterruptCardProps {
  interrupt: AgentInterrupt;
  onUpdated: (interrupt: AgentInterrupt) => void;
  onSecretResult?: (result: SecretInterruptResponseResult) => void;
}

const SECRET_TYPES = new Set<AgentInterrupt["type"]>(["credential", "otp"]);

function buildDefaultFields(interrupt: AgentInterrupt): InterruptField[] {
  if (interrupt.inputSchema.fields && interrupt.inputSchema.fields.length > 0) {
    return interrupt.inputSchema.fields;
  }
  if (interrupt.type === "credential") {
    return [
      {
        name: "username",
        label: "Username / Email",
        type: "text",
        required: true,
      },
      {
        name: "password",
        label: "Password",
        type: "password",
        required: true,
      },
    ];
  }
  if (interrupt.type === "otp") {
    return [
      {
        name: "otp",
        label: "One-time code (OTP)",
        type: "otp",
        required: true,
      },
    ];
  }
  return [];
}

function getStatusBadgeVariant(
  status: AgentInterrupt["status"],
): "default" | "success" | "warning" | "danger" | "neutral" | "outline" {
  switch (status) {
    case "pending":
      return "warning";
    case "validating":
    case "resuming":
      return "neutral";
    case "resolved":
    case "completed":
      return "success";
    case "rejected":
    case "cancelled":
    case "expired":
    case "failed":
      return "danger";
    default:
      return "outline";
  }
}

export function InterruptCard({
  interrupt,
  onUpdated,
  onSecretResult,
}: InterruptCardProps) {
  const t = useTranslations("assistant.interrupts");

  const isSecret = SECRET_TYPES.has(interrupt.type);
  const fields = useMemo(() => buildDefaultFields(interrupt), [interrupt]);
  const choices = interrupt.inputSchema.choices ?? [];

  const [questionAnswer, setQuestionAnswer] = useState("");
  const [selectedChoice, setSelectedChoice] = useState(choices[0] ?? "");
  const [formValues, setFormValues] = useState<
    Record<string, string | boolean>
  >(() => {
    const initial: Record<string, string | boolean> = {};
    for (const field of fields) {
      initial[field.name] =
        field.type === "boolean"
          ? false
          : field.type === "select"
            ? (field.options?.[0] ?? "")
            : "";
    }
    return initial;
  });
  const [revealedSecrets, setRevealedSecrets] = useState<
    Record<string, boolean>
  >({});

  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secretResult, setSecretResult] =
    useState<SecretInterruptResponseResult | null>(null);

  const busy = submitting || cancelling;
  const isPending = interrupt.status === "pending";
  const getLocalizedFieldLabel = (field: InterruptField): string => {
    if (isSecret) {
      if (field.name === "username" && /^username$/i.test(field.label)) {
        return t("fieldLabels.username");
      }
      if (field.name === "password" && /^password$/i.test(field.label)) {
        return t("fieldLabels.password");
      }
      if (field.name === "otp" && /^one-time code/i.test(field.label)) {
        return t("fieldLabels.otp");
      }
    }
    return field.label;
  };

  function clearSecretInputs() {
    setFormValues((prev) => {
      const next = { ...prev };
      for (const field of fields) {
        if (isSecret || field.type === "password" || field.type === "otp") {
          next[field.name] = "";
        }
      }
      return next;
    });
    setRevealedSecrets({});
  }

  async function handleStandardSubmit(response: Record<string, unknown>) {
    if (isSecret || busy || !isPending) return;
    setSubmitting(true);
    setError(null);
    try {
      const updated = await respondInterrupt(interrupt.id, { response });
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("submitError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSecretSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isSecret || busy || !isPending) return;

    const secretFields: Record<string, string> = {};
    for (const field of fields) {
      const raw = formValues[field.name];
      const value = typeof raw === "string" ? raw : "";
      if (field.required && !value.trim()) {
        setError(t("requiredField", { field: getLocalizedFieldLabel(field) }));
        return;
      }
      if (value.length > 0) {
        secretFields[field.name] = value;
      }
    }

    if (Object.keys(secretFields).length === 0) {
      setError(t("secretEmptyError"));
      return;
    }

    setSubmitting(true);
    setError(null);
    setSecretResult(null);

    try {
      const result = await respondSecretInterrupt(interrupt.id, {
        fields: secretFields,
        submit: true,
      });
      // Immediately clear sensitive inputs from React state after submission.
      clearSecretInputs();
      setSecretResult(result);
      onSecretResult?.(result);
      onUpdated({
        ...interrupt,
        status: result.status,
      });
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 410 || err.status === 409)
      ) {
        clearSecretInputs();
        setError(
          err.status === 410
            ? t("sessionUnavailableError")
            : err.message || t("secretSubmitError"),
        );
        onUpdated({
          ...interrupt,
          status: err.status === 410 ? "failed" : interrupt.status,
        });
      } else {
        setError(err instanceof Error ? err.message : t("secretSubmitError"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSecret) {
      await handleSecretSubmit(event);
      return;
    }

    if (interrupt.type === "question") {
      if (!questionAnswer.trim()) {
        setError(t("answerRequired"));
        return;
      }
      await handleStandardSubmit({ answer: questionAnswer.trim() });
      return;
    }

    if (interrupt.type === "choice") {
      if (!selectedChoice) {
        setError(t("choiceRequired"));
        return;
      }
      await handleStandardSubmit({ choice: selectedChoice });
      return;
    }

    if (interrupt.type === "form") {
      const response: Record<string, unknown> = {};
      for (const field of fields) {
        const value = formValues[field.name];
        if (field.type === "boolean") {
          response[field.name] = Boolean(value);
        } else if (field.type === "number") {
          const text = typeof value === "string" ? value.trim() : "";
          if (field.required && !text) {
            setError(
              t("requiredField", { field: getLocalizedFieldLabel(field) }),
            );
            return;
          }
          if (text) {
            const num = Number(text);
            if (!Number.isFinite(num)) {
              setError(
                t("invalidNumber", { field: getLocalizedFieldLabel(field) }),
              );
              return;
            }
            response[field.name] = num;
          }
        } else {
          const text = typeof value === "string" ? value.trim() : "";
          if (field.required && !text) {
            setError(
              t("requiredField", { field: getLocalizedFieldLabel(field) }),
            );
            return;
          }
          if (text) {
            response[field.name] = text;
          }
        }
      }
      await handleStandardSubmit(response);
      return;
    }

    if (
      interrupt.type === "browser_takeover" ||
      interrupt.type === "browser_resume"
    ) {
      await handleStandardSubmit({ resumed: true });
    }
  }

  async function handleCancel() {
    if (busy || !isPending) return;
    setCancelling(true);
    setError(null);
    try {
      const updated = await cancelInterrupt(interrupt.id);
      clearSecretInputs();
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cancelError"));
    } finally {
      setCancelling(false);
    }
  }

  const formId = `interrupt-form-${interrupt.id}`;
  const usesFormSubmit =
    isSecret ||
    interrupt.type === "question" ||
    interrupt.type === "choice" ||
    interrupt.type === "form" ||
    interrupt.type === "browser_takeover" ||
    interrupt.type === "browser_resume";

  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {isSecret ? (
              <LockIcon
                className="size-4 shrink-0 text-status-warning"
                aria-hidden
              />
            ) : (
              <InformationCircleIcon
                className="size-4 shrink-0 text-primary"
                aria-hidden
              />
            )}
            <h3 className="text-sm font-semibold leading-snug text-foreground">
              {interrupt.title}
            </h3>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <Badge variant="outline">{t(`types.${interrupt.type}`)}</Badge>
            <Badge variant={getStatusBadgeVariant(interrupt.status)}>
              {t(`statuses.${interrupt.status}`)}
            </Badge>
          </div>
        </div>
        {interrupt.description ? (
          <CardDescription>{interrupt.description}</CardDescription>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {interrupt.inputSchema.actionSummary ? (
          <Alert variant="default">
            <div className="flex items-start gap-2.5">
              <InformationCircleIcon
                className="mt-0.5 size-4 shrink-0"
                aria-hidden
              />
              <AlertDescription className="min-w-0 flex-1">
                {interrupt.inputSchema.actionSummary}
              </AlertDescription>
            </div>
          </Alert>
        ) : null}

        {interrupt.inputSchema.targetUrl ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{t("targetUrl")}:</span>
            <code
              dir="ltr"
              className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 text-foreground"
            >
              {interrupt.inputSchema.targetUrl}
            </code>
          </div>
        ) : null}

        {isSecret && isPending ? (
          <Alert variant="warning">
            <div className="flex items-start gap-2.5">
              <LockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <AlertTitle>{t("secretNoticeTitle")}</AlertTitle>
                <AlertDescription>
                  {t("secretNoticeDescription")}
                </AlertDescription>
              </div>
            </div>
          </Alert>
        ) : null}

        {secretResult ? (
          <Alert
            variant={
              secretResult.outcome === "authentication_success"
                ? "success"
                : secretResult.outcome === "authentication_failed"
                  ? "destructive"
                  : "warning"
            }
          >
            <div className="flex items-start gap-2.5">
              {secretResult.outcome === "authentication_success" ? (
                <CheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              ) : (
                <AlertTriangleIcon
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden
                />
              )}
              <div className="min-w-0 flex-1">
                <AlertTitle>{t(`outcomes.${secretResult.outcome}`)}</AlertTitle>
                <AlertDescription>{secretResult.message}</AlertDescription>
              </div>
            </div>
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <div className="flex items-start gap-2.5">
              <AlertTriangleIcon
                className="mt-0.5 size-4 shrink-0"
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <AlertTitle>{t("errorTitle")}</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </div>
            </div>
          </Alert>
        ) : null}

        {isPending && usesFormSubmit ? (
          <form
            id={formId}
            onSubmit={(event) => void handleFormSubmit(event)}
            noValidate
            className="flex flex-col gap-3"
          >
            {interrupt.type === "question" ? (
              <Field
                label={t("answerLabel")}
                htmlFor={`interrupt-question-${interrupt.id}`}
                required
              >
                <Input
                  id={`interrupt-question-${interrupt.id}`}
                  value={questionAnswer}
                  disabled={busy}
                  placeholder={t("answerPlaceholder")}
                  onChange={(event) => {
                    setQuestionAnswer(event.target.value);
                    setError(null);
                  }}
                />
              </Field>
            ) : null}

            {interrupt.type === "choice" ? (
              <Field
                label={t("choiceLabel")}
                htmlFor={`interrupt-choice-${interrupt.id}`}
                required
              >
                <Select
                  value={selectedChoice}
                  onValueChange={(value) => {
                    setSelectedChoice(value);
                    setError(null);
                  }}
                  disabled={busy}
                >
                  <SelectTrigger
                    id={`interrupt-choice-${interrupt.id}`}
                    className="w-full"
                  >
                    <SelectValue placeholder={t("choicePlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {choices.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            {(interrupt.type === "form" || isSecret) && fields.length > 0 ? (
              <div className="flex flex-col gap-3">
                {fields.map((field) => {
                  const fieldId = `interrupt-${interrupt.id}-${field.name}`;
                  const isMaskedField =
                    field.type === "password" ||
                    field.type === "otp" ||
                    (isSecret && field.type !== "boolean");
                  const isRevealed = Boolean(revealedSecrets[field.name]);
                  const rawValue = formValues[field.name];
                  const strValue = typeof rawValue === "string" ? rawValue : "";

                  if (field.type === "boolean") {
                    return (
                      <div key={field.name} className="flex items-center gap-2">
                        <Checkbox
                          id={fieldId}
                          checked={Boolean(rawValue)}
                          disabled={busy}
                          onCheckedChange={(checked) => {
                            setFormValues((prev) => ({
                              ...prev,
                              [field.name]: checked === true,
                            }));
                            setError(null);
                          }}
                        />
                        <Label htmlFor={fieldId}>{field.label}</Label>
                      </div>
                    );
                  }

                  if (field.type === "select") {
                    return (
                      <Field
                        key={field.name}
                        label={field.label}
                        htmlFor={fieldId}
                        required={field.required}
                      >
                        <Select
                          value={strValue}
                          disabled={busy}
                          onValueChange={(value) => {
                            setFormValues((prev) => ({
                              ...prev,
                              [field.name]: value,
                            }));
                            setError(null);
                          }}
                        >
                          <SelectTrigger id={fieldId} className="w-full">
                            <SelectValue
                              placeholder={field.placeholder ?? ""}
                            />
                          </SelectTrigger>
                          <SelectContent>
                            {(field.options ?? []).map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                    );
                  }

                  return (
                    <Field
                      key={field.name}
                      label={getLocalizedFieldLabel(field)}
                      htmlFor={fieldId}
                      required={field.required}
                    >
                      <Input
                        id={fieldId}
                        name={field.name}
                        type={
                          isMaskedField
                            ? isRevealed
                              ? "text"
                              : "password"
                            : field.type === "number"
                              ? "number"
                              : "text"
                        }
                        dir={
                          isMaskedField || field.type === "number"
                            ? "ltr"
                            : undefined
                        }
                        autoComplete={
                          field.type === "otp"
                            ? "one-time-code"
                            : isMaskedField
                              ? "new-password"
                              : "off"
                        }
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder={field.placeholder}
                        value={strValue}
                        disabled={busy}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setFormValues((prev) => ({
                            ...prev,
                            [field.name]: nextValue,
                          }));
                          setError(null);
                        }}
                        endAddon={
                          isMaskedField ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled={busy}
                              aria-label={
                                isRevealed ? t("hideValue") : t("showValue")
                              }
                              aria-pressed={isRevealed}
                              onClick={() =>
                                setRevealedSecrets((prev) => ({
                                  ...prev,
                                  [field.name]: !prev[field.name],
                                }))
                              }
                            >
                              {isRevealed ? t("hide") : t("show")}
                            </Button>
                          ) : undefined
                        }
                      />
                    </Field>
                  );
                })}
              </div>
            ) : null}

            {interrupt.type === "browser_takeover" ||
            interrupt.type === "browser_resume" ? (
              <p className="text-xs text-muted-foreground">
                {t("browserHint")}
              </p>
            ) : null}
          </form>
        ) : null}
      </CardContent>

      {isPending ? (
        <CardFooter className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void handleCancel()}
          >
            {cancelling ? (
              <Spinner size="sm" decorative />
            ) : (
              <XMarkIcon className="size-4" aria-hidden />
            )}
            <span>{cancelling ? t("cancelling") : t("cancel")}</span>
          </Button>

          {interrupt.type === "approval" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => void handleStandardSubmit({ approved: false })}
              >
                {submitting ? <Spinner size="sm" decorative /> : null}
                <span>{t("reject")}</span>
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={busy}
                onClick={() => void handleStandardSubmit({ approved: true })}
              >
                {submitting ? (
                  <Spinner size="sm" decorative />
                ) : (
                  <CheckIcon className="size-4" aria-hidden />
                )}
                <span>{t("approve")}</span>
              </Button>
            </div>
          ) : (
            <Button type="submit" form={formId} size="sm" disabled={busy}>
              {submitting ? <Spinner size="sm" decorative /> : null}
              <span>
                {submitting
                  ? t("submitting")
                  : isSecret
                    ? t("submitSecret")
                    : interrupt.type === "browser_takeover" ||
                        interrupt.type === "browser_resume"
                      ? t("continueAgent")
                      : t("submit")}
              </span>
            </Button>
          )}
        </CardFooter>
      ) : null}
    </Card>
  );
}
