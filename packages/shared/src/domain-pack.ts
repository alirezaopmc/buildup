import { z } from "zod";

export const LocaleSchema = z.enum(["fa", "en"]);
export type Locale = z.infer<typeof LocaleSchema>;

export const LocalizedTextSchema = z.object({
  fa: z.string().min(1),
  en: z.string().min(1),
});
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

export const SourceAuthTypeSchema = z.enum([
  "user_pass",
  "api_key",
  "oauth2",
  "phone_otp",
  "interactive_session",
]);
export type SourceAuthType = z.infer<typeof SourceAuthTypeSchema>;

export const SourceStatusSchema = z.enum([
  "configured",
  "authenticating",
  "live",
  "snapshot_fallback",
  "needs_reauth",
  "degraded",
]);
export type SourceStatus = z.infer<typeof SourceStatusSchema>;

export const DataModeSchema = z.enum(["live", "snapshot"]);
export type DataMode = z.infer<typeof DataModeSchema>;

/**
 * Strictly non-mutating HTTP allowlist enforced by source adapters.
 * `POST` is permitted only when explicitly declared for read-only search/query endpoints.
 */
export const ReadOnlyHttpMethodSchema = z.enum(["GET", "HEAD", "POST"]);
export type ReadOnlyHttpMethod = z.infer<typeof ReadOnlyHttpMethodSchema>;

export const SiteMapRouteSchema = z.object({
  routeId: z.string().min(1),
  pathPattern: z.string().min(1),
  label: LocalizedTextSchema,
  description: z.string().min(1),
  parentRouteId: z.string().min(1).nullable().optional(),
  queryParams: z.array(z.string().min(1)).default([]),
  requiresAuth: z.boolean().default(true),
  backingEndpoints: z.array(z.string().min(1)).default([]),
});
export type SiteMapRoute = z.infer<typeof SiteMapRouteSchema>;

export const CapabilityParameterSchema = z.object({
  name: z.string().min(1),
  type: z.enum(["string", "number", "boolean", "string_array", "date"]),
  description: z.string().min(1),
  required: z.boolean().default(false),
  enumValues: z.array(z.string().min(1)).optional(),
});
export type CapabilityParameter = z.infer<typeof CapabilityParameterSchema>;

export const CapabilityDefinitionSchema = z.object({
  capabilityId: z.string().min(1),
  title: LocalizedTextSchema,
  description: z.string().min(1),
  /** Hard compile-time & runtime lock preventing mutating capabilities. */
  mutating: z.literal(false),
  httpMethod: ReadOnlyHttpMethodSchema.default("GET"),
  endpointPath: z.string().min(1).optional(),
  itemsPath: z.string().min(1).optional(),
  parameters: z.array(CapabilityParameterSchema).default([]),
  recommendedWidgets: z.array(z.string().min(1)).default([]),
  unit: z.string().min(1).optional(),
  cacheTtlSeconds: z.number().int().min(0).default(300),
});
export type CapabilityDefinition = z.infer<typeof CapabilityDefinitionSchema>;

export const SourceDocEntrySchema = z.object({
  topic: z.string().min(1),
  title: LocalizedTextSchema,
  summary: z.string().min(1),
});
export type SourceDocEntry = z.infer<typeof SourceDocEntrySchema>;

export const SourceManifestSchema = z.object({
  sourceId: z.string().min(1),
  packId: z.string().min(1),
  version: z.string().min(1),
  name: LocalizedTextSchema,
  baseUrl: z.string().url(),
  timezone: z.string().min(1).default("Asia/Tehran"),
  defaultCurrency: z.string().min(1).default("TOMAN"),
  authType: SourceAuthTypeSchema,
  readOnly: z.literal(true),
  routes: z.array(SiteMapRouteSchema),
  capabilities: z.array(CapabilityDefinitionSchema),
  docs: z.array(SourceDocEntrySchema),
  examplePrompts: z
    .array(
      z.object({
        prompt: LocalizedTextSchema,
        expectedCapabilityId: z.string().min(1),
        expectedWidgetType: z.string().min(1),
      }),
    )
    .default([]),
});
export type SourceManifest = z.infer<typeof SourceManifestSchema>;
