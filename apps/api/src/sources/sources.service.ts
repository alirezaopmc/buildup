import {
  CapabilityQueryResponse,
  LocalizedText,
  SourceManifest,
  SourceSummary,
} from "@buildup/shared";
import { Injectable, NotFoundException } from "@nestjs/common";

import { InMemoryStore } from "../store/in-memory.store.js";
import {
  getFrytoSnapshotTimestamp,
  queryFrytoCapability,
} from "./packs/fryto/adapter.js";
import { getFrytoDoc } from "./packs/fryto/docs.js";
import { FRYTO_MANIFEST, FRYTO_SOURCE_ID } from "./packs/fryto/manifest.js";

export interface SourceDocResponse {
  topic: string;
  title: LocalizedText;
  content: string;
}

@Injectable()
export class SourcesService {
  private readonly lastSyncedAt = getFrytoSnapshotTimestamp();

  constructor(private readonly store: InMemoryStore) {}

  listSources(): SourceSummary[] {
    return [this.buildFrytoSummary()];
  }

  getSource(sourceId: string): SourceSummary {
    this.assertKnownSource(sourceId);
    return this.buildFrytoSummary();
  }

  getManifest(sourceId: string): SourceManifest {
    this.assertKnownSource(sourceId);
    return FRYTO_MANIFEST;
  }

  getDoc(sourceId: string, topic: string): SourceDocResponse {
    this.assertKnownSource(sourceId);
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
    this.assertKnownSource(sourceId);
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

  private assertKnownSource(sourceId: string): void {
    if (sourceId !== FRYTO_SOURCE_ID) {
      throw new NotFoundException(`Source "${sourceId}" not found`);
    }
  }

  private buildFrytoSummary(): SourceSummary {
    return {
      id: FRYTO_MANIFEST.sourceId,
      packId: FRYTO_MANIFEST.packId,
      name: FRYTO_MANIFEST.name,
      baseUrl: FRYTO_MANIFEST.baseUrl,
      authType: FRYTO_MANIFEST.authType,
      status: "snapshot_fallback",
      readOnly: true,
      manifestVersion: FRYTO_MANIFEST.version,
      capabilityCount: FRYTO_MANIFEST.capabilities.length,
      routeCount: FRYTO_MANIFEST.routes.length,
      lastSyncedAt: this.lastSyncedAt,
    };
  }
}
