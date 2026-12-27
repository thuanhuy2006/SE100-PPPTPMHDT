import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsDateString, IsOptional, IsUUID } from 'class-validator';

/** Thông tin chuyến đi (tùy chọn). Bỏ trống thì chỉ xét hồ sơ khách tại thời điểm hiện tại. */
export class QueryEligibilityDto {
  @ApiPropertyOptional({ description: 'Giờ nhận xe dự kiến (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  pickupAt?: string;

  @ApiPropertyOptional({ description: 'Giờ trả xe dự kiến (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  returnAt?: string;

  @ApiPropertyOptional({ description: 'Các model_id muốn thuê, phân tách bằng dấu phẩy' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.split(',').map((v) => v.trim()).filter(Boolean) : value,
  )
  @IsArray()
  @IsUUID(undefined, { each: true })
  modelIds?: string[];
}
