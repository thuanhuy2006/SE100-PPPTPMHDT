import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

const mockCustomers = [
  {
    customer_id: 'c0000000-0000-0000-0000-000000000001',
    full_name: 'Nguyễn Văn Thuận',
    phone: '0987654321',
    email: 'thuan.nguyen@example.com',
  },
];

describe('CustomersService (UTC-01 to UTC-06 & Customer Eligibility)', () => {
  let service: CustomersService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomersService,
        { provide: SupabaseService, useValue: mockSupabaseService },
      ],
    }).compile();

    service = module.get<CustomersService>(CustomersService);
  });

  describe('validateLicenseEligibility (UTC-01 to UTC-06)', () => {
    it('UTC-01: Customer Age 17 years 364 days (< 18) -> Throws BadRequestException', () => {
      expect(() =>
        service.validateLicenseEligibility(17.99, 'A1', 110),
      ).toThrow(BadRequestException);
    });

    it('UTC-02: Customer Age exactly 18 years 0 days -> Eligible = true', () => {
      const result = service.validateLicenseEligibility(18, 'A1', 110);
      expect(result.eligible).toBe(true);
      expect(result.reasons).toEqual([]);
    });

    it('UTC-03: License Class A1 renting exact 125cc (Honda Air Blade 125) -> Eligible = true', () => {
      const result = service.validateLicenseEligibility(20, 'A1', 125);
      expect(result.eligible).toBe(true);
      expect(result.reasons).toEqual([]);
    });

    it('UTC-04: License Class A1 renting 126cc (> 125cc limit) -> Throws BadRequestException', () => {
      expect(() =>
        service.validateLicenseEligibility(20, 'A1', 126),
      ).toThrow(BadRequestException);
    });

    it('UTC-05: License Class A1 renting 155cc (Yamaha Exciter 155) -> Throws BadRequestException', () => {
      expect(() =>
        service.validateLicenseEligibility(20, 'A1', 155),
      ).toThrow(BadRequestException);
    });

    it('UTC-06: License Class A renting 155cc -> Eligible = true', () => {
      const result = service.validateLicenseEligibility(20, 'A', 155);
      expect(result.eligible).toBe(true);
      expect(result.reasons).toEqual([]);
    });
  });

  describe('checkEligibility & Customer CRUD', () => {
    it('Phải trả về eligible: true cho khách hàng không bị giới hạn', async () => {
      const mockClient = {
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: {
                  customer_id: 'c-1',
                  is_restricted: false,
                  kyc_status: 'ORIGINAL_VERIFIED',
                  date_of_birth: '2000-01-01',
                  license_class: 'A1',
                  license_expiry_date: '2099-01-01',
                },
                error: null,
              }),
            }),
          }),
        }),
      };
      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const res = await service.checkEligibility('c-1');
      expect(res.eligible).toBe(true);
    });

    it('Phải trả về eligible: false khi khách hàng đang bị restricted', async () => {
      const mockClient = {
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: { customer_id: 'c-1', is_restricted: true },
                error: null,
              }),
            }),
          }),
        }),
      };
      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const res = await service.checkEligibility('c-1');
      expect(res.eligible).toBe(false);
      expect(res.reason).toContain('hạn chế');
    });

    it('Phải trả về danh sách khách hàng từ findAll', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            order: jest.fn().mockResolvedValue({ data: mockCustomers, error: null }),
          }),
        }),
      });

      const customers = await service.findAll();
      expect(customers.length).toBeGreaterThan(0);
    });

    it('findAll đặt từ khoá tìm kiếm trong dấu nháy để không đổi được điều kiện lọc', async () => {
      const or = jest.fn();
      const chain: any = {
        or: (f: string) => {
          or(f);
          return chain;
        },
        order: jest.fn().mockResolvedValue({ data: [], error: null }),
      };
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue(chain) }),
      });

      await service.findAll('a,is_restricted.eq.true');
      expect(or).toHaveBeenCalledWith(
        'full_name.ilike."%a,is_restricted.eq.true%",phone.ilike."%a,is_restricted.eq.true%",id_number.ilike."%a,is_restricted.eq.true%"',
      );
    });

    it('Phải tạo được thông tin khách hàng mới từ create', async () => {
      const dto = {
        full_name: 'Trần Văn Test',
        phone: '0909123456',
        email: 'test@example.com',
        address: 'Thủ Đức, TP.HCM',
        id_type: 'CCCD' as const,
        id_number: '079201009999',
      };
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          insert: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: { customer_id: 'c-new', ...dto },
                error: null,
              }),
            }),
          }),
        }),
      });
      const created = await service.create(dto);
      expect(created.full_name).toBe(dto.full_name);
      expect(created.customer_id).toBeDefined();
    });

    it('Chỉ ADMIN được đổi user_id của hồ sơ khách; STAFF gửi user_id thì bị bỏ qua', async () => {
      const updates: any[] = [];
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          update: jest.fn((payload: any) => {
            updates.push(payload);
            const chain: any = {};
            chain.eq = () => chain;
            chain.select = () => chain;
            chain.single = async () => ({ data: { customer_id: 'c-1', ...payload }, error: null });
            return chain;
          }),
        }),
      });

      await service.update('c-1', { full_name: 'A', user_id: 'u-other' } as any, { role: 'STAFF', profile: {} });
      expect(updates[0]).not.toHaveProperty('user_id');
      expect(updates[0].full_name).toBe('A');

      await service.update('c-1', { user_id: 'u-new' } as any, { role: 'ADMIN', profile: {} });
      expect(updates[1].user_id).toBe('u-new');
    });

    it('Phải chặn CUSTOMER xem/cập nhật/kiểm tra tín nhiệm hồ sơ của khách hàng khác (IDOR)', async () => {
      const caller = { role: 'CUSTOMER', profile: { id: 'c-1' } };
      await expect(service.findOne('c-other', caller)).rejects.toThrow('chính mình');
      await expect(service.checkEligibility('c-other', caller)).rejects.toThrow('chính mình');
      await expect(service.update('c-other', { full_name: 'Hack' } as any, caller)).rejects.toThrow(
        'chính mình',
      );
    });
  });
});
