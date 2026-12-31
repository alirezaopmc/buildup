import {
  CreatePageRequestSchema,
  type DashboardPage,
  type DashboardWidgetRecord,
  PinWidgetRequestSchema,
  UpdatePageRequestSchema,
  UpdateWidgetRequestSchema,
} from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";

import { AuthGuard } from "../auth/auth.guard.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { PagesService } from "./pages.service.js";

@Controller("pages")
@UseGuards(AuthGuard)
export class PagesController {
  constructor(private readonly pagesService: PagesService) {}

  @Get()
  listPages(@CurrentUser() user: AuthenticatedUser): Promise<DashboardPage[]> {
    return this.pagesService.listPages(user.id);
  }

  @Post()
  createPage(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
  ): Promise<DashboardPage> {
    const parsed = CreatePageRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid create page payload",
        issues: parsed.error.issues,
      });
    }
    return this.pagesService.createPage(user.id, parsed.data);
  }

  @Get(":id")
  getPage(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
  ): Promise<DashboardPage> {
    return this.pagesService.getPage(user.id, id);
  }

  @Patch(":id")
  updatePage(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DashboardPage> {
    const parsed = UpdatePageRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid page update payload",
        issues: parsed.error.issues,
      });
    }
    return this.pagesService.updatePage(user.id, id, parsed.data);
  }

  @Delete(":id")
  deletePage(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
  ): Promise<{ deleted: true }> {
    return this.pagesService.deletePage(user.id, id);
  }

  @Post(":id/widgets")
  pinWidget(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DashboardWidgetRecord> {
    const parsed = PinWidgetRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid widget payload",
        issues: parsed.error.issues,
      });
    }
    return this.pagesService.pinWidget(user.id, id, parsed.data);
  }

  @Patch(":id/widgets/:wid")
  updateWidget(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Param("wid") wid: string,
    @Body() body: unknown,
  ): Promise<DashboardWidgetRecord> {
    const parsed = UpdateWidgetRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid widget update payload",
        issues: parsed.error.issues,
      });
    }
    return this.pagesService.updateWidget(user.id, id, wid, parsed.data);
  }

  @Delete(":id/widgets/:wid")
  deleteWidget(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Param("wid") wid: string,
  ): Promise<{ deleted: true }> {
    return this.pagesService.deleteWidget(user.id, id, wid);
  }
}
