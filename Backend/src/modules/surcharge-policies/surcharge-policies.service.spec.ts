import { Test, TestingModule } from '@nestjs/testing';
import { SurchargePoliciesController } from './surcharge-policies.controller';
import { SurchargePoliciesService } from './surcharge-policies.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';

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

  /** Client giả: mọi bước lọc trả về chính nó, `order`/`single` trả kết quả; ghi lại các kế hoạch ghi. */
  const makeService = (
    result: { data: any; error: any },
    options: { singlePolicy?: any; rpcError?: any } = {},
  ) => {
    const plans: any[][] = [];
    const singlePolicy = options.singlePolicy ?? policy('HELMET_LOST', 150000, null);
    const query: any = {
      select: jest.fn(() => query),
      eq: jest.fn(() => query),
      or: jest.fn(() => query),
      order: jest.fn().mockResolvedValue(result),
      single: jest.fn().mockResolvedValue({ data: singlePolicy, error: null }),
    };
    const rpc = async (_fn: string, { p_ops }: any) => {
      plans.push(p_ops);
      if (options.rpcError) return { data: null, error: options.rpcError };
      return { data: p_ops.map((op: any) => (op.op === 'insert' ? op.values : { rows: 1 })), error: null };
    };
    const service = new SurchargePoliciesService({ getClient: () => ({ from: () => query, rpc }) } as any);
    return { service, plans };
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

  describe('ghi biểu phí kèm nhật ký (NV-06)', () => {
    const admin = { role: 'ADMIN', profile: { id: 'staff-1', fullName: 'Quản trị viên A' } };

    it('tạo: lưu loại biểu phí, nhật ký trỏ đúng dòng vừa tạo', async () => {
      const { service, plans } = makeService({ data: [], error: null });
      const created = await service.create(
        { policy_code: 'key_lost', policy_name: 'Mất chìa khóa', amount: 300000, category: 'DAMAGE' },
        admin,
      );
      expect(created).toMatchObject({ policy_code: 'KEY_LOST', category: 'DAMAGE' });
      expect(plans).toHaveLength(1);
      const [insert, audit] = plans[0];
      expect(insert).toMatchObject({ op: 'insert', table: 'surcharge_policies' });
      expect(insert.values.policy_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(audit.values).toMatchObject({
        actor_id: 'staff-1',
        action: 'CREATE_SURCHARGE_POLICY',
        entity_type: 'SURCHARGE_POLICY',
        entity_id: insert.values.policy_id,
        before_data: null,
        after_data: { policy_code: 'KEY_LOST', amount: 300000 },
      });
    });

    it('sửa: chỉ ghi trường thật sự đổi, nhật ký có giá trước và sau', async () => {
      const { service, plans } = makeService({ data: [], error: null });
      await service.update('HELMET_LOST-chung', { amount: 180000, category: 'CLEANING', policy_name: 'HELMET_LOST' }, admin);
      const [update, audit] = plans[0];
      expect(update).toMatchObject({
        op: 'update',
        table: 'surcharge_policies',
        match: { policy_id: 'HELMET_LOST-chung', amount: '150000.00' },
        min_rows: 1,
      });
      expect(update.values).toEqual({ amount: 180000, category: 'CLEANING' });
      expect(audit.values).toMatchObject({
        action: 'UPDATE_SURCHARGE_POLICY',
        entity_id: 'HELMET_LOST-chung',
        before_data: { policy_code: 'HELMET_LOST', amount: 150000, category: 'ACCESSORY' },
        after_data: { policy_code: 'HELMET_LOST', amount: 180000, category: 'CLEANING' },
      });
    });

    it('sửa mà không đổi gì thì không ghi', async () => {
      const { service, plans } = makeService({ data: [], error: null });
      await service.update('HELMET_LOST-chung', { amount: 150000 }, admin);
      expect(plans).toEqual([]);
    });

    it('trang biểu phí ngưng bằng cách sửa is_active: nhật ký vẫn ghi là ngưng', async () => {
      const { service, plans } = makeService({ data: [], error: null });
      await service.update('HELMET_LOST-chung', { is_active: false }, admin);
      expect(plans[0][1].values).toMatchObject({ action: 'DISABLE_SURCHARGE_POLICY' });
    });

    it('vô hiệu hóa: có nhật ký', async () => {
      const { service, plans } = makeService({ data: [], error: null });
      await expect(service.remove('HELMET_LOST-chung', admin)).resolves.toMatchObject({ success: true });
      expect(plans[0][0]).toMatchObject({ match: { policy_id: 'HELMET_LOST-chung' }, values: { is_active: false } });
      expect(plans[0][1].values).toMatchObject({
        action: 'DISABLE_SURCHARGE_POLICY',
        entity_id: 'HELMET_LOST-chung',
        before_data: { policy_code: 'HELMET_LOST', is_active: true },
        after_data: { policy_code: 'HELMET_LOST', is_active: false },
      });
    });
  });

  describe('phân quyền MANAGER và trùng mã biểu phí', () => {
    const managerA = {
      role: 'MANAGER',
      branch_id: 'branch-a',
      profile: { id: 'staff-a', fullName: 'Quản lý A', branch_id: 'branch-a' },
    };
    const admin = { role: 'ADMIN', profile: { id: 'staff-1', fullName: 'Quản trị viên A' } };

    it('MANAGER không được sửa biểu phí chung (branch_id = null) hoặc của trạm khác', async () => {
      const globalCase = makeService({ data: [], error: null }, { singlePolicy: policy('HELMET_LOST', 150000, null) });
      await expect(globalCase.service.update('HELMET_LOST-chung', { amount: 180000 }, managerA)).rejects.toThrow(
        ForbiddenException,
      );
      expect(globalCase.plans).toHaveLength(0);

      const otherBranch = makeService(
        { data: [], error: null },
        { singlePolicy: policy('HELMET_LOST', 150000, 'branch-b') },
      );
      await expect(otherBranch.service.update('HELMET_LOST-branch-b', { amount: 180000 }, managerA)).rejects.toThrow(
        ForbiddenException,
      );
      expect(otherBranch.plans).toHaveLength(0);
    });

    it('MANAGER sửa được biểu phí riêng của trạm mình, nhưng không được đổi sang trạm khác', async () => {
      const ownBranch = makeService(
        { data: [], error: null },
        { singlePolicy: policy('HELMET_LOST', 150000, 'branch-a') },
      );
      await expect(
        ownBranch.service.update('HELMET_LOST-branch-a', { branch_id: null }, managerA),
      ).rejects.toThrow(ForbiddenException);
      expect(ownBranch.plans).toHaveLength(0);

      await ownBranch.service.update('HELMET_LOST-branch-a', { amount: 210000 }, managerA);
      expect(ownBranch.plans).toHaveLength(1);
    });

    it('trùng mã biểu phí trả 409 với thông báo tiếng Việt', async () => {
      const dupErr = {
        code: '23505',
        message: 'duplicate key value violates unique constraint "uq_surcharge_policies_code_branch"',
      };
      const createDup = makeService({ data: [], error: null }, { rpcError: dupErr });
      await expect(
        createDup.service.create({ policy_code: 'HELMET_LOST', policy_name: 'Mất mũ', amount: 150000 }, admin),
      ).rejects.toThrow(ConflictException);
      await expect(
        createDup.service.create({ policy_code: 'HELMET_LOST', policy_name: 'Mất mũ', amount: 150000 }, admin),
      ).rejects.toThrow(/đã tồn tại/);

      const updateDup = makeService({ data: [], error: null }, { rpcError: dupErr });
      await expect(
        updateDup.service.update('HELMET_LOST-chung', { policy_code: 'RAINCOAT_LOST' }, admin),
      ).rejects.toThrow(ConflictException);
    });
  });
});
