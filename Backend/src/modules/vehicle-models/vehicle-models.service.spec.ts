import { Test, TestingModule } from '@nestjs/testing';
import { VehicleModelsService } from './vehicle-models.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

const mockVehicleModels = [
  {
    model_id: 'm0000000-0000-0000-0000-000000000001',
    model_name: 'Honda Vision 2024 Smartkey',
    brand: 'Honda',
    vehicle_type: 'SCOOTER',
    displacement: 110,
    daily_rent_price: 150000,
    status: 'ACTIVE',
  },
  {
    model_id: 'm0000000-0000-0000-0000-000000000002',
    model_name: 'Honda Air Blade 125cc',
    brand: 'Honda',
    vehicle_type: 'SCOOTER',
    displacement: 125,
    daily_rent_price: 180000,
    status: 'ACTIVE',
  },
  {
    model_id: 'm0000000-0000-0000-0000-000000000003',
    model_name: 'Yamaha Exciter 155 VVA',
    brand: 'Yamaha',
    vehicle_type: 'MANUAL_CLUTCH',
    displacement: 155,
    daily_rent_price: 200000,
    status: 'ACTIVE',
  },
  {
    model_id: 'm0000000-0000-0000-0000-000000000004',
    model_name: 'Honda Wave Alpha 110',
    brand: 'Honda',
    vehicle_type: 'SEMI_AUTOMATIC',
    displacement: 110,
    daily_rent_price: 100000,
    status: 'ACTIVE',
  },
];

describe('VehicleModelsService (Catalog & Model Management)', () => {
  let service: VehicleModelsService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VehicleModelsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
      ],
    }).compile();

    service = module.get<VehicleModelsService>(VehicleModelsService);
  });

  describe('Vehicle Models Query', () => {
    it('Phải trả về danh sách các dòng xe (Vision, Air Blade, Exciter...)', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              order: jest.fn().mockResolvedValue({ data: mockVehicleModels, error: null }),
            }),
          }),
        }),
      });

      const res = await service.findAll();
      expect(res.length).toBeGreaterThanOrEqual(4);
      expect(res.some((m) => m.displacement === 110)).toBe(true);
      expect(res.some((m) => m.displacement === 125)).toBe(true);
      expect(res.some((m) => m.displacement === 155)).toBe(true);
    });

    it('Phải lấy được thông tin chi tiết một dòng xe theo model_id', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: mockVehicleModels[0],
                error: null,
              }),
            }),
          }),
        }),
      });

      const model = await service.findOne(mockVehicleModels[0].model_id);
      expect(model.model_name).toBe(mockVehicleModels[0].model_name);
      expect(model.displacement).toBe(110);
    });

    it('Phải tạo được dòng xe mới', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          insert: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: { model_id: 'm-new', model_name: 'Honda SH 160i', displacement: 160 },
                error: null,
              }),
            }),
          }),
        }),
      });

      const created = await service.create({
        model_name: 'Honda SH 160i',
        brand: 'Honda',
        vehicle_type: 'SCOOTER',
        displacement: 160,
        daily_rent_price: 350000,
      });

      expect(created.model_name).toBe('Honda SH 160i');
    });
  });

  describe('[NV-06] nhật ký đổi giá thuê', () => {
    const admin = { role: 'ADMIN', profile: { id: 'staff-1', fullName: 'Quản trị viên A' } };
    let model: any;
    let plans: any[][];
    let directUpdates: any[];

    beforeEach(() => {
      model = { ...mockVehicleModels[0] };
      plans = [];
      directUpdates = [];
      const query: any = {
        select: () => query,
        eq: () => query,
        update: (values: any) => {
          directUpdates.push(values);
          Object.assign(model, values);
          return query;
        },
        single: async () => ({ data: { ...model }, error: null }),
      };
      mockSupabaseService.getClient.mockReturnValue({
        from: () => query,
        rpc: async (_fn: string, { p_ops }: any) => {
          plans.push(p_ops);
          Object.assign(model, p_ops[0].values);
          return { data: [], error: null };
        },
      });
    });

    it('đổi giá: giá mới và nhật ký ghi cùng nhau, các trường khác vẫn lưu', async () => {
      const id = model.model_id;
      const saved = await service.update(id, { daily_rent_price: 170000, description: 'Xe mới' }, admin);

      expect(saved).toMatchObject({ daily_rent_price: 170000, description: 'Xe mới' });
      expect(directUpdates).toEqual([]);
      expect(plans).toHaveLength(1);
      expect(plans[0]).toHaveLength(2);
      expect(plans[0][0]).toMatchObject({
        op: 'update',
        table: 'vehicle_models',
        match: { model_id: id, daily_rent_price: '150000.00' },
        min_rows: 1,
        values: { daily_rent_price: 170000, description: 'Xe mới' },
      });
      expect(plans[0][1].values).toMatchObject({
        actor_id: 'staff-1',
        action: 'UPDATE_MODEL_PRICE',
        entity_type: 'VEHICLE_MODEL',
        entity_id: id,
        before_data: { model_name: 'Honda Vision 2024 Smartkey', daily_rent_price: 150000 },
        after_data: { model_name: 'Honda Vision 2024 Smartkey', daily_rent_price: 170000 },
      });
    });

    it('không đổi giá thì không có nhật ký', async () => {
      await service.update(model.model_id, { daily_rent_price: 150000, description: 'Xe mới' }, admin);
      expect(plans).toEqual([]);
      expect(directUpdates).toHaveLength(1);
    });
  });
});
