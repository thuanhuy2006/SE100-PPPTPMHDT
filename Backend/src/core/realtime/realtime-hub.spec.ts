import type { RealtimeTopic } from '@shared/types';
import { applyWritePlan } from '../supabase/write-plan';
import { publishChange, signalsFor } from './realtime-hub';

const ROWS: Record<string, any[]> = {
  rental_agreements: [
    { agreement_id: 'ag-1', customer_id: 'cus-1', pickup_branch_id: 'br-1', return_branch_id: 'br-2' },
  ],
  receivable_debts: [{ debt_id: 'debt-1', customer_id: 'cus-1', agreement_id: 'ag-1', branch_id: null }],
  payment_transactions: [{ transaction_id: 'tx-1', agreement_id: null, debt_id: 'debt-1', branch_id: 'br-1' }],
  incident_reports: [{ incident_id: 'inc-1', agreement_id: 'ag-1' }],
  vehicles: [{ vehicle_id: 'veh-1', current_branch_id: 'br-3' }],
  transfer_orders: [{ transfer_order_id: 'tr-1', from_branch_id: 'br-1', to_branch_id: 'br-3' }],
};

function makeClient() {
  return {
    rpc: jest.fn().mockResolvedValue({ data: [], error: null }),
    from: jest.fn((table: string) => ({
      select: () => ({
        in: async (column: string, ids: string[]) => ({
          data: ROWS[table].filter((row) => ids.includes(row[column])),
          error: null,
        }),
      }),
    })),
  };
}

const USERS = {
  admin: { role: 'ADMIN' },
  staffBranch1: { role: 'STAFF', branch_id: 'br-1' },
  managerBranch3: { role: 'MANAGER', branch_id: 'br-3' },
  owner: { role: 'CUSTOMER', profile: { id: 'cus-1' } },
  otherCustomer: { role: 'CUSTOMER', profile: { id: 'cus-2' } },
};

describe('realtime hub', () => {
  const received: Record<string, RealtimeTopic[][]> = {};
  let subscriptions: Array<{ unsubscribe: () => void }> = [];

  beforeEach(() => {
    subscriptions = Object.entries(USERS).map(([name, user]) => {
      received[name] = [];
      return signalsFor(user).subscribe((signal) => received[name].push([...signal.topics].sort()));
    });
  });

  afterEach(() => subscriptions.forEach((s) => s.unsubscribe()));

  it('đơn thuê đổi: ADMIN, chi nhánh của đơn và đúng khách nhận; chi nhánh và khách khác không nhận', async () => {
    await publishChange(makeClient(), [{ table: 'rental_agreements', match: { agreement_id: 'ag-1' } }]);

    expect(received.admin).toEqual([['rentals']]);
    expect(received.staffBranch1).toEqual([['rentals']]);
    expect(received.owner).toEqual([['rentals']]);
    expect(received.managerBranch3).toEqual([]);
    expect(received.otherCustomer).toEqual([]);
  });

  it('thu nợ: lần từ giao dịch ra công nợ để báo đúng khách', async () => {
    await publishChange(makeClient(), [{ table: 'payment_transactions', match: { transaction_id: 'tx-1' } }]);

    expect(received.owner).toEqual([['payments']]);
    expect(received.staffBranch1).toEqual([['payments']]);
    expect(received.otherCustomer).toEqual([]);
  });

  it('điều chuyển: chỉ trạm đi, trạm đến và ADMIN', async () => {
    await publishChange(makeClient(), [{ table: 'transfer_orders', match: { transfer_order_id: 'tr-1' } }]);

    expect(received.admin).toEqual([['transfers']]);
    expect(received.staffBranch1).toEqual([['transfers']]);
    expect(received.managerBranch3).toEqual([['transfers']]);
    expect(received.owner).toEqual([]);
  });

  it('hồ sơ khách không thuộc chi nhánh nào: mọi nhân viên nhận, nhưng chỉ đúng khách đó nhận', async () => {
    await publishChange(makeClient(), [{ table: 'customers', values: { customer_id: 'cus-1' } }]);

    expect(received.managerBranch3).toEqual([['customers']]);
    expect(received.owner).toEqual([['customers']]);
    expect(received.otherCustomer).toEqual([]);
  });

  it('nhân viên chi nhánh khác chỉ được báo phần hồ sơ khách, không biết có công nợ mới', async () => {
    await publishChange(makeClient(), [
      { table: 'receivable_debts', values: { customer_id: 'cus-1', agreement_id: 'ag-1' } },
      { table: 'customers', match: { customer_id: 'cus-1' } },
    ]);

    expect(received.managerBranch3).toEqual([['customers']]);
    expect(received.staffBranch1).toEqual([['customers', 'debts']]);
    expect(received.owner).toEqual([['customers', 'debts']]);
  });

  it('khách không được báo về biên bản sự cố', async () => {
    await publishChange(makeClient(), [{ table: 'incident_reports', match: { incident_id: 'inc-1' } }]);

    expect(received.staffBranch1).toEqual([['incidents']]);
    expect(received.owner).toEqual([]);
  });

  it('xe, GPS và phiếu bảo dưỡng: chỉ chi nhánh đang giữ xe và ADMIN', async () => {
    for (const table of ['vehicles', 'vehicle_gps', 'maintenance_records']) {
      await publishChange(makeClient(), [{ table, match: { vehicle_id: 'veh-1' } }]);
    }

    expect(received.managerBranch3).toEqual([['vehicles'], ['gps'], ['vehicles']]);
    expect(received.admin).toHaveLength(3);
    expect(received.staffBranch1).toEqual([]);
    expect(received.owner).toEqual([]);
  });

  it('danh mục dùng chung: mọi nhân viên nhận, khách không nhận', async () => {
    for (const table of ['branches', 'vehicle_models', 'promotions', 'surcharge_policies']) {
      await publishChange(makeClient(), [{ table }]);
    }

    const all = [['branches'], ['models'], ['promotions'], ['surcharges']];
    expect(received.admin).toEqual(all);
    expect(received.staffBranch1).toEqual(all);
    expect(received.owner).toEqual([]);
  });

  it('nhân sự, cấu hình và nhật ký thao tác: chỉ ADMIN, kể cả khi thuộc chi nhánh của nhân viên', async () => {
    await publishChange(makeClient(), [
      { table: 'staffs', values: { branch_id: 'br-1' } },
      { table: 'system_settings', match: { settings_id: 1 } },
      { table: 'audit_logs', values: { branch_id: 'br-1' } },
    ]);

    expect(received.admin).toEqual([['audit', 'settings', 'staffs']]);
    expect(received.staffBranch1).toEqual([]);
  });

  it('bảng không liên quan thì không phát', async () => {
    await publishChange(makeClient(), [{ table: 'rental_item_vehicle_history', values: { item_id: 'it-1' } }]);
    expect(received.admin).toEqual([]);
  });

  it('nhân viên chưa gán chi nhánh bị từ chối khi đăng ký nhận', () => {
    expect(() => signalsFor({ role: 'STAFF' })).toThrow();
  });

  it('không ai đang nghe thì không truy vấn thêm', async () => {
    subscriptions.forEach((s) => s.unsubscribe());
    const client = makeClient();
    await publishChange(client, [{ table: 'rental_agreements', match: { agreement_id: 'ag-1' } }]);
    expect(client.from).not.toHaveBeenCalled();
  });

  it('lỗi khi tra cứu người nhận không làm hỏng nghiệp vụ đã ghi xong', async () => {
    const client = { from: jest.fn(() => { throw new Error('mất kết nối'); }) };
    await expect(
      publishChange(client, [{ table: 'rental_agreements', match: { agreement_id: 'ag-1' } }]),
    ).resolves.toBeUndefined();
  });

  describe('qua applyWritePlan (gồm cả cron và callback VNPAY)', () => {
    const settle = () => new Promise((resolve) => setImmediate(resolve));

    it('ghi thành công thì phát', async () => {
      await applyWritePlan(makeClient(), [
        { op: 'update', table: 'rental_agreements', match: { agreement_id: 'ag-1' }, values: { status: 'CANCELLED' } },
      ]);
      await settle();
      expect(received.owner).toEqual([['rentals']]);
    });

    it('ghi thất bại thì không phát', async () => {
      const client = makeClient();
      client.rpc.mockResolvedValue({ data: null, error: { message: 'WRITE_PLAN_GUARD: x' } });
      await expect(
        applyWritePlan(client, [
          { op: 'update', table: 'rental_agreements', match: { agreement_id: 'ag-1' }, values: {} },
        ]),
      ).rejects.toThrow();
      await settle();
      expect(received.admin).toEqual([]);
    });
  });
});
