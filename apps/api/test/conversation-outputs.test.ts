import { describe, expect, it } from "bun:test";
import type { Message } from "@buildup/shared";
import "reflect-metadata";

import {
  attachOutputPartsToMessages,
  extractOutputPartFromToolExecution,
} from "../src/conversations/conversations.service.js";

describe("conversation output part hydration", () => {
  it("extracts page_ref from workspace.create_output_page output", () => {
    const part = extractOutputPartFromToolExecution(
      "workspace.create_output_page",
      {
        pageId: "8ae036b1-7a72-4bc1-8be8-170fe44cb3f9",
        slug: "top-4-expense-categories",
        title: "۴ دسته‌بندی با بیشترین خرج",
        widgetCount: 6,
        widgets: [{ id: "w1" }],
      },
    );

    expect(part).toEqual({
      type: "page_ref",
      pageId: "8ae036b1-7a72-4bc1-8be8-170fe44cb3f9",
      slug: "top-4-expense-categories",
      title: "۴ دسته‌بندی با بیشترین خرج",
      widgetCount: 6,
    });
  });

  it("derives widgetCount from widgets array when widgetCount is absent", () => {
    const part = extractOutputPartFromToolExecution(
      "workspace.create_output_page",
      {
        slug: "sales-summary",
        widgets: [{ id: "w1" }, { id: "w2" }],
      },
    );

    expect(part).toEqual({
      type: "page_ref",
      slug: "sales-summary",
      title: "sales-summary",
      widgetCount: 2,
    });
  });

  it("extracts source_ref from workspace.add_source output", () => {
    const part = extractOutputPartFromToolExecution("workspace.add_source", {
      source: {
        id: "src-123",
        name: { fa: "فرایتو", en: "Fryto" },
      },
    });

    expect(part).toEqual({
      type: "source_ref",
      sourceId: "src-123",
      name: "فرایتو",
    });
  });

  it("attaches deduplicated outputs to the last assistant message of each run", () => {
    const runId = "417113c8-2894-4e29-8a6d-ae6ef2d6b774";
    const convId = "f5c017b9-70f5-4e82-bdb5-e9e9bf73bdbb";
    const messages: Message[] = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        conversationId: convId,
        role: "user",
        content: [{ type: "text", text: "Show top 4 expense categories" }],
        runId,
        createdAt: "2026-12-31T14:11:00.000Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        conversationId: convId,
        role: "assistant",
        content: [{ type: "text", text: "Checking data..." }],
        runId,
        createdAt: "2026-12-31T14:11:20.000Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000003",
        conversationId: convId,
        role: "assistant",
        content: [{ type: "text", text: "Done." }],
        runId,
        createdAt: "2026-12-31T14:11:44.000Z",
      },
    ];

    const enriched = attachOutputPartsToMessages(messages, [
      {
        runId,
        toolName: "workspace.create_output_page",
        output: {
          pageId: "8ae036b1-7a72-4bc1-8be8-170fe44cb3f9",
          slug: "top-4-expense-categories",
          title: "Top 4 expense categories",
          widgetCount: 6,
        },
      },
      {
        runId,
        toolName: "workspace.create_output_page",
        output: {
          pageId: "8ae036b1-7a72-4bc1-8be8-170fe44cb3f9",
          slug: "top-4-expense-categories",
          title: "Top 4 expense categories",
          widgetCount: 6,
        },
      },
      {
        runId: "99999999-9999-4999-8999-999999999999",
        toolName: "workspace.add_source",
        output: { source: { id: "ignored", name: { en: "Ignored" } } },
      },
    ]);

    expect(enriched[1]?.content).toEqual([
      { type: "text", text: "Checking data..." },
    ]);
    expect(enriched[2]?.content).toEqual([
      { type: "text", text: "Done." },
      {
        type: "page_ref",
        pageId: "8ae036b1-7a72-4bc1-8be8-170fe44cb3f9",
        slug: "top-4-expense-categories",
        title: "Top 4 expense categories",
        widgetCount: 6,
      },
    ]);
  });

  it("ignores unrelated tools and malformed payloads", () => {
    expect(
      extractOutputPartFromToolExecution("workspace.list_pages", {
        slug: "nope",
      }),
    ).toBeNull();
    expect(
      extractOutputPartFromToolExecution("workspace.create_output_page", {}),
    ).toBeNull();
    expect(
      extractOutputPartFromToolExecution("workspace.add_source", {
        source: {},
      }),
    ).toBeNull();
  });
});
