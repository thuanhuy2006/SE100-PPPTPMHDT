import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { RecoverVehicleDto as RecoverVehicle } from '@shared/types';

/** [NV-04] Đã tìm thấy xe sau khi chốt mất. */
export class RecoverVehicleDto implements RecoverVehicle {
  @ApiPropertyOptional({ description: 'Trạm nhận xe (ADMIN phải chọn, quản lý luôn nhận về trạm mình)' })
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  @ApiProperty({ description: 'Số ODO lúc nhận lại xe', example: 12850 })
  @IsInt()
  @Min(0)
  odometer: number;

  @ApiProperty({
    description: 'Đường dẫn ảnh trong kho inspection-photos (phase checkin), ít nhất 1 ảnh',
    type: [String],
  })
  @IsArray()
  @ArrayMinSize(1, { message: 'Cần ít nhất một ảnh của xe' })
  @IsString({ each: true })
  photos: string[];

  @ApiPropertyOptional({ description: 'Xe hỏng: đưa vào MAINTENANCE thay vì CLEANING' })
  @IsOptional()
  @IsBoolean()
  is_damaged?: boolean;

  @ApiPropertyOptional({ description: 'Tình trạng xe lúc tìm thấy' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
