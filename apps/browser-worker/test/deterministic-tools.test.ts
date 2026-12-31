import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { BrowserSessionManager } from "../src/runtime/browser-session-manager.js";

let server: http.Server;
let baseUrl: string;
let manager: BrowserSessionManager;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url?.startsWith("/api/transactions")) {
      const authed = (req.headers.cookie ?? "").includes("demo_sid=ok");
      if (!authed) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          items: [
            { date: "1405/10/08", amount: 5_680_000, kind: "in" },
            { date: "1405/10/09", amount: 4_500_000, kind: "in" },
          ],
          meta: { total: 2 },
        }),
      );
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Set-Cookie": "demo_sid=ok; Path=/",
    });
    res.end(`
      <html>
        <head><title>Transactions</title></head>
        <body>
          <table>
            <thead>
              <tr><th>تاریخ</th><th>نوع</th><th>مبلغ</th></tr>
            </thead>
            <tbody>
              <tr><td>۱۴۰۵/۱۰/۰۸</td><td>دریافتی</td><td>۵٬۶۸۰٬۰۰۰ تومان</td></tr>
              <tr><td>۱۴۰۵/۱۰/۰۹</td><td>دریافتی</td><td>۴٬۵۰۰٬۰۰۰ تومان</td></tr>
            </tbody>
          </table>
          <div>۱–۲ از ۲</div>
          <script>
            fetch('/api/transactions?page=1&token=secret-value').catch(() => {});
          </script>
        </body>
      </html>
    `);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;

  manager = new BrowserSessionManager({
    maxSessions: 2,
    maxPagesPerSession: 2,
    allowPrivateBrowserUrls: true,
  });
  await manager.start();
}, 30_000);

afterAll(async () => {
  await manager?.closeAll();
  await new Promise<void>((resolve) => server?.close(() => resolve()));
});

describe("browser-worker deterministic tools", () => {
  it("captures JSON endpoints, extracts HTML tables, fetches JSON with cookies, and blocks unapproved origins", async () => {
    const sessionId = randomUUID();
    try {
      await manager.createSession({
        sessionId,
        userId: randomUUID(),
        conversationId: randomUUID(),
        controlOwner: "agent",
        leaseVersion: 1,
        initialUrl: `${baseUrl}/finance/transactions`,
      });

      await manager.executeCommand({
        sessionId,
        commandId: "wait-1",
        actor: "agent",
        action: "wait",
        payload: { durationMs: 300 },
        leaseVersion: 1,
      });

      const endpointsRes = await manager.executeCommand({
        sessionId,
        commandId: "ep-1",
        actor: "agent",
        action: "list_network_endpoints",
        payload: { sameOriginOnly: true },
        leaseVersion: 1,
      });
      expect(endpointsRes.status).toBe("completed");
      const eps = (endpointsRes.result?.endpoints ?? []) as Array<{
        pathname: string;
        detectedItemsPath: string | null;
        itemCount: number | null;
        url: string;
      }>;
      expect(eps.length).toBeGreaterThanOrEqual(1);
      expect(eps[0]?.pathname).toBe("/api/transactions");
      expect(eps[0]?.detectedItemsPath).toBe("items");
      expect(eps[0]?.itemCount).toBe(2);
      expect(eps[0]?.url).toContain("token=%5BREDACTED%5D");

      const tableRes = await manager.executeCommand({
        sessionId,
        commandId: "tbl-1",
        actor: "agent",
        action: "extract_table",
        payload: { maxRows: 50 },
        leaseVersion: 1,
      });
      expect(tableRes.status).toBe("completed");
      const tables = (tableRes.result?.tables ?? []) as Array<{
        headers: string[];
        rows: Array<Record<string, string>>;
      }>;
      expect(tables.length).toBe(1);
      expect(tables[0]?.headers).toEqual(["تاریخ", "نوع", "مبلغ"]);
      expect(tables[0]?.rows).toHaveLength(2);
      expect(
        (
          tableRes.result?.pagination as
            | { summaryText?: string | null }
            | undefined
        )?.summaryText,
      ).toBe("۱–۲ از ۲");

      const jsonRes = await manager.executeCommand({
        sessionId,
        commandId: "fj-1",
        actor: "agent",
        action: "fetch_json",
        payload: { url: "/api/transactions", query: { page: 1 } },
        leaseVersion: 1,
      });
      expect(jsonRes.status).toBe("completed");
      expect(jsonRes.result?.ok).toBe(true);
      expect(
        (jsonRes.result?.data as { meta?: { total?: number } } | undefined)
          ?.meta?.total,
      ).toBe(2);

      const blockedRes = await manager.executeCommand({
        sessionId,
        commandId: "fj-blocked",
        actor: "agent",
        action: "fetch_json",
        payload: { url: "https://example.org/data.json" },
        leaseVersion: 1,
      });
      expect(blockedRes.status).toBe("failed");
      expect(blockedRes.error).toContain("not allowed");
    } finally {
      await manager.closeSession(sessionId);
    }
  });
});
