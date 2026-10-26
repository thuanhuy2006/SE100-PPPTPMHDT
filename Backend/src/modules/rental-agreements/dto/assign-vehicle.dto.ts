import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID } from 'class-validator';

export class AssignVehicleDto {
  @ApiProperty({ description: 'ID của mục hợp đồng (rental_agreement_items.item_id)' })
  @IsNotEmpty()
  @IsUUID()
  item_id: string;

  @ApiProperty({ description: 'ID của xe vật lý thực tế được gán (vehicles.vehicle_id)' })
  @IsNotEmpty()
  @IsUUID()
  vehicle_id: string;
}
