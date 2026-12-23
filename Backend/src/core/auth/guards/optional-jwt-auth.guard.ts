import { ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

/**
 * Populates request.user when a Bearer token is supplied (so branch isolation applies to
 * authenticated STAFF/MANAGER callers) while still allowing public unauthenticated reads.
 */
@Injectable()
export class OptionalJwtAuthGuard extends JwtAuthGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers?.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return true;
    }
    try {
      return await super.canActivate(context);
    } catch (err) {
      // Token hợp lệ nhưng chưa liên kết hồ sơ -> xem như khách vãng lai (chỉ đọc dữ liệu công khai)
      if (err instanceof ForbiddenException) {
        request.user = undefined;
        return true;
      }
      throw err;
    }
  }
}
