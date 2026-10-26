import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsInt, Min, IsString, IsArray, IsOptional } from 'class-validator';

export class CheckoutItemDto {
  @ApiProperty({ description: 'ID của mục thuê xe (item_id)' })
  @IsNotEmpty()
  @IsUUID()
  item_id: string;

  @ApiProperty({ description: 'ID xe vật lý (nếu chưa gán từ trước)' })
  @IsOptional()
  @IsUUID()
  vehicle_id?: string;

  @ApiProperty({ description: 'Số km Odometer lúc giao xe', example: 12500 })
  @IsNotEmpty()
  @IsInt()
  @Min(0)
  checkout_odometer: number;

  @ApiPropertyOptional({ description: 'Ghi chú tình trạng ngoại quan xe lúc giao', example: 'Xe mới rửa, trầy nhẹ cánh yếm phải' })
  @IsOptional()
  @IsString()
  checkout_condition?: string;

  @ApiPropertyOptional({
    description: 'Danh sách URL ảnh chụp hiện trạng xe lúc bàn giao (4 góc, mặt đồng hồ)',
    example: ['https://storage.example.com/checkouts/photo1.jpg'],
  })
  @IsOptional()
  @IsArray()
  checkout_photos?: string[];

  @ApiPropertyOptional({
    description: 'Danh sách phụ kiện thực tế bàn giao cho khách',
    example: [
      { name: 'Mũ bảo hiểm', quantity: 2 },
      { name: 'Áo mưa', quantity: 1 },
      { name: 'Giá đỡ điện thoại', quantity: 1 },
    ],
  })
  @IsOptional()
  accessories?: any[];
}

export class CheckoutAgreementDto {
  @ApiProperty({ description: 'ID hợp đồng thuê xe' })
  @IsNotEmpty()
  @IsUUID()
  agreement_id: string;

  @ApiProperty({ description: 'Danh sách bàn giao từng xe', type: [CheckoutItemDto] })
  @IsArray()
  items: CheckoutItemDto[];
}
