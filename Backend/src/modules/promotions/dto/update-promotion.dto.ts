import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class UpdatePromotionDto {
  @ApiPropertyOptional({ description: 'Mã khuyến mãi' })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({ enum: ['PERCENTAGE', 'FIXED_AMOUNT'] })
  @IsOptional()
  @IsIn(['PERCENTAGE', 'FIXED_AMOUNT'])
  discount_type?: 'PERCENTAGE' | 'FIXED_AMOUNT';

  @ApiPropertyOptional({ description: 'Giá trị giảm (% hoặc số tiền VNĐ)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  discount_value?: number;

  @ApiPropertyOptional({ description: 'Số tiền giảm tối đa (VNĐ)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  max_discount_amount?: number;

  @ApiPropertyOptional({ description: 'Giá trị đơn tối thiểu để áp dụng' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  min_rental_amount?: number;

  @ApiPropertyOptional({ description: 'Số ngày thuê tối thiểu' })
  @IsOptional()
  @IsInt()
  @Min(1)
  min_rental_days?: number;

  @ApiPropertyOptional({ type: [String], description: 'Danh sách model_id áp dụng' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  applicable_model_ids?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Danh sách branch_id áp dụng' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  applicable_branch_ids?: string[];

  @ApiPropertyOptional({ description: 'Giới hạn số lượt dùng' })
  @IsOptional()
  @IsInt()
  @Min(1)
  usage_limit?: number;

  @ApiPropertyOptional({ description: 'Ngày bắt đầu có hiệu lực (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  start_date?: string;

  @ApiPropertyOptional({ description: 'Ngày kết thúc hiệu lực (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  end_date?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'EXPIRED', 'DISABLED'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'EXPIRED', 'DISABLED'])
  status?: 'ACTIVE' | 'EXPIRED' | 'DISABLED';
}
