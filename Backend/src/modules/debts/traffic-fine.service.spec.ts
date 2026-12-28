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

const settingsWith = (over: object = {}): any => ({
  get: async () => ({ debt_due_days: 7, traffic_fine_processing_fee: 0, ...over }),
});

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

  const makeService = (withMockProvider = true, settings: object = {}) => {
    const { db, client } = buildDb();
    const service = new TrafficFineService(
      { getClient: () => client } as any,
      { get: () => undefined } as any,
      settingsWith(settings),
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

  it('[NV-06] hạn thanh toán là hôm nay cộng số ngày trong cấu hình, theo ngày Việt Nam', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-28T18:00:00Z') }); // 01:00 ngày 29 giờ Việt Nam
    try {
      const { service, db } = makeService(true, { debt_due_days: 10 });
      await service.scanAndSyncTrafficFines();
      expect(db.receivable_debts[0].due_date).toBe('2027-01-08');
    } finally {
      jest.useRealTimers();
    }
  });

  it('[NV-06] nợ gồm tiền phạt và phí xử lý, mô tả ghi rõ hai phần', async () => {
    const { service, db } = makeService(true, { traffic_fine_processing_fee: 50000 });
    await service.scanAndSyncTrafficFines();
    expect(db.receivable_debts[0].amount).toBe(1050000);
    expect(db.receivable_debts[0].description).toBe(
      'Phạt nguội 59A1-11111 lúc 2026-12-02T08:30:00.000Z tại Q.1. Tiền phạt 1.000.000 đ, phí xử lý 50.000 đ',
    );
  });

  it('[NV-06] nguồn không trả số tiền phạt: không tạo nợ, báo để nhân viên nhập tay', async () => {
    const { service, db } = makeService(true, { traffic_fine_processing_fee: 50000 });
    service.setProvider(new MockTrafficFineAdapter([{ ...violations[0], fine_amount: 0 }, violations[1]]));

    const result = await service.scanAndSyncTrafficFines();

    expect(result).toMatchObject({ violationsFound: 2, debtsCreated: 0, missingAmount: 1 });
    // Đủ thông tin để nhân viên nhập tay: xe, giờ vi phạm (giờ Việt Nam), hợp đồng, mã vi phạm
    expect(result.message).toContain('59A1-11111 lúc 15:30 02/12/2026, hợp đồng #AGR-1, mã CSGT-001');
    expect(db.receivable_debts).toHaveLength(0);
    expect(db.customers[0].is_restricted).toBe(false);
  });

  it('[NV-06] đã nhập tay theo mã vi phạm: không nhắc lại, nguồn trả số tiền sau cũng không ghi nợ lần hai', async () => {
    const { service, db } = makeService();
    db.receivable_debts.push({
      debt_id: 'd-tay',
      agreement_id: 'agr-1',
      debt_type: 'TRAFFIC_FINE',
      provider_violation_id: 'CSGT-001',
      source: 'ENTERED',
      status: 'PAID',
    });

    service.setProvider(new MockTrafficFineAdapter([{ ...violations[0], fine_amount: 0 }]));
    expect((await service.scanAndSyncTrafficFines()).missingAmount).toBeUndefined();

    service.setProvider(new MockTrafficFineAdapter([violations[0]]));
    expect((await service.scanAndSyncTrafficFines()).debtsCreated).toBe(0);
    expect(db.receivable_debts).toHaveLength(1);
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

  describe('đã nhập tay không kèm mã vi phạm', () => {
    const manual = (over: object = {}) => ({
      debt_id: 'd-tay',
      agreement_id: 'agr-1',
      item_id: 'item-1',
      debt_type: 'TRAFFIC_FINE',
      provider_violation_id: null,
      violated_at: '2026-12-02T08:30:00+00:00',
      status: 'UNPAID',
      ...over,
    });
    const scanWith = async (over: object) => {
      const { service, db } = makeService();
      db.receivable_debts.push(manual(over));
      return (await service.scanAndSyncTrafficFines()).debtsCreated;
    };

    it('cùng xe, cùng phút: không ghi nợ lần hai, dù nguồn trả giờ có giây lẻ', async () => {
      const { service, db } = makeService();
      service.setProvider(new MockTrafficFineAdapter([{ ...violations[0], violated_at: '2026-12-02T08:30:42Z' }]));
      db.receivable_debts.push(manual());
      expect((await service.scanAndSyncTrafficFines()).debtsCreated).toBe(0);
      expect(await scanWith({ item_id: null })).toBe(0);
    });

    it('xe khác của cùng hợp đồng vi phạm cùng phút, hoặc khoản nhập tay đã hủy: vẫn ghi nợ', async () => {
      expect(await scanWith({ item_id: 'item-2' })).toBe(1);
      expect(await scanWith({ status: 'CANCELLED' })).toBe(1);
    });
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
    const service = new TrafficFineService(
      { getClient: () => client } as any,
      { get: () => undefined } as any,
      settingsWith(),
    );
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
