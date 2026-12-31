import {
  type CreatePageRequest,
  type DashboardPage,
  type DashboardWidgetRecord,
  type PinWidgetRequest,
  type UpdatePageRequest,
  type UpdateWidgetRequest,
  WidgetSpecSchema,
} from "@buildup/shared";
import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq, inArray, or } from "drizzle-orm";

import { DbService } from "../db/db.service.js";
import {
  type DashboardPageRow,
  type DashboardWidgetRow,
  dashboardPages,
  dashboardWidgets,
} from "../db/schema.js";
import { SourcesService } from "../sources/sources.service.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

function toWidgetRecord(row: DashboardWidgetRow): DashboardWidgetRecord {
  return {
    id: row.id,
    pageId: row.pageId,
    position: row.position,
    spec: row.spec,
    queryParams: row.queryParams ?? {},
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPageDto(
  row: DashboardPageRow,
  widgets: DashboardWidgetRow[],
): DashboardPage {
  return {
    id: row.id,
    sourceId: row.sourceId,
    slug: row.slug,
    title: row.title,
    layoutOrder: row.layoutOrder,
    isDefault: row.isDefault,
    widgets: [...widgets]
      .sort((a, b) => a.position - b.position)
      .map(toWidgetRecord),
  };
}

@Injectable()
export class PagesService {
  constructor(
    private readonly dbService: DbService,
    private readonly sourcesService: SourcesService,
  ) {}

  async listPages(userId: string): Promise<DashboardPage[]> {
    const pageRows = await this.dbService.db
      .select()
      .from(dashboardPages)
      .where(eq(dashboardPages.userId, userId))
      .orderBy(asc(dashboardPages.layoutOrder), asc(dashboardPages.createdAt));

    if (pageRows.length === 0) {
      return [];
    }

    const pageIds = pageRows.map((p) => p.id);
    const widgetRows = await this.dbService.db
      .select()
      .from(dashboardWidgets)
      .where(inArray(dashboardWidgets.pageId, pageIds))
      .orderBy(asc(dashboardWidgets.position), asc(dashboardWidgets.createdAt));

    const widgetsByPage = new Map<string, DashboardWidgetRow[]>();
    for (const widget of widgetRows) {
      const list = widgetsByPage.get(widget.pageId) ?? [];
      list.push(widget);
      widgetsByPage.set(widget.pageId, list);
    }

    return pageRows.map((page) =>
      toPageDto(page, widgetsByPage.get(page.id) ?? []),
    );
  }

  private async findPageRow(
    userId: string,
    idOrSlug: string,
  ): Promise<DashboardPageRow | null> {
    const trimmed = idOrSlug.trim();
    if (!trimmed) {
      return null;
    }

    const condition = isUuid(trimmed)
      ? or(
          eq(dashboardPages.id, trimmed),
          eq(dashboardPages.slug, trimmed.toLowerCase()),
        )
      : eq(dashboardPages.slug, trimmed.toLowerCase());

    const [row] = await this.dbService.db
      .select()
      .from(dashboardPages)
      .where(and(eq(dashboardPages.userId, userId), condition))
      .limit(1);

    return row ?? null;
  }

  async getPage(userId: string, idOrSlug: string): Promise<DashboardPage> {
    const page = await this.findPageRow(userId, idOrSlug);
    if (!page) {
      throw new NotFoundException(`Dashboard page "${idOrSlug}" not found`);
    }
    const widgets = await this.dbService.db
      .select()
      .from(dashboardWidgets)
      .where(eq(dashboardWidgets.pageId, page.id))
      .orderBy(asc(dashboardWidgets.position), asc(dashboardWidgets.createdAt));

    return toPageDto(page, widgets);
  }

  async createPage(
    userId: string,
    input: CreatePageRequest,
  ): Promise<DashboardPage> {
    let resolvedSourceId: string | null = null;
    if (input.sourceId) {
      const source = await this.sourcesService.findSourceRow(
        userId,
        input.sourceId,
      );
      if (!source) {
        throw new NotFoundException(`Source "${input.sourceId}" not found`);
      }
      resolvedSourceId = source.id;
    }

    const normalizedSlug = input.slug.trim().toLowerCase();
    const existing = await this.findPageRow(userId, normalizedSlug);
    if (existing) {
      throw new ConflictException(
        `A dashboard page with slug "${normalizedSlug}" already exists`,
      );
    }

    const currentPages = await this.dbService.db
      .select({
        id: dashboardPages.id,
        layoutOrder: dashboardPages.layoutOrder,
        isDefault: dashboardPages.isDefault,
      })
      .from(dashboardPages)
      .where(eq(dashboardPages.userId, userId));

    const nextOrder =
      currentPages.reduce((max, p) => Math.max(max, p.layoutOrder), -1) + 1;
    const hasDefault = currentPages.some((p) => p.isDefault);
    const shouldBeDefault = input.isDefault ?? !hasDefault;

    try {
      return await this.dbService.db.transaction(async (tx) => {
        if (shouldBeDefault && hasDefault) {
          await tx
            .update(dashboardPages)
            .set({ isDefault: false, updatedAt: new Date() })
            .where(
              and(
                eq(dashboardPages.userId, userId),
                eq(dashboardPages.isDefault, true),
              ),
            );
        }

        const [created] = await tx
          .insert(dashboardPages)
          .values({
            userId,
            sourceId: resolvedSourceId,
            slug: normalizedSlug,
            title: input.title.trim(),
            layoutOrder: nextOrder,
            isDefault: shouldBeDefault,
          })
          .returning();

        if (!created) {
          throw new InternalServerErrorException(
            "Failed to create dashboard page",
          );
        }

        return toPageDto(created, []);
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException(
          `A dashboard page with slug "${normalizedSlug}" already exists`,
        );
      }
      throw err;
    }
  }

  async updatePage(
    userId: string,
    idOrSlug: string,
    input: UpdatePageRequest,
  ): Promise<DashboardPage> {
    const existing = await this.findPageRow(userId, idOrSlug);
    if (!existing) {
      throw new NotFoundException(`Dashboard page "${idOrSlug}" not found`);
    }

    let resolvedSourceId = existing.sourceId;
    if (input.sourceId !== undefined) {
      if (input.sourceId === null) {
        resolvedSourceId = null;
      } else {
        const source = await this.sourcesService.findSourceRow(
          userId,
          input.sourceId,
        );
        if (!source) {
          throw new NotFoundException(`Source "${input.sourceId}" not found`);
        }
        resolvedSourceId = source.id;
      }
    }

    await this.dbService.db.transaction(async (tx) => {
      if (input.isDefault === true) {
        await tx
          .update(dashboardPages)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(dashboardPages.userId, userId),
              eq(dashboardPages.isDefault, true),
            ),
          );
      }

      await tx
        .update(dashboardPages)
        .set({
          title: input.title?.trim() ?? existing.title,
          sourceId: resolvedSourceId,
          isDefault: input.isDefault ?? existing.isDefault,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(dashboardPages.id, existing.id),
            eq(dashboardPages.userId, userId),
          ),
        );
    });

    return this.getPage(userId, existing.id);
  }

  async deletePage(
    userId: string,
    idOrSlug: string,
  ): Promise<{ deleted: true }> {
    const page = await this.findPageRow(userId, idOrSlug);
    if (!page) {
      throw new NotFoundException(`Dashboard page "${idOrSlug}" not found`);
    }

    await this.dbService.db.transaction(async (tx) => {
      await tx
        .delete(dashboardPages)
        .where(
          and(
            eq(dashboardPages.id, page.id),
            eq(dashboardPages.userId, userId),
          ),
        );

      if (page.isDefault) {
        const [replacement] = await tx
          .select({ id: dashboardPages.id })
          .from(dashboardPages)
          .where(eq(dashboardPages.userId, userId))
          .orderBy(
            asc(dashboardPages.layoutOrder),
            asc(dashboardPages.createdAt),
          )
          .limit(1);

        if (replacement) {
          await tx
            .update(dashboardPages)
            .set({ isDefault: true, updatedAt: new Date() })
            .where(eq(dashboardPages.id, replacement.id));
        }
      }
    });

    return { deleted: true };
  }

  async pinWidget(
    userId: string,
    pageIdOrSlug: string,
    input: PinWidgetRequest,
  ): Promise<DashboardWidgetRecord> {
    const page = await this.findPageRow(userId, pageIdOrSlug);
    if (!page) {
      throw new NotFoundException(`Dashboard page "${pageIdOrSlug}" not found`);
    }

    const existingWidgets = await this.dbService.db
      .select({ id: dashboardWidgets.id, position: dashboardWidgets.position })
      .from(dashboardWidgets)
      .where(eq(dashboardWidgets.pageId, page.id));

    const position =
      input.position ??
      existingWidgets.reduce((max, w) => Math.max(max, w.position), -1) + 1;

    const now = new Date();
    const [created] = await this.dbService.db
      .insert(dashboardWidgets)
      .values({
        pageId: page.id,
        position,
        spec: input.spec,
        queryParams: input.queryParams ?? {},
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new InternalServerErrorException("Failed to pin widget");
    }

    const validatedSpec = WidgetSpecSchema.parse({
      ...created.spec,
      id: created.id,
    });

    const [updated] = await this.dbService.db
      .update(dashboardWidgets)
      .set({ spec: validatedSpec })
      .where(eq(dashboardWidgets.id, created.id))
      .returning();

    return toWidgetRecord(updated ?? { ...created, spec: validatedSpec });
  }

  async updateWidget(
    userId: string,
    pageIdOrSlug: string,
    widgetId: string,
    input: UpdateWidgetRequest,
  ): Promise<DashboardWidgetRecord> {
    const page = await this.findPageRow(userId, pageIdOrSlug);
    if (!page) {
      throw new NotFoundException(`Dashboard page "${pageIdOrSlug}" not found`);
    }

    if (!isUuid(widgetId)) {
      throw new NotFoundException(
        `Widget "${widgetId}" not found on page "${pageIdOrSlug}"`,
      );
    }

    const [existing] = await this.dbService.db
      .select()
      .from(dashboardWidgets)
      .where(
        and(
          eq(dashboardWidgets.id, widgetId),
          eq(dashboardWidgets.pageId, page.id),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundException(
        `Widget "${widgetId}" not found on page "${pageIdOrSlug}"`,
      );
    }

    const nextSpec =
      input.spec !== undefined
        ? WidgetSpecSchema.parse({ ...input.spec, id: existing.id })
        : existing.spec;

    const [updated] = await this.dbService.db
      .update(dashboardWidgets)
      .set({
        position: input.position ?? existing.position,
        spec: nextSpec,
        queryParams: input.queryParams ?? existing.queryParams,
        updatedAt: new Date(),
      })
      .where(eq(dashboardWidgets.id, existing.id))
      .returning();

    return toWidgetRecord(updated ?? existing);
  }

  async deleteWidget(
    userId: string,
    pageIdOrSlug: string,
    widgetId: string,
  ): Promise<{ deleted: true }> {
    const page = await this.findPageRow(userId, pageIdOrSlug);
    if (!page) {
      throw new NotFoundException(`Dashboard page "${pageIdOrSlug}" not found`);
    }

    if (!isUuid(widgetId)) {
      throw new NotFoundException(
        `Widget "${widgetId}" not found on page "${pageIdOrSlug}"`,
      );
    }

    const deletedRows = await this.dbService.db
      .delete(dashboardWidgets)
      .where(
        and(
          eq(dashboardWidgets.id, widgetId),
          eq(dashboardWidgets.pageId, page.id),
        ),
      )
      .returning({ id: dashboardWidgets.id });

    if (deletedRows.length === 0) {
      throw new NotFoundException(
        `Widget "${widgetId}" not found on page "${pageIdOrSlug}"`,
      );
    }

    return { deleted: true };
  }
}
