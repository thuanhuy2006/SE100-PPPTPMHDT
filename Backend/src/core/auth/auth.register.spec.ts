import { ConflictException } from '@nestjs/common';
import { AuthService } from './auth.service';

function makeService(existingRows: any[]) {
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
  );
  return { service, orCalls, createUser };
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
});
