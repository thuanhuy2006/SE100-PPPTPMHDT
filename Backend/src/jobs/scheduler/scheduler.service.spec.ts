import { Test, TestingModule } from '@nestjs/testing';
import { SchedulerService } from './scheduler.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../../modules/rental-agreements/rental-agreements.service';

describe('SchedulerService (Cron Job 15m Expiration Sweep - TC-15)', () => {
  let service: SchedulerService;
  let mockSupabaseService: any;
  let mockRentalService: any;

  beforeEach(async () => {
    mockRentalService = {
      cancelBooking: jest.fn().mockResolvedValue({ success: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SchedulerService,
        {
          provide: SupabaseService,
          useValue: {
            getClient: jest.fn(),
          },
        },
        { provide: RentalAgreementsService, useValue: mockRentalService },
      ],
    }).compile();

    service = module.get<SchedulerService>(SchedulerService);
    mockSupabaseService = module.get<SupabaseService>(SupabaseService);
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  it('TC-15: Phải tự động quét và hủy các đơn quá hạn 15 phút chưa cọc', async () => {
    const expiredAgreements = [{ agreement_id: 'agr-expired-1' }, { agreement_id: 'agr-expired-2' }];

    mockSupabaseService.getClient.mockReturnValue({
      from: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({
            lte: jest.fn().mockResolvedValue({ data: expiredAgreements, error: null }),
          }),
        }),
      }),
    });

    const canceledCount = await service.handleAutoCancelExpiredBookings();

    expect(canceledCount).toBe(2);
    expect(mockRentalService.cancelBooking).toHaveBeenCalledTimes(2);
    expect(mockRentalService.cancelBooking).toHaveBeenCalledWith(
      'agr-expired-1',
      expect.stringContaining('15-minute'),
    );
  });

  it('Không hủy đơn nào nếu không có đơn hết hạn', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({
            lte: jest.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
      }),
    });

    const canceledCount = await service.handleAutoCancelExpiredBookings();
    expect(canceledCount).toBe(0);
    expect(mockRentalService.cancelBooking).not.toHaveBeenCalled();
  });
});
