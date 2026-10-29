import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { StaffsService, SEED_STAFFS } from './staffs.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

describe('StaffsService (Station Staff & Role Hierarchy)', () => {
  let service: StaffsService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({ data: SEED_STAFFS[0], error: null }),
            }),
          }),
          insert: jest.fn().mockResolvedValue({ error: null }),
          update: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({ error: null }),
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
      const staff = await service.findOne(SEED_STAFFS[0].staff_id);
      expect(staff.full_name).toBe(SEED_STAFFS[0].full_name);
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
});
