import { BadRequestException, ConflictException } from '@nestjs/common';
import { ROLES_KEY } from '../../core/auth/decorators/roles.decorator';
import { AUTO_OVERDUE_INCIDENT_DESCRIPTION } from './incident.constants';
import { IncidentsController } from './incidents.controller';
import { IncidentsService } from './incidents.service';

const HOUR_MS = 3_600_000;
const hoursAgo = (h: number) => new Date(Date.now() - h * HOUR_MS).toISOString();
const MANAGER = { role: 'MANAGER', branch_id: 'branch-1', profile: { id: 'staff-m' } };

const newItem = (n: number, over: Record<string, any> = {}) => ({
  item_id: `item-${n}`,
  vehicle_id: `veh-${n}`,
  daily_price: '150000.00',
  rental_days: 3,
  discount_amount: 0,
  actual_pickup_at: hoursAgo(30),
  status: 'CHECKED_OUT',
  ...over,
});

const newIncident = (n: number, over: Record<string, any> = {}) => ({
  incident_id: `inc-${n}`,
  agreement_id: 'agr-1',
  item_id: `item-${n}`,
  vehicle_id: `veh-${n}`,
  fault_party: 'CUSTOMER',
  garage_quote_amount: 0,
  description: 'Hỏng xe',
  occurred_at: hoursAgo(1),
  photos: [],
  status: 'OPEN',
  ...over,
});

describe('IncidentsService: sự cố chỉ tác động lên một xe (NV-01)', () => {
  let agreement: any;
  let incidents: any[];
  let payments: any[];
  let debts: any[];
  let deleted: string[];
  let directUpdates: { table: string; values: any }[];
  let plans: any[][];
  let rpcError: any;
  let rental: { prepareSwapVehicle: jest.Mock };
  let service: IncidentsService;

  const plan = () => plans[plans.length - 1];
  const opsOn = (table: string) => plan().filter((o) => o.table === table);
  const valuesOn = (table: string) => opsOn(table).map((o) => o.values);

  beforeEach(() => {
    agreement = {
      agreement_id: 'agr-1',
      customer_id: 'cust-1',
      status: 'INCIDENT_PROCESSING',
      pickup_branch_id: 'branch-1',
      return_branch_id: 'branch-2',
      expected_pickup_at: hoursAgo(30),
      expected_return_at: hoursAgo(-42),
      total_rental_amount: '900000.00',
      discount_amount: '0.00',
      remaining_amount: '0.00',
      lock_version: 4,
      items: [newItem(1), newItem(2)],
    };
    incidents = [newIncident(1)];
    payments = [
      { transaction_id: 't-1', transaction_type: 'RENTAL_PAYMENT', amount: '900000.00', status: 'SUCCESS' },
    ];
    debts = [];
    deleted = [];
    directUpdates = [];
    plans = [];
    rpcError = null;

    const client = {
      rpc: async (_fn: string, args: any) => {
        if (rpcError) return { data: null, error: rpcError };
        plans.push(args.p_ops);
        return { data: args.p_ops.map((o: any) => o.values), error: null };
      },
      from: (table: string) => {
        const filters: ((row: any) => boolean)[] = [];
        let action = 'select';
        const rows = () => {
          const all =
            table === 'incident_reports'
              ? incidents
                  .filter((i) => !deleted.includes(i.incident_id))
                  .map((i) => ({
                    ...i,
                    agreement,
                    vehicle: i.vehicle_id && { current_branch_id: i.vehicle_branch || 'branch-1' },
                  }))
              : table === 'rental_agreements'
                ? [agreement]
                : table === 'payment_transactions'
                  ? payments
                  : table === 'receivable_debts'
                    ? debts
                    : [];
          return all.filter((r) => filters.every((f) => f(r)));
        };
        const chain: any = {
          select: () => chain,
          order: () => chain,
          eq: (c: string, v: any) => (filters.push((r) => r[c] === undefined || r[c] === v), chain),
          neq: (c: string, v: any) => (filters.push((r) => r[c] !== v), chain),
          in: (c: string, v: any[]) => (filters.push((r) => v.includes(r[c])), chain),
          delete: () => ((action = 'delete'), chain),
          update: (values: any) => (directUpdates.push({ table, values }), chain),
          single: async () =>
            rows()[0]
              ? { data: rows()[0], error: null }
              : { data: null, error: { code: 'PGRST116', message: 'not found' } },
          then: (ok: any, fail: any) => {
            if (action === 'delete') deleted.push(...rows().map((r) => r.incident_id));
            return Promise.resolve({ data: rows(), error: null }).then(ok, fail);
          },
        };
        return chain;
      },
    };
    rental = {
      prepareSwapVehicle: jest.fn().mockResolvedValue({
        ops: [{ op: 'update', table: 'vehicles', match: { vehicle_id: 'veh-9' }, values: { status: 'RENTED' } }],
        result: { success: true },
      }),
    };
    service = new IncidentsService({ getClient: () => client } as any, rental as any, {} as any);
  });

  describe('lập biên bản', () => {
    const dto = { agreement_id: 'agr-1', description: 'Thủng lốp', fault_party: 'CUSTOMER' as const };

    beforeEach(() => {
      agreement.status = 'CHECKED_OUT';
      incidents = [];
    });

    it('lập biên bản cho hợp đồng nhiều xe mà không chọn xe: 400', async () => {
      await expect(service.create(dto, MANAGER)).rejects.toThrow('chọn xe gặp sự cố');
      expect(plans).toHaveLength(0);
    });

    it('chỉ còn một xe ở ngoài thì tự gắn xe đó', async () => {
      agreement.items[0].status = 'CHECKED_IN';
      await service.create(dto, MANAGER);
      expect(valuesOn('incident_reports')[0]).toMatchObject({ item_id: 'item-2', vehicle_id: 'veh-2' });
    });

    it('từ chối xe không thuộc hợp đồng, và xe đã trả', async () => {
      await expect(service.create({ ...dto, vehicle_id: 'veh-99' }, MANAGER)).rejects.toThrow(
        'không thuộc hợp đồng',
      );
      await expect(
        service.create({ ...dto, item_id: 'item-1', vehicle_id: 'veh-2' }, MANAGER),
      ).rejects.toThrow('không thuộc hợp đồng');
      agreement.items[0].status = 'CHECKED_IN';
      await expect(service.create({ ...dto, vehicle_id: 'veh-1' }, MANAGER)).rejects.toThrow(
        'đã được trả',
      );
      expect(plans).toHaveLength(0);
    });

    it('khớp phiên bản hợp đồng đã đọc: xe vừa được trả ở nơi khác thì 409', async () => {
      await service.create({ ...dto, vehicle_id: 'veh-1' }, MANAGER);
      expect(opsOn('rental_agreements')[0]).toMatchObject({
        match: { agreement_id: 'agr-1', lock_version: 4 },
        min_rows: 1,
      });
      rpcError = { code: 'P0001', message: 'WRITE_PLAN_GUARD: agreement' };
      await expect(service.create({ ...dto, vehicle_id: 'veh-1' }, MANAGER)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('dừng chuyến', () => {
    it('TERMINATE_TRIP: chỉ hạng mục và xe của sự cố bị đổi, hợp đồng về CHECKED_OUT', async () => {
      await service.resolve(
        'inc-1',
        { resolution_type: 'TERMINATE_TRIP', compensation_amount: 200000 },
        MANAGER,
      );
      expect(opsOn('rental_agreement_items')).toEqual([
        expect.objectContaining({
          match: { item_id: 'item-1', status: 'CHECKED_OUT' },
          min_rows: 1,
          values: expect.objectContaining({ status: 'CHECKED_IN' }),
        }),
      ]);
      expect(opsOn('vehicles')).toEqual([
        expect.objectContaining({
          match: { vehicle_id: 'veh-1' },
          values: expect.objectContaining({ status: 'MAINTENANCE', current_branch_id: 'branch-2' }),
        }),
      ]);
      expect(opsOn('rental_agreements')).toEqual([
        expect.objectContaining({
          match: expect.objectContaining({ lock_version: 4 }),
          min_rows: 1,
          values: { status: 'CHECKED_OUT' },
        }),
      ]);
      expect(valuesOn('receivable_debts')).toEqual([
        expect.objectContaining({
          item_id: 'item-1',
          debt_type: 'DAMAGE_COMPENSATION',
          amount: 200000,
          source: 'ENTERED',
          branch_id: 'branch-1',
        }),
      ]);
      expect(valuesOn('customers')).toEqual([{ is_restricted: true }]);
    });

    it('không vào bảo dưỡng thì xe được ghi CLEANING tại trạm trả của hợp đồng', async () => {
      await service.resolve(
        'inc-1',
        { resolution_type: 'TERMINATE_TRIP', fault_party: 'FORCE_MAJEURE' },
        MANAGER,
      );
      expect(valuesOn('vehicles')).toEqual([
        expect.objectContaining({ status: 'CLEANING', current_branch_id: 'branch-2' }),
      ]);
    });

    it('xe khác còn sự cố mở: hợp đồng giữ INCIDENT_PROCESSING', async () => {
      incidents.push(newIncident(2));
      await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP' }, MANAGER);
      expect(valuesOn('rental_agreements')).toEqual([{ status: 'INCIDENT_PROCESSING' }]);
    });
  });

  describe('dừng chuyến khi xe đã quá giờ hẹn trả', () => {
    const lateDebts = () => valuesOn('receivable_debts').filter((d) => d.debt_type === 'LATE_RETURN');
    const stop = (over: Record<string, any> = {}) =>
      service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP', ...over }, MANAGER);

    it('hồ sơ quá hạn tự mở: tính phí trễ tới lúc xử lý, theo mục trả trễ', async () => {
      agreement.expected_return_at = hoursAgo(30);
      incidents[0] = newIncident(1, {
        description: AUTO_OVERDUE_INCIDENT_DESCRIPTION,
        occurred_at: hoursAgo(4),
      });
      await stop();
      // Trễ 30 giờ: 2 ngày thuê x 150000
      expect(lateDebts()).toEqual([
        expect.objectContaining({
          customer_id: 'cust-1',
          agreement_id: 'agr-1',
          item_id: 'item-1',
          branch_id: 'branch-1',
          source: 'RULE',
          amount: 300000,
          status: 'UNPAID',
        }),
      ]);
      expect(valuesOn('rental_agreement_items')[0]).toMatchObject({ late_fee: 300000, penalty_amount: 300000 });
      expect(valuesOn('customers')).toEqual([{ is_restricted: true }]);
    });

    it('biên bản nhân viên lập: chỉ tính trễ tới lúc xảy ra sự cố, không tính thời gian chờ xử lý', async () => {
      agreement.expected_return_at = hoursAgo(50);
      incidents[0] = newIncident(1, { occurred_at: hoursAgo(45) });
      await stop();
      // Trễ 5 giờ lúc xảy ra sự cố: nửa ngày thuê
      expect(lateDebts()).toEqual([expect.objectContaining({ amount: 75000 })]);
    });

    it('sự cố xảy ra trước giờ hẹn trả, hoặc do lỗi kỹ thuật của xe: không tính phí trễ', async () => {
      agreement.expected_return_at = hoursAgo(20);
      incidents[0] = newIncident(1, { occurred_at: hoursAgo(25) });
      await stop();
      expect(lateDebts()).toEqual([]);
      incidents[0] = newIncident(1, { occurred_at: hoursAgo(5) });
      await stop({ fault_party: 'VEHICLE_TECHNICAL' });
      expect(lateDebts()).toEqual([]);
    });
  });

  describe('lỗi kỹ thuật của xe', () => {
    const technical = {
      resolution_type: 'TERMINATE_TRIP' as const,
      fault_party: 'VEHICLE_TECHNICAL' as const,
    };

    it('[NV-03] tiền hoàn về đúng nơi đã thu: phần cọc VNPAY trước, còn lại tại quầy', async () => {
      payments = [
        { transaction_id: 't-dep', transaction_type: 'DEPOSIT', payment_method: 'VNPAY', amount: '100000.00', status: 'SUCCESS' },
        { transaction_id: 't-1', transaction_type: 'RENTAL_PAYMENT', payment_method: 'CASH', amount: '800000.00', status: 'SUCCESS' },
      ];
      await service.resolve('inc-1', technical, MANAGER);
      expect(
        valuesOn('payment_transactions').map((r) => [r.amount, r.payment_method, r.refund_source_transaction_id ?? null, r.status]),
      ).toEqual([
        [100000, 'VNPAY', 't-dep', 'PENDING'],
        [50000, 'CASH', null, 'PENDING'],
      ]);
    });

    it('lỗi kỹ thuật: 3 ngày x 150000, đã trả đủ, dùng 30 giờ -> chờ hoàn 150000', async () => {
      await service.resolve('inc-1', technical, MANAGER);
      expect(valuesOn('payment_transactions')).toEqual([
        expect.objectContaining({ transaction_type: 'REFUND', amount: 150000, status: 'PENDING' }),
      ]);
      expect(valuesOn('rental_agreements')).toEqual([
        expect.objectContaining({
          status: 'CHECKED_OUT',
          total_rental_amount: 750000,
          remaining_amount: 0,
        }),
      ]);
      expect(valuesOn('incident_reports')[0]).toMatchObject({
        refund_amount: 150000,
        compensation_amount: 0,
      });
    });

    it('lỗi kỹ thuật, hợp đồng còn thiếu 100000 -> remaining_amount 0, chờ hoàn 50000', async () => {
      agreement.remaining_amount = '100000.00';
      payments[0].amount = '800000.00';
      await service.resolve('inc-1', technical, MANAGER);
      expect(valuesOn('payment_transactions')[0]).toMatchObject({ amount: 50000, status: 'PENDING' });
      expect(valuesOn('rental_agreements')[0]).toMatchObject({
        total_rental_amount: 750000,
        remaining_amount: 0,
        payment_status: 'FULLY_PAID',
      });
    });

    it('đơn có giảm giá: hoàn đúng phần tiền thuê đã giảm của xe', async () => {
      agreement.discount_amount = '100000.00';
      agreement.items.forEach((i: any) => (i.discount_amount = '50000.00'));
      payments[0].amount = '800000.00';
      await service.resolve('inc-1', technical, MANAGER);
      // 450000 - 50000 giảm giá - 2 ngày x 150000 = 100000
      expect(valuesOn('payment_transactions')[0]).toMatchObject({ amount: 100000 });
    });

    it('bỏ qua refund_amount gửi lên', async () => {
      await service.resolve('inc-1', { ...technical, refund_amount: 1 } as any, MANAGER);
      expect(valuesOn('payment_transactions')[0]).toMatchObject({ amount: 150000 });
      await service.resolve(
        'inc-1',
        { resolution_type: 'TERMINATE_TRIP', refund_amount: 500000 } as any,
        MANAGER,
      );
      expect(opsOn('payment_transactions')).toEqual([]);
    });

    it('không thu tiền khách dù có nhập tiền bồi thường, với mọi hướng xử lý', async () => {
      for (const resolution_type of ['CONTINUE', 'SWAP_VEHICLE', 'TERMINATE_TRIP'] as const) {
        await service.resolve(
          'inc-1',
          {
            resolution_type,
            fault_party: 'VEHICLE_TECHNICAL',
            new_vehicle_id: 'veh-9',
            compensation_amount: 300000,
          },
          MANAGER,
        );
        expect(opsOn('receivable_debts')).toEqual([]);
        expect(valuesOn('incident_reports')[0].compensation_amount).toBe(0);
      }
    });

    it('xe đã trả: tính giờ dùng tới lúc trả, chỉ đổi tiền của hợp đồng', async () => {
      agreement.status = 'COMPLETED';
      agreement.items = [
        newItem(1, { status: 'CHECKED_IN', actual_pickup_at: hoursAgo(60), actual_return_at: hoursAgo(50) }),
        newItem(2, { status: 'CHECKED_IN' }),
      ];
      await service.resolve('inc-1', technical, MANAGER);
      // Dùng 10 giờ = 1 ngày -> hoàn 2 ngày
      expect(valuesOn('payment_transactions')[0]).toMatchObject({ amount: 300000 });
      expect(valuesOn('rental_agreements')).toEqual([
        expect.not.objectContaining({ status: expect.anything() }),
      ]);
      expect(opsOn('vehicles')).toEqual([]);
      expect(opsOn('rental_agreement_items')).toEqual([]);
    });

    it('xe đã trả, tiền thuê còn thiếu đã thành công nợ: vẫn hoàn đủ phần không dùng', async () => {
      agreement.status = 'COMPLETED';
      agreement.items = [
        newItem(1, { status: 'CHECKED_IN', actual_return_at: hoursAgo(1) }),
        newItem(2, { status: 'CHECKED_IN' }),
      ];
      payments[0].amount = '800000.00';
      debts = [{ agreement_id: 'agr-1', debt_type: 'UNPAID_RENTAL', amount: '100000.00', status: 'UNPAID' }];
      await service.resolve('inc-1', technical, MANAGER);
      expect(valuesOn('payment_transactions')[0]).toMatchObject({ amount: 150000 });
    });

    it('một xe chỉ được hoàn tiền thuê chưa dùng một lần', async () => {
      agreement.items[0].status = 'CHECKED_IN';
      agreement.items[0].actual_return_at = hoursAgo(1);
      incidents.push(
        newIncident(1, {
          incident_id: 'inc-0',
          status: 'RESOLVED',
          resolution_type: 'TERMINATE_TRIP',
          fault_party: 'VEHICLE_TECHNICAL',
        }),
      );
      await expect(service.resolve('inc-1', technical, MANAGER)).rejects.toThrow('đã được hoàn');
      expect(plans).toHaveLength(0);
    });
  });

  it('VEHICLE_LOST: xe kia vẫn RENTED, xe của sự cố LOST', async () => {
    await service.resolve(
      'inc-1',
      { resolution_type: 'VEHICLE_LOST', compensation_amount: 25000000 },
      MANAGER,
    );
    expect(opsOn('vehicles')).toEqual([
      expect.objectContaining({ match: { vehicle_id: 'veh-1' }, values: { status: 'LOST' } }),
    ]);
    expect(opsOn('rental_agreement_items')).toHaveLength(1);
    expect(valuesOn('rental_agreements')).toEqual([{ status: 'CHECKED_OUT' }]);
    expect(valuesOn('receivable_debts')).toEqual([
      expect.objectContaining({ amount: 25000000, source: 'ENTERED' }),
    ]);
  });

  it('SWAP_VEHICLE khi xe khác còn sự cố mở: hợp đồng giữ INCIDENT_PROCESSING', async () => {
    incidents.push(newIncident(2));
    await service.resolve(
      'inc-1',
      { resolution_type: 'SWAP_VEHICLE', new_vehicle_id: 'veh-9' },
      MANAGER,
    );
    expect(rental.prepareSwapVehicle).toHaveBeenCalledWith(
      'agr-1',
      expect.objectContaining({ item_id: 'item-1', new_vehicle_id: 'veh-9' }),
      MANAGER,
      { keepAgreementStatus: true },
    );
    expect(valuesOn('rental_agreements')).toEqual([{ status: 'INCIDENT_PROCESSING' }]);
  });

  describe('xe cuối cùng kết thúc bằng sự cố', () => {
    beforeEach(() => {
      agreement.items[1].status = 'CHECKED_IN';
    });

    it('xe cuối kết thúc bằng sự cố, còn thiếu tiền: tự ghi UNPAID_RENTAL', async () => {
      agreement.remaining_amount = '120000.00';
      await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP' }, MANAGER);
      expect(valuesOn('receivable_debts')).toEqual([
        expect.objectContaining({ debt_type: 'UNPAID_RENTAL', amount: 120000, source: 'RULE' }),
      ]);
      expect(valuesOn('customers')).toEqual([{ is_restricted: true }]);
      expect(valuesOn('rental_agreements')).toEqual([
        { status: 'COMPLETED', remaining_amount: 0, payment_status: 'FULLY_PAID' },
      ]);
    });

    it('lỗi kỹ thuật: trừ phần không dùng trước, chỉ ghi nợ phần còn lại', async () => {
      agreement.remaining_amount = '200000.00';
      payments[0].amount = '700000.00';
      await service.resolve(
        'inc-1',
        { resolution_type: 'TERMINATE_TRIP', fault_party: 'VEHICLE_TECHNICAL' },
        MANAGER,
      );
      expect(opsOn('payment_transactions')).toEqual([]);
      expect(valuesOn('receivable_debts')).toEqual([
        expect.objectContaining({ debt_type: 'UNPAID_RENTAL', amount: 50000 }),
      ]);
    });

    it('hạng mục được ghi trước hợp đồng, xe được ghi sau, để trigger không đè', async () => {
      await service.resolve(
        'inc-1',
        { resolution_type: 'VEHICLE_LOST', compensation_amount: 1000000 },
        MANAGER,
      );
      expect(plan().map((o) => o.table)).toEqual([
        'incident_reports',
        'rental_agreement_items',
        'rental_agreements',
        'vehicles',
        'receivable_debts',
        'customers',
      ]);
    });
  });

  describe('sự cố của xe đã trả', () => {
    beforeEach(() => {
      agreement.status = 'COMPLETED';
      agreement.items.forEach((i: any) => (i.status = 'CHECKED_IN'));
      incidents[0].vehicle_branch = 'branch-3';
    });

    it('sự cố của xe đã trả: chỉ ghi công nợ và đóng hồ sơ, không đổi xe hay hợp đồng', async () => {
      await service.resolve(
        'inc-1',
        { resolution_type: 'CONTINUE', compensation_amount: 700000 },
        { role: 'MANAGER', branch_id: 'branch-3' },
      );
      expect(plan().map((o) => o.table)).toEqual([
        'incident_reports',
        'receivable_debts',
        'customers',
      ]);
      expect(valuesOn('receivable_debts')[0]).toMatchObject({ amount: 700000, branch_id: 'branch-3' });
    });

    it('sự cố của xe đã trả: SWAP_VEHICLE và VEHICLE_LOST bị 400', async () => {
      await expect(
        service.resolve('inc-1', { resolution_type: 'SWAP_VEHICLE', new_vehicle_id: 'veh-9' }, MANAGER),
      ).rejects.toThrow('đã được trả');
      await expect(
        service.resolve('inc-1', { resolution_type: 'VEHICLE_LOST', compensation_amount: 1 }, MANAGER),
      ).rejects.toThrow('đã được trả');
      expect(plans).toHaveLength(0);
    });

    it('xe của sự cố đã được đổi sang xe khác: coi như đã trả, không đụng xe đang thuê', async () => {
      agreement.status = 'INCIDENT_PROCESSING';
      agreement.items = [newItem(1, { vehicle_id: 'veh-9' })];
      await service.resolve(
        'inc-1',
        { resolution_type: 'CONTINUE', compensation_amount: 50000 },
        MANAGER,
      );
      expect(opsOn('vehicles')).toEqual([]);
      expect(valuesOn('rental_agreements')).toEqual([{ status: 'CHECKED_OUT' }]);
      await expect(
        service.resolve('inc-1', { resolution_type: 'VEHICLE_LOST', compensation_amount: 1 }, MANAGER),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['CHECKED_OUT', 'CHECKED_IN'])(
      'xe của sự cố đã được đổi (hạng mục %s): không dừng chuyến, không hoàn tiền thuê',
      async (status) => {
        agreement.status = 'INCIDENT_PROCESSING';
        agreement.items = [newItem(1, { vehicle_id: 'veh-9', status }), newItem(2)];
        await expect(
          service.resolve(
            'inc-1',
            { resolution_type: 'TERMINATE_TRIP', fault_party: 'VEHICLE_TECHNICAL' },
            MANAGER,
          ),
        ).rejects.toThrow('đã được đổi sang xe khác');
        expect(plans).toHaveLength(0);
      },
    );
  });

  it('hồ sơ cũ chưa gắn xe trong hợp đồng nhiều xe: chỉ đóng hồ sơ được, không dừng cả hợp đồng', async () => {
    incidents = [newIncident(1, { item_id: null, vehicle_id: null })];
    for (const resolution_type of ['TERMINATE_TRIP', 'VEHICLE_LOST', 'SWAP_VEHICLE'] as const) {
      await expect(
        service.resolve(
          'inc-1',
          { resolution_type, compensation_amount: 1000, new_vehicle_id: 'veh-9' },
          MANAGER,
        ),
      ).rejects.toThrow('chưa gắn với xe nào');
    }
    await service.resolve('inc-1', { resolution_type: 'CONTINUE' }, MANAGER);
    expect(valuesOn('rental_agreements')).toEqual([{ status: 'CHECKED_OUT' }]);
  });

  describe('xóa biên bản', () => {
    it('xóa biên bản cuối của xe chưa trả: hợp đồng về CHECKED_OUT', async () => {
      // Biên bản còn mở của xe đã trả không giữ hợp đồng ở trạng thái sự cố
      agreement.items[1].status = 'CHECKED_IN';
      incidents.push(newIncident(2));
      await service.remove('inc-1', MANAGER);
      expect(deleted).toEqual(['inc-1']);
      expect(directUpdates).toEqual([
        { table: 'rental_agreements', values: { status: 'CHECKED_OUT' } },
      ]);
    });

    it('xe khác đang ở ngoài còn biên bản mở: giữ nguyên trạng thái', async () => {
      incidents.push(newIncident(2));
      await service.remove('inc-1', MANAGER);
      expect(directUpdates).toEqual([]);
    });
  });

  it('STAFF không gọi được PUT /incidents/:id/resolve', () => {
    expect(Reflect.getMetadata(ROLES_KEY, IncidentsController.prototype.resolve)).toEqual([
      'ADMIN',
      'MANAGER',
    ]);
  });
});
