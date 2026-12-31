import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";

import {
  buildClientMetadata,
  chooseDefaultScopes,
  discoverOAuthMetadata,
  generateOAuthState,
  generatePkcePair,
  parseWwwAuthenticateResourceMetadata,
} from "../src/mcp/mcp-oauth.util.js";

describe("MCP OAuth 2.1 + PKCE utilities", () => {
  it("generates valid S256 PKCE pairs and random states", () => {
    const pkce = generatePkcePair();
    expect(pkce.codeChallengeMethod).toBe("S256");
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(43);
    const expectedChallenge = createHash("sha256")
      .update(pkce.codeVerifier)
      .digest("base64url");
    expect(pkce.codeChallenge).toBe(expectedChallenge);

    const stateA = generateOAuthState();
    const stateB = generateOAuthState();
    expect(stateA.length).toBeGreaterThanOrEqual(43);
    expect(stateA).not.toBe(stateB);
  });

  it("builds a valid Client ID Metadata Document without trailing slashes", () => {
    const meta = buildClientMetadata("https://buildup.demo.manova.space///");
    expect(meta.client_id).toBe(
      "https://buildup.demo.manova.space/api/mcp/oauth/client-metadata",
    );
    expect(meta.client_uri).toBe("https://buildup.demo.manova.space");
    expect(meta.redirect_uris).toEqual([
      "https://buildup.demo.manova.space/api/mcp/oauth/callback",
    ]);
    expect(meta.token_endpoint_auth_method).toBe("none");
    expect(meta.grant_types).toEqual(["authorization_code", "refresh_token"]);
    expect(meta.response_types).toEqual(["code"]);
  });

  it("parses resource_metadata from WWW-Authenticate headers", () => {
    expect(
      parseWwwAuthenticateResourceMetadata(
        'Bearer realm="mcp", resource_metadata="https://mcp.falak.demo.manova.space/.well-known/oauth-protected-resource"',
      ),
    ).toBe(
      "https://mcp.falak.demo.manova.space/.well-known/oauth-protected-resource",
    );
    expect(
      parseWwwAuthenticateResourceMetadata(
        "Bearer resource_metadata=https://example.test/.well-known/oauth-protected-resource, scope=mcp:read",
      ),
    ).toBe("https://example.test/.well-known/oauth-protected-resource");
    expect(parseWwwAuthenticateResourceMetadata("Bearer")).toBeNull();
    expect(parseWwwAuthenticateResourceMetadata(null)).toBeNull();
  });

  it("defaults to read-only scopes when supported", () => {
    expect(chooseDefaultScopes(["mcp:read", "mcp:write"])).toEqual([
      "mcp:read",
    ]);
    expect(chooseDefaultScopes(["data:write", "data:read"])).toEqual([
      "data:read",
    ]);
    expect(chooseDefaultScopes(["custom"])).toEqual(["custom"]);
    expect(
      chooseDefaultScopes(["mcp:read", "mcp:write"], ["mcp:write"]),
    ).toEqual(["mcp:write"]);
    expect(chooseDefaultScopes([])).toEqual([]);
  });

  it("discovers RFC 9728 and RFC 8414 metadata cleanly", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url === "http://127.0.0.1:19999/mcp" && init?.method === "POST") {
        return new Response("Unauthorized", {
          status: 401,
          headers: {
            "www-authenticate":
              'Bearer resource_metadata="http://127.0.0.1:19999/.well-known/oauth-protected-resource"',
          },
        });
      }
      if (
        url === "http://127.0.0.1:19999/.well-known/oauth-protected-resource"
      ) {
        return new Response(
          JSON.stringify({
            resource: "http://127.0.0.1:19999/mcp",
            authorization_servers: ["http://127.0.0.1:19998"],
            scopes_supported: ["mcp:read", "mcp:write"],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (
        url === "http://127.0.0.1:19998/.well-known/oauth-authorization-server"
      ) {
        return new Response(
          JSON.stringify({
            issuer: "http://127.0.0.1:19998",
            authorization_endpoint: "http://127.0.0.1:19998/oauth/authorize",
            token_endpoint: "http://127.0.0.1:19998/oauth/token",
            revocation_endpoint: "http://127.0.0.1:19998/oauth/revoke",
            code_challenge_methods_supported: ["S256"],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("Not found", { status: 404 });
    }) as typeof fetch;

    try {
      const meta = await discoverOAuthMetadata("http://127.0.0.1:19999/mcp", {
        allowPrivate: true,
      });
      expect(meta.resource).toBe("http://127.0.0.1:19999/mcp");
      expect(meta.authorizationServer).toBe("http://127.0.0.1:19998");
      expect(meta.authorizationEndpoint).toBe(
        "http://127.0.0.1:19998/oauth/authorize",
      );
      expect(meta.tokenEndpoint).toBe("http://127.0.0.1:19998/oauth/token");
      expect(meta.revocationEndpoint).toBe(
        "http://127.0.0.1:19998/oauth/revoke",
      );
      expect(meta.scopesSupported).toEqual(["mcp:read", "mcp:write"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
