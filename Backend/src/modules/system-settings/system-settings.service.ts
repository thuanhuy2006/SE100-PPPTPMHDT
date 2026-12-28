import { ConflictException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { PublicSettings, SystemSettings, UpdateSystemSettingsDto } from '@shared/types';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { applyWritePlan } from '../../core/supabase/write-plan';
import { AuditActor, auditLogOp } from '../audit-logs/audit-log.op';

const SETTING_KEYS = [
  'deposit_rate_percent',
  'booking_hold_minutes',
  'buffer_days',
  'late_grace_hours',
  'overdue_incident_hours',
  'debt_due_days',
  'traffic_fine_processing_fee',
] as const satisfies ReadonlyArray<keyof SystemSettings>;

/** [NV-06] Tham số nghiệp vụ ADMIN đổi được. Luôn đọc từ database để thay đổi có hiệu lực ngay. */
@Injectable()
export class SystemSettingsService {
  constructor(private readonly supabaseService: SupabaseService) {}

  /** Không đọc được thì báo lỗi, không tự dùng giá trị mặc định: tính sai tiền tệ hơn dừng lại. */
  async get(): Promise<SystemSettings> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('system_settings')
      .select([...SETTING_KEYS, 'updated_at'].join(', '))
      .eq('settings_id', 1)
      .single();
    if (error || !data) {
      throw new InternalServerErrorException(
        `Không thể đọc cấu hình hệ thống: ${error?.message || 'chưa có dòng cấu hình'}`,
      );
    }
    return data as unknown as SystemSettings;
  }

  async getPublic(): Promise<PublicSettings> {
    const { deposit_rate_percent, booking_hold_minutes } = await this.get();
    return { deposit_rate_percent, booking_hold_minutes };
  }

  async update(dto: UpdateSystemSettingsDto, user: AuditActor): Promise<SystemSettings> {
    const current = await this.get();
    if (Date.parse(dto.updated_at) !== Date.parse(current.updated_at)) {
      throw new ConflictException('Cấu hình vừa được người khác thay đổi, vui lòng tải lại trang rồi sửa tiếp');
    }

    const changedKeys = SETTING_KEYS.filter((key) => dto[key] !== undefined && dto[key] !== current[key]);
    if (changedKeys.length === 0) return current;

    const pick = (source: Partial<SystemSettings>) =>
      Object.fromEntries(changedKeys.map((key) => [key, source[key] as number]));
    const before = pick(current);
    const after = pick(dto);

    await applyWritePlan(this.supabaseService.getClient(), [
      {
        op: 'update',
        table: 'system_settings',
        label: 'đổi cấu hình',
        match: { settings_id: 1, ...before },
        min_rows: 1,
        values: { ...after, updated_at: new Date().toISOString() },
      },
      auditLogOp({ user, action: 'UPDATE_SETTINGS', entityType: 'SYSTEM_SETTINGS', before, after }),
    ]);
    return this.get();
  }
}
