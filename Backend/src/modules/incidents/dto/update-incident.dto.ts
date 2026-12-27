import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsIn, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { IncidentFaultParty, IncidentSeverity } from '@shared/types';

export class UpdateIncidentDto {
  @ApiPropertyOptional({ description: 'Địa điểm xảy ra sự cố' })
  @IsOptional()
  @IsString()
  location?: string;

  @ApiPropertyOptional({ description: 'Mô tả chi tiết sự cố' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Đường dẫn ảnh minh chứng trong kho incident-photos (lấy từ API cấp link tải ảnh sự cố). Không gửi ảnh base64.',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  photos?: string[];

  @ApiPropertyOptional({ enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] })
  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])
  severity?: IncidentSeverity;

  @ApiPropertyOptional({ enum: ['CUSTOMER', 'VEHICLE_TECHNICAL', 'FORCE_MAJEURE'] })
  @IsOptional()
  @IsIn(['CUSTOMER', 'VEHICLE_TECHNICAL', 'FORCE_MAJEURE'])
  fault_party?: IncidentFaultParty;

  @ApiPropertyOptional({ description: 'Báo giá sửa chữa từ gara (VNĐ)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  garage_quote_amount?: number;

  @ApiPropertyOptional({ enum: ['OPEN', 'IN_PROGRESS'] })
  @IsOptional()
  @IsIn(['OPEN', 'IN_PROGRESS'])
  status?: 'OPEN' | 'IN_PROGRESS';
}
