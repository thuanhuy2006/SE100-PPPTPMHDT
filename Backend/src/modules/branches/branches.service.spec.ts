import { Test, TestingModule } from '@nestjs/testing';
import { BranchesService, SEED_BRANCHES } from './branches.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

describe('BranchesService (Fleet Capacity & Depot Management)', () => {
  let service: BranchesService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BranchesService,
        { provide: SupabaseService, useValue: mockSupabaseService },
      ],
    }).compile();

    service = module.get<BranchesService>(BranchesService);
  });

  describe('checkBranchCapacity (Kiểm tra sức chứa trạm bãi)', () => {
    it('Phải chấp nhận (canAccept: true) khi số xe hiện tại + xe chuyển đến <= maxCapacity', async () => {
      const mockClient = {
        from: jest.fn().mockImplementation((table: string) => {
          if (table === 'branches') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: { branch_id: 'b-1', max_capacity: 30 },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'vehicles') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  in: jest.fn().mockResolvedValue({ count: 20, error: null }),
                }),
              }),
            };
          }
          return {};
        }),
      };
      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const res = await service.checkBranchCapacity('b-1', 5); // 20 + 5 = 25 <= 30
      expect(res.canAccept).toBe(true);
      expect(res.remainingSlots).toBe(10);
      expect(res.currentCount).toBe(20);
    });

    it('Phải từ chối (canAccept: false) khi số xe chuyển đến làm vượt quá maxCapacity', async () => {
      const mockClient = {
        from: jest.fn().mockImplementation((table: string) => {
          if (table === 'branches') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: { branch_id: 'b-1', max_capacity: 30 },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'vehicles') {
            return {
              select: jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                  in: jest.fn().mockResolvedValue({ count: 28, error: null }),
                }),
              }),
            };
          }
          return {};
        }),
      };
      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const res = await service.checkBranchCapacity('b-1', 5); // 28 + 5 = 33 > 30
      expect(res.canAccept).toBe(false);
      expect(res.remainingSlots).toBe(2);
    });
  });

  describe('Branches CRUD', () => {
    it('Phải lấy được danh sách trạm từ findAll', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              order: jest.fn().mockResolvedValue({ data: SEED_BRANCHES, error: null }),
            }),
          }),
        }),
      });

      const branches = await service.findAll();
      expect(branches.length).toBeGreaterThan(0);
    });

    it('Phải lấy được chi tiết 1 chi nhánh từ findOne', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: SEED_BRANCHES[0],
                error: null,
              }),
            }),
          }),
        }),
      });

      const branch = await service.findOne(SEED_BRANCHES[0].branch_id);
      expect(branch.branch_name).toBe(SEED_BRANCHES[0].branch_name);
    });

    it('Phải tạo chi nhánh mới thành công', async () => {
      mockSupabaseService.getClient.mockReturnValue({
        from: jest.fn().mockReturnValue({
          insert: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnValue({
              single: jest.fn().mockResolvedValue({
                data: { branch_id: 'b-new', branch_name: 'Trạm Mới' },
                error: null,
              }),
            }),
          }),
        }),
      });

      const created = await service.create({
        branch_name: 'Trạm Mới',
        address: 'Quận 1',
        phone: '0901234567',
        max_capacity: 50,
      });

      expect(created.branch_name).toBe('Trạm Mới');
    });
  });
});
