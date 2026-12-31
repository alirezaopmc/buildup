import { redactRecord } from "@buildup/shared";

export type StructuredLogLevel = "info" | "warn" | "error";

export interface TraceContext {
  requestId?: string;
  traceparent?: string;
}

export function logStructured(
  level: StructuredLogLevel,
  event: string,
  fields?: Record<string, unknown>,
  trace?: TraceContext,
): void {
  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...(trace?.requestId ? { requestId: trace.requestId } : {}),
    ...(trace?.traceparent ? { traceparent: trace.traceparent } : {}),
    ...(fields ? { fields: redactRecord(fields) } : {}),
  };

  const line = `${JSON.stringify(entry)}\n`;
  if (level === "error") {
    process.stderr.write(line);
  } else {
    process.stdout.write(line);
  }
}
