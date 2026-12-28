import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { ROLES_KEY } from '../../core/auth/decorators/roles.decorator';
import { auditLogOp } from './audit-log.op';
import { AuditLogsController } from './audit-logs.controller';
import { AuditLogsService } from './audit-logs.service';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';

const admin = {
  id: 'auth-1',
  role: 'ADMIN',
  branch_id: null,
  profile: { id: 'staff-1', fullName: 'Quản trị viên A' },
};

describe('auditLogOp', () => {
  it('lấy người làm từ hồ sơ đăng nhập', () => {
    expect(
      auditLogOp({
        user: admin,
        action: 'CANCEL_DEBT',
        entityType: 'RECEIVABLE_DEBT',
        entityId: 'debt-1',
        branchId: 'branch-1',
        before: { status: 'UNPAID' },
        after: { status: 'CANCELLED' },
      }),
    ).toEqual({
      op: 'insert',
      table: 'audit_logs',
      values: {
        actor_id: 'staff-1',
        actor_name: 'Quản trị viên A',
        actor_role: 'ADMIN',
        action: 'CANCEL_DEBT',
        entity_type: 'RECEIVABLE_DEBT',
        entity_id: 'debt-1',
        branch_id: 'branch-1',
        before_data: { status: 'UNPAID' },
        after_data: { status: 'CANCELLED' },
      },
    });
  });

  it('không có người gọi thì ghi là hệ thống', () => {
    const op = auditLogOp({ user: null, action: 'UPDATE_SETTINGS', entityType: 'SYSTEM_SETTINGS' });
    expect(op.values).toMatchObject({
      actor_id: null,
      actor_name: 'Hệ thống',
      actor_role: null,
      entity_id: null,
      before_data: null,
      after_data: null,
    });
  });

  it('khách không có trong bảng nhân viên nên chỉ lưu tên và vai trò', () => {
    const op = auditLogOp({
      user: { role: 'CUSTOMER', profile: { id: 'cust-1', fullName: 'Khách B' } },
      action: 'UPDATE_SETTINGS',
      entityType: 'SYSTEM_SETTINGS',
    });
    expect(op.values).toMatchObject({ actor_id: null, actor_name: 'Khách B', actor_role: 'CUSTOMER' });
  });
});

describe('AuditLogsService', () => {
  const setup = (result: any = { data: [{ log_id: 'log-1' }], count: 41, error: null }) => {
    const calls: any[][] = [];
    const chain: any = {
      then: (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject),
    };
    for (const method of ['select', 'eq', 'gte', 'lte', 'order', 'range']) {
      chain[method] = (...args: any[]) => (calls.push([method, ...args]), chain);
    }
    const service = new AuditLogsService({
      getClient: () => ({ from: (table: string) => (calls.push(['from', table]), chain) }),
    } as any);
    return { service, calls };
  };

  it('mới nhất đứng trước, trang 1 có 20 dòng', async () => {
    const { service, calls } = setup();
    await expect(service.findAll({})).resolves.toEqual({
      items: [{ log_id: 'log-1' }],
      total: 41,
      page: 1,
      limit: 20,
    });
    expect(calls).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(calls).toContainEqual(['range', 0, 19]);
    expect(calls.filter(([method]) => method === 'eq')).toEqual([]);
  });

  it('lọc theo thao tác, đối tượng, người làm và khoảng ngày giờ Việt Nam', async () => {
    const { service, calls } = setup();
    await service.findAll({
      action: 'CANCEL_DEBT',
      entity_type: 'RECEIVABLE_DEBT',
      entity_id: 'debt-1',
      actor_id: 'staff-1',
      from: '2026-12-01',
      to: '2026-12-28',
      page: 3,
      limit: 10,
    });
    expect(calls).toEqual(
      expect.arrayContaining([
        ['eq', 'action', 'CANCEL_DEBT'],
        ['eq', 'entity_type', 'RECEIVABLE_DEBT'],
        ['eq', 'entity_id', 'debt-1'],
        ['eq', 'actor_id', 'staff-1'],
        ['gte', 'created_at', '2026-12-01T00:00:00+07:00'],
        ['lte', 'created_at', '2026-12-28T23:59:59.999+07:00'],
        ['range', 20, 29],
      ]),
    );
  });

  it('đọc lỗi thì báo lỗi, không trả danh sách rỗng', async () => {
    const { service } = setup({ data: null, count: null, error: { message: 'mất kết nối' } });
    await expect(service.findAll({})).rejects.toThrow(InternalServerErrorException);
  });

  it('trang vượt quá trang cuối (PGRST103): trả danh sách rỗng kèm tổng số dòng khớp bộ lọc', async () => {
    const calls: any[][] = [];
    let callIdx = 0;
    const responses = [
      { data: null, count: null, error: { code: 'PGRST103', message: 'Requested range not satisfiable' } },
      { data: null, count: 12, error: null },
    ];
    const makeChain = () => {
      const idx = callIdx++;
      const chain: any = {
        then: (resolve: any, reject: any) => Promise.resolve(responses[idx]).then(resolve, reject),
      };
      for (const method of ['select', 'eq', 'gte', 'lte', 'order', 'range']) {
        chain[method] = (...args: any[]) => (calls.push([idx, method, ...args]), chain);
      }
      return chain;
    };
    const service = new AuditLogsService({
      getClient: () => ({ from: (table: string) => (calls.push([callIdx, 'from', table]), makeChain()) }),
    } as any);

    await expect(service.findAll({ action: 'UPDATE_SETTINGS', page: 9, limit: 20 })).resolves.toEqual({
      items: [],
      total: 12,
      page: 9,
      limit: 20,
    });
    expect(calls).toContainEqual([1, 'select', '*', { count: 'exact', head: true }]);
    expect(calls).toContainEqual([1, 'eq', 'action', 'UPDATE_SETTINGS']);
  });

  it('ngày không có thật trên lịch bị từ chối bằng 400', async () => {
    const { service } = setup();
    await expect(service.findAll({ from: '2026-02-30' })).rejects.toThrow(BadRequestException);
    await expect(service.findAll({ to: '2026-04-31' })).rejects.toThrow(BadRequestException);
  });
});

describe('Quyền và tham số của API nhật ký', () => {
  it('chỉ ADMIN xem được', () => {
    expect(Reflect.getMetadata(ROLES_KEY, AuditLogsController.prototype.findAll)).toEqual(['ADMIN']);
  });

  it.each([
    [{ page: '0' }, 'page'],
    [{ limit: '101' }, 'limit'],
    [{ from: '28/12/2026' }, 'from'],
    [{ from: '2026-02-30' }, 'from'],
    [{ to: '2026-12-28T10:00:00Z' }, 'to'],
    [{ to: '2026-04-31' }, 'to'],
    [{ to: '2026-13-01' }, 'to'],
    [{ actor_id: 'abc' }, 'actor_id'],
    [{ action: 'DELETE_ALL' }, 'action'],
  ])('từ chối %j', async (query, field) => {
    const errors = await validate(plainToInstance(QueryAuditLogDto, query));
    expect(errors.map((e) => e.property)).toEqual([field]);
  });

  it('nhận số trang dạng chữ từ đường dẫn', async () => {
    const dto = plainToInstance(QueryAuditLogDto, { page: '2', limit: '50' });
    await expect(validate(dto)).resolves.toEqual([]);
    expect(dto).toMatchObject({ page: 2, limit: 50 });
  });
});
