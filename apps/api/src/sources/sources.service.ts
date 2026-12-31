import {
  CapabilityQueryResponse,
  CreateDynamicSourceRequest,
  LocalizedText,
  SourceManifest,
  SourceSummary,
} from "@buildup/shared";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { validateExternalBaseUrl } from "../common/url-guard.js";
import { AppConfigService } from "../config/config.module.js";
import { InMemoryStore } from "../store/in-memory.store.js";
import { queryFrytoCapability } from "./packs/fryto/adapter.js";
import { getFrytoDoc } from "./packs/fryto/docs.js";
import { FRYTO_MANIFEST, FRYTO_SOURCE_ID } from "./packs/fryto/manifest.js";

export interface SourceDocResponse {
  topic: string;
  title: LocalizedText;
  content: string;
}

function deriveSourceId(baseUrl: string): string {
  const parsed = new URL(baseUrl);
  const slug = parsed.hostname
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug.length >= 2 ? slug : "dynamic-source";
}

@Injectable()
export class SourcesService {
  constructor(
    private readonly store: InMemoryStore,
    private readonly configService: AppConfigService,
  ) {}

  listSources(): SourceSummary[] {
    return this.store.listSources();
  }

  getSource(sourceId: string): SourceSummary {
    const source = this.store.getSource(sourceId);
    if (!source) {
      throw new NotFoundException(`Source "${sourceId}" not found`);
    }
    return source;
  }

  async registerSource(
    input: CreateDynamicSourceRequest,
  ): Promise<SourceSummary> {
    let safeBaseUrl: string;
    try {
      safeBaseUrl = await validateExternalBaseUrl(input.baseUrl, {
        allowPrivate: this.configService.allowPrivateBrowserUrls,
      });
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : "Invalid source baseUrl",
      );
    }

    const id = input.id ?? deriveSourceId(safeBaseUrl);
    const existing = this.store.getSource(id);
    const isFrytoPack = id === FRYTO_SOURCE_ID;

    const summary: SourceSummary = {
      id,
      packId: isFrytoPack ? FRYTO_MANIFEST.packId : input.packId,
      name: input.name,
      baseUrl: safeBaseUrl,
      authType: input.authType,
      status: input.status,
      readOnly: true,
      manifestVersion: isFrytoPack
        ? FRYTO_MANIFEST.version
        : (existing?.manifestVersion ?? "1.0.0"),
      capabilityCount: isFrytoPack
        ? FRYTO_MANIFEST.capabilities.length
        : (existing?.capabilityCount ?? 0),
      routeCount: isFrytoPack
        ? FRYTO_MANIFEST.routes.length
        : (existing?.routeCount ?? 0),
      lastSyncedAt: new Date().toISOString(),
    };

    return this.store.upsertSource(summary);
  }

  getManifest(sourceId: string): SourceManifest {
    if (sourceId === FRYTO_SOURCE_ID) {
      return FRYTO_MANIFEST;
    }
    const source = this.getSource(sourceId);
    return {
      sourceId: source.id,
      packId: source.packId,
      version: source.manifestVersion,
      name: source.name,
      baseUrl: source.baseUrl,
      timezone: "Asia/Tehran",
      defaultCurrency: "TOMAN",
      authType: source.authType,
      readOnly: true,
      routes: [],
      capabilities: [],
      docs: [],
      examplePrompts: [],
    };
  }

  getDoc(sourceId: string, topic: string): SourceDocResponse {
    this.assertKnownFrytoPack(sourceId);
    const decodedTopic = decodeURIComponent(topic);
    const doc = getFrytoDoc(decodedTopic);
    if (!doc) {
      throw new NotFoundException(
        `Doc topic "${decodedTopic}" not found for source "${sourceId}"`,
      );
    }
    return {
      topic: doc.topic,
      title: doc.title,
      content: doc.content,
    };
  }

  queryCapability(
    sourceId: string,
    capabilityId: string,
    params: Record<string, unknown> = {},
    actorUserId: string | null = null,
  ): { response: CapabilityQueryResponse; durationMs: number } {
    this.assertKnownFrytoPack(sourceId);
    const start = performance.now();
    const response = queryFrytoCapability(capabilityId, params);
    const durationMs = Math.max(0, Math.round(performance.now() - start));

    this.store.recordAuditLog({
      userId: actorUserId,
      sourceId: response.sourceId,
      capabilityId: response.capabilityId,
      params,
      dataMode: response.dataMode,
      durationMs,
    });

    return { response, durationMs };
  }

  private assertKnownFrytoPack(sourceId: string): void {
    if (sourceId !== FRYTO_SOURCE_ID) {
      if (this.store.hasSource(sourceId)) {
        throw new NotFoundException(
          `Dynamic source "${sourceId}" does not expose a static pack`,
        );
      }
      throw new NotFoundException(`Source "${sourceId}" not found`);
    }
  }
}
