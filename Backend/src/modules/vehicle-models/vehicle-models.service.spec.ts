import { Test, TestingModule } from '@nestjs/testing';
import { VehicleModelsService, SEED_VEHICLE_MODELS } from './vehicle-models.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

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
              order: jest.fn().mockResolvedValue({ data: SEED_VEHICLE_MODELS, error: null }),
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
                data: SEED_VEHICLE_MODELS[0],
                error: null,
              }),
            }),
          }),
        }),
      });

      const model = await service.findOne(SEED_VEHICLE_MODELS[0].model_id);
      expect(model.model_name).toBe(SEED_VEHICLE_MODELS[0].model_name);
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
});
