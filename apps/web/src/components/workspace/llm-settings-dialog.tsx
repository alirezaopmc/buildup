"use client";

import type { LlmModelOption, UserLlmSettings } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  toast,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  CheckIcon,
  InformationCircleIcon,
  LockIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { type FormEvent, useCallback, useEffect, useState } from "react";

import { apiClient } from "@/lib/api-client";

const EMPTY_SETTINGS: UserLlmSettings = {
  configured: false,
  baseUrl: null,
  model: null,
  hasApiKey: false,
  apiKeyHint: null,
  modelsDiscoverySupported: null,
  updatedAt: null,
};

type DiscoverFeedback =
  | { kind: "auth-error"; message: string }
  | { kind: "manual-required"; message: string }
  | { kind: "error"; message: string }
  | { kind: "success"; count: number };

export interface LlmSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LlmSettingsDialog({
  open,
  onOpenChange,
}: LlmSettingsDialogProps) {
  const t = useTranslations("llmSettings");

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<UserLlmSettings | null>(null);

  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState("");

  const [discoveredModels, setDiscoveredModels] = useState<LlmModelOption[]>(
    [],
  );
  const [manualModelMode, setManualModelMode] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discoverFeedback, setDiscoverFeedback] =
    useState<DiscoverFeedback | null>(null);

  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [actionError, setActionError] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    setSaveSuccess(false);
    setDiscoverFeedback(null);
    setApiKey("");
    setShowKey(false);
    setDiscoveredModels([]);

    try {
      const data = await apiClient.getLlmSettings();
      setSettings(data);
      setBaseUrl(data.baseUrl ?? "");
      setModel(data.model ?? "");
      setManualModelMode(data.modelsDiscoverySupported === false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) {
      setApiKey("");
      setShowKey(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    setSaveSuccess(false);
    setDiscoverFeedback(null);
    setApiKey("");
    setShowKey(false);
    setDiscoveredModels([]);

    void (async () => {
      try {
        const data = await apiClient.getLlmSettings();
        if (cancelled) return;
        setSettings(data);
        setBaseUrl(data.baseUrl ?? "");
        setModel(data.model ?? "");
        setManualModelMode(data.modelsDiscoverySupported === false);
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : t("loadError"));
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, t]);

  const busy = loading || discovering || saving || removing;
  const hasSavedKey = Boolean(settings?.hasApiKey);
  const canFetchModels =
    !busy && Boolean(baseUrl.trim()) && (Boolean(apiKey.trim()) || hasSavedKey);

  async function handleFetchModels() {
    const trimmedBaseUrl = baseUrl.trim();
    const trimmedKey = apiKey.trim();
    if (!trimmedBaseUrl || (!trimmedKey && !hasSavedKey)) {
      return;
    }

    setDiscovering(true);
    setDiscoverFeedback(null);
    setActionError(null);
    setSaveSuccess(false);

    try {
      const response = await apiClient.discoverLlmModels({
        baseUrl: trimmedBaseUrl,
        apiKey: trimmedKey || undefined,
        useSavedKey: !trimmedKey && hasSavedKey,
      });

      if (response.authValid === false) {
        setDiscoveredModels([]);
        setDiscoverFeedback({
          kind: "auth-error",
          message: response.reason || t("authInvalid"),
        });
        return;
      }

      if (
        response.requiresManualModel ||
        !response.supported ||
        response.models.length === 0
      ) {
        setDiscoveredModels([]);
        setManualModelMode(true);
        setDiscoverFeedback({
          kind: "manual-required",
          message: response.reason || t("manualModelRequired"),
        });
        return;
      }

      setDiscoveredModels(response.models);
      setManualModelMode(false);
      setModel((current) => {
        const trimmed = current.trim();
        if (trimmed && response.models.some((item) => item.id === trimmed)) {
          return trimmed;
        }
        return response.models[0]?.id ?? "";
      });
      setDiscoverFeedback({
        kind: "success",
        count: response.models.length,
      });
    } catch (err) {
      setDiscoveredModels([]);
      setManualModelMode(true);
      setDiscoverFeedback({
        kind: "error",
        message: err instanceof Error ? err.message : t("discoverError"),
      });
    } finally {
      setDiscovering(false);
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(null);
    setSaveSuccess(false);

    const trimmedBaseUrl = baseUrl.trim();
    const trimmedKey = apiKey.trim();
    const trimmedModel = model.trim();

    if (!trimmedBaseUrl) {
      setActionError({
        title: t("saveErrorTitle"),
        message: t("baseUrlRequired"),
      });
      return;
    }

    if (!trimmedKey && !hasSavedKey) {
      setActionError({
        title: t("saveErrorTitle"),
        message: t("apiKeyRequired"),
      });
      return;
    }

    if (!trimmedModel) {
      setActionError({
        title: t("saveErrorTitle"),
        message: t("modelRequired"),
      });
      return;
    }

    setSaving(true);
    try {
      const updated = await apiClient.saveLlmSettings({
        baseUrl: trimmedBaseUrl,
        apiKey: trimmedKey || undefined,
        model: trimmedModel,
      });
      setSettings(updated);
      setBaseUrl(updated.baseUrl ?? trimmedBaseUrl);
      setModel(updated.model ?? trimmedModel);
      setApiKey("");
      setShowKey(false);
      setSaveSuccess(true);
      toast({ title: t("saveSuccess") });
    } catch (err) {
      setActionError({
        title: t("saveErrorTitle"),
        message: err instanceof Error ? err.message : t("saveError"),
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    if (!settings?.configured || busy) return;

    setRemoving(true);
    setActionError(null);
    setSaveSuccess(false);
    setDiscoverFeedback(null);

    try {
      await apiClient.deleteLlmSettings();
      setSettings(EMPTY_SETTINGS);
      setBaseUrl("");
      setApiKey("");
      setShowKey(false);
      setModel("");
      setDiscoveredModels([]);
      setManualModelMode(false);
      toast({ title: t("removeSuccess") });
    } catch (err) {
      setActionError({
        title: t("removeErrorTitle"),
        message: err instanceof Error ? err.message : t("removeError"),
      });
    } finally {
      setRemoving(false);
    }
  }

  const showModelSelect = discoveredModels.length > 0 && !manualModelMode;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{t("title")}</DialogTitle>
            {settings?.configured ? (
              <Badge variant="secondary">{t("configuredBadge")}</Badge>
            ) : null}
          </div>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[70dvh] overflow-y-auto px-0.5 py-1">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-sm text-muted-foreground">
              <Spinner size="md" decorative />
              <span>{t("loading")}</span>
            </div>
          ) : loadError ? (
            <div className="flex flex-col gap-3 py-2">
              <Alert variant="destructive">
                <AlertTriangleIcon className="size-4" aria-hidden />
                <AlertTitle>{t("loadErrorTitle")}</AlertTitle>
                <AlertDescription>{loadError}</AlertDescription>
              </Alert>
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void loadSettings()}
                >
                  {t("retry")}
                </Button>
              </div>
            </div>
          ) : (
            <form
              id="llm-settings-form"
              onSubmit={handleSave}
              noValidate
              className="flex flex-col gap-4"
            >
              {settings && !settings.configured ? (
                <Alert variant="default">
                  <InformationCircleIcon className="size-4" aria-hidden />
                  <AlertDescription>
                    {t("notConfiguredNotice")}
                  </AlertDescription>
                </Alert>
              ) : null}

              {saveSuccess ? (
                <Alert variant="success">
                  <CheckIcon className="size-4" aria-hidden />
                  <AlertDescription>{t("saveSuccess")}</AlertDescription>
                </Alert>
              ) : null}

              {actionError ? (
                <Alert variant="destructive">
                  <AlertTriangleIcon className="size-4" aria-hidden />
                  <AlertTitle>{actionError.title}</AlertTitle>
                  <AlertDescription>{actionError.message}</AlertDescription>
                </Alert>
              ) : null}

              <Field label={t("baseUrlLabel")} htmlFor="llm-base-url" required>
                <Input
                  id="llm-base-url"
                  name="baseUrl"
                  type="url"
                  dir="ltr"
                  autoComplete="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={t("baseUrlPlaceholder")}
                  value={baseUrl}
                  disabled={busy}
                  onChange={(event) => {
                    setBaseUrl(event.target.value);
                    setSaveSuccess(false);
                    setActionError(null);
                    setDiscoverFeedback(null);
                    setDiscoveredModels([]);
                  }}
                />
              </Field>

              <div className="flex flex-col gap-1.5">
                <Field
                  label={t("apiKeyLabel")}
                  htmlFor="llm-api-key"
                  required={!hasSavedKey}
                >
                  <Input
                    id="llm-api-key"
                    name="apiKey"
                    type={showKey ? "text" : "password"}
                    dir="ltr"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={
                      hasSavedKey
                        ? t("apiKeyKeepPlaceholder")
                        : t("apiKeyPlaceholder")
                    }
                    value={apiKey}
                    disabled={busy}
                    onChange={(event) => {
                      setApiKey(event.target.value);
                      setSaveSuccess(false);
                      setActionError(null);
                      setDiscoverFeedback(null);
                    }}
                    endAddon={
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={
                          showKey ? t("hideKeyLabel") : t("showKeyLabel")
                        }
                        aria-pressed={showKey}
                        disabled={busy}
                        onClick={() => setShowKey((prev) => !prev)}
                      >
                        {showKey ? t("hideKey") : t("showKey")}
                      </Button>
                    }
                  />
                </Field>
                {hasSavedKey ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <LockIcon className="size-3.5 shrink-0" aria-hidden />
                    <span>{t("savedKeyHint")}</span>
                    <code dir="ltr" className="text-foreground">
                      {settings?.apiKeyHint ?? "••••"}
                    </code>
                    <span>· {t("keepExistingKeyNote")}</span>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!canFetchModels}
                    onClick={() => void handleFetchModels()}
                  >
                    {discovering ? (
                      <>
                        <Spinner size="sm" decorative />
                        <span>{t("fetchingModels")}</span>
                      </>
                    ) : (
                      <span>{t("fetchModels")}</span>
                    )}
                  </Button>
                </div>

                {discoverFeedback?.kind === "auth-error" ? (
                  <Alert variant="destructive">
                    <AlertTriangleIcon className="size-4" aria-hidden />
                    <AlertTitle>{t("authInvalidTitle")}</AlertTitle>
                    <AlertDescription>
                      {discoverFeedback.message}
                    </AlertDescription>
                  </Alert>
                ) : null}

                {discoverFeedback?.kind === "error" ? (
                  <Alert variant="destructive">
                    <AlertTriangleIcon className="size-4" aria-hidden />
                    <AlertTitle>{t("discoverErrorTitle")}</AlertTitle>
                    <AlertDescription>
                      {discoverFeedback.message}
                    </AlertDescription>
                  </Alert>
                ) : null}

                {discoverFeedback?.kind === "manual-required" ? (
                  <Alert variant="default">
                    <InformationCircleIcon className="size-4" aria-hidden />
                    <AlertTitle>{t("manualModelRequiredTitle")}</AlertTitle>
                    <AlertDescription>
                      {discoverFeedback.message}
                    </AlertDescription>
                  </Alert>
                ) : null}

                {discoverFeedback?.kind === "success" ? (
                  <Alert variant="success">
                    <CheckIcon className="size-4" aria-hidden />
                    <AlertTitle>{t("modelsFoundTitle")}</AlertTitle>
                    <AlertDescription>
                      {t("modelsFoundDescription", {
                        count: discoverFeedback.count,
                      })}
                    </AlertDescription>
                  </Alert>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label
                    htmlFor={
                      showModelSelect ? "llm-model-select" : "llm-model-input"
                    }
                  >
                    {t("modelLabel")}
                  </Label>
                  {discoveredModels.length > 0 ? (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      disabled={busy}
                      onClick={() => setManualModelMode((prev) => !prev)}
                    >
                      {showModelSelect
                        ? t("enterManually")
                        : t("chooseFromList")}
                    </Button>
                  ) : null}
                </div>

                {showModelSelect ? (
                  <Select
                    value={model}
                    onValueChange={(value) => {
                      setModel(value);
                      setSaveSuccess(false);
                      setActionError(null);
                    }}
                    disabled={busy}
                  >
                    <SelectTrigger
                      id="llm-model-select"
                      dir="ltr"
                      className="w-full"
                    >
                      <SelectValue placeholder={t("selectModelPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {discoveredModels.map((option) => (
                        <SelectItem key={option.id} value={option.id} dir="ltr">
                          {option.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="llm-model-input"
                    name="model"
                    type="text"
                    dir="ltr"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={t("modelPlaceholder")}
                    value={model}
                    disabled={busy}
                    onChange={(event) => {
                      setModel(event.target.value);
                      setSaveSuccess(false);
                      setActionError(null);
                    }}
                  />
                )}

                {!showModelSelect && !discoverFeedback ? (
                  <FieldMessage>{t("modelHelper")}</FieldMessage>
                ) : null}
              </div>

              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                <LockIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>{t("securityNote")}</span>
              </p>
            </form>
          )}
        </div>

        <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {!loading && !loadError && settings?.configured ? (
              <Button
                type="button"
                variant="destructive"
                className="w-full sm:w-auto"
                disabled={busy}
                onClick={() => void handleRemove()}
              >
                {removing ? (
                  <>
                    <Spinner size="sm" decorative />
                    <span>{t("removing")}</span>
                  </>
                ) : (
                  <>
                    <TrashIcon className="size-4" aria-hidden />
                    <span>{t("remove")}</span>
                  </>
                )}
              </Button>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <Button
              type="button"
              variant="outline"
              disabled={saving || removing}
              onClick={() => onOpenChange(false)}
            >
              {t("close")}
            </Button>
            {!loading && !loadError ? (
              <Button type="submit" form="llm-settings-form" disabled={busy}>
                {saving ? (
                  <>
                    <Spinner size="sm" decorative />
                    <span>{t("saving")}</span>
                  </>
                ) : (
                  <span>{t("save")}</span>
                )}
              </Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
