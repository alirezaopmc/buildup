import {
  CreatePageRequest,
  DashboardPage,
  DashboardWidgetRecord,
  PinWidgetRequest,
  UpdateWidgetRequest,
} from "@buildup/shared";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { FRYTO_SOURCE_ID } from "../sources/packs/fryto/manifest.js";
import { InMemoryStore } from "../store/in-memory.store.js";

@Injectable()
export class PagesService {
  constructor(private readonly store: InMemoryStore) {}

  listPages(): DashboardPage[] {
    return this.store.listPages();
  }

  getPage(idOrSlug: string): DashboardPage {
    const page = this.store.getPageByIdOrSlug(idOrSlug);
    if (!page) {
      throw new NotFoundException(`Dashboard page "${idOrSlug}" not found`);
    }
    return page;
  }

  createPage(input: CreatePageRequest): DashboardPage {
    if (input.sourceId !== FRYTO_SOURCE_ID) {
      throw new NotFoundException(`Source "${input.sourceId}" not found`);
    }
    const existing = this.store.getPageByIdOrSlug(input.slug);
    if (existing) {
      throw new ConflictException(
        `A dashboard page with slug "${input.slug}" already exists`,
      );
    }
    return this.store.createPage(input);
  }

  deletePage(idOrSlug: string): { deleted: true } {
    const page = this.store.getPageByIdOrSlug(idOrSlug);
    if (!page) {
      throw new NotFoundException(`Dashboard page "${idOrSlug}" not found`);
    }
    if (page.isDefault) {
      throw new BadRequestException("Cannot delete the default dashboard page");
    }
    this.store.deletePage(page.id);
    return { deleted: true };
  }

  pinWidget(
    pageIdOrSlug: string,
    input: PinWidgetRequest,
  ): DashboardWidgetRecord {
    const widget = this.store.pinWidget(pageIdOrSlug, {
      spec: input.spec,
      queryParams: input.queryParams,
      position: input.position,
    });
    if (!widget) {
      throw new NotFoundException(`Dashboard page "${pageIdOrSlug}" not found`);
    }
    return widget;
  }

  updateWidget(
    pageIdOrSlug: string,
    widgetId: string,
    input: UpdateWidgetRequest,
  ): DashboardWidgetRecord {
    const widget = this.store.updateWidget(pageIdOrSlug, widgetId, input);
    if (!widget) {
      throw new NotFoundException(
        `Widget "${widgetId}" not found on page "${pageIdOrSlug}"`,
      );
    }
    return widget;
  }

  deleteWidget(pageIdOrSlug: string, widgetId: string): { deleted: true } {
    const deleted = this.store.deleteWidget(pageIdOrSlug, widgetId);
    if (!deleted) {
      throw new NotFoundException(
        `Widget "${widgetId}" not found on page "${pageIdOrSlug}"`,
      );
    }
    return { deleted: true };
  }
}
