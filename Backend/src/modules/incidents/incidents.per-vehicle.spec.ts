import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ROLES_KEY } from '../../core/auth/decorators/roles.decorator';
import { debtDueDate } from '../operations/return-money';
import { AUTO_OVERDUE_INCIDENT_DESCRIPTIONS } from './incident.constants';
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
  let settings: { debt_due_days: number };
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
                    vehicle: i.vehicle_id && {
                      current_branch_id: i.vehicle_branch || 'branch-1',
                      status: i.vehicle_status || 'RENTED',
                      odometer: i.vehicle_odometer ?? 0,
                    },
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
    settings = { debt_due_days: 7 };
    service = new IncidentsService(
      { getClient: () => client } as any,
      rental as any,
      {} as any,
      { get: async () => settings } as any,
    );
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

    it.each(AUTO_OVERDUE_INCIDENT_DESCRIPTIONS)('hồ sơ quá hạn tự mở: tính phí trễ tới lúc xử lý (%s)', async (description) => {
      agreement.expected_return_at = hoursAgo(30);
      incidents[0] = newIncident(1, {
        description,
        occurred_at: hoursAgo(27),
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

    describe('xe đã trả, tiền thuê còn thiếu đã thành công nợ UNPAID_RENTAL', () => {
      const rentalDebt = (amount: number, over: Record<string, any> = {}) => ({
        debt_id: 'debt-1',
        customer_id: 'cust-1',
        agreement_id: 'agr-1',
        branch_id: 'branch-3',
        debt_type: 'UNPAID_RENTAL',
        amount: `${amount}.00`,
        due_date: '2027-01-10',
        status: 'UNPAID',
        ...over,
      });

      beforeEach(() => {
        agreement.status = 'COMPLETED';
        agreement.items = [
          newItem(1, { status: 'CHECKED_IN', actual_return_at: hoursAgo(1) }),
          newItem(2, { status: 'CHECKED_IN' }),
        ];
      });

      it('nợ nhỏ hơn phần chưa dùng: hủy nợ, mở khóa khách, chỉ hoàn phần còn dư', async () => {
        payments[0].amount = '800000.00';
        debts = [rentalDebt(100000)];
        await service.resolve('inc-1', technical, MANAGER);
        expect(opsOn('receivable_debts')).toEqual([
          expect.objectContaining({
            op: 'update',
            match: { debt_id: 'debt-1', status: 'UNPAID' },
            min_rows: 1,
            values: expect.objectContaining({
              status: 'CANCELLED',
              cancel_reason: 'Trừ vào tiền thuê chưa dùng của xe lỗi kỹ thuật',
            }),
          }),
        ]);
        expect(valuesOn('payment_transactions')).toEqual([expect.objectContaining({ amount: 50000 })]);
        expect(valuesOn('customers')).toEqual([expect.objectContaining({ is_restricted: false })]);
        expect(valuesOn('incident_reports')[0]).toMatchObject({ refund_amount: 50000 });
      });

      it('nợ lớn hơn phần chưa dùng: không hoàn, ghi lại khoản nợ với số còn thiếu', async () => {
        payments[0].amount = '700000.00';
        debts = [rentalDebt(200000)];
        await service.resolve('inc-1', technical, MANAGER);
        expect(opsOn('payment_transactions')).toEqual([]);
        expect(valuesOn('receivable_debts')).toEqual([
          expect.objectContaining({ status: 'CANCELLED' }),
          {
            customer_id: 'cust-1',
            agreement_id: 'agr-1',
            branch_id: 'branch-3',
            source: 'RULE',
            debt_type: 'UNPAID_RENTAL',
            amount: 50000,
            due_date: '2027-01-10',
            description: 'Tiền thuê còn thiếu, đã trừ phần chưa dùng của xe lỗi kỹ thuật',
            status: 'UNPAID',
          },
        ]);
        expect(valuesOn('customers')).toEqual([{ is_restricted: true }]);
      });

      it('khách còn khoản nợ khác: trừ nợ tiền thuê nhưng không mở khóa', async () => {
        payments[0].amount = '800000.00';
        debts = [rentalDebt(100000), rentalDebt(30000, { debt_id: 'debt-2', debt_type: 'OTHER' })];
        await service.resolve('inc-1', technical, MANAGER);
        expect(valuesOn('payment_transactions')).toEqual([expect.objectContaining({ amount: 50000 })]);
        expect(opsOn('customers')).toEqual([]);
      });

      it('nợ tiền thuê đã trả rồi: hoàn đủ phần chưa dùng', async () => {
        payments[0].amount = '800000.00';
        debts = [rentalDebt(100000, { status: 'PAID' })];
        await service.resolve('inc-1', technical, MANAGER);
        expect(opsOn('receivable_debts')).toEqual([]);
        expect(valuesOn('payment_transactions')).toEqual([expect.objectContaining({ amount: 150000 })]);
      });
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
      expect.objectContaining({ amount: 25000000, source: 'ENTERED', incident_id: 'inc-1' }),
    ]);
  });

  it('[NV-04] VEHICLE_LOST khi đã quá hẹn trả: hai công nợ riêng, tiền trễ tính tới lúc chốt', async () => {
    agreement.expected_return_at = hoursAgo(50);
    // Nhân viên lập biên bản từ lúc mới trễ 5 giờ, nhưng xe chưa về nên vẫn tính tiếp
    incidents[0] = newIncident(1, { occurred_at: hoursAgo(45) });
    await service.resolve('inc-1', { resolution_type: 'VEHICLE_LOST', compensation_amount: 25000000 }, MANAGER);
    expect(valuesOn('receivable_debts')).toEqual([
      expect.objectContaining({ debt_type: 'LATE_RETURN', source: 'RULE', amount: 450000, item_id: 'item-1' }),
      expect.objectContaining({ debt_type: 'DAMAGE_COMPENSATION', source: 'ENTERED', amount: 25000000 }),
    ]);
    expect(valuesOn('rental_agreement_items')[0]).toMatchObject({ late_fee: 450000 });
  });

  describe('[NV-06] tham số tiền và hạn nợ', () => {
    it('ân hạn trả trễ lấy từ hợp đồng, không lấy 2 giờ cố định', async () => {
      agreement.expected_return_at = hoursAgo(5);
      agreement.late_grace_hours = 6;
      await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP' }, MANAGER);
      expect(opsOn('receivable_debts')).toEqual([]);
    });

    it('hạn trả của mọi công nợ sinh từ sự cố theo debt_due_days trong cấu hình', async () => {
      settings.debt_due_days = 30;
      agreement.items[1].status = 'CHECKED_IN';
      agreement.remaining_amount = '120000.00';
      agreement.expected_return_at = hoursAgo(5);
      await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP', compensation_amount: 1000 }, MANAGER);
      const due = debtDueDate(new Date(), 30);
      expect(valuesOn('receivable_debts').map((d) => [d.debt_type, d.due_date])).toEqual([
        ['LATE_RETURN', due],
        ['UNPAID_RENTAL', due],
        ['DAMAGE_COMPENSATION', due],
      ]);
    });
  });

  describe('[NV-04] tìm lại xe sau khi chốt mất', () => {
    const PHOTO = 'agr-1/item-1/checkin/front-1.jpg';
    const dto = { odometer: 12500, photos: [PHOTO] };
    const compensation = (over: Record<string, any> = {}) => ({
      debt_id: 'debt-c',
      customer_id: 'cust-1',
      agreement_id: 'agr-1',
      incident_id: 'inc-1',
      branch_id: 'branch-1',
      debt_type: 'DAMAGE_COMPENSATION',
      amount: '25000000.00',
      status: 'UNPAID',
      ...over,
    });
    const recover = (over: Record<string, any> = {}, user: any = MANAGER) =>
      service.recoverVehicle('inc-1', { ...dto, ...over }, user);

    beforeEach(() => {
      agreement.status = 'COMPLETED';
      agreement.items[0] = newItem(1, { status: 'CHECKED_IN', checkout_odometer: 12000 });
      incidents[0] = newIncident(1, {
        status: 'RESOLVED',
        resolution_type: 'VEHICLE_LOST',
        compensation_amount: '25000000.00',
        vehicle_found_at: null,
        vehicle_status: 'LOST',
        vehicle_odometer: 12000,
      });
      debts = [
        compensation(),
        compensation({ debt_id: 'debt-late', debt_type: 'LATE_RETURN', incident_id: null, amount: '450000.00' }),
      ];
    });

    it('xe về CLEANING tại trạm của quản lý, ghi ODO và ảnh, hồ sơ ghi lúc tìm thấy', async () => {
      await recover();
      expect(opsOn('incident_reports')).toEqual([
        expect.objectContaining({
          match: { incident_id: 'inc-1', status: 'RESOLVED', resolution_type: 'VEHICLE_LOST', vehicle_found_at: null },
          min_rows: 1,
          values: { vehicle_found_at: expect.any(String) },
        }),
      ]);
      expect(opsOn('vehicles')).toEqual([
        expect.objectContaining({
          match: { vehicle_id: 'veh-1', status: { in: ['LOST', 'DECOMMISSIONED'] } },
          min_rows: 1,
          values: expect.objectContaining({ status: 'CLEANING', current_branch_id: 'branch-1', odometer: 12500 }),
        }),
      ]);
      expect(opsOn('rental_agreement_items')).toEqual([
        expect.objectContaining({
          match: { item_id: 'item-1' },
          values: {
            checkin_odometer: 12500,
            checkin_photos: [PHOTO],
            checkin_staff_id: 'staff-m',
            actual_return_branch_id: 'branch-1',
          },
        }),
      ]);
      expect(opsOn('rental_agreements')).toEqual([]);
    });

    it('xe hỏng thì vào MAINTENANCE, ghi chú nằm trong tình trạng xe lúc nhận', async () => {
      await recover({ is_damaged: true, note: 'Vỡ yếm' });
      expect(valuesOn('vehicles')[0]).toMatchObject({ status: 'MAINTENANCE' });
      expect(valuesOn('rental_agreement_items')[0]).toMatchObject({ checkin_condition: 'Vỡ yếm' });
    });

    it('bồi thường chưa trả: hủy với lý do "Đã tìm lại xe", tiền thuê quá hạn giữ nguyên nên khách vẫn bị khóa', async () => {
      await recover();
      expect(opsOn('receivable_debts')).toEqual([
        expect.objectContaining({
          match: { debt_id: 'debt-c', status: 'UNPAID' },
          min_rows: 1,
          values: expect.objectContaining({ status: 'CANCELLED', cancel_reason: 'Đã tìm lại xe' }),
        }),
      ]);
      expect(opsOn('customers')).toEqual([]);
      expect(opsOn('payment_transactions')).toEqual([]);
    });

    it('hết nợ sau khi hủy bồi thường thì mở khóa khách', async () => {
      debts[1].status = 'PAID';
      await recover();
      expect(valuesOn('customers')).toEqual([expect.objectContaining({ is_restricted: false })]);
    });

    it('bồi thường đã trả: tạo khoản hoàn theo nơi đã thu, giữ debt_id, kể cả giao dịch không ghi mã hợp đồng', async () => {
      debts[0].status = 'PAID';
      payments = [
        { transaction_id: 't-dep', agreement_id: 'agr-1', debt_id: null, transaction_type: 'DEPOSIT', payment_method: 'CASH', amount: '900000.00', status: 'SUCCESS' },
        { transaction_id: 't-debt', agreement_id: null, debt_id: 'debt-c', transaction_type: 'DEBT_PAYMENT', payment_method: 'VNPAY', amount: '20000000.00', status: 'SUCCESS' },
      ];
      await recover();
      expect(valuesOn('payment_transactions')).toEqual([
        expect.objectContaining({
          transaction_type: 'REFUND',
          status: 'PENDING',
          agreement_id: 'agr-1',
          debt_id: 'debt-c',
          amount: 20000000,
          payment_method: 'VNPAY',
          refund_source_transaction_id: 't-debt',
        }),
        expect.objectContaining({ debt_id: 'debt-c', amount: 5000000, payment_method: 'CASH' }),
      ]);
      // Khoản nợ vừa bị đảo ở nơi khác thì dừng, không hoàn tiền đã trả lại
      expect(opsOn('receivable_debts')).toEqual([
        expect.objectContaining({ match: { debt_id: 'debt-c', status: 'PAID' }, min_rows: 1 }),
      ]);
      expect(valuesOn('receivable_debts')[0]).not.toHaveProperty('status');
    });

    it('bồi thường trả tiền mặt, cọc thuê trả VNPAY: hoàn bồi thường chỉ dùng giao dịch của khoản nợ, không hoàn nhầm cọc VNPAY', async () => {
      debts[0].status = 'PAID';
      payments = [
        { transaction_id: 't-dep', agreement_id: 'agr-1', debt_id: null, transaction_type: 'DEPOSIT', payment_method: 'VNPAY', amount: '300000.00', status: 'SUCCESS' },
        { transaction_id: 't-debt', agreement_id: 'agr-1', debt_id: 'debt-c', transaction_type: 'DEBT_PAYMENT', payment_method: 'CASH', amount: '25000000.00', status: 'SUCCESS' },
      ];
      await recover();
      expect(valuesOn('payment_transactions')).toEqual([
        expect.objectContaining({
          transaction_type: 'REFUND',
          status: 'PENDING',
          agreement_id: 'agr-1',
          debt_id: 'debt-c',
          amount: 25000000,
          payment_method: 'CASH',
          refund_source_transaction_id: null,
        }),
      ]);
    });

    it('quản lý trạm trả (khác trạm nhận) nhận lại xe tìm thấy: khoản hoàn ghi cho trạm nhận lại xe', async () => {
      agreement.pickup_branch_id = 'branch-1';
      agreement.return_branch_id = 'branch-2';
      debts[0].status = 'PAID';
      payments = [
        { transaction_id: 't-debt', agreement_id: null, debt_id: 'debt-c', transaction_type: 'DEBT_PAYMENT', payment_method: 'CASH', amount: '25000000.00', status: 'SUCCESS' },
      ];
      const manager2 = {
        role: 'MANAGER',
        branch_id: 'branch-2',
        profile: { id: 'staff-m2', fullName: 'Quản lý B' },
      };
      await recover({}, manager2);
      expect(valuesOn('payment_transactions')[0]).toMatchObject({
        branch_id: 'branch-2',
        debt_id: 'debt-c',
        amount: 25000000,
      });
    });

    it('khoản bồi thường ADMIN đã hủy thì không động tới nữa', async () => {
      debts[0].status = 'CANCELLED';
      await recover();
      expect(opsOn('receivable_debts')).toEqual([]);
      expect(opsOn('payment_transactions')).toEqual([]);
    });

    it('ghi nhật ký RECOVER_VEHICLE kèm khoản bồi thường đã hủy', async () => {
      await recover();
      expect(valuesOn('audit_logs')).toEqual([
        expect.objectContaining({
          action: 'RECOVER_VEHICLE',
          entity_type: 'VEHICLE',
          entity_id: 'veh-1',
          branch_id: 'branch-1',
          before_data: { status: 'LOST' },
          after_data: {
            status: 'CLEANING',
            odometer: 12500,
            incident_id: 'inc-1',
            cancelled_compensation: 25000000,
          },
        }),
      ]);
    });

    it('ADMIN phải chọn trạm nhận xe; quản lý không nhận hộ trạm khác', async () => {
      await expect(recover({}, { role: 'ADMIN' })).rejects.toThrow('Chọn trạm nhận xe');
      await expect(recover({ branch_id: 'branch-3' })).rejects.toBeInstanceOf(ForbiddenException);
      expect(plans).toHaveLength(0);
      await recover({ branch_id: 'branch-3' }, { role: 'ADMIN' });
      expect(valuesOn('vehicles')[0]).toMatchObject({ current_branch_id: 'branch-3' });
    });

    it('ODO nhỏ hơn lúc giao, thiếu ảnh, hồ sơ không phải mất xe hoặc đã tìm thấy: 400', async () => {
      await expect(recover({ odometer: 11999 })).rejects.toThrow('ODO');
      await expect(recover({ photos: [] })).rejects.toThrow('ảnh');
      incidents[0].vehicle_found_at = hoursAgo(1);
      await expect(recover()).rejects.toThrow('đã được ghi nhận tìm thấy');
      incidents[0].vehicle_found_at = null;
      incidents[0].resolution_type = 'TERMINATE_TRIP';
      await expect(recover()).rejects.toThrow('chốt mất');
      expect(plans).toHaveLength(0);
    });

    it('STAFF không gọi được POST /incidents/:id/vehicle-found', () => {
      expect(Reflect.getMetadata(ROLES_KEY, IncidentsController.prototype.recoverVehicle)).toEqual([
        'ADMIN',
        'MANAGER',
      ]);
    });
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

    it('công nợ bồi thường ghi cho trạm đã nhận xe, dù xe đã được chuyển đi trạm khác', async () => {
      agreement.items[0].actual_return_branch_id = 'branch-1';
      await service.resolve('inc-1', { resolution_type: 'CONTINUE', compensation_amount: 700000 }, {
        role: 'ADMIN',
      });
      expect(valuesOn('receivable_debts')[0]).toMatchObject({ branch_id: 'branch-1' });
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
