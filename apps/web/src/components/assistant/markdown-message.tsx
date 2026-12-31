"use client";

import { Fragment, type ReactNode } from "react";

import { Link } from "@/i18n/navigation";

type TableAlign = "start" | "center" | "end";

interface KeyedLine {
  id: string;
  text: string;
}

interface KeyedCell {
  id: string;
  text: string;
  align: TableAlign;
}

interface KeyedRow {
  id: string;
  cells: KeyedCell[];
}

interface MarkdownBlockTable {
  id: string;
  type: "table";
  headers: KeyedCell[];
  rows: KeyedRow[];
}

interface MarkdownBlockCode {
  id: string;
  type: "code";
  lang: string;
  code: string;
}

interface MarkdownBlockHeading {
  id: string;
  type: "heading";
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
}

interface MarkdownBlockList {
  id: string;
  type: "list";
  ordered: boolean;
  items: KeyedLine[];
}

interface MarkdownBlockQuote {
  id: string;
  type: "blockquote";
  lines: KeyedLine[];
}

interface MarkdownBlockHr {
  id: string;
  type: "hr";
}

interface MarkdownBlockParagraph {
  id: string;
  type: "paragraph";
  lines: KeyedLine[];
}

type MarkdownBlock =
  | MarkdownBlockTable
  | MarkdownBlockCode
  | MarkdownBlockHeading
  | MarkdownBlockList
  | MarkdownBlockQuote
  | MarkdownBlockHr
  | MarkdownBlockParagraph;

function isSafeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim();
  let body = trimmed;
  if (body.startsWith("|")) {
    body = body.slice(1);
  }
  if (body.endsWith("|") && !body.endsWith("\\|")) {
    body = body.slice(0, -1);
  }

  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === "\\" && body[i + 1] === "|") {
      current += "|";
      i += 1;
    } else if (ch === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableSeparator(line: string): TableAlign[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) {
    return null;
  }
  if (!trimmed.includes("-")) {
    return null;
  }
  const cells = splitTableCells(trimmed);
  if (cells.length === 0) return null;

  const alignments: TableAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) {
      return null;
    }
    const startsColon = cell.startsWith(":");
    const endsColon = cell.endsWith(":");
    if (startsColon && endsColon) {
      alignments.push("center");
    } else if (endsColon) {
      alignments.push("end");
    } else {
      alignments.push("start");
    }
  }
  return alignments;
}

function isTableRowLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length > 0 && trimmed.includes("|");
}

function isHrLine(line: string): boolean {
  return /^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})\s*$/.test(line);
}

function parseHeading(line: string, id: string): MarkdownBlockHeading | null {
  const match = /^\s*(#{1,6})\s+(.+?)\s*#*$/.exec(line);
  if (!match) return null;
  const level = Math.min(match[1]?.length ?? 1, 6) as 1 | 2 | 3 | 4 | 5 | 6;
  const text = match[2] ?? "";
  return { id, type: "heading", level, text };
}

function parseListLine(
  line: string,
): { ordered: boolean; text: string } | null {
  const ulMatch = /^\s*[-*•]\s+(.+)$/.exec(line);
  if (ulMatch?.[1] !== undefined) {
    return { ordered: false, text: ulMatch[1] };
  }
  const olMatch = /^\s*\d+[.)]\s+(.+)$/.exec(line);
  if (olMatch?.[1] !== undefined) {
    return { ordered: true, text: olMatch[1] };
  }
  return null;
}

function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const blockId = `md-l${i}`;

    // Fenced code block (gracefully supports unclosed fence while streaming)
    const fenceMatch = /^\s*```([\w+-]*)\s*$/.exec(line);
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const inner = lines[i] ?? "";
        if (/^\s*```\s*$/.test(inner)) {
          i += 1;
          break;
        }
        codeLines.push(inner);
        i += 1;
      }
      blocks.push({
        id: blockId,
        type: "code",
        lang,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // GFM Table: header row + separator row (+ 0 or more body rows)
    const nextLine = lines[i + 1];
    if (
      nextLine !== undefined &&
      isTableRowLine(line) &&
      parseTableSeparator(nextLine)
    ) {
      const alignments = parseTableSeparator(nextLine) ?? [];
      const rawHeaders = splitTableCells(line);
      const colCount = Math.max(rawHeaders.length, alignments.length);
      const rows: KeyedRow[] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i] ?? "";
        if (!rowLine.trim() || !isTableRowLine(rowLine)) {
          break;
        }
        const rowId = `${blockId}-r${i}`;
        const rawCells = splitTableCells(rowLine);
        const cells: KeyedCell[] = [];
        for (let col = 0; col < colCount; col += 1) {
          cells.push({
            id: `${rowId}-c${col}`,
            text: rawCells[col] ?? "",
            align: alignments[col] ?? "start",
          });
        }
        rows.push({ id: rowId, cells });
        i += 1;
      }
      const headers: KeyedCell[] = [];
      for (let col = 0; col < colCount; col += 1) {
        headers.push({
          id: `${blockId}-h${col}`,
          text: rawHeaders[col] ?? "",
          align: alignments[col] ?? "start",
        });
      }
      blocks.push({
        id: blockId,
        type: "table",
        headers,
        rows,
      });
      continue;
    }

    // Horizontal rule
    if (isHrLine(line)) {
      blocks.push({ id: blockId, type: "hr" });
      i += 1;
      continue;
    }

    // Heading
    const heading = parseHeading(line, blockId);
    if (heading) {
      blocks.push(heading);
      i += 1;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: KeyedLine[] = [];
      while (i < lines.length) {
        const qLine = lines[i] ?? "";
        if (!/^\s*>\s?/.test(qLine)) break;
        quoteLines.push({
          id: `${blockId}-q${i}`,
          text: qLine.replace(/^\s*>\s?/, ""),
        });
        i += 1;
      }
      blocks.push({ id: blockId, type: "blockquote", lines: quoteLines });
      continue;
    }

    // List (ordered or unordered)
    const listItem = parseListLine(line);
    if (listItem) {
      const ordered = listItem.ordered;
      const items: KeyedLine[] = [
        { id: `${blockId}-i${i}`, text: listItem.text },
      ];
      i += 1;
      while (i < lines.length) {
        const lLine = lines[i] ?? "";
        const parsed = parseListLine(lLine);
        if (!parsed || parsed.ordered !== ordered) break;
        items.push({ id: `${blockId}-i${i}`, text: parsed.text });
        i += 1;
      }
      blocks.push({ id: blockId, type: "list", ordered, items });
      continue;
    }

    // Paragraph (stop before any block starter)
    const paraLines: KeyedLine[] = [{ id: `${blockId}-p${i}`, text: line }];
    i += 1;
    while (i < lines.length) {
      const pLine = lines[i] ?? "";
      const pTrimmed = pLine.trim();
      if (!pTrimmed) break;
      if (/^\s*```/.test(pLine)) break;
      if (isHrLine(pLine)) break;
      if (parseHeading(pLine, `peek-${i}`)) break;
      if (/^\s*>\s?/.test(pLine)) break;
      if (parseListLine(pLine)) break;
      const peekNext = lines[i + 1];
      if (
        peekNext !== undefined &&
        isTableRowLine(pLine) &&
        parseTableSeparator(peekNext)
      ) {
        break;
      }
      paraLines.push({ id: `${blockId}-p${i}`, text: pLine });
      i += 1;
    }
    blocks.push({ id: blockId, type: "paragraph", lines: paraLines });
  }

  return blocks;
}

const INLINE_TOKEN_SOURCE =
  '(`[^`\\n]+`)|(\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\))|(\\*\\*\\*([^*\\n]+)\\*\\*\\*)|(\\*\\*([^*\\n]+)\\*\\*)|(__([^_\\n]+)__)|(~~([^~\\n]+)~~)|(\\*([^*\\n]+)\\*)|(https?:\\/\\/[^\\s<>)"]+)';

function renderInline(text: string, keyPrefix: string, depth = 0): ReactNode[] {
  if (depth > 4 || !text) {
    return [text];
  }

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let tokenIndex = 0;
  // Local RegExp per call so recursive inline formatting cannot reset the caller's lastIndex.
  const tokenRe = new RegExp(INLINE_TOKEN_SOURCE, "g");

  let match = tokenRe.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-t${tokenIndex}`;
    tokenIndex += 1;

    if (match[1]) {
      // Inline code
      const content = match[1].slice(1, -1);
      nodes.push(
        <code
          key={key}
          dir="ltr"
          className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[12px] text-foreground"
        >
          {content}
        </code>,
      );
    } else if (match[2] && match[3] !== undefined && match[4] !== undefined) {
      // Markdown link
      const label = match[3];
      const safeHref = isSafeHref(match[4]);
      if (safeHref) {
        const external =
          safeHref.startsWith("http://") || safeHref.startsWith("https://");
        const linkClassName =
          "font-medium text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:decoration-primary";
        nodes.push(
          external ? (
            <a
              key={key}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClassName}
            >
              {renderInline(label, key, depth + 1)}
            </a>
          ) : (
            <Link key={key} href={safeHref} className={linkClassName}>
              {renderInline(label, key, depth + 1)}
            </Link>
          ),
        );
      } else {
        nodes.push(label);
      }
    } else if (match[5] && match[6] !== undefined) {
      // Bold + italic
      nodes.push(
        <strong key={key} className="font-semibold">
          <em>{renderInline(match[6], key, depth + 1)}</em>
        </strong>,
      );
    } else if (match[7] && match[8] !== undefined) {
      // Bold (**)
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderInline(match[8], key, depth + 1)}
        </strong>,
      );
    } else if (match[9] && match[10] !== undefined) {
      // Bold (__)
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {renderInline(match[10], key, depth + 1)}
        </strong>,
      );
    } else if (match[11] && match[12] !== undefined) {
      // Strikethrough
      nodes.push(
        <del key={key} className="text-muted-foreground line-through">
          {renderInline(match[12], key, depth + 1)}
        </del>,
      );
    } else if (match[13] && match[14] !== undefined) {
      // Italic (*)
      nodes.push(
        <em key={key} className="italic">
          {renderInline(match[14], key, depth + 1)}
        </em>,
      );
    } else if (match[15]) {
      // Bare URL — strip trailing punctuation commonly added in prose
      const rawUrl = match[15];
      const stripped = rawUrl.replace(/[.,;:!?؛،]+$/, "");
      const trailing = rawUrl.slice(stripped.length);
      const safeHref = isSafeHref(stripped);
      if (safeHref) {
        nodes.push(
          <a
            key={key}
            href={safeHref}
            dir="ltr"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium break-all text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:decoration-primary"
          >
            {stripped}
          </a>,
        );
        if (trailing) nodes.push(trailing);
      } else {
        nodes.push(rawUrl);
      }
    }

    lastIndex = match.index + match[0].length;
    match = tokenRe.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function getAlignClass(align: TableAlign): string {
  switch (align) {
    case "center":
      return "text-center";
    case "end":
      return "text-end";
    default:
      return "text-start";
  }
}

export function MarkdownMessage({ content }: { content: string }) {
  if (!content.trim()) return null;

  const blocks = parseMarkdownBlocks(content);

  return (
    <div className="flex min-w-0 flex-col gap-2.5 text-sm leading-7 text-foreground">
      {blocks.map((block) => {
        const key = block.id;

        switch (block.type) {
          case "heading": {
            const headingClasses =
              block.level === 1
                ? "text-base font-semibold tracking-tight text-foreground"
                : block.level === 2
                  ? "text-[15px] font-semibold text-foreground"
                  : "text-sm font-semibold text-foreground";
            return (
              <p key={key} className={`${headingClasses} pt-1`}>
                {renderInline(block.text, key)}
              </p>
            );
          }

          case "code":
            return (
              <div
                key={key}
                dir="ltr"
                className="overflow-hidden rounded-xl border border-border/60 bg-muted/60 text-left"
              >
                {block.lang ? (
                  <div className="border-b border-border/50 px-3 py-1 font-mono text-[11px] text-muted-foreground">
                    {block.lang}
                  </div>
                ) : null}
                <pre className="overflow-x-auto px-3.5 py-2.5 font-mono text-xs leading-6 text-foreground">
                  <code>{block.code}</code>
                </pre>
              </div>
            );

          case "table":
            return (
              <div
                key={key}
                className="my-0.5 overflow-x-auto rounded-xl border border-border/70 bg-card"
              >
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-muted/50">
                      {block.headers.map((header) => (
                        <th
                          key={header.id}
                          dir="auto"
                          className={`px-3 py-2 text-xs font-semibold whitespace-nowrap text-muted-foreground ${getAlignClass(header.align)}`}
                        >
                          {renderInline(header.text, header.id)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row) => (
                      <tr key={row.id} className="border-t border-border/60">
                        {row.cells.map((cell) => (
                          <td
                            key={cell.id}
                            dir="auto"
                            className={`px-3 py-2 text-sm text-foreground ${getAlignClass(cell.align)}`}
                          >
                            {renderInline(cell.text, cell.id)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case "list": {
            const ListTag = block.ordered ? "ol" : "ul";
            return (
              <ListTag
                key={key}
                className={`flex flex-col gap-1 ps-5 ${
                  block.ordered ? "list-decimal" : "list-disc"
                } marker:text-muted-foreground`}
              >
                {block.items.map((item) => (
                  <li key={item.id} className="leading-7">
                    {renderInline(item.text, item.id)}
                  </li>
                ))}
              </ListTag>
            );
          }

          case "blockquote":
            return (
              <blockquote
                key={key}
                className="border-s-2 border-primary/50 ps-3 text-muted-foreground"
              >
                {block.lines.map((qLine, qIdx) => (
                  <Fragment key={qLine.id}>
                    {qIdx > 0 ? <br /> : null}
                    {renderInline(qLine.text, qLine.id)}
                  </Fragment>
                ))}
              </blockquote>
            );

          case "hr":
            return <hr key={key} className="my-1 border-border/60" />;

          case "paragraph":
            return (
              <p key={key} dir="auto" className="break-words leading-7">
                {block.lines.map((pLine, pIdx) => (
                  <Fragment key={pLine.id}>
                    {pIdx > 0 ? <br /> : null}
                    {renderInline(pLine.text, pLine.id)}
                  </Fragment>
                ))}
              </p>
            );

          default:
            return null;
        }
      })}
    </div>
  );
}
