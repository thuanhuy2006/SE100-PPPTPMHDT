import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsArray, ValidateNested, IsInt, Min } from 'class-validator';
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
}

export class ReceiveTransferOrderDto {
  @ApiProperty({ description: 'Danh sách ghi nhận ODO từng xe lúc trạm đích tiếp nhận', type: [ReceiveItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiveItemDto)
  items: ReceiveItemDto[];
}
