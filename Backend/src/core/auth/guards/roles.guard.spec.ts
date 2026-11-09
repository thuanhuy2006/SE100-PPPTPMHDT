import { Reflector } from '@nestjs/core';
import { ForbiddenException } from '@nestjs/common';
import { RolesGuard } from './roles.guard';
import { SupabaseService } from '../../supabase/supabase.service';

describe('RolesGuard (RBAC Authorization - GUARD-02)', () => {
  let guard: RolesGuard;
  let reflector: Reflector;
  let supabaseService: SupabaseService;

  beforeEach(() => {
    reflector = new Reflector();
    supabaseService = {
      getClient: jest.fn(),
    } as any;
    guard = new RolesGuard(reflector, supabaseService);
  });

  const createMockContext = (user: any) => {
    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: jest.fn().mockReturnValue({
        getRequest: jest.fn().mockReturnValue({ user }),
      }),
    } as any;
  };

  it('Phải cho phép truy cập nếu endpoint không yêu cầu role nào', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(null);
    const context = createMockContext({ id: 'u1', role: 'CUSTOMER' });

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
  });

  it('Ném ForbiddenException nếu request không có thông tin user', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['ADMIN']);
    const context = createMockContext(null);

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('Phải cho phép truy cập nếu user có role hợp lệ trong requiredRoles', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['ADMIN', 'MANAGER']);
    const context = createMockContext({ id: 'u1', role: 'ADMIN' });

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
  });

  it('Ném ForbiddenException nếu role của user không nằm trong requiredRoles', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['ADMIN']);
    const context = createMockContext({ id: 'u1', role: 'STAFF' });

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('Phải tra cứu database nếu request.user chưa có thuộc tính role trực tiếp', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['STAFF']);

    const mockClient = {
      from: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          or: jest.fn().mockReturnValue({
            maybeSingle: jest.fn().mockResolvedValue({
              data: { role: 'STAFF' },
              error: null,
            }),
          }),
        }),
      }),
    };
    (supabaseService.getClient as jest.Mock).mockReturnValue(mockClient);

    const context = createMockContext({ id: 'u1' });
    const result = await guard.canActivate(context);
    expect(result).toBe(true);
  });
});
