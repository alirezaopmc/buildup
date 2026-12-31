import type { INestApplication } from "@nestjs/common";
import {
  DocumentBuilder,
  type SchemaObject,
  SwaggerModule,
} from "@nestjs/swagger";
import { apiReference } from "@scalar/nestjs-api-reference";
import type { Request, Response } from "express";
import { type ZodType, z } from "zod";

export function zodToOpenApiSchema(schema: ZodType): SchemaObject {
  const jsonSchema = z.toJSONSchema(schema, {
    target: "openapi-3.0",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  delete jsonSchema.$schema;
  return jsonSchema as SchemaObject;
}

export function setupApiDocs(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle("Buildup API")
    .setDescription(
      "Buildup NestJS backend API — JWT Bearer authentication, sessions, and health endpoints.",
    )
    .setVersion("0.1.0")
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description:
          "Paste your accessToken from /api/auth/login or /api/auth/signup",
      },
      "bearer",
    )
    .addTag("System", "Service metadata and health checks")
    .addTag("Auth", "JWT Bearer authentication, profile, and sessions")
    .addTag(
      "LLM Settings",
      "Per-user OpenAI-compatible LLM provider configuration",
    )
    .addTag("Conversations", "Durable conversations and agent run queuing")
    .addTag("Runs", "Agent run status, cancellation, and AG-UI SSE replay")
    .addTag(
      "Browser Sessions",
      "Managed browser sessions, control leases, commands, and artifacts",
    )
    .addTag(
      "Interrupts",
      "Durable human-in-the-loop interrupts and zero-LLM secret delivery",
    )
    .addTag("MCP", "User-scoped MCP server registration and tool permissions")
    .addTag(
      "Internal",
      "Internal worker-to-API endpoints protected by x-worker-secret",
    )
    .addTag("Admin", "Role-protected administrative endpoints")
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const expressApp = app.getHttpAdapter().getInstance();

  const sendOpenApiJson = (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "application/json");
    res.send(document);
  };

  expressApp.get("/docs/openapi.json", sendOpenApiJson);
  expressApp.get("/api/docs/openapi.json", sendOpenApiJson);

  const scalarMiddleware = apiReference({
    content: document,
    theme: "default",
    metaData: {
      title: "Buildup API Reference",
    },
  });

  app.use("/docs", scalarMiddleware);
  app.use("/api/docs", scalarMiddleware);
}
