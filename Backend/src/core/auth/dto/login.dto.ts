import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    description: 'Email hoặc Số điện thoại đăng nhập',
    example: 'thuan.nguyen@example.com',
  })
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập Email hoặc Số điện thoại' })
  identifier: string;

  @ApiProperty({
    description: 'Mật khẩu tài khoản (Tài khoản mẫu: 123456)',
    example: '123456',
  })
  @IsString()
  @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
  password: string;
}

export class QuickLoginDto {
  @ApiProperty({
    description: 'Vai trò cần đăng nhập nhanh (CUSTOMER_A1, CUSTOMER_A, STAFF, ADMIN)',
    example: 'CUSTOMER_A1',
    enum: ['CUSTOMER_A1', 'CUSTOMER_A', 'STAFF', 'ADMIN'],
  })
  @IsString()
  @IsNotEmpty()
  role: 'CUSTOMER_A1' | 'CUSTOMER_A' | 'STAFF' | 'ADMIN';
}
