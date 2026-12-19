import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterCustomerDto } from './register.dto';

const base = {
  fullName: 'Nguyễn Văn A',
  email: 'a@example.com',
  password: '123456',
};

async function phoneErrors(phone: any) {
  const dto = plainToInstance(RegisterCustomerDto, { ...base, phone });
  const errors = await validate(dto);
  return { dto, errors: errors.filter((e) => e.property === 'phone') };
}

describe('RegisterCustomerDto.phone', () => {
  it('nhận số điện thoại hợp lệ và bỏ khoảng trắng hai đầu', async () => {
    const { dto, errors } = await phoneErrors(' 0909123456 ');
    expect(errors).toHaveLength(0);
    expect(dto.phone).toBe('0909123456');
    expect((await phoneErrors('+84909123456')).errors).toHaveLength(0);
  });

  it('từ chối ký tự có thể chèn điều kiện lọc hoặc số quá ngắn', async () => {
    for (const bad of ['0909,email.neq.x', '0909123456)', 'abc', '12345', '']) {
      expect((await phoneErrors(bad)).errors.length).toBeGreaterThan(0);
    }
  });
});
