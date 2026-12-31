import { z } from "zod";

export const LlmModelOptionSchema = z.object({
  id: z.string().min(1),
  ownedBy: z.string().optional(),
});
export type LlmModelOption = z.infer<typeof LlmModelOptionSchema>;

export const DiscoverLlmModelsRequestSchema = z.object({
  baseUrl: z.string().trim().min(1).max(500),
  apiKey: z.string().trim().min(1).max(4096).optional(),
  useSavedKey: z.boolean().optional(),
});
export type DiscoverLlmModelsRequest = z.infer<
  typeof DiscoverLlmModelsRequestSchema
>;

export const DiscoverLlmModelsResponseSchema = z.object({
  supported: z.boolean(),
  requiresManualModel: z.boolean(),
  authValid: z.boolean().optional(),
  models: z.array(LlmModelOptionSchema),
  reason: z.string().optional(),
});
export type DiscoverLlmModelsResponse = z.infer<
  typeof DiscoverLlmModelsResponseSchema
>;

export const SaveUserLlmSettingsRequestSchema = z.object({
  baseUrl: z.string().trim().min(1).max(500),
  apiKey: z.string().trim().min(1).max(4096).optional(),
  model: z.string().trim().min(1).max(200),
});
export type SaveUserLlmSettingsRequest = z.infer<
  typeof SaveUserLlmSettingsRequestSchema
>;

export const UserLlmSettingsSchema = z.object({
  configured: z.boolean(),
  serverFallbackConfigured: z.boolean().optional(),
  baseUrl: z.string().nullable(),
  model: z.string().nullable(),
  hasApiKey: z.boolean(),
  apiKeyHint: z.string().nullable(),
  modelsDiscoverySupported: z.boolean().nullable(),
  updatedAt: z.string().nullable(),
});
export type UserLlmSettings = z.infer<typeof UserLlmSettingsSchema>;
