import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, BadRequestException } from '@nestjs/common';
import { TransferOrdersService } from './transfer-orders.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { BranchesService } from '../branches/branches.service';

describe('TransferOrdersService (Thuận - Logistics & Capacity Guard)', () => {
  let service: TransferOrdersService;
  let mockSupabaseService: any;
  let mockBranchesService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn(),
    };

    mockBranchesService = {
      checkBranchCapacity: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransferOrdersService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: BranchesService, useValue: mockBranchesService },
      ],
    }).compile();

    service = module.get<TransferOrdersService>(TransferOrdersService);
  });

  describe('createTransferOrder (Chặn cứng khi trạm đích quá tải)', () => {
    it('TC06: Phải ném ConflictException khi trạm đích không đủ sức chứa xe (canAccept = false)', async () => {
      // Mock trạm đích chỉ còn 1 chỗ nhưng lệnh điều chuyển yêu cầu 3 xe
      mockBranchesService.checkBranchCapacity.mockResolvedValue({
        canAccept: false,
        currentCount: 29,
        maxCapacity: 30,
        remainingSlots: 1,
      });

      const dto = {
        from_branch_id: 'branch-origin',
        to_branch_id: 'branch-dest',
        vehicle_ids: ['v-1', 'v-2', 'v-3'],
        note: 'Điều chuyển cao điểm lễ',
      };

      await expect(service.createTransferOrder(dto, 'staff-01')).rejects.toThrow(
        ConflictException,
      );
    });

    it('TC07: Phải tạo lệnh điều chuyển thành công khi trạm đích còn đủ sức chứa', async () => {
      mockBranchesService.checkBranchCapacity.mockResolvedValue({
        canAccept: true,
        currentCount: 15,
        maxCapacity: 30,
        remainingSlots: 15,
      });

      const mockClient = {
        from: jest.fn().mockImplementation((table: string) => {
          if (table === 'vehicles') {
            return {
              select: jest.fn().mockReturnValue({
                in: jest.fn().mockResolvedValue({
                  data: [
                    { vehicle_id: 'v-1', current_branch_id: 'branch-origin', status: 'AVAILABLE', license_plate: '59-B1 111.11' },
                    { vehicle_id: 'v-2', current_branch_id: 'branch-origin', status: 'AVAILABLE', license_plate: '59-B1 222.22' },
                  ],
                  error: null,
                }),
              }),
            };
          }
          if (table === 'transfer_orders') {
            return {
              insert: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                  single: jest.fn().mockResolvedValue({
                    data: {
                      transfer_order_id: 'transfer-123',
                      from_branch_id: 'branch-origin',
                      to_branch_id: 'branch-dest',
                      status: 'PENDING',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === 'transfer_order_items') {
            return {
              insert: jest.fn().mockResolvedValue({ error: null }),
            };
          }
          return {};
        }),
      };

      mockSupabaseService.getClient.mockReturnValue(mockClient);

      const dto = {
        from_branch_id: 'branch-origin',
        to_branch_id: 'branch-dest',
        vehicle_ids: ['v-1', 'v-2'],
      };

      const result = await service.createTransferOrder(dto, 'staff-01');

      expect(result.transfer_order_id).toBe('transfer-123');
      expect(result.status).toBe('PENDING');
      expect(result.total_vehicles).toBe(2);
    });
  });
});
