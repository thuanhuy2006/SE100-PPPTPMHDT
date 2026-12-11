import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { GpsStatus } from '@shared/types';

export class UpdateGpsStatusDto {
  @ApiProperty({ enum: ['ONLINE', 'SIGNAL_LOST', 'OUT_OF_ZONE'] })
  @IsNotEmpty()
  @IsIn(['ONLINE', 'SIGNAL_LOST', 'OUT_OF_ZONE'])
  gps_status: GpsStatus;

  @ApiPropertyOptional({ description: 'Ghi chú vị trí / xử lý cảnh báo' })
  @IsOptional()
  @IsString()
  location_label?: string;

  @ApiPropertyOptional({ description: 'Cập nhật vận tốc (km/h)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  speed_kmh?: number;
}
