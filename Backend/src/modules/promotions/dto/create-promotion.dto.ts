import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsIn, IsNumber, Min, IsOptional, IsInt, IsDateString } from 'class-validator';

export class CreatePromotionDto {
  @ApiProperty({ description: 'Mã khuyến mãi', example: 'HELLOSUMMER2026' })
  @IsNotEmpty()
  @IsString()
  code: string;

  @ApiProperty({ enum: ['PERCENTAGE', 'FIXED_AMOUNT'], example: 'PERCENTAGE' })
  @IsNotEmpty()
  @IsIn(['PERCENTAGE', 'FIXED_AMOUNT'])
  discount_type: 'PERCENTAGE' | 'FIXED_AMOUNT';

  @ApiProperty({ description: 'Giá trị giảm (% hoặc số tiền VNĐ)', example: 10 })
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  discount_value: number;

  @ApiPropertyOptional({ description: 'Số tiền giảm tối đa (VNĐ)', example: 100000 })
  @IsOptional()
  @IsNumber()
  max_discount_amount?: number;

  @ApiPropertyOptional({ description: 'Giá trị đơn tối thiểu để áp dụng', example: 300000, default: 0 })
  @IsOptional()
  @IsNumber()
  min_rental_amount?: number;

  @ApiPropertyOptional({ description: 'Giới hạn số lượt dùng' })
  @IsOptional()
  @IsInt()
  usage_limit?: number;

  @ApiProperty({ description: 'Ngày bắt đầu có hiệu lực', example: '2026-06-01' })
  @IsNotEmpty()
  @IsDateString()
  start_date: string;

  @ApiProperty({ description: 'Ngày kết thúc hiệu lực', example: '2026-08-31' })
  @IsNotEmpty()
  @IsDateString()
  end_date: string;
}
