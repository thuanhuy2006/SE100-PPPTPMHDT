import { Test, TestingModule } from '@nestjs/testing';
import { PaymentsService } from './payments.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';

describe('PaymentsService (Cash, Transfer & VNPAY Flow)', () => {
  let service: PaymentsService;
  let mockSupabaseService: any;
  let mockRentalService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          insert: jest.fn().mockResolvedValue({ error: null }),
        }),
      }),
    };

    mockRentalService = {
      confirmDeposit: jest.fn(),
      confirmRentalPayment: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: RentalAgreementsService, useValue: mockRentalService },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);
  });

  describe('createPayment & Callback', () => {
    it('Phải tạo giao dịch tiền mặt trực tiếp thành công (status = SUCCESS)', async () => {
      const res = await service.createPayment({
        agreement_id: 'agr-1',
        amount: 300000,
        payment_method: 'CASH',
        transaction_type: 'DEPOSIT',
      });

      expect(res.status).toBe('SUCCESS');
      expect(res.amount).toBe(300000);
      expect(res.paymentUrl).toBeUndefined();
    });

    it('Phải sinh URL thanh toán VNPAY khi chọn phương thức VNPAY (status = PENDING)', async () => {
      const res = await service.createPayment({
        agreement_id: 'agr-1',
        amount: 150000,
        payment_method: 'VNPAY',
        transaction_type: 'DEPOSIT',
      });

      expect(res.status).toBe('PENDING');
      expect(res.paymentUrl).toBeDefined();
      expect(res.paymentUrl).toContain('vnpayment.vn');
      expect(res.paymentUrl).toContain('vnp_Amount=15000000'); // Nhân 100 theo chuẩn VNPAY
    });

    it('Phải xử lý callback VNPAY thành công khi responseCode = 00', async () => {
      const callback = await service.handleVnPayCallback({
        vnp_ResponseCode: '00',
        vnp_TxnRef: 'txn-123',
        vnp_Amount: '15000000',
      } as any);

      expect(callback.success).toBe(true);
      expect(callback.message).toContain('thành công');
    });

    it('Phải xử lý callback VNPAY thất bại khi responseCode != 00', async () => {
      const callback = await service.handleVnPayCallback({
        vnp_ResponseCode: '24', // Khách hủy giao dịch
        vnp_TxnRef: 'txn-123',
      } as any);

      expect(callback.success).toBe(false);
      expect(callback.message).toContain('thất bại');
    });
  });
});
