import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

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
  @Min(0)
  max_discount_amount?: number;

  @ApiPropertyOptional({ description: 'Giá trị đơn tối thiểu để áp dụng', example: 300000, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  min_rental_amount?: number;

  @ApiPropertyOptional({ description: 'Số ngày thuê tối thiểu để áp dụng', example: 3, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  min_rental_days?: number;

  @ApiPropertyOptional({ type: [String], description: 'Danh sách model_id được áp dụng (bỏ trống = mọi dòng xe)' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  applicable_model_ids?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Danh sách branch_id được áp dụng (bỏ trống = mọi chi nhánh)' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  applicable_branch_ids?: string[];

  @ApiPropertyOptional({ description: 'Giới hạn số lượt dùng' })
  @IsOptional()
  @IsInt()
  @Min(1)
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
