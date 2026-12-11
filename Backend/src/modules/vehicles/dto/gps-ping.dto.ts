import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';

export class GpsPingDto {
  @ApiProperty({ description: 'Vĩ độ GPS', example: 11.9404 })
  @IsNotEmpty()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat: number;

  @ApiProperty({ description: 'Kinh độ GPS', example: 108.4583 })
  @IsNotEmpty()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng: number;

  @ApiPropertyOptional({ description: 'Vận tốc hiện tại (km/h)', example: 32 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  speed_kmh?: number;

  @ApiPropertyOptional({ description: 'Phần trăm pin thiết bị GPS (0-100)', example: 85 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  battery_pct?: number;

  @ApiPropertyOptional({ description: 'Alias tương thích UI (battery_percent)', example: 85 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  battery_percent?: number;

  @ApiPropertyOptional({ description: 'Nhãn vị trí mô tả', example: 'Chợ Đêm Đà Lạt' })
  @IsOptional()
  @IsString()
  location_label?: string;
}
