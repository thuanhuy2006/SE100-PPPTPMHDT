import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { AuditAction, AuditEntityType, QueryAuditLogDto as IQueryAuditLogDto } from '@shared/types';

const ACTIONS: AuditAction[] = [
  'RETURN_VEHICLE',
  'CANCEL_DEBT',
  'UPDATE_MODEL_PRICE',
  'CREATE_SURCHARGE_POLICY',
  'UPDATE_SURCHARGE_POLICY',
  'DISABLE_SURCHARGE_POLICY',
  'UPDATE_SETTINGS',
  'HANDOVER_VEHICLE',
  'COLLECT_PAYMENT',
  'REFUND_PAYMENT',
  'REVERSE_PAYMENT',
  'RECOVER_VEHICLE',
];
const ENTITY_TYPES: AuditEntityType[] = [
  'RENTAL_AGREEMENT',
  'RECEIVABLE_DEBT',
  'VEHICLE_MODEL',
  'SURCHARGE_POLICY',
  'SYSTEM_SETTINGS',
  'PAYMENT_TRANSACTION',
  'VEHICLE',
];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

@ValidatorConstraint({ name: 'isCalendarDate', async: false })
class IsCalendarDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isValidCalendarDate(value);
  }
  defaultMessage(): string {
    return 'Ngày lọc phải có dạng YYYY-MM-DD và tồn tại trên lịch';
  }
}

export class QueryAuditLogDto implements IQueryAuditLogDto {
  @ApiPropertyOptional({ enum: ACTIONS })
  @IsOptional()
  @IsIn(ACTIONS)
  action?: AuditAction;

  @ApiPropertyOptional({ enum: ENTITY_TYPES })
  @IsOptional()
  @IsIn(ENTITY_TYPES)
  entity_type?: AuditEntityType;

  @ApiPropertyOptional({ description: 'ID đối tượng bị tác động' })
  @IsOptional()
  @IsString()
  entity_id?: string;

  @ApiPropertyOptional({ description: 'ID nhân viên thực hiện' })
  @IsOptional()
  @IsUUID()
  actor_id?: string;

  @ApiPropertyOptional({ description: 'Từ ngày (giờ Việt Nam)', example: '2026-12-01' })
  @IsOptional()
  @Validate(IsCalendarDateConstraint)
  from?: string;

  @ApiPropertyOptional({ description: 'Đến hết ngày (giờ Việt Nam)', example: '2026-12-31' })
  @IsOptional()
  @Validate(IsCalendarDateConstraint)
  to?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
