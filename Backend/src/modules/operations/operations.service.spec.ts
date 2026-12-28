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
import { SupabaseService } from '../../core/supabase/supabase.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { DebtsService } from '../debts/debts.service';
import { CheckoutAgreementDto } from './dto/checkout.dto';

const FOUR_CHECKOUT_PHOTOS = [
  'agr-1/item-1/checkout/front.jpg',
  'agr-1/item-1/checkout/back.jpg',
  'agr-1/item-1/checkout/left.jpg',
  'agr-1/item-1/checkout/right.jpg',
];

describe('OperationsService (Field Inspection & Turnover)', () => {
  let service: OperationsService;
  let mockSupabaseService: any;
  let mockVehiclesService: any;
  let mockDebtsService: any;

  let currentAgreementStatus = 'CONFIRMED';
  let currentRemainingAmount = 0;
  let agreementItems: any[];
  let vehiclesById: Record<string, any>;
  let conflictingVehicleItems: any[];
  let customer: any;
  let unpaidDebts: any[];
  let lockVersion: number | undefined;
  let rpcCalls: any[] = [];
  let storageMock: any;

  beforeEach(async () => {
    currentAgreementStatus = 'CONFIRMED';
    currentRemainingAmount = 0;
    conflictingVehicleItems = [];
    lockVersion = undefined;
    unpaidDebts = [];
    customer = {
      customer_id: 'cust-1',
      kyc_status: 'PRE_VERIFIED',
      is_restricted: false,
      id_type: 'CCCD',
      id_number: '079200000001',
      id_front_image_url: 'front.jpg',
      id_back_image_url: 'back.jpg',
      date_of_birth: '1995-01-01',
      license_number: '790000000001',
      license_class: 'A',
      license_expiry_date: '2099-12-31',
      license_image_url: 'gplx.jpg',
    };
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
                        lock_version: lockVersion,
                        expected_pickup_at: '2099-03-01T02:00:00.000Z',
                        expected_return_at: '2099-03-03T02:00:00.000Z',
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

          if (table === 'customers') {
            return {
              select: () => ({
                eq: () => ({ single: () => Promise.resolve({ data: customer, error: null }) }),
              }),
            };
          }

          if (table === 'receivable_debts') {
            return {
              select: () => ({
                eq: () => ({ eq: () => Promise.resolve({ data: unpaidDebts, error: null }) }),
              }),
            };
          }

          if (table === 'vehicle_models') {
            return {
              select: () => ({
                in: () =>
                  Promise.resolve({
                    data: [
                      { model_id: 'model-1', model_name: 'Vision', displacement: 110, vehicle_type: 'SCOOTER' },
                      { model_id: 'model-big', model_name: 'Winner X', displacement: 150, vehicle_type: 'MANUAL_CLUTCH' },
                    ].filter((m) => agreementItems.some((i) => i.model_id === m.model_id)),
                    error: null,
                  }),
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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OperationsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: VehiclesService, useValue: mockVehiclesService },
        { provide: DebtsService, useValue: mockDebtsService },
      ],
    }).compile();

    service = module.get<OperationsService>(OperationsService);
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

    it('trạm nào cũng xin được link ảnh nhận xe khi xe còn ở ngoài; ảnh giao xe vẫn chỉ trạm giao', async () => {
      const other = { role: 'STAFF', branch_id: 'branch-3' };
      const link = (phase: 'checkout' | 'checkin') =>
        service.createInspectionPhotoUploadUrl('agr-1', { phase, item_id: 'item-1' }, other);

      currentAgreementStatus = 'CHECKED_OUT';
      expect((await link('checkin')).path).toContain('agr-1/item-1/checkin/');
      await expect(link('checkout')).rejects.toThrow(ForbiddenException);
      currentAgreementStatus = 'COMPLETED';
      await expect(link('checkin')).rejects.toThrow(ForbiddenException);
    });

    it('Chặn gửi ảnh base64 data URL trực tiếp trong JSON khi giao xe (400 & không ghi DB)', async () => {
      await expect(
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            originals_verified: true,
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
        originals_verified: true,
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
            originals_verified: true,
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
            originals_verified: true,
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
            originals_verified: true,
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
            originals_verified: true,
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
          originals_verified: true,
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
        service.checkoutAgreement({ agreement_id: 'agr-1', originals_verified: true, items: [] } as any, 'staff-1'),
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
            originals_verified: true,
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
            originals_verified: true,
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
            originals_verified: true,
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
            originals_verified: true,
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

    describe('[NV-02] Giấy tờ gốc, điều kiện thuê và bảo hiểm lúc giao', () => {
      const checkout = (over: any = {}) =>
        service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            originals_verified: true,
            items: [
              {
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                checkout_odometer: 12500,
                checkout_photos: FOUR_CHECKOUT_PHOTOS,
              },
            ],
            ...over,
          } as any,
          'staff-1',
        );

      it.each([undefined, false])('chưa tick đã xem bản gốc (%s) → 400, không ghi gì', async (originals_verified) => {
        await expect(checkout({ originals_verified })).rejects.toThrow(/bản gốc/);
        expect(rpcCalls).toHaveLength(0);
      });

      it('DTO từ chối khi thiếu originals_verified hoặc gửi false', async () => {
        const errorsFor = async (over: any) =>
          (
            await validate(
              plainToInstance(CheckoutAgreementDto, {
                agreement_id: '11111111-1111-4111-8111-111111111111',
                items: [
                  {
                    item_id: '22222222-2222-4222-8222-222222222222',
                    checkout_odometer: 1000,
                    checkout_photos: FOUR_CHECKOUT_PHOTOS,
                  },
                ],
                ...over,
              }),
            )
          ).map((e) => e.property);
        expect(await errorsFor({})).toEqual(['originals_verified']);
        expect(await errorsFor({ originals_verified: false })).toEqual(['originals_verified']);
        expect(await errorsFor({ originals_verified: true })).toEqual([]);
      });

      it('ghi người và giờ đối chiếu, chuyển hồ sơ khách thành ORIGINAL_VERIFIED trong cùng một lần ghi', async () => {
        await checkout();
        expect(rpcCalls).toHaveLength(1);
        const ops = rpcCalls[0].ops;
        expect(ops[0].values).toMatchObject({
          originals_verified_at: expect.any(String),
          originals_verified_by: 'staff-1',
        });
        expect(ops.find((o: any) => o.table === 'customers')).toMatchObject({
          op: 'update',
          match: { customer_id: 'cust-1' },
          min_rows: 1,
          values: { kyc_status: 'ORIGINAL_VERIFIED' },
        });
      });

      it('[NV-06] ghi nhật ký giao xe trong cùng lần ghi: xe, ODO, người giao', async () => {
        await service.checkoutAgreement(
          {
            agreement_id: 'agr-1',
            originals_verified: true,
            items: [{ item_id: 'item-1', vehicle_id: 'veh-1', checkout_odometer: 12500, checkout_photos: FOUR_CHECKOUT_PHOTOS }],
          } as any,
          'staff-1',
          { role: 'STAFF', branch_id: 'branch-1', profile: { id: 'staff-1', fullName: 'Nhân viên A' } } as any,
        );
        expect(rpcCalls).toHaveLength(1);
        expect(rpcCalls[0].ops.filter((o: any) => o.table === 'audit_logs').map((o: any) => o.values)).toEqual([
          expect.objectContaining({
            actor_id: 'staff-1',
            action: 'HANDOVER_VEHICLE',
            entity_type: 'RENTAL_AGREEMENT',
            entity_id: 'agr-1',
            branch_id: 'branch-1',
            before_data: { status: 'CONFIRMED' },
            after_data: {
              status: 'CHECKED_OUT',
              items: [{ item_id: 'item-1', vehicle_id: 'veh-1', checkout_odometer: 12500 }],
            },
          }),
        ]);
      });

      it('khách có hồ sơ PENDING: xem bản gốc tại quầy thì giao được', async () => {
        customer.kyc_status = 'PENDING';
        await expect(checkout()).resolves.toMatchObject({ success: true });
      });

      it.each([
        ['bằng lái hết hạn trước ngày trả', () => (customer.license_expiry_date = '2099-03-02'), /GPLX hết hạn/],
        ['hộ chiếu hết hạn đúng ngày trả', () => {
          Object.assign(customer, { id_type: 'PASSPORT', id_expiry_date: '2099-03-03' });
        }, /Hộ chiếu phải còn hạn/],
        ['khách đang bị khóa quyền thuê', () => (customer.is_restricted = true), /hạn chế/],
        ['khách còn công nợ', () => unpaidDebts.push({ debt_id: 'debt-1' }), /công nợ/],
        ['bằng A1 mới không lái được xe 150cc', () => {
          customer.license_class = 'A1';
          customer.license_issue_date = '2025-06-01';
          agreementItems[0].model_id = 'model-big';
          vehiclesById['veh-1'].model_id = 'model-big';
        }, /125cc/],
        ['hồ sơ thiếu số CCCD/hộ chiếu', () => (customer.id_number = null), /CCCD\/Hộ chiếu/],
      ])('đã tick vẫn từ chối: %s', async (_name, arrange, message) => {
        arrange();
        await expect(checkout()).rejects.toThrow(message);
        expect(rpcCalls).toHaveLength(0);
      });

      it('bảo hiểm xe hết hạn trước ngày trả dự kiến → 400, nêu biển số', async () => {
        Object.assign(vehiclesById['veh-1'], { license_plate: '59A1-12345', insurance_expiry_date: '2099-03-02' });
        await expect(checkout()).rejects.toThrow(/59A1-12345/);
        expect(rpcCalls).toHaveLength(0);
      });

      it('bảo hiểm còn hạn qua ngày trả dự kiến → giao được', async () => {
        Object.assign(vehiclesById['veh-1'], { license_plate: '59A1-12345', insurance_expiry_date: '2099-03-03' });
        await expect(checkout()).resolves.toMatchObject({ success: true });
      });

      it('chỉ ghi khi hợp đồng chưa đổi kể từ lúc đọc (lock_version)', async () => {
        lockVersion = 7;
        await checkout();
        expect(rpcCalls[0].ops[0].match).toEqual({ agreement_id: 'agr-1', status: 'CONFIRMED', lock_version: 7 });
      });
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
    return new OperationsService({ getClient: () => client } as any, {} as any, {} as any);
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

  it('biên bản của hợp đồng cũ dùng chữ ký cấp hợp đồng khi xe không có chữ ký riêng', async () => {
    const old = await makeService(agreementRow).getInspection('agr-1', { role: 'ADMIN' });
    expect(old.items[0].checkin.customer_signature).toContain('agr-1/item-1/checkin/cust_sig.png');
    expect(old.items[0].checkin.staff_signature).toContain('agr-1/item-1/checkin/staff_sig.png');

    const perVehicle = await makeService({
      ...agreementRow,
      checkin_customer_signature: null,
      checkin_staff_signature: null,
      items: [
        {
          ...agreementRow.items[0],
          actual_return_branch_id: 'br-3',
          checkin_customer_signature: 'agr-1/item-1/checkin/own.png',
        },
        { ...agreementRow.items[0], item_id: 'item-2', status: 'CHECKED_OUT' },
      ],
    }).getInspection('agr-1', { role: 'ADMIN' });
    expect(perVehicle.items[0].checkin.customer_signature).toContain('own.png');
    expect(perVehicle.items[0].checkin.staff_signature).toBeNull();
    expect(perVehicle.items[0].checkin.return_branch_id).toBe('br-3');
    expect(perVehicle.items[1].checkin.customer_signature).toBeNull();
    // Trang chưa hiển thị chữ ký theo xe vẫn thấy chữ ký của lần trả gần nhất
    expect(perVehicle.checkin_customer_signature).toContain('own.png');
  });

  it('nhân viên trạm khác xem được biên bản khi xe còn ở ngoài, bị 403 khi hợp đồng đã hoàn tất', async () => {
    const other = { role: 'STAFF', branch_id: 'br-3' } as any;
    await expect(
      makeService({ ...agreementRow, status: 'CHECKED_OUT' }).getInspection('agr-1', other),
    ).resolves.toBeDefined();
    await expect(makeService(agreementRow).getInspection('agr-1', other)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('Hợp đồng không tồn tại trả 404', async () => {
    await expect(makeService(null).getInspection('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});
