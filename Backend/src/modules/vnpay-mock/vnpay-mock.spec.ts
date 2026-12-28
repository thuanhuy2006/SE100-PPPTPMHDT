import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { mkdirSync, writeFileSync } from 'fs';
import { AddressInfo } from 'net';
import * as os from 'os';
import { join } from 'path';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../core/auth/guards/roles.guard';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { DebtsService } from '../debts/debts.service';
import { PaymentsController } from '../payments/payments.controller';
import { PaymentsService } from '../payments/payments.service';
import { requestVnPayRefund } from '../payments/vnpay-refund.client';
import { PromotionsService } from '../promotions/promotions.service';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { registerVnPayMock } from './vnpay-mock.module';

const ENV = { VNP_TMN_CODE: 'MOCKSHOP', VNP_HASH_SECRET: 'secret-only-for-tests', VNP_RETURN_URL: 'http://web.test/booking/vnpay-return' };
const CARD = {
  ok: '9704 0000 0000 0001',
  poor: '9704 0000 0000 0002',
  locked: '9704 0000 0000 0003',
  offline: '9704 0000 0000 0004',
};

// Mỗi test dựng cả ứng dụng NestJS; lần đầu còn phải nạp thư viện nên có thể quá 5 giây khi máy chạy nặng
jest.setTimeout(30_000);

describe('[NV-03] Cổng thanh toán VNPAY mô phỏng', () => {
  let app: INestApplication;
  let base: string;
  let db: { payment_transactions: any[]; rental_agreements: any[]; audit_logs: any[] };
  let payments: PaymentsService;
  const savedEnv = { ...process.env };
  const testDir = join(os.tmpdir(), 'se100-vnpay-mock-test');

  /** Database giả chỉ đủ cho PaymentsService: lọc theo eq và áp kế hoạch ghi có điều kiện. */
  const supabase = {
    getClient: () => ({
      from: (table: 'payment_transactions' | 'rental_agreements') => {
        let found = db[table] || [];
        const chain: any = {
          select: () => chain,
          eq: (col: string, val: any) => ((found = found.filter((r) => r[col] === val)), chain),
          update: (values: any) => {
            const patch: any = {
              eq: (col: string, val: any) => ((found = found.filter((r) => r[col] === val)), patch),
              then: (ok: any, fail: any) => {
                found.forEach((r) => Object.assign(r, values));
                return Promise.resolve({ error: null }).then(ok, fail);
              },
            };
            return patch;
          },
          single: async () => (found[0] ? { data: { ...found[0] }, error: null } : { data: null, error: { message: 'none' } }),
          then: (ok: any, fail: any) => Promise.resolve({ data: found, error: null }).then(ok, fail),
        };
        return chain;
      },
      rpc: async (_fn: string, { p_ops }: any) => {
        for (const op of p_ops) {
          const table = db[op.table as 'payment_transactions'];
          if (op.op === 'insert') {
            table.push({ transaction_id: randomUUID(), refund_requested_at: null, ...op.values });
            continue;
          }
          const hit = table.filter((r) => Object.entries(op.match).every(([k, v]) => r[k] === v));
          if (hit.length < (op.min_rows || 0)) return { data: null, error: { message: 'WRITE_PLAN_GUARD' } };
          hit.forEach((r) => Object.assign(r, op.values));
        }
        return { data: [], error: null };
      },
    }),
  };

  const start = async (flag: string | undefined) => {
    if (flag === undefined) delete process.env.VNPAY_MOCK;
    else process.env.VNPAY_MOCK = flag;
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), registerVnPayMock()],
      controllers: [PaymentsController],
      providers: [
        PaymentsService,
        { provide: SupabaseService, useValue: supabase },
        { provide: RentalAgreementsService, useValue: {} },
        { provide: DebtsService, useValue: {} },
        { provide: PromotionsService, useValue: { incrementUsage: async () => undefined } },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1`;
    process.env.VNP_URL = `${base}/vnpay-mock/pay`;
    process.env.VNP_API_URL = `${base}/vnpay-mock/transaction`;
    payments = moduleRef.get(PaymentsService);
    expect(moduleRef.get(ConfigService).get('VNP_TMN_CODE')).toBe('MOCKSHOP');
  };

  beforeEach(() => {
    // File lưu của cổng nằm trong thư mục riêng của test, không dính với backend đang chạy trên máy
    mkdirSync(testDir, { recursive: true });
    jest.spyOn(os, 'tmpdir').mockReturnValue(testDir);
    writeFileSync(join(testDir, 'se100-vnpay-mock.json'), JSON.stringify({ refundOutcome: 'success', orders: {} }));
    Object.assign(process.env, ENV);
    db = {
      payment_transactions: [],
      audit_logs: [],
      rental_agreements: [{ agreement_id: 'agr-1', status: 'PENDING_DEPOSIT', pickup_branch_id: 'b-1', deposit_amount: 300000, remaining_amount: 700000 }],
    };
  });
  afterEach(async () => {
    await app?.close();
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
  });

  /** Tạo khoản cọc chờ trả và link có chữ ký, như lúc khách bấm Thanh toán. */
  const newLink = async (id: string, over: { orderInfo?: string; expireAt?: Date; now?: Date } = {}) => {
    const now = over.now ?? new Date();
    const url = await payments.generateVnPayUrl(id, 300000, over.orderInfo ?? `Payment_DEPOSIT_${id}`, { now, expireAt: over.expireAt });
    db.payment_transactions.push({
      transaction_id: id, agreement_id: 'agr-1', branch_id: 'b-1', transaction_type: 'DEPOSIT', payment_method: 'VNPAY', amount: 300000,
      status: 'PENDING', provider_request_date: new URL(url).searchParams.get('vnp_CreateDate'),
    });
    return url;
  };
  const tx = (id: string) => db.payment_transactions.find((r) => r.transaction_id === id);
  const page = async (url: string) => (await fetch(url)).text();
  const post = (path: string, form: Record<string, string>) =>
    fetch(`${base}/vnpay-mock/${path}`, { method: 'POST', body: new URLSearchParams(form), redirect: 'manual' });
  const linkOf = (url: string) => new URL(url).search.slice(1);
  const card = (url: string, number: string) => post('pay', { link: linkOf(url), card_number: number, card_name: 'NGUYEN VAN A', action: 'pay' });
  const otp = (url: string, number: string, code = '123456') => post('otp', { link: linkOf(url), card_number: number, otp: code });
  const codeOf = (res: Response) => new URL(res.headers.get('location')!).searchParams.get('vnp_ResponseCode');
  /** Trình duyệt được đưa về web khách, web chuyển nguyên tham số cho backend xác nhận. */
  const webConfirms = async (res: Response) => {
    const location = new URL(res.headers.get('location')!);
    expect(location.origin + location.pathname).toBe(ENV.VNP_RETURN_URL);
    return (await fetch(`${base}/payments/vnpay-callback${location.search}`)).json();
  };

  it.each([undefined, 'false', '1', 'TRUE '])('VNPAY_MOCK=%s: không có cổng mô phỏng nào', async (flag) => {
    await start(flag);
    for (const path of ['', '/pay']) expect((await fetch(`${base}/vnpay-mock${path}`)).status).toBe(404);
    expect((await post('transaction', {})).status).toBe(404);
  });

  describe('trả tiền', () => {
    beforeEach(() => start('true'));

    it('hiện số tiền, tài khoản thử, và nói rõ không phải VNPAY', async () => {
      const html = await page(await newLink('pay-1'));
      expect(html).toContain('không phải VNPAY');
      expect(html).toContain('300.000');
      expect(html).toContain(CARD.poor);
    });

    it('link bị sửa số tiền, thiếu chữ ký hoặc hết hạn: báo lỗi, không có ô nhập thẻ', async () => {
      const url = await newLink('pay-1');
      const old = await newLink('pay-2', { now: new Date(Date.now() - 3_600_000) });
      for (const bad of [url.replace('30000000', '100'), url.replace(/&vnp_SecureHash=.*/, ''), old]) {
        const html = await page(bad);
        expect(html).not.toContain('card_number');
        expect(html).toContain('Không mở được');
        expect((await otp(bad, CARD.ok)).headers.get('location')).toBeNull();
      }
      expect(tx('pay-1').status).toBe('PENDING');
    });

    it('đủ tiền + OTP đúng: VNPAY báo trước, web xác nhận sau, tiền chỉ ghi một lần', async () => {
      const url = await newLink('pay-1');
      expect(await (await card(url, CARD.ok)).text()).toContain('OTP');
      expect(tx('pay-1').status).toBe('PENDING');
      const res = await otp(url, CARD.ok);
      // IPN đã tới backend trước khi khách quay lại web
      expect(tx('pay-1')).toMatchObject({ status: 'SUCCESS', provider_transaction_id: expect.stringMatching(/^\d+$/) });
      expect(db.rental_agreements[0].status).toBe('CONFIRMED');
      expect(await webConfirms(res)).toMatchObject({ success: true });
      expect(db.payment_transactions).toHaveLength(1);
    });

    it.each([
      ['không đủ số dư', CARD.poor, '51', 'không đủ số dư'],
      ['thẻ bị khóa', CARD.locked, '12', 'bị khóa'],
    ])('%s: thất bại, web báo đúng lý do, khách trả lại được', async (_name, number, code, reason) => {
      const url = await newLink('pay-1');
      const res = await otp(url, number);
      expect(codeOf(res)).toBe(code);
      const result = await webConfirms(res);
      expect(result.success).toBe(false);
      expect(result.message).toContain(reason);
      expect(tx('pay-1')).toMatchObject({ status: 'FAILED', provider_transaction_id: null });

      const retry = await otp(await newLink('pay-2'), CARD.ok);
      expect(await webConfirms(retry)).toMatchObject({ success: true });
    });

    it('OTP sai thì nhập lại, sai 3 lần thì thất bại (13); hủy thì 24', async () => {
      const url = await newLink('pay-1');
      expect(await (await otp(url, CARD.ok, '000000')).text()).toContain('còn 2 lần');
      expect(await (await otp(url, CARD.ok, '000000')).text()).toContain('còn 1 lần');
      expect(codeOf(await otp(url, CARD.ok, '000000'))).toBe('13');

      const other = await newLink('pay-2');
      expect(codeOf(await post('pay', { link: linkOf(other), action: 'cancel' }))).toBe('24');
      expect(tx('pay-2').status).toBe('FAILED');
    });

    it('chỉ nhận tài khoản thử: số thẻ khác không tạo kết quả và không bị in lại', async () => {
      const url = await newLink('pay-1');
      for (const res of [await card(url, '4111111111111111'), await otp(url, '4111111111111111')]) {
        const html = await res.text();
        expect(html).toContain('Chỉ dùng tài khoản thử');
        expect(html).not.toContain('4111111111111111');
      }
      expect(tx('pay-1').status).toBe('PENDING');
    });

    it('trả xong nhưng mất kết nối: tiền vẫn được ghi, trình duyệt không quay về web', async () => {
      const res = await otp(await newLink('pay-1'), CARD.offline);
      expect(res.headers.get('location')).toBeNull();
      expect(tx('pay-1').status).toBe('SUCCESS');
    });

    it('giao dịch đã kết thúc thì link cũ không trả lại được nữa', async () => {
      const url = await newLink('pay-1');
      await post('pay', { link: linkOf(url), action: 'cancel' });
      expect(await page(url)).toContain('đã kết thúc');
      expect((await otp(url, CARD.ok)).headers.get('location')).toBeNull();
      expect(tx('pay-1').status).toBe('FAILED');
    });

    it('nội dung có thẻ HTML thì hiện thành chữ, không chạy', async () => {
      const html = await page(await newLink('pay-1', { orderInfo: '"><script>alert(1)</script>' }));
      expect(html).not.toContain('<script>alert(1)</script>');
      expect(html).toContain('&lt;script&gt;');
    });
  });

  describe('hoàn tiền', () => {
    beforeEach(async () => {
      await start('true');
      await otp(await newLink('pay-1'), CARD.ok);
    });
    const refund = (amount: number, over: Record<string, any> = {}) =>
      requestVnPayRefund(
        { apiUrl: `${base}/vnpay-mock/transaction`, tmnCode: 'MOCKSHOP', secretKey: ENV.VNP_HASH_SECRET, timeoutMs: 300, ...over.config },
        {
          txnRef: 'pay-1', amount, sourceAmount: 300000, transactionNo: tx('pay-1').provider_transaction_id,
          transactionDate: tx('pay-1').provider_request_date, createdBy: 'mgr', ipAddr: '127.0.0.1', orderInfo: 'Refund_1', ...over.input,
        },
      );
    const choose = (outcome: string) => post('', { outcome });

    it('mặc định thành công; tổng đã hoàn không vượt số đã thu', async () => {
      const first = await refund(100000);
      const second = await refund(200000);
      expect([first.outcome, second.outcome]).toEqual(['SUCCESS', 'SUCCESS']);
      expect(first.transactionNo).not.toBe(second.transactionNo);
      expect((await refund(1000)).outcome).toBe('REJECTED');
    });

    it.each([
      ['processing', 'PROCESSING'],
      ['rejected', 'REJECTED'],
      ['silent', 'UNKNOWN'],
      ['bad-signature', 'UNKNOWN'],
    ])('chọn %s ở trang cài đặt -> %s', async (outcome, expected) => {
      expect(await page(`${base}/vnpay-mock`)).toContain(`value="${outcome}"`);
      await choose(outcome);
      expect((await refund(100000)).outcome).toBe(expected);
    });

    it('đang xử lý thì lệnh sau vẫn là đang xử lý, bị từ chối thì chưa mất tiền nên hoàn lại được', async () => {
      await choose('rejected');
      await refund(300000);
      await choose('success');
      expect((await refund(300000)).outcome).toBe('SUCCESS');
    });

    it('sai khóa, sai ngày tạo link gốc hoặc giao dịch lạ: không hoàn', async () => {
      expect((await refund(1000, { config: { secretKey: 'khac' } })).outcome).toBe('UNKNOWN');
      expect((await refund(1000, { input: { transactionDate: '20200101000000' } })).outcome).toBe('REJECTED');
      expect((await refund(1000, { input: { txnRef: 'la' } })).outcome).toBe('REJECTED');
      expect((await refund(300000)).outcome).toBe('SUCCESS');
    });

    it('khởi động lại backend vẫn hoàn được giao dịch cũ', async () => {
      await app.close();
      await start('true');
      expect((await refund(300000)).outcome).toBe('SUCCESS');
    });

    it('cả vòng: đơn đã hủy mà tiền mới tới, quản lý bấm hoàn, khoản hoàn thành SUCCESS', async () => {
      db.rental_agreements[0].status = 'CANCELLED';
      const back = await otp(await newLink('pay-2'), CARD.ok);
      expect(await webConfirms(back)).toMatchObject({ success: true, refund_required: true });
      const waiting = db.payment_transactions.find((r) => r.transaction_type === 'REFUND');
      expect(waiting).toMatchObject({ amount: 300000, payment_method: 'VNPAY', status: 'PENDING', refund_source_transaction_id: 'pay-2' });

      const press = () => fetch(`${base}/payments/${waiting.transaction_id}/refund-vnpay`, { method: 'POST' });
      expect((await press()).status).toBe(200);
      expect((await press()).status).toBe(409);
      expect(waiting).toMatchObject({ status: 'SUCCESS', provider_transaction_id: expect.stringMatching(/^RF-\d+$/) });
    });
  });
});
