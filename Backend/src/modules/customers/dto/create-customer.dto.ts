import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsOptional, IsEmail, IsIn, IsBoolean, IsUUID } from 'class-validator';

export class CreateCustomerDto {
  @ApiPropertyOptional({ description: 'ID tài khoản Supabase auth.users (nếu đã liên kết)' })
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @ApiProperty({ description: 'Họ và tên khách hàng', example: 'Nguyễn Văn A' })
  @IsNotEmpty()
  @IsString()
  full_name: string;

  @ApiProperty({ description: 'Số điện thoại liên hệ', example: '0912345678' })
  @IsNotEmpty()
  @IsString()
  phone: string;

  @ApiPropertyOptional({ description: 'Email liên hệ', example: 'nguyenvana@gmail.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ description: 'Địa chỉ thường trú' })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiProperty({ enum: ['CCCD', 'PASSPORT'], default: 'CCCD' })
  @IsNotEmpty()
  @IsIn(['CCCD', 'PASSPORT'])
  id_type: 'CCCD' | 'PASSPORT';

  @ApiProperty({ description: 'Số CCCD hoặc số Hộ chiếu', example: '079201001234' })
  @IsNotEmpty()
  @IsString()
  id_number: string;

  @ApiPropertyOptional({ description: 'URL ảnh mặt trước CCCD / Trang chính Passport' })
  @IsOptional()
  @IsString()
  id_front_image_url?: string;

  @ApiPropertyOptional({ description: 'URL ảnh mặt sau CCCD' })
  @IsOptional()
  @IsString()
  id_back_image_url?: string;

  @ApiPropertyOptional({ description: 'Số giấy phép lái xe (GPLX A1/A2)', example: '790123456789' })
  @IsOptional()
  @IsString()
  license_number?: string;

  @ApiPropertyOptional({ description: 'URL ảnh giấy phép lái xe' })
  @IsOptional()
  @IsString()
  license_image_url?: string;
}
