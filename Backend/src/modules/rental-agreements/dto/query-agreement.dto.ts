import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, IsIn, IsDateString } from 'class-validator';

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
    enum: ['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED'],
    description: 'Trạng thái hợp đồng',
  })
  @IsOptional()
  @IsIn(['PENDING_DEPOSIT', 'CONFIRMED', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED'])
  status?: string;

  @ApiPropertyOptional({
    enum: ['UNPAID', 'DEPOSITED', 'FULLY_PAID'],
    description: 'Trạng thái thanh toán',
  })
  @IsOptional()
  @IsIn(['UNPAID', 'DEPOSITED', 'FULLY_PAID'])
  paymentStatus?: string;
}
