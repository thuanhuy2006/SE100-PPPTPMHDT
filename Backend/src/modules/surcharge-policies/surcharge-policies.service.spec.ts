import { Test, TestingModule } from '@nestjs/testing';
import { SurchargePoliciesService } from './surcharge-policies.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { NotFoundException } from '@nestjs/common';

describe('SurchargePoliciesService', () => {
  let service: SurchargePoliciesService;
  let mockSupabaseService: any;

  beforeEach(async () => {
    mockSupabaseService = {
      getClient: jest.fn().mockReturnValue({
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              order: jest.fn().mockResolvedValue({
                data: [
                  {
                    policy_id: 'p-1',
                    policy_code: 'HELMET_LOST',
                    policy_name: 'Mất mũ bảo hiểm',
                    charge_type: 'FIXED_AMOUNT',
                    amount: 150000,
                    is_active: true,
                    branch_id: null,
                  },
                ],
                error: null,
              }),
              single: jest.fn().mockResolvedValue({
                data: {
                  policy_id: 'p-1',
                  policy_code: 'HELMET_LOST',
                  policy_name: 'Mất mũ bảo hiểm',
                  charge_type: 'FIXED_AMOUNT',
                  amount: 150000,
                  is_active: true,
                },
                error: null,
              }),
            }),
          }),
        }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SurchargePoliciesService,
        { provide: SupabaseService, useValue: mockSupabaseService },
      ],
    }).compile();

    service = module.get<SurchargePoliciesService>(SurchargePoliciesService);
  });

  it('Phải lấy được danh sách chính sách phụ thu (findAll)', async () => {
    const list = await service.findAll();
    expect(list.length).toBeGreaterThan(0);
    expect(list[0].policy_code).toBe('HELMET_LOST');
  });

  it('Phải lấy được map chính sách phụ thu (getActivePolicyMap)', async () => {
    const map = await service.getActivePolicyMap();
    expect(map['HELMET_LOST']).toBe(150000);
  });

  it('Phải tìm được chính sách theo ID (findOne)', async () => {
    const policy = await service.findOne('p-1');
    expect(policy.policy_id).toBe('p-1');
  });
});
