import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsDateString, IsOptional, IsString, IsUUID } from 'class-validator';

export class UpdateTransferOrderDto {
  @ApiPropertyOptional({
    description: 'Cập nhật danh sách ID các xe vật lý cần điều chuyển (khi lệnh còn PENDING)',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  vehicle_ids?: string[];

  @ApiPropertyOptional({ description: 'Biển số xe tải điều chuyển chuyên dụng' })
  @IsOptional()
  @IsString()
  truck_license_plate?: string;

  @ApiPropertyOptional({ description: 'Họ tên tài xế xe tải điều chuyển' })
  @IsOptional()
  @IsString()
  driver_name?: string;

  @ApiPropertyOptional({ description: 'Số điện thoại tài xế xe tải' })
  @IsOptional()
  @IsString()
  driver_phone?: string;

  @ApiPropertyOptional({ description: 'Thời gian dự kiến xe tải xuất phát (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  expected_departure_at?: string;

  @ApiPropertyOptional({ description: 'Thời gian dự kiến xe tải đến trạm đích (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  expected_arrival_at?: string;

  @ApiPropertyOptional({ description: 'Lý do hoặc ghi chú điều chuyển' })
  @IsOptional()
  @IsString()
  note?: string;
}
