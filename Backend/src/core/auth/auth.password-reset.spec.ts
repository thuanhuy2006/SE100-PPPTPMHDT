import { BadRequestException } from '@nestjs/common';
import { AuthService } from './auth.service';

/**
 * customer: dòng customers tìm theo email (hoặc null)
 * authEmails: email đăng nhập thật trên Supabase Auth theo user_id
 */
function makeService(customer: any, otp: any, authEmails: Record<string, string> = { u1: 'a@x.com' }) {
  const updateUserById = jest.fn().mockResolvedValue({ error: null });
  const getUserById = jest.fn(async (id: string) =>
    authEmails[id]
      ? { data: { user: { id, email: authEmails[id] } }, error: null }
      : { data: { user: null }, error: { message: 'User not found' } },
  );
  const client = {
    from: (table: string) => {
      const chain: any = {};
      for (const m of ['select', 'eq']) chain[m] = () => chain;
      chain.limit = async () => ({ data: table === 'customers' && customer ? [customer] : [], error: null });
      return chain;
    },
    auth: { admin: { updateUserById, getUserById } },
  };
  const service = new AuthService({ getClient: () => client } as any, { get: () => null } as any, otp);
  return { service, updateUserById, getUserById };
}

describe('AuthService quên / đặt lại mật khẩu', () => {
  it('forgotPassword: email không tồn tại vẫn trả cùng thông báo, không gửi mail', async () => {
    const otp = { send: jest.fn() };
    const unknown = await makeService(null, otp).service.forgotPassword('x@x.com');
    const known = await makeService({ customer_id: 'c1', user_id: 'u1' }, otp).service.forgotPassword('a@x.com');
    expect(unknown).toEqual(known);
    expect(otp.send).toHaveBeenCalledTimes(1);
    expect(otp.send).toHaveBeenCalledWith('a@x.com', 'RESET_PASSWORD');
  });

  it('forgotPassword: nuốt lỗi chờ 60 giây để không lộ tài khoản', async () => {
    const otp = { send: jest.fn().mockRejectedValue(new BadRequestException('đợi 60 giây')) };
    await expect(
      makeService({ customer_id: 'c1', user_id: 'u1' }, otp).service.forgotPassword('a@x.com'),
    ).resolves.toBeDefined();
  });

  it('resetPassword: OTP đúng thì đổi mật khẩu trên Supabase Auth', async () => {
    const otp = { verify: jest.fn().mockResolvedValue(undefined) };
    const { service, updateUserById } = makeService({ user_id: 'u1' }, otp);
    await service.resetPassword({ email: 'a@x.com', otpCode: '123456', newPassword: 'newpass' });
    expect(otp.verify).toHaveBeenCalledWith('a@x.com', 'RESET_PASSWORD', '123456');
    expect(updateUserById).toHaveBeenCalledWith('u1', { password: 'newpass' });
  });

  it('resetPassword: OTP sai thì không đổi mật khẩu', async () => {
    const otp = { verify: jest.fn().mockRejectedValue(new BadRequestException('sai')) };
    const { service, updateUserById } = makeService({ user_id: 'u1' }, otp);
    await expect(
      service.resetPassword({ email: 'a@x.com', otpCode: '000000', newPassword: 'newpass' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('email hồ sơ bị đổi sang hộp thư khác: không gửi OTP và không đặt lại mật khẩu của tài khoản thật', async () => {
    // Nhân viên đổi customers.email của khách sang staff-owned@x.com; email đăng nhập thật vẫn là victim@x.com
    const otp = { send: jest.fn(), verify: jest.fn().mockResolvedValue(undefined) };
    const { service, updateUserById } = makeService({ customer_id: 'c1', user_id: 'u1' }, otp, {
      u1: 'victim@x.com',
    });

    await service.forgotPassword('staff-owned@x.com');
    expect(otp.send).not.toHaveBeenCalled();

    await expect(
      service.resetPassword({ email: 'staff-owned@x.com', otpCode: '123456', newPassword: 'hacked' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('hồ sơ khách bị gắn user_id của người khác: không đặt lại mật khẩu tài khoản đó', async () => {
    const otp = { send: jest.fn(), verify: jest.fn().mockResolvedValue(undefined) };
    const { service, updateUserById } = makeService({ customer_id: 'c1', user_id: 'u-admin' }, otp, {
      'u-admin': 'admin@motogo.vn',
    });
    await expect(
      service.resetPassword({ email: 'staff-owned@x.com', otpCode: '123456', newPassword: 'hacked' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('so email không phân biệt hoa thường', async () => {
    const otp = { send: jest.fn(), verify: jest.fn().mockResolvedValue(undefined) };
    const { service, updateUserById } = makeService({ user_id: 'u1' }, otp, { u1: 'A@X.com' });
    await service.resetPassword({ email: 'a@x.com', otpCode: '123456', newPassword: 'newpass' });
    expect(updateUserById).toHaveBeenCalledWith('u1', { password: 'newpass' });
  });
});
