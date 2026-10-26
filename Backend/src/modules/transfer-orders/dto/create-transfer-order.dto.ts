import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsArray, IsOptional, IsString } from 'class-validator';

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

  @ApiPropertyOptional({ description: 'Lý do hoặc ghi chú điều chuyển', example: 'Cân đối xe phục vụ sự kiện cuối tuần' })
  @IsOptional()
  @IsString()
  note?: string;
}
