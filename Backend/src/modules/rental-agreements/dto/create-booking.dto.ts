import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsDateString,
  IsArray,
  ValidateNested,
  IsOptional,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';

export class BookingItemDto {
  @ApiProperty({
    description: 'ID dòng xe khách muốn thuê',
    example: 'm0000000-0000-0000-0000-000000000001',
  })
  @IsNotEmpty()
  @IsString()
  model_id: string;

  @ApiPropertyOptional({
    description: 'Phụ kiện kèm theo (Mũ bảo hiểm, Áo mưa, Giá đỡ điện thoại)',
    example: [
      { name: 'Mũ bảo hiểm', quantity: 2 },
      { name: 'Áo mưa', quantity: 1 },
      { name: 'Giá đỡ điện thoại', quantity: 1 },
    ],
  })
  @IsOptional()
  accessories?: any[];
}

export class CreateBookingDto {
  @ApiProperty({
    description: 'ID khách hàng thuê xe',
    example: 'c0000000-0000-0000-0000-000000000001',
  })
  @IsNotEmpty()
  @IsString()
  customer_id: string;

  @ApiProperty({
    description: 'ID chi nhánh nhận xe',
    example: 'b0000000-0000-0000-0000-000000000001',
  })
  @IsNotEmpty()
  @IsString()
  pickup_branch_id: string;

  @ApiProperty({
    description: 'ID chi nhánh trả xe',
    example: 'b0000000-0000-0000-0000-000000000001',
  })
  @IsNotEmpty()
  @IsString()
  return_branch_id: string;

  @ApiProperty({
    description: 'Thời gian dự kiến nhận xe (ISO 8601)',
    example: '2026-11-01T08:00:00.000Z',
  })
  @IsNotEmpty()
  @IsDateString()
  expected_pickup_at: string;

  @ApiProperty({
    description: 'Thời gian dự kiến trả xe (ISO 8601)',
    example: '2026-11-04T18:00:00.000Z',
  })
  @IsNotEmpty()
  @IsDateString()
  expected_return_at: string;

  @ApiPropertyOptional({
    description: 'Mã khuyến mãi (nếu có)',
    example: 'CHAOHANHTRINH',
  })
  @IsOptional()
  @IsString()
  promotion_code?: string;

  @ApiProperty({
    description: 'Danh sách các xe cần thuê',
    type: [BookingItemDto],
    example: [{ model_id: 'm0000000-0000-0000-0000-000000000001' }],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BookingItemDto)
  items: BookingItemDto[];

  @ApiPropertyOptional({
    description: 'Ghi chú thêm của khách hàng',
    example: 'Khách test qua Swagger UI',
  })
  @IsOptional()
  @IsString()
  note?: string;
}
