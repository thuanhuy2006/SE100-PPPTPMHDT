import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CreateDebtDto } from './create-debt.dto';
import { IsOptional, IsIn } from 'class-validator';

export class UpdateDebtDto extends PartialType(CreateDebtDto) {
  @ApiPropertyOptional({ enum: ['UNPAID', 'PAID', 'CANCELLED'] })
  @IsOptional()
  @IsIn(['UNPAID', 'PAID', 'CANCELLED'])
  status?: 'UNPAID' | 'PAID' | 'CANCELLED';
}
