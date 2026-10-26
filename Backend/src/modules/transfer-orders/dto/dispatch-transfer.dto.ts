import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsArray, ValidateNested, IsInt, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class DispatchItemDto {
  @ApiProperty({ description: 'ID của xe vật lý' })
  @IsNotEmpty()
  @IsUUID()
  vehicle_id: string;

  @ApiProperty({ description: 'Số km Odometer lúc bắt đầu xuất bến', example: 15400 })
  @IsNotEmpty()
  @IsInt()
  @Min(0)
  odometer_at_dispatch: number;
}

export class DispatchTransferOrderDto {
  @ApiProperty({ description: 'Danh sách ghi nhận ODO từng xe lúc xuất bến', type: [DispatchItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DispatchItemDto)
  items: DispatchItemDto[];
}
