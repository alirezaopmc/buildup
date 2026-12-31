export class SessionMutex {
  private readonly tails = new Map<string, Promise<void>>();

  async runExclusive<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(sessionId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const nextTail = previous.then(() => current);
    this.tails.set(sessionId, nextTail);

    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(sessionId) === nextTail) {
        this.tails.delete(sessionId);
      }
    }
  }

  delete(sessionId: string): void {
    this.tails.delete(sessionId);
  }
}
