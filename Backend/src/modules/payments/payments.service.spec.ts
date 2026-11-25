import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { PaymentsService } from './payments.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';

describe('PaymentsService (Cash, Transfer & VNPAY Flow)', () => {
  let service: PaymentsService;
  let mockSupabaseService: any;
  let mockRentalService: any;
  let mockDebtsService: any;
  let mockConfigService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockImplementation((table: string) => {
          return {
            insert: jest.fn().mockImplementation((insertData: any) => ({
              select: jest.fn().mockReturnValue({
                single: jest.fn().mockImplementation(() =>
                  Promise.resolve({
                    data: {
                      transaction_id: 'txn-123',
                      status: insertData.status || 'SUCCESS',
                      amount: insertData.amount || 300000,
                    },
                    error: null,
                  }),
                ),
              }),
            })),
            update: jest.fn().mockReturnValue({
              eq: jest.fn().mockResolvedValue({ error: null }),
            }),
            select: jest.fn().mockReturnValue({
              eq: jest.fn().mockReturnValue({
                single: jest.fn().mockResolvedValue({
                  data: {
                    transaction_id: 'txn-123',
                    agreement_id: 'agr-1',
                    transaction_type: 'DEPOSIT',
                    amount: 150000,
                    status: 'PENDING',
                  },
                  error: null,
                }),
              }),
            }),
          };
        }),
      }),
    };

    mockRentalService = {
      confirmDeposit: jest.fn(),
      confirmRentalPayment: jest.fn(),
    };

    mockDebtsService = {
      create: jest.fn(),
      findAll: jest.fn(),
    };

    mockConfigService = {
      get: jest.fn().mockImplementation((key: string) => {
        if (key === 'VNP_TMN_CODE') return 'TEST_CODE';
        if (key === 'VNP_HASH_SECRET') return 'TEST_SECRET';
        if (key === 'VNP_URL') return 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
        if (key === 'VNP_RETURN_URL') return 'http://localhost:3000/payments/vnpay-return';
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: RentalAgreementsService, useValue: mockRentalService },
        { provide: DebtsService, useValue: mockDebtsService },
        { provide: ConfigService, useValue: mockConfigService },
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

    it('Phải chặn CUSTOMER tự tạo thanh toán CASH/BANK_TRANSFER (ForbiddenException)', async () => {
      await expect(
        service.createPayment(
          {
            agreement_id: 'agr-1',
            amount: 300000,
            payment_method: 'CASH',
            transaction_type: 'DEPOSIT',
          },
          { role: 'CUSTOMER', profile: { customer_id: 'c-1' } },
        ),
      ).rejects.toThrow('Chỉ nhân viên trạm hoặc quản trị viên');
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
      const params: Record<string, string> = {
        vnp_Amount: '15000000',
        vnp_ResponseCode: '00',
        vnp_TxnRef: 'txn-123',
      };
      const signData = `vnp_Amount=15000000&vnp_ResponseCode=00&vnp_TxnRef=txn-123`;
      const hash = crypto.createHmac('sha512', 'TEST_SECRET').update(Buffer.from(signData, 'utf-8')).digest('hex');
      params.vnp_SecureHash = hash;

      const callback = await service.handleVnPayCallback(params as any);

      expect(callback.success).toBe(true);
      expect(callback.message).toContain('successfully');
    });

    it('Phải xử lý callback VNPAY thất bại khi responseCode != 00', async () => {
      const params: Record<string, string> = {
        vnp_ResponseCode: '24', // Khách hủy giao dịch
        vnp_TxnRef: 'txn-123',
      };
      const signData = `vnp_ResponseCode=24&vnp_TxnRef=txn-123`;
      const hash = crypto.createHmac('sha512', 'TEST_SECRET').update(Buffer.from(signData, 'utf-8')).digest('hex');
      params.vnp_SecureHash = hash;

      const callback = await service.handleVnPayCallback(params as any);

      expect(callback.success).toBe(false);
      expect(callback.message).toContain('failed');
    });
  });
});
