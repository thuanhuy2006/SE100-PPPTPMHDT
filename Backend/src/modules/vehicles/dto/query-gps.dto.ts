import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { GpsStatus } from '@shared/types';

export class QueryGpsDto {
  @ApiPropertyOptional({ description: 'Lọc theo chi nhánh hiện tại của xe' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['ONLINE', 'SIGNAL_LOST', 'OUT_OF_ZONE'] })
  @IsOptional()
  @IsIn(['ONLINE', 'SIGNAL_LOST', 'OUT_OF_ZONE'])
  gpsStatus?: GpsStatus;
}
