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
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";

import { Public } from "../auth/decorators/public.decorator.js";
import { InternalWorkerGuard } from "../common/guards/internal-worker.guard.js";
import { PagesService } from "./pages.service.js";

const UuidSchema = z.string().uuid();

const InternalCreatePageSchema = CreatePageRequestSchema.extend({
  userId: z.string().uuid(),
});

const InternalPinWidgetSchema = PinWidgetRequestSchema.extend({
  userId: z.string().uuid(),
});

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal/pages")
export class InternalPagesController {
  constructor(private readonly pagesService: PagesService) {}

  @Get()
  @ApiOperation({ summary: "List dashboard output pages for internal workers" })
  listPages(@Query("userId") userId?: string): Promise<DashboardPage[]> {
    const parsed = UuidSchema.safeParse(userId);
    if (!parsed.success) {
      throw new BadRequestException(
        "Valid query parameter 'userId' is required",
      );
    }
    return this.pagesService.listPages(parsed.data);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Create a dashboard output page from an internal worker",
  })
  createPage(@Body() body: unknown): Promise<DashboardPage> {
    const parsed = InternalCreatePageSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid create page payload",
        issues: parsed.error.issues,
      });
    }
    const { userId, ...input } = parsed.data;
    return this.pagesService.createPage(userId, input);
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
  ): Promise<DashboardWidgetRecord> {
    const parsed = InternalPinWidgetSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: "Invalid widget payload",
        issues: parsed.error.issues,
      });
    }
    const { userId, ...input } = parsed.data;
    return this.pagesService.pinWidget(userId, id, input);
  }
}
