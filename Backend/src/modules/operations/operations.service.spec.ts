import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OperationsService } from './operations.service';
import { AUTO_OVERDUE_INCIDENT_DESCRIPTION } from '../incidents/incident.constants';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { DebtsService } from '../debts/debts.service';
import { SurchargePoliciesService } from '../surcharge-policies/surcharge-policies.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';
import { CheckinAgreementDto } from './dto/checkin.dto';

const FOUR_CHECKOUT_PHOTOS = [
  'agr-1/item-1/checkout/front.jpg',
  'agr-1/item-1/checkout/back.jpg',
  'agr-1/item-1/checkout/left.jpg',
  'agr-1/item-1/checkout/right.jpg',
];

describe('OperationsService (Field Inspection, Checkin Surcharge & Turnover)', () => {
  let service: OperationsService;
  let mockSupabaseService: any;
  let mockVehiclesService: any;
  let mockDebtsService: any;
  let mockSurchargePoliciesService: any;

  let currentAgreementStatus = 'CONFIRMED';
  let currentRemainingAmount = 0;
  let agreementItems: any[];
  let vehiclesById: Record<string, any>;
  let conflictingVehicleItems: any[];
  let rpcCalls: any[] = [];
  let storageMock: any;

  beforeEach(async () => {
    currentAgreementStatus = 'CONFIRMED';
    currentRemainingAmount = 0;
    conflictingVehicleItems = [];
    agreementItems = [
      {
        item_id: 'item-1',
        model_id: 'model-1',
        vehicle_id: 'veh-1',
        checkout_odometer: 12000,
        daily_price: 150000,
        status: 'RESERVED',
      },
    ];
    vehiclesById = {
      'veh-1': {
        vehicle_id: 'veh-1',
        model_id: 'model-1',
        current_branch_id: 'branch-1',
        odometer: 12000,
        status: 'AVAILABLE',
      },
      'veh-2': {
        vehicle_id: 'veh-2',
        model_id: 'model-1',
        current_branch_id: 'branch-1',
        odometer: 8000,
        status: 'AVAILABLE',
      },
      'veh-reserved-other': {
        vehicle_id: 'veh-reserved-other',
        model_id: 'model-1',
        current_branch_id: 'branch-1',
        odometer: 5000,
        status: 'RESERVED',
      },
      'veh-wrong-model': {
        vehicle_id: 'veh-wrong-model',
        model_id: 'model-999',
        current_branch_id: 'branch-1',
        odometer: 5000,
        status: 'AVAILABLE',
      },
      'veh-wrong-branch': {
        vehicle_id: 'veh-wrong-branch',
        model_id: 'model-1',
        current_branch_id: 'branch-999',
        odometer: 5000,
        status: 'AVAILABLE',
      },
    };
    rpcCalls = [];

    storageMock = {
      from: jest.fn().mockReturnValue({
        createSignedUploadUrl: jest.fn().mockImplementation((path: string) =>
          Promise.resolve({
            data: {
              path,
              signedUrl: `https://storage.supabase.co/upload/sign/inspection-photos/${path}?token=up-tok`,
              token: 'up-tok',
            },
            error: null,
          }),
        ),
        createSignedUrls: jest.fn().mockImplementation((paths: string[]) =>
          Promise.resolve({
            data: paths.map((p) => ({
              path: p,
              signedUrl: `https://storage.supabase.co/object/sign/inspection-photos/${p}?token=view-tok`,
              error: null,
            })),
            error: null,
          }),
        ),
      }),
    };

    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        storage: storageMock,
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
                        remaining_amount: currentRemainingAmount,
                        payment_status: currentRemainingAmount === 0 ? 'FULLY_PAID' : 'DEPOSITED',
                        customer_id: 'cust-1',
                        return_branch_id: 'branch-1',
                        expected_return_at: new Date(Date.now() + 86400000).toISOString(),
                        pickup_branch_id: 'branch-1',
                        rental_agreement_items: agreementItems,
                      },
                      error: null,
                    }),
                  ),
                }),
              }),
            };
          }

          if (table === 'rental_agreement_items') {
            const chain: any = {
              select: jest.fn().mockImplementation(() => chain),
              eq: jest.fn().mockImplementation(() => chain),
              in: jest.fn().mockImplementation(() => chain),
              neq: jest.fn().mockImplementation(() =>
                Promise.resolve({ data: conflictingVehicleItems, error: null }),
              ),
            };
            return chain;
          }

          if (table === 'vehicles') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockImplementation((_col: string, id: string) => ({
                  single: jest.fn().mockResolvedValue({
                    data: vehiclesById[id] || null,
                    error: vehiclesById[id] ? null : { message: 'not found' },
                  }),
                })),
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

          return {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            single: jest.fn().mockResolvedValue({ data: {}, error: null }),
          };
        }),
      }),
    };

    mockVehiclesService = { findOne: jest.fn() };
    mockDebtsService = { create: jest.fn().mockResolvedValue({}) };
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

      expect(res.lateFee).toBe(100000);
      expect(res.totalSurcharge).toBe(100000);
    });

    it('[Rule 3] Trả trễ > 6 giờ: Tính trọn thêm ngày thuê mới (Option B)', async () => {
      const res = await service.calculateCheckinSurcharge({
        dailyPrice: 150000,
        hoursLate: 8,
        hasNewDamage: false,
      });

      expect(res.lateFee).toBe(150000);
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
        missingHelmets: 1,
        missingRaincoats: 2,
        missingPhoneHolders: 1,
        isHeavyDirt: true,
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

  describe('BE2-11: Inspection Photos via Supabase Storage (inspection-photos)', () => {
    it('Cấp Signed Upload URL đúng bucket inspection-photos cho nhân viên đúng chi nhánh', async () => {
      const res = await service.createInspectionPhotoUploadUrl(
        'agr-1',
        { phase: 'checkout', item_id: 'item-1', content_type: 'image/jpeg', angle: 'front' },
        { role: 'STAFF', branch_id: 'branch-1' },
      );

      expect(res.bucket).toBe('inspection-photos');
      expect(res.path).toMatch(/^agr-1\/item-1\/checkout\/front-\d+-[a-f0-9]+\.jpg$/);
      expect(res.signedUrl).toContain('upload/sign/inspection-photos');
      expect(res.token).toBe('up-tok');
    });

    it('Chặn nhân viên chi nhánh khác xin link upload ảnh biên bản (403)', async () => {
      await expect(
        service.createInspectionPhotoUploadUrl(
          'agr-1',
          { phase: 'checkout', item_id: 'item-1' },
          { role: 'STAFF', branch_id: 'branch-other' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('Chặn gửi ảnh base64 data URL trực tiếp trong JSON khi giao xe (400 & không ghi DB)', async () => {
      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                checkout_odometer: 12500,
                checkout_photos: ['data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='],
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(BadRequestException);

      expect(rpcCalls).toHaveLength(0);
    });
  });

  describe('checkoutAgreement – BE2-12, BE2-15 & BE2-23 (Check-out nguyên tử, đủ 4 ảnh, đủ tiền & chống lấy xe giữ cho đơn khác)', () => {
    it('Bàn giao xe thành công trong MỘT fn_apply_write_plan kèm đủ 4 ảnh storage path & chữ ký hai bên', async () => {
      const dto = {
        agreement_id: 'agr-1',
        customer_signature: 'agr-1/item-1/checkout/customer_sig.png',
        staff_signature: 'agr-1/item-1/checkout/staff_sig.png',
        items: [
          {
            item_id: 'item-1',
            vehicle_id: 'veh-1',
            checkout_odometer: 12500,
            checkout_photos: FOUR_CHECKOUT_PHOTOS,
          },
        ],
      };

      const result = await service.checkoutAgreement(dto as any, 'staff-1');

      expect(result.success).toBe(true);
      expect(result.agreement_id).toBe('agr-1');
      expect(rpcCalls).toHaveLength(1);
      expect(rpcCalls[0].fn).toBe('fn_apply_write_plan');

      const ops = rpcCalls[0].ops;
      expect(ops[0]).toMatchObject({
        op: 'update',
        table: 'rental_agreements',
        match: { agreement_id: 'agr-1', status: 'CONFIRMED' },
        min_rows: 1,
        values: expect.objectContaining({
          status: 'CHECKED_OUT',
          checkout_customer_signature: 'agr-1/item-1/checkout/customer_sig.png',
          checkout_staff_signature: 'agr-1/item-1/checkout/staff_sig.png',
        }),
      });
      expect(ops[1]).toMatchObject({
        op: 'update',
        table: 'rental_agreement_items',
        match: { item_id: 'item-1', status: 'RESERVED' },
        min_rows: 1,
      });
      expect(ops[2]).toMatchObject({
        op: 'update',
        table: 'vehicles',
        match: { vehicle_id: 'veh-1', status: { in: ['AVAILABLE', 'RESERVED'] } },
        min_rows: 1,
        values: expect.objectContaining({ status: 'RENTED', odometer: 12500 }),
      });
    });

    it('[BE2-23] Chặn giao xe khi hợp đồng còn nợ tiền thuê (remaining_amount > 0)', async () => {
      currentRemainingAmount = 350000;

      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                checkout_odometer: 12500,
                checkout_photos: FOUR_CHECKOUT_PHOTOS,
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('[BE2-23] Chặn giao xe khi chụp thiếu 4 ảnh hiện trạng', async () => {
      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                checkout_odometer: 12500,
                checkout_photos: ['agr-1/item-1/checkout/front.jpg', 'agr-1/item-1/checkout/back.jpg'],
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('[BE2-23] Chặn giao xe đang được giữ chỗ (RESERVED) cho hợp đồng khác (409)', async () => {
      agreementItems[0].vehicle_id = null;

      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-reserved-other',
                checkout_odometer: 5500,
                checkout_photos: FOUR_CHECKOUT_PHOTOS,
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(ConflictException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('[BE2-23] Chặn giao xe nếu tìm thấy hạng mục khác đang giữ hoặc thuê cùng vehicle_id (409)', async () => {
      conflictingVehicleItems = [{ item_id: 'item-other', agreement_id: 'agr-other', status: 'RESERVED' }];

      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                checkout_odometer: 12500,
                checkout_photos: FOUR_CHECKOUT_PHOTOS,
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(ConflictException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('[BE2-23] Khi chọn xe mới lúc giao xe (chưa gán trước), guard bắt buộc xe phải ở trạng thái AVAILABLE', async () => {
      agreementItems[0].vehicle_id = null;

      await service.checkoutAgreement(
        {
          agreement_id: 'agr-1',
          items: [
            {
              item_id: 'item-1',
              vehicle_id: 'veh-2',
              checkout_odometer: 8100,
              checkout_photos: FOUR_CHECKOUT_PHOTOS,
            },
          ],
        } as any,
        'staff-1',
      );

      expect(rpcCalls[0].ops[2]).toMatchObject({
        table: 'vehicles',
        match: { vehicle_id: 'veh-2', status: 'AVAILABLE' },
        min_rows: 1,
      });
    });

    it('[BE2-12] Danh sách xe rỗng trả 400 và không ghi gì vào DB', async () => {
      await expect(
        service.checkoutAgreement({ agreement_id: 'agr-1', items: [] } as any, 'staff-1'),
      ).rejects.toThrow(BadRequestException);

      expect(rpcCalls).toHaveLength(0);
    });

    it('[BE2-12] Giao thiếu 1 trong 2 xe chưa hủy trả 400 và không ghi gì vào DB', async () => {
      agreementItems.push({
        item_id: 'item-2',
        model_id: 'model-1',
        vehicle_id: 'veh-2',
        daily_price: 150000,
        status: 'RESERVED',
      });

      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                checkout_odometer: 12500,
                checkout_photos: FOUR_CHECKOUT_PHOTOS,
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(BadRequestException);

      expect(rpcCalls).toHaveLength(0);
    });

    it('[BE2-12] Chặn giao xe sai dòng xe (model_id không khớp) và không ghi DB', async () => {
      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-wrong-model',
                checkout_odometer: 12500,
                checkout_photos: FOUR_CHECKOUT_PHOTOS,
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(BadRequestException);

      expect(rpcCalls).toHaveLength(0);
    });

    it('[BE2-12] Chặn giao xe đang ở chi nhánh khác (current_branch_id != pickup_branch_id)', async () => {
      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-wrong-branch',
                checkout_odometer: 12500,
                checkout_photos: FOUR_CHECKOUT_PHOTOS,
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(BadRequestException);

      expect(rpcCalls).toHaveLength(0);
    });

    it('Phải chặn bàn giao nếu xe chưa được gán biển số (thiếu vehicle_id)', async () => {
      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            items: [
              {
                item_id: 'item-1',
                vehicle_id: '',
                checkout_odometer: 12500,
                checkout_photos: FOUR_CHECKOUT_PHOTOS,
              },
            ],
          } as any,
          'staff-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('[BE2-12 & BE2-23] DTO @ValidateNested bắt lỗi mảng rỗng, thiếu 4 ảnh và phần tử lồng nhau không hợp lệ', async () => {
      const emptyCheckout = plainToInstance(CheckoutAgreementDto, {
        agreement_id: '11111111-1111-4111-8111-111111111111',
        items: [],
      });
      const emptyErrors = await validate(emptyCheckout);
      expect(emptyErrors.length).toBeGreaterThan(0);

      const badPhotosCheckout = plainToInstance(CheckoutAgreementDto, {
        agreement_id: '11111111-1111-4111-8111-111111111111',
        items: [
          {
            item_id: '22222222-2222-4222-8222-222222222222',
            checkout_odometer: 1000,
            checkout_photos: ['a.jpg', 'b.jpg'],
          },
        ],
      });
      const photoErrors = await validate(badPhotosCheckout);
      expect(photoErrors.some((e) => e.property === 'items' && (e.children?.length || 0) > 0)).toBe(true);

      const badNestedCheckin = plainToInstance(CheckinAgreementDto, {
        agreement_id: '11111111-1111-4111-8111-111111111111',
        items: [{ item_id: 'not-a-uuid', checkin_odometer: -1, cleaning_fee: -500 }],
      });
      const checkinErrors = await validate(badNestedCheckin);
      expect(checkinErrors.some((e) => e.property === 'items' && (e.children?.length || 0) > 0)).toBe(true);
    });
  });

  describe('checkinAgreement – BE2-15 & BE2-16 (Tách phí, chữ ký, due_date & khóa khách)', () => {
    beforeEach(() => {
      currentAgreementStatus = 'CHECKED_OUT';
      agreementItems[0].status = 'CHECKED_OUT';
    });

    it('Phải nhận lại xe thành công khi dữ liệu hợp lệ (không phát sinh nợ -> không khóa khách)', async () => {
      const dto = {
        agreement_id: 'agr-1',
        items: [{ item_id: 'item-1', checkin_odometer: 12650 }],
      };

      const result = await service.checkinAgreement(dto as any, 'staff-1');
      expect(result.success).toBe(true);
      expect(result.agreement_id).toBe('agr-1');

      const ops = rpcCalls[0].ops;
      expect(ops.find((o: any) => o.table === 'vehicles').values.status).toBe('CLEANING');
      expect(ops.some((o: any) => o.table === 'customers')).toBe(false);
    });

    it('[BE1-20] Đóng hồ sơ quá hạn tự tạo của xe vừa trả, không đụng biên bản do nhân viên lập', async () => {
      currentAgreementStatus = 'INCIDENT_PROCESSING';
      await service.checkinAgreement(
        { agreement_id: 'agr-1', items: [{ item_id: 'item-1', checkin_odometer: 12650 }] } as any,
        'staff-1',
      );
      const incidentOps = rpcCalls[0].ops.filter((o: any) => o.table === 'incident_reports');
      expect(incidentOps).toHaveLength(1);
      expect(incidentOps[0].op).toBe('update');
      expect(incidentOps[0].match).toEqual({
        agreement_id: 'agr-1',
        item_id: 'item-1',
        status: 'OPEN',
        description: AUTO_OVERDUE_INCIDENT_DESCRIPTION,
      });
      expect(incidentOps[0].values.status).toBe('RESOLVED');
    });

    it('[BE2-15 + BE2-16] Thu phí vệ sinh (cleaning_fee) & mất phụ kiện (accessory_fee) KHÔNG chuyển xe sang MAINTENANCE; xe về CLEANING, tạo nợ có due_date & khóa khách', async () => {
      const dto = {
        agreement_id: 'agr-1',
        customer_signature: 'agr-1/item-1/checkin/cust_sig.png',
        staff_signature: 'agr-1/item-1/checkin/staff_sig.png',
        items: [
          {
            item_id: 'item-1',
            checkin_odometer: 12650,
            cleaning_fee: 70000,
            cleaning_reason: 'Bùn đất nặng',
            accessory_fee: 150000,
            accessory_reason: 'Mất 1 mũ bảo hiểm',
            damage_penalty: 0,
          },
        ],
      };

      const result = await service.checkinAgreement(dto as any, 'staff-1');
      expect(result.success).toBe(true);
      expect(rpcCalls).toHaveLength(1);

      const ops = rpcCalls[0].ops;
      const vehOp = ops.find((o: any) => o.table === 'vehicles');
      expect(vehOp.values.status).toBe('CLEANING');

      const itemOp = ops.find((o: any) => o.table === 'rental_agreement_items');
      expect(itemOp.values).toMatchObject({
        cleaning_fee: 70000,
        accessory_fee: 150000,
        damage_fee: 0,
        penalty_amount: 220000,
      });

      const agOp = ops.find((o: any) => o.table === 'rental_agreements');
      expect(agOp.values).toMatchObject({
        status: 'COMPLETED',
        checkin_customer_signature: 'agr-1/item-1/checkin/cust_sig.png',
        checkin_staff_signature: 'agr-1/item-1/checkin/staff_sig.png',
      });

      const debtOps = ops.filter((o: any) => o.table === 'receivable_debts');
      expect(debtOps).toHaveLength(2);
      expect(debtOps).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            values: expect.objectContaining({
              debt_type: 'LOST_ACCESSORY',
              amount: 150000,
              due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            }),
          }),
          expect.objectContaining({
            values: expect.objectContaining({
              debt_type: 'OTHER',
              amount: 70000,
              due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            }),
          }),
        ]),
      );

      const custOp = ops.find((o: any) => o.table === 'customers');
      expect(custOp).toMatchObject({
        op: 'update',
        table: 'customers',
        match: { customer_id: 'cust-1' },
        values: expect.objectContaining({ is_restricted: true }),
      });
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
      expect(rpcCalls).toHaveLength(1);
      expect(rpcCalls[0].fn).toBe('fn_apply_write_plan');
      expect(ops[0]).toEqual(
        expect.objectContaining({
          table: 'rental_agreement_items',
          match: { item_id: 'item-1', status: 'CHECKED_OUT' },
          min_rows: 1,
        }),
      );
      const agIdx = ops.findIndex((o: any) => o.table === 'rental_agreements');
      const vehIdx = ops.findIndex((o: any) => o.table === 'vehicles');
      expect(agIdx).toBeGreaterThan(0);
      expect(vehIdx).toBeGreaterThan(agIdx);
      expect(ops[vehIdx].values.status).toBe('MAINTENANCE');
      expect(ops.find((o: any) => o.table === 'receivable_debts').values).toEqual(
        expect.objectContaining({
          debt_type: 'DAMAGE_COMPENSATION',
          amount: 500000,
          due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          description: 'Broken side mirror and scratched headlight',
          status: 'UNPAID',
        }),
      );
      expect(ops.find((o: any) => o.table === 'customers').values.is_restricted).toBe(true);
    });

    it('Chặn nhận trả lần hai cho xe đã CHECKED_IN (không tạo công nợ trùng)', async () => {
      agreementItems[0].status = 'CHECKED_IN';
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
        items: [{ item_id: 'item-1', checkin_odometer: -5 }],
      };

      await expect(service.checkinAgreement(dto as any, 'staff-1')).rejects.toThrow(BadRequestException);
    });
  });
});

describe('OperationsService.getInspection – BE2-09, BE2-11 & BE2-15 (Biên bản giao nhận)', () => {
  const agreementRow = {
    agreement_id: 'agr-1',
    customer_id: 'cust-1',
    pickup_branch_id: 'br-1',
    return_branch_id: 'br-1',
    status: 'COMPLETED',
    checkout_customer_signature: 'agr-1/item-1/checkout/cust_sig.png',
    checkout_staff_signature: 'agr-1/item-1/checkout/staff_sig.png',
    checkin_customer_signature: 'agr-1/item-1/checkin/cust_sig.png',
    checkin_staff_signature: 'agr-1/item-1/checkin/staff_sig.png',
    items: [
      {
        item_id: 'item-1',
        status: 'CHECKED_IN',
        vehicle: { vehicle_id: 'veh-1', license_plate: '59A1-12345' },
        accessories: [{ name: 'Mũ bảo hiểm', quantity: 2 }],
        checkout_odometer: 12000,
        checkout_photos: [
          'agr-1/item-1/checkout/f.jpg',
          'agr-1/item-1/checkout/b.jpg',
          'agr-1/item-1/checkout/l.jpg',
          'agr-1/item-1/checkout/r.jpg',
        ],
        checkout_staff_id: 'staff-1',
        checkin_odometer: 12350,
        checkin_photos: ['agr-1/item-1/checkin/f2.jpg'],
        checkin_staff_id: 'staff-2',
        late_fee: '0.00',
        damage_fee: '0.00',
        accessory_fee: '0.00',
        cleaning_fee: '50000.00',
        penalty_amount: '50000.00',
      },
    ],
  };

  const makeService = (agreement: any) => {
    const client = {
      storage: {
        from: jest.fn().mockReturnValue({
          createSignedUrls: jest.fn().mockImplementation((paths: string[]) =>
            Promise.resolve({
              data: paths.map((p) => ({
                path: p,
                signedUrl: `https://signed.supabase.co/inspection-photos/${p}?token=abc`,
                error: null,
              })),
              error: null,
            }),
          ),
        }),
      },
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

  it('Trả về đủ Phiếu giao & Phiếu nhận kèm Signed URLs (BE2-11), tách phí & chữ ký hai bên (BE2-15)', async () => {
    const res = await makeService(agreementRow).getInspection('agr-1', {
      role: 'STAFF',
      branch_id: 'br-1',
    } as any);

    expect(res.checkout_customer_signature).toContain('signed.supabase.co/inspection-photos/agr-1/item-1/checkout/cust_sig.png');
    expect(res.checkin_staff_signature).toContain('signed.supabase.co/inspection-photos/agr-1/item-1/checkin/staff_sig.png');

    const item = res.items[0];
    expect(item.checkout.odometer).toBe(12000);
    expect(item.checkout.photos).toHaveLength(4);
    expect(item.checkout.photos[0]).toContain('https://signed.supabase.co/inspection-photos/agr-1/item-1/checkout/f.jpg');
    expect(item.checkout.photo_paths).toHaveLength(4);
    expect(item.checkout.staff_name).toBe('NV Giao');
    expect(item.checkin.odometer).toBe(12350);
    expect(item.checkin.staff_name).toBe('NV Nhận');
    expect(item.checkin.cleaning_fee).toBe(50000);
    expect(item.checkin.damage_fee).toBe(0);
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
