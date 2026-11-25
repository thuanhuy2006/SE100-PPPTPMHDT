import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsUUID,
  IsDateString,
  IsArray,
  ValidateNested,
  IsOptional,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { BookingItemDto } from './create-booking.dto';

export class ModifyBookingDto {
  @ApiPropertyOptional({ description: 'ID chi nhánh nhận xe mới' })
  @IsOptional()
  @IsUUID()
  pickup_branch_id?: string;

  @ApiPropertyOptional({ description: 'ID chi nhánh trả xe mới' })
  @IsOptional()
  @IsUUID()
  return_branch_id?: string;

  @ApiPropertyOptional({ description: 'Thời gian dự kiến nhận xe mới (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  expected_pickup_at?: string;

  @ApiPropertyOptional({ description: 'Thời gian dự kiến trả xe mới (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  expected_return_at?: string;

  @ApiPropertyOptional({ description: 'Mã khuyến mãi mới (nếu đổi)' })
  @IsOptional()
  @IsString()
  promotion_code?: string;

  @ApiPropertyOptional({ description: 'Danh sách các dòng xe cập nhật', type: [BookingItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BookingItemDto)
  items?: BookingItemDto[];

  @ApiPropertyOptional({ description: 'Ghi chú cập nhật' })
  @IsOptional()
  @IsString()
  note?: string;
}
