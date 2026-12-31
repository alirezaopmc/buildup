export const DEFAULT_API_PREFIX = "api" as const;

export type ServiceStatus = "ok" | "degraded";

export interface ApiInfoResponse {
  name: string;
  version: string;
  status: ServiceStatus;
}

export interface HealthResponse {
  status: ServiceStatus;
  service: string;
  timestamp: string;
  uptimeSeconds: number;
}

export * from "./agent.js";
export * from "./aggregation.js";
export * from "./api.js";
export * from "./browser.js";
export * from "./domain-pack.js";
export * from "./events.js";
export * from "./interrupts.js";
export * from "./llm-settings.js";
export * from "./mcp.js";
export * from "./viewer.js";
export * from "./widget-spec.js";
