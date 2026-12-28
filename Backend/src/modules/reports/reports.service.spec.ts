import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

function makeChain(result: any, calls: any[] = []) {
  const chain: any = {};
  ['select', 'eq', 'in', 'gte', 'lte', 'order'].forEach((m) => {
    chain[m] = jest.fn((...args: any[]) => {
      calls.push([m, ...args]);
      return chain;
    });
  });
  chain.then = (ok: any, fail: any) => Promise.resolve(result).then(ok, fail);
  return chain;
}

describe('ReportsService (Dashboard Metrics & Revenue - TC-36)', () => {
  let service: ReportsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        {
          provide: SupabaseService,
          useValue: {
            getClient: jest.fn().mockReturnValue({
              from: jest.fn().mockImplementation((table: string) => {
                if (table === 'vehicles') {
                  return {
                    select: jest.fn().mockResolvedValue({
                      data: [
                        { status: 'RENTED' },
                        { status: 'RENTED' },
                        { status: 'AVAILABLE' },
                        { status: 'AVAILABLE' },
                      ],
                      error: null,
                    }),
                  };
                }
                if (table === 'rental_agreements') {
                  const agreementQuery: any = {
                    in: jest.fn().mockResolvedValue({
                      data: [
                        {
                          pickup_branch_id: 'b-1',
                          total_rental_amount: 500000,
                          status: 'CONFIRMED',
                        },
                      ],
                      count: 1,
                      error: null,
                    }),
                  };
                  return {
                    select: jest.fn().mockReturnValue(agreementQuery),
                  };
                }
                if (table === 'branches') {
                  return {
                    select: jest.fn().mockResolvedValue({
                      data: [{ branch_id: 'b-1', branch_name: 'Trạm Quận 1' }],
                      error: null,
                    }),
                  };
                }
                return {
                  select: jest.fn().mockReturnValue({
                    eq: jest.fn().mockResolvedValue({ data: [], error: null }),
                  }),
                };
              }),
            }),
          },
        },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  describe('Management Analytics', () => {
    it('Phải tính đúng tỷ lệ sử dụng xe và các số liệu KPI tổng quan', async () => {
      const summary = await service.getDashboardSummary();
      expect(summary.total_vehicles).toBe(4);
      expect(summary.rented_vehicles).toBe(2);
      expect(summary.utilization_rate).toBe(50); // 2/4 = 50%
    });

    it('Phải phân bổ doanh thu theo từng chi nhánh (TC-36)', async () => {
      const revenue = await service.getRevenueByBranch();
      expect(revenue.length).toBeGreaterThan(0);
      expect(revenue[0].total_revenue).toBeDefined();
    });
  });

  describe('BE3-08: Extended Operations & Finance Reports', () => {
    it('getOperationsReport computes occupancy, ONLINE vs WALK_IN model utilization, transfers, and COMPLETED maintenance cost in date range', async () => {
      const mockSupa = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'branches') {
              return makeChain({
                data: [{ branch_id: 'b-1', branch_name: 'Trạm Đà Lạt', max_capacity: 20 }],
                error: null,
              });
            }
            if (table === 'vehicles') {
              return makeChain({
                data: [
                  { vehicle_id: 'v-1', current_branch_id: 'b-1', status: 'AVAILABLE' },
                  { vehicle_id: 'v-2', current_branch_id: 'b-1', status: 'CLEANING' },
                  { vehicle_id: 'v-3', current_branch_id: 'b-1', status: 'MAINTENANCE' },
                  { vehicle_id: 'v-4', current_branch_id: 'b-1', status: 'RENTED' },
                  { vehicle_id: 'v-5', current_branch_id: 'b-1', status: 'DECOMMISSIONED' },
                ],
                error: null,
              });
            }
            if (table === 'vehicle_models') {
              return makeChain({
                data: [{ model_id: 'm-vision', model_name: 'Honda Vision', brand: 'Honda' }],
                error: null,
              });
            }
            if (table === 'rental_agreements') {
              return makeChain({
                data: [
                  {
                    agreement_id: 'ag-1',
                    pickup_branch_id: 'b-1',
                    rental_channel: 'ONLINE',
                    status: 'COMPLETED',
                    items: [{ model_id: 'm-vision', rental_days: 3, status: 'CHECKED_IN' }],
                  },
                  {
                    agreement_id: 'ag-2',
                    pickup_branch_id: 'b-1',
                    rental_channel: 'WALK_IN',
                    status: 'CHECKED_OUT',
                    items: [{ model_id: 'm-vision', rental_days: 2, status: 'CHECKED_OUT' }],
                  },
                ],
                error: null,
              });
            }
            if (table === 'transfer_orders') {
              return makeChain({
                data: [
                  {
                    transfer_order_id: 'tr-1',
                    from_branch_id: 'b-1',
                    to_branch_id: 'b-2',
                    status: 'COMPLETED',
                    items: [
                      { vehicle_id: 'v-1', status: 'RECEIVED' },
                      { vehicle_id: 'v-2', status: 'RECEIVED' },
                    ],
                  },
                  {
                    transfer_order_id: 'tr-2',
                    from_branch_id: 'b-1',
                    to_branch_id: 'b-2',
                    status: 'CANCELLED',
                    items: [{ vehicle_id: 'v-3', status: 'CANCELLED' }],
                  },
                ],
                error: null,
              });
            }
            if (table === 'maintenance_records') {
              return makeChain({
                data: [
                  {
                    record_id: 'mnt-1',
                    branch_id: 'b-1',
                    cost: 350000,
                    status: 'COMPLETED',
                    started_at: '2026-12-02T08:00:00Z',
                    completed_at: '2026-12-03T10:00:00Z',
                  },
                  {
                    record_id: 'mnt-2',
                    branch_id: 'b-1',
                    cost: 150000,
                    status: 'COMPLETED',
                    started_at: '2026-12-05T08:00:00Z',
                    completed_at: '2026-12-06T10:00:00Z',
                  },
                  {
                    record_id: 'mnt-out-of-range',
                    branch_id: 'b-1',
                    cost: 900000,
                    status: 'COMPLETED',
                    started_at: '2026-11-01T08:00:00Z',
                    completed_at: '2026-11-02T10:00:00Z',
                  },
                  {
                    record_id: 'mnt-open',
                    branch_id: 'b-1',
                    cost: 400000,
                    status: 'IN_PROGRESS',
                    started_at: '2026-12-10T08:00:00Z',
                    completed_at: null,
                  },
                ],
                error: null,
              });
            }
            return makeChain({ data: [], error: null });
          },
        }),
      };

      const repService = new ReportsService(mockSupa as any);
      const report = await repService.getOperationsReport(
        { startDate: '2026-12-01', endDate: '2026-12-11' },
        { role: 'ADMIN' },
      );

      expect(report.branch_occupancy[0]).toEqual({
        branch_id: 'b-1',
        branch_name: 'Trạm Đà Lạt',
        actual_vehicles: 3, // AVAILABLE + CLEANING + MAINTENANCE
        rented_vehicles: 1,
        max_capacity: 20,
        occupancy_rate: 15,
      });
      expect(report.model_utilization[0]).toEqual({
        model_id: 'm-vision',
        model_name: 'Honda Vision',
        brand: 'Honda',
        total_rentals: 2,
        online_rentals: 1,
        walk_in_rentals: 1,
        total_rental_days: 5,
      });
      expect(report.transfer_summary).toEqual({
        total_trips: 1,
        completed_trips: 1,
        total_vehicles_transferred: 2,
      });
      expect(report.maintenance_summary).toEqual({
        completed_records_count: 2,
        in_progress_records_count: 1,
        total_maintenance_cost: 500000, // 350k + 150k, excludes out-of-range & IN_PROGRESS
      });
    });

    it('getFinanceReport subtracts REVERSAL accurately, splits TRAFFIC_FINE debts, and tracks unapplied CONFIRMED deposits', async () => {
      let agQueryCount = 0;
      const mockSupa = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'rental_agreements') {
              agQueryCount++;
              if (agQueryCount === 1) {
                return makeChain({
                  data: [
                    {
                      agreement_id: 'ag-1',
                      pickup_branch_id: 'b-1',
                      total_rental_amount: 1000000,
                      discount_amount: 100000,
                      deposit_amount: 300000,
                      status: 'COMPLETED',
                    },
                    {
                      agreement_id: 'ag-2',
                      pickup_branch_id: 'b-1',
                      total_rental_amount: 600000,
                      discount_amount: 0,
                      deposit_amount: 180000,
                      status: 'CONFIRMED',
                    },
                  ],
                  error: null,
                });
              }
              // Second query: unapplied deposits for CONFIRMED agreements
              return makeChain({
                data: [
                  {
                    agreement_id: 'ag-2',
                    pickup_branch_id: 'b-1',
                    deposit_amount: 180000,
                    status: 'CONFIRMED',
                  },
                ],
                error: null,
              });
            }
            if (table === 'receivable_debts') {
              return makeChain({
                data: [
                  {
                    debt_id: 'd-1',
                    debt_type: 'TRAFFIC_FINE',
                    amount: 800000,
                    status: 'UNPAID',
                    agreement: { pickup_branch_id: 'b-1', return_branch_id: 'b-1' },
                  },
                  {
                    debt_id: 'd-2',
                    debt_type: 'DAMAGE_COMPENSATION',
                    amount: 300000,
                    status: 'UNPAID',
                    agreement: { pickup_branch_id: 'b-1', return_branch_id: 'b-1' },
                  },
                  {
                    debt_id: 'd-3',
                    debt_type: 'TRAFFIC_FINE',
                    amount: 500000,
                    status: 'PAID',
                    agreement: { pickup_branch_id: 'b-1', return_branch_id: 'b-1' },
                  },
                ],
                error: null,
              });
            }
            if (table === 'payment_transactions') {
              return makeChain({
                data: [
                  {
                    transaction_id: 'tx-1',
                    branch_id: 'b-1',
                    transaction_type: 'RENTAL_PAYMENT',
                    payment_method: 'CASH',
                    amount: 900000,
                    status: 'SUCCESS',
                  },
                  {
                    transaction_id: 'tx-2',
                    branch_id: 'b-1',
                    transaction_type: 'REVERSAL',
                    payment_method: 'CASH',
                    amount: 200000,
                    related_transaction_id: 'tx-1',
                    status: 'SUCCESS',
                  },
                  {
                    transaction_id: 'tx-3',
                    branch_id: 'b-1',
                    transaction_type: 'SURCHARGE',
                    payment_method: 'BANK_TRANSFER',
                    amount: 150000,
                    status: 'SUCCESS',
                  },
                  {
                    transaction_id: 'tx-4',
                    branch_id: 'b-1',
                    transaction_type: 'DEPOSIT',
                    payment_method: 'VNPAY',
                    amount: 180000,
                    status: 'SUCCESS',
                  },
                  {
                    transaction_id: 'tx-5',
                    branch_id: 'b-1',
                    transaction_type: 'REFUND',
                    payment_method: 'BANK_TRANSFER',
                    amount: 50000,
                    status: 'SUCCESS',
                  },
                ],
                error: null,
              });
            }
            return makeChain({ data: [], error: null });
          },
        }),
      };

      const repService = new ReportsService(mockSupa as any);
      const finance = await repService.getFinanceReport({}, { role: 'ADMIN' });

      expect(finance.revenue).toEqual({
        gross_rental_revenue: 1600000,
        total_discount_amount: 100000,
        net_rental_revenue: 1500000,
        surcharge_revenue: 150000,
        total_net_revenue: 1650000,
      });
      expect(finance.unapplied_deposits).toEqual({
        confirmed_agreements_count: 1,
        total_deposit_amount: 180000,
      });
      expect(finance.debts).toEqual({
        unpaid_total: 1100000,
        paid_total: 500000,
        traffic_fine_unpaid: 800000,
        traffic_fine_paid: 500000,
        other_debts_unpaid: 300000,
        other_debts_paid: 0,
      });
      expect(finance.cashflow.gross_inflow).toBe(1230000); // 900k + 150k + 180k
      expect(finance.cashflow.total_refunds).toBe(50000);
      expect(finance.cashflow.total_reversals).toBe(200000);
      expect(finance.cashflow.net_collected).toBe(980000); // 1,230,000 - 50,000 - 200,000

      const cashMethod = finance.cashflow.by_method.find((m) => m.payment_method === 'CASH');
      expect(cashMethod?.net_amount).toBe(700000); // 900k - 200k REVERSAL
      const bankMethod = finance.cashflow.by_method.find(
        (m) => m.payment_method === 'BANK_TRANSFER',
      );
      expect(bankMethod?.net_amount).toBe(100000); // 150k - 50k REFUND
      const vnpayMethod = finance.cashflow.by_method.find((m) => m.payment_method === 'VNPAY');
      expect(vnpayMethod?.net_amount).toBe(180000);
    });

    it('auto-scopes operations & finance reports to MANAGER branch_id and blocks cross-branch requests (403)', async () => {
      const calls: any[] = [];
      const mockSupa = {
        getClient: () => ({
          from: () => makeChain({ data: [], error: null }, calls),
        }),
      };
      const repService = new ReportsService(mockSupa as any);
      const manager = { role: 'MANAGER', branch_id: 'branch-A' };

      const ops = await repService.getOperationsReport({}, manager);
      expect(ops.branch_id).toBe('branch-A');
      expect(calls).toContainEqual(['eq', 'branch_id', 'branch-A']);

      await expect(
        repService.getOperationsReport({ branchId: 'branch-B' }, manager),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        repService.getFinanceReport({ branchId: 'branch-B' }, manager),
      ).rejects.toThrow(ForbiddenException);
    });

    it('getFinanceReport resolves REVERSAL original transaction outside date range (REFUND adds back, SURCHARGE deducts surcharge_revenue)', async () => {
      let txQueryCount = 0;
      const txCalls: any[] = [];
      const mockSupa = {
        getClient: () => ({
          from: (table: string) => {
            if (table === 'payment_transactions') {
              txQueryCount++;
              // Hai truy vấn đầu: dòng tiền và phụ thu của kỳ này
              if (txQueryCount <= 2) {
                // Only transactions within [2026-12-10, 2026-12-15]: both originals occurred in November
                return makeChain(
                  {
                    data: [
                      {
                        transaction_id: 'tx-rev-refund',
                        branch_id: 'b-1',
                        transaction_type: 'REVERSAL',
                        payment_method: 'BANK_TRANSFER',
                        amount: 120000,
                        related_transaction_id: 'tx-orig-refund-nov',
                        status: 'SUCCESS',
                      },
                      {
                        transaction_id: 'tx-surcharge-dec',
                        branch_id: 'b-1',
                        transaction_type: 'SURCHARGE',
                        payment_method: 'CASH',
                        amount: 200000,
                        status: 'SUCCESS',
                      },
                      {
                        transaction_id: 'tx-rev-surcharge',
                        branch_id: 'b-1',
                        transaction_type: 'REVERSAL',
                        payment_method: 'CASH',
                        amount: 50000,
                        related_transaction_id: 'tx-orig-surcharge-nov',
                        status: 'SUCCESS',
                      },
                    ],
                    error: null,
                  },
                  txCalls,
                );
              }
              // Third lookup for out-of-range related_transaction_ids
              return makeChain(
                {
                  data: [
                    { transaction_id: 'tx-orig-refund-nov', transaction_type: 'REFUND' },
                    { transaction_id: 'tx-orig-surcharge-nov', transaction_type: 'SURCHARGE' },
                  ],
                  error: null,
                },
                txCalls,
              );
            }
            return makeChain({ data: [], error: null });
          },
        }),
      };

      const repService = new ReportsService(mockSupa as any);
      const finance = await repService.getFinanceReport(
        { startDate: '2026-12-10', endDate: '2026-12-15' },
        { role: 'ADMIN' },
      );

      // Reversal of out-of-range REFUND (+120k), SURCHARGE (+200k), reversal of out-of-range SURCHARGE (-50k) => +270k net
      expect(finance.cashflow.net_collected).toBe(270000);
      expect(finance.revenue.surcharge_revenue).toBe(150000); // 200k - 50k
      const bank = finance.cashflow.by_method.find((m) => m.payment_method === 'BANK_TRANSFER');
      expect(bank?.net_amount).toBe(120000); // Reversing a REFUND adds money back
      const cash = finance.cashflow.by_method.find((m) => m.payment_method === 'CASH');
      expect(cash?.net_amount).toBe(150000); // 200k - 50k
      expect(txCalls).toContainEqual([
        'in',
        'transaction_id',
        ['tx-orig-refund-nov', 'tx-orig-surcharge-nov'],
      ]);
    });
  });
});

/** [NV-06] Mục 12.1 của đặc tả: phụ thu gồm cả khoản trả nợ phụ thu, trừ phần đã đảo hoặc hoàn. */
describe('ReportsService: doanh thu phụ thu', () => {
  type Row = Record<string, any>;

  /** Database giả có lọc thật theo eq, in, gte, lte, và ghép công nợ vào giao dịch như câu select. */
  function reportWith(debts: Row[], transactions: Row[], failOn?: string) {
    const debtRows: Row[] = debts.map((d) => ({
      status: 'PAID',
      created_at: '2026-12-01T03:00:00Z',
      branch_id: null,
      agreement: null,
      ...d,
    }));
    const tables: Record<string, Row[]> = {
      receivable_debts: debtRows,
      payment_transactions: transactions.map((t) => ({
        status: 'SUCCESS',
        payment_method: 'CASH',
        branch_id: 'b-A',
        created_at: '2026-12-10T03:00:00Z',
        related_transaction_id: null,
        debt_id: null,
        ...t,
        debt: debtRows.find((d) => d.debt_id === t.debt_id) ?? null,
      })),
    };
    const from = (table: string) => {
      const filters: Array<(r: Row) => boolean> = [];
      let selected = '';
      const q: any = {
        select: (columns: string) => ((selected = columns), q),
        eq: (c: string, v: any) => (filters.push((r) => r[c] === v), q),
        in: (c: string, v: any[]) => (filters.push((r) => v.includes(r[c])), q),
        gte: (c: string, v: any) => (filters.push((r) => new Date(r[c]) >= new Date(v)), q),
        lte: (c: string, v: any) => (filters.push((r) => new Date(r[c]) <= new Date(v)), q),
        then: (ok: any, fail: any) => {
          if (failOn && selected.includes(failOn)) {
            return Promise.resolve({ data: null, error: { message: 'mất kết nối' } }).then(ok, fail);
          }
          const data = (tables[table] || []).filter((r) => filters.every((f) => f(r)));
          return Promise.resolve({ data, error: null }).then(ok, fail);
        },
      };
      return q;
    };
    const service = new ReportsService({ getClient: () => ({ from }) } as any);
    return (branchId?: string) =>
      service.getFinanceReport({ branchId, startDate: '2026-12-01', endDate: '2026-12-31' }, { role: 'ADMIN' });
  }

  const damage = { debt_id: 'd-1', debt_type: 'DAMAGE_COMPENSATION', amount: 200000, branch_id: 'b-A' };
  const payment = { transaction_id: 't-pay', transaction_type: 'DEBT_PAYMENT', debt_id: 'd-1', amount: 200000 };
  const november = '2026-11-20T03:00:00Z';
  const surcharge = async (report: ReturnType<typeof reportWith>, branchId?: string) =>
    (await report(branchId)).revenue.surcharge_revenue;

  it('tính cả tiền khách trả cho khoản nợ phụ thu', async () => {
    const finance = await reportWith([damage], [
      payment,
      { transaction_id: 't-sur', transaction_type: 'SURCHARGE', amount: 80000 },
    ])();
    expect(finance.revenue.surcharge_revenue).toBe(280000);
    expect(finance.revenue.total_net_revenue).toBe(280000);
  });

  it('không tính phạt nguội và tiền thuê còn thiếu, kể cả khi hoàn lại', async () => {
    const report = reportWith(
      [
        { debt_id: 'd-fine', debt_type: 'TRAFFIC_FINE', amount: 800000 },
        { debt_id: 'd-rent', debt_type: 'UNPAID_RENTAL', amount: 500000 },
      ],
      [
        { transaction_id: 't-fine', transaction_type: 'DEBT_PAYMENT', debt_id: 'd-fine', amount: 800000 },
        { transaction_id: 't-rent', transaction_type: 'DEBT_PAYMENT', debt_id: 'd-rent', amount: 500000 },
        { transaction_id: 't-back', transaction_type: 'REFUND', debt_id: 'd-fine', related_transaction_id: 't-fine', amount: 300000 },
      ],
    );
    expect(await surcharge(report)).toBe(0);
  });

  it('khoản hoàn tiền cọc hoặc tiền thuê không làm giảm phụ thu', async () => {
    const report = reportWith([], [
      { transaction_id: 't-sur', transaction_type: 'SURCHARGE', amount: 80000 },
      { transaction_id: 't-dep', transaction_type: 'DEPOSIT', amount: 300000 },
      { transaction_id: 't-ref', transaction_type: 'REFUND', related_transaction_id: 't-dep', amount: 300000 },
      { transaction_id: 't-ref2', transaction_type: 'REFUND', amount: 50000 },
    ]);
    expect(await surcharge(report)).toBe(80000);
  });

  it('đảo khoản trả nợ thì trừ hết, hoàn một phần thì trừ phần đã hoàn', async () => {
    const reversed = reportWith([damage], [
      payment,
      { transaction_id: 't-rev', transaction_type: 'REVERSAL', debt_id: 'd-1', related_transaction_id: 't-pay', amount: 200000 },
    ]);
    expect(await surcharge(reversed)).toBe(0);

    const refund = { transaction_id: 't-ref', transaction_type: 'REFUND', debt_id: 'd-1', related_transaction_id: 't-pay', amount: 50000 };
    expect(await surcharge(reportWith([damage], [payment, refund]))).toBe(150000);
    expect(await surcharge(reportWith([damage], [payment, { ...refund, status: 'PENDING' }]))).toBe(200000);
  });

  it('đảo khoản hoàn thì cộng lại, kể cả khi khoản thu và khoản hoàn ở kỳ trước', async () => {
    const refund = { transaction_id: 't-ref', transaction_type: 'REFUND', amount: 50000, created_at: november };
    const undo = { transaction_id: 't-undo', transaction_type: 'REVERSAL', related_transaction_id: 't-ref', amount: 50000 };

    const ofDebt = reportWith([damage], [
      { ...payment, created_at: november },
      { ...refund, debt_id: 'd-1', related_transaction_id: 't-pay' },
      { ...undo, debt_id: 'd-1' },
    ]);
    expect(await surcharge(ofDebt)).toBe(50000);

    const ofSurcharge = reportWith([], [
      { transaction_id: 't-sur', transaction_type: 'SURCHARGE', amount: 80000, created_at: november },
      { ...refund, related_transaction_id: 't-sur' },
      undo,
    ]);
    expect(await surcharge(ofSurcharge)).toBe(50000);
  });

  it('kỳ chỉ có khoản đảo của kỳ trước thì ra số âm, để cộng các kỳ lại vẫn đúng', async () => {
    const report = reportWith([damage], [
      { ...payment, created_at: november },
      { transaction_id: 't-rev', transaction_type: 'REVERSAL', debt_id: 'd-1', related_transaction_id: 't-pay', amount: 200000 },
    ]);
    const finance = await report();
    expect(finance.revenue.surcharge_revenue).toBe(-200000);
    expect(finance.revenue.total_net_revenue).toBe(-200000);
  });

  it('phụ thu ghi cho trạm phát sinh, tiền thu ghi cho trạm thu', async () => {
    const report = reportWith([damage], [{ ...payment, branch_id: 'b-B' }]);
    const [a, b] = [await report('b-A'), await report('b-B')];
    expect([a.revenue.surcharge_revenue, a.cashflow.net_collected]).toEqual([200000, 0]);
    expect([b.revenue.surcharge_revenue, b.cashflow.net_collected]).toEqual([0, 200000]);
  });

  it('nợ chưa ghi trạm thì lấy trạm trả xe của hợp đồng', async () => {
    const old = { ...damage, branch_id: null, agreement: { pickup_branch_id: 'b-B', return_branch_id: 'b-A' } };
    const report = reportWith([old], [{ ...payment, branch_id: 'b-B' }]);
    expect(await surcharge(report, 'b-A')).toBe(200000);
    expect(await surcharge(report, 'b-B')).toBe(0);
  });

  it('công nợ của trạm gồm cả khoản không gắn hợp đồng nhưng đã ghi trạm', async () => {
    const report = reportWith([{ ...damage, status: 'UNPAID' }], []);
    expect((await report('b-A')).debts.unpaid_total).toBe(200000);
    expect((await report('b-B')).debts.unpaid_total).toBe(0);
  });

  it('không tra được giao dịch gốc thì báo lỗi, không trả con số sai', async () => {
    const report = reportWith(
      [],
      [{ transaction_id: 't-rev', transaction_type: 'REVERSAL', related_transaction_id: 't-old', amount: 50000 }],
      'transaction_id, transaction_type, related_transaction_id',
    );
    await expect(report()).rejects.toThrow('mất kết nối');
  });
});
