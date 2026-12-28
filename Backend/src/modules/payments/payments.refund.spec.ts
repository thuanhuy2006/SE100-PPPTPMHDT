import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common';
import { ROLES_KEY } from '../../core/auth/decorators/roles.decorator';
import { ConfirmRefundDto } from './dto/confirm-refund.dto';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { requestVnPayRefund } from './vnpay-refund.client';

jest.mock('./vnpay-refund.client');
const callVnPay = requestVnPayRefund as jest.Mock;

const MANAGER = { role: 'MANAGER', type: 'STAFF', branch_id: 'b-1', profile: { id: 'mgr-1' } };
const OTHER_MANAGER = { role: 'MANAGER', branch_id: 'b-2', profile: { id: 'mgr-2' } };

describe('[NV-03] Hoàn tiền: qua VNPAY và tại quầy', () => {
  let rows: any[];
  let audits: any[];
  let env: Record<string, string>;
  let service: PaymentsService;
  const refund = () => rows.find((r) => r.transaction_id === 'ref-1');

  beforeEach(() => {
    audits = [];
    rows = [
      {
        transaction_id: 'pay-1', agreement_id: 'agr-1', branch_id: 'b-1', transaction_type: 'DEPOSIT', payment_method: 'VNPAY',
        amount: '300000.00', status: 'SUCCESS', provider_transaction_id: '14000', provider_request_date: '20261227090000',
      },
      {
        transaction_id: 'ref-1', agreement_id: 'agr-1', branch_id: 'b-1', transaction_type: 'REFUND', payment_method: 'VNPAY',
        amount: '200000.00', status: 'PENDING', refund_source_transaction_id: 'pay-1', refund_requested_at: null,
        provider_message: null, provider_transaction_id: null, reason: 'REFUND_REQUIRED: Hủy đơn',
      },
    ];
    env = { VNP_TMN_CODE: 'TESTCODE', VNP_HASH_SECRET: 'TEST_SECRET', VNP_API_URL: 'http://vnpay.test/transaction' };
    callVnPay.mockReset().mockResolvedValue({ outcome: 'SUCCESS', transactionNo: '14999', message: 'VNPAY đã nhận lệnh hoàn' });

    const client = {
      from: () => {
        let found = rows;
        const chain: any = {
          select: () => chain,
          eq: (col: string, val: any) => ((found = found.filter((r) => r[col] === val)), chain),
          single: async () =>
            found[0] ? { data: { ...found[0] }, error: null } : { data: null, error: { message: 'not found' } },
          then: (ok: any, fail: any) => Promise.resolve({ data: found.map((r) => ({ ...r })), error: null }).then(ok, fail),
        };
        return chain;
      },
      // Áp kế hoạch ghi như fn_apply_write_plan: điều kiện không khớp thì không ghi gì
      rpc: async (_fn: string, { p_ops }: any) => {
        for (const op of p_ops) {
          if (op.table === 'audit_logs') {
            audits.push(op.values);
            continue;
          }
          const hit = rows.filter((r) => Object.entries(op.match).every(([k, v]) => r[k] === v));
          if (hit.length < (op.min_rows || 0)) {
            return { data: null, error: { message: `WRITE_PLAN_GUARD: ${op.label} matched 0 row(s)` } };
          }
          const dup = op.values.provider_transaction_id;
          if (dup && rows.some((r) => !hit.includes(r) && r.provider_transaction_id === dup)) {
            return { data: null, error: { message: 'duplicate key value violates unique constraint' } };
          }
          hit.forEach((r) => Object.assign(r, op.values));
        }
        return { data: p_ops.map(() => ({ rows: 1 })), error: null };
      },
    };
    service = new PaymentsService({ getClient: () => client } as any, {} as any, {} as any, { get: (k: string) => env[k] } as any);
  });

  const send = (user: any = MANAGER) => service.refundViaVnPay('ref-1', 'mgr-1', user, '::ffff:10.0.0.5');

  describe('POST /payments/:id/refund-vnpay', () => {
    it('gửi đúng khoản gốc sang VNPAY, thành công thì ghi SUCCESS với mã RF-', async () => {
      const res = await send();
      expect(callVnPay).toHaveBeenCalledWith(
        { apiUrl: 'http://vnpay.test/transaction', tmnCode: 'TESTCODE', secretKey: 'TEST_SECRET' },
        expect.objectContaining({
          txnRef: 'pay-1', amount: 200000, sourceAmount: 300000, transactionNo: '14000',
          transactionDate: '20261227090000', createdBy: 'mgr-1', ipAddr: '10.0.0.5',
        }),
      );
      expect(refund()).toMatchObject({ status: 'SUCCESS', payment_method: 'VNPAY', provider_transaction_id: 'RF-14999', created_by: 'mgr-1' });
      expect(res).toMatchObject({ transaction_id: 'ref-1', status: 'SUCCESS', provider_transaction_id: 'RF-14999' });
    });

    it('bấm hai lần cùng lúc: lần sau 409, chỉ một lệnh tới VNPAY (nghiệm thu 12)', async () => {
      const results = await Promise.allSettled([send(), send()]);
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect((results.find((r) => r.status === 'rejected') as any).reason).toBeInstanceOf(ConflictException);
      expect(callVnPay).toHaveBeenCalledTimes(1);
      await expect(send()).rejects.toBeInstanceOf(ConflictException);
      expect(callVnPay).toHaveBeenCalledTimes(1);
    });

    it('VNPAY từ chối: giữ PENDING, lưu lý do, bấm lại được', async () => {
      callVnPay.mockResolvedValueOnce({ outcome: 'REJECTED', message: 'VNPAY từ chối (mã 91): Không tìm thấy giao dịch' });
      const res = await send();
      expect(res).toMatchObject({ status: 'PENDING', refund_requested_at: null });
      expect(refund()).toMatchObject({ status: 'PENDING', refund_requested_at: null, provider_message: expect.stringContaining('Không tìm thấy') });
      await send();
      expect(refund().status).toBe('SUCCESS');
    });

    it.each(['PROCESSING', 'UNKNOWN'])('%s: giữ PENDING và không cho bấm lại', async (outcome) => {
      callVnPay.mockResolvedValue({ outcome, message: 'Chưa biết' });
      const res = await send();
      expect(res).toMatchObject({ status: 'PENDING', refund_requested_at: expect.any(String), provider_message: expect.any(String) });
      await expect(send()).rejects.toBeInstanceOf(ConflictException);
      expect(callVnPay).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['SUCCESS', 'SUCCESS'],
      ['REJECTED', 'PENDING'],
      ['UNKNOWN', 'PENDING'],
    ])('[NV-06] kết quả %s: ghi một dòng nhật ký kèm lời đáp của VNPAY', async (outcome, status) => {
      callVnPay.mockResolvedValue({ outcome, transactionNo: '14999', message: 'Lời đáp của VNPAY' });
      await send();
      expect(audits).toEqual([
        expect.objectContaining({
          actor_id: 'mgr-1',
          action: 'REFUND_PAYMENT',
          entity_type: 'PAYMENT_TRANSACTION',
          entity_id: 'ref-1',
          branch_id: 'b-1',
          before_data: { status: 'PENDING' },
          after_data: { status, payment_method: 'VNPAY', amount: 200000, agreement_id: 'agr-1', provider_message: 'Lời đáp của VNPAY' },
        }),
      ]);
    });

    it('chỉ nhận khoản REFUND + VNPAY + PENDING', async () => {
      for (const [over, error] of [
        [{ transaction_type: 'DEPOSIT' }, BadRequestException],
        [{ payment_method: 'CASH' }, BadRequestException],
        [{ status: 'FAILED' }, BadRequestException],
        [{ status: 'SUCCESS' }, ConflictException],
      ] as const) {
        const before = { ...refund() };
        Object.assign(refund(), over);
        await expect(send()).rejects.toBeInstanceOf(error);
        Object.assign(refund(), before);
      }
      expect(callVnPay).not.toHaveBeenCalled();
    });

    it('quản lý chi nhánh khác: 403; STAFF không có quyền', async () => {
      await expect(send(OTHER_MANAGER)).rejects.toBeInstanceOf(ForbiddenException);
      expect(callVnPay).not.toHaveBeenCalled();
      expect(Reflect.getMetadata(ROLES_KEY, PaymentsController.prototype.refundViaVnPay)).toEqual(['ADMIN', 'MANAGER']);
    });

    it('thiếu ngày tạo link gốc (400) hoặc thiếu khóa VNPAY (503): không đánh dấu đã gửi', async () => {
      rows[0].provider_request_date = null;
      await expect(send()).rejects.toBeInstanceOf(BadRequestException);
      rows[0].provider_request_date = '20261227090000';
      delete env.VNP_HASH_SECRET;
      await expect(send()).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(refund().refund_requested_at).toBeNull();
      expect(callVnPay).not.toHaveBeenCalled();
    });

    it('VNPAY đã hoàn mà ghi kết quả lỗi: báo lỗi và vẫn khóa nút, không hoàn lần hai', async () => {
      rows.push({ transaction_id: 'x', provider_transaction_id: 'RF-14999' });
      await expect(send()).rejects.toBeInstanceOf(BadRequestException);
      await expect(send()).rejects.toBeInstanceOf(ConflictException);
      expect(callVnPay).toHaveBeenCalledTimes(1);
    });
  });

  describe('POST /payments/:id/confirm-refund', () => {
    const confirm = (dto: ConfirmRefundDto) => service.confirmRefund('ref-1', dto, 'mgr-1', MANAGER);

    it('hoàn tiền mặt tại quầy không cần mã', async () => {
      refund().payment_method = 'CASH';
      expect(await confirm({})).toMatchObject({ status: 'SUCCESS', payment_method: 'CASH' });
      expect(refund()).toMatchObject({ status: 'SUCCESS', provider_transaction_id: null });
    });

    it('chuyển khoản hoặc xác nhận tay khoản VNPAY thì bắt buộc có mã', async () => {
      await expect(confirm({})).rejects.toBeInstanceOf(BadRequestException);
      await expect(confirm({ payment_method: 'BANK_TRANSFER', provider_transaction_id: ' ' })).rejects.toBeInstanceOf(BadRequestException);
      expect(refund().status).toBe('PENDING');
      // Mã trên trang VNPAY được thêm RF- để không trùng mã của lần thu gốc
      await confirm({ provider_transaction_id: '14000' });
      expect(refund()).toMatchObject({ status: 'SUCCESS', payment_method: 'VNPAY', provider_transaction_id: 'RF-14000' });
    });

    it('khoản VNPAY bị từ chối chuyển sang hoàn tại quầy', async () => {
      callVnPay.mockResolvedValueOnce({ outcome: 'REJECTED', message: 'Từ chối' });
      await send();
      await confirm({ payment_method: 'BANK_TRANSFER', provider_transaction_id: 'FT-1' });
      expect(refund()).toMatchObject({ status: 'SUCCESS', payment_method: 'BANK_TRANSFER', provider_transaction_id: 'FT-1' });
    });

    it('đang chờ VNPAY trả lời thì chưa cho xác nhận tay, để khách không nhận tiền hai lần', async () => {
      let answer: (v: any) => void = () => undefined;
      callVnPay.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      const sending = send();
      await new Promise((resolve) => setImmediate(resolve));
      await expect(confirm({ payment_method: 'CASH' })).rejects.toBeInstanceOf(ConflictException);
      answer({ outcome: 'UNKNOWN', message: 'Không nhận được trả lời của VNPAY' });
      await sending;
      // Đã biết là chưa rõ kết quả: quản lý kiểm tra trên trang VNPAY rồi tự xác nhận
      await confirm({ provider_transaction_id: '15000' });
      expect(refund()).toMatchObject({ status: 'SUCCESS', provider_transaction_id: 'RF-15000' });
    });

    it('lệnh hoàn VNPAY vừa được gửi sau lúc đọc: xác nhận tay bị chặn khi ghi', async () => {
      const stale = { ...refund() };
      refund().refund_requested_at = '2026-12-28T00:00:00Z';
      jest.spyOn(service, 'findOne').mockResolvedValueOnce(stale);
      await expect(confirm({ payment_method: 'CASH' })).rejects.toBeInstanceOf(ConflictException);
      expect(refund().status).toBe('PENDING');
    });

    describe('VNPAY chưa rõ kết quả mà muốn trả tại quầy', () => {
      beforeEach(async () => {
        callVnPay.mockResolvedValue({ outcome: 'UNKNOWN', message: 'Không nhận được trả lời của VNPAY' });
        await send();
        audits = [];
      });

      it.each([
        ['tiền mặt', { payment_method: 'CASH' as const }],
        ['chuyển khoản', { payment_method: 'BANK_TRANSFER' as const, provider_transaction_id: 'FT-9' }],
      ])('trả %s mà không xác nhận đã kiểm tra với VNPAY: 400, không ghi gì', async (_name, dto) => {
        await expect(confirm(dto)).rejects.toThrow('đã kiểm tra trên trang của VNPAY');
        await expect(confirm({ ...dto, vnpay_checked: false })).rejects.toBeInstanceOf(BadRequestException);
        expect(refund().status).toBe('PENDING');
        expect(audits).toHaveLength(0);
      });

      it('có xác nhận: ghi được, và nhật ký lưu lời xác nhận đó', async () => {
        await confirm({ payment_method: 'CASH', vnpay_checked: true });
        expect(refund()).toMatchObject({ status: 'SUCCESS', payment_method: 'CASH' });
        expect(audits).toEqual([
          expect.objectContaining({
            action: 'REFUND_PAYMENT',
            entity_id: 'ref-1',
            before_data: { status: 'PENDING', provider_message: 'Không nhận được trả lời của VNPAY' },
            after_data: expect.objectContaining({ status: 'SUCCESS', payment_method: 'CASH', amount: 200000, vnpay_checked: true }),
          }),
        ]);
      });
    });

    it('DTO chỉ nhận CASH hoặc BANK_TRANSFER', async () => {
      const parse = (body: any) =>
        new ValidationPipe({ whitelist: true, transform: true }).transform(body, { type: 'body', metatype: ConfirmRefundDto });
      await expect(parse({ payment_method: 'VNPAY' })).rejects.toBeInstanceOf(BadRequestException);
      await expect(parse({ payment_method: 'CASH' })).resolves.toMatchObject({ payment_method: 'CASH' });
      await expect(parse({ vnpay_checked: 'true' })).rejects.toBeInstanceOf(BadRequestException);
      await expect(parse({ vnpay_checked: true })).resolves.toMatchObject({ vnpay_checked: true });
    });
  });
});
