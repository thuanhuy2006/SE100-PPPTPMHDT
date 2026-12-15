import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsInt, Min, IsString, IsArray, IsOptional, IsNumber, IsBoolean } from 'class-validator';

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

  @ApiPropertyOptional({ description: 'Danh sách URL ảnh chụp lúc nhận lại xe' })
  @IsOptional()
  @IsArray()
  checkin_photos?: string[];

  @ApiPropertyOptional({ description: 'Tiền phạt bồi thường hư hỏng hoặc mất phụ kiện (VNĐ)', example: 0, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  damage_penalty?: number;

  @ApiPropertyOptional({ description: 'Mô tả lý do phạt hư hỏng' })
  @IsOptional()
  @IsString()
  penalty_reason?: string;
}

export class CheckinAgreementDto {
  @ApiProperty({ description: 'ID hợp đồng thuê xe' })
  @IsNotEmpty()
  @IsUUID()
  agreement_id: string;

  @ApiProperty({ description: 'Danh sách nhận lại từng xe', type: [CheckinItemDto] })
  @IsArray()
  items: CheckinItemDto[];
  @ApiPropertyOptional({
    description:
      '[FE-ADMIN-03] Xe có hư hại thân vỏ mới hay không. Nếu false, damage_penalty chỉ là phụ thu phụ kiện / vệ sinh: xe về CLEANING và công nợ ghi loại OTHER. Bỏ trống: suy ra từ damage_penalty > 0.',
  })
  @IsOptional()
  @IsBoolean()
  has_new_damage?: boolean;
}
