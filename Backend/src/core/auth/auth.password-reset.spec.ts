import { BadRequestException } from '@nestjs/common';
import { AuthService } from './auth.service';

function makeService(customer: any, otp: any) {
  const updateUserById = jest.fn().mockResolvedValue({ error: null });
  const chain: any = {};
  for (const m of ['select', 'eq', 'limit']) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: customer, error: null });
  const client = { from: () => chain, auth: { admin: { updateUserById } } };
  const service = new AuthService({ getClient: () => client } as any, { get: () => null } as any, otp);
  return { service, updateUserById };
}

describe('AuthService quên / đặt lại mật khẩu', () => {
  it('forgotPassword: email không tồn tại vẫn trả cùng thông báo, không gửi mail', async () => {
    const otp = { send: jest.fn() };
    const unknown = await makeService(null, otp).service.forgotPassword('x@x.com');
    const known = await makeService({ customer_id: 'c1' }, otp).service.forgotPassword('a@x.com');
    expect(unknown).toEqual(known);
    expect(otp.send).toHaveBeenCalledTimes(1);
    expect(otp.send).toHaveBeenCalledWith('a@x.com', 'RESET_PASSWORD');
  });

  it('forgotPassword: nuốt lỗi chờ 60 giây để không lộ tài khoản', async () => {
    const otp = { send: jest.fn().mockRejectedValue(new BadRequestException('đợi 60 giây')) };
    await expect(makeService({ customer_id: 'c1' }, otp).service.forgotPassword('a@x.com')).resolves.toBeDefined();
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
});
