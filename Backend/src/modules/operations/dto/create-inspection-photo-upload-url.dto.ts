import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateInspectionPhotoUploadUrlDto {
  @ApiProperty({ enum: ['checkout', 'checkin'], example: 'checkout' })
  @IsNotEmpty()
  @IsIn(['checkout', 'checkin'])
  phase: 'checkout' | 'checkin';

  @ApiProperty({ description: 'ID hạng mục xe trong hợp đồng (item_id)' })
  @IsNotEmpty()
  @IsUUID()
  item_id: string;

  @ApiPropertyOptional({
    enum: ['image/jpeg', 'image/png', 'image/webp'],
    default: 'image/jpeg',
  })
  @IsOptional()
  @IsIn(['image/jpeg', 'image/png', 'image/webp'])
  content_type?: 'image/jpeg' | 'image/png' | 'image/webp';

  @ApiPropertyOptional({
    description: 'Nhãn góc chụp hoặc chữ ký (vd: front, back, left, right, odometer, customer_signature)',
    example: 'front',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  angle?: string;
}
