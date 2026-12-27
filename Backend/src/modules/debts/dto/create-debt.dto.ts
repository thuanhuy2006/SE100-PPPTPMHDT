import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EnteredDebtType } from '@shared/types';
import { IsNotEmpty, IsUUID, IsIn, IsNumber, Min, IsOptional, IsString, IsDateString } from 'class-validator';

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

  @ApiProperty({ description: 'Số tiền công nợ (VNĐ)', example: 1200000 })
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
}
