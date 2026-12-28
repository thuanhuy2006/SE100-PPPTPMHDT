import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsOptional, IsEmail, IsIn, IsUUID, IsDateString } from 'class-validator';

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

  @ApiPropertyOptional({
    nullable: true,
    description: 'Ngày hết hạn hộ chiếu (YYYY-MM-DD). Bắt buộc có để đặt xe bằng hộ chiếu; CCCD thì để null',
  })
  @IsOptional()
  @IsDateString()
  id_expiry_date?: string | null;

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

  @ApiPropertyOptional({ description: 'Ngày sinh (YYYY-MM-DD)', example: '2000-05-10' })
  @IsOptional()
  @IsDateString()
  date_of_birth?: string;

  @ApiPropertyOptional({ description: 'Quốc tịch', example: 'VN' })
  @IsOptional()
  @IsString()
  nationality?: string;

  @ApiPropertyOptional({ enum: ['A1', 'A', 'A2', 'INTERNATIONAL'] })
  @IsOptional()
  @IsIn(['A1', 'A', 'A2', 'INTERNATIONAL'])
  license_class?: 'A1' | 'A' | 'A2' | 'INTERNATIONAL';

  @ApiPropertyOptional({ description: 'Ngày cấp GPLX (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  license_issue_date?: string;

  @ApiPropertyOptional({ description: 'Ngày hết hạn GPLX (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  license_expiry_date?: string;

  @ApiPropertyOptional({
    enum: ['PENDING', 'PRE_VERIFIED', 'ORIGINAL_VERIFIED'],
    description:
      'Chỉ nhân viên được đổi. ORIGINAL_VERIFIED chỉ đặt được qua PUT /customers/:id/verify-original',
  })
  @IsOptional()
  @IsIn(['PENDING', 'PRE_VERIFIED', 'ORIGINAL_VERIFIED'])
  kyc_status?: 'PENDING' | 'PRE_VERIFIED' | 'ORIGINAL_VERIFIED';
}
