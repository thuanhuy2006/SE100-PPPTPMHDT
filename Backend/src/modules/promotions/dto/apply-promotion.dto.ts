import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsNumber, Min } from 'class-validator';

export class ApplyPromotionDto {
  @ApiProperty({ description: 'Mã voucher khách hàng nhập', example: 'HELLOSUMMER2026' })
  @IsNotEmpty()
  @IsString()
  code: string;

  @ApiProperty({ description: 'Tổng tiền thuê tạm tính trước giảm giá', example: 500000 })
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  total_rental_amount: number;
}
