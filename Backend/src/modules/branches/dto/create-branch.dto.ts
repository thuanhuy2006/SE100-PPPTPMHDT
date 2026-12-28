import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsOptional, IsInt, Min, IsNumber } from 'class-validator';

export class CreateBranchDto {
  @ApiProperty({ description: 'Tên chi nhánh / trạm giao nhận', example: 'Chi nhánh Quận 1' })
  @IsNotEmpty({ message: 'Tên chi nhánh không được để trống' })
  @IsString()
  branch_name: string;

  @ApiProperty({ description: 'Địa chỉ cụ thể của trạm', example: '123 Nguyễn Thị Minh Khai, P. Bến Thành, Q.1, TP.HCM' })
  @IsNotEmpty({ message: 'Địa chỉ không được để trống' })
  @IsString()
  address: string;

  @ApiPropertyOptional({ description: 'Tên trạm bằng tiếng Anh, để trống thì web hiện tên tiếng Việt' })
  @IsOptional()
  @IsString()
  branch_name_en?: string;

  @ApiPropertyOptional({ description: 'Địa chỉ bằng tiếng Anh' })
  @IsOptional()
  @IsString()
  address_en?: string;

  @ApiPropertyOptional({ description: 'Số điện thoại hotline chi nhánh', example: '02838123456' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ description: 'Sức chứa tối đa số lượng xe của trạm bãi', example: 50, default: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  max_capacity?: number;

  @ApiPropertyOptional({ description: 'Tỷ lệ lấp đầy mục tiêu (%)', example: 85.0, default: 85.0 })
  @IsOptional()
  @IsNumber()
  target_capacity_rate?: number;
}
