import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard';

describe('JwtAuthGuard (fail-closed khi chưa liên kết hồ sơ)', () => {
  const authUser = { id: 'auth-1', role: 'authenticated', email: 'x@example.com' };

  const makeContext = (headers: Record<string, string> = { authorization: 'Bearer t' }) => {
    const request: any = { headers };
    return {
      request,
      ctx: { switchToHttp: () => ({ getRequest: () => request }) } as any,
    };
  };

  const makeGuard = (getUserResult: any, profileImpl: () => Promise<any>, Guard: any = JwtAuthGuard) => {
    const supabaseService: any = {
      getClient: () => ({ auth: { getUser: jest.fn().mockResolvedValue(getUserResult) } }),
    };
    const authService: any = { getCurrentUserProfile: jest.fn().mockImplementation(profileImpl) };
    return new Guard(supabaseService, authService);
  };

  it('Gắn role và profile từ CSDL khi tài khoản đã liên kết', async () => {
    const guard = makeGuard({ data: { user: authUser }, error: null }, async () => ({
      role: 'STAFF',
      type: 'STAFF',
      branch_id: 'b-1',
      profile: { id: 's-1' },
    }));
    const { request, ctx } = makeContext();
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.user.role).toBe('STAFF');
    expect(request.user.branch_id).toBe('b-1');
  });

  it('Chặn 403 khi tài khoản Supabase chưa liên kết hồ sơ (không còn role "authenticated")', async () => {
    const guard = makeGuard({ data: { user: authUser }, error: null }, async () => {
      throw new NotFoundException();
    });
    const { request, ctx } = makeContext();
    await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    expect(request.user).toBeUndefined();
  });

  it('Chặn 401 khi token không hợp lệ', async () => {
    const guard = makeGuard({ data: { user: null }, error: { message: 'bad' } }, async () => ({}));
    const { ctx } = makeContext();
    await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('OptionalJwtAuthGuard coi tài khoản chưa liên kết như khách vãng lai', async () => {
    const guard = makeGuard(
      { data: { user: authUser }, error: null },
      async () => {
        throw new NotFoundException();
      },
      OptionalJwtAuthGuard,
    );
    const { request, ctx } = makeContext();
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });
});
