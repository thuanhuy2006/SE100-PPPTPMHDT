import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SurchargePolicy } from '@shared/types';
import {
  AUTO_OVERDUE_INCIDENT_DESCRIPTION,
  AUTO_OVERDUE_INCIDENT_DESCRIPTIONS,
} from '../incidents/incident.constants';
import { CheckinAgreementDto } from './dto/checkin.dto';
import { VehicleReturnService } from './vehicle-return.service';

const HOUR_MS = 3_600_000;
const STAFF_1 = { role: 'STAFF', branch_id: 'branch-1' };
const STAFF_3 = { role: 'STAFF', branch_id: 'branch-3' };
const ADMIN = { role: 'ADMIN' };

const policy = (
  policy_code: string,
  category: SurchargePolicy['category'],
  amount: number,
): SurchargePolicy => ({
  policy_id: `p-${policy_code}`,
  policy_code,
  policy_name: `Mục ${policy_code}`,
  category,
  charge_type: 'FIXED_AMOUNT',
  amount,
  is_active: true,
  created_at: '',
  updated_at: '',
});

const newItem = (n: number, over: Record<string, any> = {}) => ({
  item_id: `item-${n}`,
  model_id: 'model-1',
  vehicle_id: `veh-${n}`,
  daily_price: '150000.00',
  rental_days: 3,
  discount_amount: 0,
  checkout_odometer: 12000,
  accessories: [{ name: 'Mũ bảo hiểm nửa đầu', quantity: 2 }],
  status: 'CHECKED_OUT',
  ...over,
});

describe('VehicleReturnService', () => {
  let agreement: any;
  let openIncidents: any[];
  let activeAgreements: any[];
  let rpcCalls: any[][];
  let rpcError: any;
  let policies: SurchargePolicy[];
  let capacity: any;
  let policyBranch: string | undefined;
  let service: VehicleReturnService;
  let settings: { debt_due_days: number };

  const rowsOf = (table: string) =>
    table === 'incident_reports'
      ? openIncidents
      : table === 'rental_agreements'
        ? activeAgreements
        : [];

  beforeEach(() => {
    agreement = {
      agreement_id: 'agr-1',
      status: 'CHECKED_OUT',
      customer_id: 'cust-1',
      pickup_branch_id: 'branch-1',
      return_branch_id: 'branch-1',
      expected_return_at: new Date(Date.now() + 24 * HOUR_MS).toISOString(),
      remaining_amount: '0.00',
      lock_version: 7,
      rental_agreement_items: [newItem(1)],
    };
    openIncidents = [];
    activeAgreements = [];
    rpcCalls = [];
    rpcError = null;
    policyBranch = undefined;
    settings = { debt_due_days: 7 };
    policies = [
      policy('HELMET_LOST', 'ACCESSORY', 150000),
      policy('HEAVY_DIRT_CLEANING', 'CLEANING', 70000),
      policy('LIGHT_SCRATCH', 'DAMAGE', 100000),
      policy('MIRROR_BROKEN', 'DAMAGE', 90000),
    ];
    capacity = { canAccept: true, currentCount: 5, maxCapacity: 30, remainingSlots: 25 };

    const client = {
      rpc: async (_fn: string, args: any) => {
        if (rpcError) return { data: null, error: rpcError };
        rpcCalls.push(args.p_ops);
        return { data: [], error: null };
      },
      from: (table: string) => {
        const filters: Record<string, any> = {};
        const chain: any = {
          select: () => chain,
          order: () => chain,
          eq: (col: string, val: any) => ((filters[col] = val), chain),
          in: (col: string, val: any) => ((filters[col] = val), chain),
          single: async () =>
            agreement && filters.agreement_id === agreement.agreement_id
              ? { data: agreement, error: null }
              : { data: null, error: { message: 'not found' } },
          maybeSingle: async () => ({ data: { staff_id: 'staff-1' }, error: null }),
          then: (resolve: any, reject: any) =>
            Promise.resolve({ data: rowsOf(table), error: null }).then(resolve, reject),
        };
        return chain;
      },
    };

    service = new VehicleReturnService(
      { getClient: () => client } as any,
      {
        getEffectivePolicies: async (branchId: string) => {
          policyBranch = branchId;
          return policies;
        },
      } as any,
      { checkBranchCapacity: async () => capacity } as any,
      { get: async () => settings } as any,
    );
  });

  const twoItems = (secondStatus = 'CHECKED_OUT') => {
    agreement.rental_agreement_items = [newItem(1), newItem(2, { status: secondStatus })];
  };
  const lateBy = (hours: number) => {
    agreement.expected_return_at = new Date(Date.now() - hours * HOUR_MS).toISOString();
  };
  const checkin = (over: Record<string, any> = {}, itemOver: Record<string, any> = {}, user: any = STAFF_1) =>
    service.checkin(
      {
        agreement_id: 'agr-1',
        items: [{ item_id: 'item-1', checkin_odometer: 12650, ...itemOver }],
        ...over,
      } as any,
      'staff-1',
      user,
    );
  const opsOf = (table: string) => (rpcCalls[0] || []).filter((o) => o.table === table);

  describe('trả từng xe', () => {
    it('trả một trong hai xe: hợp đồng vẫn CHECKED_OUT, xe kia không bị đụng', async () => {
      twoItems();
      const res = await checkin();

      expect(res.status).toBe('CHECKED_OUT');
      expect(res.preview.is_last_return).toBe(false);
      expect(opsOf('rental_agreements')[0].values.status).toBe('CHECKED_OUT');
      expect(opsOf('vehicles').map((o) => o.match.vehicle_id)).toEqual(['veh-1']);
      expect(opsOf('rental_agreement_items').map((o) => o.match.item_id)).toEqual(['item-1']);
    });

    it('trả nốt xe thứ hai khi xe đầu đã CHECKED_IN: hợp đồng COMPLETED', async () => {
      twoItems('CHECKED_IN');
      const res = await checkin();

      expect(res).toMatchObject({ success: true, agreement_id: 'agr-1', status: 'COMPLETED' });
      expect(res.preview.is_last_return).toBe(true);
      expect(opsOf('rental_agreements')[0].values.status).toBe('COMPLETED');
    });

    it('còn sự cố mở trên xe chưa trả: giữ INCIDENT_PROCESSING', async () => {
      twoItems();
      agreement.status = 'INCIDENT_PROCESSING';
      openIncidents = [{ item_id: 'item-2' }];
      expect((await checkin()).status).toBe('INCIDENT_PROCESSING');
    });

    it('sự cố mở nằm trên xe vừa trả: xe còn lại đi tiếp ở CHECKED_OUT', async () => {
      twoItems();
      agreement.status = 'INCIDENT_PROCESSING';
      openIncidents = [{ item_id: 'item-1' }];
      expect((await checkin()).status).toBe('CHECKED_OUT');
    });

    it('kế hoạch ghi có lock_version đã đọc, hạng mục ghi trước hợp đồng, hợp đồng trước xe', async () => {
      await checkin();
      expect(opsOf('rental_agreement_items')[0]).toMatchObject({
        match: { item_id: 'item-1', status: 'CHECKED_OUT' },
        min_rows: 1,
      });
      expect(opsOf('rental_agreements')[0]).toMatchObject({
        match: { agreement_id: 'agr-1', lock_version: 7 },
        min_rows: 1,
      });
      const tables = rpcCalls[0].map((o) => o.table);
      expect(tables.slice(0, 3)).toEqual(['rental_agreement_items', 'rental_agreements', 'vehicles']);
    });

    it('hai trạm nhận cùng lúc: bên sau nhận 409', async () => {
      rpcError = {
        code: 'P0001',
        message: 'WRITE_PLAN_GUARD: nhận xe on rental_agreements matched 0 row(s)',
      };
      await expect(checkin()).rejects.toThrow(ConflictException);
    });

    it('chữ ký ghi vào từng xe của lần trả này', async () => {
      twoItems();
      await checkin({
        customer_signature: 'agr-1/item-1/checkin/cust.png',
        staff_signature: 'agr-1/item-1/checkin/staff.png',
      });
      expect(opsOf('rental_agreement_items')[0].values).toMatchObject({
        checkin_customer_signature: 'agr-1/item-1/checkin/cust.png',
        checkin_staff_signature: 'agr-1/item-1/checkin/staff.png',
      });
      expect(opsOf('rental_agreements')[0].values).not.toHaveProperty('checkin_customer_signature');
    });

    it('[BE1-20] đóng hồ sơ quá hạn tự tạo của xe vừa trả, không đụng biên bản do nhân viên lập', async () => {
      agreement.status = 'INCIDENT_PROCESSING';
      await checkin();
      expect(opsOf('incident_reports')).toHaveLength(1);
      expect(opsOf('incident_reports')[0]).toMatchObject({
        op: 'update',
        match: {
          agreement_id: 'agr-1',
          item_id: 'item-1',
          status: 'OPEN',
          // Cả hồ sơ mở trước khi bỏ con số 24 giờ khỏi câu mô tả
          description: { in: AUTO_OVERDUE_INCIDENT_DESCRIPTIONS },
        },
        values: { status: 'RESOLVED' },
      });
    });
  });

  describe('từ chối yêu cầu sai, không ghi gì', () => {
    afterEach(() => expect(rpcCalls).toHaveLength(0));

    it('xe đã CHECKED_IN: 409', async () => {
      agreement.rental_agreement_items = [newItem(1, { status: 'CHECKED_IN' }), newItem(2)];
      await expect(checkin()).rejects.toThrow(ConflictException);
    });

    it('một xe xuất hiện hai lần: 400', async () => {
      const item = { item_id: 'item-1', checkin_odometer: 12650 };
      await expect(checkin({ items: [item, item] })).rejects.toThrow(BadRequestException);
    });

    it('không có xe nào: 400', async () => {
      await expect(checkin({ items: [] })).rejects.toThrow(BadRequestException);
    });

    it('xe không thuộc hợp đồng: 404', async () => {
      await expect(checkin({}, { item_id: 'item-9' })).rejects.toThrow(NotFoundException);
    });

    it('hợp đồng không tồn tại: 404', async () => {
      await expect(checkin({ agreement_id: 'agr-9' })).rejects.toThrow(NotFoundException);
    });

    it('ODO nhỏ hơn lúc giao: 400', async () => {
      await expect(checkin({}, { checkin_odometer: 11999 })).rejects.toThrow(BadRequestException);
    });

    it('hợp đồng không ở trạng thái đang thuê: 400', async () => {
      agreement.status = 'CONFIRMED';
      await expect(checkin()).rejects.toThrow(BadRequestException);
    });
  });

  describe('trạm nhận xe', () => {
    it('nhân viên trạm thứ ba nhận được xe, xe và công nợ ghi về trạm đó', async () => {
      lateBy(5);
      const res = await checkin(
        {},
        { charges: [{ policy_code: 'HELMET_LOST', quantity: 1 }] },
        STAFF_3,
      );

      expect(res.preview.return_branch_id).toBe('branch-3');
      expect(policyBranch).toBe('branch-3');
      expect(opsOf('vehicles')[0].values.current_branch_id).toBe('branch-3');
      expect(opsOf('rental_agreement_items')[0].values.actual_return_branch_id).toBe('branch-3');
      const debtOps = opsOf('receivable_debts');
      expect(debtOps).toHaveLength(2);
      expect(debtOps.every((o) => o.values.branch_id === 'branch-3' && o.values.source === 'RULE')).toBe(true);
    });

    it('ADMIN không chọn trạm: 400. MANAGER gửi trạm khác trạm mình: 403', async () => {
      await expect(checkin({}, {}, ADMIN)).rejects.toThrow('Chọn trạm nhận xe');
      await expect(
        checkin({ return_branch_id: 'branch-1' }, {}, { role: 'MANAGER', branch_id: 'branch-3' }),
      ).rejects.toThrow(ForbiddenException);
      expect(rpcCalls).toHaveLength(0);

      const res = await checkin({ return_branch_id: 'branch-2' }, {}, ADMIN);
      expect(res.preview.return_branch_id).toBe('branch-2');
    });

    it('trạm vượt sức chứa vẫn nhận xe, có cảnh báo', async () => {
      capacity = { canAccept: false, currentCount: 30, maxCapacity: 30, remainingSlots: 0 };
      const res = await checkin();
      expect(res.preview.capacity.canAccept).toBe(false);
      expect(rpcCalls).toHaveLength(1);
    });
  });

  describe('phụ thu', () => {
    it('bỏ qua số tiền web tự gửi', async () => {
      await checkin(
        {},
        { accessory_fee: 1, charges: [{ policy_code: 'HELMET_LOST', quantity: 1 }] },
      );
      expect(opsOf('rental_agreement_items')[0].values).toMatchObject({
        accessory_fee: 150000,
        damage_fee: 0,
        penalty_amount: 150000,
      });
    });

    it('xem trước và nhận xe ra cùng số tiền, xem trước không ghi gì', async () => {
      lateBy(30);
      const charges = [
        { policy_code: 'HELMET_LOST', quantity: 2 },
        { policy_code: 'LIGHT_SCRATCH', quantity: 1 },
      ];
      const preview = await service.preview(
        { agreement_id: 'agr-1', items: [{ item_id: 'item-1', charges }] },
        STAFF_1,
      );
      expect(rpcCalls).toHaveLength(0);
      expect(preview).toMatchObject({ late_hours: 30, is_last_return: true, total: 700000 });
      expect(preview.items[0]).toMatchObject({ late_fee: 300000, total: 700000 });

      const res = await checkin({}, { charges });
      expect(res.preview.total).toBe(preview.total);
      expect(res.late_hours).toBe(30);
    });

    it('mỗi xe tối đa một khoản nợ cho mỗi loại, mô tả liệt kê từng dòng phí', async () => {
      await checkin(
        {},
        {
          charges: [
            { policy_code: 'HEAVY_DIRT_CLEANING', quantity: 1 },
            { policy_code: 'LIGHT_SCRATCH', quantity: 2 },
            { policy_code: 'MIRROR_BROKEN', quantity: 1 },
          ],
        },
      );
      const debts = opsOf('receivable_debts').map((o) => o.values);
      expect(debts.map((d) => [d.debt_type, d.amount])).toEqual([
        ['OTHER', 70000],
        ['DAMAGE_COMPENSATION', 290000],
      ]);
      expect(debts[1].description).toContain('Mục LIGHT_SCRATCH x2: 200.000 đ');
      expect(debts[1].description).toContain('Mục MIRROR_BROKEN x1: 90.000 đ');
      expect(debts[1]).toMatchObject({
        customer_id: 'cust-1',
        agreement_id: 'agr-1',
        item_id: 'item-1',
        status: 'UNPAID',
        due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
      expect(opsOf('customers')[0]).toMatchObject({
        match: { customer_id: 'cust-1' },
        values: { is_restricted: true },
      });
    });

    it('có hư hỏng thì xe vào MAINTENANCE; chỉ vệ sinh hoặc thiếu phụ kiện thì vào CLEANING', async () => {
      await checkin({}, { charges: [{ policy_code: 'HEAVY_DIRT_CLEANING', quantity: 1 }] });
      expect(opsOf('vehicles')[0].values).toMatchObject({ status: 'CLEANING', odometer: 12650 });

      rpcCalls = [];
      await checkin({}, { charges: [{ policy_code: 'LIGHT_SCRATCH', quantity: 1 }] });
      expect(opsOf('vehicles')[0].values.status).toBe('MAINTENANCE');
    });

    it('hư hỏng có đơn giá 0 đ vẫn đưa xe vào MAINTENANCE và không tạo nợ 0 đ', async () => {
      policies.push(policy('MINOR_CHECK_DAMAGE', 'DAMAGE', 0));
      await checkin({}, { charges: [{ policy_code: 'MINOR_CHECK_DAMAGE', quantity: 1 }] });
      expect(opsOf('vehicles')[0].values.status).toBe('MAINTENANCE');
      expect(opsOf('receivable_debts')).toHaveLength(0);
    });

    it('không có phụ thu: không tạo nợ, không khóa khách', async () => {
      await checkin();
      expect(opsOf('receivable_debts')).toHaveLength(0);
      expect(opsOf('customers')).toHaveLength(0);
    });

    it('trễ tới 2 giờ không tính phí', async () => {
      lateBy(1.9);
      expect((await checkin()).preview.total).toBe(0);
    });

    it.each([
      ['ân hạn 0, trễ 1 giờ', 0, 1, 75000],
      ['ân hạn 5, trễ 4 giờ', 5, 4, 0],
      ['ân hạn 5, trễ 5,5 giờ', 5, 5.5, 75000],
    ])('[NV-06] phí trễ theo ân hạn ghi trên hợp đồng: %s', async (_name, grace, hours, fee) => {
      agreement.late_grace_hours = grace;
      lateBy(hours);
      const res = await checkin();
      expect(res.preview.late_grace_hours).toBe(grace);
      expect(res.preview.items[0].late_fee).toBe(fee);
    });

    describe('xe có biên bản sự cố đang mở', () => {
      const incidentAt = (hoursAgo: number, over: Record<string, any> = {}) => ({
        incident_id: 'inc-1',
        item_id: 'item-1',
        vehicle_id: 'veh-1',
        occurred_at: new Date(Date.now() - hoursAgo * HOUR_MS).toISOString(),
        fault_party: 'CUSTOMER',
        description: 'Xe bị ngã ở đèo',
        ...over,
      });

      it('lỗi kỹ thuật của xe: không tính phí trễ dù trả muộn', async () => {
        lateBy(30);
        openIncidents = [incidentAt(25, { fault_party: 'VEHICLE_TECHNICAL' })];
        const res = await checkin();
        expect(res.preview.items[0]).toMatchObject({ late_fee: 0, late_hours: 0 });
        expect(opsOf('receivable_debts').filter((o) => o.values.debt_type === 'LATE_RETURN')).toHaveLength(0);
      });

      it('lỗi khác: dừng đồng hồ ở lúc xảy ra sự cố', async () => {
        lateBy(30);
        openIncidents = [incidentAt(25)]; // xảy ra 5 giờ sau giờ hẹn trả
        const res = await checkin();
        expect(res.preview.items[0]).toMatchObject({ late_fee: 75000, late_hours: 5 });
        const late = opsOf('receivable_debts').find((o) => o.values.debt_type === 'LATE_RETURN');
        expect(late.values.amount).toBe(75000);
        expect(late.values.description).toBe('Trả xe trễ 5 giờ');
      });

      it('sự cố xảy ra trước giờ hẹn trả: không tính trễ', async () => {
        lateBy(30);
        openIncidents = [incidentAt(40, { fault_party: null })];
        expect((await checkin()).preview.items[0].late_fee).toBe(0);
      });

      it('hồ sơ quá hạn tự tạo không dừng đồng hồ', async () => {
        lateBy(30);
        openIncidents = [incidentAt(5, { description: AUTO_OVERDUE_INCIDENT_DESCRIPTION })];
        expect((await checkin()).preview.items[0].late_fee).toBe(300000);
      });

      it('sự cố của xe khác trong cùng hợp đồng không ảnh hưởng', async () => {
        lateBy(30);
        openIncidents = [incidentAt(25, { item_id: 'item-9', vehicle_id: 'veh-9', fault_party: 'VEHICLE_TECHNICAL' })];
        expect((await checkin()).preview.items[0].late_fee).toBe(300000);
      });
    });

    it('[NV-06] xem trước trả về ân hạn mặc định 2 giờ khi hợp đồng cũ không có cột này', async () => {
      const preview = await service.preview(
        { agreement_id: 'agr-1', items: [{ item_id: 'item-1' }] },
        STAFF_1,
      );
      expect(preview.late_grace_hours).toBe(2);
    });
  });

  describe('[NV-06] cấu hình và nhật ký', () => {
    it('mọi khoản nợ lúc trả xe có hạn theo cấu hình', async () => {
      settings = { debt_due_days: 10 };
      agreement.remaining_amount = '300000.00';
      lateBy(30);
      await checkin({ unpaid_rent: 'DEBT' });
      const due = new Date(Date.now() + 10 * 24 * HOUR_MS + 7 * HOUR_MS).toISOString().slice(0, 10);
      expect(opsOf('receivable_debts').map((o) => [o.values.debt_type, o.values.due_date])).toEqual([
        ['LATE_RETURN', due],
        ['UNPAID_RENTAL', due],
      ]);
    });

    it('một lần nhận xe có đúng một dòng nhật ký, kèm xe, phụ thu và công nợ', async () => {
      const user = { ...STAFF_3, profile: { id: 'staff-3', fullName: 'Nhân viên C' } };
      await checkin({}, { charges: [{ policy_code: 'LIGHT_SCRATCH', quantity: 2 }] }, user);

      const audits = opsOf('audit_logs');
      expect(audits).toHaveLength(1);
      expect(audits[0].values).toEqual({
        actor_id: 'staff-3',
        actor_name: 'Nhân viên C',
        actor_role: 'STAFF',
        action: 'RETURN_VEHICLE',
        entity_type: 'RENTAL_AGREEMENT',
        entity_id: 'agr-1',
        branch_id: 'branch-3',
        before_data: { status: 'CHECKED_OUT', remaining_amount: 0 },
        after_data: {
          status: 'COMPLETED',
          remaining_amount: 0,
          late_hours: 0,
          items: [
            {
              item_id: 'item-1',
              vehicle_id: 'veh-1',
              checkin_odometer: 12650,
              late_fee: 0,
              charges: ['Mục LIGHT_SCRATCH x2: 200.000 đ'],
              heavy_damage: false,
            },
          ],
          debts: [{ debt_type: 'DAMAGE_COMPENSATION', amount: 200000 }],
        },
      });
    });

    it('xe cuối còn thiếu tiền thuê đã thu tại quầy: nhật ký ghi số đã thu', async () => {
      agreement.remaining_amount = '300000.00';
      await checkin({ unpaid_rent: 'COLLECTED', unpaid_rent_method: 'CASH' });
      expect(opsOf('audit_logs')[0].values).toMatchObject({
        before_data: { remaining_amount: 300000 },
        after_data: { remaining_amount: 0, rent_collected: 300000 },
      });
    });

    it('không đọc được cấu hình thì dừng, không ghi gì', async () => {
      Object.defineProperty(service, 'systemSettingsService', {
        value: { get: async () => Promise.reject(new Error('mất kết nối')) },
      });
      await expect(checkin()).rejects.toThrow('mất kết nối');
      expect(rpcCalls).toHaveLength(0);
    });
  });

  describe('tiền thuê còn thiếu lúc trả xe cuối', () => {
    beforeEach(() => {
      agreement.remaining_amount = '300000.00';
    });

    it('xe cuối, còn thiếu 300000, không chọn cách xử lý: 400 và không ghi gì', async () => {
      await expect(checkin()).rejects.toThrow(
        'Hợp đồng còn thiếu 300.000 đ. Chọn đã thu hoặc ghi công nợ',
      );
      await expect(checkin({ unpaid_rent: 'COLLECTED' })).rejects.toThrow(BadRequestException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('chọn đã thu: một RENTAL_PAYMENT 300000 SUCCESS, remaining_amount 0, không có công nợ', async () => {
      await checkin({ unpaid_rent: 'COLLECTED', unpaid_rent_method: 'CASH' }, {}, STAFF_3);
      expect(opsOf('payment_transactions').map((o) => o.values)).toEqual([
        {
          agreement_id: 'agr-1',
          branch_id: 'branch-3',
          transaction_type: 'RENTAL_PAYMENT',
          payment_method: 'CASH',
          amount: 300000,
          status: 'SUCCESS',
        },
      ]);
      expect(opsOf('rental_agreements')).toHaveLength(1);
      expect(opsOf('rental_agreements')[0].values).toMatchObject({
        status: 'COMPLETED',
        remaining_amount: 0,
        payment_status: 'FULLY_PAID',
      });
      expect(opsOf('receivable_debts')).toHaveLength(0);
      expect(opsOf('customers')).toHaveLength(0);
    });

    it('chọn ghi nợ: một UNPAID_RENTAL 300000 hạn 7 ngày, khách bị khóa, không có khoản thu', async () => {
      await checkin({ unpaid_rent: 'DEBT' });
      const due = new Date(Date.now() + 7 * 24 * HOUR_MS + 7 * HOUR_MS).toISOString().slice(0, 10);
      expect(opsOf('receivable_debts').map((o) => o.values)).toEqual([
        expect.objectContaining({
          customer_id: 'cust-1',
          agreement_id: 'agr-1',
          branch_id: 'branch-1',
          debt_type: 'UNPAID_RENTAL',
          source: 'RULE',
          amount: 300000,
          due_date: due,
          status: 'UNPAID',
        }),
      ]);
      expect(opsOf('rental_agreements')[0].values).toMatchObject({
        remaining_amount: 0,
        payment_status: 'FULLY_PAID',
      });
      expect(opsOf('customers')[0].values.is_restricted).toBe(true);
      expect(opsOf('payment_transactions')).toHaveLength(0);
    });

    it('chưa phải xe cuối: không đòi, remaining_amount giữ nguyên', async () => {
      twoItems();
      const res = await checkin({ unpaid_rent: 'DEBT' });
      expect(res.preview.unpaid_rent).toBe(300000);
      expect(opsOf('rental_agreements')[0].values).not.toHaveProperty('remaining_amount');
      expect(opsOf('receivable_debts')).toHaveLength(0);
    });

    it('xe vừa thành xe cuối trong lúc nhân viên điền form: 409 để xem lại số tiền, không ghi gì', async () => {
      await expect(checkin({ expected_unpaid_rent: 0 })).rejects.toThrow(ConflictException);
      expect(rpcCalls).toHaveLength(0);
    });

    it('số còn thiếu khác số nhân viên đã xem: 409, không ghi khoản thu nhân viên chưa thu', async () => {
      const collect = { unpaid_rent: 'COLLECTED', unpaid_rent_method: 'CASH' };
      await expect(checkin({ ...collect, expected_unpaid_rent: 200000 })).rejects.toThrow('vừa thay đổi');
      expect(rpcCalls).toHaveLength(0);
      await checkin({ ...collect, expected_unpaid_rent: 300000 });
      expect(opsOf('payment_transactions')).toHaveLength(1);
    });

    it('chưa phải xe cuối thì số phải thu lần này là 0', async () => {
      twoItems();
      await checkin({ expected_unpaid_rent: 0 });
      expect(rpcCalls).toHaveLength(1);
    });

    it('khách vừa trả đủ qua VNPAY, web vẫn gửi COLLECTED: không ghi khoản thu nào', async () => {
      agreement.remaining_amount = '0.00';
      const res = await checkin({ unpaid_rent: 'COLLECTED', unpaid_rent_method: 'CASH' });
      expect(res.preview.unpaid_rent).toBe(0);
      expect(opsOf('payment_transactions')).toHaveLength(0);
    });
  });

  describe('hư hỏng nặng', () => {
    const heavy_damage = { description: 'Gãy chảng ba, móp bình xăng', photos: ['agr-1/incident-1.jpg'] };

    it('xe MAINTENANCE, có hồ sơ sự cố OPEN gắn đúng xe, chưa có công nợ, hợp đồng vẫn COMPLETED', async () => {
      const res = await checkin({}, { heavy_damage });
      expect(res.status).toBe('COMPLETED');
      expect(opsOf('vehicles')[0].values.status).toBe('MAINTENANCE');
      expect(opsOf('receivable_debts')).toHaveLength(0);
      const incidentOp = opsOf('incident_reports').find((o) => o.op === 'insert');
      expect(incidentOp.values).toMatchObject({
        agreement_id: 'agr-1',
        item_id: 'item-1',
        vehicle_id: 'veh-1',
        reported_by: 'staff-1',
        status: 'OPEN',
        severity: 'HIGH',
        fault_party: 'CUSTOMER',
        description: 'Gãy chảng ba, móp bình xăng',
        photos: ['agr-1/incident-1.jpg'],
      });
    });

    it('thiếu mô tả hoặc ảnh, hoặc ảnh của hợp đồng khác: 400', async () => {
      for (const bad of [
        { description: '  ', photos: heavy_damage.photos },
        { description: 'Gãy chảng ba', photos: [] },
        { description: 'Gãy chảng ba', photos: ['agr-2/incident-1.jpg'] },
      ]) {
        await expect(checkin({}, { heavy_damage: bad })).rejects.toThrow(BadRequestException);
      }
      expect(rpcCalls).toHaveLength(0);
    });
  });

  describe('tìm hợp đồng để nhận xe', () => {
    const active = (id: string, branch: string, plate: string, phone: string) => ({
      agreement_id: id,
      status: 'CHECKED_OUT',
      expected_return_at: '2026-12-28T03:00:00.000Z',
      remaining_amount: '300000.00',
      pickup_branch_id: branch,
      return_branch_id: branch,
      note: 'Ghi chú riêng của quản lý',
      customer: {
        full_name: 'Nguyễn Văn A',
        phone,
        email: 'a@example.com',
        id_number: '079200000123',
      },
      return_branch: { branch_name: `Trạm ${branch}` },
      items: [
        {
          item_id: `${id}-i1`,
          status: 'CHECKED_OUT',
          checkout_odometer: 12000,
          accessories: null,
          model: { model_name: 'Vision' },
          vehicle: { license_plate: plate },
        },
        {
          item_id: `${id}-i2`,
          status: 'CHECKED_IN',
          checkout_odometer: 9000,
          accessories: [],
          model: { model_name: 'Wave' },
          vehicle: { license_plate: '49C1-999.99' },
        },
      ],
    });

    beforeEach(() => {
      activeAgreements = [
        active('aaaa1111-0000-4000-8000-000000000001', 'branch-1', '49-B1 123.45', '0987 654 321'),
        active('bbbb2222-0000-4000-8000-000000000002', 'branch-2', '49-D1 678.90', '0911222333'),
      ];
    });

    it.each(['49B112345', '49-B1 123.45', '49b1-123'])('tìm theo biển số %s', async (q) => {
      const res = await service.findReturnable(q, STAFF_3);
      expect(res.map((r) => r.agreement_id)).toEqual(['aaaa1111-0000-4000-8000-000000000001']);
    });

    it.each(['0911222333', '#BBBB2222', '0911 222'])(
      'tìm theo số điện thoại hoặc mã hợp đồng %s, cả hợp đồng của trạm khác',
      async (q) => {
        const res = await service.findReturnable(q, STAFF_1);
        expect(res.map((r) => r.agreement_id)).toEqual(['bbbb2222-0000-4000-8000-000000000002']);
      },
    );

    it('tìm dưới 3 ký tự: 400. Không nhập gì: chỉ hợp đồng của trạm mình', async () => {
      await expect(service.findReturnable('4-9', STAFF_1)).rejects.toThrow(BadRequestException);
      await expect(service.findReturnable('---', STAFF_1)).rejects.toThrow(BadRequestException);

      const own = await service.findReturnable(undefined, STAFF_1);
      expect(own.map((r) => r.return_branch_name)).toEqual(['Trạm branch-1']);
      expect(await service.findReturnable('  ', STAFF_3)).toEqual([]);
      expect(await service.findReturnable(undefined, ADMIN)).toHaveLength(2);
    });

    it('chỉ trả về xe còn ở ngoài; biển số của xe đã trả không tìm ra hợp đồng', async () => {
      const [res] = await service.findReturnable('49b112345', STAFF_1);
      expect(res).toEqual({
        agreement_id: 'aaaa1111-0000-4000-8000-000000000001',
        status: 'CHECKED_OUT',
        expected_return_at: '2026-12-28T03:00:00.000Z',
        remaining_amount: 300000,
        customer_name: 'Nguyễn Văn A',
        customer_phone: '0987 654 321',
        return_branch_name: 'Trạm branch-1',
        items: [
          {
            item_id: 'aaaa1111-0000-4000-8000-000000000001-i1',
            model_name: 'Vision',
            license_plate: '49-B1 123.45',
            checkout_odometer: 12000,
            accessories: [],
          },
        ],
      });
      expect(await service.findReturnable('49c199999', STAFF_1)).toEqual([]);
    });

    it('kết quả tìm không có số giấy tờ, email, ghi chú', async () => {
      const json = JSON.stringify(await service.findReturnable('49b112345', STAFF_3));
      expect(json).not.toMatch(/079200000123|a@example\.com|Ghi chú/);
    });
  });

  it('DTO chặn mục phụ thu sai kiểu và trạm không phải UUID', async () => {
    const base = {
      agreement_id: '11111111-1111-4111-8111-111111111111',
      items: [
        {
          item_id: '22222222-2222-4222-8222-222222222222',
          checkin_odometer: 1000,
          charges: [{ policy_code: 'HELMET_LOST', quantity: 1 }],
        },
      ],
    };
    const errorsOf = (over: any) => validate(plainToInstance(CheckinAgreementDto, { ...base, ...over }));

    expect(await errorsOf({})).toHaveLength(0);
    expect((await errorsOf({ return_branch_id: 'x' }))[0].property).toBe('return_branch_id');
    expect(
      (
        await errorsOf({
          items: [{ ...base.items[0], charges: [{ policy_code: 'HELMET_LOST', quantity: 0 }] }],
        })
      )[0].property,
    ).toBe('items');
    expect(
      (await errorsOf({ items: [{ item_id: 'not-a-uuid', checkin_odometer: -1 }] }))[0].property,
    ).toBe('items');
  });
});
