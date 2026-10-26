import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, IsEmail, IsIn, IsOptional } from 'class-validator';

export class CreateStaffDto {
  @ApiProperty({ description: 'ID tài khoản Supabase auth.users' })
  @IsNotEmpty()
  @IsUUID()
  user_id: string;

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

  @ApiPropertyOptional({ description: 'Email nhân viên', example: 'staff1@thuexemay.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({ enum: ['ADMIN', 'MANAGER', 'STAFF'], default: 'STAFF' })
  @IsNotEmpty()
  @IsIn(['ADMIN', 'MANAGER', 'STAFF'])
  role: 'ADMIN' | 'MANAGER' | 'STAFF';
}
