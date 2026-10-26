import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CreateCustomerDto } from './create-customer.dto';
import { IsOptional, IsBoolean } from 'class-validator';

export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {
  @ApiPropertyOptional({ description: 'Đánh dấu tài khoản có tiền sử vi phạm / bùng nợ' })
  @IsOptional()
  @IsBoolean()
  is_restricted?: boolean;
}
