import { PickType, PartialType } from '@nestjs/swagger';
import { CreateDebtDto } from './create-debt.dto';

/** [NV-01] Chỉ sửa được mô tả và ảnh bằng chứng. */
export class UpdateDebtDto extends PartialType(
  PickType(CreateDebtDto, ['description', 'evidence_url'] as const),
) {}
