import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthModule } from './core/auth/auth.module';
import { AuthService } from './core/auth/auth.service';
import { MailService } from './core/mail/mail.service';
import { OtpService } from './core/auth/otp.service';
import { SupabaseService } from './core/supabase/supabase.service';
import { SupabaseModule } from './core/supabase/supabase.module';
import { PromotionsService } from './modules/promotions/promotions.service';
import { ReportsService } from './modules/reports/reports.service';
import { CustomersService } from './modules/customers/customers.service';
import { CreateCustomerDto } from './modules/customers/dto/create-customer.dto';
import { UpdateCustomerDto } from './modules/customers/dto/update-customer.dto';
import { VehiclesService } from './modules/vehicles/vehicles.service';
import { UpdateVehicleDto } from './modules/vehicles/dto/update-vehicle.dto';
import { MaintenanceRecordsService } from './modules/maintenance-records/maintenance-records.service';
import {
  evaluateSinglePromotion,
  validateCustomerLegalAndLicenseEligibility,
} from './modules/rental-agreements/rental-domain.engine';

type Row = Record<string, any>;

/** Supabase giả trong bộ nhớ: đủ cho select / update / insert với eq, in, gte, lte. */
function fakeSupabase(db: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let inserted: Row[] | null = null;
    const run = () => {
      if (inserted) {
        db[table].push(...inserted);
        return inserted;
      }
      const rows = (db[table] || []).filter((r) => filters.every((f) => f(r)));
      if (patch) rows.forEach((r) => Object.assign(r, patch));
      return rows.map((r) => ({ ...r }));
    };
    const q: any = {
      select: () => q,
      order: () => q,
      limit: () => q,
      update: (v: Row) => ((patch = v), q),
      insert: (v: Row | Row[]) => ((inserted = Array.isArray(v) ? v : [v]), q),
      eq: (c: string, v: any) => (filters.push((r) => r[c] === v), q),
      in: (c: string, v: any[]) => (filters.push((r) => v.includes(r[c])), q),
      gte: (c: string, v: any) => (filters.push((r) => new Date(r[c]) >= new Date(v)), q),
      lte: (c: string, v: any) => (filters.push((r) => new Date(r[c]) <= new Date(v)), q),
      single: async () => {
        const [row] = run();
        return row ? { data: row, error: null } : { data: null, error: { message: '0 rows' } };
      },
      then: (ok: any, fail: any) => Promise.resolve({ data: run(), error: null }).then(ok, fail),
    };
    return q;
  };
  return { getClient: () => ({ from }) } as any;
}

const pipe = new ValidationPipe({ whitelist: true, transform: true });
const viaDto = (body: Row, metatype: any) => pipe.transform(body, { type: 'body', metatype });

const fullProfile = {
  customer_id: 'c-1',
  user_id: 'u-1',
  kyc_status: 'ORIGINAL_VERIFIED',
  is_restricted: false,
  date_of_birth: '2000-01-01',
  license_class: 'A1',
  license_issue_date: '2025-06-01',
  license_expiry_date: '2099-01-01',
};
const staff = { role: 'STAFF', branch_id: 'b-1' } as any;
const manager = { role: 'MANAGER', branch_id: 'b-1' } as any;
const customerCaller = { role: 'CUSTOMER', profile: { id: 'c-1' } };

describe('BE3-21: KYC status and maintenance fields are persisted', () => {
  it('staff can change kyc_status and it survives the validation pipe', async () => {
    const db = { customers: [{ ...fullProfile, kyc_status: 'PENDING' }] };
    const dto = await viaDto({ kyc_status: 'PRE_VERIFIED' }, UpdateCustomerDto);
    await new CustomersService(fakeSupabase(db)).update('c-1', dto, staff);
    expect(db.customers[0].kyc_status).toBe('PRE_VERIFIED');
  });

  it('ORIGINAL_VERIFIED is refused on create/update but may be echoed back unchanged', async () => {
    const db = { customers: [{ ...fullProfile, kyc_status: 'PENDING' }] };
    const service = new CustomersService(fakeSupabase(db));
    const dto = { kyc_status: 'ORIGINAL_VERIFIED', full_name: 'Tên mới' } as any;
    await expect(service.update('c-1', dto, staff)).rejects.toThrow('verify-original');
    await expect(service.create(dto)).rejects.toThrow('verify-original');

    db.customers[0].kyc_status = 'ORIGINAL_VERIFIED';
    await service.update('c-1', dto, staff);
    expect(db.customers[0]).toMatchObject({ kyc_status: 'ORIGINAL_VERIFIED', full_name: 'Tên mới' });
  });

  it('customers cannot change kyc_status, user_id or is_restricted', async () => {
    const db = { customers: [{ ...fullProfile, kyc_status: 'PENDING', is_restricted: true }] };
    await new CustomersService(fakeSupabase(db)).update(
      'c-1',
      { kyc_status: 'ORIGINAL_VERIFIED', user_id: 'u-other', is_restricted: false } as any,
      customerCaller,
    );
    expect(db.customers[0]).toMatchObject({ kyc_status: 'PENDING', user_id: 'u-1', is_restricted: true });
  });

  it('maintenance_interval_km and last_maintenance_odo are saved', async () => {
    const db = { vehicles: [{ vehicle_id: 'v-1', current_branch_id: 'b-1', odometer: 5000, status: 'AVAILABLE' }] };
    const dto = await viaDto({ maintenance_interval_km: 3000, last_maintenance_odo: 4000 }, UpdateVehicleDto);
    const service = new VehiclesService(fakeSupabase(db));
    await service.update('v-1', dto, staff);
    expect(db.vehicles[0]).toMatchObject({ maintenance_interval_km: 3000, last_maintenance_odo: 4000 });
    await expect(service.update('v-1', { last_maintenance_odo: 6000 }, staff)).rejects.toThrow(BadRequestException);
  });
});

describe('BE3-24: manual vehicle status changes', () => {
  const setup = (status: string, records: Row[] = [], incidents: Row[] = []) => {
    const db = {
      vehicles: [{ vehicle_id: 'v-1', current_branch_id: 'b-1', odometer: 5000, status }] as Row[],
      maintenance_records: records,
      incident_reports: incidents,
      rental_agreement_items: [] as Row[],
      transfer_order_items: [] as Row[],
    };
    return { db, service: new VehiclesService(fakeSupabase(db)) };
  };

  it.each(['RENTED', 'RESERVED', 'IN_TRANSIT'])('%s cannot be moved to AVAILABLE, even by ADMIN', async (status) => {
    const { db, service } = setup(status);
    await expect(service.update('v-1', { status: 'AVAILABLE' }, { role: 'ADMIN' })).rejects.toThrow(ConflictException);
    expect(db.vehicles[0].status).toBe(status);
  });

  it('system-managed statuses cannot be set by hand', async () => {
    const { service } = setup('AVAILABLE');
    await expect(service.update('v-1', { status: 'RENTED' }, manager)).rejects.toThrow(ConflictException);
  });

  it('a form that sends the current status back still saves other fields', async () => {
    const { db, service } = setup('RENTED');
    await service.update('v-1', { status: 'RENTED', odometer: 5100 }, staff);
    expect(db.vehicles[0]).toMatchObject({ status: 'RENTED', odometer: 5100 });
  });

  it('odometer cannot go down', async () => {
    const { service } = setup('AVAILABLE');
    await expect(service.update('v-1', { odometer: 4999 }, { role: 'ADMIN' })).rejects.toThrow('giảm ODO');
  });

  it('only ADMIN / MANAGER can decommission', async () => {
    const { db, service } = setup('AVAILABLE');
    await expect(service.update('v-1', { status: 'DECOMMISSIONED' }, staff)).rejects.toThrow(ForbiddenException);
    await service.update('v-1', { status: 'DECOMMISSIONED' }, manager);
    expect(db.vehicles[0].status).toBe('DECOMMISSIONED');
  });

  describe('[NV-04] xe thất lạc', () => {
    const lost = (over: Row = {}): Row => ({
      incident_id: 'inc-1',
      vehicle_id: 'v-1',
      status: 'RESOLVED',
      resolution_type: 'VEHICLE_LOST',
      vehicle_found_at: null,
      ...over,
    });

    it.each(['AVAILABLE', 'CLEANING', 'MAINTENANCE'])(
      'LOST không chuyển sang %s bằng form được, kể cả ADMIN',
      async (status) => {
        const { db, service } = setup('LOST', [], [lost()]);
        await expect(service.update('v-1', { status: status as any }, { role: 'ADMIN' })).rejects.toThrow(
          'Đã tìm thấy xe',
        );
        expect(db.vehicles[0].status).toBe('LOST');
      },
    );

    it('chỉ ADMIN thanh lý được xe LOST, bằng form hoặc bằng nút xóa', async () => {
      const { db, service } = setup('LOST', [], [lost()]);
      await expect(service.update('v-1', { status: 'DECOMMISSIONED' }, manager)).rejects.toThrow(ForbiddenException);
      await expect(service.remove('v-1', manager)).rejects.toThrow(ForbiddenException);
      expect(db.vehicles[0].status).toBe('LOST');
      await service.update('v-1', { status: 'DECOMMISSIONED' }, { role: 'ADMIN' });
      expect(db.vehicles[0].status).toBe('DECOMMISSIONED');
    });

    it('xe mất đã thanh lý không khôi phục bằng form khi hồ sơ chưa ghi nhận tìm thấy', async () => {
      const { db, service } = setup('DECOMMISSIONED', [], [lost()]);
      await expect(service.update('v-1', { status: 'CLEANING' }, { role: 'ADMIN' })).rejects.toThrow('Đã tìm thấy xe');
      db.incident_reports[0].vehicle_found_at = '2026-12-01T00:00:00Z';
      await service.update('v-1', { status: 'CLEANING' }, { role: 'ADMIN' });
      expect(db.vehicles[0].status).toBe('CLEANING');
    });
  });

  it('a vehicle with an open maintenance record must be closed through the record', async () => {
    const { service } = setup('MAINTENANCE', [{ record_id: 'm-1', vehicle_id: 'v-1', status: 'IN_PROGRESS' }]);
    await expect(service.update('v-1', { status: 'AVAILABLE' }, staff)).rejects.toThrow('phiếu bảo dưỡng');
  });

  it.each([
    ['CLEANING', 'CLEANING'],
    [undefined, 'AVAILABLE'],
  ])('cancelling a record with previous status %s returns the vehicle to %s', async (previous, expected) => {
    const { db } = setup('MAINTENANCE', [
      { record_id: 'm-1', vehicle_id: 'v-1', branch_id: 'b-1', status: 'IN_PROGRESS', previous_vehicle_status: previous },
    ]);
    await new MaintenanceRecordsService(fakeSupabase(db)).cancel('m-1', staff);
    expect(db.vehicles[0].status).toBe(expected);
  });
});

describe('BE3-25: eligibility endpoint and booking share one rule', () => {
  const trip = { pickupAt: '2027-01-10T01:00:00Z', returnAt: '2027-01-12T01:00:00Z', modelIds: ['m-155'] };
  const models = [{ model_id: 'm-155', model_name: 'Exciter', displacement: 155, vehicle_type: 'MANUAL_CLUTCH' }];

  it.each<[string, Row, string | null]>([
    ['complete profile', { license_class: 'A' }, null],
    ['missing date of birth', { license_class: 'A', date_of_birth: null }, 'ngày sinh'],
    ['missing license class', { license_class: null }, 'hạng GPLX'],
    ['international permit without expiry', { license_class: 'INTERNATIONAL', license_expiry_date: null }, 'ngày hết hạn GPLX'],
    ['permanent class A license (no expiry)', { license_class: 'A', license_expiry_date: null }, null],
    ['permanent pre-2025 A1 license (no expiry)', { license_class: 'A1', license_issue_date: '2020-01-01', license_expiry_date: null }, null],
    ['KYC pending', { license_class: 'A', kyc_status: 'PENDING' }, 'KYC'],
    ['A1 on a 155cc bike', { license_class: 'A1' }, '125cc'],
    ['license expires mid-trip', { license_class: 'A', license_expiry_date: '2027-01-11' }, 'hết hạn trước'],
    ['passport valid past the return date', { license_class: 'A', id_type: 'PASSPORT', id_expiry_date: '2027-01-13' }, null],
    ['passport without expiry', { license_class: 'A', id_type: 'PASSPORT', id_expiry_date: null }, 'ngày hết hạn hộ chiếu'],
    ['passport expires mid-trip', { license_class: 'A', id_type: 'PASSPORT', id_expiry_date: '2027-01-11' }, 'Hộ chiếu phải còn hạn sau ngày trả xe'],
    ['CCCD ignores the passport expiry column', { license_class: 'A', id_type: 'CCCD', id_expiry_date: '2020-01-01' }, null],
  ])('%s', async (_name, override, reason) => {
    const customer = { ...fullProfile, ...override, receivable_debts: [] };
    const service = new CustomersService(fakeSupabase({ customers: [customer], vehicle_models: models }));
    const fromApi = await service.checkEligibility('c-1', staff, trip);
    const fromBooking = validateCustomerLegalAndLicenseEligibility({ customer, unpaidDebts: [], models, ...trip });

    expect(fromApi).toEqual(fromBooking);
    expect(fromApi.eligible).toBe(reason === null);
    if (reason) expect(fromApi.reason).toContain(reason);
  });
});

describe('NV-06: passport expiry is stored and re-checked', () => {
  const passport = {
    ...fullProfile,
    id_type: 'PASSPORT',
    id_number: 'B1234567',
    id_expiry_date: '2030-01-01',
    id_front_image_url: 'u-1/front.jpg',
    license_number: '790123',
    license_image_url: 'u-1/license.jpg',
  };

  it('create saves the expiry date sent by the form', async () => {
    const db = { customers: [] as Row[] };
    const dto = await viaDto(
      { full_name: 'Khách', phone: '0900000001', id_type: 'PASSPORT', id_number: 'B1234567', id_expiry_date: '2030-01-01' },
      CreateCustomerDto,
    );
    await new CustomersService(fakeSupabase(db)).create(dto);
    expect(db.customers[0].id_expiry_date).toBe('2030-01-01');
  });

  it('update can clear it when the customer switches to CCCD', async () => {
    const db = { customers: [{ ...passport }] };
    const dto = await viaDto({ id_type: 'CCCD', id_expiry_date: null }, UpdateCustomerDto);
    await new CustomersService(fakeSupabase(db)).update('c-1', dto, staff);
    expect(db.customers[0]).toMatchObject({ id_type: 'CCCD', id_expiry_date: null });
  });

  it('a value that is not a date is refused', async () => {
    await expect(viaDto({ id_expiry_date: 'năm sau' }, UpdateCustomerDto)).rejects.toThrow(BadRequestException);
  });

  it('a customer changing the date after staff checked the original loses ORIGINAL_VERIFIED', async () => {
    const db = { customers: [{ ...passport }] };
    const service = new CustomersService(fakeSupabase(db));
    await service.update('c-1', { id_expiry_date: '2030-01-01' }, customerCaller);
    expect(db.customers[0].kyc_status).toBe('ORIGINAL_VERIFIED');
    await service.update('c-1', { id_expiry_date: '2035-01-01' }, customerCaller);
    expect(db.customers[0].kyc_status).toBe('PRE_VERIFIED');
  });

  it('a passport profile without an expiry date is not complete', async () => {
    const db = { customers: [{ ...passport, id_expiry_date: null, kyc_status: 'PENDING' }] };
    await new CustomersService(fakeSupabase(db)).update('c-1', { full_name: 'Khách' }, customerCaller);
    expect(db.customers[0].kyc_status).toBe('PENDING');
  });
});

describe('BE3-23: auth endpoints are rate limited per IP', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [SupabaseModule, AuthModule] })
      .overrideProvider(SupabaseService)
      .useValue(fakeSupabase({}))
      .overrideProvider(MailService)
      .useValue({})
      .overrideProvider(OtpService)
      .useValue({})
      .overrideProvider(AuthService)
      .useValue({ login: async () => ({ ok: true }), sendRegisterOtp: async () => ({ ok: true }) })
      .compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });
  afterAll(() => app.close());

  it.each([
    ['login', 10],
    ['otp/send', 5],
  ])('POST /auth/%s returns 429 after %i calls in a minute', async (route, limit) => {
    const statuses: number[] = [];
    for (let i = 0; i <= limit; i++) {
      statuses.push((await fetch(`${baseUrl}/auth/${route}`, { method: 'POST' })).status);
    }
    expect(statuses.slice(0, limit)).toEqual(Array(limit).fill(200));
    expect(statuses[limit]).toBe(429);
  });
});

describe('BE3-26: one promotion rule in Vietnam time', () => {
  const promo = {
    promotion_id: 'p-1',
    code: 'TET',
    status: 'ACTIVE',
    discount_type: 'PERCENTAGE',
    discount_value: 10,
    start_date: '2027-01-02',
    end_date: '2027-01-02',
    applicable_model_ids: ['m-1', 'm-2'],
  };
  const typed = (model_ids?: string[]) =>
    new PromotionsService(fakeSupabase({ promotions: [promo] })).validateAndCalculate({
      code: 'tet',
      total_rental_amount: 200000,
      model_ids,
    });
  const auto = (modelIds?: string[]) =>
    evaluateSinglePromotion({ promo, totalRentalAmount: 200000, modelIds });

  afterEach(() => jest.useRealTimers());

  it.each([
    ['2027-01-01T16:59:00Z', false], // 23:59 ngày 01/01 giờ VN
    ['2027-01-01T17:01:00Z', true], // 00:01 ngày 02/01 giờ VN
    ['2027-01-02T16:59:00Z', true],
    ['2027-01-02T17:01:00Z', false],
  ])('at %s valid = %s for typed and auto-selected codes', async (now, valid) => {
    jest.useFakeTimers({ now: new Date(now), doNotFake: ['nextTick', 'setImmediate'] });
    expect(auto(['m-1']) !== null).toBe(valid);
    if (valid) expect(await typed(['m-1'])).toEqual(auto(['m-1']));
    else await expect(typed(['m-1'])).rejects.toThrow('hết hạn');
  });

  it.each([[['m-1', 'm-3']], [[]], [undefined]])(
    'a model-restricted code is refused for %j',
    async (modelIds) => {
      jest.useFakeTimers({ now: new Date('2027-01-02T05:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
      expect(auto(modelIds)).toBeNull();
      await expect(typed(modelIds)).rejects.toThrow('dòng xe');
    },
  );
});

describe('BE3-27: revenue by branch matches revenue by day and the finance report', () => {
  const day1 = '2026-12-20T03:00:00Z';
  const day2 = '2026-12-20T18:00:00Z'; // 21/12 giờ VN
  const db = {
    branches: [
      { branch_id: 'b-1', branch_name: 'A' },
      { branch_id: 'b-2', branch_name: 'B' },
    ],
    rental_agreements: [
      { pickup_branch_id: 'b-1', status: 'COMPLETED', total_rental_amount: 1000, discount_amount: 100, created_at: day1 },
      { pickup_branch_id: 'b-2', status: 'CONFIRMED', total_rental_amount: 500, discount_amount: 0, created_at: day2 },
      { pickup_branch_id: 'b-2', status: 'CANCELLED', total_rental_amount: 700, discount_amount: 0, created_at: day2 },
    ],
    receivable_debts: [],
    payment_transactions: [
      { transaction_id: 't1', branch_id: 'b-1', status: 'SUCCESS', transaction_type: 'RENTAL_PAYMENT', amount: 900, created_at: day1 },
      { transaction_id: 't2', branch_id: 'b-2', status: 'SUCCESS', transaction_type: 'DEPOSIT', amount: 210, created_at: day2 },
      { transaction_id: 't3', branch_id: 'b-2', status: 'SUCCESS', transaction_type: 'REFUND', amount: 210, created_at: day2 },
      { transaction_id: 't4', branch_id: 'b-1', status: 'PENDING', transaction_type: 'REFUND', amount: 50, created_at: day2 },
      { transaction_id: 't5', branch_id: 'b-1', status: 'SUCCESS', transaction_type: 'SURCHARGE', amount: 80, created_at: day1 },
      { transaction_id: 't6', branch_id: 'b-1', status: 'SUCCESS', transaction_type: 'REVERSAL', related_transaction_id: 't5', amount: 80, created_at: day2 },
    ],
  };
  const range = { startDate: '2026-12-20', endDate: '2026-12-21' };

  it('totals agree and only confirmed refunds are deducted', async () => {
    const service = new ReportsService(fakeSupabase(db));
    const byBranch = await service.getRevenueByBranch(range.startDate, range.endDate);
    const byDay = await service.getRevenueByDay(range);
    const finance = await service.getFinanceReport(range);

    expect(byBranch).toEqual([
      expect.objectContaining({ branch_id: 'b-1', total_revenue: 900, gross_revenue: 1000, net_revenue: 900, refund_amount: 0, collected_amount: 900 }),
      expect.objectContaining({ branch_id: 'b-2', total_revenue: 500, gross_revenue: 500, net_revenue: 500, refund_amount: 210, collected_amount: 0 }),
    ]);
    expect(byDay.map((d) => d.date)).toEqual(['2026-12-20', '2026-12-21']);

    const sum = (rows: any[], key: string) => rows.reduce((s, r) => s + r[key], 0);
    for (const key of ['agreements_count', 'gross_revenue', 'discount_amount', 'net_revenue', 'refund_amount', 'collected_amount']) {
      expect(sum(byBranch, key)).toBe(sum(byDay, key));
    }
    expect(sum(byDay, 'collected_amount')).toBe(finance.cashflow.net_collected);
    expect(sum(byDay, 'net_revenue')).toBe(finance.revenue.net_rental_revenue);
  });
});
