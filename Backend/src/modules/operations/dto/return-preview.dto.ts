import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsNotEmpty, IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { ReturnChargeInputDto } from './checkin.dto';

export class ReturnPreviewItemDto {
  @ApiProperty({ description: 'ID của mục thuê xe (item_id)' })
  @IsNotEmpty()
  @IsUUID()
  item_id: string;

  @ApiPropertyOptional({ type: [ReturnChargeInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReturnChargeInputDto)
  charges?: ReturnChargeInputDto[];
}

export class ReturnPreviewDto {
  @ApiProperty({ description: 'ID hợp đồng thuê xe' })
  @IsNotEmpty()
  @IsUUID()
  agreement_id: string;

  @ApiPropertyOptional({ description: 'Trạm nhận xe, ADMIN bắt buộc chọn' })
  @IsOptional()
  @IsUUID()
  return_branch_id?: string;

  @ApiProperty({ description: 'Các xe trả lần này', type: [ReturnPreviewItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReturnPreviewItemDto)
  items: ReturnPreviewItemDto[];
}
