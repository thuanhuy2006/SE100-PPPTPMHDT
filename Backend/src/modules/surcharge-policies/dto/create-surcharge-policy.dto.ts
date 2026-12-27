import { IsString, IsNotEmpty, IsNumber, IsOptional, IsEnum, IsBoolean, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CreateSurchargePolicyDto as ICreateSurchargePolicyDto, SurchargeCategory } from '@shared/types';

export class CreateSurchargePolicyDto implements ICreateSurchargePolicyDto {
  @ApiProperty({ description: 'Mã định danh chính sách phụ thu', example: 'HELMET_LOST' })
  @IsString()
  @IsNotEmpty()
  policy_code: string;

  @ApiProperty({ description: 'Tên hiển thị của chính sách', example: 'Phí bồi thường mất mũ bảo hiểm' })
  @IsString()
  @IsNotEmpty()
  policy_name: string;

  @ApiPropertyOptional({
    description: 'Loại biểu phí: phụ kiện, vệ sinh, hư hỏng',
    enum: ['ACCESSORY', 'CLEANING', 'DAMAGE'],
    default: 'DAMAGE',
  })
  @IsOptional()
  @IsEnum(['ACCESSORY', 'CLEANING', 'DAMAGE'])
  category?: SurchargeCategory;

  @ApiPropertyOptional({
    description: 'Cách tính phụ thu',
    enum: ['FIXED_AMOUNT', 'PERCENT_DAILY_PRICE'],
    default: 'FIXED_AMOUNT',
  })
  @IsOptional()
  @IsEnum(['FIXED_AMOUNT', 'PERCENT_DAILY_PRICE'])
  charge_type?: 'FIXED_AMOUNT' | 'PERCENT_DAILY_PRICE';

  @ApiProperty({ description: 'Số tiền hoặc tỷ lệ phần trăm', example: 150000 })
  @IsNumber()
  @Min(0)
  amount: number;

  @ApiPropertyOptional({ description: 'ID chi nhánh áp dụng riêng (null = toàn hệ thống)' })
  @IsOptional()
  @IsString()
  branch_id?: string | null;

  @ApiPropertyOptional({ description: 'Trạng thái kích hoạt', default: true })
  @IsOptional()
  @IsBoolean()
  is_active?: boolean;

  @ApiPropertyOptional({ description: 'Mô tả chi tiết quy định' })
  @IsOptional()
  @IsString()
  description?: string;
}

