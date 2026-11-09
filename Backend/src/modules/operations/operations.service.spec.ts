import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { OperationsService } from './operations.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { VehiclesService } from '../vehicles/vehicles.service';

describe('OperationsService (UTC-09 to UTC-12 Decision Table & Operations)', () => {
  let service: OperationsService;
  let mockSupabaseService: any;
  let mockVehiclesService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          update: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({ data: {}, error: null }),
          }),
        }),
      }),
    };

    mockVehiclesService = {
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OperationsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: VehiclesService, useValue: mockVehiclesService },
      ],
    }).compile();

    service = module.get<OperationsService>(OperationsService);
  });

  describe('calculateCheckinSurcharge (UTC-09 to UTC-12 Decision Table)', () => {
    it('UTC-09: [Rule 1] Perfect Return: On-time, full fuel, 2 helmets & raincoats intact -> Surcharge = 0 VND', () => {
      const res = service.calculateCheckinSurcharge({
        hoursLate: 0,
        missingFuelLiters: 0,
        missingHelmets: 0,
        missingRaincoats: 0,
        hasNewDamage: false,
      });

      expect(res.totalSurcharge).toBe(0);
      expect(res.subtotal).toBe(0);
      expect(res.discountAmount).toBe(0);
    });

    it('UTC-10: [Rule 2] Cumulative Surcharge: 2h late (60k) + 1L fuel (30k) + 1 helmet (150k) = 240,000 VND', () => {
      const res = service.calculateCheckinSurcharge({
        hoursLate: 2,
        missingFuelLiters: 1,
        missingHelmets: 1,
        missingRaincoats: 0,
        hasNewDamage: false,
      });

      expect(res.totalSurcharge).toBe(240000);
      expect(res.subtotal).toBe(240000);
    });

    it('UTC-11: [Rule 3] New damage without garage repair quote -> Throws BadRequestException (400)', () => {
      expect(() =>
        service.calculateCheckinSurcharge({
          hasNewDamage: true,
          garageRepairQuoteAmount: null,
        }),
      ).toThrow(BadRequestException);
    });

    it('UTC-12: [Rule 4] Authorized Manager Discount: 20% discount on 500k -> 400,000 VND', () => {
      const res = service.calculateCheckinSurcharge({
        hoursLate: 2, // 60k
        missingHelmets: 1, // 150k
        hasNewDamage: true,
        garageRepairQuoteAmount: 290000, // 60k + 150k + 290k = 500k
        discountPercent: 20,
        managerId: 'BM01',
        reason: 'Khách hàng thân thiết',
      });

      expect(res.subtotal).toBe(500000);
      expect(res.discountAmount).toBe(100000);
      expect(res.totalSurcharge).toBe(400000);
    });

    it('Duyệt giảm giá mà thiếu Manager ID hoặc Lý do -> Throws BadRequestException', () => {
      expect(() =>
        service.calculateCheckinSurcharge({
          hoursLate: 2,
          discountPercent: 20,
          managerId: '',
          reason: '',
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('checkoutAgreement (Check-out bàn giao xe)', () => {
    it('Phải bàn giao xe thành công khi dữ liệu hợp lệ', async () => {
      const dto = {
        agreement_id: 'agr-1',
        items: [
          {
            item_id: 'item-1',
            vehicle_id: 'veh-1',
            checkout_odometer: 12500,
          },
        ],
      };

      const result = await service.checkoutAgreement(dto as any, 'staff-1');
      expect(result.success).toBe(true);
      expect(result.agreement_id).toBe('agr-1');
    });

    it('Phải chặn bàn giao nếu xe chưa được gán biển số (thiếu vehicle_id)', async () => {
      const dto = {
        agreement_id: 'agr-1',
        items: [
          {
            item_id: 'item-1',
            vehicle_id: '',
            checkout_odometer: 12500,
          },
        ],
      };

      await expect(service.checkoutAgreement(dto as any, 'staff-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('checkinAgreement (Check-in nhận lại xe)', () => {
    it('Phải nhận lại xe thành công khi dữ liệu hợp lệ', async () => {
      const dto = {
        agreement_id: 'agr-1',
        items: [
          {
            item_id: 'item-1',
            checkin_odometer: 12650,
          },
        ],
      };

      const result = await service.checkinAgreement(dto as any, 'staff-1');
      expect(result.success).toBe(true);
      expect(result.agreement_id).toBe('agr-1');
    });

    it('Phải chặn checkin nếu ODO âm', async () => {
      const dto = {
        agreement_id: 'agr-1',
        items: [
          {
            item_id: 'item-1',
            checkin_odometer: -5,
          },
        ],
      };

      await expect(service.checkinAgreement(dto as any, 'staff-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});
