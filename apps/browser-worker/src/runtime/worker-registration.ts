export type WorkerStatus = "online" | "draining" | "offline";

export interface InternalApiResult {
  ok: boolean;
  status: number | null;
}

export interface WorkerRegistrationClientOptions {
  apiInternalUrl: string;
  internalWorkerSecret: string;
  workerId: string;
  hostname: string;
  advertiseUrl: string;
  maxSessions: number;
  getActiveSessions: () => number;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  logger?: Pick<Console, "log" | "warn">;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;

export class WorkerRegistrationClient {
  private registered = false;
  private inFlight: Promise<boolean> | null = null;
  private readonly requestTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: Pick<Console, "log" | "warn">;
  private readonly registerUrl: string;
  private readonly heartbeatUrl: string;

  constructor(private readonly options: WorkerRegistrationClientOptions) {
    const base = options.apiInternalUrl.replace(/\/+$/, "");
    this.registerUrl = `${base}/internal/browser-workers/register`;
    this.heartbeatUrl = `${base}/internal/browser-workers/${encodeURIComponent(options.workerId)}/heartbeat`;
    this.requestTimeoutMs =
      options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.logger = options.logger ?? console;
  }

  get isRegistered(): boolean {
    return this.registered;
  }

  private async postJson(
    url: string,
    payload: unknown,
  ): Promise<InternalApiResult> {
    try {
      const response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-worker-secret": this.options.internalWorkerSecret,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      });
      if (!response.ok) {
        this.logger.warn(
          `[browser-worker] API call failed (${response.status}): ${url}`,
        );
        return { ok: false, status: response.status };
      }
      return { ok: true, status: response.status };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `[browser-worker] API request error (${url}): ${message}`,
      );
      return { ok: false, status: null };
    }
  }

  private serialize(fn: () => Promise<boolean>): Promise<boolean> {
    const prev = this.inFlight ?? Promise.resolve(true);
    const next = prev.catch(() => false).then(fn);
    this.inFlight = next;
    void next.finally(() => {
      if (this.inFlight === next) {
        this.inFlight = null;
      }
    });
    return next;
  }

  private async performRegister(
    reason: "initial" | "re-register",
  ): Promise<boolean> {
    const res = await this.postJson(this.registerUrl, {
      id: this.options.workerId,
      hostname: this.options.hostname,
      internalUrl: this.options.advertiseUrl,
      maxSessions: this.options.maxSessions,
      activeSessions: this.options.getActiveSessions(),
    });
    if (res.ok) {
      const wasUnregistered = !this.registered;
      this.registered = true;
      if (wasUnregistered) {
        this.logger.log(
          reason === "re-register"
            ? `[browser-worker] re-registered (${this.options.workerId}) with API`
            : `[browser-worker] registered (${this.options.workerId}) with API`,
        );
      }
      return true;
    }
    return false;
  }

  register(): Promise<boolean> {
    return this.serialize(() => this.performRegister("initial"));
  }

  heartbeat(status: WorkerStatus): Promise<boolean> {
    return this.serialize(async () => {
      if (!this.registered) {
        if (status !== "online") {
          return false;
        }
        return this.performRegister("initial");
      }

      const res = await this.postJson(this.heartbeatUrl, {
        status,
        activeSessions: this.options.getActiveSessions(),
      });

      if (res.ok) {
        if (status === "offline") {
          this.registered = false;
        }
        return true;
      }

      if (res.status === 404) {
        this.registered = false;
        if (status === "online") {
          this.logger.warn(
            `[browser-worker] heartbeat returned 404 for ${this.options.workerId}, re-registering...`,
          );
          return this.performRegister("re-register");
        }
      }

      return false;
    });
  }
}
