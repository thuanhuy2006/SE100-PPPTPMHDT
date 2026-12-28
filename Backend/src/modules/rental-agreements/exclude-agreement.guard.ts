import { ExecutionContext, Injectable } from '@nestjs/common';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';

/**
 * [FIX-07] Kiểm tra chỗ trống là API công khai. Chỉ khi muốn bỏ qua một đơn (đang sửa đơn đó) mới phải
 * đăng nhập, để không ai dò được đơn của người khác. Khách xem xe với token cũ không bị báo lỗi.
 */
@Injectable()
export class ExcludeAgreementGuard extends JwtAuthGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { query } = context.switchToHttp().getRequest();
    return query?.excludeAgreementId ? super.canActivate(context) : true;
  }
}
