import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsUUID,
  IsDateString,
  IsArray,
  ValidateNested,
  IsOptional,
  IsString,
  IsIn,
  IsBoolean,
  IsInt,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { RentalChannel } from '@shared/types';

export class BookingItemDto {
  @ApiProperty({ description: 'ID dòng xe khách muốn thuê', example: 'uuid-of-model' })
  @IsNotEmpty()
  @IsUUID()
  model_id: string;

  @ApiPropertyOptional({ description: 'ID xe vật lý cụ thể (nếu khách Walk-in nhận xe ngay tại quầy)' })
  @IsOptional()
  @IsUUID()
  vehicle_id?: string;

  @ApiPropertyOptional({
    description: 'Phụ kiện kèm theo (Mũ bảo hiểm, Áo mưa, Giá đỡ điện thoại)',
    example: [
      { name: 'Mũ bảo hiểm', quantity: 2 },
      { name: 'Áo mưa', quantity: 1 },
      { name: 'Giá đỡ điện thoại', quantity: 1 },
    ],
  })
  @IsOptional()
  accessories?: { name: string; quantity: number }[];
}

export class CreateBookingDto {
  @ApiProperty({ description: 'ID khách hàng thuê xe', example: 'uuid-of-customer' })
  @IsNotEmpty()
  @IsUUID()
  customer_id: string;

  @ApiProperty({ description: 'ID chi nhánh nhận xe', example: 'uuid-of-branch-pickup' })
  @IsNotEmpty()
  @IsUUID()
  pickup_branch_id: string;

  @ApiProperty({ description: 'ID chi nhánh trả xe', example: 'uuid-of-branch-return' })
  @IsNotEmpty()
  @IsUUID()
  return_branch_id: string;

  @ApiProperty({ description: 'Thời gian dự kiến nhận xe (ISO 8601)', example: '2026-11-01T08:00:00Z' })
  @IsNotEmpty()
  @IsDateString()
  expected_pickup_at: string;

  @ApiProperty({ description: 'Thời gian dự kiến trả xe (ISO 8601)', example: '2026-11-03T18:00:00Z' })
  @IsNotEmpty()
  @IsDateString()
  expected_return_at: string;

  @ApiPropertyOptional({ description: 'Mã khuyến mãi (nếu bỏ trống hệ thống tự chọn chương trình lễ ưu đãi cao nhất)', example: 'HELLOSUMMER2026' })
  @IsOptional()
  @IsString()
  promotion_code?: string;

  @ApiPropertyOptional({ description: 'Kênh giao dịch (ONLINE hoặc WALK_IN)', enum: ['ONLINE', 'WALK_IN'] })
  @IsOptional()
  @IsIn(['ONLINE', 'WALK_IN'])
  rental_channel?: RentalChannel;

  @ApiPropertyOptional({ description: 'Khách Walk-in nhận xe ngay tại quầy (không giữ chỗ 15p, không thu cọc riêng)' })
  @IsOptional()
  @IsBoolean()
  immediate_checkout?: boolean;

  @ApiPropertyOptional({ description: 'Số ngày đệm tối thiểu giữa hai hợp đồng (mặc định 1 ngày)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  buffer_days?: number;

  @ApiProperty({ description: 'Danh sách các xe cần thuê', type: [BookingItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BookingItemDto)
  items: BookingItemDto[];

  @ApiPropertyOptional({ description: 'Ghi chú thêm của khách hàng' })
  @IsOptional()
  @IsString()
  note?: string;
}
