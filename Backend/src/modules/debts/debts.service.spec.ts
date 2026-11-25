import { Test, TestingModule } from '@nestjs/testing';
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
        in: jest.fn().mockResolvedValue({
          data: [{ amount: 500000 }, { amount: 300000 }],
          error: null,
        }),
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

    it('Phải tính đúng tổng tiền và số lượng công nợ chưa thanh toán từ getSummary', async () => {
      const summary = await service.getSummary();
      expect(summary).toEqual({ total_unpaid_amount: 800000, count: 2 });
    });
  });
});
