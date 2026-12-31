import type { McpTransportType } from "@buildup/shared";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { validateExternalBaseUrl } from "../common/url-guard.js";

export interface WithMcpClientOptions {
  url: string;
  transport: McpTransportType;
  headers?: Record<string, string>;
  allowPrivate?: boolean;
}

export async function withMcpClient<T>(
  options: WithMcpClientOptions,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const validatedUrl = await validateExternalBaseUrl(options.url, {
    allowPrivate: options.allowPrivate ?? false,
  });
  const targetUrl = new URL(validatedUrl);
  const requestInit: RequestInit | undefined =
    options.headers && Object.keys(options.headers).length > 0
      ? { headers: options.headers }
      : undefined;

  const transport =
    options.transport === "sse"
      ? new SSEClientTransport(
          targetUrl,
          requestInit ? { requestInit } : undefined,
        )
      : new StreamableHTTPClientTransport(
          targetUrl,
          requestInit ? { requestInit } : undefined,
        );

  const client = new Client({
    name: "buildup-api",
    version: "0.1.0",
  });

  try {
    await client.connect(transport);
    return await fn(client);
  } finally {
    await client.close().catch(() => undefined);
    await transport.close().catch(() => undefined);
  }
}
