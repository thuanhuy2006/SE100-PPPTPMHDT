import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    description: 'Email hoặc Số điện thoại đăng nhập',
    example: 'admin@gmail.com',
  })
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập Email hoặc Số điện thoại' })
  identifier: string;

  @ApiProperty({
    description: 'Mật khẩu tài khoản',
    example: 'Admin@123456',
  })
  @IsString()
  @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
  password: string;
}
