import { Test, TestingModule } from '@nestjs/testing';
import { SurchargePoliciesController } from './surcharge-policies.controller';
import { SurchargePoliciesService } from './surcharge-policies.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { BadRequestException } from '@nestjs/common';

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

  it('Phải tìm được chính sách theo ID (findOne)', async () => {
    const policy = await service.findOne('p-1');
    expect(policy.policy_id).toBe('p-1');
  });
});

describe('SurchargePoliciesService: biểu phí theo loại và theo trạm (NV-01)', () => {
  const policy = (code: string, amount: number, branchId: string | null) => ({
    policy_id: `${code}-${branchId || 'chung'}`,
    policy_code: code,
    policy_name: code,
    category: 'ACCESSORY',
    charge_type: 'FIXED_AMOUNT',
    amount,
    branch_id: branchId,
    is_active: true,
  });

  /** Client giả: mọi bước lọc trả về chính nó, `order`/`single` trả kết quả; ghi lại dữ liệu insert/update. */
  const makeService = (result: { data: any; error: any }) => {
    const written: any[] = [];
    const query: any = {
      select: jest.fn(() => query),
      eq: jest.fn(() => query),
      or: jest.fn(() => query),
      insert: jest.fn((rows: any[]) => {
        written.push(rows[0]);
        return query;
      }),
      update: jest.fn((values: any) => {
        written.push(values);
        return query;
      }),
      order: jest.fn().mockResolvedValue(result),
      single: jest.fn().mockResolvedValue({ data: policy('HELMET_LOST', 150000, null), error: null }),
    };
    const service = new SurchargePoliciesService({ getClient: () => ({ from: () => query }) } as any);
    return { service, written };
  };

  it('giá của trạm thắng giá chung, mỗi mã một dòng', async () => {
    const { service } = makeService({
      data: [
        policy('HELMET_LOST', 200000, 'branch-a'),
        policy('HELMET_LOST', 150000, null),
        policy('KEY_LOST', 300000, null),
      ],
      error: null,
    });
    const list = await service.getEffectivePolicies('branch-a');
    expect(list.map((p) => [p.policy_code, p.amount])).toEqual([
      ['HELMET_LOST', 200000],
      ['KEY_LOST', 300000],
    ]);
  });

  it('API hỏi theo trạm trả biểu phí đang áp dụng; kèm includeInactive thì trả đủ mọi dòng để quản lý', async () => {
    const data = [
      policy('HELMET_LOST', 150000, null),
      policy('HELMET_LOST', 200000, 'branch-a'),
    ];
    const controller = new SurchargePoliciesController(makeService({ data, error: null }).service);
    expect((await controller.findAll('branch-a')).map((p) => p.amount)).toEqual([200000]);
    expect(await controller.findAll('branch-a', 'true')).toHaveLength(2);
    expect(await controller.findAll()).toHaveLength(2);
  });

  it('lỗi đọc biểu phí thì báo lỗi, không trả danh sách rỗng', async () => {
    const { service } = makeService({ data: null, error: { message: 'mất kết nối' } });
    await expect(service.getEffectivePolicies('branch-a')).rejects.toThrow(BadRequestException);
  });

  it('lưu loại biểu phí khi tạo và khi sửa', async () => {
    const { service, written } = makeService({ data: [], error: null });
    await service.create({ policy_code: 'key_lost', policy_name: 'Mất chìa khóa', amount: 300000, category: 'DAMAGE' });
    await service.update('p-1', { category: 'CLEANING' });
    expect(written[0]).toMatchObject({ policy_code: 'KEY_LOST', category: 'DAMAGE' });
    expect(written[1]).toEqual({ category: 'CLEANING' });
  });
});
