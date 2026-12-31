import type { ApiInfoResponse } from "@buildup/shared";
import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { AppService } from "./app.service.js";
import { Public } from "./auth/decorators/public.decorator.js";

@ApiTags("System")
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Public()
  @ApiOperation({ summary: "Get API metadata" })
  @ApiOkResponse({ description: "Service name, version, and status" })
  @Get()
  getInfo(): ApiInfoResponse {
    return this.appService.getInfo();
  }
}
