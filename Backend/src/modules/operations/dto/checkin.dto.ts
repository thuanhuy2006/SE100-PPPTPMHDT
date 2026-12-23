import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export class CheckinItemDto {
  @ApiProperty({ description: 'ID của mục thuê xe (item_id)' })
  @IsNotEmpty()
  @IsUUID()
  item_id: string;

  @ApiProperty({ description: 'Số km Odometer lúc khách trả xe', example: 12850 })
  @IsNotEmpty()
  @IsInt()
  @Min(0)
  checkin_odometer: number;

  @ApiPropertyOptional({ description: 'Tình trạng xe lúc nhận lại (trầy xước, hỏng hóc nếu có)' })
  @IsOptional()
  @IsString()
  checkin_condition?: string;

  @ApiPropertyOptional({
    description: 'Danh sách đường dẫn Storage (bucket inspection-photos) ảnh chụp lúc nhận lại xe',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  checkin_photos?: string[];

  @ApiPropertyOptional({
    description: 'Phí bồi thường hư hỏng vật lý của xe (VNĐ) — > 0 mới chuyển xe sang MAINTENANCE',
    example: 0,
    default: 0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  damage_penalty?: number;

  @ApiPropertyOptional({
    description: 'Phí vệ sinh xe bẩn nặng (VNĐ) — xe vẫn chuyển về CLEANING, không chuyển MAINTENANCE',
    example: 0,
    default: 0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cleaning_fee?: number;

  @ApiPropertyOptional({
    description: 'Phí mất/hỏng phụ kiện (mũ bảo hiểm, áo mưa, giá đỡ) (VNĐ) — xe không chuyển MAINTENANCE',
    example: 0,
    default: 0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  accessory_fee?: number;

  @ApiPropertyOptional({ description: 'Mô tả lý do phạt hư hỏng' })
  @IsOptional()
  @IsString()
  penalty_reason?: string;

  @ApiPropertyOptional({ description: 'Mô tả lý do thu phí vệ sinh' })
  @IsOptional()
  @IsString()
  cleaning_reason?: string;

  @ApiPropertyOptional({ description: 'Mô tả phụ kiện thiếu/hỏng' })
  @IsOptional()
  @IsString()
  accessory_reason?: string;
}

export class CheckinAgreementDto {
  @ApiProperty({ description: 'ID hợp đồng thuê xe' })
  @IsNotEmpty()
  @IsUUID()
  agreement_id: string;

  @ApiProperty({ description: 'Danh sách nhận lại từng xe', type: [CheckinItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CheckinItemDto)
  items: CheckinItemDto[];

  @ApiPropertyOptional({ description: 'Chữ ký khách hàng khi trả xe (storage path hoặc data URL nhỏ gọn)' })
  @IsOptional()
  @IsString()
  customer_signature?: string;

  @ApiPropertyOptional({ description: 'Chữ ký nhân viên tiếp nhận trả xe (storage path hoặc data URL nhỏ gọn)' })
  @IsOptional()
  @IsString()
  staff_signature?: string;
}
