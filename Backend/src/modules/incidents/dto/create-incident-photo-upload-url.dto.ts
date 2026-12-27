import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

/** [BE1-13] Yêu cầu cấp link tải ảnh sự cố lên bucket `incident-photos`. */
export class CreateIncidentPhotoUploadUrlDto {
  @ApiPropertyOptional({
    enum: ['image/jpeg', 'image/png', 'image/webp'],
    default: 'image/jpeg',
  })
  @IsOptional()
  @IsIn(['image/jpeg', 'image/png', 'image/webp'])
  content_type?: 'image/jpeg' | 'image/png' | 'image/webp';
}
