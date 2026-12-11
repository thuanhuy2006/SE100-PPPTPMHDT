import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { OcrDocumentType } from '@shared/types';

export class OcrExtractDto {
  @ApiProperty({
    enum: ['CCCD', 'PASSPORT', 'DRIVER_LICENSE'],
    description: 'Loại giấy tờ cần trích xuất OCR',
  })
  @IsNotEmpty()
  @IsIn(['CCCD', 'PASSPORT', 'DRIVER_LICENSE'])
  document_type: OcrDocumentType;

  @ApiPropertyOptional({ description: 'Ảnh giấy tờ dạng base64 (có thể kèm data URI prefix)' })
  @IsOptional()
  @IsString()
  image_base64?: string;

  @ApiPropertyOptional({ description: 'URL công khai của ảnh giấy tờ cần quét OCR' })
  @IsOptional()
  @IsString()
  image_url?: string;

  @ApiPropertyOptional({ description: 'Văn bản thô OCR (tùy chọn cho kiểm thử hoặc client-side OCR)' })
  @IsOptional()
  @IsString()
  raw_text?: string;
}
