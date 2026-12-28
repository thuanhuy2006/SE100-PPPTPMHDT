import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, BadRequestException, ConflictException, ValidationPipe } from '@nestjs/common';
import { ROLES_KEY } from '../../core/auth/decorators/roles.decorator';
import { DebtsController } from './debts.controller';
import { DebtsService } from './debts.service';
import { CancelDebtDto } from './dto/cancel-debt.dto';
import { CreateDebtDto } from './dto/create-debt.dto';
import { UpdateDebtDto } from './dto/update-debt.dto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';

const settingsWith = (over: object = {}): any => ({
  get: async () => ({ debt_due_days: 7, traffic_fine_processing_fee: 0, ...over }),
});

describe('DebtsService (Receivable Debts & Restriction Toggle)', () => {
  let service: DebtsService;
  let mockSupabaseService: any;
  let rpcCalls: any[];

  beforeEach(async () => {
    rpcCalls = [];

    const createSelectChain = () => {
      const chain: any = {
        single: jest.fn().mockResolvedValue({
          data: { debt_id: 'd-1', customer_id: 'c-1', agreement_id: 'agr-1', amount: 500000, status: 'UNPAID' },
          error: null,
        }),
        eq: jest.fn().mockImplementation(() => chain),
        then: (resolve: any) => resolve({ data: [], count: 0, error: null }),
      };
      return chain;
    };

    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        rpc: jest.fn().mockImplementation((fn: string, args: any) => {
          rpcCalls.push({ fn, ops: args.p_ops });
          const insertOp = args.p_ops.find((o: any) => o.op === 'insert');
          return Promise.resolve({
            data: [
              insertOp ? { debt_id: 'd-1', ...insertOp.values } : { rows: 1 },
              { rows: 1 },
            ],
            error: null,
          });
        }),
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockImplementation(() => createSelectChain()),
          insert: jest.fn().mockImplementation((payload: any) => ({
            select: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: {
                  debt_id: 'd-1',
                  customer_id: payload.customer_id || 'c-1',
                  amount: payload.amount || 800000,
                  due_date: payload.due_date,
                  status: payload.status || 'UNPAID',
                },
                error: null,
              }),
            }),
          })),
          update: jest.fn().mockImplementation((payload: any) => ({
            eq: jest.fn().mockReturnValue({
              select: jest.fn().mockReturnValue({
                single: jest.fn().mockResolvedValue({
                  data: {
                    debt_id: 'd-1',
                    customer_id: 'c-1',
                    amount: 800000,
                    description: payload.description,
                    status: payload.status || 'UNPAID',
                  },
                  error: null,
                }),
              }),
            }),
          })),
        }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DebtsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: SystemSettingsService, useValue: settingsWith() },
      ],
    }).compile();

    service = module.get<DebtsService>(DebtsService);
  });

  describe('Receivable Debts Workflow', () => {
    it('Phải tạo được khoản nợ phạt (TC-31), đặt due_date mặc định & khóa khách is_restricted = true (BE2-16)', async () => {
      const created = await service.create({
        customer_id: 'c-1',
        agreement_id: 'agr-1',
        debt_type: 'DAMAGE_COMPENSATION',
        amount: 800000,
        description: 'Bồi thường vỡ gương chiếu hậu',
      });

      expect(created.status).toBe('UNPAID');
      expect(created.amount).toBe(800000);
      expect(created.customer_id).toBe('c-1');
      expect(created.due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      expect(rpcCalls).toHaveLength(1);
      expect(rpcCalls[0].fn).toBe('fn_apply_write_plan');
      expect(rpcCalls[0].ops).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            op: 'insert',
            table: 'receivable_debts',
            values: expect.objectContaining({
              customer_id: 'c-1',
              status: 'UNPAID',
              due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            }),
          }),
          expect.objectContaining({
            op: 'update',
            table: 'customers',
            match: { customer_id: 'c-1' },
            values: expect.objectContaining({ is_restricted: true }),
          }),
        ]),
      );
    });

    it('[BE2-16] Giữ nguyên due_date khi truyền tường minh và vẫn khóa khách', async () => {
      const created = await service.create({
        customer_id: 'c-1',
        debt_type: 'OTHER',
        amount: 200000,
        due_date: '2027-01-15',
      });

      expect(created.due_date).toBe('2027-01-15');
      expect(rpcCalls[0].ops[1]).toMatchObject({
        table: 'customers',
        match: { customer_id: 'c-1' },
        values: expect.objectContaining({ is_restricted: true }),
      });
    });

    it('Cho phép cập nhật mô tả khoản nợ chưa thanh toán qua PUT /debts/:id', async () => {
      const updated = await service.update('d-1', { description: 'Cập nhật ghi chú' });
      expect(updated.debt_id).toBe('d-1');
      expect(updated.description).toBe('Cập nhật ghi chú');
    });

    it('Phải tìm được thông tin khoản nợ từ findOne', async () => {
      const debt = await service.findOne('d-1');
      expect(debt.debt_id).toBe('d-1');
    });
  });
});

/**
 * Chainable Supabase query mock: mọi method trả về chính nó, await -> result theo bảng.
 */
const buildChainClient = (results: Record<string, any>) => {
  const calls: { table: string; method: string; args: any[] }[] = [];
  const client = {
    from: jest.fn((table: string) => {
      const chain: any = {};
      ['select', 'eq', 'in', 'update', 'insert', 'order', 'lt', 'lte', 'gte', 'or', 'not', 'neq'].forEach(
        (m) => {
          chain[m] = jest.fn((...args: any[]) => {
            calls.push({ table, method: m, args });
            return chain;
          });
        },
      );
      const resolve = () => {
        const r = results[table];
        return typeof r === 'function' ? r(calls.filter((c) => c.table === table)) : r;
      };
      chain.single = jest.fn(() => Promise.resolve(resolve()));
      chain.maybeSingle = chain.single;
      chain.then = (ok: any, fail: any) => Promise.resolve(resolve()).then(ok, fail);
      return chain;
    }),
  };
  return { client, calls };
};

describe('DebtsService – BE2-09, BE2-16 & BE2-22 (summary, cancel, branch isolation & error safety)', () => {
  const makeService = async (results: Record<string, any>) => {
    const { client, calls } = buildChainClient(results);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DebtsService,
        { provide: SupabaseService, useValue: { getClient: () => client } },
        { provide: SystemSettingsService, useValue: settingsWith() },
      ],
    }).compile();
    return { service: module.get<DebtsService>(DebtsService), calls };
  };

  const managerA = { role: 'MANAGER', branch_id: 'br-A' };
  const staffA = { role: 'STAFF', branch_id: 'br-A' };

  it('GET /debts/summary tính đúng tổng tiền UNPAID và số lượng', async () => {
    const { service } = await makeService({
      receivable_debts: { data: [{ amount: 500000 }, { amount: '300000.00' }], error: null },
    });

    const summary = await service.getSummary();

    expect(summary).toEqual({ total_unpaid_amount: 800000, count: 2 });
  });

  it('[BE2-22] MANAGER / STAFF chỉ thấy công nợ và tổng hợp của đúng chi nhánh mình', async () => {
    const { service } = await makeService({
      receivable_debts: {
        data: [
          {
            debt_id: 'd-A',
            customer_id: 'c-1',
            amount: 500000,
            status: 'UNPAID',
            agreement: { pickup_branch_id: 'br-A', return_branch_id: 'br-A' },
          },
          {
            debt_id: 'd-B',
            customer_id: 'c-2',
            amount: 900000,
            status: 'UNPAID',
            agreement: { pickup_branch_id: 'br-B', return_branch_id: 'br-B' },
          },
        ],
        error: null,
      },
    });

    const list = await service.findAll({}, staffA);
    expect(list.map((d) => d.debt_id)).toEqual(['d-A']);

    const summary = await service.getSummary(undefined, managerA);
    expect(summary).toEqual({ total_unpaid_amount: 500000, count: 1 });
  });

  it('[BE2-22] MANAGER chi nhánh A bị 403 khi xem hoặc sửa công nợ của chi nhánh B', async () => {
    const { service, calls } = await makeService({
      receivable_debts: {
        data: { debt_id: 'd-B', customer_id: 'c-2', agreement_id: 'ag-B', status: 'UNPAID' },
        error: null,
      },
      rental_agreements: {
        data: { agreement_id: 'ag-B', pickup_branch_id: 'br-B', return_branch_id: 'br-B' },
        error: null,
      },
    });

    await expect(service.findOne('d-B', managerA)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update('d-B', { description: 'sửa lén' }, managerA)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(calls.some((c) => c.method === 'update')).toBe(false);
  });

  it('CUSTOMER chỉ xem được công nợ của chính mình', async () => {
    const { service } = await makeService({});
    const customer = { role: 'CUSTOMER', profile: { id: 'c-1' } };

    expect(service.resolveCustomerScope(customer)).toBe('c-1');
    expect(service.resolveCustomerScope(customer, 'c-1')).toBe('c-1');
    expect(() => service.resolveCustomerScope(customer, 'c-2')).toThrow(ForbiddenException);
  });

  it('Nhân viên xem được công nợ của mọi khách (khi không lọc chi nhánh)', async () => {
    const { service } = await makeService({});

    expect(service.resolveCustomerScope({ role: 'STAFF' }, 'c-2')).toBe('c-2');
    expect(service.resolveCustomerScope({ role: 'ADMIN' })).toBeUndefined();
  });
});

describe('NV-01: công nợ theo quy định', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const validate = (metatype: any, body: any) => pipe.transform(body, { type: 'body', metatype });
  const managerA = { role: 'MANAGER', branch_id: 'br-A' };

  function makeService(
    debt: any,
    options: {
      otherUnpaid?: any[];
      readError?: any;
      rpcError?: any;
      settings?: object;
      /** Dữ liệu trả về khi đọc danh sách của từng bảng. */
      lists?: Record<string, any[]>;
    } = {},
  ) {
    const plans: any[][] = [];
    const updates: any[] = [];
    const client = {
      rpc: async (_fn: string, args: any) => {
        plans.push(args.p_ops);
        if (options.rpcError) return { data: null, error: options.rpcError };
        return {
          data: args.p_ops.map((op: any) => (op.op === 'insert' ? { debt_id: 'd-new', ...op.values } : { rows: 1 })),
          error: null,
        };
      },
      from: (table: string) => {
        let updated: any = null;
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain,
          order: () => chain,
          update: (values: any) => {
            updated = values;
            updates.push({ table, values });
            return chain;
          },
          single: async () => ({ data: { ...debt, ...(updated || {}) }, error: null }),
          then: (ok: any, fail: any) =>
            Promise.resolve(
              options.readError
                ? { data: null, error: options.readError }
                : { data: options.lists?.[table] ?? options.otherUnpaid ?? [], error: null },
            ).then(ok, fail),
        };
        return chain;
      },
    };
    return {
      service: new DebtsService({ getClient: () => client } as any, settingsWith(options.settings)),
      plans,
      updates,
    };
  }
  const entered = { debt_id: 'd-1', customer_id: 'c-1', status: 'UNPAID', source: 'ENTERED', amount: 500000 };

  it('không đổi được số tiền, loại, hạn hay trạng thái qua PUT /debts/:id', async () => {
    const forbidden = { amount: 1, debt_type: 'OTHER', due_date: '2030-01-01', status: 'CANCELLED', customer_id: 'c-9' };
    expect(await validate(UpdateDebtDto, { ...forbidden, description: 'Ghi chú' })).toEqual({ description: 'Ghi chú' });

    const { service, updates } = makeService(entered);
    await service.update('d-1', { ...forbidden, description: 'Ghi chú' } as any);
    expect(Object.keys(updates[0].values).sort()).toEqual(['description', 'updated_at']);

    await expect(service.update('d-1', {})).rejects.toThrow('Chỉ sửa được mô tả và ảnh bằng chứng của khoản nợ');
    expect(updates).toHaveLength(1);
  });

  it('không sửa được khoản nợ đã trả hoặc đã hủy', async () => {
    for (const status of ['PAID', 'CANCELLED']) {
      const { service, updates } = makeService({ ...entered, status });
      await expect(service.update('d-1', { description: 'x' })).rejects.toThrow(BadRequestException);
      expect(updates).toHaveLength(0);
    }
  });

  it('ADMIN hủy khoản RULE: 400', async () => {
    const { service, plans } = makeService({ ...entered, source: 'RULE' });
    await expect(service.cancel('d-1', { reason: 'Nhập nhầm' })).rejects.toThrow(
      'Khoản này do hệ thống tính theo quy định, không hủy được',
    );
    expect(plans).toHaveLength(0);
  });

  it('ADMIN hủy khoản ENTERED có lý do: CANCELLED, lưu cancel_reason, mở khóa khi hết nợ', async () => {
    const { service, plans } = makeService(entered);
    const res = await service.cancel('d-1', { reason: 'Nhập nhầm khách' });

    expect(res).toMatchObject({ debt_id: 'd-1', status: 'CANCELLED', cancel_reason: 'Nhập nhầm khách' });
    expect(plans).toHaveLength(1);
    expect(plans[0][0]).toMatchObject({
      table: 'receivable_debts',
      match: { debt_id: 'd-1', status: 'UNPAID' },
      min_rows: 1,
      values: { status: 'CANCELLED', cancel_reason: 'Nhập nhầm khách' },
    });
    expect(plans[0][1]).toMatchObject({
      table: 'customers',
      match: { customer_id: 'c-1' },
      values: { is_restricted: false },
    });
  });

  it('hủy khoản nhập sai khi khách còn khoản nợ khác: vẫn khóa khách', async () => {
    const { service, plans } = makeService(entered, { otherUnpaid: [{ debt_id: 'd-2' }] });
    await service.cancel('d-1', { reason: 'Nhập nhầm khách' });
    expect(plans[0].map((op) => op.table)).toEqual(['receivable_debts', 'audit_logs']);
  });

  it('[NV-06] hủy khoản nhập sai để lại nhật ký ai hủy, khoản nào, lý do gì, ghi cùng lúc với việc hủy', async () => {
    const { service, plans } = makeService({ ...entered, debt_type: 'OTHER', branch_id: 'br-A' });
    await service.cancel(
      'd-1',
      { reason: 'Nhập nhầm khách' },
      { role: 'ADMIN', profile: { id: 'staff-1', fullName: 'Quản trị viên A' } },
    );
    expect(plans).toHaveLength(1);
    const audits = plans[0].filter((op) => op.table === 'audit_logs');
    expect(audits).toHaveLength(1);
    expect(audits[0].values).toMatchObject({
      actor_id: 'staff-1',
      action: 'CANCEL_DEBT',
      entity_type: 'RECEIVABLE_DEBT',
      entity_id: 'd-1',
      branch_id: 'br-A',
      before_data: { status: 'UNPAID', debt_type: 'OTHER', amount: 500000 },
      after_data: { status: 'CANCELLED', cancel_reason: 'Nhập nhầm khách' },
    });
  });

  describe('[NV-06] nợ nhập tay theo cấu hình', () => {
    const fine = {
      customer_id: 'c-1',
      debt_type: 'TRAFFIC_FINE' as const,
      amount: 800000,
      provider_violation_id: 'CSGT-000',
    };
    const createWith = async (settings: object, dto: object) => {
      const { service, plans } = makeService({}, { settings });
      await service.create({ ...fine, ...dto }, { role: 'ADMIN' });
      return plans[0][0].values;
    };

    it('không nhập hạn thì hạn là hôm nay cộng số ngày trong cấu hình, theo ngày Việt Nam', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-28T18:00:00Z') }); // 01:00 ngày 29 giờ Việt Nam
      try {
        expect((await createWith({ debt_due_days: 10 }, {})).due_date).toBe('2027-01-08');
      } finally {
        jest.useRealTimers();
      }
    });

    it('có nhập hạn thì giữ hạn đã nhập', async () => {
      expect((await createWith({ debt_due_days: 10 }, { due_date: '2027-03-01' })).due_date).toBe('2027-03-01');
    });

    it('phạt nguội: nợ gồm tiền phạt và phí xử lý, mô tả ghi rõ hai phần', async () => {
      const values = await createWith({ traffic_fine_processing_fee: 50000 }, { description: 'Vượt đèn đỏ' });
      expect(values.amount).toBe(850000);
      expect(values.description).toBe('Vượt đèn đỏ. Tiền phạt 800.000 đ, phí xử lý 50.000 đ');
    });

    it('phạt nguội không có mô tả vẫn ghi rõ hai phần', async () => {
      const values = await createWith({ traffic_fine_processing_fee: 50000 }, {});
      expect(values.description).toBe('Tiền phạt 800.000 đ, phí xử lý 50.000 đ');
    });

    it('phí xử lý bằng 0 thì số tiền và mô tả giữ nguyên', async () => {
      expect(await createWith({}, { description: 'Vượt đèn đỏ' })).toMatchObject({
        amount: 800000,
        description: 'Vượt đèn đỏ',
      });
    });

    it('khoản bồi thường không bị cộng phí xử lý phạt nguội', async () => {
      const values = await createWith({ traffic_fine_processing_fee: 50000 }, { debt_type: 'DAMAGE_COMPENSATION' });
      expect(values.amount).toBe(800000);
    });

    it('phạt nguội nhập tay giữ mã vi phạm để lần quét sau không ghi nợ lần hai; loại khác thì bỏ mã', async () => {
      expect((await createWith({}, { provider_violation_id: 'CSGT-001' })).provider_violation_id).toBe('CSGT-001');
      expect(
        (await createWith({}, { debt_type: 'OTHER', provider_violation_id: 'CSGT-001' })).provider_violation_id,
      ).toBeNull();
    });

    describe('nhận ra vi phạm đã ghi nợ theo xe và thời điểm', () => {
      const violated_at = '2026-12-20T08:30:00.000Z';
      const agreement = {
        agreement_id: 'ag-1',
        customer_id: 'c-1',
        pickup_branch_id: 'br-A',
        return_branch_id: 'br-A',
        items: [{ item_id: 'item-1' }, { item_id: 'item-2' }],
      };
      const noCode = { ...fine, provider_violation_id: undefined, agreement_id: 'ag-1', item_id: 'item-1', violated_at };
      const recorded = (over: object = {}) => ({
        lists: {
          receivable_debts: [
            { debt_id: 'd-9', item_id: 'item-1', violated_at: '2026-12-20T08:30:42+00:00', ...over },
          ],
        },
      });

      it('không có mã vi phạm thì phải có hợp đồng, xe và thời điểm vi phạm', async () => {
        const { service, plans } = makeService(agreement);
        for (const missing of [{ agreement_id: undefined, item_id: undefined }, { violated_at: undefined }]) {
          await expect(service.create({ ...noCode, ...missing }, { role: 'ADMIN' })).rejects.toThrow(
            'thời điểm vi phạm',
          );
        }
        await expect(service.create({ ...noCode, item_id: undefined }, { role: 'ADMIN' })).rejects.toThrow(
          'chọn xe vi phạm',
        );
        expect(plans).toHaveLength(0);
      });

      it('lưu thời điểm vi phạm; hợp đồng một xe thì tự gắn xe đó', async () => {
        const { service, plans } = makeService({ ...agreement, items: [{ item_id: 'item-1' }] });
        await service.create({ ...noCode, item_id: undefined }, { role: 'ADMIN' });
        expect(plans[0][0].values).toMatchObject({ item_id: 'item-1', violated_at });
      });

      it('cùng xe, cùng phút vi phạm đã có công nợ: 409, kể cả khi có nhập mã', async () => {
        const { service, plans } = makeService(agreement, recorded());
        await expect(service.create(noCode, { role: 'ADMIN' })).rejects.toThrow(ConflictException);
        await expect(
          service.create({ ...noCode, provider_violation_id: 'CSGT-7' }, { role: 'ADMIN' }),
        ).rejects.toThrow('đã được ghi nợ');
        expect(plans).toHaveLength(0);
      });

      it('xe khác của hợp đồng, hoặc phút khác, thì vẫn ghi được', async () => {
        for (const over of [{ item_id: 'item-2' }, { violated_at: '2026-12-20T08:31:00+00:00' }]) {
          const { service, plans } = makeService(agreement, recorded(over));
          await service.create(noCode, { role: 'ADMIN' });
          expect(plans).toHaveLength(1);
        }
      });

      it('thời điểm vi phạm không có thật bị từ chối', async () => {
        const body = { ...fine, customer_id: '20000000-0000-4000-8000-000000000001' };
        await expect(validate(CreateDebtDto, { ...body, violated_at: '2026-02-30T08:00:00Z' })).rejects.toThrow(
          BadRequestException,
        );
        await expect(validate(CreateDebtDto, { ...body, violated_at })).resolves.toMatchObject({ violated_at });
      });
    });

    it('mã vi phạm đã có công nợ: 409, nói rõ lý do', async () => {
      const { service } = makeService(
        {},
        {
          rpcError: {
            message: 'duplicate key value violates unique constraint "uq_debts_provider_violation"',
          },
        },
      );
      const saving = service.create({ ...fine, provider_violation_id: 'CSGT-001' }, { role: 'ADMIN' });
      await expect(saving).rejects.toThrow(ConflictException);
      await expect(saving).rejects.toThrow('Vi phạm CSGT-001 đã được ghi nợ');
    });

    it('mã vi phạm được bỏ khoảng trắng hai đầu, tối đa 150 ký tự', async () => {
      const body = { ...fine, customer_id: '20000000-0000-4000-8000-000000000001' };
      await expect(validate(CreateDebtDto, { ...body, provider_violation_id: '  CSGT-001 ' })).resolves.toMatchObject({
        provider_violation_id: 'CSGT-001',
      });
      await expect(validate(CreateDebtDto, { ...body, provider_violation_id: 'x'.repeat(151) })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('hủy khoản phạt nguội nhập sai: trả lại mã vi phạm để nhập lại được, nhật ký vẫn giữ mã', async () => {
      const { service, plans } = makeService({
        ...entered,
        debt_type: 'TRAFFIC_FINE',
        provider_violation_id: 'CSGT-001',
      });
      await service.cancel('d-1', { reason: 'Nhập nhầm khách' }, { role: 'ADMIN' });
      expect(plans[0][0].values.provider_violation_id).toBeNull();
      const audit = plans[0].find((op) => op.table === 'audit_logs');
      expect(audit.values.before_data).toMatchObject({ violation_code: 'CSGT-001' });
    });

    it('ADMIN và MANAGER đọc được phí xử lý để hiện trên form', async () => {
      const { service } = makeService({}, { settings: { traffic_fine_processing_fee: 50000 } });
      await expect(service.getTrafficFineFee()).resolves.toEqual({ processing_fee: 50000 });
      expect(Reflect.getMetadata(ROLES_KEY, DebtsController.prototype.getTrafficFineFee)).toEqual([
        'ADMIN',
        'MANAGER',
      ]);
    });
  });

  it('không hủy được khoản đã trả hoặc đã hủy; vừa được trả thì 409', async () => {
    for (const status of ['PAID', 'CANCELLED']) {
      const { service, plans } = makeService({ ...entered, status });
      await expect(service.cancel('d-1', { reason: 'Nhập nhầm' })).rejects.toThrow(BadRequestException);
      expect(plans).toHaveLength(0);
    }
    const { service } = makeService(entered, { rpcError: { message: 'WRITE_PLAN_GUARD: cancel debt' } });
    await expect(service.cancel('d-1', { reason: 'Nhập nhầm' })).rejects.toThrow(ConflictException);
  });

  it('[BE2-22] lỗi đọc công nợ còn lại khi hủy: báo lỗi, không ghi gì', async () => {
    const { service, plans } = makeService(entered, { readError: { message: 'db connection dropped' } });
    await expect(service.cancel('d-1', { reason: 'Nhập nhầm' })).rejects.toThrow(BadRequestException);
    expect(plans).toHaveLength(0);
  });

  it('lý do hủy ít nhất 5 ký tự, không tính khoảng trắng hai đầu', async () => {
    await expect(validate(CancelDebtDto, {})).rejects.toThrow(BadRequestException);
    await expect(validate(CancelDebtDto, { reason: '  ab   ' })).rejects.toThrow(BadRequestException);
    expect(await validate(CancelDebtDto, { reason: ' Nhập nhầm ' })).toEqual({ reason: 'Nhập nhầm' });
  });

  it('MANAGER không gọi được API hủy', () => {
    expect(Reflect.getMetadata(ROLES_KEY, DebtsController.prototype.cancel)).toEqual(['ADMIN']);
    expect((DebtsController.prototype as any).remove).toBeUndefined();
  });

  it('POST /debts từ chối LATE_RETURN, LOST_ACCESSORY, UNPAID_RENTAL', async () => {
    const body = { customer_id: '3f0f1a52-5b0c-4a53-9d3a-0d7c5a0c1a11', amount: 100000 };
    for (const debt_type of ['LATE_RETURN', 'LOST_ACCESSORY', 'UNPAID_RENTAL']) {
      await expect(validate(CreateDebtDto, { ...body, debt_type })).rejects.toThrow(BadRequestException);
    }
    for (const debt_type of ['DAMAGE_COMPENSATION', 'TRAFFIC_FINE', 'OTHER']) {
      await expect(validate(CreateDebtDto, { ...body, debt_type })).resolves.toMatchObject({ debt_type });
    }
  });

  it('khoản nhập tay ghi source ENTERED và trạm của người nhập', async () => {
    const { service, plans } = makeService({
      agreement_id: 'ag-1',
      customer_id: 'c-1',
      pickup_branch_id: 'br-A',
      return_branch_id: 'br-B',
    });
    await service.create(
      { customer_id: 'c-1', agreement_id: 'ag-1', debt_type: 'OTHER', amount: 100000 },
      managerA,
    );
    expect(plans[0][0].values).toMatchObject({ source: 'ENTERED', branch_id: 'br-A' });
  });

  it('xe gắn với khoản nợ phải thuộc hợp đồng đã chọn', async () => {
    const { service, plans } = makeService({
      agreement_id: 'ag-1',
      customer_id: 'c-1',
      items: [{ item_id: 'item-1' }],
    });
    const dto = { customer_id: 'c-1', debt_type: 'OTHER' as const, amount: 100000, item_id: 'item-9' };
    await expect(service.create({ ...dto, agreement_id: 'ag-1' }, { role: 'ADMIN' })).rejects.toThrow(
      'không thuộc hợp đồng',
    );
    await expect(service.create(dto, { role: 'ADMIN' })).rejects.toThrow('không thuộc hợp đồng');
    expect(plans).toHaveLength(0);
    await service.create({ ...dto, agreement_id: 'ag-1', item_id: 'item-1' }, { role: 'ADMIN' });
    expect(plans[0][0].values).toMatchObject({ item_id: 'item-1' });
  });

  describe('[NV-04] nhập lại khoản bồi thường mất xe sau khi ADMIN hủy khoản sai', () => {
    const agreement = { agreement_id: 'ag-1', customer_id: 'c-1', items: [{ item_id: 'item-1' }, { item_id: 'item-2' }] };
    const dto = { customer_id: 'c-1', agreement_id: 'ag-1', debt_type: 'DAMAGE_COMPENSATION' as const, amount: 20000000 };
    const lost = (over: object = {}) => ({
      incident_id: 'inc-1',
      item_id: 'item-1',
      vehicle_found_at: null,
      debts: [{ status: 'CANCELLED' }],
      ...over,
    });
    const createWith = async (incidents: any[], over: object = {}) => {
      const { service, plans } = makeService(agreement, { lists: { incident_reports: incidents } });
      await service.create({ ...dto, ...over }, { role: 'ADMIN' });
      return plans[0][0].values;
    };

    it('nối khoản mới với hồ sơ mất xe khi chọn đúng xe (hoặc hợp đồng một xe), để tìm lại xe thì hủy hoặc hoàn được', async () => {
      expect(await createWith([lost()], { item_id: 'item-1' })).toMatchObject({
        incident_id: 'inc-1',
        item_id: 'item-1',
      });
      const single = { agreement_id: 'ag-1', customer_id: 'c-1', items: [{ item_id: 'item-1' }] };
      const { service, plans } = makeService(single, { lists: { incident_reports: [lost()] } });
      await service.create(dto, { role: 'ADMIN' });
      expect(plans[0][0].values).toMatchObject({ incident_id: 'inc-1', item_id: 'item-1' });
    });

    it('không nối khi còn khoản chưa hủy, chưa từng có khoản hủy, xe đã tìm thấy, khác xe, hợp đồng nhiều xe mà không chọn xe, hoặc không rõ hồ sơ nào', async () => {
      expect((await createWith([lost({ debts: [{ status: 'UNPAID' }] })], { item_id: 'item-1' })).incident_id).toBeNull();
      expect((await createWith([lost({ debts: [] })], { item_id: 'item-1' })).incident_id).toBeNull();
      expect((await createWith([lost()])).incident_id).toBeNull();
      expect((await createWith([lost({ vehicle_found_at: '2026-12-01T00:00:00Z' })], { item_id: 'item-1' })).incident_id).toBeNull();
      expect((await createWith([lost()], { item_id: 'item-2' })).incident_id).toBeNull();
      expect((await createWith([lost(), lost({ incident_id: 'inc-2', item_id: 'item-2' })], { item_id: 'item-1' })).incident_id).toBe('inc-1');
      expect((await createWith([lost(), lost({ incident_id: 'inc-2', item_id: 'item-1' })], { item_id: 'item-1' })).incident_id).toBeNull();
      expect((await createWith([lost()], { item_id: 'item-1', debt_type: 'OTHER' })).incident_id).toBeNull();
    });
  });

  it('trạm nhận xe thực tế xem và thu được khoản nợ có branch_id của mình', async () => {
    const debt = {
      ...entered,
      agreement_id: 'ag-B',
      branch_id: 'br-A',
      agreement: { pickup_branch_id: 'br-B', return_branch_id: 'br-B' },
    };
    const { service } = makeService(debt, { otherUnpaid: [debt] });

    expect((await service.findOne('d-1', managerA)).debt_id).toBe('d-1');
    expect((await service.findAll({}, managerA)).map((d) => d.debt_id)).toEqual(['d-1']);
    expect(await service.getSummary(undefined, managerA)).toEqual({ total_unpaid_amount: 500000, count: 1 });
    await expect(service.findOne('d-1', { role: 'STAFF', branch_id: 'br-C' })).rejects.toThrow(ForbiddenException);
  });
});

describe('FE-ADMIN-19 + FIX-04: nợ nhập tay gắn hợp đồng và ảnh', () => {
  const AG = '3f0f1a52-5b0c-4a53-9d3a-0d7c5a0c1a11';
  const manager = { role: 'MANAGER', branch_id: 'br-A' };

  function makeService(options: { debts?: any[]; signError?: boolean } = {}) {
    const plans: any[][] = [];
    const client = {
      rpc: async (_fn: string, args: any) => {
        plans.push(args.p_ops);
        return { data: args.p_ops.map((op: any) => ({ debt_id: 'd-new', ...op.values })), error: null };
      },
      from: (table: string) => {
        const row =
          table === 'rental_agreements'
            ? { agreement_id: AG, customer_id: 'c-1', pickup_branch_id: 'br-A', return_branch_id: 'br-B' }
            : options.debts?.[0];
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          single: async () => ({ data: row, error: null }),
          then: (ok: any, fail: any) => Promise.resolve({ data: options.debts ?? [], error: null }).then(ok, fail),
        };
        return chain;
      },
    };
    const storage = {
      createSignedUploadUrl: jest.fn(async (bucket: string, path: string) => ({ bucket, path, signedUrl: 'https://up' })),
      createSignedViewUrl: jest.fn(async (_bucket: string, path: string) => {
        if (options.signError) throw new Error('storage down');
        return /^https?:/.test(path) ? path : `https://view/${path}`;
      }),
    };
    return { service: new DebtsService({ getClient: () => client } as any, settingsWith(), storage as any), plans, storage };
  }
  const dto = { customer_id: 'c-1', debt_type: 'DAMAGE_COMPENSATION' as const, amount: 300000 };

  it('MANAGER phải chọn hợp đồng, ADMIN thì không bắt buộc', async () => {
    const { service, plans } = makeService();
    await expect(service.create(dto, manager)).rejects.toThrow('Quản lý trạm phải chọn hợp đồng liên quan');
    expect(plans).toHaveLength(0);
    await service.create(dto, { role: 'ADMIN' });
    await service.create({ ...dto, agreement_id: AG }, manager);
    expect(plans).toHaveLength(2);
  });

  it('hợp đồng phải là của khách chịu nợ, kể cả khi ADMIN nhập', async () => {
    const { service, plans } = makeService();
    await expect(
      service.create({ ...dto, customer_id: 'c-2', agreement_id: AG }, { role: 'ADMIN' }),
    ).rejects.toThrow('Hợp đồng này không phải của khách hàng đã chọn');
    expect(plans).toHaveLength(0);
  });

  it('ảnh bằng chứng chỉ nhận đường dẫn trong thư mục của hợp đồng hoặc URL', async () => {
    const { service, plans } = makeService();
    const create = (evidence_url: string, agreement_id: string | undefined = AG) =>
      service.create({ ...dto, agreement_id, evidence_url }, { role: 'ADMIN' });

    await expect(create('data:image/png;base64,AAAA')).rejects.toThrow(BadRequestException);
    await expect(create('hop-dong-khac/debt-1.jpg')).rejects.toThrow(BadRequestException);
    await expect(
      service.create({ ...dto, evidence_url: `${AG}/debt-1.jpg` }, { role: 'ADMIN' }),
    ).rejects.toThrow(BadRequestException);
    expect(plans).toHaveLength(0);

    await create(`${AG}/debt-1.jpg`);
    await create('https://csgt.vn/anh.jpg');
    expect(plans.map((ops) => ops[0].values.evidence_url)).toEqual([`${AG}/debt-1.jpg`, 'https://csgt.vn/anh.jpg']);
  });

  it('cấp link tải ảnh vào thư mục của hợp đồng, chặn trạm không liên quan', async () => {
    const { service, storage } = makeService();
    const res = await service.createEvidenceUploadUrl({ agreement_id: AG, content_type: 'image/jpeg' }, manager);
    expect(res.path.startsWith(`${AG}/debt-`)).toBe(true);
    expect(storage.createSignedUploadUrl).toHaveBeenCalledWith('incident-photos', res.path);
    await expect(
      service.createEvidenceUploadUrl({ agreement_id: AG }, { role: 'MANAGER', branch_id: 'br-C' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('danh sách và chi tiết trả link xem ảnh có thời hạn; lỗi ký ảnh không làm hỏng danh sách', async () => {
    const debts = [
      { debt_id: 'd-1', customer_id: 'c-1', evidence_url: `${AG}/debt-1.jpg` },
      { debt_id: 'd-2', customer_id: 'c-1', evidence_url: null },
    ];
    const { service } = makeService({ debts });
    expect((await service.findAll()).map((d) => d.evidence_view_url)).toEqual([`https://view/${AG}/debt-1.jpg`, undefined]);
    expect((await service.findOne('d-1')).evidence_view_url).toBe(`https://view/${AG}/debt-1.jpg`);

    const broken = makeService({ debts, signError: true });
    expect((await broken.service.findAll())[0].evidence_view_url).toBeNull();
  });
});
