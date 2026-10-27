import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import { RentalAgreementsService } from './rental-agreements.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { PromotionsService } from '../promotions/promotions.service';
import { CustomersService } from '../customers/customers.service';

describe('RentalAgreementsService (Thuận - Core Domain)', () => {
  let service: RentalAgreementsService;
  let mockSupabaseService: any;
  let mockPromotionsService: any;
  let mockCustomersService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn(),
    };

    mockPromotionsService = {
      validateAndCalculate: jest.fn(),
      incrementUsage: jest.fn(),
    };

    mockCustomersService = {
      checkEligibility: jest.fn().mockResolvedValue({ eligible: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RentalAgreementsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: PromotionsService, useValue: mockPromotionsService },
        { provide: CustomersService, useValue: mockCustomersService },
      ],
    }).compile();

    service = module.get<RentalAgreementsService>(RentalAgreementsService);
  });

  describe('checkModelAvailability (Thuật toán kiểm tra xe trống theo lịch)', () => {
    it('TC01: Phải trả về available: true khi trạm có 3 xe và chỉ có 1 xe đang được đặt', async () => {
      const mockClient = {
        from: jest.fn().mockImplementation((table: string) => {
          if (table === 'vehicles') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  eq: jest.fn().mockReturnValue({
                    in: jest.fn().mockResolvedValue({ count: 3, error: null }),
                  }),
                }),
              }),
            };
          }
          if (table === 'rental_agreements') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  lt: jest.fn().mockReturnValue({
                    gt: jest.fn().mockReturnValue({
                      or: jest.fn().mockResolvedValue({
                        data: [
                          {
                            agreement_id: 'agr-1',
                            rental_agreement_items: [{ item_id: 'i-1', model_id: 'model-1' }],
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          return {};
        }),
      };

      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const result = await service.checkModelAvailability(
        'branch-1',
        'model-1',
        '2026-11-01T08:00:00Z',
        '2026-11-03T18:00:00Z',
        1,
      );

      expect(result.available).toBe(true);
      expect(result.remainingSlots).toBe(2); // 3 total - 1 booked = 2 slots remaining
    });

    it('TC02: Phải trả về available: false khi số lượng xe yêu cầu vượt quá số xe còn lại', async () => {
      const mockClient = {
        from: jest.fn().mockImplementation((table: string) => {
          if (table === 'vehicles') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  eq: jest.fn().mockReturnValue({
                    in: jest.fn().mockResolvedValue({ count: 2, error: null }),
                  }),
                }),
              }),
            };
          }
          if (table === 'rental_agreements') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  lt: jest.fn().mockReturnValue({
                    gt: jest.fn().mockReturnValue({
                      or: jest.fn().mockResolvedValue({
                        data: [
                          {
                            agreement_id: 'agr-1',
                            rental_agreement_items: [
                              { item_id: 'i-1', model_id: 'model-1' },
                              { item_id: 'i-2', model_id: 'model-1' },
                            ],
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          return {};
        }),
      };

      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const result = await service.checkModelAvailability(
        'branch-1',
        'model-1',
        '2026-11-01T08:00:00Z',
        '2026-11-03T18:00:00Z',
        1,
      );

      expect(result.available).toBe(false);
      expect(result.remainingSlots).toBe(0); // 2 total - 2 booked = 0 remaining
    });
  });

  describe('createBooking (Tạo hợp đồng & Tính tiền cọc 30%)', () => {
    it('TC03: Phải tính đúng tiền thuê 3 ngày và tiền cọc 30% giữ xe', async () => {
      // Mock availability
      jest.spyOn(service, 'checkModelAvailability').mockResolvedValue({
        available: true,
        remainingSlots: 5,
      });

      const mockClient = {
        from: jest.fn().mockImplementation((table: string) => {
          if (table === 'vehicle_models') {
            return {
              select: jest.fn().mockReturnValue({
                in: jest.fn().mockResolvedValue({
                  data: [{ model_id: 'model-1', daily_rent_price: 150000 }],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'rental_agreements') {
            return {
              insert: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: { agreement_id: 'new-agr-123' },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'rental_agreement_items') {
            return {
              insert: jest.fn().mockResolvedValue({ error: null }),
            };
          }
          return {};
        }),
      };

      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const bookingDto = {
        customer_id: 'cust-1',
        pickup_branch_id: 'branch-1',
        return_branch_id: 'branch-1',
        expected_pickup_at: '2026-11-01T08:00:00.000Z',
        expected_return_at: '2026-11-04T08:00:00.000Z', // 3 ngày
        items: [{ model_id: 'model-1' }],
      };

      const result = await service.createBooking(bookingDto);

      // 3 days * 150.000 = 450.000đ
      expect(result.total_rental_amount).toBe(450000);
      // 30% of 450.000 = 135.000đ
      expect(result.deposit_amount).toBe(135000);
      expect(result.remaining_amount).toBe(315000);
      expect(result.status).toBe('PENDING_DEPOSIT');
      expect(result.booking_expires_at).toBeDefined();
    });

    it('TC04: Phải ném ConflictException khi xe hết khả dụng', async () => {
      jest.spyOn(service, 'checkModelAvailability').mockResolvedValue({
        available: false,
        remainingSlots: 0,
      });

      const bookingDto = {
        customer_id: 'cust-1',
        pickup_branch_id: 'branch-1',
        return_branch_id: 'branch-1',
        expected_pickup_at: '2026-11-01T08:00:00.000Z',
        expected_return_at: '2026-11-02T08:00:00.000Z',
        items: [{ model_id: 'model-1' }],
      };

      await expect(service.createBooking(bookingDto)).rejects.toThrow(ConflictException);
    });
  });

  describe('confirmDeposit (Chuyển trạng thái CONFIRMED và hủy timer 15m)', () => {
    it('TC05: Phải cập nhật status = CONFIRMED và booking_expires_at = null', async () => {
      const mockClient = {
        from: jest.fn().mockImplementation((table: string) => {
          if (table === 'rental_agreements') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: {
                      agreement_id: 'agr-123',
                      status: 'PENDING_DEPOSIT',
                      promotion_id: null,
                    },
                    error: null,
                  }),
                }),
              }),
              update: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  select: jest.fn().mockReturnValue({
                    single: jest.fn().mockResolvedValue({
                      data: {
                        agreement_id: 'agr-123',
                        status: 'CONFIRMED',
                        payment_status: 'DEPOSITED',
                        booking_expires_at: null,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          return {};
        }),
      };

      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const result = await service.confirmDeposit('agr-123');

      expect(result.success).toBe(true);
      expect(result.status).toBe('CONFIRMED');
      expect(result.payment_status).toBe('DEPOSITED');
    });
  });
});
