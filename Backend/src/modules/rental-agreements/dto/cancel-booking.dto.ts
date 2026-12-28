import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { CancelReason } from '@shared/types';

/** Lý do người dùng được gửi. DEPOSIT_EXPIRED chỉ do bộ quét đơn quá hạn cọc ghi. */
const CANCEL_REASONS: CancelReason[] = [
  'CUSTOMER_CANCELLED',
  'NO_SHOW',
  'PAYMENT_FAILED',
  'CUSTOMER_FAULT',
  'COMPANY_FAULT',
];

export class CancelBookingDto {
  @ApiPropertyOptional({ description: 'Ghi chú khi hủy' })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({ enum: CANCEL_REASONS, default: 'CUSTOMER_CANCELLED' })
  @IsOptional()
  @IsIn(CANCEL_REASONS)
  cancel_reason?: CancelReason;
}
