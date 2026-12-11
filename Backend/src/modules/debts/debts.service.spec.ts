import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { DebtsService } from './debts.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

describe('DebtsService (Receivable Debts & Restriction Toggle)', () => {
  let service: DebtsService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    const createSelectChain = () => {
      const chain: any = {
        single: jest.fn().mockResolvedValue({
          data: { debt_id: 'd-1', customer_id: 'c-1', amount: 500000, status: 'UNPAID' },
          error: null,
        }),
        eq: jest.fn().mockImplementation(() => chain),
        then: (resolve: any) => resolve({ data: [], count: 0, error: null }),
      };
      return chain;
    };

    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockImplementation(() => createSelectChain()),
          insert: jest.fn().mockImplementation((payload: any) => ({
            select: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: {
                  debt_id: 'd-1',
                  customer_id: payload.customer_id || 'c-1',
                  amount: payload.amount || 800000,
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
                    status: payload.status || 'PAID',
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
      ],
    }).compile();

    service = module.get<DebtsService>(DebtsService);
  });

  describe('Receivable Debts Workflow', () => {
    it('Phải tạo được khoản nợ phạt (TC-31) và đánh dấu UNPAID', async () => {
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
    });

    it('Phải cập nhật trạng thái nợ thành PAID khi khách thanh toán', async () => {
      const updated = await service.update('d-1', {
        status: 'PAID',
      });

      expect(updated.status).toBe('PAID');
      expect(updated.debt_id).toBe('d-1');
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

describe('DebtsService – BE2-09 (summary, cancel, customer ownership)', () => {
  const makeService = async (results: Record<string, any>) => {
    const { client, calls } = buildChainClient(results);
    const module: TestingModule = await Test.createTestingModule({
      providers: [DebtsService, { provide: SupabaseService, useValue: { getClient: () => client } }],
    }).compile();
    return { service: module.get<DebtsService>(DebtsService), calls };
  };

  it('GET /debts/summary tính đúng tổng tiền UNPAID và số lượng', async () => {
    const { service } = await makeService({
      receivable_debts: { data: [{ amount: 500000 }, { amount: '300000.00' }], error: null },
    });

    const summary = await service.getSummary();

    expect(summary).toEqual({ total_unpaid_amount: 800000, count: 2 });
  });

  it('DELETE /debts/:id chuyển CANCELLED và tự gỡ is_restricted khi hết nợ', async () => {
    const { service, calls } = await makeService({
      receivable_debts: {
        data: { debt_id: 'd-1', customer_id: 'c-1', status: 'UNPAID' },
        count: 0,
        error: null,
      },
      customers: { data: null, error: null },
    });

    await service.cancel('d-1');

    const debtUpdate = calls.find((c) => c.table === 'receivable_debts' && c.method === 'update');
    expect(debtUpdate?.args[0].status).toBe('CANCELLED');
    const customerUpdate = calls.find((c) => c.table === 'customers' && c.method === 'update');
    expect(customerUpdate?.args[0].is_restricted).toBe(false);
  });

  it('Không cho hủy khoản nợ đã PAID', async () => {
    const { service } = await makeService({
      receivable_debts: { data: { debt_id: 'd-1', customer_id: 'c-1', status: 'PAID' }, error: null },
    });

    await expect(service.cancel('d-1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('CUSTOMER chỉ xem được công nợ của chính mình', async () => {
    const { service } = await makeService({});
    const customer = { role: 'CUSTOMER', profile: { id: 'c-1' } };

    expect(service.resolveCustomerScope(customer)).toBe('c-1');
    expect(service.resolveCustomerScope(customer, 'c-1')).toBe('c-1');
    expect(() => service.resolveCustomerScope(customer, 'c-2')).toThrow(ForbiddenException);
  });

  it('Nhân viên xem được công nợ của mọi khách', async () => {
    const { service } = await makeService({});

    expect(service.resolveCustomerScope({ role: 'STAFF' }, 'c-2')).toBe('c-2');
    expect(service.resolveCustomerScope({ role: 'ADMIN' })).toBeUndefined();
  });
});
