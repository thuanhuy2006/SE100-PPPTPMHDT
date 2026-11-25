import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PromotionsService } from './promotions.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

describe('PromotionsService (Discount & Voucher Engine)', () => {
  let service: PromotionsService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PromotionsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
      ],
    }).compile();

    service = module.get<PromotionsService>(PromotionsService);
  });

  describe('validateAndCalculate (Tính toán chiết khấu voucher)', () => {
    it('Phải tính đúng voucher PERCENTAGE có giới hạn tối đa max_discount_amount', async () => {
      const mockPromo = {
        promotion_id: 'p-1',
        code: 'SALE20',
        discount_type: 'PERCENTAGE',
        discount_value: 20, // 20%
        max_discount_amount: 50000, // Tối đa 50k
        min_rental_amount: 100000,
        usage_limit: 100,
        used_count: 5,
        status: 'ACTIVE',
        start_date: '2026-01-01',
        end_date: '2026-12-31',
      };

      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: mockPromo, error: null }),
            }),
          }),
        }),
      });

      const res = await service.validateAndCalculate({
        code: 'SALE20',
        total_rental_amount: 500000,
      });

      expect(res.discount_amount).toBe(50000);
      expect(res.code).toBe('SALE20');
    });

    it('Phải tính đúng voucher FIXED_AMOUNT cố định', async () => {
      const mockPromo = {
        promotion_id: 'p-2',
        code: 'GIAM30K',
        discount_type: 'FIXED_AMOUNT',
        discount_value: 30000,
        min_rental_amount: 100000,
        usage_limit: 100,
        used_count: 5,
        status: 'ACTIVE',
        start_date: '2026-01-01',
        end_date: '2026-12-31',
      };

      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: mockPromo, error: null }),
            }),
          }),
        }),
      });

      const res = await service.validateAndCalculate({
        code: 'GIAM30K',
        total_rental_amount: 200000,
      });

      expect(res.discount_amount).toBe(30000);
    });

    it('Phải từ chối nếu giá trị đơn nhỏ hơn min_rental_amount', async () => {
      const mockPromo = {
        promotion_id: 'p-3',
        code: 'MIN500K',
        discount_type: 'FIXED_AMOUNT',
        discount_value: 50000,
        min_rental_amount: 500000,
        status: 'ACTIVE',
        start_date: '2026-01-01',
        end_date: '2026-12-31',
      };

      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: mockPromo, error: null }),
            }),
          }),
        }),
      });

      await expect(
        service.validateAndCalculate({
          code: 'MIN500K',
          total_rental_amount: 300000,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('Phải từ chối nếu voucher đã hết lượt sử dụng', async () => {
      const mockPromo = {
        promotion_id: 'p-4',
        code: 'HETLUOT',
        discount_type: 'FIXED_AMOUNT',
        discount_value: 50000,
        usage_limit: 10,
        used_count: 10,
        status: 'ACTIVE',
        start_date: '2026-01-01',
        end_date: '2026-12-31',
      };

      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: mockPromo, error: null }),
            }),
          }),
        }),
      });

      await expect(
        service.validateAndCalculate({
          code: 'HETLUOT',
          total_rental_amount: 500000,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Promotions CRUD', () => {
    it('Phải lấy được danh sách promotions', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            order: jest.fn().mockResolvedValue({ data: [{ code: 'CHAOHANHTRINH' }], error: null }),
          }),
        }),
      });

      const res = await service.findAll();
      expect(res.length).toBe(1);
    });
  });
});
