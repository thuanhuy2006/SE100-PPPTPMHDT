import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { SupabaseService } from '../supabase/supabase.service';

describe('AuthService (Supabase Cloud Authentication & RBAC Profiles)', () => {
  let service: AuthService;
  let mockSupabase: any;

  beforeEach(async () => {
    mockSupabase = {
      getClient: jest.fn().mockReturnValue({
        auth: {
          signInWithPassword: jest.fn().mockImplementation(({ email, password }) => {
            if (email === 'admin@gmail.com' && password === 'admin123') {
              return Promise.resolve({
                data: {
                  session: { access_token: 'mock-supabase-jwt-token' },
                  user: {
                    id: 'staff-uuid-001',
                    email: 'admin@gmail.com',
                    user_metadata: { role: 'ADMIN', full_name: 'Quản Trị Viên' },
                  },
                },
                error: null,
              });
            }
            return Promise.resolve({
              data: { session: null, user: null },
              error: { message: 'Invalid login credentials' },
            });
          }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          or: jest.fn().mockReturnThis(),
          maybeSingle: jest.fn().mockResolvedValue({
            data: {
              staff_id: 'staff-uuid-001',
              user_id: 'staff-uuid-001',
              full_name: 'Quản Trị Viên Hệ Thống',
              phone: '0522074560',
              email: 'admin@gmail.com',
              role: 'ADMIN',
              status: 'ACTIVE',
            },
            error: null,
          }),
        }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: OtpService, useValue: {} },
        { provide: SupabaseService, useValue: mockSupabase },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue(null), // Để dùng mock client trực tiếp
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('Authentication Flow (Supabase Cloud Auth)', () => {
    it('Phải đăng nhập thành công với tài khoản Admin trên Supabase', async () => {
      const res = await service.login({
        identifier: 'admin@gmail.com',
        password: 'admin123',
      });

      expect(res.access_token).toBe('mock-supabase-jwt-token');
      expect(res.user.role).toBe('ADMIN');
      expect(res.user.type).toBe('STAFF');
      expect(res.user.phone).toBe('0522074560');
    });

    it('Ném lỗi UnauthorizedException khi sai mật khẩu trên Supabase Auth', async () => {
      await expect(
        service.login({
          identifier: 'admin@gmail.com',
          password: 'wrongpassword',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('Không trả nguyên văn thông báo lỗi của Supabase khi đăng nhập sai', async () => {
      await expect(
        service.login({ identifier: 'admin@gmail.com', password: 'wrongpassword' }),
      ).rejects.toThrow('Tài khoản hoặc mật khẩu không chính xác');
    });

    it('Ném lỗi UnauthorizedException khi tài khoản không tồn tại trên Supabase', async () => {
      await expect(
        service.login({
          identifier: 'nonexistent@example.com',
          password: '1234567890',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
