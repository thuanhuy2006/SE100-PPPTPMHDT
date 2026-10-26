import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CreateVehicleModelDto } from './create-vehicle-model.dto';
import { IsOptional, IsIn } from 'class-validator';

export class UpdateVehicleModelDto extends PartialType(CreateVehicleModelDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'], description: 'Trạng thái kinh doanh' })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';
}
