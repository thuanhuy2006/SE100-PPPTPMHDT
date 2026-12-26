import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import { CustomersService } from './modules/customers/customers.service';
import { UpdateCustomerDto } from './modules/customers/dto/update-customer.dto';
import { VehiclesService } from './modules/vehicles/vehicles.service';
import { UpdateVehicleDto } from './modules/vehicles/dto/update-vehicle.dto';
import { MaintenanceRecordsService } from './modules/maintenance-records/maintenance-records.service';
import { validateCustomerLegalAndLicenseEligibility } from './modules/rental-agreements/rental-domain.engine';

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
  const setup = (status: string, records: Row[] = []) => {
    const db = {
      vehicles: [{ vehicle_id: 'v-1', current_branch_id: 'b-1', odometer: 5000, status }] as Row[],
      maintenance_records: records,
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
    ['missing license expiry', { license_class: 'A', license_expiry_date: null }, 'ngày hết hạn GPLX'],
    ['KYC pending', { license_class: 'A', kyc_status: 'PENDING' }, 'KYC'],
    ['A1 on a 155cc bike', { license_class: 'A1' }, '125cc'],
    ['license expires mid-trip', { license_class: 'A', license_expiry_date: '2027-01-11' }, 'hết hạn trước'],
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
