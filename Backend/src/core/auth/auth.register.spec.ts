import { BadRequestException, ConflictException } from '@nestjs/common';
import { AuthService } from './auth.service';

function makeService(existingRows: any[], verify = jest.fn().mockResolvedValue(undefined)) {
  const orCalls: string[] = [];
  const createUser = jest.fn();
  const client = {
    from: jest.fn(() => {
      const chain: any = {
        select: () => chain,
        or: (filter: string) => {
          orCalls.push(filter);
          return chain;
        },
        limit: () => Promise.resolve({ data: existingRows, error: null }),
      };
      return chain;
    }),
    auth: { admin: { createUser } },
  };
  const service = new AuthService(
    { getClient: () => client } as any,
    { get: () => null } as any,
    { verify } as any,
  );
  return { service, orCalls, createUser, verify };
}

describe('AuthService.registerCustomer duplicate check', () => {
  const dto = {
    fullName: 'Nguyễn Văn A',
    phone: '0909123456',
    email: 'A@Example.com',
    password: '123456',
  };

  it('đặt SĐT / email trong dấu nháy khi lọc trùng', async () => {
    const { service, orCalls } = makeService([{ customer_id: 'c-1' }]);
    await expect(service.registerCustomer(dto as any)).rejects.toBeInstanceOf(ConflictException);
    expect(orCalls).toEqual(['phone.eq."0909123456",email.eq."a@example.com"']);
  });

  it('báo trùng khi SĐT và email khớp hai khách khác nhau (trước đây maybeSingle lỗi và bỏ qua)', async () => {
    const { service, createUser } = makeService([{ customer_id: 'c-1' }, { customer_id: 'c-2' }]);
    await expect(service.registerCustomer(dto as any)).rejects.toBeInstanceOf(ConflictException);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('kiểm tra OTP email trước khi tạo tài khoản; OTP sai thì không tạo', async () => {
    const verify = jest.fn().mockRejectedValue(new BadRequestException('Mã OTP không chính xác'));
    const { service, createUser } = makeService([], verify);
    await expect(service.registerCustomer({ ...dto, otpCode: '000000' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(verify).toHaveBeenCalledWith('a@example.com', 'REGISTER', '000000');
    expect(createUser).not.toHaveBeenCalled();
  });
});
