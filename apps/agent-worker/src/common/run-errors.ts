// Provider errors can include prompts, response bodies and credentials.
// Only persist and publish errors from this allowlist.
export function publicRunError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const status =
    error && typeof error === "object" && "status" in error
      ? error.status
      : undefined;
  if (
    /LLM_CONFIG_REQUIRED|SECRETS_ENCRYPTION_KEY/.test(message) ||
    status === 401 ||
    status === 403 ||
    status === 404
  ) {
    return {
      code: "LLM_CONFIG_REQUIRED",
      message: "Check your model, API URL and API key in Settings.",
    };
  }
  if (status === 429) {
    return {
      code: "RATE_LIMIT",
      message: "The model is busy. Wait a moment and retry.",
    };
  }
  if (message === "INVALID_MODEL_RESPONSE") {
    return {
      code: "INVALID_MODEL_RESPONSE",
      message: "The model returned no usable answer. Please retry.",
    };
  }
  if (
    status === 408 ||
    status === 504 ||
    /timeout|timed out/i.test(message) ||
    (error instanceof Error && error.name === "TimeoutError")
  ) {
    return {
      code: "RUN_TIMEOUT",
      message: "The request timed out. Please retry.",
    };
  }
  return {
    code: "RUN_FAILED",
    message: "The assistant could not finish this request. Please retry.",
  };
}

// Also bound operations that don't honour AbortSignal themselves.
export async function withAbort<T>(
  signal: AbortSignal,
  execute: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([execute(), aborted]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}
