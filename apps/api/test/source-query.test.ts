import { describe, expect, it } from "bun:test";

import {
  buildCookieHeaderForUrl,
  extractArrayFromPayload,
} from "../src/sources/source-query.service.js";

describe("SourceQueryService helpers", () => {
  it("matches only unexpired, domain/path/scheme-compatible cookies", () => {
    const now = 1_700_000_000;
    const state = {
      cookies: [
        {
          name: "sid",
          value: "abc123",
          domain: "app.example.com",
          path: "/",
          expires: now + 3600,
          secure: true,
        },
        {
          name: "sub",
          value: "ok",
          domain: ".example.com",
          path: "/api",
          expires: -1,
          secure: false,
        },
        {
          name: "expired",
          value: "nope",
          domain: "app.example.com",
          path: "/",
          expires: now - 10,
          secure: true,
        },
        {
          name: "other",
          value: "leak",
          domain: "evil.example.org",
          path: "/",
          expires: now + 3600,
          secure: true,
        },
        {
          name: "wrongpath",
          value: "skip",
          domain: "app.example.com",
          path: "/admin",
          expires: now + 3600,
          secure: true,
        },
      ],
    };

    const header = buildCookieHeaderForUrl(
      state,
      new URL("https://app.example.com/api/transactions"),
      now,
    );
    expect(header).toBe("sid=abc123; sub=ok");

    const httpHeader = buildCookieHeaderForUrl(
      state,
      new URL("http://app.example.com/api/transactions"),
      now,
    );
    expect(httpHeader).toBe("sub=ok");
  });

  it("extracts arrays from top-level, nested, and explicit paths", () => {
    expect(extractArrayFromPayload([{ id: 1 }, { id: 2 }])).toEqual({
      items: [{ id: 1 }, { id: 2 }],
      itemsPath: "$",
    });
    expect(
      extractArrayFromPayload({
        data: { transactions: [{ id: 10 }] },
        meta: { total: 1 },
      }),
    ).toEqual({
      items: [{ id: 10 }],
      itemsPath: "data.transactions",
    });
    expect(
      extractArrayFromPayload(
        { custom: { rows: [{ id: 99 }] } },
        "custom.rows",
      ),
    ).toEqual({
      items: [{ id: 99 }],
      itemsPath: "custom.rows",
    });
  });
});
