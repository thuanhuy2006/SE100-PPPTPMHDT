import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsDateString, IsOptional, IsString } from 'class-validator';

export class ExtendRentalDto {
  @ApiProperty({ description: 'Thời gian dự kiến trả xe mới sau khi gia hạn (ISO 8601)' })
  @IsNotEmpty()
  @IsDateString()
  new_expected_return_at: string;

  @ApiPropertyOptional({ description: 'Ghi chú gia hạn' })
  @IsOptional()
  @IsString()
  note?: string;
}
