import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EnteredDebtType } from '@shared/types';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsUUID,
  IsIn,
  IsNumber,
  Min,
  IsOptional,
  IsString,
  IsDateString,
  IsISO8601,
  MaxLength,
} from 'class-validator';

/** [NV-01] LATE_RETURN, LOST_ACCESSORY và UNPAID_RENTAL chỉ do hệ thống tính lúc trả xe. */
const ENTERED_DEBT_TYPES: EnteredDebtType[] = ['DAMAGE_COMPENSATION', 'TRAFFIC_FINE', 'OTHER'];

export class CreateDebtDto {
  @ApiProperty({ description: 'ID khách hàng phải chịu nợ' })
  @IsNotEmpty()
  @IsUUID()
  customer_id: string;

  @ApiPropertyOptional({ description: 'ID hợp đồng thuê xe liên quan' })
  @IsOptional()
  @IsUUID()
  agreement_id?: string;

  @ApiPropertyOptional({ description: 'ID xe thuê cụ thể' })
  @IsOptional()
  @IsUUID()
  item_id?: string;

  @ApiProperty({
    enum: ENTERED_DEBT_TYPES,
    example: 'DAMAGE_COMPENSATION',
  })
  @IsNotEmpty()
  @IsIn(ENTERED_DEBT_TYPES)
  debt_type: EnteredDebtType;

  @ApiProperty({
    description: 'Số tiền công nợ (VNĐ). Với TRAFFIC_FINE là tiền phạt, hệ thống cộng thêm phí xử lý theo cấu hình',
    example: 1200000,
  })
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  amount: number;

  @ApiPropertyOptional({ description: 'Hạn cuối cần thanh toán (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  due_date?: string;

  @ApiPropertyOptional({ description: 'Mô tả chi tiết nguyên nhân phát sinh nợ' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'URL biên bản kiểm tra hoặc hóa đơn sửa chữa hãng' })
  @IsOptional()
  @IsString()
  evidence_url?: string;

  @ApiPropertyOptional({
    description: 'Mã vi phạm của nguồn tra cứu, chỉ dùng cho TRAFFIC_FINE, để lần quét sau không ghi nợ lần hai',
    example: 'CSGT-001',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(150)
  provider_violation_id?: string;

  @ApiPropertyOptional({
    description: 'Lúc vi phạm, chỉ dùng cho TRAFFIC_FINE. Bắt buộc (cùng hợp đồng và xe) khi không có mã vi phạm',
    example: '2026-12-20T08:30:00.000Z',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  violated_at?: string;
}
