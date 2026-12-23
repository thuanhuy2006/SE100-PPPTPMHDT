import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { IncidentFaultParty, IncidentResolutionType } from '@shared/types';

export class ResolveIncidentDto {
  @ApiProperty({
    enum: ['CONTINUE', 'SWAP_VEHICLE', 'TERMINATE_TRIP', 'VEHICLE_LOST'],
    description: 'Phương án quyết toán sự cố',
  })
  @IsNotEmpty()
  @IsIn(['CONTINUE', 'SWAP_VEHICLE', 'TERMINATE_TRIP', 'VEHICLE_LOST'])
  resolution_type: IncidentResolutionType;

  @ApiPropertyOptional({
    enum: ['CUSTOMER', 'VEHICLE_TECHNICAL', 'FORCE_MAJEURE'],
    description: 'Cập nhật lại bên chịu lỗi khi quyết toán (nếu thay đổi)',
  })
  @IsOptional()
  @IsIn(['CUSTOMER', 'VEHICLE_TECHNICAL', 'FORCE_MAJEURE'])
  fault_party?: IncidentFaultParty;

  @ApiPropertyOptional({ description: 'ID xe thay thế (bắt buộc khi resolution_type = SWAP_VEHICLE)' })
  @IsOptional()
  @IsUUID()
  new_vehicle_id?: string;

  @ApiPropertyOptional({ description: 'Đưa xe cũ sang MAINTENANCE (mặc định true với SWAP_VEHICLE)' })
  @IsOptional()
  @IsBoolean()
  mark_old_vehicle_maintenance?: boolean;

  @ApiPropertyOptional({ description: 'Số tiền bồi thường khách phải trả (VNĐ)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  compensation_amount?: number;

  @ApiPropertyOptional({ description: 'Số tiền hoàn trả khách hàng (VNĐ)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  refund_amount?: number;

  @ApiPropertyOptional({ description: 'Ghi chú kết luận quyết toán sự cố' })
  @IsOptional()
  @IsString()
  resolution_note?: string;
}
