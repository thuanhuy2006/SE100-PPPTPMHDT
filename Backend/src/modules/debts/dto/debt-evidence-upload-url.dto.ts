import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { CreateIncidentPhotoUploadUrlDto } from '../../incidents/dto/create-incident-photo-upload-url.dto';

/** [FE-ADMIN-19] Yêu cầu cấp link tải ảnh bằng chứng của khoản nợ. */
export class DebtEvidenceUploadUrlDto extends CreateIncidentPhotoUploadUrlDto {
  @ApiProperty({ description: 'ID hợp đồng liên quan đến khoản nợ' })
  @IsUUID()
  agreement_id: string;
}
