import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ReversePaymentDto as IReversePaymentDto } from '@shared/types';

export class ReversePaymentDto implements IReversePaymentDto {
  @ApiProperty({ description: 'Lý do đảo giao dịch (bắt buộc)', example: 'Nhân viên nhập sai số tiền' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  reason: string;
}
