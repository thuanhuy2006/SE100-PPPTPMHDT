import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class ApplyPromotionDto {
  @ApiProperty({ description: 'Mã voucher khách hàng nhập', example: 'HELLOSUMMER2026' })
  @IsNotEmpty()
  @IsString()
  code: string;

  @ApiProperty({ description: 'Tổng tiền thuê tạm tính trước giảm giá', example: 500000 })
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  total_rental_amount: number;

  @ApiPropertyOptional({ description: 'Số ngày thuê của đơn hàng', example: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  rental_days?: number;

  @ApiPropertyOptional({ description: 'Chi nhánh nhận xe (branch_id)' })
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  @ApiPropertyOptional({ type: [String], description: 'Danh sách model_id các xe trong đơn' })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  model_ids?: string[];
}
