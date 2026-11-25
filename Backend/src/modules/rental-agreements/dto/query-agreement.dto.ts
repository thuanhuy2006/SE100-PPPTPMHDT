import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, IsIn } from 'class-validator';
import { AgreementStatus, PaymentStatus } from '@shared/types';

export class QueryAgreementDto {
  @ApiPropertyOptional({ description: 'Lọc theo khách hàng' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo chi nhánh nhận' })
  @IsOptional()
  @IsUUID()
  pickupBranchId?: string;

  @ApiPropertyOptional({ description: 'Lọc theo chi nhánh trả' })
  @IsOptional()
  @IsUUID()
  returnBranchId?: string;

  @ApiPropertyOptional({
    enum: ['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING', 'COMPLETED', 'CANCELLED'],
    description: 'Trạng thái hợp đồng',
  })
  @IsOptional()
  @IsIn(['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING', 'COMPLETED', 'CANCELLED'])
  status?: AgreementStatus;

  @ApiPropertyOptional({
    enum: ['UNPAID', 'DEPOSITED', 'FULLY_PAID'],
    description: 'Trạng thái thanh toán',
  })
  @IsOptional()
  @IsIn(['UNPAID', 'DEPOSITED', 'FULLY_PAID'])
  paymentStatus?: PaymentStatus;
}
