import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { BrowserSessionManager } from "../src/runtime/browser-session-manager.js";
import { SessionMutex } from "../src/runtime/session-mutex.js";

let fixtureServer: http.Server;
let fixtureUrl: string;
let manager: BrowserSessionManager;
let restrictedManager: BrowserSessionManager;

beforeAll(async () => {
  fixtureServer = http.createServer((req, res) => {
    if (req.url === "/set-cookie") {
      res.writeHead(200, {
        "Content-Type": "text/html",
        "Set-Cookie": "sid=cookie-isolated; Path=/",
      });
      res.end(
        "<html><head><title>Cookie Page</title></head><body><h1>Cookie Set</h1></body></html>",
      );
      return;
    }
    if (req.url === "/check-cookie") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(
        `<html><head><title>Check</title></head><body><pre id="c">${req.headers.cookie ?? ""}</pre></body></html>`,
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
      <html>
        <head><title>Fixture Home</title></head>
        <body>
          <h1>Buildup Fixture</h1>
          <label for="name-input">Name</label>
          <input id="name-input" type="text" placeholder="Enter name" />
          <button id="submit-btn" onclick="document.getElementById('out').textContent = 'Hello ' + document.getElementById('name-input').value">Submit</button>
          <p id="out"></p>
        </body>
      </html>
    `);
  });

  await new Promise<void>((resolve) =>
    fixtureServer.listen(0, "127.0.0.1", resolve),
  );
  const addr = fixtureServer.address() as AddressInfo;
  fixtureUrl = `http://127.0.0.1:${addr.port}`;

  manager = new BrowserSessionManager({
    maxSessions: 4,
    maxPagesPerSession: 3,
    allowPrivateBrowserUrls: true,
  });
  await manager.start();

  restrictedManager = new BrowserSessionManager({
    maxSessions: 2,
    maxPagesPerSession: 2,
    allowPrivateBrowserUrls: false,
  });
  await restrictedManager.start();
}, 30_000);

afterAll(async () => {
  await manager?.closeAll();
  await restrictedManager?.closeAll();
  await new Promise<void>((resolve) => fixtureServer?.close(() => resolve()));
});

describe("Phase 2 browser-worker runtime", () => {
  it("serializes concurrent commands per session with FIFO SessionMutex", async () => {
    const mutex = new SessionMutex();
    const order: string[] = [];

    const first = mutex.runExclusive("s1", async () => {
      order.push("1-start");
      await new Promise((r) => setTimeout(r, 40));
      order.push("1-end");
      return 1;
    });
    const second = mutex.runExclusive("s1", async () => {
      order.push("2-start");
      order.push("2-end");
      return 2;
    });

    const results = await Promise.all([first, second]);
    expect(results).toEqual([1, 2]);
    expect(order).toEqual(["1-start", "1-end", "2-start", "2-end"]);
  });

  it("isolates cookies across concurrent BrowserContexts", async () => {
    const sA = randomUUID();
    const sB = randomUUID();
    try {
      await manager.createSession({
        sessionId: sA,
        userId: randomUUID(),
        conversationId: randomUUID(),
        controlOwner: "agent",
        leaseVersion: 1,
        initialUrl: `${fixtureUrl}/set-cookie`,
      });
      await manager.createSession({
        sessionId: sB,
        userId: randomUUID(),
        conversationId: randomUUID(),
        controlOwner: "agent",
        leaseVersion: 1,
        initialUrl: `${fixtureUrl}/check-cookie`,
      });

      const resA = await manager.executeCommand({
        sessionId: sA,
        commandId: "c-a1",
        actor: "agent",
        action: "navigate",
        payload: { url: `${fixtureUrl}/check-cookie` },
        leaseVersion: 1,
      });
      expect(resA.status).toBe("completed");
      const treeA = await manager.executeCommand({
        sessionId: sA,
        commandId: "c-a2",
        actor: "agent",
        action: "get_accessibility_tree",
        payload: {},
        leaseVersion: 1,
      });
      expect(String(treeA.result?.tree ?? "")).toContain("sid=cookie-isolated");

      const treeB = await manager.executeCommand({
        sessionId: sB,
        commandId: "c-b1",
        actor: "agent",
        action: "get_accessibility_tree",
        payload: {},
        leaseVersion: 1,
      });
      expect(String(treeB.result?.tree ?? "")).not.toContain(
        "sid=cookie-isolated",
      );
    } finally {
      await manager.closeSession(sA);
      await manager.closeSession(sB);
    }
  }, 20_000);

  it("supports multi-tab management, interactive actions, and screenshot capture", async () => {
    const sId = randomUUID();
    try {
      await manager.createSession({
        sessionId: sId,
        userId: randomUUID(),
        conversationId: randomUUID(),
        controlOwner: "agent",
        leaseVersion: 1,
        initialUrl: fixtureUrl,
      });

      const fill = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-fill",
        actor: "agent",
        action: "fill",
        payload: { selector: "#name-input", value: "Buildup" },
        leaseVersion: 1,
      });
      expect(fill.status).toBe("completed");

      const click = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-click",
        actor: "agent",
        action: "click",
        payload: { selector: "#submit-btn" },
        leaseVersion: 1,
      });
      expect(click.status).toBe("completed");

      const tree = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-tree",
        actor: "agent",
        action: "get_accessibility_tree",
        payload: {},
        leaseVersion: 1,
      });
      expect(String(tree.result?.tree ?? "")).toContain("Hello Buildup");

      const shot = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-shot",
        actor: "agent",
        action: "screenshot",
        payload: { fullPage: false },
        leaseVersion: 1,
      });
      expect(shot.status).toBe("completed");
      expect((shot.screenshotBase64 ?? "").length).toBeGreaterThan(100);

      // Open a second tab
      const tab2 = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-tab2",
        actor: "agent",
        action: "switch_page",
        payload: { createNew: true, url: `${fixtureUrl}/check-cookie` },
        leaseVersion: 1,
      });
      expect(tab2.status).toBe("completed");
      const newPageId = String(tab2.result?.pageId ?? "");

      const listed = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-list",
        actor: "agent",
        action: "list_pages",
        payload: {},
        leaseVersion: 1,
      });
      const pages = Array.isArray(listed.result?.pages)
        ? listed.result.pages
        : [];
      expect(pages.length).toBe(2);

      const closed = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-close",
        actor: "agent",
        action: "close_page",
        payload: { pageId: newPageId },
        leaseVersion: 1,
      });
      expect(closed.status).toBe("completed");
    } finally {
      await manager.closeSession(sId);
    }
  }, 20_000);

  it("enforces leaseVersion and controlOwner on mutating commands", async () => {
    const sId = randomUUID();
    try {
      await manager.createSession({
        sessionId: sId,
        userId: randomUUID(),
        conversationId: randomUUID(),
        controlOwner: "agent",
        leaseVersion: 1,
        initialUrl: fixtureUrl,
      });

      const userDenied = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-u-denied",
        actor: "user",
        action: "click",
        payload: { selector: "#submit-btn" },
        leaseVersion: 1,
      });
      expect(userDenied.status).toBe("rejected");

      await manager.updateLease(sId, "user", 2);

      const staleAgent = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-stale",
        actor: "agent",
        action: "click",
        payload: { selector: "#submit-btn" },
        leaseVersion: 1,
      });
      expect(staleAgent.status).toBe("rejected");

      const agentDenied = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-a-denied",
        actor: "agent",
        action: "click",
        payload: { selector: "#submit-btn" },
        leaseVersion: 2,
      });
      expect(agentDenied.status).toBe("rejected");

      const userAllowed = await manager.executeCommand({
        sessionId: sId,
        commandId: "cmd-u-ok",
        actor: "user",
        action: "click",
        payload: { selector: "#submit-btn" },
        leaseVersion: 2,
      });
      expect(userAllowed.status).toBe("completed");
    } finally {
      await manager.closeSession(sId);
    }
  }, 20_000);

  it("blocks SSRF navigation to loopback and cloud metadata endpoints", async () => {
    const sId = randomUUID();
    try {
      await restrictedManager.createSession({
        sessionId: sId,
        userId: randomUUID(),
        conversationId: randomUUID(),
        controlOwner: "agent",
        leaseVersion: 1,
      });

      const loopback = await restrictedManager.executeCommand({
        sessionId: sId,
        commandId: "cmd-ssrf-1",
        actor: "agent",
        action: "navigate",
        payload: { url: fixtureUrl },
        leaseVersion: 1,
      });
      expect(loopback.status).toBe("rejected");

      const metadata = await restrictedManager.executeCommand({
        sessionId: sId,
        commandId: "cmd-ssrf-2",
        actor: "agent",
        action: "navigate",
        payload: { url: "http://169.254.169.254/latest/meta-data" },
        leaseVersion: 1,
      });
      expect(metadata.status).toBe("rejected");
    } finally {
      await restrictedManager.closeSession(sId);
    }
  }, 20_000);
});
