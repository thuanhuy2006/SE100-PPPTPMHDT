import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PaymentsService, formatVnPayDateGmt7 } from './payments.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';

describe('PaymentsService (Cash, Transfer & VNPAY Flow – BE2-13 & BE2-14)', () => {
  let service: PaymentsService;
  let mockSupabaseService: any;
  let mockRentalService: any;
  let mockDebtsService: any;
  let mockConfigService: any;
  let txnRow: any;
  let agreementRow: any;
  let debtRow: any;
  let otherUnpaidDebts: any[];
  let insertedRows: any[];
  let updateCalls: any[];
  let rpcCalls: any[];
  let pendingUpdateAffects: number;

  const signedCallback = (params: Record<string, string>, secret = 'TEST_SECRET') => {
    const signData = Object.keys(params)
      .sort()
      .map((k) => `${k}=${encodeURIComponent(params[k]).replace(/%20/g, '+')}`)
      .join('&');
    const hash = crypto.createHmac('sha512', secret).update(Buffer.from(signData, 'utf-8')).digest('hex');
    return { ...params, vnp_SecureHash: hash } as any;
  };

  beforeEach(async () => {
    txnRow = {
      transaction_id: 'txn-123',
      agreement_id: 'agr-1',
      branch_id: 'b-1',
      transaction_type: 'DEPOSIT',
      payment_method: 'VNPAY',
      amount: 150000,
      status: 'PENDING',
    };
    agreementRow = {
      agreement_id: 'agr-1',
      customer_id: 'c-1',
      pickup_branch_id: 'b-1',
      return_branch_id: 'b-1',
      status: 'PENDING_DEPOSIT',
      deposit_amount: 150000,
      remaining_amount: 350000,
      booking_expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    };
    debtRow = { debt_id: 'debt-1', customer_id: 'c-1', amount: 500000, status: 'UNPAID' };
    otherUnpaidDebts = [];
    insertedRows = [];
    updateCalls = [];
    rpcCalls = [];
    pendingUpdateAffects = 1;

    const rowFor = (table: string) =>
      table === 'rental_agreements' ? agreementRow : table === 'receivable_debts' ? debtRow : txnRow;

    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        rpc: jest.fn().mockImplementation((fn: string, args: any) => {
          rpcCalls.push({ fn, ops: args.p_ops });
          if (pendingUpdateAffects === 0) {
            return Promise.resolve({
              data: null,
              error: { code: 'P0001', message: 'WRITE_PLAN_GUARD: matched 0 row(s)' },
            });
          }
          const results = args.p_ops.map((op: any) => {
            if (op.op === 'insert') {
              insertedRows.push({ table: op.table, ...op.values });
              return { transaction_id: 'txn-123', ...op.values };
            }
            updateCalls.push({ table: op.table, payload: op.values, match: op.match });
            return { rows: 1 };
          });
          return Promise.resolve({ data: results, error: null });
        }),
        from: jest.fn().mockImplementation((table: string) => ({
          insert: jest.fn().mockImplementation((insertData: any) => {
            insertedRows.push({ table, ...insertData });
            return {
              select: jest.fn().mockReturnValue({
                single: jest.fn().mockResolvedValue({
                  data: {
                    transaction_id: 'txn-123',
                    ...insertData,
                  },
                  error: null,
                }),
              }),
            };
          }),
          update: jest.fn().mockImplementation((payload: any) => {
            const call: any = { table, payload, filters: [] as any[] };
            updateCalls.push(call);
            const chain: any = {
              eq: jest.fn().mockImplementation((col: string, val: any) => {
                call.filters.push([col, val]);
                return chain;
              }),
              select: jest.fn().mockImplementation(() =>
                Promise.resolve({
                  data: pendingUpdateAffects ? [{ transaction_id: 'txn-123' }] : [],
                  error: null,
                }),
              ),
              then: (resolve: any, reject: any) => Promise.resolve({ error: null }).then(resolve, reject),
            };
            return chain;
          }),
          select: jest.fn().mockImplementation(() => {
            const chain: any = {
              eq: jest.fn().mockImplementation(() => chain),
              single: jest.fn().mockImplementation(() => {
                const row = rowFor(table);
                return Promise.resolve(
                  row ? { data: row, error: null } : { data: null, error: { message: 'not found' } },
                );
              }),
              then: (resolve: any, reject: any) =>
                Promise.resolve({
                  data: table === 'receivable_debts' ? otherUnpaidDebts : [],
                  error: null,
                }).then(resolve, reject),
            };
            return chain;
          }),
        })),
      }),
    };

    mockRentalService = {
      confirmDeposit: jest.fn(),
      confirmRentalPayment: jest.fn(),
    };

    mockDebtsService = {
      create: jest.fn(),
      findAll: jest.fn(),
      update: jest.fn(),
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

  describe('BE2-14: Direct Cash & Bank Transfer Atomic Write & Amount Validation', () => {
    it('Tạo giao dịch tiền mặt cọc đúng số tiền -> ghi hợp đồng + giao dịch trong MỘT applyWritePlan', async () => {
      const res = await service.createPayment({
        agreement_id: 'agr-1',
        amount: 150000,
        payment_method: 'CASH',
        transaction_type: 'DEPOSIT',
      });

      expect(res.status).toBe('SUCCESS');
      expect(res.amount).toBe(150000);
      expect(res.paymentUrl).toBeUndefined();
      expect(rpcCalls).toHaveLength(1);
      expect(rpcCalls[0].fn).toBe('fn_apply_write_plan');
      expect(rpcCalls[0].ops).toEqual([
        expect.objectContaining({
          op: 'update',
          table: 'rental_agreements',
          match: { agreement_id: 'agr-1', status: 'PENDING_DEPOSIT' },
          min_rows: 1,
          values: expect.objectContaining({ status: 'CONFIRMED', payment_status: 'DEPOSITED' }),
        }),
        expect.objectContaining({
          op: 'insert',
          table: 'payment_transactions',
          values: expect.objectContaining({ status: 'SUCCESS', amount: 150000 }),
        }),
      ]);
    });

    it('[BE2-14] Trả 1.000 đ cho công nợ 500.000 đ bị từ chối (400), không ghi giao dịch và không thành PAID', async () => {
      await expect(
        service.createPayment({
          debt_id: 'debt-1',
          amount: 1000,
          payment_method: 'CASH',
          transaction_type: 'DEBT_PAYMENT',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(rpcCalls).toHaveLength(0);
      expect(insertedRows).toHaveLength(0);
    });

    it('[BE2-14] Trả đúng 500.000 đ cho công nợ -> gạch nợ PAID, ghi giao dịch & mở khóa khách trong MỘT transaction', async () => {
      const res = await service.createPayment({
        debt_id: 'debt-1',
        amount: 500000,
        payment_method: 'BANK_TRANSFER',
        transaction_type: 'DEBT_PAYMENT',
      });

      expect(res.status).toBe('SUCCESS');
      expect(rpcCalls).toHaveLength(1);
      expect(rpcCalls[0].ops).toEqual([
        expect.objectContaining({
          op: 'update',
          table: 'receivable_debts',
          match: { debt_id: 'debt-1', status: 'UNPAID' },
          min_rows: 1,
          values: expect.objectContaining({ status: 'PAID' }),
        }),
        expect.objectContaining({
          op: 'insert',
          table: 'payment_transactions',
          values: expect.objectContaining({
            debt_id: 'debt-1',
            transaction_type: 'DEBT_PAYMENT',
            amount: 500000,
            status: 'SUCCESS',
          }),
        }),
        expect.objectContaining({
          op: 'update',
          table: 'customers',
          match: { customer_id: 'c-1' },
          values: expect.objectContaining({ is_restricted: false }),
        }),
      ]);
    });

    it('[BE2-14] Nộp cọc tiền mặt sai số tiền hoặc cho đơn đã hủy -> 400 và không tạo giao dịch thừa', async () => {
      await expect(
        service.createPayment({
          agreement_id: 'agr-1',
          amount: 50000,
          payment_method: 'CASH',
          transaction_type: 'DEPOSIT',
        }),
      ).rejects.toThrow(BadRequestException);

      agreementRow.status = 'CANCELLED';
      await expect(
        service.createPayment({
          agreement_id: 'agr-1',
          amount: 150000,
          payment_method: 'CASH',
          transaction_type: 'DEPOSIT',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(rpcCalls).toHaveLength(0);
    });

    it('Phải chặn CUSTOMER tự tạo thanh toán CASH/BANK_TRANSFER (ForbiddenException)', async () => {
      await expect(
        service.createPayment(
          {
            agreement_id: 'agr-1',
            amount: 150000,
            payment_method: 'CASH',
            transaction_type: 'DEPOSIT',
          },
          { role: 'CUSTOMER', profile: { id: 'c-1' } },
        ),
      ).rejects.toThrow('Chỉ nhân viên trạm hoặc quản trị viên');
    });

    it('Nhân viên chi nhánh khác không được ghi nhận tiền mặt cho hợp đồng', async () => {
      await expect(
        service.createPayment(
          { agreement_id: 'agr-1', amount: 150000, payment_method: 'CASH', transaction_type: 'DEPOSIT' },
          { role: 'STAFF', branch_id: 'b-9' },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(insertedRows).toHaveLength(0);
    });

    it('Tiền mặt do nhân viên ghi nhận luôn mang chi nhánh của nhân viên', async () => {
      await service.createPayment(
        { agreement_id: 'agr-1', amount: 150000, payment_method: 'CASH', transaction_type: 'DEPOSIT' },
        { role: 'STAFF', branch_id: 'b-1' },
      );
      expect(insertedRows[0]).toMatchObject({ table: 'payment_transactions', branch_id: 'b-1' });

      await expect(
        service.createPayment(
          {
            agreement_id: 'agr-1',
            branch_id: 'b-2',
            amount: 150000,
            payment_method: 'CASH',
            transaction_type: 'DEPOSIT',
          },
          { role: 'STAFF', branch_id: 'b-1' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('BE2-13: VNPAY URL (GMT+7, vnp_ExpireDate, Real IP), IPN & Late Payment Refund', () => {
    it('[BE2-13] formatVnPayDateGmt7 quy đổi chuẩn múi giờ GMT+7 bất kể timezone máy chủ', () => {
      // 2026-12-23 17:30:05 UTC == 2026-12-24 00:30:05 GMT+7
      expect(formatVnPayDateGmt7(new Date('2026-12-23T17:30:05Z'))).toBe('20261224003005');
    });

    it('[BE2-13] Sinh URL VNPAY có đủ vnp_CreateDate (GMT+7), vnp_ExpireDate theo hạn giữ chỗ và IP thật của khách', async () => {
      const expireIso = new Date(Date.now() + 12 * 60 * 1000).toISOString();
      agreementRow.booking_expires_at = expireIso;

      const res = await service.createPayment(
        {
          agreement_id: 'agr-1',
          amount: 150000,
          payment_method: 'VNPAY',
          transaction_type: 'DEPOSIT',
        },
        { role: 'CUSTOMER', profile: { id: 'c-1' } },
        '203.113.152.10',
      );

      expect(res.status).toBe('PENDING');
      expect(res.paymentUrl).toContain('vnpayment.vn');
      expect(res.paymentUrl).toContain('vnp_Amount=15000000');
      expect(res.paymentUrl).toContain('vnp_IpAddr=203.113.152.10');
      expect(res.paymentUrl).toContain(`vnp_ExpireDate=${formatVnPayDateGmt7(new Date(expireIso))}`);
      expect(insertedRows[0].expires_at).toBe(expireIso);
    });

    it('[BE2-13] Không cho khởi tạo VNPAY cọc nếu hợp đồng đã quá hạn booking_expires_at', async () => {
      agreementRow.booking_expires_at = new Date(Date.now() - 60 * 1000).toISOString();

      await expect(
        service.createPayment(
          { agreement_id: 'agr-1', amount: 150000, payment_method: 'VNPAY', transaction_type: 'DEPOSIT' },
          { role: 'CUSTOMER', profile: { id: 'c-1' } },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(insertedRows).toHaveLength(0);
    });

    it('[BE2-13] GET /payments/vnpay-ipn trả đúng mã chuẩn VNPAY (00, 01, 02, 04, 97)', async () => {
      // 97: Sai chữ ký
      expect(
        await service.handleVnPayIpn({
          vnp_Amount: '15000000',
          vnp_ResponseCode: '00',
          vnp_TxnRef: 'txn-123',
          vnp_SecureHash: 'bad-hash',
        }),
      ).toEqual({ RspCode: '97', Message: 'Invalid Checksum' });

      // 01: Không tìm thấy đơn
      const savedTxn = txnRow;
      txnRow = null;
      expect(
        await service.handleVnPayIpn(
          signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'missing' }),
        ),
      ).toEqual({ RspCode: '01', Message: 'Order not found' });
      txnRow = savedTxn;

      // 04: Sai số tiền
      expect(
        await service.handleVnPayIpn(
          signedCallback({ vnp_Amount: '99900', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
        ),
      ).toEqual({ RspCode: '04', Message: 'Invalid amount' });

      // 00: Hợp lệ -> xác nhận đơn & giao dịch trong một applyWritePlan
      rpcCalls = [];
      expect(
        await service.handleVnPayIpn(
          signedCallback({
            vnp_Amount: '15000000',
            vnp_ResponseCode: '00',
            vnp_TransactionStatus: '00',
            vnp_TransactionNo: 'VNP-999',
            vnp_TxnRef: 'txn-123',
          }),
        ),
      ).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(rpcCalls).toHaveLength(1);

      // 02: Gọi lại IPN lần 2 (đã SUCCESS) -> không ghi tiền lần 2
      txnRow.status = 'SUCCESS';
      expect(
        await service.handleVnPayIpn(
          signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
        ),
      ).toEqual({ RspCode: '02', Message: 'Order already confirmed' });
      expect(rpcCalls).toHaveLength(1);
    });

    it('[BE2-13 #4] Tiền VNPAY đến khi đơn đã CANCELLED: vẫn ghi nhận đã thu (SUCCESS), tạo khoản REFUND PENDING cần hoàn và KHÔNG làm sống lại đơn', async () => {
      agreementRow.status = 'CANCELLED';

      const callbackRes = await service.handleVnPayCallback(
        signedCallback({
          vnp_Amount: '15000000',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: 'VNP-LATE-01',
          vnp_TxnRef: 'txn-123',
        }),
      );

      expect(callbackRes.success).toBe(true);
      expect(callbackRes.refund_required).toBe(true);
      expect(callbackRes.message).toContain('hoàn tiền');

      expect(rpcCalls).toHaveLength(1);
      const ops = rpcCalls[0].ops;
      // Không được update rental_agreements sang CONFIRMED
      expect(ops.some((o: any) => o.table === 'rental_agreements')).toBe(false);
      // Giao dịch gốc ghi nhận SUCCESS đã thu tiền
      expect(ops[0]).toMatchObject({
        op: 'update',
        table: 'payment_transactions',
        match: { transaction_id: 'txn-123', status: 'PENDING' },
        values: expect.objectContaining({ status: 'SUCCESS', provider_transaction_id: 'VNP-LATE-01' }),
      });
      // Tạo bản ghi REFUND PENDING để nhân viên hoàn tiền tay
      expect(ops[1]).toMatchObject({
        op: 'insert',
        table: 'payment_transactions',
        values: expect.objectContaining({
          agreement_id: 'agr-1',
          transaction_type: 'REFUND',
          payment_method: 'BANK_TRANSFER',
          amount: 150000,
          status: 'PENDING',
          related_transaction_id: 'txn-123',
        }),
      });
    });

    it('Phải xử lý callback VNPAY thành công khi responseCode = 00', async () => {
      const callback = await service.handleVnPayCallback(
        signedCallback({
          vnp_Amount: '15000000',
          vnp_ResponseCode: '00',
          vnp_TxnRef: 'txn-123',
        }),
      );

      expect(callback.success).toBe(true);
      expect(callback.message).toContain('thành công');
    });

    it('Phải xử lý callback VNPAY thất bại khi responseCode != 00', async () => {
      const callback = await service.handleVnPayCallback(
        signedCallback({
          vnp_ResponseCode: '24',
          vnp_TxnRef: 'txn-123',
        }),
      );

      expect(callback.success).toBe(false);
      expect(callback.message).toContain('thất bại');
    });

    it('Không còn khóa VNPAY mặc định: thiếu VNP_HASH_SECRET thì callback bị từ chối', async () => {
      mockConfigService.get.mockImplementation(() => null);
      const forged = signedCallback(
        { vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' },
        'DEMOHASHSECRET',
      );
      await expect(service.handleVnPayCallback(forged)).rejects.toThrow(ServiceUnavailableException);
      expect(updateCalls).toHaveLength(0);
    });

    it('Callback lặp lại (tải lại trang) không ghi nhận tiền lần 2', async () => {
      txnRow.status = 'SUCCESS';
      txnRow.transaction_type = 'RENTAL_PAYMENT';
      const res = await service.handleVnPayCallback(
        signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
      );
      expect(res.message).toContain('already processed');
      expect(rpcCalls).toHaveLength(0);
    });

    it('Hai callback song song: chỉ bản cập nhật được PENDING -> SUCCESS mới cộng tiền', async () => {
      txnRow.transaction_type = 'RENTAL_PAYMENT';
      pendingUpdateAffects = 0;
      const res = await service.handleVnPayCallback(
        signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
      );
      expect(res.message).toContain('already processed');
      expect(mockRentalService.confirmRentalPayment).not.toHaveBeenCalled();
    });

    it('Callback có số tiền lệch với giao dịch thì đánh FAILED, không xác nhận cọc', async () => {
      const res = await service.handleVnPayCallback(
        signedCallback({ vnp_Amount: '100000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
      );
      expect(res.success).toBe(false);
      expect(rpcCalls).toHaveLength(0);
      expect(updateCalls[0].payload.status).toBe('FAILED');
    });

    it('CUSTOMER đặt cọc VNPAY: số tiền lấy theo deposit_amount, bỏ qua số client gửi', async () => {
      await service.createPayment(
        { agreement_id: 'agr-1', amount: 1000, payment_method: 'VNPAY', transaction_type: 'DEPOSIT' },
        { role: 'CUSTOMER', profile: { id: 'c-1' } },
      );
      expect(insertedRows[0].amount).toBe(150000);
      expect(insertedRows[0].branch_id).toBe('b-1');
    });

    it('CUSTOMER không được thanh toán hợp đồng của người khác', async () => {
      await expect(
        service.createPayment(
          { agreement_id: 'agr-1', amount: 150000, payment_method: 'VNPAY', transaction_type: 'DEPOSIT' },
          { role: 'CUSTOMER', profile: { id: 'c-other' } },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('CUSTOMER không được trả công nợ của người khác', async () => {
      await expect(
        service.createPayment(
          { debt_id: 'debt-1', amount: 1000, payment_method: 'VNPAY', transaction_type: 'DEBT_PAYMENT' },
          { role: 'CUSTOMER', profile: { id: 'c-other' } },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(insertedRows).toHaveLength(0);
    });

    it('CUSTOMER trả công nợ của mình: số tiền đúng bằng khoản nợ', async () => {
      await service.createPayment(
        { debt_id: 'debt-1', amount: 1000, payment_method: 'VNPAY', transaction_type: 'DEBT_PAYMENT' },
        { role: 'CUSTOMER', profile: { id: 'c-1' } },
      );
      expect(insertedRows[0].amount).toBe(500000);
    });

    it('Thanh toán tiền thuê vượt số còn lại bị từ chối', async () => {
      await expect(
        service.createPayment(
          { agreement_id: 'agr-1', amount: 999999, payment_method: 'VNPAY', transaction_type: 'RENTAL_PAYMENT' },
          { role: 'CUSTOMER', profile: { id: 'c-1' } },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('CUSTOMER không được tự tạo giao dịch REFUND', async () => {
      await expect(
        service.createPayment(
          { agreement_id: 'agr-1', amount: 150000, payment_method: 'VNPAY', transaction_type: 'REFUND' },
          { role: 'CUSTOMER', profile: { id: 'c-1' } },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});

describe('PaymentsService – BE2-07 (list, detail & REVERSAL)', () => {
  const makeService = (opts: { original?: any; reversalCount?: number; agreement?: any }) => {
    const inserts: any[] = [];
    const updates: { table: string; payload: any }[] = [];
    const filters: any[] = [];

    const client = {
      from: jest.fn((table: string) => {
        const chain: any = {};
        let isCount = false;
        ['eq', 'gte', 'lte', 'order'].forEach((m) => {
          chain[m] = jest.fn((...args: any[]) => {
            filters.push([m, ...args]);
            return chain;
          });
        });
        chain.select = jest.fn((_cols?: string, o?: any) => {
          isCount = !!o?.count;
          return chain;
        });
        chain.insert = jest.fn((payload: any) => {
          inserts.push(payload);
          chain.single = jest.fn(() =>
            Promise.resolve({ data: { transaction_id: 'rev-1', ...payload }, error: null }),
          );
          return chain;
        });
        chain.update = jest.fn((payload: any) => {
          updates.push({ table, payload });
          return chain;
        });
        chain.single = jest.fn(() => {
          if (table === 'rental_agreements') return Promise.resolve({ data: opts.agreement, error: null });
          return Promise.resolve(
            opts.original ? { data: opts.original, error: null } : { data: null, error: { message: 'nf' } },
          );
        });
        chain.then = (ok: any, fail: any) =>
          Promise.resolve(
            isCount ? { count: opts.reversalCount || 0, error: null } : { data: [opts.original], error: null },
          ).then(ok, fail);
        return chain;
      }),
    };

    const debtsService = {
      update: jest.fn().mockResolvedValue({ debt_id: 'd-1', customer_id: 'c-1', status: 'UNPAID' }),
    };
    const service = new PaymentsService(
      { getClient: () => client } as any,
      {} as any,
      debtsService as any,
      { get: () => undefined } as any,
    );
    return { service, inserts, updates, filters, debtsService };
  };

  const successRental = {
    transaction_id: 'txn-1',
    agreement_id: 'agr-1',
    transaction_type: 'RENTAL_PAYMENT',
    payment_method: 'CASH',
    amount: 400000,
    status: 'SUCCESS',
  };

  it('GET /payments áp dụng đủ bộ lọc', async () => {
    const { service, filters } = makeService({ original: successRental });

    await service.findAll({ branchId: 'b-1', paymentMethod: 'CASH', status: 'SUCCESS', endDate: '2026-12-31' });

    expect(filters).toEqual(
      expect.arrayContaining([
        ['eq', 'branch_id', 'b-1'],
        ['eq', 'payment_method', 'CASH'],
        ['eq', 'status', 'SUCCESS'],
        ['lte', 'created_at', '2026-12-31T23:59:59.999Z'],
      ]),
    );
  });

  it('GET /payments/:id không tồn tại trả 404', async () => {
    const { service } = makeService({});
    await expect(service.findOne('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('Bắt buộc có lý do khi đảo giao dịch', async () => {
    const { service } = makeService({ original: successRental });
    await expect(service.reversePayment('txn-1', '   ')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('Đảo thành công: sinh REVERSAL liên kết bản gốc, cộng lại remaining_amount', async () => {
    const { service, inserts, updates } = makeService({
      original: successRental,
      agreement: { remaining_amount: 100000, deposit_amount: 150000 },
    });

    const rev = await service.reversePayment('txn-1', 'Nhập sai số tiền', 'staff-1');

    expect(inserts[0]).toMatchObject({
      transaction_type: 'REVERSAL',
      related_transaction_id: 'txn-1',
      amount: 400000,
      status: 'SUCCESS',
      reason: 'Nhập sai số tiền',
      created_by: 'staff-1',
    });
    expect(rev.transaction_type).toBe('REVERSAL');
    const agUpdate = updates.find((u) => u.table === 'rental_agreements');
    expect(agUpdate?.payload.remaining_amount).toBe(500000);
    expect(updates.some((u) => u.table === 'payment_transactions')).toBe(false);
  });

  it('Chặn đảo một giao dịch 2 lần', async () => {
    const { service } = makeService({ original: successRental, reversalCount: 1 });
    await expect(service.reversePayment('txn-1', 'lần 2')).rejects.toBeInstanceOf(ConflictException);
  });

  it('Không đảo giao dịch chưa SUCCESS', async () => {
    const { service } = makeService({ original: { ...successRental, status: 'PENDING' } });
    await expect(service.reversePayment('txn-1', 'x')).rejects.toBeInstanceOf(BadRequestException);
  });

  const staffB1 = { role: 'STAFF', branch_id: 'b-1' };
  const managerB2 = { role: 'MANAGER', branch_id: 'b-2' };

  it('Danh sách giao dịch của nhân viên luôn lọc theo chi nhánh của họ', async () => {
    const { service, filters } = makeService({ original: successRental });
    await service.findAll({}, staffB1);
    expect(filters).toEqual(expect.arrayContaining([['eq', 'branch_id', 'b-1']]));

    await expect(service.findAll({ branchId: 'b-2' }, staffB1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('Không xem / đảo được giao dịch của chi nhánh khác', async () => {
    const { service, inserts } = makeService({ original: { ...successRental, branch_id: 'b-1' } });
    await expect(service.findOne('txn-1', managerB2)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.reversePayment('txn-1', 'sai', 'staff-2', managerB2)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(inserts).toHaveLength(0);
  });

  it('Giao dịch cũ không ghi chi nhánh: dùng trạm nhận / trạm trả của hợp đồng', async () => {
    const { service } = makeService({
      original: { ...successRental, branch_id: null },
      agreement: { pickup_branch_id: 'b-1', return_branch_id: 'b-3' },
    });
    await expect(service.findOne('txn-1', staffB1)).resolves.toMatchObject({ transaction_id: 'txn-1' });
    await expect(service.findOne('txn-1', managerB2)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('Đảo DEBT_PAYMENT mở lại công nợ và khóa lại tài khoản khách', async () => {
    const { service, updates, debtsService } = makeService({
      original: { ...successRental, transaction_type: 'DEBT_PAYMENT', agreement_id: null, debt_id: 'd-1' },
    });

    await service.reversePayment('txn-1', 'Thu nhầm');

    expect(debtsService.update).toHaveBeenCalledWith('d-1', { status: 'UNPAID' });
    const custUpdate = updates.find((u) => u.table === 'customers');
    expect(custUpdate?.payload.is_restricted).toBe(true);
  });
});
