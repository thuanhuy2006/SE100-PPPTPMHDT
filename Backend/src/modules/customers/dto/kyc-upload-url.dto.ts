import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class KycUploadUrlDto {
  @ApiProperty({
    enum: ['id_front', 'id_back', 'license'],
    description: 'Mặt giấy tờ cần tải lên',
  })
  @IsNotEmpty()
  @IsIn(['id_front', 'id_back', 'license'])
  document_side: 'id_front' | 'id_back' | 'license';

  @ApiPropertyOptional({ description: 'Phần mở rộng tệp ảnh', example: 'jpg' })
  @IsOptional()
  @IsString()
  file_ext?: string;
}
