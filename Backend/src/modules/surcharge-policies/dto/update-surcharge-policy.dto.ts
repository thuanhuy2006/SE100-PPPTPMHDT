import { PartialType } from '@nestjs/swagger';
import { CreateSurchargePolicyDto } from './create-surcharge-policy.dto';

export class UpdateSurchargePolicyDto extends PartialType(CreateSurchargePolicyDto) { }

