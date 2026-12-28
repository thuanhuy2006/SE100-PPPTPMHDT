import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MinLength } from 'class-validator';

export class CancelDebtDto {
  @ApiProperty({ description: 'Lý do hủy khoản nhập sai (ít nhất 5 ký tự)', minLength: 5 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(5, { message: 'Lý do hủy phải có ít nhất 5 ký tự' })
  reason: string;
}
