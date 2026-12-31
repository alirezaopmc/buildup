import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";

import type { AuthenticatedRequest } from "./auth.types.js";
import { JwtAuthGuard } from "./guards/jwt-auth.guard.js";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwtAuthGuard: JwtAuthGuard) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (req.user) {
      return true;
    }
    return this.jwtAuthGuard.canActivate(context);
  }
}
