import { TrafficFineService, MockTrafficFineAdapter } from './traffic-fine.service';
import { TrafficViolation } from '@shared/types';

/**
 * Supabase giả lập trong bộ nhớ: vehicles, rental_agreement_items, receivable_debts, customers.
 * Đủ để kiểm tra đối chiếu thời gian thuê, khóa khách & chống tạo nợ trùng khi quét lại.
 */
const buildDb = () => {
  const db = {
    vehicles: [
      { vehicle_id: 'veh-1', license_plate: '59A1-11111', status: 'AVAILABLE' },
      { vehicle_id: 'veh-2', license_plate: '59A1-22222', status: 'AVAILABLE' },
    ],
    rental_agreement_items: [
      {
        item_id: 'item-1',
        agreement_id: 'agr-1',
        vehicle_id: 'veh-1',
        actual_pickup_at: '2026-12-01T01:00:00+00:00',
        actual_return_at: '2026-12-03T10:00:00+00:00',
        agreement: { customer_id: 'cust-1' },
      },
    ],
    receivable_debts: [] as any[],
    customers: [{ customer_id: 'cust-1', is_restricted: false }],
  };

  const client = {
    from: (table: keyof typeof db) => {
      const filters: ((row: any) => boolean)[] = [];
      let head = false;
      let updatePayload: any = null;
      const chain: any = {
        select: (_c?: string, o?: any) => {
          head = !!o?.head;
          return chain;
        },
        eq: (col: string, val: any) => {
          filters.push((r) =>
            col.endsWith('_at') ? new Date(r[col]).getTime() === new Date(val).getTime() : r[col] === val,
          );
          return chain;
        },
        neq: (col: string, val: any) => {
          filters.push((r) => r[col] !== val);
          return chain;
        },
        lte: (col: string, val: any) => {
          filters.push((r) => r[col] && new Date(r[col]).getTime() <= new Date(val).getTime());
          return chain;
        },
        insert: (row: any) => {
          (db[table] as any[]).push({ debt_id: `d-${db.receivable_debts.length + 1}`, ...row });
          return Promise.resolve({ error: null });
        },
        update: (payload: any) => {
          updatePayload = payload;
          return chain;
        },
        then: (ok: any, fail: any) => {
          const rows = (db[table] as any[]).filter((r) => filters.every((f) => f(r)));
          if (updatePayload) {
            rows.forEach((r) => Object.assign(r, updatePayload));
            return Promise.resolve({ data: rows, error: null }).then(ok, fail);
          }
          return Promise.resolve(head ? { count: rows.length, error: null } : { data: rows, error: null }).then(
            ok,
            fail,
          );
        },
      };
      return chain;
    },
  };
  return { db, client };
};

describe('TrafficFineService – BE2-06 & BE2-10 (Phạt nguội tự động)', () => {
  const violations: TrafficViolation[] = [
    {
      violation_code: 'CSGT-001',
      license_plate: '59A1-11111',
      violated_at: '2026-12-02T08:30:00Z', // trong thời gian thuê của cust-1
      fine_amount: 1000000,
      location: 'Q.1',
      evidence_url: 'https://csgt.vn/evidence/001.jpg',
    },
    {
      violation_code: 'CSGT-002',
      license_plate: '59A1-11111',
      violated_at: '2026-12-05T08:30:00Z', // sau khi trả xe -> không sinh nợ khách
      fine_amount: 500000,
    },
  ];

  const makeService = (withMockProvider = true) => {
    const { db, client } = buildDb();
    const service = new TrafficFineService(
      { getClient: () => client } as any,
      { get: () => undefined } as any,
    );
    if (withMockProvider) {
      service.setProvider(new MockTrafficFineAdapter(violations));
    }
    return { service, db };
  };

  it('[BE2-10] Thiếu TRAFFIC_FINE_API_URL: bỏ qua quét, báo chưa cấu hình và không sinh công nợ giả', async () => {
    const { service, db } = makeService(false);

    const result = await service.scanAndSyncTrafficFines();

    expect(result.scannedVehicles).toBe(0);
    expect(result.violationsFound).toBe(0);
    expect(result.debtsCreated).toBe(0);
    expect(result.configured).toBe(false);
    expect(result.message).toMatch(/chưa cấu hình/i);
    expect(db.receivable_debts).toHaveLength(0);
    expect(db.customers[0].is_restricted).toBe(false);
  });

  it('Khớp đúng khách đã thuê xe tại thời điểm vi phạm, sinh nợ TRAFFIC_FINE và khóa khách (BE2-16)', async () => {
    const { service, db } = makeService();

    const result = await service.scanAndSyncTrafficFines();

    expect(result).toEqual({ scannedVehicles: 2, violationsFound: 2, debtsCreated: 1 });
    expect(db.receivable_debts).toHaveLength(1);
    expect(db.receivable_debts[0]).toMatchObject({
      customer_id: 'cust-1',
      agreement_id: 'agr-1',
      debt_type: 'TRAFFIC_FINE',
      amount: 1000000,
      provider_violation_id: 'CSGT-001',
      evidence_url: 'https://csgt.vn/evidence/001.jpg',
      status: 'UNPAID',
    });
    expect(db.customers[0].is_restricted).toBe(true);
  });

  it('quét phạt nguội ghi source RULE', async () => {
    const { service, db } = makeService();
    await service.scanAndSyncTrafficFines();
    expect(db.receivable_debts[0].source).toBe('RULE');
  });

  it('Hạn thanh toán = hôm nay + 7 ngày', async () => {
    const { service, db } = makeService();
    await service.scanAndSyncTrafficFines();

    const expected = new Date();
    expected.setDate(expected.getDate() + 7);
    expect(db.receivable_debts[0].due_date).toBe(expected.toISOString().slice(0, 10));
  });

  it('Quét lại lần 2 cùng vi phạm không tạo công nợ trùng', async () => {
    const { service, db } = makeService();

    await service.scanAndSyncTrafficFines();
    const second = await service.scanAndSyncTrafficFines();

    expect(second.debtsCreated).toBe(0);
    expect(db.receivable_debts).toHaveLength(1);
  });

  it('Chống trùng theo hợp đồng + thời điểm khi nguồn đổi mã vi phạm', async () => {
    const { service, db } = makeService();
    await service.scanAndSyncTrafficFines();

    service.setProvider(new MockTrafficFineAdapter([{ ...violations[0], violation_code: 'CSGT-001-RENAMED' }]));
    const again = await service.scanAndSyncTrafficFines();

    expect(again.debtsCreated).toBe(0);
    expect(db.receivable_debts).toHaveLength(1);
  });

  it('Chỉ quét 1 biển số khi truyền license_plate', async () => {
    const { service } = makeService();
    const result = await service.scanAndSyncTrafficFines('59A1-22222');

    expect(result.scannedVehicles).toBe(1);
    expect(result.debtsCreated).toBe(0);
  });
  it('[BE1-24] Phạt nguội của xe cũ sau khi đổi xe giữa chuyến vẫn tìm ra khách qua lịch sử đổi xe', async () => {
    const { db, client } = buildDb();
    // cust-1 nhận veh-2 lúc 01/12 01:00, đổi sang veh-1 lúc 02/12 00:00; hạng mục giờ trỏ veh-1
    db.rental_agreement_items[0] = {
      ...db.rental_agreement_items[0],
      vehicle_id: 'veh-1',
    };
    (db as any).rental_item_vehicle_history = [
      {
        item_id: 'item-1',
        agreement_id: 'agr-1',
        vehicle_id: 'veh-2',
        started_at: '2026-12-01T01:00:00+00:00',
        ended_at: '2026-12-02T00:00:00+00:00',
        agreement: { customer_id: 'cust-1' },
      },
    ];
    const service = new TrafficFineService({ getClient: () => client } as any, { get: () => undefined } as any);
    service.setProvider(
      new MockTrafficFineAdapter([
        // veh-2 vi phạm lúc khách còn giữ xe -> nợ của cust-1
        { violation_code: 'CSGT-H1', license_plate: '59A1-22222', violated_at: '2026-12-01T12:00:00Z', fine_amount: 300000 },
        // veh-1 vi phạm trước khi được đổi cho khách -> không phải nợ của cust-1
        { violation_code: 'CSGT-H2', license_plate: '59A1-11111', violated_at: '2026-12-01T12:00:00Z', fine_amount: 400000 },
      ]),
    );

    const result = await service.scanAndSyncTrafficFines();
    expect(result.debtsCreated).toBe(1);
    expect(db.receivable_debts[0]).toMatchObject({
      customer_id: 'cust-1',
      agreement_id: 'agr-1',
      provider_violation_id: 'CSGT-H1',
      amount: 300000,
    });
  });
});
