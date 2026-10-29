import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { SupabaseService } from '../supabase/supabase.service';

describe('AuthService (JWT Authentication & RBAC Profiles - TC-01, TC-05)', () => {
  let service: AuthService;

  beforeEach(async () => {
    const mockSupabase = {
      getClient: jest.fn().mockReturnValue({
        auth: {
          signInWithPassword: jest.fn().mockResolvedValue({
            data: { session: null, user: null },
            error: { message: 'Invalid login credentials' },
          }),
          signUp: jest.fn().mockResolvedValue({ data: null, error: null }),
        },
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: SupabaseService, useValue: mockSupabase },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('Authentication Flow', () => {
    it('Phải đăng nhập thành công với tài khoản khách hàng mẫu (Seed User)', async () => {
      const res = await service.login({
        identifier: '0987654321',
        password: '123456',
      });

      expect(res.access_token).toBeDefined();
      expect(res.user.role).toBe('CUSTOMER');
      expect(res.user.fullName).toBe('Nguyễn Văn Thuận');
    });

    it('Phải đăng nhập thành công với tài khoản Admin', async () => {
      const res = await service.login({
        identifier: 'admin@motogo.vn',
        password: 'admin123',
      });

      expect(res.access_token).toBeDefined();
      expect(res.user.role).toBe('ADMIN');
      expect(res.user.type).toBe('STAFF');
    });

    it('Ném lỗi UnauthorizedException khi sai mật khẩu', async () => {
      await expect(
        service.login({
          identifier: 'admin@motogo.vn',
          password: 'wrongpassword',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('Ném lỗi UnauthorizedException khi tài khoản không tồn tại', async () => {
      await expect(
        service.login({
          identifier: 'nonexistent@example.com',
          password: '123',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
