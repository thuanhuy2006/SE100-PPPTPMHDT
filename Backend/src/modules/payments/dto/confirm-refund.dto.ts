import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { ConfirmRefundDto as IConfirmRefundDto } from '@shared/types';

export class ConfirmRefundDto implements IConfirmRefundDto {
  @ApiProperty({
    description: 'Mã giao dịch chuyển khoản ngân hàng hoàn tiền (bắt buộc)',
    example: 'FT26360123456789',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(150)
  provider_transaction_id: string;

  @ApiPropertyOptional({
    description: 'Ghi chú xác nhận hoàn tiền',
    example: 'Đã chuyển khoản hoàn tiền qua Vietcombank',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
