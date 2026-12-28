import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  Equals,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export class CheckoutItemDto {
  @ApiProperty({ description: 'ID của mục thuê xe (item_id)' })
  @IsNotEmpty()
  @IsUUID()
  item_id: string;

  @ApiPropertyOptional({ description: 'ID xe vật lý (nếu chưa gán từ trước)' })
  @IsOptional()
  @IsUUID()
  vehicle_id?: string;

  @ApiProperty({ description: 'Số km Odometer lúc giao xe', example: 12500 })
  @IsNotEmpty()
  @IsInt()
  @Min(0)
  checkout_odometer: number;

  @ApiPropertyOptional({
    description: 'Ghi chú tình trạng ngoại quan xe lúc giao',
    example: 'Xe mới rửa, trầy nhẹ cánh yếm phải',
  })
  @IsOptional()
  @IsString()
  checkout_condition?: string;

  @ApiProperty({
    description: 'Danh sách tối thiểu 4 đường dẫn Storage (bucket inspection-photos) ảnh hiện trạng xe lúc bàn giao',
    example: [
      'agr-id/item-id/checkout/front-1700000000.jpg',
      'agr-id/item-id/checkout/back-1700000000.jpg',
      'agr-id/item-id/checkout/left-1700000000.jpg',
      'agr-id/item-id/checkout/right-1700000000.jpg',
    ],
  })
  @IsArray()
  @ArrayMinSize(4, { message: 'Bắt buộc cung cấp tối thiểu 4 ảnh hiện trạng xe lúc bàn giao' })
  @IsString({ each: true })
  checkout_photos: string[];

  @ApiPropertyOptional({
    description: 'Danh sách phụ kiện thực tế bàn giao cho khách',
    example: [
      { name: 'Mũ bảo hiểm', quantity: 2 },
      { name: 'Áo mưa', quantity: 1 },
      { name: 'Giá đỡ điện thoại', quantity: 1 },
    ],
  })
  @IsOptional()
  @IsArray()
  accessories?: any[];
}

export class CheckoutAgreementDto {
  @ApiProperty({ description: 'ID hợp đồng thuê xe' })
  @IsNotEmpty()
  @IsUUID()
  agreement_id: string;

  @ApiProperty({
    description:
      '[NV-02] Nhân viên xác nhận đã xem bản gốc giấy tờ của người đứng tên và bằng lái của mọi người lái',
    example: true,
  })
  @Equals(true, { message: 'Nhân viên phải xác nhận đã xem bản gốc giấy tờ trước khi giao xe' })
  originals_verified: boolean;

  @ApiProperty({ description: 'Danh sách bàn giao từng xe', type: [CheckoutItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items: CheckoutItemDto[];

  @ApiPropertyOptional({ description: 'Chữ ký khách hàng khi nhận xe (storage path hoặc data URL nhỏ gọn)' })
  @IsOptional()
  @IsString()
  customer_signature?: string;

  @ApiPropertyOptional({ description: 'Chữ ký nhân viên bàn giao xe (storage path hoặc data URL nhỏ gọn)' })
  @IsOptional()
  @IsString()
  staff_signature?: string;
}
