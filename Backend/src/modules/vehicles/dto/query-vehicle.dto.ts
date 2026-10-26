import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, IsIn, IsString } from 'class-validator';

export class QueryVehicleDto {
  @ApiPropertyOptional({ description: 'Lọc theo chi nhánh hiện tại' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo mẫu xe' })
  @IsOptional()
  @IsUUID()
  modelId?: string;

  @ApiPropertyOptional({
    enum: ['AVAILABLE', 'RESERVED', 'RENTED', 'MAINTENANCE', 'IN_TRANSIT', 'CLEANING', 'DECOMMISSIONED'],
    description: 'Trạng thái xe',
  })
  @IsOptional()
  @IsIn(['AVAILABLE', 'RESERVED', 'RENTED', 'MAINTENANCE', 'IN_TRANSIT', 'CLEANING', 'DECOMMISSIONED'])
  status?: string;

  @ApiPropertyOptional({ description: 'Tìm theo biển số xe' })
  @IsOptional()
  @IsString()
  licensePlate?: string;
}
