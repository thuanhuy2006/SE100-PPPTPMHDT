import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { IncidentFaultParty, IncidentSeverity } from '@shared/types';

export class CreateIncidentDto {
  @ApiProperty({ description: 'ID hợp đồng thuê xe liên quan' })
  @IsNotEmpty()
  @IsUUID()
  agreement_id: string;

  @ApiPropertyOptional({ description: 'ID mục hợp đồng cụ thể' })
  @IsOptional()
  @IsUUID()
  item_id?: string;

  @ApiPropertyOptional({ description: 'ID xe gặp sự cố' })
  @IsOptional()
  @IsUUID()
  vehicle_id?: string;

  @ApiPropertyOptional({ description: 'ID nhân viên lập biên bản' })
  @IsOptional()
  @IsUUID()
  reported_by?: string;

  @ApiPropertyOptional({ description: 'Thời điểm xảy ra sự cố (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  occurred_at?: string;

  @ApiPropertyOptional({ description: 'Địa điểm xảy ra sự cố' })
  @IsOptional()
  @IsString()
  location?: string;

  @ApiProperty({ description: 'Mô tả chi tiết sự cố' })
  @IsNotEmpty()
  @IsString()
  description: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Đường dẫn ảnh minh chứng trong kho incident-photos (lấy từ API cấp link tải ảnh sự cố). Không gửi ảnh base64.',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  photos?: string[];

  @ApiPropertyOptional({
    enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
    default: 'MEDIUM',
  })
  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])
  severity?: IncidentSeverity;

  @ApiProperty({
    enum: ['CUSTOMER', 'VEHICLE_TECHNICAL', 'FORCE_MAJEURE'],
    description: 'Bên chịu trách nhiệm nguyên nhân sự cố',
  })
  @IsNotEmpty()
  @IsIn(['CUSTOMER', 'VEHICLE_TECHNICAL', 'FORCE_MAJEURE'])
  fault_party: IncidentFaultParty;

  @ApiPropertyOptional({ description: 'Báo giá sửa chữa dự kiến từ gara (VNĐ)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  garage_quote_amount?: number;
}
