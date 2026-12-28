import { ConflictException, InternalServerErrorException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ROLES_KEY } from '../../core/auth/decorators/roles.decorator';
import { UpdateSystemSettingsDto } from './dto/update-system-settings.dto';
import { SystemSettingsController } from './system-settings.controller';
import { SystemSettingsService } from './system-settings.service';

const UPDATED_AT = '2026-12-28T01:00:00+00:00';
const admin = { role: 'ADMIN', profile: { id: 'staff-1', fullName: 'Quản trị viên A' } };

describe('SystemSettingsService', () => {
  let row: any;
  let readError: any;
  let rpcError: any;
  let plans: any[][];
  let service: SystemSettingsService;

  beforeEach(() => {
    row = {
      deposit_rate_percent: 30,
      booking_hold_minutes: 15,
      buffer_days: 1,
      late_grace_hours: 2,
      overdue_incident_hours: 24,
      debt_due_days: 7,
      traffic_fine_processing_fee: 0,
      updated_at: UPDATED_AT,
    };
    readError = null;
    rpcError = null;
    plans = [];
    const client = {
      from: () => {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          single: async () => (readError ? { data: null, error: readError } : { data: { ...row }, error: null }),
        };
        return chain;
      },
      rpc: async (_fn: string, { p_ops }: any) => {
        if (rpcError) return { data: null, error: rpcError };
        plans.push(p_ops);
        Object.assign(row, p_ops[0].values);
        return { data: [], error: null };
      },
    };
    service = new SystemSettingsService({ getClient: () => client } as any);
  });

  it('đọc lỗi thì báo lỗi, không tự dùng giá trị mặc định', async () => {
    readError = { message: 'relation "system_settings" does not exist' };
    await expect(service.get()).rejects.toThrow(InternalServerErrorException);
  });

  it('API công khai chỉ có tỷ lệ cọc và thời gian giữ chỗ', async () => {
    await expect(service.getPublic()).resolves.toEqual({ deposit_rate_percent: 30, booking_hold_minutes: 15 });
  });

  it('đổi tham số và ghi nhật ký trong cùng một lần ghi, chỉ gồm trường đổi', async () => {
    const saved = await service.update(
      { updated_at: UPDATED_AT, debt_due_days: 10, deposit_rate_percent: 30 },
      admin,
    );

    expect(plans).toHaveLength(1);
    const [update, audit] = plans[0];
    expect(update).toMatchObject({
      op: 'update',
      table: 'system_settings',
      match: { settings_id: 1, debt_due_days: 7 },
      min_rows: 1,
      values: { debt_due_days: 10, updated_at: expect.any(String) },
    });
    expect(update.values).not.toHaveProperty('deposit_rate_percent');
    expect(audit).toMatchObject({
      op: 'insert',
      table: 'audit_logs',
      values: {
        actor_id: 'staff-1',
        action: 'UPDATE_SETTINGS',
        entity_type: 'SYSTEM_SETTINGS',
        before_data: { debt_due_days: 7 },
        after_data: { debt_due_days: 10 },
      },
    });
    expect(plans[0]).toHaveLength(2);
    expect(saved.debt_due_days).toBe(10);
    expect(saved.updated_at).not.toBe(UPDATED_AT);
  });

  it('không đổi gì thì không ghi', async () => {
    await expect(service.update({ updated_at: UPDATED_AT, debt_due_days: 7 }, admin)).resolves.toMatchObject({
      debt_due_days: 7,
    });
    expect(plans).toEqual([]);
  });

  it('người khác đã lưu sau lúc mở trang thì bị từ chối 409', async () => {
    row.updated_at = '2026-12-28T02:00:00+00:00';
    row.debt_due_days = 10;
    await expect(service.update({ updated_at: UPDATED_AT, debt_due_days: 14 }, admin)).rejects.toThrow(
      ConflictException,
    );
    expect(plans).toEqual([]);
  });

  it('cùng thời điểm nhưng khác cách viết múi giờ thì vẫn là một bản', async () => {
    await service.update({ updated_at: '2026-12-28T01:00:00.000Z', debt_due_days: 10 }, admin);
    expect(plans).toHaveLength(1);
  });

  it('bị chen ngang giữa lúc đọc và ghi thì trả 409', async () => {
    rpcError = { message: 'WRITE_PLAN_GUARD: cấu hình on system_settings matched 0 row(s), expected at least 1' };
    await expect(service.update({ updated_at: UPDATED_AT, debt_due_days: 10 }, admin)).rejects.toThrow(
      ConflictException,
    );
  });
});

describe('Quyền và tham số của API cấu hình', () => {
  const proto = SystemSettingsController.prototype;

  it('chỉ ADMIN đọc và sửa cấu hình đầy đủ', () => {
    expect(Reflect.getMetadata(ROLES_KEY, proto.get)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(ROLES_KEY, proto.update)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(GUARDS_METADATA, proto.get)).toHaveLength(2);
    expect(Reflect.getMetadata(GUARDS_METADATA, proto.update)).toHaveLength(2);
  });

  it('phần công khai không cần đăng nhập', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SystemSettingsController)).toBeUndefined();
    expect(Reflect.getMetadata(GUARDS_METADATA, proto.getPublic)).toBeUndefined();
  });

  const errorFields = async (body: object) =>
    (await validate(plainToInstance(UpdateSystemSettingsDto, { updated_at: UPDATED_AT, ...body }))).map(
      (e) => e.property,
    );

  it.each([
    ['deposit_rate_percent', 0],
    ['deposit_rate_percent', 101],
    ['deposit_rate_percent', 30.5],
    ['deposit_rate_percent', '40'],
    ['deposit_rate_percent', null],
    ['booking_hold_minutes', 4],
    ['booking_hold_minutes', 1441],
    ['buffer_days', -1],
    ['late_grace_hours', 25],
    ['overdue_incident_hours', 0],
    ['debt_due_days', 366],
    ['traffic_fine_processing_fee', 10_000_001],
  ])('từ chối %s = %p', async (field, value) => {
    await expect(errorFields({ [field]: value })).resolves.toEqual([field]);
  });

  it('nhận giá trị ở hai đầu giới hạn', async () => {
    await expect(
      errorFields({ buffer_days: 0, late_grace_hours: 0, traffic_fine_processing_fee: 0, deposit_rate_percent: 100 }),
    ).resolves.toEqual([]);
  });

  it('bắt buộc gửi kèm updated_at', async () => {
    const errors = await validate(plainToInstance(UpdateSystemSettingsDto, { debt_due_days: 10 }));
    expect(errors.map((e) => e.property)).toEqual(['updated_at']);
  });
});
