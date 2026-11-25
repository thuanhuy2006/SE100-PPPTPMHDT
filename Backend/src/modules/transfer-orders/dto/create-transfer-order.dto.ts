import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsArray, IsOptional, IsString, IsDateString } from 'class-validator';

export class CreateTransferOrderDto {
  @ApiProperty({ description: 'ID chi nhánh xuất điều chuyển (Trạm nguồn)', example: 'uuid-of-branch-from' })
  @IsNotEmpty()
  @IsUUID()
  from_branch_id: string;

  @ApiProperty({ description: 'ID chi nhánh tiếp nhận (Trạm đích)', example: 'uuid-of-branch-to' })
  @IsNotEmpty()
  @IsUUID()
  to_branch_id: string;

  @ApiProperty({
    description: 'Danh sách ID các xe vật lý cần điều chuyển',
    example: ['uuid-of-vehicle-1', 'uuid-of-vehicle-2'],
  })
  @IsArray()
  vehicle_ids: string[];

  @ApiPropertyOptional({ description: 'Biển số xe tải điều chuyển chuyên dụng', example: '49C-123.45' })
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

  @ApiPropertyOptional({ description: 'Lý do hoặc ghi chú điều chuyển', example: 'Cân đối xe phục vụ sự kiện cuối tuần' })
  @IsOptional()
  @IsString()
  note?: string;
}
