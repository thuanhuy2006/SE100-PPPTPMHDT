import { IsNumber, IsOptional, IsBoolean, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CalculateSurchargeDto as ICalculateSurchargeDto } from '@shared/types';

export class CalculateSurchargeDto implements ICalculateSurchargeDto {
  @ApiProperty({ description: 'Đơn giá thuê xe theo ngày (VNĐ)', example: 150000 })
  @IsNumber()
  @Min(0)
  dailyPrice: number;

  @ApiPropertyOptional({ description: 'Số giờ trả xe trễ so với hợp đồng', default: 0, example: 3.5 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  hoursLate?: number;

  @ApiPropertyOptional({ description: 'Phát hiện hư hại, trầy xước mới khi trả xe', default: false })
  @IsOptional()
  @IsBoolean()
  hasNewDamage?: boolean;

  @ApiPropertyOptional({
    description: 'Báo giá sửa chữa chính thức từ xưởng/gara (bắt buộc nếu có hư hỏng mới)',
    nullable: true,
    example: 350000,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  garageRepairQuoteAmount?: number | null;

  @ApiPropertyOptional({ description: 'Số mũ bảo hiểm bị mất', default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  missingHelmets?: number;

  @ApiPropertyOptional({ description: 'Số áo mưa bị mất', default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  missingRaincoats?: number;

  @ApiPropertyOptional({ description: 'Số giá đỡ điện thoại bị mất', default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  missingPhoneHolders?: number;

  @ApiPropertyOptional({ description: 'Xe bị bám bùn đất nặng cần vệ sinh chuyên sâu', default: false })
  @IsOptional()
  @IsBoolean()
  isHeavyDirt?: boolean;
}

