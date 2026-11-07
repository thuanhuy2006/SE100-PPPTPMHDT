import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsOptional, IsString, IsBoolean } from 'class-validator';

export class SwapVehicleDto {
  @ApiProperty({ description: 'ID của mục hợp đồng cần đổi xe (rental_agreement_items.item_id)' })
  @IsNotEmpty()
  @IsUUID()
  item_id: string;

  @ApiProperty({ description: 'ID của xe vật lý thay thế (cùng phân khúc hoặc cao hơn, không tăng giá)' })
  @IsNotEmpty()
  @IsUUID()
  new_vehicle_id: string;

  @ApiPropertyOptional({ description: 'Lý do đổi xe (sự cố kỹ thuật, tai nạn, thiếu suất)' })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({ description: 'Chuyển xe cũ sang trạng thái MAINTENANCE (mặc định true)' })
  @IsOptional()
  @IsBoolean()
  mark_old_vehicle_maintenance?: boolean;
}
