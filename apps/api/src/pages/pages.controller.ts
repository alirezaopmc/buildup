import {
  CreatePageRequestSchema,
  type DashboardPage,
  type DashboardWidgetRecord,
  PinWidgetRequestSchema,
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
import { PagesService } from "./pages.service.js";

@Controller("pages")
@UseGuards(AuthGuard)
export class PagesController {
  constructor(private readonly pagesService: PagesService) {}

  @Get()
  listPages(): DashboardPage[] {
    return this.pagesService.listPages();
  }

  @Post()
  createPage(@Body() body: unknown): DashboardPage {
    const parsed = CreatePageRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid create page payload",
        issues: parsed.error.issues,
      });
    }
    return this.pagesService.createPage(parsed.data);
  }

  @Get(":id")
  getPage(@Param("id") id: string): DashboardPage {
    return this.pagesService.getPage(id);
  }

  @Delete(":id")
  deletePage(@Param("id") id: string): { deleted: true } {
    return this.pagesService.deletePage(id);
  }

  @Post(":id/widgets")
  pinWidget(
    @Param("id") id: string,
    @Body() body: unknown,
  ): DashboardWidgetRecord {
    const parsed = PinWidgetRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid widget payload",
        issues: parsed.error.issues,
      });
    }
    return this.pagesService.pinWidget(id, parsed.data);
  }

  @Patch(":id/widgets/:wid")
  updateWidget(
    @Param("id") id: string,
    @Param("wid") wid: string,
    @Body() body: unknown,
  ): DashboardWidgetRecord {
    const parsed = UpdateWidgetRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid widget update payload",
        issues: parsed.error.issues,
      });
    }
    return this.pagesService.updateWidget(id, wid, parsed.data);
  }

  @Delete(":id/widgets/:wid")
  deleteWidget(
    @Param("id") id: string,
    @Param("wid") wid: string,
  ): { deleted: true } {
    return this.pagesService.deleteWidget(id, wid);
  }
}
