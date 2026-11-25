import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';

export class RegisterCustomerDto {
  @ApiProperty({
    description: 'Họ và tên khách hàng',
    example: 'Nguyễn Văn Thuận',
  })
  @IsString()
  @IsNotEmpty({ message: 'Họ và tên không được để trống' })
  fullName: string;

  @ApiProperty({
    description: 'Số điện thoại',
    example: '0987654321',
  })
  @IsString()
  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  phone: string;

  @ApiProperty({
    description: 'Địa chỉ Email',
    example: 'thuan.nguyen@example.com',
  })
  @IsEmail({}, { message: 'Định dạng Email không hợp lệ' })
  email: string;

  @ApiProperty({
    description: 'Mật khẩu (ít nhất 6 ký tự)',
    example: '123456',
  })
  @IsString()
  @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
  password: string;

  @ApiPropertyOptional({
    description: 'Số CCCD / Hộ chiếu',
    example: '079201000123',
  })
  @IsOptional()
  @IsString()
  idNumber?: string;

  @ApiPropertyOptional({
    description: 'Hạng bằng lái xe máy (A1 cho <= 125cc, A cho > 125cc)',
    example: 'A1',
    enum: ['A1', 'A'],
  })
  @IsOptional()
  @IsString()
  licenseClass?: string;

  @ApiPropertyOptional({
    description: 'Số Giấy phép lái xe',
    example: 'A1-8899123',
  })
  @IsOptional()
  @IsString()
  licenseNumber?: string;

  @ApiPropertyOptional({
    description: 'Địa chỉ thường trú',
    example: 'TP. Hồ Chí Minh',
  })
  @IsOptional()
  @IsString()
  address?: string;
}
