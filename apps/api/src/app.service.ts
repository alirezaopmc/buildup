import type { ApiInfoResponse } from "@buildup/shared";
import { Injectable } from "@nestjs/common";

@Injectable()
export class AppService {
  getInfo(): ApiInfoResponse {
    return {
      name: "buildup-api",
      version: "0.1.0",
      status: "ok",
    };
  }
}
