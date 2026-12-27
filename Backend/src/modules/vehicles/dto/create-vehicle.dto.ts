import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsString, IsOptional, IsInt, Min, IsDateString, IsIn } from 'class-validator';

export class CreateVehicleDto {
  @ApiProperty({ description: 'ID dòng xe', example: 'uuid-of-model' })
  @IsNotEmpty()
  @IsUUID()
  model_id: string;

  @ApiProperty({ description: 'ID chi nhánh trạm ban đầu', example: 'uuid-of-branch' })
  @IsNotEmpty()
  @IsUUID()
  current_branch_id: string;

  @ApiProperty({ description: 'Biển số xe', example: '59-X3 888.88' })
  @IsNotEmpty()
  @IsString()
  license_plate: string;

  @ApiPropertyOptional({ description: 'Số km đồng hồ hiện tại (ODO)', example: 12000, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  odometer?: number;

  @ApiPropertyOptional({ description: 'Hạn bảo hiểm TNDS bắt buộc', example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
  insurance_expiry_date?: string;

  @ApiPropertyOptional({ description: 'Chu kỳ bảo dưỡng (km)', example: 2000, default: 2000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maintenance_interval_km?: number;

  @ApiPropertyOptional({ description: 'ODO tại lần bảo dưỡng gần nhất (km)', example: 10000, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  last_maintenance_odo?: number;

  @ApiPropertyOptional({
    enum: ['AVAILABLE', 'RESERVED', 'RENTED', 'MAINTENANCE', 'IN_TRANSIT', 'CLEANING', 'DECOMMISSIONED'],
    default: 'AVAILABLE',
  })
  @IsOptional()
  @IsIn(['AVAILABLE', 'RESERVED', 'RENTED', 'MAINTENANCE', 'IN_TRANSIT', 'CLEANING', 'DECOMMISSIONED'])
  status?: string;
}
