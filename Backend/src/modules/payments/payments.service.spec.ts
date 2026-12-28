import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { formatVnPayDateGmt7 } from './vnpay-protocol';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';

describe('PaymentsService (Cash, Transfer, VNPAY & Hardening – BE2-13, 14, 19, 20, 21, 22, 25)', () => {
  let service: PaymentsService;
  let mockSupabaseService: any;
  let mockRentalService: any;
  let mockDebtsService: any;
  let mockConfigService: any;
  let txnRow: any;
  let agreementRow: any;
  let debtRow: any;
  let otherUnpaidDebts: any[];
  let otherUnpaidDebtsError: any;
  let agreementTxHistory: any[];
  let insertedRows: any[];
  let updateCalls: any[];
  let rpcCalls: any[];
  let pendingUpdateAffects: number;
  let rpcHandlerOverride: ((fn: string, args: any) => Promise<any>) | null;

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
      return_branch_id: 'b-2',
      status: 'PENDING_DEPOSIT',
      deposit_amount: 150000,
      remaining_amount: 350000,
      booking_expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    };
    debtRow = {
      debt_id: 'debt-1',
      customer_id: 'c-1',
      agreement_id: 'agr-1',
      amount: 500000,
      status: 'UNPAID',
      agreement: { pickup_branch_id: 'b-1', return_branch_id: 'b-2' },
    };
    otherUnpaidDebts = [];
    otherUnpaidDebtsError = null;
    agreementTxHistory = [];
    insertedRows = [];
    updateCalls = [];
    rpcCalls = [];
    pendingUpdateAffects = 1;
    rpcHandlerOverride = null;

    const rowFor = (table: string) =>
      table === 'rental_agreements' ? agreementRow : table === 'receivable_debts' ? debtRow : txnRow;

    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        rpc: jest.fn().mockImplementation((fn: string, args: any) => {
          rpcCalls.push({ fn, ops: args.p_ops });
          if (rpcHandlerOverride) {
            return rpcHandlerOverride(fn, args);
          }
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
              then: (resolve: any, reject: any) => {
                if (table === 'receivable_debts') {
                  return Promise.resolve({
                    data: otherUnpaidDebtsError ? null : otherUnpaidDebts,
                    error: otherUnpaidDebtsError,
                  }).then(resolve, reject);
                }
                if (table === 'payment_transactions') {
                  return Promise.resolve({ data: agreementTxHistory, error: null }).then(resolve, reject);
                }
                return Promise.resolve({ data: [], error: null }).then(resolve, reject);
              },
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

  describe('BE2-14, BE2-21, BE2-22 & BE2-25: Direct Payments', () => {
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
        expect.objectContaining({ op: 'insert', table: 'audit_logs' }),
      ]);
    });

    it('[NV-06] thu tiền tại quầy ghi nhật ký trong cùng lần ghi, trỏ đúng giao dịch vừa tạo', async () => {
      await service.createPayment(
        { agreement_id: 'agr-1', amount: 150000, payment_method: 'CASH', transaction_type: 'DEPOSIT' },
        { role: 'STAFF', branch_id: 'b-1', profile: { id: 'staff-1', fullName: 'Nhân viên A' } },
      );
      const { ops } = rpcCalls[0];
      const payment = ops.find((o: any) => o.table === 'payment_transactions').values;
      expect(payment.transaction_id).toEqual(expect.any(String));
      expect(ops.filter((o: any) => o.table === 'audit_logs').map((o: any) => o.values)).toEqual([
        {
          actor_id: 'staff-1',
          actor_name: 'Nhân viên A',
          actor_role: 'STAFF',
          action: 'COLLECT_PAYMENT',
          entity_type: 'PAYMENT_TRANSACTION',
          entity_id: payment.transaction_id,
          branch_id: 'b-1',
          before_data: null,
          after_data: {
            transaction_type: 'DEPOSIT',
            payment_method: 'CASH',
            amount: 150000,
            agreement_id: 'agr-1',
            debt_id: null,
          },
        },
      ]);
    });

    it('[BE2-21] Thu tiền thuê tiền mặt khóa lạc quan theo remaining_amount cũ; đụng độ đồng thời trả 409', async () => {
      agreementRow.status = 'CONFIRMED';
      agreementRow.remaining_amount = 350000;

      await service.createPayment({
        agreement_id: 'agr-1',
        amount: 200000,
        payment_method: 'CASH',
        transaction_type: 'RENTAL_PAYMENT',
      });

      expect(rpcCalls[0].ops[0]).toMatchObject({
        op: 'update',
        table: 'rental_agreements',
        match: {
          agreement_id: 'agr-1',
          status: 'CONFIRMED',
          remaining_amount: '350000.00',
        },
        min_rows: 1,
        values: expect.objectContaining({ remaining_amount: 150000, payment_status: 'DEPOSITED' }),
      });

      // Mô phỏng lần thu đồng thời thứ hai thấy remaining_amount đã thay đổi -> DB báo WRITE_PLAN_GUARD -> 409
      pendingUpdateAffects = 0;
      await expect(
        service.createPayment({
          agreement_id: 'agr-1',
          amount: 200000,
          payment_method: 'CASH',
          transaction_type: 'RENTAL_PAYMENT',
        }),
      ).rejects.toThrow(ConflictException);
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
        expect.objectContaining({ op: 'insert', table: 'audit_logs' }),
      ]);
    });

    it('[BE2-22] Lỗi đọc công nợ còn lại khi thu nợ phải ném lỗi và dừng lại (không mở khóa khách nhầm)', async () => {
      otherUnpaidDebtsError = { message: 'database timeout' };

      await expect(
        service.createPayment({
          debt_id: 'debt-1',
          amount: 500000,
          payment_method: 'CASH',
          transaction_type: 'DEBT_PAYMENT',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(rpcCalls).toHaveLength(0);
    });

    it('[NV-03] POST /payments không nhận khoản REFUND nhập tay', async () => {
      const body = {
        agreement_id: '3f0c1f0e-8f53-4c0e-9a55-0d4f6f1f0a11',
        amount: 100000,
        payment_method: 'CASH',
      };
      const parse = (transaction_type: string) =>
        new ValidationPipe({ whitelist: true, transform: true }).transform(
          { ...body, transaction_type },
          { type: 'body', metatype: CreatePaymentDto },
        );
      await expect(parse('REFUND')).rejects.toThrow(BadRequestException);
      await expect(parse('RENTAL_PAYMENT')).resolves.toMatchObject({ amount: 100000 });
    });

    it('[BE2-25] Chặn phụ thu vượt hạn mức', async () => {
      // Phụ thu vượt trần 50.000.000 đ -> bị chặn
      await expect(
        service.createPayment({
          agreement_id: 'agr-1',
          amount: 60_000_000,
          payment_method: 'CASH',
          transaction_type: 'SURCHARGE',
        }),
      ).rejects.toThrow(BadRequestException);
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

    it('trạm nhận xe thực tế xem và thu được khoản nợ có branch_id của mình', async () => {
      const pay = (branch_id: string, extra: any = {}) =>
        service.createPayment(
          { debt_id: 'debt-1', amount: 500000, payment_method: 'CASH', transaction_type: 'DEBT_PAYMENT', ...extra },
          { role: 'STAFF', branch_id },
        );
      debtRow.branch_id = 'b-7';

      await pay('b-7');
      const paid = () => insertedRows.filter((r) => r.table === 'payment_transactions');
      expect(paid()[0]).toMatchObject({ transaction_type: 'DEBT_PAYMENT', branch_id: 'b-7' });
      // Trạm nhận / trạm trả của hợp đồng vẫn thu được, tiền ghi cho trạm đã thu
      await pay('b-1');
      expect(paid()[1]).toMatchObject({ transaction_type: 'DEBT_PAYMENT', branch_id: 'b-1' });
      await expect(pay('b-9')).rejects.toThrow(ForbiddenException);
    });

    it('thu nợ luôn xét quyền theo khoản nợ, không theo agreement_id gửi kèm', async () => {
      const agreements: Record<string, any> = {
        'agr-1': agreementRow,
        'agr-own': { ...agreementRow, agreement_id: 'agr-own', pickup_branch_id: 'b-9', return_branch_id: 'b-9' },
      };
      const base = mockSupabaseService.getClient();
      mockSupabaseService.getClient.mockReturnValue({
        ...base,
        from: (table: string) => {
          if (table !== 'rental_agreements') return base.from(table);
          let id = '';
          const chain: any = {
            select: () => chain,
            eq: (_col: string, val: string) => {
              id = val;
              return chain;
            },
            single: async () => ({ data: agreements[id], error: null }),
          };
          return chain;
        },
      });
      await expect(
        service.createPayment(
          {
            debt_id: 'debt-1',
            agreement_id: 'agr-own',
            amount: 500000,
            payment_method: 'CASH',
            transaction_type: 'DEBT_PAYMENT',
          },
          { role: 'STAFF', branch_id: 'b-9' },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(insertedRows).toHaveLength(0);
    });

    it.each(['RENTAL_PAYMENT', 'SURCHARGE'] as const)(
      '%s cho hợp đồng trạm khác bị chặn dù gửi kèm khoản nợ của trạm mình',
      async (transaction_type) => {
        debtRow.branch_id = 'b-9';
        agreementRow.remaining_amount = 500000;
        await expect(
          service.createPayment(
            { debt_id: 'debt-1', agreement_id: 'agr-1', amount: 1000, payment_method: 'CASH', transaction_type },
            { role: 'STAFF', branch_id: 'b-9' },
          ),
        ).rejects.toThrow(ForbiddenException);
        expect(insertedRows).toHaveLength(0);
      },
    );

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

  describe('BE2-13, BE2-21 & BE2-25: VNPAY URL, IPN, Overpayment Refund & Debt Branch', () => {
    it('[BE2-13] formatVnPayDateGmt7 quy đổi chuẩn múi giờ GMT+7 bất kể timezone máy chủ', () => {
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
      // [NV-03] Lưu đúng ngày tạo link, VNPAY đòi lại giá trị này khi hoàn tiền
      expect(insertedRows[0].provider_request_date).toBe(new URL(res.paymentUrl).searchParams.get('vnp_CreateDate'));
      expect(insertedRows[0].expires_at).toBe(expireIso);
    });

    it('[BE2-25] Thu nợ qua VNPAY ghi đầy đủ branch_id từ hợp đồng liên quan', async () => {
      await service.createPayment(
        { debt_id: 'debt-1', amount: 1000, payment_method: 'VNPAY', transaction_type: 'DEBT_PAYMENT' },
        { role: 'CUSTOMER', profile: { id: 'c-1' } },
      );

      expect(insertedRows[0].amount).toBe(500000);
      expect(insertedRows[0].branch_id).toBe('b-2');
    });

    it('trả nợ qua VNPAY ghi branch_id của công nợ', async () => {
      debtRow.branch_id = 'b-7';
      await service.createPayment(
        { debt_id: 'debt-1', amount: 500000, payment_method: 'VNPAY', transaction_type: 'DEBT_PAYMENT' },
        { role: 'CUSTOMER', profile: { id: 'c-1' } },
      );
      expect(insertedRows[0]).toMatchObject({ amount: 500000, branch_id: 'b-7' });
    });

    it('[BE2-21] Khách trả thừa tiền thuê qua VNPAY: trừ hết remaining_amount và tạo khoản hoàn PENDING cho phần thừa', async () => {
      txnRow = {
        transaction_id: 'txn-overpay',
        agreement_id: 'agr-1',
        branch_id: 'b-1',
        transaction_type: 'RENTAL_PAYMENT',
        payment_method: 'VNPAY',
        amount: 350000,
        status: 'PENDING',
      };
      agreementRow.status = 'CONFIRMED';
      agreementRow.remaining_amount = 150000; // Ví dụ khách đã đóng bớt 200k tại quầy trước đó

      const res = await service.handleVnPayCallback(
        signedCallback({
          vnp_Amount: '35000000',
          vnp_ResponseCode: '00',
          vnp_TransactionNo: 'VNP-OP-1',
          vnp_TxnRef: 'txn-overpay',
        }),
      );

      expect(res.success).toBe(true);
      expect(res.refund_required).toBe(true);
      expect(res.message).toContain('200000');

      expect(rpcCalls).toHaveLength(1);
      expect(rpcCalls[0].ops).toEqual([
        expect.objectContaining({
          op: 'update',
          table: 'payment_transactions',
          match: { transaction_id: 'txn-overpay', status: 'PENDING' },
          values: expect.objectContaining({ status: 'SUCCESS' }),
        }),
        expect.objectContaining({
          op: 'update',
          table: 'rental_agreements',
          match: {
            agreement_id: 'agr-1',
            status: 'CONFIRMED',
            remaining_amount: '150000.00',
          },
          values: expect.objectContaining({ remaining_amount: 0, payment_status: 'FULLY_PAID' }),
        }),
        expect.objectContaining({
          op: 'insert',
          table: 'payment_transactions',
          values: expect.objectContaining({
            agreement_id: 'agr-1',
            transaction_type: 'REFUND',
            payment_method: 'VNPAY',
            amount: 200000,
            status: 'PENDING',
            refund_source_transaction_id: 'txn-overpay',
          }),
        }),
        expect.objectContaining({ op: 'insert', table: 'audit_logs' }),
      ]);
    });

    it.each([
      ['cọc', { transaction_type: 'DEPOSIT' }, 'PENDING_DEPOSIT'],
      ['tiền thuê', { transaction_type: 'RENTAL_PAYMENT' }, 'CONFIRMED'],
      ['công nợ', { transaction_type: 'DEBT_PAYMENT', debt_id: 'debt-1' }, 'COMPLETED'],
      ['phụ thu', { transaction_type: 'SURCHARGE' }, 'CHECKED_OUT'],
      ['cọc đến sau khi đơn đã hủy', { transaction_type: 'DEPOSIT' }, 'CANCELLED'],
    ])('[NV-06] tiền %s thu qua VNPAY có một dòng nhật ký do hệ thống ghi', async (_name, over, status) => {
      Object.assign(txnRow, over);
      agreementRow.status = status;
      const ipn = await service.handleVnPayIpn(
        signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
      );
      expect(ipn.RspCode).toBe('00');
      expect(rpcCalls).toHaveLength(1);
      expect(insertedRows.filter((r) => r.table === 'audit_logs')).toEqual([
        expect.objectContaining({
          actor_name: 'Hệ thống',
          action: 'COLLECT_PAYMENT',
          entity_id: 'txn-123',
          after_data: expect.objectContaining({ transaction_type: over.transaction_type, payment_method: 'VNPAY', amount: 150000 }),
        }),
      ]);
    });

    it('cọc VNPAY bằng link cũ sau khi đơn được sửa: không xác nhận cọc, ghi nhận đã thu và tạo phiếu chờ hoàn', async () => {
      // Khách mở link cọc 150.000 rồi thêm xe, cọc của đơn thành 210.000; sau đó mới trả link cũ
      agreementRow.deposit_amount = 210000;
      const ipn = await service.handleVnPayIpn(
        signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
      );
      expect(ipn.RspCode).toBe('00');
      expect(rpcCalls).toHaveLength(1);
      const ops = rpcCalls[0].ops;
      expect(ops.some((o: any) => o.table === 'rental_agreements')).toBe(false);
      expect(ops[0]).toMatchObject({ table: 'payment_transactions', values: expect.objectContaining({ status: 'SUCCESS' }) });
      expect(ops[1]).toMatchObject({
        op: 'insert',
        table: 'payment_transactions',
        values: expect.objectContaining({
          transaction_type: 'REFUND',
          amount: 150000,
          status: 'PENDING',
          refund_source_transaction_id: 'txn-123',
        }),
      });
      expect(agreementRow.status).toBe('PENDING_DEPOSIT');
    });

    it('cọc VNPAY đúng số tiền cọc hiện tại vẫn xác nhận đơn như cũ', async () => {
      const ipn = await service.handleVnPayIpn(
        signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
      );
      expect(ipn.RspCode).toBe('00');
      expect(rpcCalls[0].ops.some((o: any) => o.table === 'rental_agreements' && o.values.status === 'CONFIRMED')).toBe(true);
    });

    it('[BE2-21] Đụng độ đồng thời khi VNPAY tiền thuê về: đọc lại remaining_amount mới và tự hoàn phần thừa', async () => {
      txnRow = {
        transaction_id: 'txn-race',
        agreement_id: 'agr-1',
        branch_id: 'b-1',
        transaction_type: 'RENTAL_PAYMENT',
        payment_method: 'VNPAY',
        amount: 350000,
        status: 'PENDING',
      };
      agreementRow.status = 'CONFIRMED';
      agreementRow.remaining_amount = 350000;

      let attempt = 0;
      rpcHandlerOverride = async (_fn, args) => {
        attempt++;
        if (attempt === 1) {
          // Lần 1 đụng độ do thu ngân vừa thu xong 350k khiến remaining_amount = 0
          agreementRow.remaining_amount = 0;
          return {
            data: null,
            error: { code: 'P0001', message: 'WRITE_PLAN_GUARD: apply vnpay rental payment matched 0 row(s)' },
          };
        }
        return { data: args.p_ops.map(() => ({ rows: 1 })), error: null };
      };

      const ipn = await service.handleVnPayIpn(
        signedCallback({
          vnp_Amount: '35000000',
          vnp_ResponseCode: '00',
          vnp_TxnRef: 'txn-race',
        }),
      );

      expect(ipn).toEqual({ RspCode: '00', Message: 'Confirm Success' });
      expect(rpcCalls).toHaveLength(2);
      // Lần thử lại ghi SUCCESS giao dịch gốc + tạo REFUND PENDING đủ 350k
      expect(rpcCalls[1].ops[1]).toMatchObject({
        op: 'insert',
        table: 'payment_transactions',
        values: expect.objectContaining({
          transaction_type: 'REFUND',
          payment_method: 'VNPAY',
          amount: 350000,
          status: 'PENDING',
          refund_source_transaction_id: 'txn-race',
        }),
      });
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
      expect(
        await service.handleVnPayIpn({
          vnp_Amount: '15000000',
          vnp_ResponseCode: '00',
          vnp_TxnRef: 'txn-123',
          vnp_SecureHash: 'bad-hash',
        }),
      ).toEqual({ RspCode: '97', Message: 'Invalid Checksum' });

      const savedTxn = txnRow;
      txnRow = null;
      expect(
        await service.handleVnPayIpn(
          signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'missing' }),
        ),
      ).toEqual({ RspCode: '01', Message: 'Order not found' });
      txnRow = savedTxn;

      expect(
        await service.handleVnPayIpn(
          signedCallback({ vnp_Amount: '99900', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
        ),
      ).toEqual({ RspCode: '04', Message: 'Invalid amount' });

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

      txnRow.status = 'SUCCESS';
      expect(
        await service.handleVnPayIpn(
          signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' }),
        ),
      ).toEqual({ RspCode: '02', Message: 'Order already confirmed' });
      expect(rpcCalls).toHaveLength(1);
    });

    it('[BE2-13 #4] Tiền VNPAY đến khi đơn đã CANCELLED: vẫn ghi nhận đã thu (SUCCESS), tạo khoản REFUND PENDING và KHÔNG làm sống lại đơn', async () => {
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
      expect(ops.some((o: any) => o.table === 'rental_agreements')).toBe(false);
      expect(ops[0]).toMatchObject({
        op: 'update',
        table: 'payment_transactions',
        match: { transaction_id: 'txn-123', status: 'PENDING' },
        values: expect.objectContaining({ status: 'SUCCESS', provider_transaction_id: 'VNP-LATE-01' }),
      });
      expect(ops[1]).toMatchObject({
        op: 'insert',
        table: 'payment_transactions',
        values: expect.objectContaining({
          agreement_id: 'agr-1',
          transaction_type: 'REFUND',
          payment_method: 'VNPAY',
          amount: 150000,
          status: 'PENDING',
          refund_source_transaction_id: 'txn-123',
        }),
      });
      // Không dùng cột có chỉ mục một-khoản-gốc-một-dòng-hoàn (uq_payment_refund_once)
      expect(ops[1].values).not.toHaveProperty('related_transaction_id');
    });

    it('[NV-03] IPN báo lại lần hai không tạo thêm khoản hoàn', async () => {
      agreementRow.status = 'CANCELLED';
      const query = signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' });
      expect((await service.handleVnPayIpn(query)).RspCode).toBe('00');
      txnRow.status = 'SUCCESS';
      expect((await service.handleVnPayIpn(query)).RspCode).toBe('02');
      expect(insertedRows.filter((r) => r.transaction_type === 'REFUND')).toHaveLength(1);
    });

    it('[NV-03] hai lượt báo cùng lúc: lượt thua không tạo khoản hoàn', async () => {
      agreementRow.status = 'CANCELLED';
      pendingUpdateAffects = 0;
      const query = signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' });
      expect((await service.handleVnPayIpn(query)).RspCode).toBe('02');
      expect(insertedRows).toHaveLength(0);
    });

    it('[NV-03] VNPAY báo trước, khách quay lại web sau: vẫn được báo là sẽ hoàn tiền', async () => {
      txnRow.status = 'SUCCESS';
      const query = signedCallback({ vnp_Amount: '15000000', vnp_ResponseCode: '00', vnp_TxnRef: 'txn-123' });
      expect(await service.handleVnPayCallback(query)).toMatchObject({ success: true });
      expect((await service.handleVnPayCallback(query)).refund_required).toBeFalsy();

      agreementTxHistory = [{ transaction_id: 'r-1', transaction_type: 'REFUND', status: 'PENDING', refund_source_transaction_id: 'txn-123' }];
      expect(await service.handleVnPayCallback(query)).toMatchObject({ success: true, refund_required: true });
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

    it('Thanh toán tiền thuê vượt số còn lại bị từ chối', async () => {
      await expect(
        service.createPayment(
          { agreement_id: 'agr-1', amount: 999999, payment_method: 'VNPAY', transaction_type: 'RENTAL_PAYMENT' },
          { role: 'CUSTOMER', profile: { id: 'c-1' } },
        ),
      ).rejects.toThrow(BadRequestException);
    });

  });
});

describe('PaymentsService – BE2-07, BE2-19, BE2-20 & BE2-25 (list, confirm-refund & atomic REVERSAL)', () => {
  const makeService = (opts: {
    original?: any;
    reversalCount?: number;
    agreement?: any;
    debt?: any;
    rpcError?: any;
  }) => {
    const rpcCalls: any[] = [];
    const filters: any[] = [];

    const client = {
      rpc: jest.fn((fn: string, args: any) => {
        rpcCalls.push({ fn, ops: args.p_ops });
        if (opts.rpcError) {
          return Promise.resolve({ data: null, error: opts.rpcError });
        }
        return Promise.resolve({
          data: args.p_ops.map((op: any) =>
            op.op === 'insert' ? { transaction_id: 'rev-1', ...op.values } : { rows: 1 },
          ),
          error: null,
        });
      }),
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
        chain.single = jest.fn(() => {
          if (table === 'rental_agreements') {
            return Promise.resolve(
              opts.agreement ? { data: opts.agreement, error: null } : { data: null, error: { message: 'nf' } },
            );
          }
          if (table === 'receivable_debts') {
            return Promise.resolve(
              opts.debt ? { data: opts.debt, error: null } : { data: null, error: { message: 'nf' } },
            );
          }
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

    const service = new PaymentsService(
      { getClient: () => client } as any,
      {} as any,
      {} as any,
      { get: () => undefined } as any,
    );
    return { service, rpcCalls, filters };
  };

  const successRental = {
    transaction_id: 'txn-1',
    agreement_id: 'agr-1',
    branch_id: 'b-1',
    transaction_type: 'RENTAL_PAYMENT',
    payment_method: 'CASH',
    amount: 400000,
    status: 'SUCCESS',
  };

  const pendingRefund = {
    transaction_id: 'ref-1',
    agreement_id: 'agr-1',
    branch_id: 'b-1',
    transaction_type: 'REFUND',
    payment_method: 'BANK_TRANSFER',
    amount: 150000,
    status: 'PENDING',
    reason: 'REFUND_REQUIRED: Thanh toán trễ',
  };

  const staffB1 = { role: 'STAFF', branch_id: 'b-1' };
  const managerB1 = { role: 'MANAGER', branch_id: 'b-1', profile: { id: 'mgr-1' } };
  const managerB2 = { role: 'MANAGER', branch_id: 'b-2', profile: { id: 'mgr-2' } };

  it('[BE2-25] GET /payments lọc startDate và endDate theo giờ Việt Nam (+07:00)', async () => {
    const { service, filters } = makeService({ original: successRental });

    await service.findAll({
      branchId: 'b-1',
      paymentMethod: 'CASH',
      status: 'SUCCESS',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });

    expect(filters).toEqual(
      expect.arrayContaining([
        ['eq', 'branch_id', 'b-1'],
        ['eq', 'payment_method', 'CASH'],
        ['eq', 'status', 'SUCCESS'],
        ['gte', 'created_at', '2026-12-01T00:00:00+07:00'],
        ['lte', 'created_at', '2026-12-31T23:59:59.999+07:00'],
      ]),
    );
  });

  it('[BE2-19] Xác nhận hoàn tiền PENDING -> SUCCESS kèm mã giao dịch ngân hàng, giới hạn theo chi nhánh', async () => {
    const { service, rpcCalls } = makeService({ original: pendingRefund });

    const confirmed = await service.confirmRefund(
      'ref-1',
      { provider_transaction_id: 'FT26360123456', note: 'Đã CK VCB' },
      'mgr-1',
      managerB1,
    );

    expect(confirmed.status).toBe('SUCCESS');
    expect(confirmed.provider_transaction_id).toBe('FT26360123456');
    expect(confirmed.reason).toContain('Đã CK VCB');
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].ops[0]).toMatchObject({
      op: 'update',
      table: 'payment_transactions',
      match: { transaction_id: 'ref-1', transaction_type: 'REFUND', status: 'PENDING' },
      min_rows: 1,
      values: expect.objectContaining({
        status: 'SUCCESS',
        provider_transaction_id: 'FT26360123456',
      }),
    });
  });

  it('[BE2-19] Chặn xác nhận hoàn tiền lần 2 (409), chặn MANAGER chi nhánh khác (403) và chặn thiếu mã ngân hàng (400)', async () => {
    const { service: alreadyDone } = makeService({ original: { ...pendingRefund, status: 'SUCCESS' } });
    await expect(
      alreadyDone.confirmRefund('ref-1', { provider_transaction_id: 'FT-2' }, 'mgr-1', managerB1),
    ).rejects.toBeInstanceOf(ConflictException);

    const { service: wrongBranch, rpcCalls } = makeService({ original: pendingRefund });
    await expect(
      wrongBranch.confirmRefund('ref-1', { provider_transaction_id: 'FT-2' }, 'mgr-2', managerB2),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(rpcCalls).toHaveLength(0);

    await expect(
      wrongBranch.confirmRefund('ref-1', { provider_transaction_id: '   ' }, 'mgr-1', managerB1),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('GET /payments/:id không tồn tại trả 404', async () => {
    const { service } = makeService({});
    await expect(service.findOne('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('Bắt buộc có lý do khi đảo giao dịch', async () => {
    const { service } = makeService({ original: successRental });
    await expect(service.reversePayment('txn-1', '   ')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('[BE2-20] Đảo RENTAL_PAYMENT chạy nguyên tử trong MỘT applyWritePlan (REVERSAL + cộng lại remaining_amount)', async () => {
    const { service, rpcCalls } = makeService({
      original: successRental,
      agreement: { agreement_id: 'agr-1', remaining_amount: 100000, deposit_amount: 150000 },
    });

    const rev = await service.reversePayment('txn-1', 'Nhập sai số tiền', 'staff-1');

    expect(rev.transaction_type).toBe('REVERSAL');
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe('fn_apply_write_plan');
    expect(rpcCalls[0].ops).toEqual([
      expect.objectContaining({
        op: 'insert',
        table: 'payment_transactions',
        values: expect.objectContaining({
          transaction_type: 'REVERSAL',
          related_transaction_id: 'txn-1',
          amount: 400000,
          status: 'SUCCESS',
          reason: 'Nhập sai số tiền',
          created_by: 'staff-1',
        }),
      }),
      expect.objectContaining({
        op: 'update',
        table: 'rental_agreements',
        match: { agreement_id: 'agr-1', remaining_amount: '100000.00' },
        min_rows: 1,
        values: expect.objectContaining({ remaining_amount: 500000, payment_status: 'DEPOSITED' }),
      }),
      expect.objectContaining({
        op: 'insert',
        table: 'audit_logs',
        values: expect.objectContaining({
          action: 'REVERSE_PAYMENT',
          entity_type: 'PAYMENT_TRANSACTION',
          entity_id: 'txn-1',
          branch_id: 'b-1',
          before_data: expect.objectContaining({ transaction_type: 'RENTAL_PAYMENT', amount: 400000 }),
          after_data: { reason: 'Nhập sai số tiền' },
        }),
      }),
    ]);
  });

  it('[BE2-20] Đảo DEBT_PAYMENT gộp REVERSAL + mở lại UNPAID + khóa khách vào MỘT applyWritePlan; lỗi giữa chừng rollback toàn bộ', async () => {
    const debtTx = { ...successRental, transaction_type: 'DEBT_PAYMENT', agreement_id: null, debt_id: 'd-1' };
    const { service, rpcCalls } = makeService({
      original: debtTx,
      debt: { debt_id: 'd-1', customer_id: 'c-1', status: 'PAID' },
    });

    await service.reversePayment('txn-1', 'Thu nhầm');

    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].ops).toEqual([
      expect.objectContaining({ op: 'insert', table: 'payment_transactions' }),
      expect.objectContaining({
        op: 'update',
        table: 'receivable_debts',
        match: { debt_id: 'd-1' },
        min_rows: 1,
        values: expect.objectContaining({ status: 'UNPAID' }),
      }),
      expect.objectContaining({
        op: 'update',
        table: 'customers',
        match: { customer_id: 'c-1' },
        min_rows: 1,
        values: expect.objectContaining({ is_restricted: true }),
      }),
      expect.objectContaining({ op: 'insert', table: 'audit_logs' }),
    ]);

    // Nếu bước rollback trong transaction lỗi -> ném lỗi, không ghi dở dang
    const { service: failingSvc } = makeService({
      original: debtTx,
      debt: { debt_id: 'd-1', customer_id: 'c-1', status: 'PAID' },
      rpcError: { code: 'P0001', message: 'WRITE_PLAN_GUARD: rollback failed' },
    });
    await expect(failingSvc.reversePayment('txn-1', 'Thu nhầm')).rejects.toBeInstanceOf(ConflictException);
  });

  it('Chặn đảo một giao dịch 2 lần', async () => {
    const { service } = makeService({ original: successRental, reversalCount: 1 });
    await expect(service.reversePayment('txn-1', 'lần 2')).rejects.toBeInstanceOf(ConflictException);
  });

  it('Không đảo giao dịch chưa SUCCESS', async () => {
    const { service } = makeService({ original: { ...successRental, status: 'PENDING' } });
    await expect(service.reversePayment('txn-1', 'x')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('Danh sách giao dịch của nhân viên luôn lọc theo chi nhánh của họ', async () => {
    const { service, filters } = makeService({ original: successRental });
    await service.findAll({}, staffB1);
    expect(filters).toEqual(expect.arrayContaining([['eq', 'branch_id', 'b-1']]));

    await expect(service.findAll({ branchId: 'b-2' }, staffB1)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('Không xem / đảo được giao dịch của chi nhánh khác', async () => {
    const { service, rpcCalls } = makeService({ original: { ...successRental, branch_id: 'b-1' } });
    await expect(service.findOne('txn-1', managerB2)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.reversePayment('txn-1', 'sai', 'staff-2', managerB2)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(rpcCalls).toHaveLength(0);
  });

  it('Giao dịch cũ không ghi chi nhánh: dùng trạm nhận / trạm trả của hợp đồng', async () => {
    const { service } = makeService({
      original: { ...successRental, branch_id: null },
      agreement: { pickup_branch_id: 'b-1', return_branch_id: 'b-3' },
    });
    await expect(service.findOne('txn-1', staffB1)).resolves.toMatchObject({ transaction_id: 'txn-1' });
    await expect(service.findOne('txn-1', managerB2)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
