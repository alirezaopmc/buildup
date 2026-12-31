import {
  CreatePageRequestSchema,
  type DashboardPage,
  type DashboardWidgetRecord,
  PinWidgetRequestSchema,
} from "@buildup/shared";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";

import { Public } from "../auth/decorators/public.decorator.js";
import { InternalWorkerGuard } from "../common/guards/internal-worker.guard.js";
import { PagesService } from "./pages.service.js";

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal/pages")
export class InternalPagesController {
  constructor(private readonly pagesService: PagesService) {}

  @Get()
  @ApiOperation({ summary: "List dashboard output pages for internal workers" })
  listPages(): DashboardPage[] {
    return this.pagesService.listPages();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Create a dashboard output page from an internal worker",
  })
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

  @Post(":id/widgets")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      "Pin a widget onto a dashboard output page from an internal worker",
  })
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
}
