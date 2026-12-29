import { firstValueFrom, take, toArray } from 'rxjs';
import { publishChange } from '../../core/realtime/realtime-hub';
import { NotificationsService } from './notifications.service';

const T = (minute: number) => `2026-12-29T03:${String(minute).padStart(2, '0')}:00+00:00`;
const agreement = (pickup: string, ret: string, extra = {}) => ({
  agreement_id: 'ag-1',
  status: 'CONFIRMED',
  pickup_branch_id: pickup,
  return_branch_id: ret,
  customer: { full_name: 'Khách Một' },
  ...extra,
});

const ROWS: Record<string, any[]> = {
  rental_agreements: [
    {
      ...agreement('br-1', 'br-1'),
      created_at: T(1),
      rental_channel: 'ONLINE',
      total_rental_amount: 500000,
      pickup_branch: { branch_name: 'Trạm 1' },
    },
    { ...agreement('br-2', 'br-2'), agreement_id: 'ag-2', created_at: T(9), total_rental_amount: 1 },
  ],
  payment_transactions: [
    // Cọc của đơn đang chờ giao: vừa là giao dịch, vừa là việc của thẻ Bàn giao
    { transaction_id: 'tx-1', transaction_type: 'DEPOSIT', amount: 150000, branch_id: 'br-1', updated_at: T(2), agreement: agreement('br-1', 'br-1') },
    // Đơn đã giao xe rồi thì không còn chờ bàn giao
    { transaction_id: 'tx-2', transaction_type: 'DEPOSIT', amount: 1, branch_id: 'br-1', updated_at: T(3), agreement: agreement('br-1', 'br-1', { agreement_id: 'ag-3', status: 'CHECKED_OUT' }) },
  ],
  rental_agreement_items: [
    // Hai xe của một đơn chỉ tính một mục
    { actual_pickup_at: T(4), agreement: agreement('br-1', 'br-2') },
    { actual_pickup_at: T(5), agreement: agreement('br-1', 'br-2') },
  ],
  incident_reports: [{ incident_id: 'inc-1', created_at: T(6), agreement: agreement('br-2', 'br-2') }],
  transfer_orders: [{ transfer_order_id: 'tr-1', created_at: T(6), from_branch_id: 'br-2', to_branch_id: 'br-1' }],
  customers: [
    { customer_id: 'cus-1', full_name: 'Chưa nộp giấy tờ', kyc_status: 'PENDING', created_at: T(7), updated_at: T(8) },
    { customer_id: 'cus-2', full_name: 'Vừa nộp', kyc_status: 'PRE_VERIFIED', created_at: '2026-01-01T00:00:00+00:00', updated_at: T(8) },
    { customer_id: 'cus-3', full_name: 'Khách cũ', kyc_status: 'PENDING', created_at: '2026-01-01T00:00:00+00:00', updated_at: T(8) },
  ],
  receivable_debts: [
    { debt_id: 'debt-1', amount: 200000, created_at: T(9), branch_id: null, customer: { full_name: 'Khách Một' }, agreement: agreement('br-1', 'br-1') },
    { debt_id: 'debt-2', amount: 1, created_at: T(9), branch_id: null, customer: null, agreement: null },
  ],
};

function makeService() {
  const client = {
    from: (table: string) => {
      const chain: any = {};
      for (const method of ['select', 'eq', 'neq', 'gte', 'order', 'limit']) chain[method] = () => chain;
      chain.then = (ok: any, fail: any) => Promise.resolve({ data: ROWS[table], error: null }).then(ok, fail);
      return chain;
    },
  };
  return new NotificationsService({ getClient: () => client } as any);
}

describe('NotificationsService', () => {
  const now = new Date('2026-12-29T04:00:00Z');
  const keysOf = (items: any[]) => items.map((i) => `${i.kind}:${i.entity_id}`).sort();

  it('nhân viên chỉ thấy mục mới của chi nhánh mình', async () => {
    const items = await makeService().findRecent({ role: 'STAFF', branch_id: 'br-1' }, now);
    expect(keysOf(items)).toEqual(
      [
        'BOOKING_CREATED:ag-1',
        'CUSTOMER_REGISTERED:cus-1',
        'DEBT_CREATED:debt-1',
        'DEPOSIT_PAID:ag-1',
        'KYC_SUBMITTED:cus-2',
        'PAYMENT_SUCCEEDED:tx-1',
        'PAYMENT_SUCCEEDED:tx-2',
        'TRANSFER_CREATED:tr-1',
      ].sort(),
    );
  });

  it('xe vừa giao báo cho trạm trả, gộp theo đơn và lấy lần giao mới nhất', async () => {
    const items = await makeService().findRecent({ role: 'MANAGER', branch_id: 'br-2' }, now);
    expect(items.filter((i) => i.kind === 'VEHICLE_HANDED_OVER')).toEqual([
      expect.objectContaining({ entity_id: 'ag-1', occurred_at: '2026-12-29T03:05:00.000Z' }),
    ]);
    expect(keysOf(items)).not.toContain('BOOKING_CREATED:ag-1');
  });

  it('ADMIN thấy mọi chi nhánh, mới nhất đứng trước, đủ thông tin để hiện thông báo', async () => {
    const items = await makeService().findRecent({ role: 'ADMIN' }, now);
    expect(keysOf(items)).toEqual(expect.arrayContaining(['BOOKING_CREATED:ag-1', 'BOOKING_CREATED:ag-2', 'DEBT_CREATED:debt-2']));
    expect(items.map((i) => i.occurred_at)).toEqual(items.map((i) => i.occurred_at).sort().reverse());
    expect(items.find((i) => i.entity_id === 'ag-1' && i.kind === 'BOOKING_CREATED')).toMatchObject({
      customer_name: 'Khách Một',
      branch_name: 'Trạm 1',
      amount: 500000,
      rental_channel: 'ONLINE',
    });
  });

  it('luồng tín hiệu mở đầu bằng một tin rỗng rồi tới thay đổi của đúng khách', async () => {
    const stream = makeService().stream({ role: 'CUSTOMER', profile: { id: 'cus-1' } });
    const received = firstValueFrom(stream.pipe(take(2), toArray()));
    await publishChange({}, [{ table: 'customers', values: { customer_id: 'cus-2' } }]);
    await publishChange({}, [{ table: 'customers', values: { customer_id: 'cus-1' } }]);
    expect(await received).toEqual([{ data: { topics: [] } }, { data: { topics: ['customers'] } }]);
  });
});
