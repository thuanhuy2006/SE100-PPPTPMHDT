import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsISO8601, Max, Min, ValidateIf } from 'class-validator';
import { UpdateSystemSettingsDto as IUpdateSystemSettingsDto } from '@shared/types';

/** Số nguyên trong giới hạn; bỏ trống được nhưng không nhận null. Giới hạn khớp CHECK của migration 021. */
const Setting = (description: string, min: number, max: number) =>
  applyDecorators(
    ApiPropertyOptional({ description, minimum: min, maximum: max }),
    ValidateIf((_, value) => value !== undefined),
    IsInt({ message: `${description} phải là số nguyên` }),
    Min(min, { message: `${description} phải từ ${min} trở lên` }),
    Max(max, { message: `${description} không được quá ${max}` }),
  );

export class UpdateSystemSettingsDto implements IUpdateSystemSettingsDto {
  @ApiProperty({ description: 'updated_at của bản cấu hình đang xem' })
  @IsISO8601()
  updated_at: string;

  @Setting('Tỷ lệ cọc (%)', 1, 100)
  deposit_rate_percent?: number;

  @Setting('Thời gian giữ chỗ chờ cọc (phút)', 5, 1440)
  booking_hold_minutes?: number;

  @Setting('Số ngày đệm giữa hai lượt thuê', 0, 30)
  buffer_days?: number;

  @Setting('Ân hạn trả trễ (giờ)', 0, 24)
  late_grace_hours?: number;

  @Setting('Mở hồ sơ sự cố sau khi quá hạn (giờ)', 1, 720)
  overdue_incident_hours?: number;

  @Setting('Hạn trả công nợ (ngày)', 1, 365)
  debt_due_days?: number;

  @Setting('Phí xử lý mỗi khoản phạt nguội (đồng)', 0, 10000000)
  traffic_fine_processing_fee?: number;
}
