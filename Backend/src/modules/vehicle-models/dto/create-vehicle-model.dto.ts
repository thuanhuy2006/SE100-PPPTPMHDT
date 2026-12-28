import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsIn, IsOptional, IsInt, IsNumber, Min } from 'class-validator';

export class CreateVehicleModelDto {
  @ApiProperty({ description: 'Tên dòng xe', example: 'Honda Vision 2023' })
  @IsNotEmpty()
  @IsString()
  model_name: string;

  @ApiProperty({ description: 'Hãng sản xuất', example: 'Honda' })
  @IsNotEmpty()
  @IsString()
  brand: string;

  @ApiProperty({
    enum: ['SCOOTER', 'SEMI_AUTOMATIC', 'MANUAL_CLUTCH', 'ELECTRIC'],
    description: 'Loại xe (Xe ga, Xe số, Xe côn tay, Xe điện)',
    example: 'SCOOTER',
  })
  @IsNotEmpty()
  @IsIn(['SCOOTER', 'SEMI_AUTOMATIC', 'MANUAL_CLUTCH', 'ELECTRIC'])
  vehicle_type: 'SCOOTER' | 'SEMI_AUTOMATIC' | 'MANUAL_CLUTCH' | 'ELECTRIC';

  @ApiPropertyOptional({ description: 'Dung tích xi lanh (cc)', example: 110 })
  @IsOptional()
  @IsInt()
  displacement?: number;

  @ApiProperty({ description: 'Đơn giá thuê theo ngày (VNĐ)', example: 150000 })
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  daily_rent_price: number;

  @ApiPropertyOptional({ description: 'URL ảnh đại diện mẫu xe' })
  @IsOptional()
  @IsString()
  thumbnail_url?: string;

  @ApiPropertyOptional({ description: 'Mô tả thông số hoặc trang bị xe' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Mô tả bằng tiếng Anh, để trống thì web hiện mô tả tiếng Việt' })
  @IsOptional()
  @IsString()
  description_en?: string;
}
