import { splitRefund } from './refund-plan';

const tx = (id: string, over: Record<string, any> = {}): any => ({
  transaction_id: id,
  transaction_type: 'RENTAL_PAYMENT',
  payment_method: 'VNPAY',
  amount: 300000,
  status: 'SUCCESS',
  created_at: '2026-12-01T00:00:00Z',
  ...over,
});
const vnpay = (amount: number, source: string) => ({
  amount,
  payment_method: 'VNPAY',
  refund_source_transaction_id: source,
});
const cash = (amount: number) => ({ amount, payment_method: 'CASH', refund_source_transaction_id: null });

describe('[NV-03] splitRefund: chia khoản hoàn theo nơi đã thu', () => {
  it('cọc 300.000 VNPAY + 700.000 tiền mặt, hoàn 800.000: 300.000 qua VNPAY, 500.000 tại quầy', () => {
    const paid = [
      tx('dep', { transaction_type: 'DEPOSIT' }),
      tx('cash', { payment_method: 'CASH', amount: 700000, created_at: '2026-12-02T00:00:00Z' }),
    ];
    expect(splitRefund(800000, paid)).toEqual([vnpay(300000, 'dep'), cash(500000)]);
  });

  it('hai khoản VNPAY: lấy khoản mới nhất trước, mỗi khoản gốc một dòng', () => {
    const paid = [
      tx('old', { created_at: '2026-12-01T00:00:00Z' }),
      tx('new', { created_at: '2026-12-03T00:00:00Z', amount: 700000 }),
    ];
    expect(splitRefund(800000, paid)).toEqual([vnpay(700000, 'new'), vnpay(100000, 'old')]);
    expect(splitRefund(200000, paid)).toEqual([vnpay(200000, 'new')]);
  });

  it('khoản gốc đã hoàn, đang chờ hoàn hoặc đã bị đảo: chỉ dùng phần còn lại', () => {
    const refund = (over: Record<string, any>) =>
      tx('r', { transaction_type: 'REFUND', refund_source_transaction_id: 'a', amount: 100000, ...over });
    expect(splitRefund(300000, [tx('a'), refund({ status: 'SUCCESS' })])).toEqual([vnpay(200000, 'a'), cash(100000)]);
    expect(splitRefund(300000, [tx('a'), refund({ status: 'PENDING' })])).toEqual([vnpay(200000, 'a'), cash(100000)]);
    expect(splitRefund(300000, [tx('a'), refund({ status: 'FAILED' })])).toEqual([vnpay(300000, 'a')]);
    const reversal = tx('v', { transaction_type: 'REVERSAL', related_transaction_id: 'a', amount: 300000 });
    expect(splitRefund(300000, [tx('a'), reversal])).toEqual([cash(300000)]);
  });

  it('khoản hoàn bị đảo thì khoản gốc được hoàn lại từ đầu; khoản hoàn cũ nối bằng related_transaction_id vẫn bị trừ', () => {
    const refund = tx('r', { transaction_type: 'REFUND', refund_source_transaction_id: 'a' });
    const undo = tx('v', { transaction_type: 'REVERSAL', related_transaction_id: 'r' });
    expect(splitRefund(300000, [tx('a'), refund, undo])).toEqual([vnpay(300000, 'a')]);
    const legacy = tx('l', { transaction_type: 'REFUND', payment_method: 'BANK_TRANSFER', related_transaction_id: 'a' });
    expect(splitRefund(300000, [tx('a'), legacy])).toEqual([cash(300000)]);
  });

  it('bỏ qua khoản VNPAY chưa thành công và số tiền trả về dạng chuỗi của Postgres vẫn đúng', () => {
    const paid = [tx('p', { status: 'PENDING' }), tx('f', { status: 'FAILED' }), tx('ok', { amount: '300000.00' })];
    expect(splitRefund(300000, paid)).toEqual([vnpay(300000, 'ok')]);
    expect(splitRefund(0, paid)).toEqual([]);
    expect(splitRefund(50000, [])).toEqual([cash(50000)]);
  });
});
