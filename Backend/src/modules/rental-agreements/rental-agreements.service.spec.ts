import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import { RentalAgreementsService } from './rental-agreements.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { PromotionsService } from '../promotions/promotions.service';
import { CustomersService } from '../customers/customers.service';

describe('RentalAgreementsService (Thuáº­n - Core Domain)', () => {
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

  describe('checkModelAvailability (Thuáº­t toÃ¡n kiá»ƒm tra xe trá»‘ng theo lá»‹ch)', () => {
    it('TC01: Pháº£i tráº£ vá» available: true khi tráº¡m cÃ³ 3 xe vÃ  chá»‰ cÃ³ 1 xe Ä‘ang Ä‘Æ°á»£c Ä‘áº·t', async () => {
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

    it('TC02: Pháº£i tráº£ vá» available: false khi sá»‘ lÆ°á»£ng xe yÃªu cáº§u vÆ°á»£t quÃ¡ sá»‘ xe cÃ²n láº¡i', async () => {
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

  describe('createBooking (Táº¡o há»£p Ä‘á»“ng & TÃ­nh tiá»n cá»c 30%)', () => {
    it('TC03: Pháº£i tÃ­nh Ä‘Ãºng tiá»n thuÃª 3 ngÃ y vÃ  tiá»n cá»c 30% giá»¯ xe', async () => {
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
        expected_pickup_at: new Date(Date.now() + 86400000).toISOString(),
        expected_return_at: new Date(Date.now() + 4 * 86400000).toISOString(), // 3 ngÃ y
        items: [{ model_id: 'model-1' }],
      };

      const result = await service.createBooking(bookingDto);

      // 3 days * 150.000 = 450.000Ä‘
      expect(result.total_rental_amount).toBe(450000);
      // 30% of 450.000 = 135.000Ä‘
      expect(result.deposit_amount).toBe(135000);
      expect(result.remaining_amount).toBe(315000);
      expect(result.status).toBe('PENDING_DEPOSIT');
      expect(result.booking_expires_at).toBeDefined();
    });

    it('TC04: Pháº£i nÃ©m ConflictException khi xe háº¿t kháº£ dá»¥ng', async () => {
      jest.spyOn(service, 'checkModelAvailability').mockResolvedValue({
        available: false,
        remainingSlots: 0,
      });

      const bookingDto = {
        customer_id: 'cust-1',
        pickup_branch_id: 'branch-1',
        return_branch_id: 'branch-1',
        expected_pickup_at: new Date(Date.now() + 86400000).toISOString(),
        expected_return_at: new Date(Date.now() + 2 * 86400000).toISOString(),
        items: [{ model_id: 'model-1' }],
      };

      await expect(service.createBooking(bookingDto)).rejects.toThrow(ConflictException);
    });
  });

  describe('confirmDeposit (Chuyá»ƒn tráº¡ng thÃ¡i CONFIRMED vÃ  há»§y timer 15m)', () => {
    it('TC05: Pháº£i cáº­p nháº­t status = CONFIRMED vÃ  booking_expires_at = null', async () => {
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

  describe('canCancelAsNoShow (UTC-07 to UTC-08 BVA 2-Hour Grace Period)', () => {
    it('UTC-07: [BVA 119 mins]: Customer delayed 1h59m (within 2-hour grace period) -> Returns false (Blocks staff cancellation)', () => {
      const result = service.canCancelAsNoShow(119);
      expect(result).toBe(false);
    });

    it('UTC-08: [BVA 120 mins]: Customer delayed exactly 2h00m (reaches 120m threshold) -> Returns true (Permits No-Show cancellation & deposit forfeiture)', () => {
      const result = service.canCancelAsNoShow(120);
      expect(result).toBe(true);
    });

    it('KhÃ´ng cho phÃ©p há»§y No-Show náº¿u tráº¡ng thÃ¡i Ä‘Æ¡n khÃ´ng pháº£i CONFIRMED', () => {
      const result = service.canCancelAsNoShow(130, 'PENDING_DEPOSIT');
      expect(result).toBe(false);
    });
  });
});
