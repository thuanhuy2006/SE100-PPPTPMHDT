import { Test, TestingModule } from '@nestjs/testing';
import { ReportsService } from './reports.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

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
                  select: jest.fn().mockResolvedValue({ data: [], error: null }),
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
});
