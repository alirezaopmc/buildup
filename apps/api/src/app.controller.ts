import type { ApiInfoResponse } from "@buildup/shared";
import { Controller, Get } from "@nestjs/common";

import { AppService } from "./app.service.js";

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getInfo(): ApiInfoResponse {
    return this.appService.getInfo();
  }
}
