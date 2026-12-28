import * as assert from 'node:assert/strict';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  NotImplementedException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ModifyBookingDto } from './dto/modify-booking.dto';
import { ExcludeAgreementGuard } from './exclude-agreement.guard';
import { RentalAgreementsController } from './rental-agreements.controller';
import { RentalAgreementsService } from './rental-agreements.service';

function createMockSupabase(initialState?: Partial<Record<string, any[]>>) {
  const db: Record<string, any[]> = {
    branches: [
      { branch_id: 'bA', branch_name: 'Trạm Đà Lạt Trung Tâm', address: '1 Lê Thị Hồng Gấm', max_capacity: 50, target_capacity_rate: 85, status: 'ACTIVE' },
      { branch_id: 'bB', branch_name: 'Trạm Bến Xe Liên Tỉnh', address: '1 Tô Hiến Thành', max_capacity: 50, target_capacity_rate: 85, status: 'ACTIVE' },
    ],
    vehicle_models: [
      { model_id: 'm-vision', model_name: 'Honda Vision', brand: 'Honda', vehicle_type: 'SCOOTER', displacement: 110, daily_rent_price: 150000, status: 'ACTIVE' },
      { model_id: 'm-airblade', model_name: 'Honda Air Blade', brand: 'Honda', vehicle_type: 'SCOOTER', displacement: 125, daily_rent_price: 200000, status: 'ACTIVE' },
      { model_id: 'm-exciter', model_name: 'Yamaha Exciter 155', brand: 'Yamaha', vehicle_type: 'MANUAL_CLUTCH', displacement: 155, daily_rent_price: 250000, status: 'ACTIVE' },
    ],
    vehicles: [
      { vehicle_id: 'v-vis-1', model_id: 'm-vision', current_branch_id: 'bA', license_plate: '49-B1 111.11', odometer: 1200, last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31', status: 'AVAILABLE' },
      { vehicle_id: 'v-ab-1', model_id: 'm-airblade', current_branch_id: 'bA', license_plate: '49-B1 222.22', odometer: 2000, last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31', status: 'AVAILABLE' },
      { vehicle_id: 'v-vis-bB', model_id: 'm-vision', current_branch_id: 'bB', license_plate: '49-B1 333.33', odometer: 800, last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31', status: 'AVAILABLE' },
    ],
    customers: [
      { customer_id: 'cust-1', full_name: 'Nguyễn Văn Thuận', phone: '0909123456', id_type: 'CCCD', id_number: '079200001234', date_of_birth: '2000-05-10', license_number: '79001122', license_class: 'A1', license_issue_date: '2025-02-01', license_expiry_date: '2035-01-01', kyc_status: 'ORIGINAL_VERIFIED', is_restricted: false },
    ],
    promotions: [
      { promotion_id: 'promo-10', code: 'FESTIVAL10', discount_type: 'PERCENTAGE', discount_value: 10, min_rental_amount: 100000, min_rental_days: 1, used_count: 0, usage_limit: 100, start_date: '2020-01-01', end_date: '2030-12-31', status: 'ACTIVE' },
    ],
    rental_agreements: [],
    rental_agreement_items: [],
    transfer_orders: [],
    transfer_order_items: [],
    receivable_debts: [],
    incident_reports: [],
    rental_item_vehicle_history: [],
    payment_transactions: [],
    audit_logs: [],
    ...(initialState || {}),
  };

  let idSeq = 1;
  const settings = {
    deposit_rate_percent: 30,
    booking_hold_minutes: 15,
    buffer_days: 1,
    late_grace_hours: 2,
    overdue_incident_hours: 24,
  };

  function buildQuery(table: string) {
    let op: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' = 'SELECT';
    const filters: ((row: any) => boolean)[] = [];
    let payload: any = null;
    let isSingle = false;

    const builder: any = {
      select() {
        return builder;
      },
      insert(data: any) {
        op = 'INSERT';
        payload = data;
        return builder;
      },
      update(data: any) {
        op = 'UPDATE';
        payload = data;
        return builder;
      },
      delete() {
        op = 'DELETE';
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: any) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      lt(col: string, val: any) {
        filters.push((r) => r[col] < val);
        return builder;
      },
      gt(col: string, val: any) {
        filters.push((r) => r[col] > val);
        return builder;
      },
      lte(col: string, val: any) {
        filters.push((r) => r[col] <= val);
        return builder;
      },
      gte(col: string, val: any) {
        filters.push((r) => r[col] >= val);
        return builder;
      },
      order() {
        return builder;
      },
      single() {
        isSingle = true;
        return builder;
      },
      maybeSingle() {
        isSingle = true;
        return builder;
      },
      then(resolve: any, reject: any) {
        try {
          const rows = db[table] || [];
          const match = (r: any) => filters.every((f) => f(r));

          if (op === 'INSERT') {
            const items = Array.isArray(payload) ? payload : [payload];
            const inserted = items.map((item) => {
              const pkMap: Record<string, string> = {
                rental_agreements: 'agreement_id',
                rental_agreement_items: 'item_id',
                payment_transactions: 'transaction_id',
                receivable_debts: 'debt_id',
                incident_reports: 'incident_id',
                rental_item_vehicle_history: 'history_id',
              };
              const pk = pkMap[table] || 'id';
              const record = {
                [pk]: item[pk] || `${table}-${idSeq++}`,
                created_at: new Date().toISOString(),
                ...item,
              };
              db[table].push(record);
              return record;
            });
            const data = isSingle ? inserted[0] : inserted;
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }

          if (op === 'UPDATE') {
            const updated: any[] = [];
            for (let i = 0; i < rows.length; i++) {
              if (match(rows[i])) {
                rows[i] = { ...rows[i], ...payload };
                updated.push(rows[i]);
              }
            }
            const data = isSingle ? updated[0] || null : updated;
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }

          if (op === 'DELETE') {
            db[table] = rows.filter((r) => !match(r));
            return Promise.resolve({ data: null, error: null }).then(resolve, reject);
          }

          const matched = rows.filter(match).map((r) => {
            if (table === 'rental_agreements') {
              return {
                ...r,
                items: db.rental_agreement_items.filter((it) => it.agreement_id === r.agreement_id),
                customer: db.customers.find((c) => c.customer_id === r.customer_id),
              };
            }
            if (table === 'rental_agreement_items') {
              return {
                ...r,
                agreement: db.rental_agreements.find((a) => a.agreement_id === r.agreement_id),
              };
            }
            return { ...r };
          });

          if (isSingle) {
            return Promise.resolve({
              data: matched[0] || null,
              error: matched[0] ? null : { message: 'Not found' },
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
        } catch (err) {
          return Promise.reject(err).then(resolve, reject);
        }
      },
    };
    return builder;
  }

  return {
    db,
    settings,
    systemSettingsService: { get: jest.fn(async () => ({ ...settings })) },
    supabaseService: {
      getClient: () => ({
        from: (table: string) => buildQuery(table),
      }),
    },
    promotionsService: {
      validateAndCalculate: async () => {
        throw new NotImplementedException();
      },
      incrementUsage: async () => {
        throw new NotImplementedException();
      },
    },
    customersService: {
      checkEligibility: async () => {
        throw new NotImplementedException();
      },
    },
  };
}

describe('RentalAgreementsService', () => {
  // Đồng hồ cố định (chỉ giả Date) để các mốc giờ nhận xe trong dữ liệu mẫu luôn ở tương lai,
  // CI chạy ngày nào cũng cho cùng kết quả (BE1-18 chặn giờ nhận xe ở quá khứ).
  const FIXED_NOW = new Date('2026-10-01T00:00:00Z');
  beforeEach(() => {
    jest.useFakeTimers({
      now: FIXED_NOW,
      doNotFake: [
        'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame',
        'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate',
        'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout',
      ],
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns alternative models and alternative branches when requested quantity exceeds available slots', async () => {
    const mock = createMockSupabase();
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    // Branch bA only has 1 Honda Vision, request 2 -> available: false, suggests Air Blade at bA and Vision at bB
    const res = await service.checkModelAvailability(
      'bA',
      'm-vision',
      '2026-11-10T08:00:00Z',
      '2026-11-12T18:00:00Z',
      1,
    );
    assert.equal(res.available, true);
    assert.equal(res.remainingSlots, 1);

    const resShortage = await service.checkModelAvailability(
      'bA',
      'm-vision',
      '2026-11-10T08:00:00Z',
      '2026-11-12T18:00:00Z',
      2,
    );
    assert.equal(resShortage.available, false);
    assert.ok(resShortage.alternatives);
    assert.ok(
      resShortage.alternatives.alternativeModels.some((m: any) => m.model_id === 'm-airblade'),
    );
  });

  it('creates ONLINE booking with 15m lock + 30% deposit + best holiday promo, and WALK_IN immediate checkout without 15m lock', async () => {
    const mock = createMockSupabase();
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    // 1. Online booking (2 days * 150,000 = 300,000; auto 10% FESTIVAL10 = 30,000 discount -> net 270,000; deposit 30% = 81,000)
    const onlineBooking = await service.createBooking({
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2026-11-10T08:00:00Z',
      expected_return_at: '2026-11-12T08:00:00Z',
      items: [{ model_id: 'm-vision' }],
    });
    assert.equal(onlineBooking.total_rental_amount, 300000);
    assert.equal(onlineBooking.discount_amount, 30000);
    assert.equal(onlineBooking.deposit_amount, 81000);
    assert.equal(onlineBooking.remaining_amount, 189000);
    assert.ok(onlineBooking.booking_expires_at);

    // 2. Walk-in immediate checkout at bA for Air Blade
    const walkIn = await service.createBooking({
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2026-11-10T08:00:00Z',
      expected_return_at: '2026-11-11T08:00:00Z',
      rental_channel: 'WALK_IN',
      immediate_checkout: true,
      items: [{ model_id: 'm-airblade', vehicle_id: 'v-ab-1' }],
    });
    assert.equal(walkIn.deposit_amount, 0);
    assert.equal(walkIn.booking_expires_at, null);
    assert.equal(walkIn.status, 'CONFIRMED');
  });

  it('rejects post-2025 A1 license customer from booking 155cc Exciter', async () => {
    const mock = createMockSupabase();
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    await assert.rejects(
      () =>
        service.createBooking({
          customer_id: 'cust-1',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          expected_pickup_at: '2026-11-10T08:00:00Z',
          expected_return_at: '2026-11-12T08:00:00Z',
          items: [{ model_id: 'm-exciter' }],
        }),
      BadRequestException,
    );
  });

  it('modifies booking excluding self from demand and retains paid deposit when rental price decreases', async () => {
    const mock = createMockSupabase();
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    const created = await service.createBooking({
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2026-11-10T08:00:00Z',
      expected_return_at: '2026-11-14T08:00:00Z', // 4 days * 150k = 600k -> -10% = 540k -> deposit = 162k
      items: [{ model_id: 'm-vision' }],
    });
    await service.confirmDeposit(created.agreement_id);

    // Modify from 4 days down to 2 days on the ONLY Vision at bA (must not self-conflict, and must keep 162k deposit!)
    const modified = await service.modifyBooking(created.agreement_id, {
      expected_pickup_at: '2026-11-10T08:00:00Z',
      expected_return_at: '2026-11-12T08:00:00Z',
    });
    assert.equal(modified.deposit_amount, 162000);
    assert.equal(modified.additional_deposit_required, 0);
    assert.equal(modified.remaining_amount, 270000 - 162000);
  });

  it('extends active rental checking insurance and maintenance ODO and warns on upcoming slot shortage', async () => {
    const mock = createMockSupabase({
      rental_agreements: [
        {
          agreement_id: 'ag-active',
          customer_id: 'cust-1',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          expected_pickup_at: '2026-11-01T08:00:00Z',
          expected_return_at: '2026-11-03T18:00:00Z',
          total_rental_amount: 300000,
          discount_amount: 0,
          deposit_amount: 90000,
          remaining_amount: 0,
          payment_status: 'FULLY_PAID',
          status: 'CHECKED_OUT',
          buffer_days: 1,
        },
        {
          agreement_id: 'ag-upcoming',
          customer_id: 'cust-1',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          expected_pickup_at: '2026-11-05T08:00:00Z',
          expected_return_at: '2026-11-06T18:00:00Z',
          total_rental_amount: 150000,
          discount_amount: 0,
          deposit_amount: 45000,
          remaining_amount: 105000,
          payment_status: 'DEPOSITED',
          status: 'CONFIRMED',
          buffer_days: 1,
        },
      ],
      rental_agreement_items: [
        {
          item_id: 'item-active',
          agreement_id: 'ag-active',
          model_id: 'm-vision',
          vehicle_id: 'v-vis-1',
          daily_price: 150000,
          rental_days: 2,
          discount_amount: 0,
          status: 'CHECKED_OUT',
          penalty_amount: 0,
        },
        {
          item_id: 'item-upcoming',
          agreement_id: 'ag-upcoming',
          model_id: 'm-vision',
          vehicle_id: null,
          daily_price: 150000,
          rental_days: 1,
          discount_amount: 0,
          status: 'RESERVED',
          penalty_amount: 0,
        },
      ],
    });
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    // Extending to Nov 5 causes a buffer conflict with ag-upcoming -> allowed with shortageWarning: true
    const ext = await service.extendRental('ag-active', {
      new_expected_return_at: '2026-11-05T18:00:00Z',
    });
    assert.equal(ext.additional_rental_amount, 300000);
    assert.equal(ext.shortageWarning, true);
    // BE1-23: không còn câu 'quản lý đã được thông báo' khi không có gì được gửi
    assert.ok(!ext.message.includes('đã được thông báo'));

    // If vehicle is at maintenance ODO threshold (default 2000km when interval is unset), extending is blocked
    mock.db.vehicles[0].maintenance_interval_km = null as any;
    mock.db.vehicles[0].odometer = 2000;
    await assert.rejects(
      () =>
        service.extendRental('ag-active', {
          new_expected_return_at: '2026-11-06T18:00:00Z',
        }),
      ConflictException,
    );
  });

  it('cancels booking with 100% deposit refund for CUSTOMER_CANCELLED and 0 refund for NO_SHOW', async () => {
    const mock = createMockSupabase();
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    const b1 = await service.createBooking({
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2026-11-10T08:00:00Z',
      expected_return_at: '2026-11-12T08:00:00Z',
      items: [{ model_id: 'm-vision' }],
    });
    await service.confirmDeposit(b1.agreement_id);
    const cancel1 = await service.cancelBooking(
      b1.agreement_id,
      'Đổi lịch trình',
      'CUSTOMER_CANCELLED',
    );
    assert.equal(cancel1.refund_amount, b1.deposit_amount);

    const b2 = await service.createBooking({
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2026-11-15T08:00:00Z',
      expected_return_at: '2026-11-17T08:00:00Z',
      items: [{ model_id: 'm-vision' }],
    });
    await service.confirmDeposit(b2.agreement_id);
    const cancel2 = await service.cancelBooking(b2.agreement_id, 'Khách không đến', 'NO_SHOW');
    assert.equal(cancel2.refund_amount, 0);
  });

  it('refunds what the customer actually paid when cancelling a FULLY_PAID agreement', async () => {
    const makeState = (extraTx: any[] = []) => ({
      rental_agreements: [
        {
          agreement_id: 'ag-fp',
          customer_id: 'cust-1',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          expected_pickup_at: '2026-12-20T08:00:00Z',
          expected_return_at: '2026-12-22T08:00:00Z',
          status: 'CONFIRMED',
          payment_status: 'FULLY_PAID',
          total_rental_amount: 300000,
          deposit_amount: 100000,
          remaining_amount: 0,
        },
      ],
      rental_agreement_items: [
        { item_id: 'it-fp', agreement_id: 'ag-fp', model_id: 'm-vision', vehicle_id: 'v-vis-1', status: 'RESERVED' },
      ],
      payment_transactions: [
        { transaction_id: 't-dep', agreement_id: 'ag-fp', transaction_type: 'DEPOSIT', amount: 100000, status: 'SUCCESS' },
        { transaction_id: 't-rent', agreement_id: 'ag-fp', transaction_type: 'RENTAL_PAYMENT', amount: 200000, status: 'SUCCESS' },
        ...extraTx,
      ],
    });
    const build = (extraTx: any[] = []) => {
      const mock = createMockSupabase(makeState(extraTx));
      mock.db.vehicles[0].status = 'RESERVED';
      const service = new RentalAgreementsService(
        mock.supabaseService as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
      return { mock, service };
    };
    const refunds = (mock: any) =>
      mock.db.payment_transactions.filter((t: any) => t.transaction_type === 'REFUND');

    // Khách tự huỷ / lỗi công ty: hoàn đủ cọc + tiền thuê đã trả
    const a = build();
    const r1 = await a.service.cancelBooking('ag-fp', 'Đổi lịch', 'CUSTOMER_CANCELLED');
    assert.equal(r1.refund_amount, 300000);
    assert.equal(refunds(a.mock)[0].amount, 300000);
    assert.equal(a.mock.db.vehicles[0].status, 'AVAILABLE');
    assert.equal(a.mock.db.rental_agreements[0].status, 'CANCELLED');
    // Huỷ lần hai không hoàn tiền thêm
    await assert.rejects(() => a.service.cancelBooking('ag-fp', 'lại', 'CUSTOMER_CANCELLED'), BadRequestException);
    assert.equal(refunds(a.mock).length, 1);

    // Không đến nhận xe: mất cọc nhưng vẫn được hoàn phần tiền thuê đã trả
    const b = build();
    const r2 = await b.service.cancelBooking('ag-fp', 'Khách không đến', 'NO_SHOW');
    assert.equal(r2.refund_amount, 200000);
    assert.equal(r2.forfeited_amount, 100000);

    // Tiền thuê đã bị đảo (REVERSAL) thì không hoàn lần nữa
    const c = build([
      {
        transaction_id: 't-rev',
        agreement_id: 'ag-fp',
        transaction_type: 'REVERSAL',
        related_transaction_id: 't-rent',
        amount: 200000,
        status: 'SUCCESS',
      },
    ]);
    const r3 = await c.service.cancelBooking('ag-fp', 'Đổi lịch', 'CUSTOMER_CANCELLED');
    assert.equal(r3.refund_amount, 100000);
  });

  it('BE1-17: cancellation refund waits as PENDING until staff confirm the transfer, and counts against what was paid', async () => {
    const mock = createMockSupabase({
      rental_agreements: [
        {
          agreement_id: 'ag-pr', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
          expected_pickup_at: '2099-01-10T01:00:00Z', expected_return_at: '2099-01-12T01:00:00Z',
          status: 'CONFIRMED', payment_status: 'DEPOSITED', total_rental_amount: 300000,
          discount_amount: 0, deposit_amount: 100000, remaining_amount: 200000,
        },
      ],
      rental_agreement_items: [
        { item_id: 'it-pr', agreement_id: 'ag-pr', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, status: 'RESERVED' },
      ],
      payment_transactions: [
        { transaction_id: 't-dep', agreement_id: 'ag-pr', transaction_type: 'DEPOSIT', amount: 100000, status: 'SUCCESS' },
        { transaction_id: 't-rent', agreement_id: 'ag-pr', transaction_type: 'RENTAL_PAYMENT', amount: 200000, status: 'SUCCESS' },
        // Khoản hoàn 50.000 do khách trả dư qua VNPAY đang chờ nhân viên chuyển khoản
        { transaction_id: 't-over', agreement_id: 'ag-pr', transaction_type: 'REFUND', amount: 50000, status: 'PENDING' },
      ],
    });
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    const res = await service.cancelBooking('ag-pr', 'Đổi lịch', 'CUSTOMER_CANCELLED');

    // 300.000 đã thu, 50.000 đã hứa hoàn: chỉ còn 250.000 để hoàn khi hủy
    assert.equal(res.refund_amount, 250000);
    const refund = mock.db.payment_transactions.find(
      (t: any) => t.transaction_type === 'REFUND' && t.transaction_id !== 't-over',
    );
    assert.equal(refund.amount, 250000);
    assert.equal(refund.status, 'PENDING');
  });

  describe('hủy do hết hạn giữ chỗ (DEPOSIT_EXPIRED) chỉ áp dụng cho đơn còn chờ cọc', () => {
    const build = (agreement: any) => {
      const mock = createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-exp', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
            expected_pickup_at: '2099-01-10T01:00:00Z', expected_return_at: '2099-01-12T01:00:00Z',
            total_rental_amount: 300000, discount_amount: 0, deposit_amount: 90000, remaining_amount: 210000,
            ...agreement,
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-exp', agreement_id: 'ag-exp', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, status: 'RESERVED' },
        ],
        payment_transactions: agreement.status === 'CONFIRMED'
          ? [{ transaction_id: 't-dep', agreement_id: 'ag-exp', transaction_type: 'DEPOSIT', amount: 90000, status: 'SUCCESS' }]
          : [],
      });
      const service = new RentalAgreementsService(
        mock.supabaseService as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
      return { mock, service };
    };

    it('đơn vừa được xác nhận cọc (CONFIRMED) thì job không hủy được, khách giữ cọc', async () => {
      const { mock, service } = build({
        status: 'CONFIRMED', payment_status: 'DEPOSITED', booking_expires_at: null,
      });
      await assert.rejects(
        () => service.cancelBooking('ag-exp', 'Auto-canceled', 'DEPOSIT_EXPIRED'),
        ConflictException,
      );
      assert.equal(mock.db.rental_agreements[0].status, 'CONFIRMED');
      assert.equal(mock.db.payment_transactions.filter((t: any) => t.transaction_type === 'REFUND').length, 0);
    });

    it('đơn chờ cọc nhưng chưa tới hạn giữ chỗ thì không hủy', async () => {
      const { mock, service } = build({
        status: 'PENDING_DEPOSIT', payment_status: 'UNPAID',
        booking_expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      });
      await assert.rejects(
        () => service.cancelBooking('ag-exp', 'Auto-canceled', 'DEPOSIT_EXPIRED'),
        ConflictException,
      );
      assert.equal(mock.db.rental_agreements[0].status, 'PENDING_DEPOSIT');
    });

    it('đơn chờ cọc đã quá hạn thì hủy như cũ', async () => {
      const { mock, service } = build({
        status: 'PENDING_DEPOSIT', payment_status: 'UNPAID',
        booking_expires_at: new Date(Date.now() - 60 * 1000).toISOString(),
      });
      const res = await service.cancelBooking('ag-exp', 'Auto-canceled', 'DEPOSIT_EXPIRED');
      assert.equal(res.refund_amount, 0);
      assert.equal(mock.db.rental_agreements[0].status, 'CANCELLED');
      assert.equal(mock.db.rental_agreements[0].cancel_reason, 'DEPOSIT_EXPIRED');
    });
  });

  it('blocks cancelling an agreement after the vehicle was handed over (CHECKED_OUT / INCIDENT_PROCESSING)', async () => {
    for (const status of ['CHECKED_OUT', 'INCIDENT_PROCESSING']) {
      const mock = createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-out',
            customer_id: 'cust-1',
            pickup_branch_id: 'bA',
            return_branch_id: 'bA',
            expected_pickup_at: '2026-11-01T08:00:00Z',
            expected_return_at: '2026-11-03T08:00:00Z',
            status,
            payment_status: 'FULLY_PAID',
            deposit_amount: 100000,
          },
        ],
        rental_agreement_items: [
          {
            item_id: 'it-out',
            agreement_id: 'ag-out',
            model_id: 'm-vision',
            vehicle_id: 'v-vis-1',
            status: 'CHECKED_OUT',
            actual_pickup_at: '2026-11-01T08:05:00Z',
          },
        ],
      });
      mock.db.vehicles[0].status = 'RENTED';
      const service = new RentalAgreementsService(
        mock.supabaseService as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );

      await assert.rejects(
        () =>
          service.cancelBooking('ag-out', 'huỷ', 'CUSTOMER_CANCELLED', {
            role: 'CUSTOMER',
            profile: { id: 'cust-1' },
          }),
        BadRequestException,
      );
      await assert.rejects(() => service.cancelBooking('ag-out', 'huỷ', 'COMPANY_FAULT'), BadRequestException);
      assert.equal(mock.db.vehicles[0].status, 'RENTED');
      assert.equal(mock.db.rental_agreements[0].status, status);
      assert.equal(mock.db.payment_transactions.length, 0);
    }
  });

  it('swaps vehicle to higher-tier model without increasing customer daily_price and evaluates >24h overdue as LOST incident', async () => {
    const mock = createMockSupabase({
      rental_agreements: [
        {
          agreement_id: 'ag-swap',
          customer_id: 'cust-1',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          expected_pickup_at: '2026-11-01T08:00:00Z',
          expected_return_at: '2026-11-02T18:00:00Z',
          total_rental_amount: 150000,
          discount_amount: 0,
          deposit_amount: 45000,
          remaining_amount: 0,
          payment_status: 'FULLY_PAID',
          status: 'CHECKED_OUT',
        },
      ],
      rental_agreement_items: [
        {
          item_id: 'item-swap',
          agreement_id: 'ag-swap',
          model_id: 'm-vision',
          vehicle_id: 'v-vis-1',
          daily_price: 150000,
          rental_days: 1,
          discount_amount: 0,
          status: 'CHECKED_OUT',
          penalty_amount: 0,
        },
      ],
    });
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    // Swap Vision (150k) -> Air Blade (200k) due to breakdown: daily_price stays 150k, old vehicle -> MAINTENANCE
    const swapRes = await service.swapVehicle('ag-swap', {
      item_id: 'item-swap',
      new_vehicle_id: 'v-ab-1',
      mark_old_vehicle_maintenance: true,
    });
    assert.equal(swapRes.daily_price, 150000);
    assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')?.status, 'MAINTENANCE');
    assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-ab-1')?.status, 'RENTED');

    // Evaluate overdue at 2026-11-05 (>24h past the agreed return time + 2h grace) -> INCIDENT_PROCESSING
    // + hồ sơ sự cố tự tạo; xe chưa bị đánh dấu LOST (BE1-20)
    const evalRes = await service.evaluateOverdueAndIncidents({
      nowIso: '2026-11-05T12:00:00Z',
    });
    assert.equal(evalRes.incidentAgreements.length, 1);
    assert.equal(mock.db.rental_agreements[0].status, 'INCIDENT_PROCESSING');
    assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-ab-1')?.status, 'RENTED');
    assert.equal(mock.db.incident_reports.length, 1);
  });

  it('swapVehicle sends all writes as one plan with the replacement vehicle guarded first', async () => {
    const mock = createMockSupabase({
      rental_agreements: [
        {
          agreement_id: 'ag-sw2',
          customer_id: 'cust-1',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          status: 'INCIDENT_PROCESSING',
        },
      ],
      rental_agreement_items: [
        { item_id: 'item-sw2', agreement_id: 'ag-sw2', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, status: 'CHECKED_OUT' },
      ],
    });
    mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'RENTED';
    const rpcCalls: any[] = [];
    const baseClient = mock.supabaseService.getClient();
    const service = new RentalAgreementsService(
      {
        getClient: () => ({
          ...baseClient,
          rpc: async (_fn: string, args: any) => {
            rpcCalls.push(args.p_ops);
            return { data: [], error: null };
          },
        }),
      } as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    await service.swapVehicle('ag-sw2', { item_id: 'item-sw2', new_vehicle_id: 'v-ab-1' });

    assert.equal(rpcCalls.length, 1);
    const ops = rpcCalls[0];
    assert.deepEqual(ops[0].match, { vehicle_id: 'v-ab-1', status: 'AVAILABLE' });
    assert.equal(ops[0].min_rows, 1);
    assert.deepEqual(
      ops.map((o: any) => `${o.table}:${JSON.stringify(o.values)}`),
      [
        'vehicles:{"status":"RENTED"}',
        'rental_agreement_items:{"vehicle_id":"v-ab-1","model_id":"m-airblade","checkout_odometer":2000}',
        'vehicles:{"status":"MAINTENANCE"}',
        // BE1-24: lưu đoạn khách giữ xe cũ trong cùng kế hoạch
        'rental_item_vehicle_history:{"agreement_id":"ag-sw2","item_id":"item-sw2","vehicle_id":"v-vis-1","started_at":"2026-10-01T00:00:00.000Z","ended_at":"2026-10-01T00:00:00.000Z","start_odometer":null,"end_odometer":null,"reason":null}',
        'rental_agreements:{"status":"CHECKED_OUT"}',
      ],
    );
    // Không có lệnh ghi nào chạy ngoài transaction
    assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-ab-1')?.status, 'AVAILABLE');
    assert.equal(mock.db.rental_agreement_items[0].vehicle_id, 'v-vis-1');
  });

  it('swapVehicle without the RPC stops with 409 and leaves the item when the replacement vehicle was taken meanwhile', async () => {
    const mock = createMockSupabase({
      rental_agreements: [
        { agreement_id: 'ag-sw3', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA', status: 'CHECKED_OUT' },
      ],
      rental_agreement_items: [
        { item_id: 'item-sw3', agreement_id: 'ag-sw3', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, status: 'CHECKED_OUT' },
      ],
    });
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );
    const { ops } = await service.prepareSwapVehicle('ag-sw3', { item_id: 'item-sw3', new_vehicle_id: 'v-ab-1' });
    // Một đơn khác giành mất xe sau bước kiểm tra
    mock.db.vehicles.find((v) => v.vehicle_id === 'v-ab-1')!.status = 'RESERVED';

    const { applyWritePlan } = await import('../../core/supabase/write-plan');
    await assert.rejects(() => applyWritePlan(mock.supabaseService.getClient(), ops), ConflictException);
    assert.equal(mock.db.rental_agreement_items[0].vehicle_id, 'v-vis-1');
    assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')?.status, 'AVAILABLE');
  });

  it('prepareSwapVehicle kiểm tra hạng mục vẫn còn CHECKED_OUT lúc ghi (tránh đè xe vừa trả)', async () => {
    const mock = createMockSupabase({
      rental_agreements: [
        { agreement_id: 'ag-sw4', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA', status: 'CHECKED_OUT' },
      ],
      rental_agreement_items: [
        { item_id: 'item-sw4', agreement_id: 'ag-sw4', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, status: 'CHECKED_OUT' },
      ],
    });
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );
    const { ops } = await service.prepareSwapVehicle('ag-sw4', { item_id: 'item-sw4', new_vehicle_id: 'v-ab-1' });
    const itemOp = ops.find((o) => o.op === 'update' && o.table === 'rental_agreement_items') as any;
    assert.equal(itemOp.match.status, 'CHECKED_OUT');
    assert.equal(itemOp.min_rows, 1);
  });

  it('đổi xe trước lúc giao: xe vừa được giao ở quầy khác thì 409, không đè lên xe khách đang cầm', async () => {
    const mock = createMockSupabase({
      rental_agreements: [
        { agreement_id: 'ag-sw5', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA', status: 'CONFIRMED' },
      ],
      rental_agreement_items: [
        { item_id: 'item-sw5', agreement_id: 'ag-sw5', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, status: 'RESERVED' },
      ],
    });
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );
    const { ops } = await service.prepareSwapVehicle('ag-sw5', { item_id: 'item-sw5', new_vehicle_id: 'v-ab-1' });
    mock.db.rental_agreement_items[0].status = 'CHECKED_OUT';

    const { applyWritePlan } = await import('../../core/supabase/write-plan');
    await assert.rejects(() => applyWritePlan(mock.supabaseService.getClient(), ops), ConflictException);
    assert.equal(mock.db.rental_agreement_items[0].vehicle_id, 'v-vis-1');
  });

  describe('BE1-16: swapping a vehicle mid-trip records the new odometer and checks the new vehicle', () => {
    function outAgreement(mock: ReturnType<typeof createMockSupabase>) {
      return new RentalAgreementsService(
        mock.supabaseService as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
    }
    const base = () =>
      createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-trip',
            customer_id: 'cust-1',
            pickup_branch_id: 'bA',
            return_branch_id: 'bA',
            expected_pickup_at: '2027-01-10T01:00:00Z',
            expected_return_at: '2027-01-12T01:00:00Z',
            status: 'CHECKED_OUT',
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-trip', agreement_id: 'ag-trip', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, rental_days: 2, checkout_odometer: 5000, status: 'CHECKED_OUT' },
        ],
      });

    it('sets checkout_odometer to the replacement vehicle reading, so a lower-ODO vehicle can be returned', async () => {
      const mock = base();
      const veh = (id: string) => mock.db.vehicles.find((v) => v.vehicle_id === id)!;
      veh('v-vis-1').status = 'RENTED';
      veh('v-ab-1').odometer = 2000; // lower than the 5000 km the first vehicle left with

      await outAgreement(mock).swapVehicle('ag-trip', { item_id: 'it-trip', new_vehicle_id: 'v-ab-1' });

      const item = mock.db.rental_agreement_items[0];
      assert.equal(item.vehicle_id, 'v-ab-1');
      assert.equal(item.checkout_odometer, 2000);
      // Check-in requires checkin_odometer >= checkout_odometer: a 2100 km reading now passes
      assert.ok(2100 >= item.checkout_odometer);
    });

    it('refuses a replacement at another branch or whose insurance ends before the return date', async () => {
      const mock = base();
      const veh = (id: string) => mock.db.vehicles.find((v) => v.vehicle_id === id)!;
      veh('v-vis-1').status = 'RENTED';
      const service = outAgreement(mock);

      // v-vis-bB sits at branch bB, not at the agreement's branches
      await assert.rejects(
        () => service.swapVehicle('ag-trip', { item_id: 'it-trip', new_vehicle_id: 'v-vis-bB' }),
        BadRequestException,
      );

      veh('v-ab-1').insurance_expiry_date = '2027-01-11';
      await assert.rejects(
        () => service.swapVehicle('ag-trip', { item_id: 'it-trip', new_vehicle_id: 'v-ab-1' }),
        BadRequestException,
      );
      assert.equal(mock.db.rental_agreement_items[0].vehicle_id, 'v-vis-1');
      assert.equal(veh('v-ab-1').status, 'AVAILABLE');
    });

    it('không đổi xe cho hạng mục đã trả của hợp đồng còn xe khác ở ngoài (NV-01)', async () => {
      const mock = base();
      mock.db.rental_agreement_items[0].status = 'CHECKED_IN';
      await assert.rejects(
        () => outAgreement(mock).swapVehicle('ag-trip', { item_id: 'it-trip', new_vehicle_id: 'v-ab-1' }),
        /đã được trả/,
      );
      assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-ab-1')!.status, 'AVAILABLE');
    });

    it('does not set a checkout odometer when swapping before pickup', async () => {
      const mock = base();
      mock.db.rental_agreements[0].status = 'CONFIRMED';
      Object.assign(mock.db.rental_agreement_items[0], { status: 'RESERVED', checkout_odometer: null });
      mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'RESERVED';

      await outAgreement(mock).swapVehicle('ag-trip', { item_id: 'it-trip', new_vehicle_id: 'v-ab-1' });
      assert.equal(mock.db.rental_agreement_items[0].checkout_odometer, null);
    });
  });

  it('enforces CUSTOMER ownership on findAll, findOne, and cancelBooking (BE1-08)', async () => {
    const mock = createMockSupabase({
      rental_agreements: [
        {
          agreement_id: 'ag-c1',
          customer_id: 'cust-1',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          expected_pickup_at: '2026-11-01T08:00:00Z',
          expected_return_at: '2026-11-02T18:00:00Z',
          status: 'CONFIRMED',
          payment_status: 'DEPOSITED',
          deposit_amount: 100000,
          created_at: '2026-10-30T08:00:00Z',
        },
        {
          agreement_id: 'ag-c2',
          customer_id: 'cust-2',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          expected_pickup_at: '2026-11-01T08:00:00Z',
          expected_return_at: '2026-11-02T18:00:00Z',
          status: 'CONFIRMED',
          payment_status: 'DEPOSITED',
          deposit_amount: 100000,
          created_at: '2026-10-30T08:00:00Z',
        },
      ],
    });
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    const cust1User = { role: 'CUSTOMER', profile: { id: 'cust-1' } };
    const staffUser = { role: 'STAFF', branch_id: 'bA', profile: { id: 'staff-1' } };

    // CUSTOMER findAll auto-scopes to own agreements
    const ownList = await service.findAll({}, cust1User);
    assert.deepEqual(
      ownList.map((a) => a.agreement_id),
      ['ag-c1'],
    );

    // CUSTOMER passing another customerId -> 403 Forbidden
    await assert.rejects(
      () => service.findAll({ customerId: 'cust-2' }, cust1User),
      ForbiddenException,
    );

    // CUSTOMER reading or cancelling another customer's agreement -> 403 Forbidden
    await assert.rejects(() => service.findOne('ag-c2', cust1User), ForbiddenException);
    await assert.rejects(
      () => service.cancelBooking('ag-c2', 'hack', 'COMPANY_FAULT', cust1User),
      ForbiddenException,
    );

    // CUSTOMER reading own agreement succeeds; STAFF reading any agreement succeeds
    const ownDetail = await service.findOne('ag-c1', cust1User);
    assert.equal(ownDetail.agreement_id, 'ag-c1');
    const staffDetail = await service.findOne('ag-c2', staffUser);
    assert.equal(staffDetail.agreement_id, 'ag-c2');
  });
  it('[NV-03] chi tiết đơn trả refunds[]: khoản chờ hoàn và đã hoàn, bỏ khoản đã đảo hoặc hỏng, không lộ lời VNPAY', async () => {
    const refund = (id: string, over: Record<string, any> = {}) => ({
      transaction_id: id, agreement_id: 'ag-r', transaction_type: 'REFUND', payment_method: 'CASH', amount: 100000, status: 'PENDING',
      provider_message: 'nội bộ', created_by: 'mgr-1', created_at: '2026-10-30T08:00:00Z', ...over,
    });
    const mock = createMockSupabase({
      rental_agreements: [{ agreement_id: 'ag-r', customer_id: 'cust-1', status: 'CANCELLED' }],
      payment_transactions: [
        refund('r-late', { amount: 200000, status: 'SUCCESS', created_at: '2026-10-31T08:00:00Z' }),
        refund('r-vnpay', { payment_method: 'VNPAY', amount: 300000 }),
        refund('r-failed', { status: 'FAILED' }),
        refund('r-reversed', { status: 'SUCCESS' }),
        refund('rev-1', { transaction_type: 'REVERSAL', status: 'SUCCESS', related_transaction_id: 'r-reversed' }),
        refund('deposit', { transaction_type: 'DEPOSIT', status: 'SUCCESS' }),
        refund('r-other', { agreement_id: 'ag-khac' }),
      ],
    });
    const service = new RentalAgreementsService(mock.supabaseService as any, mock.promotionsService as any, mock.customersService as any, mock.systemSettingsService as any);

    const detail = await service.findOne('ag-r', { role: 'CUSTOMER', profile: { id: 'cust-1' } });
    assert.deepEqual(detail.refunds, [
      { transaction_id: 'r-vnpay', amount: 300000, payment_method: 'VNPAY', status: 'PENDING' },
      { transaction_id: 'r-late', amount: 200000, payment_method: 'CASH', status: 'SUCCESS' },
    ]);
  });
  it('enforces booking permissions: CUSTOMER books only for self online, STAFF only at own branch (AGREEMENT-01)', async () => {
    const mock = createMockSupabase();
    const service = new RentalAgreementsService(
      mock.supabaseService as any,
      mock.promotionsService as any,
      mock.customersService as any,
      mock.systemSettingsService as any,
    );

    const baseDto = {
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2026-11-10T08:00:00Z',
      expected_return_at: '2026-11-11T08:00:00Z',
      items: [{ model_id: 'm-vision' }],
    };
    const cust1User = { role: 'CUSTOMER', profile: { id: 'cust-1' } };
    const cust2User = { role: 'CUSTOMER', profile: { id: 'cust-2' } };
    const staffA = { role: 'STAFF', branch_id: 'bA', profile: { id: 'staff-a' } };
    const staffB = { role: 'STAFF', branch_id: 'bB', profile: { id: 'staff-b' } };

    // CUSTOMER booking for another customer -> 403
    await assert.rejects(() => service.createBooking(baseDto, cust2User), ForbiddenException);

    // CUSTOMER cannot use Walk-in immediate checkout (no deposit) or pick a physical vehicle
    await assert.rejects(
      () =>
        service.createBooking(
          { ...baseDto, rental_channel: 'WALK_IN', immediate_checkout: true },
          cust1User,
        ),
      ForbiddenException,
    );
    await assert.rejects(
      () =>
        service.createBooking(
          { ...baseDto, items: [{ model_id: 'm-vision', vehicle_id: 'v-vis-1' }] },
          cust1User,
        ),
      ForbiddenException,
    );

    // Unknown role (no linked profile) -> 403
    await assert.rejects(
      () => service.createBooking(baseDto, { role: 'authenticated' } as any),
      ForbiddenException,
    );

    // STAFF at another branch cannot create a booking picking up at bA
    await assert.rejects(
      () =>
        service.createBooking(
          {
            ...baseDto,
            rental_channel: 'WALK_IN',
            immediate_checkout: true,
            items: [{ model_id: 'm-airblade', vehicle_id: 'v-ab-1' }],
          },
          staffB,
        ),
      ForbiddenException,
    );
    assert.equal(mock.db.rental_agreements.length, 0);

    // CUSTOMER booking for self online succeeds with 15m lock
    const own = await service.createBooking(baseDto, cust1User);
    assert.equal(own.status, 'PENDING_DEPOSIT');
    assert.ok(own.booking_expires_at);

    // STAFF at own branch can create a Walk-in immediate checkout for a customer
    const walkIn = await service.createBooking(
      {
        ...baseDto,
        rental_channel: 'WALK_IN',
        immediate_checkout: true,
        items: [{ model_id: 'm-airblade', vehicle_id: 'v-ab-1' }],
      },
      staffA,
    );
    assert.equal(walkIn.status, 'CONFIRMED');
  });
  describe('BE1-11: write results are checked and cancelled bookings stay cancelled', () => {
    function newService(mock: ReturnType<typeof createMockSupabase>, client?: any) {
      return new RentalAgreementsService(
        (client ? { getClient: () => client } : mock.supabaseService) as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
    }

    /** Client whose reads of `table` fail, as with a wrong Supabase key. */
    function failingReadClient(mock: ReturnType<typeof createMockSupabase>, table: string) {
      const base = mock.supabaseService.getClient();
      return {
        from: (t: string) => {
          const b = base.from(t);
          if (t !== table) return b;
          const failing: any = {
            select: () => failing,
            eq: () => failing,
            in: () => failing,
            single: () => failing,
            maybeSingle: () => failing,
            order: () => failing,
            then: (res: any, rej: any) =>
              Promise.resolve({ data: null, error: { message: 'Invalid API key' } }).then(res, rej),
          };
          return failing;
        },
      };
    }

    /** Client whose updates on `table` fail. */
    function failingUpdateClient(mock: ReturnType<typeof createMockSupabase>, table: string) {
      const base = mock.supabaseService.getClient();
      return {
        from: (t: string) => {
          const b = base.from(t);
          if (t === table) {
            b.update = () => {
              const failing: any = {
                eq: () => failing,
                neq: () => failing,
                in: () => failing,
                is: () => failing,
                select: () => failing,
                then: (res: any, rej: any) =>
                  Promise.resolve({ data: null, error: { message: 'db write failed' } }).then(res, rej),
              };
              return failing;
            };
          }
          return b;
        },
      };
    }

    /** Client that runs `beforeWrite` just before the first update on `table` (a concurrent change). */
    function raceClient(mock: ReturnType<typeof createMockSupabase>, table: string, beforeWrite: () => void) {
      const base = mock.supabaseService.getClient();
      let fired = false;
      return {
        from: (t: string) => {
          const b = base.from(t);
          if (t === table) {
            const origUpdate = b.update;
            b.update = (data: any) => {
              if (!fired) {
                fired = true;
                beforeWrite();
              }
              return origUpdate(data);
            };
          }
          return b;
        },
      };
    }

    const pendingAgreement = (overrides: any = {}) => ({
      agreement_id: 'ag-p',
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2027-01-10T01:00:00Z',
      expected_return_at: '2027-01-12T01:00:00Z',
      total_rental_amount: 300000,
      discount_amount: 0,
      deposit_amount: 90000,
      remaining_amount: 300000,
      payment_status: 'UNPAID',
      status: 'PENDING_DEPOSIT',
      promotion_id: 'promo-10',
      ...overrides,
    });

    it('reports a database error instead of "no vehicles" when availability reads fail', async () => {
      const mock = createMockSupabase();
      const service = newService(mock, failingReadClient(mock, 'vehicles'));
      await assert.rejects(
        () => service.checkModelAvailability('bA', 'm-vision', '2027-01-10T01:00:00Z', '2027-01-12T01:00:00Z'),
        ServiceUnavailableException,
      );
    });

    it('confirmDeposit does not bring back a booking that the scheduler cancelled meanwhile', async () => {
      const mock = createMockSupabase({ rental_agreements: [pendingAgreement()] });
      const service = newService(
        mock,
        raceClient(mock, 'rental_agreements', () => {
          mock.db.rental_agreements[0].status = 'CANCELLED';
        }),
      );

      await assert.rejects(() => service.confirmDeposit('ag-p'), ConflictException);
      assert.equal(mock.db.rental_agreements[0].status, 'CANCELLED');
      assert.equal(mock.db.rental_agreements[0].payment_status, 'UNPAID');
      assert.equal(mock.db.promotions[0].used_count, 0);
    });

    it('confirmRentalPayment fails when the write fails and refuses cancelled bookings', async () => {
      const mock = createMockSupabase({ rental_agreements: [pendingAgreement({ status: 'CONFIRMED' })] });
      await assert.rejects(
        () => newService(mock, failingUpdateClient(mock, 'rental_agreements')).confirmRentalPayment('ag-p', 100000),
        BadRequestException,
      );
      assert.equal(mock.db.rental_agreements[0].remaining_amount, 300000);

      mock.db.rental_agreements[0].status = 'CANCELLED';
      await assert.rejects(() => newService(mock).confirmRentalPayment('ag-p', 100000), ConflictException);
    });

    it('modifyBooking replaces items in place, cancels extras, and keeps them when the booking was cancelled meanwhile', async () => {
      const mock = createMockSupabase({
        rental_agreements: [pendingAgreement({ status: 'CONFIRMED', payment_status: 'DEPOSITED' })],
        rental_agreement_items: [
          { item_id: 'it-1', agreement_id: 'ag-p', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, rental_days: 2, status: 'RESERVED' },
          { item_id: 'it-2', agreement_id: 'ag-p', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, rental_days: 2, status: 'RESERVED' },
        ],
      });
      mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'RESERVED';

      // Booking cancelled by the scheduler between the checks and the write: nothing changes
      const raced = newService(
        mock,
        raceClient(mock, 'rental_agreements', () => {
          mock.db.rental_agreements[0].status = 'CANCELLED';
        }),
      );
      await assert.rejects(
        () => raced.modifyBooking('ag-p', { items: [{ model_id: 'm-airblade' }] }),
        ConflictException,
      );
      assert.deepEqual(
        mock.db.rental_agreement_items.map((i) => `${i.item_id}:${i.model_id}:${i.status}`),
        ['it-1:m-vision:RESERVED', 'it-2:m-vision:RESERVED'],
      );
      assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')?.status, 'RESERVED');

      // Real modification: 2 Visions -> 1 Air Blade, same item id reused, the extra item cancelled
      mock.db.rental_agreements[0].status = 'CONFIRMED';
      await newService(mock).modifyBooking('ag-p', { items: [{ model_id: 'm-airblade' }] });
      assert.deepEqual(
        mock.db.rental_agreement_items.map((i) => `${i.item_id}:${i.model_id}:${i.status}:${i.vehicle_id}`),
        ['it-1:m-airblade:RESERVED:null', 'it-2:m-vision:CANCELLED:null'],
      );
      assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')?.status, 'AVAILABLE');
    });

    it('modifyBooking sends the agreement and item changes as one write plan', async () => {
      const mock = createMockSupabase({
        rental_agreements: [pendingAgreement()],
        rental_agreement_items: [
          { item_id: 'it-1', agreement_id: 'ag-p', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, rental_days: 2, status: 'RESERVED' },
        ],
      });
      const base = mock.supabaseService.getClient();
      const rpcCalls: any[] = [];
      const service = newService(mock, {
        ...base,
        rpc: async (_fn: string, args: any) => {
          rpcCalls.push(args.p_ops);
          return { data: null, error: { message: 'boom' } };
        },
      });

      await assert.rejects(
        () => service.modifyBooking('ag-p', { items: [{ model_id: 'm-airblade' }] }),
        BadRequestException,
      );
      assert.equal(rpcCalls.length, 1);
      assert.deepEqual(rpcCalls[0][0].match, {
        agreement_id: 'ag-p',
        status: { in: ['PENDING_DEPOSIT', 'CONFIRMED'] },
      });
      // Nothing was written outside the failed transaction
      assert.equal(mock.db.rental_agreement_items[0].model_id, 'm-vision');
      assert.equal(mock.db.rental_agreements[0].total_rental_amount, 300000);
    });

    it('assignPhysicalVehicle returns 409 and leaves the item when the vehicle was taken meanwhile', async () => {
      const mock = createMockSupabase({
        rental_agreements: [pendingAgreement({ status: 'CONFIRMED' })],
        rental_agreement_items: [
          { item_id: 'it-1', agreement_id: 'ag-p', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, rental_days: 2, status: 'RESERVED' },
        ],
      });
      const service = newService(
        mock,
        raceClient(mock, 'rental_agreements', () => {
          mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'RESERVED';
        }),
      );

      await assert.rejects(
        () => service.assignPhysicalVehicle({ item_id: 'it-1', vehicle_id: 'v-vis-1' }),
        ConflictException,
      );
      assert.equal(mock.db.rental_agreement_items[0].vehicle_id, null);

      // Normal assignment still works
      mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'AVAILABLE';
      await newService(mock).assignPhysicalVehicle({ item_id: 'it-1', vehicle_id: 'v-vis-1' });
      assert.equal(mock.db.rental_agreement_items[0].vehicle_id, 'v-vis-1');
      assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')?.status, 'RESERVED');
    });

    it('extendRental fails when the write fails, without extending items', async () => {
      const mock = createMockSupabase({
        rental_agreements: [pendingAgreement({ status: 'CHECKED_OUT', payment_status: 'FULLY_PAID', remaining_amount: 0 })],
        rental_agreement_items: [
          { item_id: 'it-1', agreement_id: 'ag-p', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, rental_days: 2, status: 'CHECKED_OUT' },
        ],
      });
      const service = newService(mock, failingUpdateClient(mock, 'rental_agreements'));
      await assert.rejects(
        () => service.extendRental('ag-p', { new_expected_return_at: '2027-01-13T01:00:00Z' }),
        BadRequestException,
      );
      assert.equal(mock.db.rental_agreement_items[0].rental_days, 2);
      assert.equal(mock.db.rental_agreements[0].expected_return_at, '2027-01-12T01:00:00Z');
    });
  });

  describe('BE1-10: overdue uses Vietnam time and never writes late-return debt', () => {
    function checkedOut(expectedReturnAt: string) {
      return createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-late',
            customer_id: 'cust-1',
            pickup_branch_id: 'bA',
            return_branch_id: 'bA',
            expected_pickup_at: '2026-11-01T01:00:00Z',
            expected_return_at: expectedReturnAt,
            status: 'CHECKED_OUT',
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-out', agreement_id: 'ag-late', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, status: 'CHECKED_OUT' },
          { item_id: 'it-back', agreement_id: 'ag-late', model_id: 'm-airblade', vehicle_id: 'v-ab-1', daily_price: 200000, status: 'CHECKED_IN' },
        ],
      });
    }
    const serviceFor = (mock: ReturnType<typeof createMockSupabase>) =>
      new RentalAgreementsService(mock.supabaseService as any, mock.promotionsService as any, mock.customersService as any, mock.systemSettingsService as any);

    it('hẹn trả 10:00 giờ VN: 11:59 chưa quá hạn, 12:01 quá hạn', async () => {
      const mock = checkedOut('2026-11-02T03:00:00Z');
      const service = serviceFor(mock);
      assert.deepEqual((await service.evaluateOverdueAndIncidents({ nowIso: '2026-11-02T04:59:00Z' })).flaggedOverdue, []);
      assert.deepEqual(
        (await service.evaluateOverdueAndIncidents({ nowIso: '2026-11-02T05:01:00Z' })).flaggedOverdue,
        ['ag-late'],
      );
    });

    it('hẹn trả 10:00: 12:01 hôm sau mở hồ sơ sự cố', async () => {
      const mock = checkedOut('2026-11-02T03:00:00Z');
      const service = serviceFor(mock);
      const before = await service.evaluateOverdueAndIncidents({ nowIso: '2026-11-03T04:59:00Z' });
      assert.deepEqual(before, { flaggedOverdue: ['ag-late'], incidentAgreements: [] });

      const after = await service.evaluateOverdueAndIncidents({ nowIso: '2026-11-03T05:01:00Z' });
      assert.deepEqual(after, { flaggedOverdue: [], incidentAgreements: ['ag-late'] });
      assert.deepEqual(mock.db.incident_reports.map((r) => r.item_id), ['it-out']);
      assert.equal(mock.db.incident_reports[0].occurred_at, '2026-11-03T05:00:00.000Z');
    });

    it('does not flag before an agreed return time later than 20:00', async () => {
      // Due 22:00 VN on 02/11 (15:00Z): deadline is 22:00 VN + 2h = 00:00 VN on 03/11 (17:00Z)
      const mock = checkedOut('2026-11-02T15:00:00Z');
      const service = serviceFor(mock);
      assert.deepEqual((await service.evaluateOverdueAndIncidents({ nowIso: '2026-11-02T16:30:00Z' })).flaggedOverdue, []);
      assert.deepEqual(
        (await service.evaluateOverdueAndIncidents({ nowIso: '2026-11-02T17:30:00Z' })).flaggedOverdue,
        ['ag-late'],
      );
    });

    it('moves >24h overdue to INCIDENT_PROCESSING with an open incident report per vehicle still out, without LOST or LATE_RETURN debt (BE1-20)', async () => {
      const mock = checkedOut('2026-11-02T03:00:00Z');
      mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'RENTED';
      const res = await serviceFor(mock).evaluateOverdueAndIncidents({ nowIso: '2026-11-04T03:00:00Z' });

      assert.deepEqual(res.incidentAgreements, ['ag-late']);
      assert.equal(mock.db.rental_agreements[0].status, 'INCIDENT_PROCESSING');
      // Trang Sự cố có hồ sơ để xử lý: chỉ cho xe còn ở ngoài
      assert.equal(mock.db.incident_reports.length, 1);
      const report = mock.db.incident_reports[0];
      assert.equal(report.agreement_id, 'ag-late');
      assert.equal(report.item_id, 'it-out');
      assert.equal(report.vehicle_id, 'v-vis-1');
      assert.equal(report.status, 'OPEN');
      assert.equal(report.fault_party, 'CUSTOMER');
      // Chỉ thành LOST khi nhân viên xác nhận (xử lý sự cố VEHICLE_LOST)
      assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')?.status, 'RENTED');
      assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-ab-1')?.status, 'AVAILABLE');
      // Quét lần nữa không tạo hồ sơ trùng (hợp đồng đã rời CHECKED_OUT)
      await serviceFor(mock).evaluateOverdueAndIncidents({ nowIso: '2026-11-04T04:00:00Z' });
      assert.equal(mock.db.incident_reports.length, 1);
      assert.equal(mock.db.customers[0].is_restricted, true);
      // Late-return debt is written once, at check-in (OperationsService), not here
      assert.equal(mock.db.receivable_debts.length, 0);
    });
  });
  describe('NV-01: gia hạn và lịch xe chỉ tính xe còn ở ngoài', () => {
    const PICKUP = '2026-11-01T01:00:00Z';
    const RETURN = '2026-11-05T01:00:00Z';

    function threeVisions(itemStatuses: string[]) {
      const vehicle = (n: number, status: string) => ({
        vehicle_id: `v-${n}`,
        model_id: 'm-vision',
        current_branch_id: 'bA',
        license_plate: `49-B1 00${n}.00`,
        odometer: 1000,
        last_maintenance_odo: 0,
        maintenance_interval_km: 5000,
        insurance_expiry_date: '2027-12-31',
        status,
      });
      return createMockSupabase({
        vehicles: itemStatuses.map((s, i) => vehicle(i + 1, s === 'CHECKED_OUT' ? 'RENTED' : 'AVAILABLE')),
        rental_agreements: [
          {
            agreement_id: 'ag-3',
            customer_id: 'cust-1',
            pickup_branch_id: 'bA',
            return_branch_id: 'bA',
            expected_pickup_at: PICKUP,
            expected_return_at: RETURN,
            total_rental_amount: 3 * 4 * 150000,
            discount_amount: 0,
            remaining_amount: 0,
            payment_status: 'FULLY_PAID',
            status: 'CHECKED_OUT',
            lock_version: 4,
          },
        ],
        rental_agreement_items: itemStatuses.map((status, i) => ({
          item_id: `it-${i + 1}`,
          agreement_id: 'ag-3',
          model_id: 'm-vision',
          vehicle_id: `v-${i + 1}`,
          daily_price: 150000,
          rental_days: 4,
          status,
        })),
      });
    }
    const serviceFor = (mock: ReturnType<typeof createMockSupabase>, client?: any) =>
      new RentalAgreementsService(
        (client ? { getClient: () => client } : mock.supabaseService) as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );

    it('gia hạn 2 ngày khi 1 trong 3 xe đã trả: chỉ cộng tiền 2 xe còn ở ngoài', async () => {
      const mock = threeVisions(['CHECKED_IN', 'CHECKED_OUT', 'CHECKED_OUT']);
      const res = await serviceFor(mock).extendRental('ag-3', { new_expected_return_at: '2026-11-07T01:00:00Z' });

      assert.equal(res.additional_rental_amount, 2 * 2 * 150000);
      assert.equal(res.remaining_amount, 2 * 2 * 150000);
      assert.deepEqual(mock.db.rental_agreement_items.map((it) => it.rental_days), [4, 6, 6]);
      assert.equal(mock.db.rental_agreements[0].total_rental_amount, 3 * 4 * 150000 + 2 * 2 * 150000);
    });

    it('xe đã trả hết bảo hiểm không chặn gia hạn các xe còn ở ngoài', async () => {
      const mock = threeVisions(['CHECKED_IN', 'CHECKED_OUT']);
      mock.db.vehicles[0].insurance_expiry_date = '2026-11-02';
      const res = await serviceFor(mock).extendRental('ag-3', { new_expected_return_at: '2026-11-06T01:00:00Z' });
      assert.equal(res.additional_rental_amount, 150000);
    });

    it('gia hạn khi mọi xe đã trả: 400', async () => {
      const mock = threeVisions(['CHECKED_IN', 'CHECKED_IN']);
      await assert.rejects(
        () => serviceFor(mock).extendRental('ag-3', { new_expected_return_at: '2026-11-07T01:00:00Z' }),
        (err: any) => err instanceof BadRequestException && /đã trả/.test(err.message),
      );
      assert.equal(mock.db.rental_agreements[0].expected_return_at, RETURN);
    });

    it('một xe được trả trong lúc gia hạn: 409, không cộng tiền', async () => {
      const mock = threeVisions(['CHECKED_OUT', 'CHECKED_OUT']);
      const base = mock.supabaseService.getClient();
      const rpcCalls: any[] = [];
      const client = {
        ...base,
        rpc: async (_fn: string, args: any) => {
          rpcCalls.push(args.p_ops);
          return { data: null, error: { message: 'WRITE_PLAN_GUARD: extend rental' } };
        },
      };
      await assert.rejects(
        () => serviceFor(mock, client).extendRental('ag-3', { new_expected_return_at: '2026-11-07T01:00:00Z' }),
        ConflictException,
      );
      const agreementOp = rpcCalls[0].find((op: any) => op.table === 'rental_agreements');
      assert.deepEqual(agreementOp.match, { agreement_id: 'ag-3', status: 'CHECKED_OUT', lock_version: 4 });
      const itemOp = rpcCalls[0].find((op: any) => op.table === 'rental_agreement_items');
      assert.equal(itemOp.match.status, 'CHECKED_OUT');
    });

    it('xe đã trả sớm được tính là trống trong thời gian còn lại của hợp đồng', async () => {
      const window = ['2026-11-03T01:00:00Z', '2026-11-04T01:00:00Z'] as const;
      const allOut = await serviceFor(threeVisions(['CHECKED_OUT', 'CHECKED_OUT', 'CHECKED_OUT']))
        .checkModelAvailability('bA', 'm-vision', ...window);
      assert.equal(allOut.remainingSlots, 0);

      const oneBack = await serviceFor(threeVisions(['CHECKED_IN', 'CHECKED_OUT', 'CHECKED_OUT']))
        .checkModelAvailability('bA', 'm-vision', ...window);
      assert.equal(oneBack.remainingSlots, 1);
    });
  });

  describe('FE-ADMIN-16: danh sách xe thay thế cho đúng một hạng mục', () => {
    const MODELS: Record<string, any> = {
      'm-vision': { model_id: 'm-vision', daily_rent_price: 150000 },
      'm-airblade': { model_id: 'm-airblade', daily_rent_price: 200000 },
      'm-exciter': { model_id: 'm-exciter', daily_rent_price: 250000 },
    };
    const vehicle = (vehicle_id: string, model_id: string, current_branch_id: string, extra: any = {}) => ({
      vehicle_id,
      model_id,
      current_branch_id,
      license_plate: vehicle_id,
      odometer: 100,
      insurance_expiry_date: '2027-12-31',
      status: 'AVAILABLE',
      model: MODELS[model_id],
      ...extra,
    });

    function setup(status: string, itemExtra: any = {}) {
      const mock = createMockSupabase({
        vehicles: [
          vehicle('exciter-A', 'm-exciter', 'bA'),
          vehicle('blade-A', 'm-airblade', 'bA'),
          vehicle('blade-B', 'm-airblade', 'bB'),
          vehicle('vision-A', 'm-vision', 'bA'),
          vehicle('blade-C', 'm-airblade', 'bC'),
          vehicle('blade-A-rented', 'm-airblade', 'bA', { status: 'RENTED' }),
          vehicle('blade-A-expired', 'm-airblade', 'bA', { insurance_expiry_date: '2026-11-01' }),
        ],
        rental_agreements: [
          {
            agreement_id: 'ag-1',
            customer_id: 'cust-1',
            pickup_branch_id: 'bA',
            return_branch_id: 'bB',
            expected_return_at: '2026-11-05T01:00:00Z',
            status,
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-1', agreement_id: 'ag-1', model_id: 'm-airblade', vehicle_id: 'old', daily_price: 200000, status: 'CHECKED_OUT', ...itemExtra },
        ],
      });
      return {
        mock,
        service: new RentalAgreementsService(mock.supabaseService as any, mock.promotionsService as any, mock.customersService as any, mock.systemSettingsService as any),
      };
    }
    const ids = (list: any[]) => list.map((v) => v.vehicle_id);

    it('đơn đã giao xe: xe sẵn sàng ở trạm nhận và trạm trả, đủ giá và bảo hiểm, cùng dòng đứng trước', async () => {
      const { service } = setup('INCIDENT_PROCESSING');
      const list = await service.findReplacementVehicles('ag-1', 'it-1', { role: 'MANAGER', branch_id: 'bA' });
      assert.deepEqual(ids(list), ['blade-A', 'blade-B', 'exciter-A']);
    });

    it('đơn chưa giao xe: chỉ xe ở trạm nhận', async () => {
      const { service } = setup('CONFIRMED', { status: 'RESERVED' });
      assert.deepEqual(ids(await service.findReplacementVehicles('ag-1', 'it-1')), ['blade-A', 'exciter-A']);
    });

    it('trạm không liên quan bị 403; xe đã trả thì 400; hạng mục lạ thì 404', async () => {
      const { service } = setup('CHECKED_OUT');
      await assert.rejects(
        () => service.findReplacementVehicles('ag-1', 'it-1', { role: 'MANAGER', branch_id: 'bC' }),
        ForbiddenException,
      );
      await assert.rejects(() => service.findReplacementVehicles('ag-1', 'it-x'), NotFoundException);
      await assert.rejects(
        () => setup('CHECKED_OUT', { status: 'CHECKED_IN' }).service.findReplacementVehicles('ag-1', 'it-1'),
        BadRequestException,
      );
    });

    it('xe cùng dòng vẫn đổi được khi giá niêm yết đã giảm sau lúc đặt', async () => {
      const { service, mock } = setup('CHECKED_OUT', { daily_price: 220000 });
      assert.deepEqual(ids(await service.findReplacementVehicles('ag-1', 'it-1')), ['blade-A', 'blade-B', 'exciter-A']);
      await service.swapVehicle('ag-1', { item_id: 'it-1', new_vehicle_id: 'blade-B' });
      assert.equal(mock.db.rental_agreement_items[0].vehicle_id, 'blade-B');
    });
  });

  describe('BE1-09: booking is written in one locked transaction', () => {
    const bookingDto = (extra: any = {}) => ({
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2027-01-10T01:00:00Z',
      expected_return_at: '2027-01-12T01:00:00Z',
      items: [{ model_id: 'm-vision' }],
      ...extra,
    });

    function serviceWithRpc(
      mock: ReturnType<typeof createMockSupabase>,
      rpc: (fn: string, args: any) => Promise<{ data: any; error: any }>,
    ) {
      const base = mock.supabaseService.getClient();
      return new RentalAgreementsService(
        { getClient: () => ({ ...base, rpc }) } as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
    }

    it('sends the slot re-check and all writes to fn_create_booking_locked in one call', async () => {
      const mock = createMockSupabase({
        rental_agreements: [
          { agreement_id: 'ag-old', customer_id: 'cust-1', pickup_branch_id: 'bB', return_branch_id: 'bB', expected_pickup_at: '2027-02-01T01:00:00Z', expected_return_at: '2027-02-02T01:00:00Z', status: 'CONFIRMED' },
        ],
      });
      const calls: Array<{ fn: string; args: any }> = [];
      const service = serviceWithRpc(mock, async (fn, args) => {
        calls.push({ fn, args });
        return { data: [], error: null };
      });

      const res = await service.createBooking(bookingDto());

      assert.equal(calls.length, 1);
      assert.equal(calls[0].fn, 'fn_create_booking_locked');
      const [check] = calls[0].args.p_slot_checks;
      assert.equal(check.branch_id, 'bA');
      assert.equal(check.model_id, 'm-vision');
      assert.equal(check.quantity, 1);
      assert.equal(check.remaining_slots, 1);
      assert.deepEqual(check.known_agreement_ids, ['ag-old']);
      const ops = calls[0].args.p_ops;
      assert.deepEqual(
        ops.map((o: any) => `${o.op}:${o.table}`),
        ['insert:rental_agreements', 'insert:rental_agreement_items'],
      );
      assert.equal(ops[0].values.agreement_id, res.agreement_id);
      assert.equal(ops[1].values.agreement_id, res.agreement_id);
      // Nothing written outside the RPC
      assert.equal(mock.db.rental_agreements.length, 1);
    });

    it('returns 409 and writes nothing when the last vehicle was booked meanwhile', async () => {
      const mock = createMockSupabase();
      const service = serviceWithRpc(mock, async () => ({
        data: null,
        error: { message: 'BOOKING_SLOT_TAKEN: model m-vision at branch bA has 1 slot(s) left, 1 taken meanwhile, 1 requested' },
      }));

      await assert.rejects(() => service.createBooking(bookingDto()), ConflictException);
      assert.equal(mock.db.rental_agreements.length, 0);
      assert.equal(mock.db.rental_agreement_items.length, 0);
    });

    it('without migration 014, a walk-in whose chosen vehicle was taken meanwhile leaves no booking behind', async () => {
      const mock = createMockSupabase();
      const missing = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
      let taken = false;
      const service = serviceWithRpc(mock, async () => {
        if (!taken) {
          // Another counter takes the vehicle between the checks and the write
          taken = true;
          mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'RESERVED';
        }
        return missing;
      });
      const staffA = { role: 'STAFF', branch_id: 'bA', profile: { branch_id: 'bA' } };

      await assert.rejects(
        () =>
          service.createBooking(
            bookingDto({ rental_channel: 'WALK_IN', immediate_checkout: true, items: [{ model_id: 'm-vision', vehicle_id: 'v-vis-1' }] }),
            staffA as any,
          ),
        ConflictException,
      );
      assert.equal(mock.db.rental_agreements.length, 0);
      assert.equal(mock.db.rental_agreement_items.length, 0);
    });

    it('walk-in with a chosen vehicle reserves it in the same write as the booking', async () => {
      const mock = createMockSupabase();
      const staffA = { role: 'STAFF', branch_id: 'bA', profile: { branch_id: 'bA' } };
      const service = new RentalAgreementsService(
        mock.supabaseService as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );

      const res = await service.createBooking(
        bookingDto({ rental_channel: 'WALK_IN', immediate_checkout: true, items: [{ model_id: 'm-vision', vehicle_id: 'v-vis-1' }] }),
        staffA as any,
      );
      assert.equal(res.status, 'CONFIRMED');
      assert.equal(mock.db.rental_agreement_items[0].vehicle_id, 'v-vis-1');
      assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')?.status, 'RESERVED');

      await assert.rejects(
        () =>
          service.createBooking(
            bookingDto({ rental_channel: 'WALK_IN', immediate_checkout: true, items: [{ model_id: 'm-airblade', vehicle_id: 'v-vis-bB' }] }),
            staffA as any,
          ),
        BadRequestException,
      );
    });
  });
  describe('BE1-15: modifying a paid booking keeps paid + remaining equal to the new price', () => {
    it('a longer booking after the deposit leaves the difference in remaining_amount', async () => {
      const mock = createMockSupabase();
      const service = new RentalAgreementsService(
        mock.supabaseService as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
      const created = await service.createBooking({
        customer_id: 'cust-1',
        pickup_branch_id: 'bA',
        return_branch_id: 'bA',
        expected_pickup_at: '2027-01-10T01:00:00Z',
        expected_return_at: '2027-01-12T01:00:00Z',
        items: [{ model_id: 'm-vision' }],
      });
      await service.confirmDeposit(created.agreement_id);
      const paidDeposit = created.deposit_amount;

      const modified = await service.modifyBooking(created.agreement_id, {
        expected_pickup_at: '2027-01-10T01:00:00Z',
        expected_return_at: '2027-01-15T01:00:00Z',
      });
      const ag = mock.db.rental_agreements.find((a) => a.agreement_id === created.agreement_id)!;
      const newNet = Number(ag.total_rental_amount) - Number(ag.discount_amount || 0);

      assert.ok(newNet > Number(created.total_rental_amount) - Number(created.discount_amount));
      assert.equal(modified.additional_deposit_required, 0);
      assert.equal(ag.deposit_amount, paidDeposit);
      assert.equal(paidDeposit + Number(ag.remaining_amount), newNet);
      assert.equal(ag.payment_status, 'DEPOSITED');
    });

    it('a fully paid booking that becomes more expensive owes only the difference', async () => {
      const mock = createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-full',
            customer_id: 'cust-1',
            pickup_branch_id: 'bA',
            return_branch_id: 'bA',
            expected_pickup_at: '2027-01-10T01:00:00Z',
            expected_return_at: '2027-01-12T01:00:00Z',
            total_rental_amount: 300000,
            discount_amount: 0,
            deposit_amount: 90000,
            remaining_amount: 0,
            payment_status: 'FULLY_PAID',
            status: 'CONFIRMED',
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-full', agreement_id: 'ag-full', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, rental_days: 2, status: 'RESERVED' },
        ],
        payment_transactions: [
          { transaction_id: 'tx-dep', agreement_id: 'ag-full', transaction_type: 'DEPOSIT', amount: 90000, status: 'SUCCESS' },
          { transaction_id: 'tx-rent', agreement_id: 'ag-full', transaction_type: 'RENTAL_PAYMENT', amount: 210000, status: 'SUCCESS' },
        ],
        promotions: [],
      });
      const service = new RentalAgreementsService(
        mock.supabaseService as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );

      await service.modifyBooking('ag-full', {
        expected_pickup_at: '2027-01-10T01:00:00Z',
        expected_return_at: '2027-01-13T01:00:00Z',
      });
      const ag = mock.db.rental_agreements[0];
      assert.equal(ag.total_rental_amount, 450000);
      assert.equal(ag.remaining_amount, 150000);
      assert.equal(ag.payment_status, 'DEPOSITED');
    });

    it('a fully paid booking that becomes cheaper records the overpaid part as a pending refund', async () => {
      const mock = createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-down', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
            expected_pickup_at: '2027-01-10T01:00:00Z', expected_return_at: '2027-01-13T01:00:00Z',
            total_rental_amount: 450000, discount_amount: 0, deposit_amount: 135000, remaining_amount: 0,
            payment_status: 'FULLY_PAID', status: 'CONFIRMED',
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-down', agreement_id: 'ag-down', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, rental_days: 3, status: 'RESERVED' },
        ],
        payment_transactions: [
          { transaction_id: 'tx-dep', agreement_id: 'ag-down', transaction_type: 'DEPOSIT', amount: 135000, status: 'SUCCESS' },
          { transaction_id: 'tx-rent', agreement_id: 'ag-down', transaction_type: 'RENTAL_PAYMENT', amount: 315000, status: 'SUCCESS' },
        ],
        promotions: [],
      });
      const service = new RentalAgreementsService(
        mock.supabaseService as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );

      // 3 ngày -> 1 ngày: giá mới 150.000, khách đã trả 450.000
      const res = await service.modifyBooking('ag-down', {
        expected_pickup_at: '2027-01-10T01:00:00Z',
        expected_return_at: '2027-01-11T01:00:00Z',
      });
      const refunds = mock.db.payment_transactions.filter((t: any) => t.transaction_type === 'REFUND');
      assert.equal(refunds.length, 1);
      assert.equal(refunds[0].amount, 300000);
      assert.equal(refunds[0].status, 'PENDING');
      assert.equal(res.refund_amount, 300000);
      assert.equal(mock.db.rental_agreements[0].remaining_amount, 0);
      assert.equal(mock.db.rental_agreements[0].payment_status, 'FULLY_PAID');

      // Sửa lại lần nữa với cùng giá: không hoàn trùng vì khoản chờ hoàn đã được trừ
      await service.modifyBooking('ag-down', { note: 'giữ nguyên' });
      assert.equal(mock.db.payment_transactions.filter((t: any) => t.transaction_type === 'REFUND').length, 1);
    });
  });
  describe('BE1-18: past pickup times, late cancellation and no-shows', () => {
    const svc = (mock: ReturnType<typeof createMockSupabase>) =>
      new RentalAgreementsService(mock.supabaseService as any, mock.promotionsService as any, mock.customersService as any, mock.systemSettingsService as any);
    const dto = (extra: any = {}) => ({
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: '2026-09-30T08:00:00Z', // trước FIXED_NOW
      expected_return_at: '2026-10-03T08:00:00Z',
      items: [{ model_id: 'm-vision' }],
      ...extra,
    });

    it('rejects an online booking whose pickup time is already past, allows a walk-in up to 30 minutes late', async () => {
      const mock = createMockSupabase();
      const service = svc(mock);
      await assert.rejects(() => service.createBooking(dto()), BadRequestException);
      // Tại quầy, ghi giờ nhận 20 phút trước: vẫn nhận
      const walkIn = await service.createBooking(
        dto({ rental_channel: 'WALK_IN', expected_pickup_at: '2026-09-30T23:40:00Z' }),
      );
      assert.ok(walkIn.agreement_id);
      // Tại quầy nhưng trễ 2 giờ: chặn
      await assert.rejects(
        () => service.createBooking(dto({ rental_channel: 'WALK_IN', expected_pickup_at: '2026-09-30T22:00:00Z' })),
        BadRequestException,
      );
      // Đổi đơn sang giờ nhận ở quá khứ cũng bị chặn
      const ok = await service.createBooking(dto({ expected_pickup_at: '2026-10-05T08:00:00Z', expected_return_at: '2026-10-06T08:00:00Z' }));
      await assert.rejects(
        () => service.modifyBooking(ok.agreement_id, { expected_pickup_at: '2026-09-29T08:00:00Z' }),
        BadRequestException,
      );
    });

    const paidAgreement = (pickupAt: string) =>
      createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-ns', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
            expected_pickup_at: pickupAt, expected_return_at: '2026-10-05T01:00:00Z',
            status: 'CONFIRMED', payment_status: 'DEPOSITED', total_rental_amount: 300000,
            discount_amount: 0, deposit_amount: 100000, remaining_amount: 200000,
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-ns', agreement_id: 'ag-ns', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, status: 'RESERVED' },
        ],
        payment_transactions: [
          { transaction_id: 't-dep', agreement_id: 'ag-ns', transaction_type: 'DEPOSIT', amount: 100000, status: 'SUCCESS' },
        ],
      });

    it('treats a customer cancelling after the pickup time as a no-show: the deposit is kept', async () => {
      const late = paidAgreement('2026-09-30T20:00:00Z');
      const res = await svc(late).cancelBooking('ag-ns', 'Bận', 'CUSTOMER_CANCELLED', {
        role: 'CUSTOMER',
        profile: { customer_id: 'cust-1' },
      });
      assert.equal(res.cancel_reason, 'NO_SHOW');
      assert.equal(res.refund_amount, 0);
      assert.equal(res.forfeited_amount, 100000);

      // Hủy trước giờ nhận: vẫn hoàn đủ như cũ
      const early = paidAgreement('2026-10-02T01:00:00Z');
      const res2 = await svc(early).cancelBooking('ag-ns', 'Bận', 'CUSTOMER_CANCELLED');
      assert.equal(res2.cancel_reason, 'CUSTOMER_CANCELLED');
      assert.equal(res2.refund_amount, 100000);
    });

    it('auto-cancels a confirmed booking as NO_SHOW once the pickup day has ended without pickup', async () => {
      // Hẹn nhận 09:00 giờ VN ngày 30/09 (02:00Z); hạn chờ là 20:00 giờ VN (13:00Z)
      const mock = paidAgreement('2026-09-30T02:00:00Z');
      const service = svc(mock);
      assert.deepEqual(await service.handleNoShows({ nowIso: '2026-09-30T12:00:00Z' }), []);
      assert.equal(mock.db.rental_agreements[0].status, 'CONFIRMED');

      assert.deepEqual(await service.handleNoShows({ nowIso: '2026-09-30T13:30:00Z' }), ['ag-ns']);
      assert.equal(mock.db.rental_agreements[0].status, 'CANCELLED');
      assert.equal(mock.db.rental_agreements[0].cancel_reason, 'NO_SHOW');
      // Cọc bị giữ, không tạo khoản hoàn
      assert.equal(mock.db.payment_transactions.filter((t: any) => t.transaction_type === 'REFUND').length, 0);
    });
  });
  describe('BE1-19: modifyBooking re-checks assigned vehicles and writes under the booking lock', () => {
    const svc = (mock: ReturnType<typeof createMockSupabase>, client?: any) =>
      new RentalAgreementsService(
        client ? ({ getClient: () => client } as any) : (mock.supabaseService as any),
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
    const confirmed = (extra: any = {}) =>
      createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-m', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
            expected_pickup_at: '2026-11-10T01:00:00Z', expected_return_at: '2026-11-12T01:00:00Z',
            total_rental_amount: 300000, discount_amount: 0, deposit_amount: 0, remaining_amount: 300000,
            payment_status: 'UNPAID', status: 'CONFIRMED', ...extra,
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-m', agreement_id: 'ag-m', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, rental_days: 2, status: 'RESERVED' },
        ],
      });

    it('drops the assigned vehicle when the pickup branch changes, and keeps it when only the note changes', async () => {
      const mock = confirmed();
      mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'RESERVED';
      await svc(mock).modifyBooking('ag-m', { pickup_branch_id: 'bB', return_branch_id: 'bB' });
      assert.equal(mock.db.rental_agreement_items[0].vehicle_id, null);
      assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status, 'AVAILABLE');

      const mock2 = confirmed();
      await svc(mock2).modifyBooking('ag-m', { note: 'gọi trước khi giao' });
      assert.equal(mock2.db.rental_agreement_items[0].vehicle_id, 'v-vis-1');
    });

    it('drops the assigned vehicle when the new dates clash with another booking of that vehicle', async () => {
      const mock = confirmed();
      mock.db.rental_agreements.push({
        agreement_id: 'ag-other', customer_id: 'cust-2', pickup_branch_id: 'bA', return_branch_id: 'bA',
        expected_pickup_at: '2026-11-20T01:00:00Z', expected_return_at: '2026-11-22T01:00:00Z', status: 'CONFIRMED',
      });
      mock.db.rental_agreement_items.push({
        item_id: 'it-other', agreement_id: 'ag-other', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, rental_days: 2, status: 'RESERVED',
      });
      mock.db.vehicles.push({ vehicle_id: 'v-vis-2', model_id: 'm-vision', current_branch_id: 'bA', license_plate: '49-B1 444.44', odometer: 100, last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31', status: 'AVAILABLE' });

      await svc(mock).modifyBooking('ag-m', {
        expected_pickup_at: '2026-11-19T01:00:00Z',
        expected_return_at: '2026-11-21T01:00:00Z',
      });
      assert.equal(mock.db.rental_agreement_items.find((i) => i.item_id === 'it-m')!.vehicle_id, null);
    });

    it('sends slot checks to the locked booking RPC, and a slot taken meanwhile becomes 409', async () => {
      const mock = confirmed();
      const calls: any[] = [];
      const client = {
        ...mock.supabaseService.getClient(),
        rpc: async (fn: string, args: any) => {
          calls.push({ fn, args });
          return { data: null, error: { message: 'BOOKING_SLOT_TAKEN: model m-vision at branch bA has 1 slot(s) left' } };
        },
      };
      await assert.rejects(
        () => svc(mock, client).modifyBooking('ag-m', { expected_return_at: '2026-11-13T01:00:00Z' }),
        ConflictException,
      );
      assert.equal(calls.length, 1);
      assert.equal(calls[0].fn, 'fn_create_booking_locked');
      const check = calls[0].args.p_slot_checks[0];
      assert.equal(check.branch_id, 'bA');
      assert.equal(check.model_id, 'm-vision');
      assert.ok(check.known_agreement_ids.includes('ag-m'));
      // Không ghi gì khi khóa báo hết chỗ
      assert.equal(mock.db.rental_agreements[0].expected_return_at, '2026-11-12T01:00:00Z');
    });
  });
  describe('[NV-02] sửa số xe mà giữ nguyên các xe còn lại', () => {
    const svc = (mock: ReturnType<typeof createMockSupabase>, client?: any) =>
      new RentalAgreementsService(
        client ? ({ getClient: () => client } as any) : (mock.supabaseService as any),
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
    const N = [1, 2, 3, 4, 5];
    /** Đơn 5 xe Vision, 2 ngày, giá chốt 150.000 đ/ngày, đã trả đủ 1.500.000 đ. Giá niêm yết nay là 180.000 đ. */
    const paidGroup = (extra: any = {}) => {
      const mock = createMockSupabase({
        promotions: [],
        vehicles: N.map((n) => ({
          vehicle_id: `v-${n}`, model_id: 'm-vision', current_branch_id: 'bA', license_plate: `49-B1 00${n}`, odometer: 100,
          last_maintenance_odo: 0, maintenance_interval_km: 5000, insurance_expiry_date: '2027-12-31', status: 'RESERVED',
        })),
        rental_agreements: [
          {
            agreement_id: 'ag-g', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
            expected_pickup_at: '2026-11-10T01:00:00Z', expected_return_at: '2026-11-12T01:00:00Z',
            total_rental_amount: 1500000, discount_amount: 0, deposit_amount: 450000, remaining_amount: 0,
            payment_status: 'FULLY_PAID', status: 'CONFIRMED', lock_version: 3, ...extra,
          },
        ],
        rental_agreement_items: N.map((n) => ({
          item_id: `it-${n}`, agreement_id: 'ag-g', model_id: 'm-vision', vehicle_id: `v-${n}`, daily_price: 150000,
          rental_days: 2, status: 'RESERVED', accessories: [{ name: 'Mũ bảo hiểm', quantity: n }],
        })),
        payment_transactions: [
          { transaction_id: 'tx-dep', agreement_id: 'ag-g', transaction_type: 'DEPOSIT', amount: 450000, status: 'SUCCESS' },
          { transaction_id: 'tx-rent', agreement_id: 'ag-g', transaction_type: 'RENTAL_PAYMENT', amount: 1050000, status: 'SUCCESS' },
        ],
      });
      mock.db.vehicle_models.find((m) => m.model_id === 'm-vision')!.daily_rent_price = 180000;
      return mock;
    };
    const keep = (...ns: number[]) => ns.map((n) => ({ item_id: `it-${n}`, model_id: 'm-vision' }));
    const refundsOf = (mock: any) => mock.db.payment_transactions.filter((t: any) => t.transaction_type === 'REFUND');

    it('bỏ 1 trong 5 xe đã trả đủ: 4 xe kia giữ xe, giá, phụ kiện; xe bỏ được nhả và phần dư chờ hoàn', async () => {
      const mock = paidGroup();
      const res = await svc(mock).modifyBooking('ag-g', { items: keep(1, 2, 3, 4) });

      assert.deepEqual(
        mock.db.rental_agreement_items.map((i) => [i.item_id, i.status, i.vehicle_id, i.daily_price, i.accessories[0].quantity]),
        [
          ...[1, 2, 3, 4].map((n) => [`it-${n}`, 'RESERVED', `v-${n}`, 150000, n]),
          ['it-5', 'CANCELLED', null, 150000, 5],
        ],
      );
      assert.deepEqual(mock.db.vehicles.map((v) => v.status), ['RESERVED', 'RESERVED', 'RESERVED', 'RESERVED', 'AVAILABLE']);
      assert.equal(res.total_rental_amount, 1200000);
      assert.equal(res.remaining_amount, 0);
      assert.equal(res.refund_amount, 300000);
      assert.equal(res.price_difference, -300000);
      assert.deepEqual(refundsOf(mock).map((r: any) => [r.amount, r.status]), [[300000, 'PENDING']]);
    });

    it('[NV-03] phần dư hoàn về đúng nơi đã thu: hết phần VNPAY rồi mới tới tiền mặt', async () => {
      const mock = paidGroup();
      Object.assign(mock.db.payment_transactions[0], { payment_method: 'VNPAY' });
      Object.assign(mock.db.payment_transactions[1], { payment_method: 'CASH' });
      const lines = () =>
        refundsOf(mock).map((r: any) => [r.amount, r.payment_method, r.refund_source_transaction_id ?? null, r.status]);

      const first = await svc(mock).modifyBooking('ag-g', { items: keep(1, 2, 3, 4) });
      assert.equal(first.refund_amount, 300000);
      assert.deepEqual(lines(), [[300000, 'VNPAY', 'tx-dep', 'PENDING']]);

      // Khoản cọc VNPAY chỉ còn 150.000 đ chưa hứa hoàn
      await svc(mock).cancelBooking('ag-g', 'Đổi lịch', 'COMPANY_FAULT');
      assert.deepEqual(lines().slice(1), [
        [150000, 'VNPAY', 'tx-dep', 'PENDING'],
        [1050000, 'CASH', null, 'PENDING'],
      ]);
    });

    it('bỏ hai xe liên tiếp: mỗi lần chỉ hoàn đúng phần của xe vừa bỏ', async () => {
      const mock = paidGroup();
      await svc(mock).modifyBooking('ag-g', { items: keep(1, 2, 3, 4) });
      const second = await svc(mock).modifyBooking('ag-g', { items: keep(1, 2, 3) });
      assert.equal(second.price_difference, -300000);
      assert.equal(second.refund_amount, 300000);
      assert.equal(second.remaining_amount, 0);
      assert.deepEqual(refundsOf(mock).map((r: any) => r.amount), [300000, 300000]);
    });

    it('mới trả cọc mà bỏ gần hết xe: tiền cọc vượt giá mới thì phần dư chờ hoàn', async () => {
      const mock = paidGroup({ payment_status: 'DEPOSITED', remaining_amount: 1050000 });
      mock.db.payment_transactions.pop();
      const res = await svc(mock).modifyBooking('ag-g', { items: keep(1) });
      assert.deepEqual([res.total_rental_amount, res.remaining_amount, res.refund_amount], [300000, 0, 150000]);
      assert.equal(mock.db.rental_agreements[0].payment_status, 'FULLY_PAID');
    });

    it('chỉ bớt xe thì không bị từ chối dù trạm hết xe trống hay khách không còn đủ điều kiện đặt', async () => {
      const mock = paidGroup();
      mock.db.vehicles[0].status = 'MAINTENANCE';
      mock.db.vehicles[1].status = 'MAINTENANCE';
      mock.db.customers[0].kyc_status = 'PENDING';
      const res = await svc(mock).modifyBooking('ag-g', { items: keep(1, 2, 3, 4) });
      assert.equal(res.refund_amount, 300000);
    });

    it('thêm xe vẫn phải còn chỗ, và xe thêm tính theo giá hiện tại', async () => {
      const mock = paidGroup();
      const add = { items: [...keep(1, 2, 3, 4, 5), { model_id: 'm-vision' }] };
      await assert.rejects(() => svc(mock).modifyBooking('ag-g', add), ConflictException);

      mock.db.vehicles.push({ ...mock.db.vehicles[0], vehicle_id: 'v-6', status: 'AVAILABLE' });
      const res = await svc(mock).modifyBooking('ag-g', add);
      assert.equal(res.total_rental_amount, 1500000 + 180000 * 2);
      assert.equal(res.remaining_amount, 360000);
      const added = mock.db.rental_agreement_items[5];
      assert.deepEqual([added.daily_price, added.vehicle_id, added.status], [180000, null, 'RESERVED']);
    });

    it('đổi dòng một xe: xe đó lấy giá mới và nhả xe cũ, các xe khác giữ nguyên', async () => {
      const mock = paidGroup();
      mock.db.vehicles.push({ ...mock.db.vehicles[0], vehicle_id: 'v-ab', model_id: 'm-airblade', status: 'AVAILABLE' });
      await svc(mock).modifyBooking('ag-g', { items: [{ item_id: 'it-1', model_id: 'm-airblade' }, ...keep(2, 3, 4, 5)] });
      const [first, second] = mock.db.rental_agreement_items;
      assert.deepEqual([first.model_id, first.daily_price, first.vehicle_id], ['m-airblade', 200000, null]);
      assert.deepEqual([second.daily_price, second.vehicle_id], [150000, 'v-2']);
      assert.equal(mock.db.vehicles[0].status, 'AVAILABLE');
    });

    it('chỉ đổi ngày: tổng tiền tính theo đơn giá đã chốt, và trả đủ rồi rút ngắn thì có khoản chờ hoàn', async () => {
      const mock = paidGroup();
      const res = await svc(mock).modifyBooking('ag-g', { expected_return_at: '2026-11-11T01:00:00Z' });
      assert.equal(res.total_rental_amount, 150000 * 5);
      assert.equal(res.refund_amount, 750000);
      assert.equal(mock.db.rental_agreement_items[0].vehicle_id, 'v-1');
    });

    it.each([
      ['hạng mục không thuộc đơn', [{ item_id: 'it-la', model_id: 'm-vision' }]],
      ['hạng mục bị lặp', [{ item_id: 'it-1', model_id: 'm-vision' }, { item_id: 'it-1', model_id: 'm-vision' }]],
      ['bỏ hết xe', []],
    ])('400 khi %s', async (_name, items) => {
      const mock = paidGroup();
      await assert.rejects(() => svc(mock).modifyBooking('ag-g', { items }), BadRequestException);
      assert.equal(mock.db.rental_agreements[0].total_rental_amount, 1500000);
    });

    it('xem trước trả đúng số tiền của lần lưu và không ghi gì', async () => {
      const mock = paidGroup();
      const before = JSON.stringify(mock.db);
      const dto = { items: keep(1, 2, 3, 4) };
      const { message: _p, ...preview } = await svc(mock).previewModifyBooking('ag-g', dto);
      assert.equal(JSON.stringify(mock.db), before);
      const { message: _m, ...saved } = await svc(mock).modifyBooking('ag-g', dto);
      assert.deepEqual(preview, saved);
    });

    it('xem trước cũng chỉ dành cho chủ đơn và nhân viên đúng trạm', async () => {
      await assert.rejects(
        () => svc(paidGroup()).previewModifyBooking('ag-g', {}, { role: 'CUSTOMER', profile: { id: 'cust-2' } }),
        ForbiddenException,
      );
    });

    it('đơn vừa bị người khác đổi thì trả 409, không ghi đè', async () => {
      const mock = paidGroup();
      const plans: any[] = [];
      const client = {
        ...mock.supabaseService.getClient(),
        rpc: async (fn: string, args: any) => {
          plans.push({ fn, ops: args.p_ops });
          return { data: null, error: { message: 'WRITE_PLAN_GUARD: modify booking on rental_agreements matched 0 row(s)' } };
        },
      };
      await assert.rejects(() => svc(mock, client).modifyBooking('ag-g', { items: keep(1, 2, 3, 4) }), ConflictException);
      assert.equal(plans[0].ops[0].match.lock_version, 3);
      // Không có chỗ nào cần kiểm tra thì không gọi RPC đặt xe (hàm đó từ chối danh sách rỗng)
      assert.equal(plans[0].fn, 'fn_apply_write_plan');
    });

    it('đơn tại quầy chưa trả gì: bỏ bớt xe thì vẫn phải thu đủ phần còn lại lúc giao', async () => {
      const mock = paidGroup({ payment_status: 'UNPAID', deposit_amount: 0, remaining_amount: 1500000 });
      mock.db.payment_transactions.length = 0;
      const res = await svc(mock).modifyBooking('ag-g', { items: keep(1, 2, 3, 4) });
      assert.deepEqual([res.deposit_amount, res.remaining_amount, res.refund_amount], [0, 1200000, 0]);
    });

    it('xe thêm không chọn phụ kiện thì có bộ phụ kiện mặc định như lúc đặt', async () => {
      const mock = paidGroup();
      mock.db.vehicles.push({ ...mock.db.vehicles[0], vehicle_id: 'v-6', status: 'AVAILABLE' });
      await svc(mock).modifyBooking('ag-g', { items: [...keep(1, 2, 3, 4, 5), { model_id: 'm-vision' }] });
      assert.deepEqual(mock.db.rental_agreement_items[5].accessories.map((a: any) => a.name), ['Mũ bảo hiểm', 'Áo mưa', 'Giá đỡ điện thoại']);
    });

    it('đổi ngày đúng lúc đơn vừa bị người khác đổi: báo tải lại, không báo hết xe', async () => {
      const mock = paidGroup();
      const client = {
        ...mock.supabaseService.getClient(),
        rpc: async () => ({ data: null, error: { message: 'WRITE_PLAN_GUARD: modify booking on rental_agreements matched 0 row(s), expected at least 1' } }),
      };
      await assert.rejects(
        () => svc(mock, client).modifyBooking('ag-g', { expected_return_at: '2026-11-13T01:00:00Z' }),
        (err: any) => err instanceof ConflictException && /tải lại/.test(err.message),
      );
    });

    it('DTO: từ chối danh sách xe rỗng và item_id không phải UUID', async () => {
      const uuid = '11111111-1111-4111-8111-111111111111';
      const failed = async (items: any[]) =>
        (await validate(plainToInstance(ModifyBookingDto, { items }))).length > 0;
      assert.equal(await failed([]), true);
      assert.equal(await failed([{ model_id: uuid, item_id: 'abc' }]), true);
      assert.equal(await failed([{ model_id: uuid, item_id: uuid }]), false);
      assert.equal(await failed([{ model_id: uuid }]), false);
    });

    it('quá giờ hẹn nhận xe: khách không tự sửa được để lấy lại cọc, nhân viên thì được', async () => {
      const late = { expected_pickup_at: '2026-09-30T01:00:00Z', expected_return_at: '2026-10-02T01:00:00Z' };
      const mock = paidGroup(late);
      const customer = { role: 'CUSTOMER', profile: { id: 'cust-1' } };
      await assert.rejects(() => svc(mock).modifyBooking('ag-g', { items: keep(1) }, customer), BadRequestException);
      const staff = { role: 'STAFF', branch_id: 'bA' } as any;
      assert.equal((await svc(mock).modifyBooking('ag-g', { items: keep(1, 2, 3, 4) }, staff)).refund_amount, 300000);
    });
  });

  describe('[FIX-07] kiểm tra chỗ trống khi đang sửa đơn', () => {
    const PICKUP = '2026-11-10T01:00:00Z';
    const RETURN = '2026-11-12T01:00:00Z';
    /** Trạm bA chỉ có 1 xe Vision, và chính đơn này đang giữ. */
    const controller = () => {
      const mock = createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-1', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
            expected_pickup_at: PICKUP, expected_return_at: RETURN, status: 'CONFIRMED',
          },
        ],
        rental_agreement_items: [{ item_id: 'it-1', agreement_id: 'ag-1', model_id: 'm-vision', vehicle_id: null, status: 'RESERVED' }],
      });
      return new RentalAgreementsController(
        new RentalAgreementsService(
          mock.supabaseService as any,
          mock.promotionsService as any,
          mock.customersService as any,
          mock.systemSettingsService as any,
        ),
      );
    };
    const check = (excludeAgreementId?: string, user?: any) =>
      controller().checkAvailability('bA', 'm-vision', PICKUP, RETURN, 1, excludeAgreementId, user);

    it('không loại trừ thì đơn của mình vẫn chiếm chỗ; chủ đơn và nhân viên đúng trạm loại trừ được', async () => {
      assert.equal((await check()).remainingSlots, 0);
      assert.equal((await check('ag-1', { role: 'CUSTOMER', profile: { id: 'cust-1' } })).remainingSlots, 1);
      assert.equal((await check('ag-1', { role: 'STAFF', branch_id: 'bA' })).remainingSlots, 1);
    });

    it('khách khác hoặc nhân viên trạm khác bị 403, đơn không tồn tại trả 404', async () => {
      await assert.rejects(() => check('ag-1', { role: 'CUSTOMER', profile: { id: 'cust-2' } }), ForbiddenException);
      await assert.rejects(() => check('ag-1', { role: 'STAFF', branch_id: 'bB' }), ForbiddenException);
      await assert.rejects(() => check('ag-la', { role: 'ADMIN' }), NotFoundException);
    });

    it('chỉ đòi đăng nhập khi có tham số loại trừ, kể cả khi trình duyệt còn giữ token cũ', async () => {
      const guard = new ExcludeAgreementGuard({} as any, {} as any);
      const ctx = (query: any, headers: any = {}) =>
        ({ switchToHttp: () => ({ getRequest: () => ({ query, headers }) }) }) as any;
      assert.equal(await guard.canActivate(ctx({}, { authorization: 'Bearer het-han' })), true);
      await assert.rejects(async () => guard.canActivate(ctx({ excludeAgreementId: 'ag-1' })), UnauthorizedException);
    });
  });

  describe('BE1-23: cancelling a deposited booking gives the promotion use back; extend message is honest', () => {
    const svc = (mock: ReturnType<typeof createMockSupabase>) =>
      new RentalAgreementsService(mock.supabaseService as any, mock.promotionsService as any, mock.customersService as any, mock.systemSettingsService as any);
    const withPromo = (status: string) =>
      createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-pr', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
            expected_pickup_at: '2026-11-10T01:00:00Z', expected_return_at: '2026-11-12T01:00:00Z',
            status, payment_status: status === 'CONFIRMED' ? 'DEPOSITED' : 'UNPAID',
            total_rental_amount: 300000, discount_amount: 30000, deposit_amount: 81000, remaining_amount: 189000,
            promotion_id: 'promo-1',
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-pr', agreement_id: 'ag-pr', model_id: 'm-vision', vehicle_id: null, daily_price: 150000, status: 'RESERVED' },
        ],
        promotions: [
          { promotion_id: 'promo-1', code: 'TET', discount_type: 'PERCENTAGE', discount_value: 10, usage_limit: 5, used_count: 5, status: 'EXPIRED', start_date: '2026-01-01', end_date: '2099-12-31' },
        ],
      });

    it('returns one use of the code when a CONFIRMED booking is cancelled, not when an unpaid one is', async () => {
      const mock = withPromo('CONFIRMED');
      await svc(mock).cancelBooking('ag-pr', 'Đổi kế hoạch', 'CUSTOMER_CANCELLED');
      const promo = mock.db.promotions[0];
      assert.equal(promo.used_count, 4);
      assert.equal(promo.status, 'ACTIVE');

      const unpaid = withPromo('PENDING_DEPOSIT');
      await svc(unpaid).cancelBooking('ag-pr', 'Đổi kế hoạch', 'CUSTOMER_CANCELLED');
      assert.equal(unpaid.db.promotions[0].used_count, 5);
    });
  });
  describe('BE1-24: swapping a vehicle mid-trip keeps the old vehicle period in a history table', () => {
    it('records the old vehicle, its start (pickup or previous swap) and the swap time', async () => {
      const mock = createMockSupabase({
        rental_agreements: [
          {
            agreement_id: 'ag-h', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
            expected_pickup_at: '2026-09-29T01:00:00Z', expected_return_at: '2026-10-05T01:00:00Z', status: 'CHECKED_OUT',
          },
        ],
        rental_agreement_items: [
          { item_id: 'it-h', agreement_id: 'ag-h', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, rental_days: 6, checkout_odometer: 1200, actual_pickup_at: '2026-09-29T01:00:00Z', status: 'CHECKED_OUT' },
        ],
      });
      mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'RENTED';
      const service = new RentalAgreementsService(mock.supabaseService as any, mock.promotionsService as any, mock.customersService as any, mock.systemSettingsService as any);

      await service.swapVehicle('ag-h', { item_id: 'it-h', new_vehicle_id: 'v-ab-1', reason: 'Hỏng phanh' });
      const [first] = mock.db.rental_item_vehicle_history;
      assert.equal(first.vehicle_id, 'v-vis-1');
      assert.equal(first.item_id, 'it-h');
      assert.equal(first.started_at, '2026-09-29T01:00:00Z');
      assert.equal(first.ended_at, FIXED_NOW.toISOString());
      assert.equal(first.start_odometer, 1200);
      assert.equal(first.reason, 'Hỏng phanh');

      // Đổi lần hai: đoạn của xe thứ hai bắt đầu từ lần đổi trước
      jest.setSystemTime(new Date('2026-10-02T00:00:00Z'));
      mock.db.vehicles.find((v) => v.vehicle_id === 'v-vis-1')!.status = 'AVAILABLE';
      await service.swapVehicle('ag-h', { item_id: 'it-h', new_vehicle_id: 'v-vis-1' });
      const second = mock.db.rental_item_vehicle_history[1];
      assert.equal(second.vehicle_id, 'v-ab-1');
      assert.equal(second.started_at, FIXED_NOW.toISOString());
      assert.equal(second.ended_at, '2026-10-02T00:00:00.000Z');
    });
  });

  describe('[NV-06] tham số đặt xe lấy từ cấu hình', () => {
    const PICKUP = '2026-11-10T01:00:00Z';
    const RETURN = '2026-11-12T01:00:00Z';
    const serviceFor = (mock: ReturnType<typeof createMockSupabase>, client?: any) =>
      new RentalAgreementsService(
        (client ? { getClient: () => client } : mock.supabaseService) as any,
        mock.promotionsService as any,
        mock.customersService as any,
        mock.systemSettingsService as any,
      );
    const booking = {
      customer_id: 'cust-1',
      pickup_branch_id: 'bA',
      return_branch_id: 'bA',
      expected_pickup_at: PICKUP,
      expected_return_at: RETURN,
      items: [{ model_id: 'm-vision' }],
    };

    it('đơn mới dùng tỷ lệ cọc và thời gian giữ chỗ hiện hành, chép ân hạn vào hợp đồng', async () => {
      const mock = createMockSupabase({ promotions: [] });
      Object.assign(mock.settings, { deposit_rate_percent: 40, booking_hold_minutes: 30, late_grace_hours: 5 });
      const res = await serviceFor(mock).createBooking(booking);

      assert.equal(res.deposit_amount, 120000);
      assert.equal(res.remaining_amount, 180000);
      assert.equal(res.booking_expires_at, new Date(FIXED_NOW.getTime() + 30 * 60_000).toISOString());
      assert.match(res.message, /cọc 40% trong vòng 30 phút/);
      assert.equal(mock.db.rental_agreements[0].late_grace_hours, 5);
    });

    it('không đọc được cấu hình thì không tạo đơn', async () => {
      const mock = createMockSupabase();
      mock.systemSettingsService.get.mockRejectedValue(new ServiceUnavailableException('mất kết nối'));
      await assert.rejects(() => serviceFor(mock).createBooking(booking), ServiceUnavailableException);
      assert.equal(mock.db.rental_agreements.length, 0);
    });

    it('sửa đơn chờ cọc giữ tỷ lệ cọc lúc đặt dù cấu hình đã đổi', async () => {
      const mock = createMockSupabase({ promotions: [] });
      const service = serviceFor(mock);
      mock.settings.deposit_rate_percent = 40;
      const { agreement_id } = await service.createBooking(booking);
      mock.settings.deposit_rate_percent = 30;

      const res = await service.modifyBooking(agreement_id, { items: [{ model_id: 'm-airblade' }] });
      assert.equal(res.total_rental_amount, 400000);
      assert.equal(res.deposit_amount, 160000);
    });

    it('số ngày đệm quyết định xe còn trống, và được gửi vào bước kiểm tra có khóa', async () => {
      // Xe Vision duy nhất của trạm bận tới 01:00 ngày 09/11; đơn mới nhận 12 giờ sau đó
      const busy = () =>
        createMockSupabase({
          rental_agreements: [
            {
              agreement_id: 'ag-truoc', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
              expected_pickup_at: '2026-11-07T01:00:00Z', expected_return_at: '2026-11-09T01:00:00Z', status: 'CONFIRMED',
            },
          ],
          rental_agreement_items: [
            { item_id: 'it-truoc', agreement_id: 'ag-truoc', model_id: 'm-vision', vehicle_id: null, status: 'RESERVED' },
          ],
        });
      const early = { ...booking, expected_pickup_at: '2026-11-09T13:00:00Z' };

      await assert.rejects(() => serviceFor(busy()).createBooking(early), ConflictException);

      const mock = busy();
      mock.settings.buffer_days = 0;
      const rpc = jest.fn().mockResolvedValue({ data: [], error: null });
      await serviceFor(mock, { ...mock.supabaseService.getClient(), rpc }).createBooking(early);
      assert.equal(rpc.mock.calls[0][1].p_slot_checks[0].buffer_days, 0);
    });

    it('xác nhận cọc ghi nhật ký trong cùng lần ghi', async () => {
      const mock = createMockSupabase({
        rental_agreements: [{ agreement_id: 'ag-coc', pickup_branch_id: 'bA', deposit_amount: 81000, status: 'PENDING_DEPOSIT' }],
        audit_logs: [],
      });
      const user = { role: 'STAFF', branch_id: 'bA', profile: { id: 'nv-1', fullName: 'Nhân viên A' } } as any;
      await serviceFor(mock).confirmDeposit('ag-coc', undefined, user);
      assert.equal(mock.db.audit_logs.length, 1);
      const [log] = mock.db.audit_logs;
      assert.equal(log.action, 'COLLECT_PAYMENT');
      assert.equal(log.entity_type, 'RENTAL_AGREEMENT');
      assert.equal(log.entity_id, 'ag-coc');
      assert.equal(log.actor_id, 'nv-1');
      assert.deepEqual(log.after_data, { transaction_type: 'DEPOSIT', amount: 81000 });
    });

    describe('quét quá hạn', () => {
      const late = (over: Record<string, any> = {}) =>
        createMockSupabase({
          rental_agreements: [
            {
              agreement_id: 'ag-tre', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
              expected_pickup_at: '2026-11-01T01:00:00Z', expected_return_at: '2026-11-02T03:00:00Z',
              status: 'CHECKED_OUT', lock_version: 7, ...over,
            },
          ],
          rental_agreement_items: [
            { item_id: 'it-tre', agreement_id: 'ag-tre', model_id: 'm-vision', vehicle_id: 'v-vis-1', status: 'CHECKED_OUT' },
          ],
        });

      it('mốc quá hạn theo ân hạn đã chép vào hợp đồng, không theo cấu hình hiện hành', async () => {
        const at = { nowIso: '2026-11-02T06:00:00Z' }; // trễ 3 giờ
        const flagged = async (graceHours: number) =>
          (await serviceFor(late({ late_grace_hours: graceHours })).evaluateOverdueAndIncidents(at)).flaggedOverdue;
        assert.deepEqual(await flagged(0), ['ag-tre']);
        assert.deepEqual(await flagged(5), []);
      });

      it('mở hồ sơ sự cố theo số giờ trong cấu hình', async () => {
        const at = { nowIso: '2026-11-03T06:00:00Z' }; // quá ân hạn 25 giờ
        const mock = late();
        mock.settings.overdue_incident_hours = 48;
        assert.deepEqual(await serviceFor(mock).evaluateOverdueAndIncidents(at), {
          flaggedOverdue: ['ag-tre'],
          incidentAgreements: [],
        });
        mock.settings.overdue_incident_hours = 25;
        assert.deepEqual((await serviceFor(mock).evaluateOverdueAndIncidents(at)).incidentAgreements, ['ag-tre']);
        assert.equal(mock.db.incident_reports[0].occurred_at, '2026-11-03T06:00:00.000Z');
        assert.doesNotMatch(mock.db.incident_reports[0].description, /24 giờ/);
      });

      it('khớp phiên bản hợp đồng đã đọc, nên không ghi đè lượt gia hạn vừa xong', async () => {
        const mock = late();
        const rpc = jest.fn().mockResolvedValue({ data: null, error: { message: 'WRITE_PLAN_GUARD: flag' } });
        const res = await serviceFor(mock, { ...mock.supabaseService.getClient(), rpc }).evaluateOverdueAndIncidents({
          nowIso: '2026-11-04T03:00:00Z',
        });
        assert.deepEqual(rpc.mock.calls[0][1].p_ops[0].match, {
          agreement_id: 'ag-tre',
          status: 'CHECKED_OUT',
          lock_version: 7,
        });
        assert.deepEqual(res.incidentAgreements, []);
      });
    });

    describe('gia hạn khi khách dùng hộ chiếu', () => {
      const renting = (customer: Record<string, any>) => {
        const mock = createMockSupabase({
          rental_agreements: [
            {
              agreement_id: 'ag-hc', customer_id: 'cust-1', pickup_branch_id: 'bA', return_branch_id: 'bA',
              expected_pickup_at: '2026-09-30T01:00:00Z', expected_return_at: '2026-10-03T01:00:00Z',
              total_rental_amount: 450000, remaining_amount: 0, status: 'CHECKED_OUT',
            },
          ],
          rental_agreement_items: [
            { item_id: 'it-hc', agreement_id: 'ag-hc', model_id: 'm-vision', vehicle_id: 'v-vis-1', daily_price: 150000, rental_days: 3, status: 'CHECKED_OUT' },
          ],
        });
        Object.assign(mock.db.customers[0], customer);
        return mock;
      };
      // 17:30Z ngày 05 là 00:30 ngày 06 giờ Việt Nam
      const extend = (mock: ReturnType<typeof createMockSupabase>) =>
        serviceFor(mock).extendRental('ag-hc', { new_expected_return_at: '2026-10-05T17:30:00Z' });

      it('hộ chiếu hết hạn vào hoặc trước ngày trả mới: 400, không cộng tiền', async () => {
        const mock = renting({ id_type: 'PASSPORT', id_expiry_date: '2026-10-06' });
        await assert.rejects(
          () => extend(mock),
          (err: any) => err instanceof BadRequestException && /Hộ chiếu/.test(err.message),
        );
        assert.equal(mock.db.rental_agreements[0].total_rental_amount, 450000);
      });

      it('hồ sơ hộ chiếu cũ chưa khai ngày hết hạn: 400, báo cần bổ sung', async () => {
        await assert.rejects(
          () => extend(renting({ id_type: 'PASSPORT', id_expiry_date: null })),
          (err: any) => err instanceof BadRequestException && /thiếu ngày hết hạn hộ chiếu/.test(err.message),
        );
      });

      it('hộ chiếu còn hạn sau ngày trả mới, hoặc khách dùng CCCD: gia hạn được', async () => {
        await extend(renting({ id_type: 'PASSPORT', id_expiry_date: '2026-10-07' }));
        await extend(renting({ id_type: 'CCCD', id_expiry_date: null }));
      });
    });
  });
});
