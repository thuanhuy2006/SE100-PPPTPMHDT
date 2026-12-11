import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsOptional, IsUUID } from 'class-validator';
import { MaintenanceStatus } from '@shared/types';

export class QueryMaintenanceDto {
  @ApiPropertyOptional({ description: 'Lọc theo ID xe vật lý' })
  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo ID chi nhánh' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    enum: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
    description: 'Lọc theo trạng thái phiếu bảo dưỡng',
  })
  @IsOptional()
  @IsIn(['IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
  status?: MaintenanceStatus;

  @ApiPropertyOptional({ description: 'Từ ngày (YYYY-MM-DD hoặc ISO 8601)' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ description: 'Đến ngày (YYYY-MM-DD hoặc ISO 8601)' })
  @IsOptional()
  @IsDateString()
  endDate?: string;
}
