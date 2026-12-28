import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ConfirmRefundDto as IConfirmRefundDto } from '@shared/types';

export class ConfirmRefundDto implements IConfirmRefundDto {
  @ApiPropertyOptional({
    enum: ['CASH', 'BANK_TRANSFER'],
    description: 'Cách trả thật tại quầy. Bỏ trống thì giữ cách hoàn đang ghi trên khoản hoàn',
  })
  @IsOptional()
  @IsIn(['CASH', 'BANK_TRANSFER'])
  payment_method?: 'CASH' | 'BANK_TRANSFER';

  @ApiPropertyOptional({
    description: 'Mã giao dịch hoàn tiền. Bắt buộc khi chuyển khoản hoặc khi xác nhận tay khoản hoàn VNPAY',
    example: 'FT26360123456789',
  })
  @IsOptional()
  @IsString()
  @MaxLength(140)
  provider_transaction_id?: string;

  @ApiPropertyOptional({
    description: 'Ghi chú xác nhận hoàn tiền',
    example: 'Đã chuyển khoản hoàn tiền qua Vietcombank',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
