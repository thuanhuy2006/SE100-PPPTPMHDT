import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

/** Yêu cầu cấp link tải ảnh dòng xe lên kho công khai `vehicle-images`. */
export class CreateModelPhotoUploadUrlDto {
  @ApiPropertyOptional({
    enum: ['image/jpeg', 'image/png', 'image/webp'],
    default: 'image/jpeg',
  })
  @IsOptional()
  @IsIn(['image/jpeg', 'image/png', 'image/webp'])
  content_type?: 'image/jpeg' | 'image/png' | 'image/webp';
}
