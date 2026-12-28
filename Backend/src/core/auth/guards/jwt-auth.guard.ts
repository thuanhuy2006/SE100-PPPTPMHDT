import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuthService } from '../auth.service';
import { isSupabaseConnectionError } from '../supabase-error.helper';

/**
 * ============================================================================
 * JWT AUTH GUARD
 * ============================================================================
 * Xác thực 100% token Bearer JWT thông qua Supabase Auth Cloud.
 * Chặn hoàn toàn mọi token giả mạo hoặc không có chữ ký hợp lệ.
 * Trả 503 khi mất kết nối tới Supabase để client không bị đăng xuất nhầm.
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

    try {
      const client = this.supabaseService.getClient();
      if (!client) {
        throw new ServiceUnavailableException('Không thể kết nối dịch vụ xác thực Supabase');
      }

      // Xác thực chữ ký và tính toàn vẹn của JWT token với Supabase Auth
      const {
        data: { user },
        error,
      } = await client.auth.getUser(token);

      if (error && isSupabaseConnectionError(error)) {
        throw new ServiceUnavailableException(
          'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
        );
      }

      if (error || !user) {
        throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
      }

      // Nạp thông tin vai trò (Role & Profile) từ CSDL.
      // Tài khoản Supabase chưa liên kết hồ sơ khách/nhân viên, hoặc nhân viên đã INACTIVE,
      // bị chặn tại đây (không còn fallback "cho qua" với role 'authenticated').
      let profileRes: any;
      try {
        profileRes = await this.authService.getCurrentUserProfile(user.id);
      } catch (profileErr) {
        if (
          profileErr instanceof ServiceUnavailableException ||
          isSupabaseConnectionError(profileErr)
        ) {
          throw new ServiceUnavailableException(
            'Không thể kết nối CSDL Supabase, vui lòng thử lại sau',
          );
        }
        profileRes = null;
      }
      if (!profileRes?.role || !profileRes?.profile) {
        throw new ForbiddenException(
          'Tài khoản chưa được liên kết hồ sơ khách hàng/nhân viên hoặc đã bị vô hiệu hóa',
        );
      }

      request.user = {
        ...user,
        role: profileRes.role,
        type: profileRes.type,
        branch_id: profileRes.branch_id,
        profile: profileRes.profile,
      };

      return true;
    } catch (err: any) {
      if (
        err instanceof UnauthorizedException ||
        err instanceof ForbiddenException ||
        err instanceof ServiceUnavailableException
      ) {
        throw err;
      }
      if (isSupabaseConnectionError(err)) {
        throw new ServiceUnavailableException(
          'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
        );
      }
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
    }
  }
}
