import { Global, Module } from "@nestjs/common";

import { ArtifactsService } from "./artifacts.service.js";

@Global()
@Module({
  providers: [ArtifactsService],
  exports: [ArtifactsService],
})
export class ArtifactsModule {}
