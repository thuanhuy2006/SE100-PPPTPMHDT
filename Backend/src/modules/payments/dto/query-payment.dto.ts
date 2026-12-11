import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, IsIn, IsDateString } from 'class-validator';
import {
  QueryPaymentDto as IQueryPaymentDto,
  PaymentMethod,
  TransactionType,
  TransactionStatus,
} from '@shared/types';

export class QueryPaymentDto implements IQueryPaymentDto {
  @ApiPropertyOptional({ description: 'Lọc theo chi nhánh thu tiền' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['CASH', 'BANK_TRANSFER', 'VNPAY'] })
  @IsOptional()
  @IsIn(['CASH', 'BANK_TRANSFER', 'VNPAY'])
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({
    enum: ['DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT', 'REFUND', 'REVERSAL'],
  })
  @IsOptional()
  @IsIn(['DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT', 'REFUND', 'REVERSAL'])
  transactionType?: TransactionType;

  @ApiPropertyOptional({ enum: ['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED'] })
  @IsOptional()
  @IsIn(['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED'])
  status?: TransactionStatus;

  @ApiPropertyOptional({ description: 'Lọc theo hợp đồng thuê' })
  @IsOptional()
  @IsUUID()
  agreementId?: string;

  @ApiPropertyOptional({ description: 'Từ ngày (ISO 8601)', example: '2026-12-01' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ description: 'Đến ngày (ISO 8601)', example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
  endDate?: string;
}
