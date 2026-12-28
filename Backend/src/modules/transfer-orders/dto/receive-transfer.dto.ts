import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsUUID,
  IsArray,
  ValidateNested,
  IsInt,
  Min,
  IsOptional,
  IsBoolean,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ReceiveItemDto {
  @ApiProperty({ description: 'ID của xe vật lý' })
  @IsNotEmpty()
  @IsUUID()
  vehicle_id: string;

  @ApiProperty({ description: 'Số km Odometer lúc trạm đích nhận bàn giao', example: 15450 })
  @IsNotEmpty()
  @IsInt()
  @Min(0)
  odometer_at_receipt: number;

  @ApiPropertyOptional({ description: 'Đánh dấu xe bị hư hỏng trong quá trình vận chuyển để chuyển sang MAINTENANCE' })
  @IsOptional()
  @IsBoolean()
  is_damaged?: boolean;

  @ApiPropertyOptional({ description: 'Ghi chú tình trạng khi tiếp nhận tại trạm đích' })
  @IsOptional()
  @IsString()
  condition_note?: string;
}

export class ReceiveTransferOrderDto {
  @ApiProperty({ description: 'Danh sách ghi nhận ODO và hiện trạng từng xe lúc trạm đích tiếp nhận', type: [ReceiveItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiveItemDto)
  items: ReceiveItemDto[];

  @ApiPropertyOptional({
    description:
      'Các xe đã xuất bến nhưng không có mặt khi trạm đích tiếp nhận: hạng mục ghi MISSING, xe chuyển LOST. Mọi xe đã xuất bến phải nằm trong items hoặc danh sách này.',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  missing_vehicle_ids?: string[];

  @ApiPropertyOptional({ description: 'Ghi chú cho các xe bị khai thiếu' })
  @IsOptional()
  @IsString()
  missing_note?: string;
}
