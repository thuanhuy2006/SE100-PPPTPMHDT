import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export class ReturnChargeInputDto {
  @ApiProperty({ description: 'Mã mục trong biểu phí', example: 'HELMET_LOST' })
  @IsNotEmpty()
  @IsString()
  policy_code: string;

  @ApiProperty({ description: 'Số lượng', example: 1 })
  @IsInt()
  @Min(1)
  quantity: number;
}

export class HeavyDamageDto {
  @ApiProperty({ description: 'Mô tả hư hỏng nặng' })
  @IsNotEmpty()
  @IsString()
  description: string;

  @ApiProperty({ description: 'Đường dẫn ảnh trong kho incident-photos, ít nhất 1 ảnh', type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  photos: string[];
}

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
    description: 'Các mục phụ thu nhân viên ghi nhận; backend tính tiền theo biểu phí của trạm nhận xe',
    type: [ReturnChargeInputDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReturnChargeInputDto)
  charges?: ReturnChargeInputDto[];

  @ApiPropertyOptional({
    description: 'Hư hỏng nặng: mở hồ sơ sự cố để quản lý định giá sau, chưa sinh công nợ',
    type: HeavyDamageDto,
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => HeavyDamageDto)
  heavy_damage?: HeavyDamageDto;
}

export class CheckinAgreementDto {
  @ApiProperty({ description: 'ID hợp đồng thuê xe' })
  @IsNotEmpty()
  @IsUUID()
  agreement_id: string;

  @ApiPropertyOptional({
    description: 'Trạm nhận xe. ADMIN bắt buộc chọn; MANAGER và STAFF luôn là trạm của mình',
  })
  @IsOptional()
  @IsUUID()
  return_branch_id?: string;

  @ApiProperty({ description: 'Danh sách nhận lại từng xe', type: [CheckinItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CheckinItemDto)
  items: CheckinItemDto[];

  @ApiPropertyOptional({
    description: 'Bắt buộc khi trả xe cuối cùng mà hợp đồng còn thiếu tiền thuê',
    enum: ['COLLECTED', 'DEBT'],
  })
  @IsOptional()
  @IsIn(['COLLECTED', 'DEBT'])
  unpaid_rent?: 'COLLECTED' | 'DEBT';

  @ApiPropertyOptional({ enum: ['CASH', 'BANK_TRANSFER'] })
  @IsOptional()
  @IsIn(['CASH', 'BANK_TRANSFER'])
  unpaid_rent_method?: 'CASH' | 'BANK_TRANSFER';

  @ApiPropertyOptional({
    description:
      'Số tiền thuê phải xử lý mà nhân viên đã xem (0 nếu chưa phải xe cuối). Khác số hiện tại thì trả 409',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  expected_unpaid_rent?: number;

  @ApiPropertyOptional({ description: 'Chữ ký khách hàng khi trả xe (storage path hoặc data URL nhỏ gọn)' })
  @IsOptional()
  @IsString()
  customer_signature?: string;

  @ApiPropertyOptional({ description: 'Chữ ký nhân viên tiếp nhận trả xe (storage path hoặc data URL nhỏ gọn)' })
  @IsOptional()
  @IsString()
  staff_signature?: string;
}
