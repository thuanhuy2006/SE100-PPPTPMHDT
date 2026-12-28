import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID, IsIn, IsNumber, Min, IsOptional, IsString } from 'class-validator';

export class CreatePaymentDto {
  @ApiPropertyOptional({ description: 'ID hợp đồng thuê xe liên quan' })
  @IsOptional()
  @IsUUID()
  agreement_id?: string;

  @ApiPropertyOptional({ description: 'ID khoản nợ cần thanh toán (nếu trả nợ)' })
  @IsOptional()
  @IsUUID()
  debt_id?: string;

  @ApiPropertyOptional({ description: 'ID chi nhánh thực hiện thu tiền' })
  @IsOptional()
  @IsUUID()
  branch_id?: string;

  @ApiProperty({
    description: 'Khoản hoàn (REFUND) do hệ thống tạo, không nhập tay',
    enum: ['DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT'],
    example: 'DEPOSIT',
  })
  @IsNotEmpty()
  @IsIn(['DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT'])
  transaction_type: 'DEPOSIT' | 'RENTAL_PAYMENT' | 'SURCHARGE' | 'DEBT_PAYMENT';

  @ApiProperty({
    enum: ['CASH', 'BANK_TRANSFER', 'VNPAY'],
    example: 'VNPAY',
  })
  @IsNotEmpty()
  @IsIn(['CASH', 'BANK_TRANSFER', 'VNPAY'])
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'VNPAY';

  @ApiProperty({ description: 'Số tiền thanh toán (VNĐ)', example: 350000 })
  @IsNotEmpty()
  @IsNumber()
  @Min(1000)
  amount: number;

  @ApiPropertyOptional({ description: 'Mã tham chiếu giao dịch cổng thanh toán hoặc ngân hàng' })
  @IsOptional()
  @IsString()
  provider_transaction_id?: string;
}
