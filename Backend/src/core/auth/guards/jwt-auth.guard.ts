import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuthService } from '../auth.service';

/**
 * ============================================================================
 * JWT AUTH GUARD
 * ============================================================================
 * Hỗ trợ xác thực kép:
 * 1. Supabase Auth JWT token (nếu chạy kết nối đám mây)
 * 2. Demo JWT token (nếu chạy offline/local demo phục vụ báo cáo giữa kỳ)
 * ============================================================================
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private supabaseService: SupabaseService,
    private authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Thiếu hoặc sai định dạng Authorization Bearer token');
    }

    const token = authHeader.split(' ')[1];

    // 1. Hỗ trợ Demo Token offline cho báo cáo giữa kỳ
    if (token.startsWith('demo-jwt-')) {
      const userId = token.replace('demo-jwt-', '');
      const user = this.authService.findUserById(userId);
      if (user) {
        request.user = {
          id: user.id,
          email: user.email,
          role: user.role,
          type: user.type,
          branch_id: user.branchId,
          user_metadata: {
            full_name: user.fullName,
          },
        };
        return true;
      }
    }

    // 2. Xác thực với Supabase Auth nếu là token thật
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const {
          data: { user },
          error,
        } = await client.auth.getUser(token);

        if (!error && user) {
          request.user = user;
          return true;
        }
      }
    } catch {
      // Bỏ qua lỗi kết nối
    }

    throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
  }
}
