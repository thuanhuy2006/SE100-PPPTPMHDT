import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SupabaseService } from './core/supabase/supabase.service';
import { StorageService } from './core/supabase/storage.service';
import { AuthService } from './core/auth/auth.service';
import { JwtAuthGuard } from './core/auth/guards/jwt-auth.guard';
import { RolesGuard } from './core/auth/guards/roles.guard';
import { StaffsService } from './modules/staffs/staffs.service';
import { CustomersService } from './modules/customers/customers.service';
import { BranchesService } from './modules/branches/branches.service';
import { VehiclesService } from './modules/vehicles/vehicles.service';
import { VehicleModelsService } from './modules/vehicle-models/vehicle-models.service';
import { PromotionsService } from './modules/promotions/promotions.service';
import { ReportsService } from './modules/reports/reports.service';
import { PaymentsService } from './modules/payments/payments.service';

describe('BE3-09 -> BE3-19 Regression Tests (SANG)', () => {
  describe('BE3-12: SupabaseService fail-fast on missing env', () => {
    it('throws clear error when SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing', () => {
      const svc = new SupabaseService({
        get: (key: string) => (key === 'SUPABASE_URL' ? '' : undefined),
      } as any);
      expect(() => svc.onModuleInit()).toThrow(/SUPABASE_URL/);
      expect(() => svc.onModuleInit()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
    });

    it('throws when SUPABASE_URL is not a valid http/https URL', () => {
      const svc = new SupabaseService({
        get: (key: string) =>
          key === 'SUPABASE_URL' ? 'invalid-url' : 'some-key',
      } as any);
      expect(() => svc.onModuleInit()).toThrow(/SUPABASE_URL/);
    });
  });

  describe('BE3-11: StorageService & Customers KYC signed URLs', () => {
    it('rejects path traversal and creates signed upload/view URLs', async () => {
      const createSignedUploadUrl = jest.fn().mockResolvedValue({
        data: { path: 'u1/id_front.jpg', signedUrl: 'https://signed-upload', token: 'tok' },
        error: null,
      });
      const createSignedUrl = jest.fn().mockResolvedValue({
        data: { signedUrl: 'https://signed-view' },
        error: null,
      });
      const storage = new StorageService({
        getClient: () => ({
          storage: { from: () => ({ createSignedUploadUrl, createSignedUrl }) },
        }),
      } as any);

      await expect(
        storage.createSignedUploadUrl('kyc-documents', '../escape.jpg'),
      ).rejects.toThrow(BadRequestException);

      const up = await storage.createSignedUploadUrl('kyc-documents', 'u1/id_front.jpg');
      expect(up.signedUrl).toBe('https://signed-upload');

      const view = await storage.createSignedViewUrl('kyc-documents', 'u1/id_front.jpg', 300);
      expect(view).toBe('https://signed-view');

      // Legacy absolute URL passes through unchanged
      const legacy = await storage.createSignedViewUrl(
        'kyc-documents',
        'https://cdn.example.com/old.jpg',
      );
      expect(legacy).toBe('https://cdn.example.com/old.jpg');
    });

    it('allows STAFF to view customer KYC signed URLs, blocks other CUSTOMER with 403', async () => {
      const customerRow = {
        customer_id: 'cust-1',
        user_id: 'uid-1',
        id_front_image_url: 'uid-1/id_front.jpg',
        id_back_image_url: null,
        license_image_url: 'uid-1/license.jpg',
      };
      const supabase: any = {
        getClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({
                single: jest.fn().mockResolvedValue({ data: customerRow, error: null }),
              }),
            }),
          }),
        }),
      };
      const storage: any = {
        createSignedViewUrl: jest.fn().mockImplementation(async (_b, p) => (p ? `signed://${p}` : null)),
      };
      const customersService = new CustomersService(supabase, storage);

      const res = await customersService.getKycDocumentUrls('cust-1', {
        role: 'STAFF',
        profile: { id: 'staff-1' },
      });
      expect(res.id_front_url).toBe('signed://uid-1/id_front.jpg');
      expect(res.id_back_url).toBeNull();
      expect(res.license_url).toBe('signed://uid-1/license.jpg');

      await expect(
        customersService.getKycDocumentUrls('cust-1', {
          role: 'CUSTOMER',
          profile: { id: 'cust-OTHER' },
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('BE3-09: StaffsService.create creates Supabase Auth user & rolls back on insert error', () => {
    it('creates auth user from email+password and inserts staff profile', async () => {
      const createUser = jest.fn().mockResolvedValue({
        data: { user: { id: 'auth-new-1' } },
        error: null,
      });
      const deleteUser = jest.fn().mockResolvedValue({ error: null });
      const insert = jest.fn().mockReturnValue({
        select: () => ({
          single: jest.fn().mockResolvedValue({
            data: { staff_id: 's-1', user_id: 'auth-new-1', role: 'MANAGER' },
            error: null,
          }),
        }),
      });
      const svc = new StaffsService({
        getClient: () => ({ auth: { admin: { createUser, deleteUser } }, from: () => ({ insert }) }),
      } as any);

      const created = await svc.create({
        full_name: 'Quản Lý Trạm 1',
        phone: '0909111222',
        email: 'Manager1@Motogo.vn',
        password: 'TempPassword123',
        role: 'MANAGER',
        branch_id: 'b-1',
      });

      expect(createUser).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'manager1@motogo.vn', password: 'TempPassword123', email_confirm: true }),
      );
      expect(created.user_id).toBe('auth-new-1');
      expect(deleteUser).not.toHaveBeenCalled();
    });

    it('deletes newly created auth user when staffs insert fails', async () => {
      const createUser = jest.fn().mockResolvedValue({
        data: { user: { id: 'auth-rollback-1' } },
        error: null,
      });
      const deleteUser = jest.fn().mockResolvedValue({ error: null });
      const insert = jest.fn().mockReturnValue({
        select: () => ({
          single: jest.fn().mockResolvedValue({ data: null, error: { message: 'duplicate phone' } }),
        }),
      });
      const svc = new StaffsService({
        getClient: () => ({ auth: { admin: { createUser, deleteUser } }, from: () => ({ insert }) }),
      } as any);

      await expect(
        svc.create({
          full_name: 'Staff Lỗi',
          phone: '0909111222',
          email: 'staff.err@motogo.vn',
          password: 'TempPassword123',
          role: 'STAFF',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(deleteUser).toHaveBeenCalledWith('auth-rollback-1');
    });
  });

  describe('BE3-10: AuthService.registerCustomer does not insert fake CCCD/GPLX', () => {
    it('stores null for id_number and license_number when omitted', async () => {
      let insertedPayload: any = null;
      const client = {
        from: jest.fn(() => ({
          select: () => ({
            or: () => ({
              limit: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
          insert: (payload: any) => {
            insertedPayload = payload;
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: { customer_id: 'c-new', ...payload },
                    error: null,
                  }),
              }),
            };
          },
        })),
        auth: {
          admin: {
            createUser: jest.fn().mockResolvedValue({
              data: { user: { id: 'u-new' } },
              error: null,
            }),
          },
          signInWithPassword: jest.fn().mockResolvedValue({
            data: { session: { access_token: 'at', refresh_token: 'rt' } },
            error: null,
          }),
        },
      };

      const authService = new AuthService(
        { getClient: () => client } as any,
        { get: () => null } as any,
        { verify: jest.fn().mockResolvedValue(undefined) } as any,
      );

      const res = await authService.registerCustomer({
        fullName: 'Khách Mới',
        phone: '0911222333',
        email: 'new@example.com',
        password: 'password123',
        otpCode: '123456',
      });

      expect(insertedPayload.id_number).toBeNull();
      expect(insertedPayload.license_number).toBeNull();
      expect(res.refresh_token).toBe('rt');
    });
  });

  describe('BE3-13 & BE3-19: Refresh token, 503 on connection errors, staff password reset, no user_metadata role', () => {
    it('login returns 503 on Supabase network failure instead of 401 wrong password', async () => {
      const client = {
        auth: {
          signInWithPassword: jest.fn().mockResolvedValue({
            data: { user: null, session: null },
            error: { name: 'AuthRetryableFetchError', message: 'fetch failed', status: 0 },
          }),
        },
      };
      const authService = new AuthService(
        { getClient: () => client } as any,
        { get: () => null } as any,
        {} as any,
      );

      await expect(
        authService.login({ identifier: 'a@b.com', password: 'secret' }),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('refreshSession returns fresh access_token & refresh_token', async () => {
      const client = {
        auth: {
          refreshSession: jest.fn().mockResolvedValue({
            data: {
              session: { access_token: 'new-at', refresh_token: 'new-rt' },
              user: { id: 'u-1' },
            },
            error: null,
          }),
        },
        from: jest.fn((table: string) => ({
          select: () => ({
            or: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data:
                    table === 'staffs'
                      ? { staff_id: 's-1', user_id: 'u-1', full_name: 'A', role: 'STAFF', status: 'ACTIVE' }
                      : null,
                  error: null,
                }),
            }),
          }),
        })),
      };
      const authService = new AuthService(
        { getClient: () => client } as any,
        { get: () => null } as any,
        {} as any,
      );

      const res = await authService.refreshSession('old-rt');
      expect(res.access_token).toBe('new-at');
      expect(res.refresh_token).toBe('new-rt');
      expect(res.user.role).toBe('STAFF');
    });

    it('JwtAuthGuard throws 503 when Supabase auth service is unreachable', async () => {
      const guard = new JwtAuthGuard(
        {
          getClient: () => ({
            auth: {
              getUser: jest.fn().mockRejectedValue(new Error('fetch failed: ECONNREFUSED')),
            },
          }),
        } as any,
        { getCurrentUserProfile: jest.fn() } as any,
      );

      const ctx: any = {
        switchToHttp: () => ({
          getRequest: () => ({ headers: { authorization: 'Bearer some-token' } }),
        }),
      };

      await expect(guard.canActivate(ctx)).rejects.toThrow(ServiceUnavailableException);
    });

    it('RolesGuard ignores user_metadata.role (BE3-19)', async () => {
      const reflector = new Reflector();
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['ADMIN']);
      const guard = new RolesGuard(reflector, { getClient: () => null } as any);
      const ctx: any = {
        getHandler: jest.fn(),
        getClass: jest.fn(),
        switchToHttp: () => ({
          getRequest: () => ({
            user: { id: 'u-attacker', user_metadata: { role: 'ADMIN' } },
          }),
        }),
      };

      await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    });

    it('forgotPassword & resetPassword support ACTIVE staff emails (BE3-19)', async () => {
      const otp = {
        send: jest.fn().mockResolvedValue(undefined),
        verify: jest.fn().mockResolvedValue(undefined),
      };
      const updateUserById = jest.fn().mockResolvedValue({ error: null });
      const client = {
        from: jest.fn((table: string) => {
          const chain: any = {};
          for (const m of ['select', 'eq']) chain[m] = () => chain;
          chain.limit = async () => ({
            data: table === 'staffs' ? [{ staff_id: 's-1', user_id: 'u-staff-1' }] : [],
            error: null,
          });
          return chain;
        }),
        auth: {
          admin: {
            updateUserById,
            getUserById: jest.fn().mockResolvedValue({
              data: { user: { id: 'u-staff-1', email: 'staff@motogo.vn' } },
              error: null,
            }),
          },
        },
      };
      const authService = new AuthService(
        { getClient: () => client } as any,
        { get: () => null } as any,
        otp as any,
      );

      await authService.forgotPassword('staff@motogo.vn');
      expect(otp.send).toHaveBeenCalledWith('staff@motogo.vn', 'RESET_PASSWORD');

      await authService.resetPassword({
        email: 'staff@motogo.vn',
        otpCode: '123456',
        newPassword: 'NewStaffPassword1',
      });
      expect(updateUserById).toHaveBeenCalledWith('u-staff-1', {
        password: 'NewStaffPassword1',
      });
    });
  });

  describe('BE3-14: List and report services throw on DB error instead of returning [] / 0', () => {
    const errorClient = {
      from: () => {
        const chain: any = Promise.resolve({ data: null, count: null, error: { message: 'Invalid API key' } });
        for (const m of ['select', 'eq', 'neq', 'in', 'or', 'ilike', 'gte', 'lte', 'order']) {
          chain[m] = () => chain;
        }
        return chain;
      },
    };
    const errSupabase: any = { getClient: () => errorClient };

    it('throws InternalServerErrorException across branches, customers, staffs, vehicles, models, reports', async () => {
      await expect(new BranchesService(errSupabase).findAll()).rejects.toThrow(InternalServerErrorException);
      await expect(new CustomersService(errSupabase).findAll()).rejects.toThrow(InternalServerErrorException);
      await expect(new StaffsService(errSupabase).findAll()).rejects.toThrow(InternalServerErrorException);
      await expect(new VehiclesService(errSupabase).findAll()).rejects.toThrow(InternalServerErrorException);
      await expect(new VehicleModelsService(errSupabase).findAll()).rejects.toThrow(InternalServerErrorException);
      await expect(new ReportsService(errSupabase).getDashboardSummary()).rejects.toThrow(InternalServerErrorException);
      await expect(new ReportsService(errSupabase).getRevenueByBranch()).rejects.toThrow(InternalServerErrorException);
    });
  });

  describe('BE3-15: CustomersService.create persists full KYC fields', () => {
    it('saves date_of_birth, nationality, license_class, license dates, and image URLs', async () => {
      let inserted: any = null;
      const svc = new CustomersService({
        getClient: () => ({
          from: () => ({
            insert: (rows: any[]) => {
              inserted = rows[0];
              return {
                select: () => ({
                  single: () => Promise.resolve({ data: { customer_id: 'c-1', ...inserted }, error: null }),
                }),
              };
            },
          }),
        }),
      } as any);

      const created = await svc.create({
        full_name: 'Trần Khách Quầy',
        phone: '0909888777',
        id_type: 'CCCD',
        id_number: '079200012345',
        date_of_birth: '2000-05-10',
        nationality: 'VN',
        license_number: '790123456789',
        license_class: 'A2',
        license_issue_date: '2022-01-01',
        license_expiry_date: '2032-01-01',
        id_front_image_url: 'u/front.jpg',
        id_back_image_url: 'u/back.jpg',
        license_image_url: 'u/gplx.jpg',
      });

      expect(created.license_class).toBe('A2');
      expect(created.date_of_birth).toBe('2000-05-10');
      expect(created.nationality).toBe('VN');
      expect(created.license_expiry_date).toBe('2032-01-01');
      expect(created.id_front_image_url).toBe('u/front.jpg');
    });
  });

  describe('BE3-16: PromotionsService checks min_rental_days, branch, model & conditional increment', () => {
    it('rejects 1-day rental for 3-day minimum promo, wrong branch, and wrong model', async () => {
      const promo = {
        promotion_id: 'p-1',
        code: 'LONG3',
        discount_type: 'PERCENTAGE',
        discount_value: 20,
        min_rental_amount: 0,
        min_rental_days: 3,
        applicable_branch_ids: ['b-1'],
        applicable_model_ids: ['m-1'],
        usage_limit: 10,
        used_count: 1,
        start_date: '2020-01-01',
        end_date: '2030-12-31',
        status: 'ACTIVE',
      };
      const svc = new PromotionsService({
        getClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({
                single: () => Promise.resolve({ data: promo, error: null }),
              }),
            }),
          }),
        }),
      } as any);

      await expect(
        svc.validateAndCalculate({
          code: 'LONG3',
          total_rental_amount: 500000,
          rental_days: 1,
          branch_id: 'b-1',
          model_ids: ['m-1'],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        svc.validateAndCalculate({
          code: 'LONG3',
          total_rental_amount: 500000,
          rental_days: 3,
          branch_id: 'b-OTHER',
          model_ids: ['m-1'],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        svc.validateAndCalculate({
          code: 'LONG3',
          total_rental_amount: 500000,
          rental_days: 3,
          branch_id: 'b-1',
          model_ids: ['m-OTHER'],
        }),
      ).rejects.toThrow(BadRequestException);

      const ok = await svc.validateAndCalculate({
        code: 'LONG3',
        total_rental_amount: 500000,
        rental_days: 3,
        branch_id: 'b-1',
        model_ids: ['m-1'],
      });
      expect(ok.discount_amount).toBe(100000);
    });

    it('incrementUsage throws ConflictException when usage_limit is reached', async () => {
      const svc = new PromotionsService({
        getClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({
                single: () =>
                  Promise.resolve({
                    data: { used_count: 5, usage_limit: 5, status: 'ACTIVE' },
                    error: null,
                  }),
              }),
            }),
          }),
        }),
      } as any);

      await expect(svc.incrementUsage('p-1')).rejects.toThrow(ConflictException);
    });
  });

  describe('BE3-17: ReportsService endDate normalization, INCIDENT_PROCESSING, and revenue-by-day', () => {
    it('normalizes endDate to end of day and includes INCIDENT_PROCESSING in getRevenueByBranch', async () => {
      let capturedLte: string | undefined;
      let capturedStatuses: string[] | undefined;

      const client = {
        from: (table: string) => {
          if (table === 'branches') {
            return {
              select: () => Promise.resolve({ data: [{ branch_id: 'b-1', branch_name: 'Q1' }], error: null }),
            };
          }
          const chain: any = Promise.resolve({
            data: [{ pickup_branch_id: 'b-1', total_rental_amount: 450000, status: 'INCIDENT_PROCESSING' }],
            error: null,
          });
          chain.select = () => chain;
          chain.in = (_col: string, vals: string[]) => {
            capturedStatuses = vals;
            return chain;
          };
          chain.eq = () => chain;
          chain.gte = () => chain;
          chain.lte = (_col: string, val: string) => {
            capturedLte = val;
            return chain;
          };
          return chain;
        },
      };

      const reports = new ReportsService({ getClient: () => client } as any);
      const res = await reports.getRevenueByBranch('2026-12-01', '2026-12-18');
      expect(capturedLte).toBe('2026-12-18T23:59:59.999+07:00');
      expect(capturedStatuses).toContain('INCIDENT_PROCESSING');
      expect(res[0].total_revenue).toBe(450000);
    });

    it('getRevenueByDay groups agreements by Vietnam date (GMT+7)', async () => {
      const client = {
        from: () => {
          const chain: any = Promise.resolve({
            data: [
              // 2026-12-18T18:00:00Z = 2026-12-19 01:00:00 GMT+7
              { total_rental_amount: 300000, discount_amount: 50000, created_at: '2026-12-18T18:00:00Z' },
              // 2026-12-19T05:00:00Z = 2026-12-19 12:00:00 GMT+7
              { total_rental_amount: 200000, discount_amount: 0, created_at: '2026-12-19T05:00:00Z' },
            ],
            error: null,
          });
          for (const m of ['select', 'in', 'eq', 'gte', 'lte', 'order']) chain[m] = () => chain;
          return chain;
        },
      };

      const reports = new ReportsService({ getClient: () => client } as any);
      const daily = await reports.getRevenueByDay({ startDate: '2026-12-18', endDate: '2026-12-19' });
      expect(daily).toEqual([
        {
          date: '2026-12-19',
          agreements_count: 2,
          gross_revenue: 500000,
          discount_amount: 50000,
          net_revenue: 450000,
          refund_amount: 0,
          collected_amount: 0,
        },
      ]);
    });
  });

  describe('BE3-18: VehicleModelsService includeInactive, description, and branchId filter', () => {
    it('saves description on create and respects includeInactive & branchId in findAll', async () => {
      let insertedPayload: any = null;
      let statusFilterApplied = false;
      let inFilterIds: string[] | null = null;

      const client = {
        from: (table: string) => {
          if (table === 'vehicles') {
            return {
              select: () => ({
                eq: () => ({
                  neq: () =>
                    Promise.resolve({ data: [{ model_id: 'm-1' }], error: null }),
                }),
              }),
            };
          }
          const chain: any = {
            select: () => chain,
            eq: (col: string) => {
              if (col === 'status') statusFilterApplied = true;
              return chain;
            },
            in: (_col: string, ids: string[]) => {
              inFilterIds = ids;
              return chain;
            },
            order: () => Promise.resolve({ data: [{ model_id: 'm-1', status: 'INACTIVE' }], error: null }),
            insert: (rows: any[]) => {
              insertedPayload = rows[0];
              return {
                select: () => ({
                  single: () => Promise.resolve({ data: { model_id: 'm-new', ...insertedPayload }, error: null }),
                }),
              };
            },
          };
          return chain;
        },
      };

      const svc = new VehicleModelsService({ getClient: () => client } as any);
      const created = await svc.create({
        model_name: 'Honda Lead',
        brand: 'Honda',
        vehicle_type: 'SCOOTER',
        daily_rent_price: 160000,
        description: 'Cốp rộng 37L',
      });
      expect(created.description).toBe('Cốp rộng 37L');

      const list = await svc.findAll({ includeInactive: true, branchId: 'b-1' });
      expect(statusFilterApplied).toBe(false);
      expect(inFilterIds).toEqual(['m-1']);
      expect(list).toHaveLength(1);
    });
  });

  describe('PR #42 review fixes', () => {
    it('BE3-11: rejects foreign/traversal KYC image paths on update and refuses to sign them', async () => {
      const customerRow = {
        customer_id: 'cust-1',
        user_id: 'uid-1',
        id_front_image_url: 'uid-OTHER/stolen-front.jpg',
        id_back_image_url: 'uid-1/valid-back.jpg',
        license_image_url: 'cust-1/valid-license.jpg',
      };
      const updateSpy = jest.fn().mockReturnValue({
        eq: () => ({
          select: () => ({
            single: jest.fn().mockResolvedValue({ data: customerRow, error: null }),
          }),
        }),
      });
      const supabase: any = {
        getClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({
                single: jest.fn().mockResolvedValue({ data: customerRow, error: null }),
              }),
            }),
            update: updateSpy,
          }),
        }),
      };
      const createSignedViewUrl = jest
        .fn()
        .mockImplementation(async (_b: string, p: string) => `signed://${p}`);
      const svc = new CustomersService(supabase, { createSignedViewUrl } as any);

      // Update with another user's path or traversal must be rejected
      await expect(
        svc.update(
          'cust-1',
          { id_front_image_url: 'uid-OTHER/front.jpg' } as any,
          { role: 'CUSTOMER', profile: { id: 'cust-1' } },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        svc.update(
          'cust-1',
          { license_image_url: 'uid-1/../uid-OTHER/license.jpg' } as any,
          { role: 'CUSTOMER', profile: { id: 'cust-1' } },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(updateSpy).not.toHaveBeenCalled();

      // Update with own user_id/ or customer_id/ folder succeeds
      await svc.update(
        'cust-1',
        { id_front_image_url: 'uid-1/front.jpg', id_back_image_url: 'cust-1/back.jpg' } as any,
        { role: 'CUSTOMER', profile: { id: 'cust-1' } },
      );
      expect(updateSpy).toHaveBeenCalled();

      // getKycDocumentUrls refuses to sign the foreign path (returns null) and only signs own paths
      const urls = await svc.getKycDocumentUrls('cust-1', {
        role: 'CUSTOMER',
        profile: { id: 'cust-1' },
      });
      expect(urls.id_front_url).toBeNull();
      expect(urls.id_back_url).toBe('signed://uid-1/valid-back.jpg');
      expect(urls.license_url).toBe('signed://cust-1/valid-license.jpg');
      expect(createSignedViewUrl).toHaveBeenCalledTimes(2);
    });

    it('BE3-17: getRevenueByDay filters using GMT+7 day boundaries', async () => {
      const bounds: { gte?: string; lte?: string } = {};
      const client = {
        from: () => {
          const chain: any = Promise.resolve({ data: [], error: null });
          chain.select = () => chain;
          chain.in = () => chain;
          chain.eq = () => chain;
          chain.gte = (_col: string, val: string) => {
            bounds.gte = val;
            return chain;
          };
          chain.lte = (_col: string, val: string) => {
            bounds.lte = val;
            return chain;
          };
          chain.order = () => chain;
          return chain;
        },
      };

      const reports = new ReportsService({ getClient: () => client } as any);
      await reports.getRevenueByDay({ startDate: '2026-12-18', endDate: '2026-12-18' });
      expect(bounds.gte).toBe('2026-12-18T00:00:00+07:00');
      expect(bounds.lte).toBe('2026-12-18T23:59:59.999+07:00');
    });

    it('BE3-16: PaymentsService direct DEPOSIT reserves promo via incrementUsage and blocks 5/5 before writing', async () => {
      const rpcSpy = jest.fn();
      const client = {
        rpc: rpcSpy,
        from: (table: string) => {
          if (table === 'rental_agreements') {
            return {
              select: () => ({
                eq: () => ({
                  single: jest.fn().mockResolvedValue({
                    data: {
                      agreement_id: 'ag-1',
                      status: 'PENDING_DEPOSIT',
                      deposit_amount: 150000,
                      remaining_amount: 500000,
                      pickup_branch_id: 'b-1',
                      promotion_id: 'promo-exhausted',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                single: jest.fn().mockResolvedValue({
                  data: { used_count: 5, usage_limit: 5, status: 'EXPIRED' },
                  error: null,
                }),
              }),
            }),
          };
        },
      };

      const promotionsService = new PromotionsService({ getClient: () => client } as any);
      const paymentsService = new PaymentsService(
        { getClient: () => client } as any,
        {} as any,
        {} as any,
        { get: () => undefined } as any,
        promotionsService,
      );

      await expect(
        paymentsService.createPayment(
          {
            agreement_id: 'ag-1',
            transaction_type: 'DEPOSIT',
            payment_method: 'CASH',
            amount: 150000,
          } as any,
          { role: 'STAFF', profile: { branch_id: 'b-1' } },
        ),
      ).rejects.toThrow(ConflictException);
      expect(rpcSpy).not.toHaveBeenCalled();
    });

    it('BE3-11: rejects percent-encoded traversal in KYC image paths and refuses to sign them', async () => {
      // storage-js ghép thẳng path vào URL, và %2e%2e trong URL được chuẩn hóa thành ".."
      const encodedPath = 'uid-1/%2e%2e/uid-OTHER/front.jpg';
      const customerRow = {
        customer_id: 'cust-1',
        user_id: 'uid-1',
        id_front_image_url: encodedPath,
        id_back_image_url: null,
        license_image_url: null,
      };
      const update = jest.fn();
      const client = {
        from: () => ({
          select: () => ({
            eq: () => ({
              single: jest.fn().mockResolvedValue({ data: customerRow, error: null }),
            }),
          }),
          update,
        }),
      };
      const createSignedViewUrl = jest.fn().mockResolvedValue('signed://leaked');
      const svc = new CustomersService({ getClient: () => client } as any, { createSignedViewUrl } as any);
      const caller = { role: 'CUSTOMER', profile: { id: 'cust-1' } };

      await expect(
        svc.update('cust-1', { license_image_url: encodedPath } as any, caller),
      ).rejects.toThrow(BadRequestException);
      expect(update).not.toHaveBeenCalled();

      const urls = await svc.getKycDocumentUrls('cust-1', caller);
      expect(urls.id_front_url).toBeNull();
      expect(createSignedViewUrl).not.toHaveBeenCalled();
    });

    it.each([
      { from: 'DISABLED', used: 2, expected: 'DISABLED' },
      { from: 'DISABLED', used: 4, expected: 'DISABLED' },
      { from: 'ACTIVE', used: 2, expected: 'ACTIVE' },
      { from: 'ACTIVE', used: 4, expected: 'EXPIRED' },
    ])(
      'BE3-16: incrementUsage moves a $from promotion at $used/5 uses to $expected',
      async ({ from, used, expected }) => {
        const promo = { promotion_id: 'p-1', used_count: used, usage_limit: 5, status: from };
        const client = {
          from: () => ({
            select: () => ({
              eq: () => ({ single: async () => ({ data: { ...promo }, error: null }) }),
            }),
            update: (values: Partial<typeof promo>) => {
              const chain: any = {
                eq: () => chain,
                lt: () => chain,
                select: () => chain,
                maybeSingle: async () => {
                  Object.assign(promo, values);
                  return { data: { promotion_id: promo.promotion_id }, error: null };
                },
              };
              return chain;
            },
          }),
        };

        await new PromotionsService({ getClient: () => client } as any).incrementUsage('p-1');

        expect(promo).toMatchObject({ used_count: used + 1, status: expected });
      },
    );

    it('StaffsService.update syncs email change to Supabase Auth and rolls back on DB failure', async () => {
      const updateUserById = jest.fn().mockResolvedValue({ data: { user: {} }, error: null });
      let failDbUpdate = false;
      const client = {
        auth: { admin: { updateUserById } },
        from: () => ({
          select: () => ({
            eq: () => ({
              single: jest.fn().mockResolvedValue({
                data: {
                  staff_id: 's-1',
                  user_id: 'auth-u-1',
                  email: 'old@motogo.vn',
                  role: 'STAFF',
                  branch_id: 'b-1',
                },
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              select: () => ({
                single: jest.fn().mockImplementation(async () =>
                  failDbUpdate
                    ? { data: null, error: { message: 'db error' } }
                    : { data: { staff_id: 's-1', email: 'new@motogo.vn' }, error: null },
                ),
              }),
            }),
          }),
        }),
      };

      const svc = new StaffsService({ getClient: () => client } as any);
      const updated = await svc.update('s-1', { email: 'New@Motogo.vn' }, { role: 'ADMIN' });
      expect(updated.email).toBe('new@motogo.vn');
      expect(updateUserById).toHaveBeenCalledWith('auth-u-1', {
        email: 'new@motogo.vn',
        email_confirm: true,
      });

      // Rollback auth email if DB update fails
      updateUserById.mockClear();
      failDbUpdate = true;
      await expect(
        svc.update('s-1', { email: 'fail@motogo.vn' }, { role: 'ADMIN' }),
      ).rejects.toThrow(BadRequestException);
      expect(updateUserById).toHaveBeenNthCalledWith(1, 'auth-u-1', {
        email: 'fail@motogo.vn',
        email_confirm: true,
      });
      expect(updateUserById).toHaveBeenNthCalledWith(2, 'auth-u-1', {
        email: 'old@motogo.vn',
        email_confirm: true,
      });
    });
  });
});
