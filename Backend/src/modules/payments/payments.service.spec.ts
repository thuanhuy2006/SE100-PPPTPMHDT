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
  let txnRow: any;
  let agreementRow: any;
  let debtRow: any;
  let insertedRows: any[];
  let updateCalls: any[];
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
      transaction_type: 'DEPOSIT',
      payment_method: 'VNPAY',
      amount: 150000,
      status: 'PENDING',
    };
    agreementRow = {
      agreement_id: 'agr-1',
      customer_id: 'c-1',
      pickup_branch_id: 'b-1',
      status: 'PENDING_DEPOSIT',
      deposit_amount: 150000,
      remaining_amount: 350000,
    };
    debtRow = { debt_id: 'debt-1', customer_id: 'c-1', amount: 200000, status: 'UNPAID' };
    insertedRows = [];
    updateCalls = [];
    pendingUpdateAffects = 1;

    const rowFor = (table: string) =>
      table === 'rental_agreements' ? agreementRow : table === 'receivable_debts' ? debtRow : txnRow;

    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockImplementation((table: string) => ({
          insert: jest.fn().mockImplementation((insertData: any) => {
            insertedRows.push({ table, ...insertData });
            return {
              select: jest.fn().mockReturnValue({
                single: jest.fn().mockResolvedValue({
                  data: {
                    transaction_id: 'txn-123',
                    status: insertData.status || 'SUCCESS',
                    amount: insertData.amount || 300000,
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
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockImplementation(() => Promise.resolve({ data: rowFor(table), error: null })),
            }),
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
          { role: 'CUSTOMER', profile: { id: 'c-1' } },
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
      expect(callback.message).toContain('thành công');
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
      expect(mockRentalService.confirmRentalPayment).not.toHaveBeenCalled();
      expect(updateCalls).toHaveLength(0);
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
      expect(mockRentalService.confirmDeposit).not.toHaveBeenCalled();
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
      expect(insertedRows[0].amount).toBe(200000);
    });

    it('Thanh toán tiền thuê vượt số còn lại bị từ chối', async () => {
      await expect(
        service.createPayment(
          { agreement_id: 'agr-1', amount: 999999, payment_method: 'VNPAY', transaction_type: 'RENTAL_PAYMENT' },
          { role: 'CUSTOMER', profile: { id: 'c-1' } },
        ),
      ).rejects.toThrow(BadRequestException);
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
