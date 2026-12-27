import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { StaffsService } from './staffs.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

const mockStaffs = [
  {
    staff_id: 's0000000-0000-0000-0000-000000000001',
    branch_id: 'b0000000-0000-0000-0000-000000000001',
    full_name: 'Nguyễn Quản Lý',
    role: 'MANAGER',
    email: 'manager.d1@motogo.vn',
    phone: '0901112233',
  },
];

describe('StaffsService (Station Staff & Role Hierarchy)', () => {
  let service: StaffsService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockImplementation((cols?: string) => {
            const p: any = Promise.resolve({ data: mockStaffs, error: null });
            p.eq = jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: mockStaffs[0], error: null }),
            });
            return p;
          }),
          insert: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: {
                  staff_id: 's-new',
                  full_name: 'Nguyễn Văn Nhân Viên Mới',
                  role: 'STAFF',
                },
                error: null,
              }),
            }),
          }),
          update: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              select: jest.fn().mockReturnValue({
                single: jest.fn().mockResolvedValue({ data: mockStaffs[0], error: null }),
              }),
            }),
          }),
        }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StaffsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
      ],
    }).compile();

    service = module.get<StaffsService>(StaffsService);
  });

  describe('Staff Directory Operations', () => {
    it('Phải lấy được danh sách nhân viên', async () => {
      const staffs = await service.findAll();
      expect(staffs.length).toBeGreaterThan(0);
      expect(staffs[0].role).toBeDefined();
    });

    it('Phải tìm được nhân viên theo ID (findOne)', async () => {
      const staff = await service.findOne(mockStaffs[0].staff_id);
      expect(staff.full_name).toBe(mockStaffs[0].full_name);
    });

    it('Ném lỗi NotFoundException khi không tìm thấy nhân viên', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: null, error: 'Not found' }),
            }),
          }),
        }),
      });

      await expect(service.findOne('invalid-staff-id')).rejects.toThrow(NotFoundException);
    });

    it('Phải thêm nhân viên mới thành công (create)', async () => {
      const created = await service.create({
        user_id: 'u-1',
        full_name: 'Nguyễn Văn Nhân Viên Mới',
        role: 'STAFF',
        branch_id: 'b-1',
        email: 'staff.new@motogo.vn',
        phone: '0901239999',
      });

      expect(created.full_name).toBe('Nguyễn Văn Nhân Viên Mới');
      expect(created.role).toBe('STAFF');
    });
  });
  describe('Update permissions (chống MANAGER tự nâng quyền)', () => {
    const manager = {
      id: 'auth-manager',
      role: 'MANAGER',
      branch_id: 'b0000000-0000-0000-0000-000000000001',
      profile: { id: 's0000000-0000-0000-0000-000000000001' },
    };

    it('MANAGER không được đổi role thành ADMIN (kể cả chính mình)', async () => {
      await expect(
        service.update('s0000000-0000-0000-0000-000000000001', { role: 'ADMIN' } as any, manager),
      ).rejects.toThrow(ForbiddenException);
    });

    it('MANAGER không được đổi user_id của nhân viên', async () => {
      await expect(
        service.update('s0000000-0000-0000-0000-000000000001', { user_id: 'u-other' } as any, manager),
      ).rejects.toThrow(ForbiddenException);
    });

    it('MANAGER không được sửa hồ sơ MANAGER khác cùng chi nhánh', async () => {
      await expect(
        service.update('s0000000-0000-0000-0000-000000000001', { full_name: 'X' } as any, {
          ...manager,
          profile: { id: 's-another-manager' },
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('MANAGER vẫn sửa được thông tin thường của chính mình', async () => {
      const result = await service.update(
        's0000000-0000-0000-0000-000000000001',
        { phone: '0909999999' } as any,
        manager,
      );
      expect(result.staff_id).toBe('s0000000-0000-0000-0000-000000000001');
    });

    it('MANAGER không được đổi email đăng nhập của STAFF, nhưng gửi lại email cũ thì được', async () => {
      const updateUserById = jest.fn();
      const staff = {
        staff_id: 's-staff',
        user_id: 'auth-staff',
        role: 'STAFF',
        branch_id: manager.branch_id,
        email: 'staff@motogo.vn',
      };
      const single = () => Promise.resolve({ data: staff, error: null });
      const svc = new StaffsService({
        getClient: () => ({
          auth: { admin: { updateUserById } },
          from: () => ({
            select: () => ({ eq: () => ({ single }) }),
            update: () => ({ eq: () => ({ select: () => ({ single }) }) }),
          }),
        }),
      } as any);

      await expect(
        svc.update('s-staff', { email: 'manager@motogo.vn' } as any, manager),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        svc.update('s-staff', { email: 'Staff@Motogo.vn', phone: '0909' } as any, manager),
      ).resolves.toBeDefined();
      expect(updateUserById).not.toHaveBeenCalled();
    });

    it('ADMIN vẫn đổi được role', async () => {
      const result = await service.update(
        's0000000-0000-0000-0000-000000000001',
        { role: 'STAFF' } as any,
        { id: 'auth-admin', role: 'ADMIN' },
      );
      expect(result).toBeDefined();
    });
  });
});
