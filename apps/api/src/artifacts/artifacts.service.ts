import { randomUUID } from "node:crypto";
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { BrowserArtifact, BrowserArtifactType } from "@buildup/shared";
import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";

import { decryptSecret, encryptSecret } from "../common/crypto.js";
import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import {
  type BrowserArtifactRow,
  browserArtifacts,
  browserSessions,
} from "../db/schema.js";

const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;

export interface PutArtifactInput {
  sessionId: string;
  type: BrowserArtifactType;
  buffer: Buffer;
  contentType: string;
  extension: string;
  expiresInSeconds?: number;
}

export interface PutArtifactResult {
  artifact: BrowserArtifact;
  signedUrl: string;
}

export interface SignedArtifactUrlResponse {
  artifactId: string;
  url: string;
  expiresInSeconds: number;
}

function isBucketNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const candidate = err as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.$metadata?.httpStatusCode === 404 ||
    candidate.name === "NotFound" ||
    candidate.name === "NoSuchBucket"
  );
}

function isBucketAlreadyExistsError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const candidate = err as { name?: string };
  return (
    candidate.name === "BucketAlreadyOwnedByYou" ||
    candidate.name === "BucketAlreadyExists"
  );
}

function toBrowserArtifact(row: BrowserArtifactRow): BrowserArtifact {
  return {
    id: row.id,
    sessionId: row.sessionId,
    type: row.type as BrowserArtifactType,
    objectStorageKey: row.objectStorageKey,
    contentType: row.contentType,
    size: row.size,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
  };
}

@Injectable()
export class ArtifactsService implements OnModuleDestroy {
  private readonly logger = new Logger(ArtifactsService.name);
  private readonly s3Client: S3Client;
  private readonly bucket: string;
  private bucketReadyPromise: Promise<void> | null = null;

  constructor(
    private readonly configService: AppConfigService,
    private readonly dbService: DbService,
  ) {
    this.bucket = configService.s3Bucket;

    const clientConfig: S3ClientConfig = {
      region: configService.s3Region,
      forcePathStyle: configService.s3ForcePathStyle,
    };
    if (configService.s3Endpoint) {
      clientConfig.endpoint = configService.s3Endpoint;
    }
    if (configService.s3AccessKeyId && configService.s3SecretAccessKey) {
      clientConfig.credentials = {
        accessKeyId: configService.s3AccessKeyId,
        secretAccessKey: configService.s3SecretAccessKey,
      };
    }

    this.s3Client = new S3Client(clientConfig);
  }

  onModuleDestroy(): void {
    this.s3Client.destroy();
  }

  private requireEncryptionKey(): string {
    const key = this.configService.secretsEncryptionKey?.trim();
    if (!key) {
      throw new InternalServerErrorException(
        "SECRETS_ENCRYPTION_KEY is not configured",
      );
    }
    return key;
  }

  async ensureBucket(): Promise<void> {
    if (!this.bucketReadyPromise) {
      this.bucketReadyPromise = (async () => {
        try {
          await this.s3Client.send(
            new HeadBucketCommand({ Bucket: this.bucket }),
          );
        } catch (err) {
          if (!isBucketNotFoundError(err)) {
            throw err;
          }
          try {
            await this.s3Client.send(
              new CreateBucketCommand({ Bucket: this.bucket }),
            );
            this.logger.log(`Created artifact bucket "${this.bucket}"`);
          } catch (createErr) {
            if (!isBucketAlreadyExistsError(createErr)) {
              throw createErr;
            }
          }
        }
      })().catch((err) => {
        this.bucketReadyPromise = null;
        throw err;
      });
    }
    await this.bucketReadyPromise;
  }

  async putArtifact(input: PutArtifactInput): Promise<PutArtifactResult> {
    await this.ensureBucket();

    const cleanExt = input.extension.replace(/^\.+/, "");
    const key = `sessions/${input.sessionId}/${input.type}/${randomUUID()}.${cleanExt}`;

    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: input.buffer,
        ContentType: input.contentType,
      }),
    );

    const expiresAt =
      input.expiresInSeconds && input.expiresInSeconds > 0
        ? new Date(Date.now() + input.expiresInSeconds * 1000)
        : null;

    const [row] = await this.dbService.db
      .insert(browserArtifacts)
      .values({
        sessionId: input.sessionId,
        type: input.type,
        objectStorageKey: key,
        contentType: input.contentType,
        size: input.buffer.byteLength,
        expiresAt,
      })
      .returning();

    if (!row) {
      throw new InternalServerErrorException(
        "Failed to persist browser artifact metadata",
      );
    }

    const signedUrl = await getSignedUrl(
      this.s3Client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
      { expiresIn: DEFAULT_SIGNED_URL_TTL_SECONDS },
    );

    return {
      artifact: toBrowserArtifact(row),
      signedUrl,
    };
  }

  async putEncryptedStorageState(
    sessionId: string,
    storageStateJson: string,
  ): Promise<{ key: string }> {
    const encryptionKey = this.requireEncryptionKey();
    await this.ensureBucket();

    const encrypted = encryptSecret(storageStateJson, encryptionKey);
    const key = `sessions/${sessionId}/storage-state/${randomUUID()}.enc`;

    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: Buffer.from(encrypted, "utf8"),
        ContentType: "application/octet-stream",
      }),
    );

    return { key };
  }

  async getEncryptedStorageState(key: string): Promise<string> {
    const encryptionKey = this.requireEncryptionKey();
    const response = await this.s3Client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );

    if (!response.Body) {
      throw new NotFoundException("Stored browser state body is empty");
    }

    const encoded = await response.Body.transformToString("utf8");
    return decryptSecret(encoded, encryptionKey);
  }

  private async assertSessionOwnership(
    userId: string,
    sessionId: string,
  ): Promise<void> {
    const [session] = await this.dbService.db
      .select({ id: browserSessions.id })
      .from(browserSessions)
      .where(
        and(
          eq(browserSessions.id, sessionId),
          eq(browserSessions.userId, userId),
        ),
      )
      .limit(1);

    if (!session) {
      throw new NotFoundException("Browser session not found");
    }
  }

  async listSessionArtifacts(
    userId: string,
    sessionId: string,
  ): Promise<BrowserArtifact[]> {
    await this.assertSessionOwnership(userId, sessionId);

    const rows = await this.dbService.db
      .select()
      .from(browserArtifacts)
      .where(eq(browserArtifacts.sessionId, sessionId))
      .orderBy(desc(browserArtifacts.createdAt));

    return rows.map(toBrowserArtifact);
  }

  async getSignedArtifactUrl(
    userId: string,
    sessionId: string,
    artifactId: string,
    expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
  ): Promise<SignedArtifactUrlResponse> {
    await this.assertSessionOwnership(userId, sessionId);

    const [artifact] = await this.dbService.db
      .select()
      .from(browserArtifacts)
      .where(
        and(
          eq(browserArtifacts.id, artifactId),
          eq(browserArtifacts.sessionId, sessionId),
        ),
      )
      .limit(1);

    if (!artifact) {
      throw new NotFoundException("Browser artifact not found");
    }

    const url = await getSignedUrl(
      this.s3Client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: artifact.objectStorageKey,
      }),
      { expiresIn: expiresInSeconds },
    );

    return {
      artifactId: artifact.id,
      url,
      expiresInSeconds,
    };
  }
}
