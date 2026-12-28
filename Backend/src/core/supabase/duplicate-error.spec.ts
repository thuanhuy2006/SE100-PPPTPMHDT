import { ConflictException } from '@nestjs/common';
import { CustomersService } from '../../modules/customers/customers.service';
import { PromotionsService } from '../../modules/promotions/promotions.service';
import { StaffsService } from '../../modules/staffs/staffs.service';
import { VehiclesService } from '../../modules/vehicles/vehicles.service';
import { throwIfDuplicate } from './duplicate-error';

const duplicate = (constraint: string) => ({
  code: '23505',
  message: `duplicate key value violates unique constraint "${constraint}"`,
});

/** Client giả: đọc luôn trả `row`, ghi luôn vướng ràng buộc duy nhất. */
function clientFailingOnWrite(constraint: string, row: Record<string, unknown>) {
  const query = (result: unknown): any =>
    new Proxy(() => undefined, {
      get: (_target, prop) => {
        if (prop === 'then') return (resolve: (v: unknown) => void) => resolve(result);
        if (prop === 'insert' || prop === 'update') {
          return () => query({ data: null, error: duplicate(constraint) });
        }
        return () => query(result);
      },
    });
  return { getClient: () => ({ from: () => query({ data: row, error: null }) }) } as any;
}

describe('throwIfDuplicate', () => {
  it.each([
    ['customers_phone_key', 'Số điện thoại này đã có trong hồ sơ của khách hàng khác'],
    ['staffs_phone_key', 'Số điện thoại này đã được dùng cho nhân viên khác'],
    ['staffs_email_key', 'Email này đã được dùng cho nhân viên khác'],
    ['vehicles_license_plate_key', 'Biển số này đã có trong đội xe'],
    ['promotions_code_key', 'Mã khuyến mãi này đã tồn tại'],
  ])('%s -> báo trùng bằng tiếng Việt', (constraint, message) => {
    expect(() => throwIfDuplicate(duplicate(constraint))).toThrow(new ConflictException(message));
  });

  it('bỏ qua lỗi khác và khi không có lỗi', () => {
    expect(() => throwIfDuplicate({ code: '22001', message: 'value too long' })).not.toThrow();
    expect(() => throwIfDuplicate(null)).not.toThrow();
  });
});

describe('Lưu trùng thì service trả 409 bằng tiếng Việt', () => {
  const cases: [string, () => Promise<unknown>, string][] = [
    [
      'thêm khách trùng SĐT',
      () =>
        new CustomersService(clientFailingOnWrite('customers_phone_key', {})).create({
          full_name: 'Khách A',
          phone: '0900000001',
          id_type: 'CCCD',
        } as any),
      'Số điện thoại này đã có trong hồ sơ của khách hàng khác',
    ],
    [
      'sửa khách trùng SĐT',
      () =>
        new CustomersService(clientFailingOnWrite('customers_phone_key', {})).update('c1', {
          phone: '0900000001',
        }),
      'Số điện thoại này đã có trong hồ sơ của khách hàng khác',
    ],
    [
      'thêm xe trùng biển số',
      () =>
        new VehiclesService(clientFailingOnWrite('vehicles_license_plate_key', {})).create({
          license_plate: '49-B1 111.11',
          model_id: 'm1',
          current_branch_id: 'b1',
        } as any),
      'Biển số này đã có trong đội xe',
    ],
    [
      'sửa xe trùng biển số',
      () =>
        new VehiclesService(
          clientFailingOnWrite('vehicles_license_plate_key', { status: 'AVAILABLE', odometer: 0 }),
        ).update('v1', { license_plate: '49-B1 111.11' }),
      'Biển số này đã có trong đội xe',
    ],
    [
      'thêm mã khuyến mãi trùng',
      () =>
        new PromotionsService(clientFailingOnWrite('promotions_code_key', {})).create({
          code: 'HE2026',
          discount_type: 'FIXED_AMOUNT',
          discount_value: 10000,
          start_date: '2026-01-01',
          end_date: '2026-12-31',
        } as any),
      'Mã khuyến mãi này đã tồn tại',
    ],
    [
      'sửa mã khuyến mãi trùng',
      () =>
        new PromotionsService(clientFailingOnWrite('promotions_code_key', {})).update('p1', {
          code: 'HE2026',
        }),
      'Mã khuyến mãi này đã tồn tại',
    ],
    [
      'sửa nhân viên trùng SĐT',
      () =>
        new StaffsService(clientFailingOnWrite('staffs_phone_key', { role: 'STAFF' })).update('s1', {
          phone: '0900000001',
        }),
      'Số điện thoại này đã được dùng cho nhân viên khác',
    ],
  ];

  it.each(cases)('%s', async (_name, act, message) => {
    await expect(act()).rejects.toThrow(new ConflictException(message));
  });
});
