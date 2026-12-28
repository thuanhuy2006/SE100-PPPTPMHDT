import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateVehicleDto } from './create-vehicle.dto';
import { UpdateVehicleDto } from './update-vehicle.dto';

const base = {
  model_id: '7d9f1c1e-6a52-4b6a-9f2f-0c8a5b1d2e3f',
  current_branch_id: '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d',
  license_plate: '49-B1 888.88',
};
const errorsOf = (dto: any, body: object) => validateSync(plainToInstance(dto, body) as object).map((e) => e.property);

describe('CreateVehicleDto [FIX-05]', () => {
  it.each(['AVAILABLE', 'CLEANING', 'MAINTENANCE', undefined])('nhận xe mới ở trạng thái %s', (status) => {
    expect(errorsOf(CreateVehicleDto, { ...base, ...(status && { status }) })).toEqual([]);
  });

  it.each(['RENTED', 'RESERVED', 'IN_TRANSIT', 'DECOMMISSIONED', 'LOST'])(
    'từ chối xe mới ở trạng thái %s vì chưa có hợp đồng hay lệnh nào',
    (status) => {
      expect(errorsOf(CreateVehicleDto, { ...base, status })).toEqual(['status']);
    },
  );

  it('sửa xe vẫn nhận các trạng thái như trước', () => {
    expect(errorsOf(UpdateVehicleDto, { status: 'DECOMMISSIONED' })).toEqual([]);
  });
});
