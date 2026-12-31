import { createHash, randomBytes } from "node:crypto";
import type { McpOAuthClientMetadata } from "@buildup/shared";
import { z } from "zod";

import { validateExternalBaseUrl } from "../common/url-guard.js";

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
}

export interface DiscoveredOAuthMetadata {
  resource: string;
  authorizationServer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint: string | null;
  scopesSupported: string[];
}

export interface OAuthTokenResponse {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
  scopes: string[] | null;
  tokenType: string;
}

const ProtectedResourceMetadataSchema = z.object({
  resource: z.string().url().optional(),
  authorization_servers: z.array(z.string().url()).min(1),
  scopes_supported: z.array(z.string()).optional(),
});

const AuthorizationServerMetadataSchema = z.object({
  issuer: z.string().url().optional(),
  authorization_endpoint: z.string().url(),
  token_endpoint: z.string().url(),
  revocation_endpoint: z.string().url().optional(),
  code_challenge_methods_supported: z.array(z.string()).optional(),
  scopes_supported: z.array(z.string()).optional(),
});

const RawTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.coerce.number().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});

export const MCP_OAUTH_CLIENT_METADATA_PATH = "/api/mcp/oauth/client-metadata";
export const MCP_OAUTH_CALLBACK_PATH = "/api/mcp/oauth/callback";
export const MCP_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export function generatePkcePair(): PkcePair {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: "S256",
  };
}

export function generateOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function buildClientMetadata(
  publicAppUrl: string,
): McpOAuthClientMetadata {
  const baseUrl = publicAppUrl.replace(/\/+$/, "");
  return {
    client_id: `${baseUrl}${MCP_OAUTH_CLIENT_METADATA_PATH}`,
    client_name: "Buildup",
    client_uri: baseUrl,
    redirect_uris: [`${baseUrl}${MCP_OAUTH_CALLBACK_PATH}`],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

export function parseWwwAuthenticateResourceMetadata(
  headerValue: string | null | undefined,
): string | null {
  if (!headerValue) {
    return null;
  }
  const match = /resource_metadata="([^"]+)"/i.exec(headerValue);
  if (match?.[1]) {
    return match[1].trim();
  }
  const unquoted = /resource_metadata=([^\s,]+)/i.exec(headerValue);
  return unquoted?.[1]?.trim() ?? null;
}

export function chooseDefaultScopes(
  supportedScopes: string[],
  requestedScopes?: string[],
): string[] {
  if (requestedScopes && requestedScopes.length > 0) {
    return Array.from(
      new Set(requestedScopes.map((s) => s.trim()).filter(Boolean)),
    );
  }
  if (supportedScopes.includes("mcp:read")) {
    return ["mcp:read"];
  }
  const readLike = supportedScopes.find((scope) => /\bread\b/i.test(scope));
  if (readLike) {
    return [readLike];
  }
  return supportedScopes.length > 0 ? [supportedScopes[0] as string] : [];
}

async function fetchJsonWithSsrfGuard(
  rawUrl: string,
  allowPrivate: boolean,
  timeoutMs = 8_000,
): Promise<unknown> {
  const safeUrl = await validateExternalBaseUrl(rawUrl, { allowPrivate });
  const response = await fetch(safeUrl, {
    method: "GET",
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} from ${new URL(safeUrl).pathname}`,
    );
  }
  return response.json();
}

function assertSafeRedirectUrl(rawUrl: string, allowPrivate: boolean): string {
  const parsed = new URL(rawUrl);
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    allowPrivate &&
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1");
  if (!isHttps && !isLocalHttp) {
    throw new Error(
      `Refusing insecure OAuth authorization endpoint protocol "${parsed.protocol}"`,
    );
  }
  return parsed.toString();
}

export async function probeResourceMetadataUrl(
  serverUrl: string,
  allowPrivate: boolean,
): Promise<string | null> {
  try {
    const safeUrl = await validateExternalBaseUrl(serverUrl, { allowPrivate });
    const response = await fetch(safeUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "buildup-api", version: "0.1.0" },
        },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    return parseWwwAuthenticateResourceMetadata(
      response.headers.get("www-authenticate"),
    );
  } catch {
    return null;
  }
}

export async function discoverOAuthMetadata(
  serverUrl: string,
  options: { allowPrivate: boolean },
): Promise<DiscoveredOAuthMetadata> {
  const safeServerUrl = await validateExternalBaseUrl(serverUrl, {
    allowPrivate: options.allowPrivate,
  });
  const parsedServer = new URL(safeServerUrl);
  const trimmedPath = parsedServer.pathname.replace(/\/+$/, "");

  const prmCandidates: string[] = [];
  const headerPrm = await probeResourceMetadataUrl(
    safeServerUrl,
    options.allowPrivate,
  );
  if (headerPrm) {
    prmCandidates.push(headerPrm);
  }
  if (trimmedPath && trimmedPath !== "/") {
    prmCandidates.push(
      `${parsedServer.origin}/.well-known/oauth-protected-resource${trimmedPath}`,
    );
  }
  prmCandidates.push(
    `${parsedServer.origin}/.well-known/oauth-protected-resource`,
  );

  let prm: z.infer<typeof ProtectedResourceMetadataSchema> | null = null;
  const errors: string[] = [];
  for (const candidate of prmCandidates) {
    try {
      const json = await fetchJsonWithSsrfGuard(
        candidate,
        options.allowPrivate,
      );
      const parsed = ProtectedResourceMetadataSchema.safeParse(json);
      if (parsed.success) {
        prm = parsed.data;
        break;
      }
      errors.push(`${candidate}: invalid protected resource metadata`);
    } catch (err) {
      errors.push(
        `${candidate}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  if (!prm) {
    throw new Error(
      `Could not discover OAuth protected resource metadata for MCP server (${errors.slice(0, 2).join("; ")})`,
    );
  }

  const rawAuthServer = prm.authorization_servers[0] as string;
  const safeAuthServer = await validateExternalBaseUrl(rawAuthServer, {
    allowPrivate: options.allowPrivate,
  });
  const parsedAs = new URL(safeAuthServer);
  const asPath = parsedAs.pathname.replace(/\/+$/, "");
  const asCandidates =
    asPath && asPath !== "/"
      ? [
          `${parsedAs.origin}/.well-known/oauth-authorization-server${asPath}`,
          `${parsedAs.origin}${asPath}/.well-known/oauth-authorization-server`,
          `${parsedAs.origin}/.well-known/openid-configuration${asPath}`,
        ]
      : [
          `${parsedAs.origin}/.well-known/oauth-authorization-server`,
          `${parsedAs.origin}/.well-known/openid-configuration`,
        ];

  let asMeta: z.infer<typeof AuthorizationServerMetadataSchema> | null = null;
  const asErrors: string[] = [];
  for (const candidate of asCandidates) {
    try {
      const json = await fetchJsonWithSsrfGuard(
        candidate,
        options.allowPrivate,
      );
      const parsed = AuthorizationServerMetadataSchema.safeParse(json);
      if (parsed.success) {
        asMeta = parsed.data;
        break;
      }
      asErrors.push(`${candidate}: invalid authorization server metadata`);
    } catch (err) {
      asErrors.push(
        `${candidate}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  if (!asMeta) {
    throw new Error(
      `Could not discover OAuth authorization server metadata (${asErrors.slice(0, 2).join("; ")})`,
    );
  }

  const methods = asMeta.code_challenge_methods_supported;
  if (methods && methods.length > 0 && !methods.includes("S256")) {
    throw new Error("OAuth authorization server does not support PKCE S256");
  }

  const authorizationEndpoint = assertSafeRedirectUrl(
    asMeta.authorization_endpoint,
    options.allowPrivate,
  );
  const tokenEndpoint = await validateExternalBaseUrl(asMeta.token_endpoint, {
    allowPrivate: options.allowPrivate,
  });
  const revocationEndpoint = asMeta.revocation_endpoint
    ? await validateExternalBaseUrl(asMeta.revocation_endpoint, {
        allowPrivate: options.allowPrivate,
      })
    : null;

  return {
    resource: prm.resource ?? safeServerUrl,
    authorizationServer: asMeta.issuer ?? safeAuthServer,
    authorizationEndpoint,
    tokenEndpoint,
    revocationEndpoint,
    scopesSupported: prm.scopes_supported ?? asMeta.scopes_supported ?? [],
  };
}

function parseTokenPayload(payload: unknown): OAuthTokenResponse {
  const parsed = RawTokenResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("OAuth token response missing access_token");
  }
  const scopes = parsed.data.scope
    ? parsed.data.scope
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : null;
  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token ?? null,
    expiresIn: parsed.data.expires_in ?? null,
    scopes,
    tokenType: parsed.data.token_type ?? "Bearer",
  };
}

async function postTokenForm(
  tokenEndpoint: string,
  form: URLSearchParams,
  allowPrivate: boolean,
): Promise<OAuthTokenResponse> {
  const safeEndpoint = await validateExternalBaseUrl(tokenEndpoint, {
    allowPrivate,
  });
  const response = await fetch(safeEndpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: form.toString(),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const json = JSON.parse(text) as {
        error?: unknown;
        error_description?: unknown;
      };
      if (typeof json.error === "string") {
        detail = `${detail}: ${json.error}`;
      }
      if (typeof json.error_description === "string") {
        detail = `${detail} (${json.error_description.slice(0, 160)})`;
      }
    } catch {
      // keep HTTP status only
    }
    throw new Error(detail);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("OAuth token endpoint returned non-JSON response");
  }
  return parseTokenPayload(payload);
}

export async function exchangeAuthorizationCode(params: {
  tokenEndpoint: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  resource: string;
  allowPrivate: boolean;
}): Promise<OAuthTokenResponse> {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    resource: params.resource,
  });
  return postTokenForm(params.tokenEndpoint, form, params.allowPrivate);
}

export async function refreshOAuthToken(params: {
  tokenEndpoint: string;
  refreshToken: string;
  clientId: string;
  resource?: string | null;
  allowPrivate: boolean;
}): Promise<OAuthTokenResponse> {
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: params.refreshToken,
    client_id: params.clientId,
  });
  if (params.resource) {
    form.set("resource", params.resource);
  }
  return postTokenForm(params.tokenEndpoint, form, params.allowPrivate);
}

export async function revokeOAuthToken(params: {
  revocationEndpoint: string;
  token: string;
  clientId: string;
  tokenTypeHint?: "access_token" | "refresh_token";
  allowPrivate: boolean;
}): Promise<void> {
  const safeEndpoint = await validateExternalBaseUrl(
    params.revocationEndpoint,
    { allowPrivate: params.allowPrivate },
  );
  const form = new URLSearchParams({
    token: params.token,
    client_id: params.clientId,
  });
  if (params.tokenTypeHint) {
    form.set("token_type_hint", params.tokenTypeHint);
  }
  await fetch(safeEndpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined);
}
