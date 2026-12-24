import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
} from 'class-validator';

export class CreateStaffDto {
  @ApiPropertyOptional({
    description:
      'ID tài khoản Supabase auth.users có sẵn (bỏ trống để backend tự tạo tài khoản mới bằng email & password)',
  })
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @ApiPropertyOptional({ description: 'ID chi nhánh trực thuộc làm việc' })
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  @ApiProperty({ description: 'Họ và tên nhân viên', example: 'Trần Văn Vận Hành' })
  @IsNotEmpty()
  @IsString()
  full_name: string;

  @ApiProperty({ description: 'Số điện thoại', example: '0988776655' })
  @IsNotEmpty()
  @IsString()
  phone: string;

  @ApiProperty({ description: 'Email đăng nhập của nhân viên', example: 'staff1@thuexemay.com' })
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @ApiPropertyOptional({
    description: 'Mật khẩu tạm (tối thiểu 6 ký tự, bắt buộc khi chưa có user_id)',
    example: 'Staff@123456',
  })
  @IsOptional()
  @IsString()
  @MinLength(6, { message: 'Mật khẩu tạm phải có ít nhất 6 ký tự' })
  password?: string;

  @ApiProperty({ enum: ['ADMIN', 'MANAGER', 'STAFF'], default: 'STAFF' })
  @IsNotEmpty()
  @IsIn(['ADMIN', 'MANAGER', 'STAFF'])
  role: 'ADMIN' | 'MANAGER' | 'STAFF';
}
