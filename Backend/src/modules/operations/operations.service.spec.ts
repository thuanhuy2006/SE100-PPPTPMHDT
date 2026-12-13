import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { OperationsService } from './operations.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { DebtsService } from '../debts/debts.service';
import { SurchargePoliciesService } from '../surcharge-policies/surcharge-policies.service';

describe('OperationsService (Field Inspection, Checkin Surcharge & Turnover)', () => {
  let service: OperationsService;
  let mockSupabaseService: any;
  let mockVehiclesService: any;
  let mockDebtsService: any;
  let mockSurchargePoliciesService: any;

  let currentAgreementStatus = 'CONFIRMED';
  let itemStatus: string | undefined;
  let rpcCalls: any[] = [];

  beforeEach(async () => {
    currentAgreementStatus = 'CONFIRMED';
    itemStatus = 'CHECKED_OUT';
    rpcCalls = [];

    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        rpc: jest.fn().mockImplementation((fn: string, args: any) => {
          rpcCalls.push({ fn, ops: args.p_ops });
          return Promise.resolve({ data: [], error: null });
        }),
        from: jest.fn().mockImplementation((table: string) => {
          if (table === 'rental_agreements') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  single: jest.fn().mockImplementation(() =>
                    Promise.resolve({
                      data: {
                        agreement_id: 'agr-1',
                        status: currentAgreementStatus,
                        customer_id: 'cust-1',
                        return_branch_id: 'branch-1',
                        expected_return_at: new Date(Date.now() + 86400000).toISOString(),
                        pickup_branch_id: 'branch-1',
                        rental_agreement_items: [
                          {
                            item_id: 'item-1',
                            vehicle_id: 'veh-1',
                            checkout_odometer: 12000,
                            daily_price: 150000,
                            status: itemStatus,
                          },
                        ],
                      },
                      error: null,
                    }),
                  ),
                }),
              }),
              update: jest.fn().mockImplementation((updateData: any) => {
                if (updateData.status) {
                  currentAgreementStatus = updateData.status;
                }
                return {
                  eq: jest.fn().mockReturnValue({
                    select: jest.fn().mockReturnValue({
                      single: jest.fn().mockResolvedValue({
                        data: { agreement_id: 'agr-1', status: updateData.status || 'CHECKED_OUT' },
                        error: null,
                      }),
                    }),
                  }),
                };
              }),
            };
          }

          if (table === 'vehicles') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: { vehicle_id: 'veh-1', odometer: 12000, status: 'AVAILABLE' },
                    error: null,
                  }),
                }),
              }),
              update: jest.fn().mockReturnValue({
                eq: jest.fn().mockResolvedValue({ data: {}, error: null }),
              }),
            };
          }

          if (table === 'staffs') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  maybeSingle: jest.fn().mockResolvedValue({
                    data: { staff_id: 'staff-1' },
                    error: null,
                  }),
                }),
              }),
            };
          }

          if (table === 'rental_agreement_items') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  neq: jest.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
              update: jest.fn().mockReturnValue({
                eq: jest.fn().mockResolvedValue({ data: {}, error: null }),
              }),
            };
          }

          return {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            single: jest.fn().mockResolvedValue({ data: {}, error: null }),
            update: jest.fn().mockReturnValue({
              eq: jest.fn().mockResolvedValue({ data: {}, error: null }),
            }),
          };
        }),
      }),
    };

    mockVehiclesService = {
      findOne: jest.fn(),
    };

    mockDebtsService = {
      create: jest.fn().mockResolvedValue({}),
    };

    mockSurchargePoliciesService = {
      getActivePolicyMap: jest.fn().mockResolvedValue({
        HELMET_LOST: 150000,
        RAINCOAT_LOST: 50000,
        PHONE_HOLDER_LOST: 100000,
        HEAVY_DIRT_CLEANING: 70000,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OperationsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: VehiclesService, useValue: mockVehiclesService },
        { provide: DebtsService, useValue: mockDebtsService },
        { provide: SurchargePoliciesService, useValue: mockSurchargePoliciesService },
      ],
    }).compile();

    service = module.get<OperationsService>(OperationsService);
  });

  describe('calculateCheckinSurcharge (Business Rules & Surcharge Policies)', () => {
    it('[Rule 1] Trả đúng giờ hoặc trễ <= 2 giờ: Miễn phí hoàn toàn', async () => {
      const res = await service.calculateCheckinSurcharge({
        dailyPrice: 150000,
        hoursLate: 1.5,
        hasNewDamage: false,
      });

      expect(res.lateFee).toBe(0);
      expect(res.damageFee).toBe(0);
      expect(res.accessoryFee).toBe(0);
      expect(res.cleaningFee).toBe(0);
      expect(res.totalSurcharge).toBe(0);
    });

    it('[Rule 2] Trả trễ 2 đến 6 giờ: Tính 50% đơn giá thuê 1 ngày (Option B)', async () => {
      const res = await service.calculateCheckinSurcharge({
        dailyPrice: 200000,
        hoursLate: 4,
        hasNewDamage: false,
      });

      expect(res.lateFee).toBe(100000); // 200,000 * 0.5
      expect(res.totalSurcharge).toBe(100000);
    });

    it('[Rule 3] Trả trễ > 6 giờ: Tính trọn thêm ngày thuê mới (Option B)', async () => {
      const res = await service.calculateCheckinSurcharge({
        dailyPrice: 150000,
        hoursLate: 8,
        hasNewDamage: false,
      });

      expect(res.lateFee).toBe(150000); // ceil(8/24) = 1 day -> 150,000
      expect(res.totalSurcharge).toBe(150000);
    });

    it('[Rule 4] Phát hiện hư hỏng mới nhưng không có báo giá gara xưởng -> Throws BadRequestException', async () => {
      await expect(
        service.calculateCheckinSurcharge({
          dailyPrice: 150000,
          hasNewDamage: true,
          garageRepairQuoteAmount: null,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('[Rule 5] Tính đúng phụ thu mất phụ kiện & vệ sinh theo chính sách cấu hình', async () => {
      const res = await service.calculateCheckinSurcharge({
        dailyPrice: 150000,
        missingHelmets: 1, // 150,000
        missingRaincoats: 2, // 2 * 50,000 = 100,000
        missingPhoneHolders: 1, // 100,000
        isHeavyDirt: true, // 70,000
        hasNewDamage: false,
      });

      expect(res.accessoryFee).toBe(350000);
      expect(res.cleaningFee).toBe(70000);
      expect(res.totalSurcharge).toBe(420000);
    });

    it('[Rule 6] Tổng hợp: Trễ 3h + Mất 1 mũ bảo hiểm + Báo giá gara xưởng 500,000 VND', async () => {
      const res = await service.calculateCheckinSurcharge({
        dailyPrice: 200000,
        hoursLate: 3,
        missingHelmets: 1,
        hasNewDamage: true,
        garageRepairQuoteAmount: 500000,
      });

      expect(res.lateFee).toBe(100000);
      expect(res.accessoryFee).toBe(150000);
      expect(res.damageFee).toBe(500000);
      expect(res.totalSurcharge).toBe(750000);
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
    beforeEach(() => {
      currentAgreementStatus = 'CHECKED_OUT';
    });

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

    it('Phải nhận lại xe thành công khi hợp đồng ở trạng thái INCIDENT_PROCESSING và xe hỏng sang MAINTENANCE', async () => {
      currentAgreementStatus = 'INCIDENT_PROCESSING';
      const dto = {
        agreement_id: 'agr-1',
        items: [
          {
            item_id: 'item-1',
            checkin_odometer: 12650,
            damage_penalty: 500000,
            penalty_reason: 'Broken side mirror and scratched headlight',
          },
        ],
      };

      const result = await service.checkinAgreement(dto as any, 'staff-1');
      expect(result.success).toBe(true);
      expect(result.agreement_id).toBe('agr-1');
      expect(result.status).toBe('COMPLETED');

      const ops = rpcCalls[0].ops;
      // Cả lần nhận xe là MỘT lời gọi RPC (một transaction)
      expect(rpcCalls).toHaveLength(1);
      expect(rpcCalls[0].fn).toBe('fn_apply_write_plan');
      // Bước đầu là "giành" item đang CHECKED_OUT
      expect(ops[0]).toEqual(
        expect.objectContaining({
          table: 'rental_agreement_items',
          match: { item_id: 'item-1', status: 'CHECKED_OUT' },
          min_rows: 1,
        }),
      );
      // Hợp đồng COMPLETED trước, xe hư đặt MAINTENANCE sau để không bị trigger đổi về CLEANING
      const agIdx = ops.findIndex((o: any) => o.table === 'rental_agreements');
      const vehIdx = ops.findIndex((o: any) => o.table === 'vehicles');
      expect(agIdx).toBeGreaterThan(0);
      expect(vehIdx).toBeGreaterThan(agIdx);
      expect(ops[vehIdx].values.status).toBe('MAINTENANCE');
      expect(ops.find((o: any) => o.table === 'receivable_debts').values).toEqual(
        expect.objectContaining({
          debt_type: 'DAMAGE_COMPENSATION',
          amount: 500000,
          description: 'Broken side mirror and scratched headlight',
          status: 'UNPAID',
        }),
      );
    });

    it('Chặn nhận trả lần hai cho xe đã CHECKED_IN (không tạo công nợ trùng)', async () => {
      itemStatus = 'CHECKED_IN';
      const dto = {
        agreement_id: 'agr-1',
        items: [{ item_id: 'item-1', checkin_odometer: 12650, damage_penalty: 500000 }],
      };

      await expect(service.checkinAgreement(dto as any, 'staff-1')).rejects.toThrow(ConflictException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('Chặn một item xuất hiện hai lần trong cùng yêu cầu', async () => {
      const dto = {
        agreement_id: 'agr-1',
        items: [
          { item_id: 'item-1', checkin_odometer: 12650 },
          { item_id: 'item-1', checkin_odometer: 12650 },
        ],
      };

      await expect(service.checkinAgreement(dto as any, 'staff-1')).rejects.toThrow(BadRequestException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('Hai yêu cầu nhận xe đồng thời: DB báo vi phạm điều kiện -> 409', async () => {
      mockSupabaseService
        .getClient()
        .rpc.mockResolvedValueOnce({
          data: null,
          error: { code: 'P0001', message: 'WRITE_PLAN_GUARD: check in item item-1 matched 0 row(s)' },
        });
      const dto = { agreement_id: 'agr-1', items: [{ item_id: 'item-1', checkin_odometer: 12650 }] };

      await expect(service.checkinAgreement(dto as any, 'staff-1')).rejects.toThrow(ConflictException);
    });

    it('Nhân viên chi nhánh khác không được nhận xe trả', async () => {
      const dto = { agreement_id: 'agr-1', items: [{ item_id: 'item-1', checkin_odometer: 12650 }] };

      await expect(
        service.checkinAgreement(dto as any, 'staff-1', { role: 'STAFF', branch_id: 'branch-9' }),
      ).rejects.toThrow(ForbiddenException);
      expect(rpcCalls).toHaveLength(0);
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

describe('OperationsService.getInspection – BE2-09 (Biên bản giao nhận)', () => {
  const agreementRow = {
    agreement_id: 'agr-1',
    customer_id: 'cust-1',
    pickup_branch_id: 'br-1',
    return_branch_id: 'br-1',
    status: 'COMPLETED',
    items: [
      {
        item_id: 'item-1',
        status: 'CHECKED_IN',
        vehicle: { vehicle_id: 'veh-1', license_plate: '59A1-12345' },
        accessories: [{ name: 'Mũ bảo hiểm', quantity: 2 }],
        checkout_odometer: 12000,
        checkout_photos: ['f.jpg', 'b.jpg', 'l.jpg', 'r.jpg'],
        checkout_staff_id: 'staff-1',
        checkin_odometer: 12350,
        checkin_photos: ['f2.jpg'],
        checkin_staff_id: 'staff-2',
        penalty_amount: '50000.00',
      },
    ],
  };

  const makeService = (agreement: any) => {
    const client = {
      from: jest.fn((table: string) => {
        if (table === 'rental_agreements') {
          return {
            select: () => ({
              eq: () => ({
                single: () =>
                  Promise.resolve(agreement ? { data: agreement, error: null } : { data: null, error: { message: 'x' } }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            in: () =>
              Promise.resolve({
                data: [
                  { staff_id: 'staff-1', full_name: 'NV Giao' },
                  { staff_id: 'staff-2', full_name: 'NV Nhận' },
                ],
                error: null,
              }),
          }),
        };
      }),
    };
    return new OperationsService({ getClient: () => client } as any, {} as any, {} as any, {} as any);
  };

  it('Trả về đủ Phiếu giao & Phiếu nhận kèm ảnh, phụ kiện, ODO và tên nhân viên', async () => {
    const res = await makeService(agreementRow).getInspection('agr-1', {
      role: 'STAFF',
      branch_id: 'br-1',
    } as any);

    const item = res.items[0];
    expect(item.checkout.odometer).toBe(12000);
    expect(item.checkout.photos).toHaveLength(4);
    expect(item.checkout.staff_name).toBe('NV Giao');
    expect(item.checkin.odometer).toBe(12350);
    expect(item.checkin.staff_name).toBe('NV Nhận');
    expect(item.checkin.penalty_amount).toBe(50000);
    expect(item.accessories).toHaveLength(1);
  });

  it('Khách hàng sở hữu hợp đồng được xem, khách khác bị 403', async () => {
    const service = makeService(agreementRow);

    await expect(
      service.getInspection('agr-1', { role: 'CUSTOMER', profile: { id: 'cust-1' } }),
    ).resolves.toBeDefined();
    await expect(
      service.getInspection('agr-1', { role: 'CUSTOMER', profile: { id: 'cust-2' } }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('Hợp đồng không tồn tại trả 404', async () => {
    await expect(makeService(null).getInspection('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});
