import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { CreateVehicleDto } from './create-vehicle.dto';

export class UpdateVehicleDto extends PartialType(OmitType(CreateVehicleDto, ['status'] as const)) {
  @ApiPropertyOptional({
    enum: ['AVAILABLE', 'RESERVED', 'RENTED', 'MAINTENANCE', 'IN_TRANSIT', 'CLEANING', 'DECOMMISSIONED'],
  })
  @IsOptional()
  @IsIn(['AVAILABLE', 'RESERVED', 'RENTED', 'MAINTENANCE', 'IN_TRANSIT', 'CLEANING', 'DECOMMISSIONED'])
  status?: string;
}
