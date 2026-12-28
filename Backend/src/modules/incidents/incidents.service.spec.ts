import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { IncidentsService } from './incidents.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';

function makeQueryChain(result: any, calls: any[] = []) {
  const chain: any = {};
  ['select', 'insert', 'update', 'delete', 'eq', 'neq', 'in', 'order'].forEach((m) => {
    chain[m] = jest.fn((...args: any[]) => {
      calls.push([m, ...args]);
      return chain;
    });
  });
  chain.single = jest.fn(() => Promise.resolve(result));
  // Không gọi single() thì PostgREST luôn trả về mảng
  const many = { ...result, data: result.data && !Array.isArray(result.data) ? [result.data] : result.data };
  chain.then = (ok: any, fail: any) => Promise.resolve(many).then(ok, fail);
  return chain;
}

describe('IncidentsService (BE1-06)', () => {
  let service: IncidentsService;
  let mockSupabaseService: { getClient: jest.Mock };
  let mockRentalService: { prepareSwapVehicle: jest.Mock };
  let mockDebtsService: { create: jest.Mock };

  beforeEach(async () => {
    mockSupabaseService = { getClient: jest.fn() };
    mockRentalService = {
      prepareSwapVehicle: jest.fn().mockResolvedValue({ ops: [], result: { success: true } }),
    };
    mockDebtsService = {
      create: jest.fn().mockResolvedValue({ debt_id: 'debt-1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IncidentsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: RentalAgreementsService, useValue: mockRentalService },
        { provide: DebtsService, useValue: mockDebtsService },
        { provide: SystemSettingsService, useValue: { get: async () => ({ debt_due_days: 7 }) } },
      ],
    }).compile();

    service = module.get<IncidentsService>(IncidentsService);
  });

  it('findAll filters by branchId across agreement/vehicle branches', async () => {
    const rows = [
      {
        incident_id: 'inc-1',
        agreement: { pickup_branch_id: 'b1', return_branch_id: 'b2' },
        vehicle: { current_branch_id: 'b1' },
      },
      {
        incident_id: 'inc-2',
        agreement: { pickup_branch_id: 'b3', return_branch_id: 'b3' },
        vehicle: { current_branch_id: 'b3' },
      },
    ];
    mockSupabaseService.getClient.mockReturnValue({
      from: () => makeQueryChain({ data: rows, error: null }),
    });

    const result = await service.findAll({ branchId: 'b1' });
    expect(result.map((r) => r.incident_id)).toEqual(['inc-1']);
  });

  it('findOne throws NotFoundException when missing', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: () => makeQueryChain({ data: null, error: { message: 'Not found' } }),
    });

    await expect(service.findOne('inc-missing')).rejects.toThrow(NotFoundException);
  });

  it('create inserts incident and transitions CHECKED_OUT agreement to INCIDENT_PROCESSING', async () => {
    const agCalls: any[] = [];
    const incCalls: any[] = [];
    let agreementFetchCount = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'rental_agreements') {
          agreementFetchCount++;
          if (agreementFetchCount === 1) {
            return makeQueryChain(
              {
                data: {
                  agreement_id: 'ag-1',
                  status: 'CHECKED_OUT',
                  items: [{ item_id: 'item-1', vehicle_id: 'veh-1', status: 'CHECKED_OUT' }],
                },
                error: null,
              },
              agCalls,
            );
          }
          // Guarded status update matches the agreement row
          return makeQueryChain({ data: [{ agreement_id: 'ag-1' }], error: null }, agCalls);
        }
        return makeQueryChain(
          {
            data: {
              incident_id: 'inc-new',
              agreement_id: 'ag-1',
              item_id: 'item-1',
              vehicle_id: 'veh-1',
              status: 'OPEN',
            },
            error: null,
          },
          incCalls,
        );
      },
    });

    const created = await service.create(
      {
        agreement_id: 'ag-1',
        description: 'Xe tắt máy giữa đường',
        fault_party: 'VEHICLE_TECHNICAL',
        location: 'Đèo Prenn',
        photos: ['https://example.com/p1.jpg'],
      },
      { profile: { id: 'staff-1' } },
    );

    expect(created.incident_id).toBe('inc-new');
    expect(agCalls.some((c) => c[0] === 'update' && c[1].status === 'INCIDENT_PROCESSING')).toBe(
      true,
    );
  });

  it('create returns 409 and writes no incident when the vehicle was returned meanwhile (BE1-13)', async () => {
    const incCalls: any[] = [];
    let agreementFetchCount = 0;
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'rental_agreements') {
          agreementFetchCount++;
          if (agreementFetchCount === 1) {
            return makeQueryChain({
              data: { agreement_id: 'ag-1', status: 'CHECKED_OUT', items: [{ item_id: 'item-1', vehicle_id: 'veh-1', status: 'CHECKED_OUT' }] },
              error: null,
            });
          }
          // Agreement is COMPLETED by now: the guarded update matches nothing
          return makeQueryChain({ data: [], error: null });
        }
        return makeQueryChain({ data: { incident_id: 'inc-x' }, error: null }, incCalls);
      },
    });

    await expect(
      service.create(
        { agreement_id: 'ag-1', description: 'Xe tắt máy', fault_party: 'VEHICLE_TECHNICAL' },
        { profile: { id: 'staff-1' } },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(incCalls.some((c) => c[0] === 'insert')).toBe(false);
  });

  it('create rejects agreement not in CHECKED_OUT or INCIDENT_PROCESSING', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: () =>
        makeQueryChain({
          data: { agreement_id: 'ag-1', status: 'CONFIRMED', items: [] },
          error: null,
        }),
    });

    await expect(
      service.create({
        agreement_id: 'ag-1',
        description: 'Test',
        fault_party: 'CUSTOMER',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('update rejects already RESOLVED incident', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: () =>
        makeQueryChain({
          data: { incident_id: 'inc-1', agreement_id: 'ag-1', status: 'RESOLVED' },
          error: null,
        }),
    });

    await expect(service.update('inc-1', { description: 'Edited' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('resolve CONTINUE reverts agreement to CHECKED_OUT when no other open incidents remain', async () => {
    const agCalls: any[] = [];
    let incidentCalls = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'incident_reports') {
          incidentCalls++;
          if (incidentCalls === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                fault_party: 'FORCE_MAJEURE',
                status: 'OPEN',
              },
              error: null,
            });
          }
          if (incidentCalls === 2) {
            return makeQueryChain({ data: [], error: null });
          }
          return makeQueryChain({
            data: { incident_id: 'inc-1', status: 'RESOLVED', resolution_type: 'CONTINUE' },
            error: null,
          });
        }
        if (table === 'rental_agreements') {
          return makeQueryChain(
            {
              data: {
                agreement_id: 'ag-1',
                customer_id: 'cust-1',
                status: 'INCIDENT_PROCESSING',
                items: [{ item_id: 'item-1', vehicle_id: 'veh-1', status: 'CHECKED_OUT' }],
              },
              error: null,
            },
            agCalls,
          );
        }
        return makeQueryChain({ data: null, error: null });
      },
    });

    const resolved = await service.resolve('inc-1', {
      resolution_type: 'CONTINUE',
      resolution_note: 'Đã vá lốp, khách tiếp tục đi',
    });

    expect(resolved.status).toBe('RESOLVED');
    expect(agCalls.some((c) => c[0] === 'update' && c[1].status === 'CHECKED_OUT')).toBe(true);
  });

  it('resolve gửi một kế hoạch ghi: đóng sự cố là bước chặn đầu tiên, xử lý trùng -> 409', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [], error: null });
    let incCall = 0;
    mockSupabaseService.getClient.mockReturnValue({
      rpc,
      from: (table: string) => {
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                fault_party: 'CUSTOMER',
                status: 'OPEN',
              },
              error: null,
            });
          }
          return makeQueryChain({ data: { incident_id: 'inc-1', status: 'RESOLVED' }, error: null });
        }
        return makeQueryChain({
          data: { agreement_id: 'ag-1', customer_id: 'cust-1', status: 'INCIDENT_PROCESSING', items: [{ item_id: 'item-1', vehicle_id: 'veh-1', status: 'CHECKED_OUT' }] },
          error: null,
        });
      },
    });

    await service.resolve('inc-1', { resolution_type: 'VEHICLE_LOST', compensation_amount: 1000000 });

    expect(rpc).toHaveBeenCalledTimes(1);
    const ops = rpc.mock.calls[0][1].p_ops;
    expect(ops[0]).toEqual(
      expect.objectContaining({
        table: 'incident_reports',
        match: { incident_id: 'inc-1', status: { in: ['OPEN', 'IN_PROGRESS'] } },
        min_rows: 1,
      }),
    );
    expect(ops.map((o: any) => o.table)).toEqual([
      'incident_reports',
      'rental_agreement_items',
      'rental_agreements',
      'vehicles',
      'receivable_debts',
      'customers',
    ]);

    incCall = 0;
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'WRITE_PLAN_GUARD: resolve incident' } });
    await expect(
      service.resolve('inc-1', { resolution_type: 'VEHICLE_LOST', compensation_amount: 1000000 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('resolve SWAP_VEHICLE reuses RentalAgreementsService swap checks', async () => {
    let incCall = 0;
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                item_id: 'item-1',
                vehicle_id: 'veh-old',
                fault_party: 'VEHICLE_TECHNICAL',
                description: 'Hỏng bugi',
                status: 'OPEN',
              },
              error: null,
            });
          }
          return makeQueryChain({
            data: { incident_id: 'inc-1', status: 'RESOLVED', resolution_type: 'SWAP_VEHICLE' },
            error: null,
          });
        }
        return makeQueryChain({
          data: {
            agreement_id: 'ag-1',
            customer_id: 'cust-1',
            items: [{ item_id: 'item-1', vehicle_id: 'veh-old', status: 'CHECKED_OUT' }],
          },
          error: null,
        });
      },
    });

    const res = await service.resolve('inc-1', {
      resolution_type: 'SWAP_VEHICLE',
      new_vehicle_id: 'veh-new',
    });

    expect(res.resolution_type).toBe('SWAP_VEHICLE');
    expect(mockRentalService.prepareSwapVehicle).toHaveBeenCalledWith(
      'ag-1',
      {
        item_id: 'item-1',
        new_vehicle_id: 'veh-new',
        reason: 'Hỏng bugi',
        mark_old_vehicle_maintenance: true,
      },
      undefined,
      { keepAgreementStatus: true },
    );
  });

  it('resolve SWAP_VEHICLE ghi đổi xe trong cùng kế hoạch với đóng sự cố và công nợ', async () => {
    const swapOps = [
      {
        op: 'update',
        table: 'vehicles',
        label: 'reserve replacement vehicle',
        match: { vehicle_id: 'veh-new', status: 'AVAILABLE' },
        min_rows: 1,
        values: { status: 'RENTED' },
      },
      {
        op: 'update',
        table: 'rental_agreement_items',
        match: { item_id: 'item-1', agreement_id: 'ag-1' },
        min_rows: 1,
        values: { vehicle_id: 'veh-new', model_id: 'm-1' },
      },
    ];
    mockRentalService.prepareSwapVehicle.mockResolvedValueOnce({ ops: swapOps, result: { success: true } });
    const rpc = jest.fn().mockResolvedValue({ data: [], error: null });
    const writes: any[] = [];
    let incCall = 0;
    mockSupabaseService.getClient.mockReturnValue({
      rpc,
      from: (table: string) => {
        if (table === 'incident_reports') {
          incCall++;
          return makeQueryChain(
            {
              data:
                incCall === 1
                  ? { incident_id: 'inc-1', agreement_id: 'ag-1', item_id: 'item-1', vehicle_id: 'veh-old', status: 'OPEN' }
                  : { incident_id: 'inc-1', status: 'RESOLVED', resolution_type: 'SWAP_VEHICLE' },
              error: null,
            },
            writes,
          );
        }
        return makeQueryChain(
          { data: { agreement_id: 'ag-1', customer_id: 'cust-1', status: 'INCIDENT_PROCESSING', items: [{ item_id: 'item-1', vehicle_id: 'veh-old', status: 'CHECKED_OUT' }] }, error: null },
          writes,
        );
      },
    });

    await service.resolve('inc-1', {
      resolution_type: 'SWAP_VEHICLE',
      new_vehicle_id: 'veh-new',
      compensation_amount: 200000,
    });

    expect(rpc).toHaveBeenCalledTimes(1);
    const ops = rpc.mock.calls[0][1].p_ops;
    expect(ops.map((o: any) => o.table)).toEqual([
      'incident_reports',
      // NV-01: trạng thái hợp đồng do bước xử lý sự cố ghi, sau khi xét sự cố của các xe khác
      'rental_agreements',
      'vehicles',
      'rental_agreement_items',
      'receivable_debts',
      // BE1-22: có công nợ thì khóa khách trong cùng kế hoạch
      'customers',
    ]);
    expect(ops[2].match).toEqual({ vehicle_id: 'veh-new', status: 'AVAILABLE' });
    // Không có lệnh ghi nào chạy ngoài kế hoạch
    expect(writes.some((c) => ['update', 'insert', 'delete'].includes(c[0]))).toBe(false);
  });

  it('resolve SWAP_VEHICLE không ghi gì khi kiểm tra đổi xe thất bại', async () => {
    mockRentalService.prepareSwapVehicle.mockRejectedValueOnce(
      new BadRequestException("Replacement vehicle 'X' is not AVAILABLE"),
    );
    const rpc = jest.fn().mockResolvedValue({ data: [], error: null });
    const writes: any[] = [];
    mockSupabaseService.getClient.mockReturnValue({
      rpc,
      from: (table: string) =>
        makeQueryChain(
          table === 'incident_reports'
            ? { data: { incident_id: 'inc-1', agreement_id: 'ag-1', item_id: 'item-1', status: 'OPEN' }, error: null }
            : { data: { agreement_id: 'ag-1', customer_id: 'cust-1', status: 'INCIDENT_PROCESSING', items: [{ item_id: 'item-1', vehicle_id: 'veh-old', status: 'CHECKED_OUT' }] }, error: null },
          writes,
        ),
    });

    await expect(
      service.resolve('inc-1', { resolution_type: 'SWAP_VEHICLE', new_vehicle_id: 'veh-new' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(rpc).not.toHaveBeenCalled();
    expect(writes.some((c) => ['update', 'insert', 'delete'].includes(c[0]))).toBe(false);
  });

  it('resolve TERMINATE_TRIP for VEHICLE_TECHNICAL < 2h gives 100% refund, waives debt, and updates vehicle to MAINTENANCE after agreement COMPLETED', async () => {
    const operationOrder: string[] = [];
    const paymentCalls: any[] = [];
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    let incCall = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                fault_party: 'VEHICLE_TECHNICAL',
                status: 'OPEN',
              },
              error: null,
            });
          }
          return makeQueryChain({
            data: {
              incident_id: 'inc-1',
              status: 'RESOLVED',
              resolution_type: 'TERMINATE_TRIP',
              refund_amount: 600000,
              compensation_amount: 0,
            },
            error: null,
          });
        }
        if (table === 'rental_agreements') {
          const chain = makeQueryChain({
            data: {
              agreement_id: 'ag-1',
              customer_id: 'cust-1',
              pickup_branch_id: 'br-1',
              expected_pickup_at: oneHourAgo,
              total_rental_amount: 600000,
              remaining_amount: 0,
              status: 'INCIDENT_PROCESSING',
              items: [
                {
                  item_id: 'item-1',
                  vehicle_id: 'veh-1',
                  daily_price: 200000,
                  rental_days: 3,
                  actual_pickup_at: oneHourAgo,
                  status: 'CHECKED_OUT',
                },
              ],
            },
            error: null,
          });
          const origUpdate = chain.update;
          chain.update = jest.fn((payload: any) => {
            if (payload.status === 'COMPLETED') operationOrder.push('AGREEMENT_COMPLETED');
            return origUpdate(payload);
          });
          return chain;
        }
        if (table === 'payment_transactions') {
          return makeQueryChain(
            { data: [{ transaction_type: 'RENTAL_PAYMENT', amount: 600000, status: 'SUCCESS' }], error: null },
            paymentCalls,
          );
        }
        if (table === 'vehicles') {
          const chain = makeQueryChain({ data: null, error: null });
          const origUpdate = chain.update;
          chain.update = jest.fn((payload: any) => {
            if (payload.status === 'MAINTENANCE') operationOrder.push('VEHICLE_MAINTENANCE');
            return origUpdate(payload);
          });
          return chain;
        }
        // Mỗi lệnh ghi còn lại khớp một dòng
        return makeQueryChain({ data: [{}], error: null });
      },
    });

    const res = await service.resolve('inc-1', {
      resolution_type: 'TERMINATE_TRIP',
      compensation_amount: 500000,
    });

    expect(res.refund_amount).toBe(600000);
    expect(res.compensation_amount).toBe(0);
    expect(mockDebtsService.create).not.toHaveBeenCalled();
    expect(
      paymentCalls.some(
        (c) =>
          c[0] === 'insert' &&
          c[1].transaction_type === 'REFUND' &&
          c[1].amount === 600000 &&
          // BE1-17: khoản hoàn chỉ chờ nhân viên chuyển khoản rồi xác nhận, chưa phải SUCCESS
          c[1].status === 'PENDING',
      ),
    ).toBe(true);
    expect(operationOrder).toEqual(['AGREEMENT_COMPLETED', 'VEHICLE_MAINTENANCE']);
  });

  it('resolve TERMINATE_TRIP for VEHICLE_TECHNICAL >= 2h (30h -> 2 days) computes pro-rated refund', async () => {
    const paymentCalls: any[] = [];
    const thirtyHoursAgo = new Date(Date.now() - 30 * 3_600_000).toISOString();
    let incCall = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                fault_party: 'VEHICLE_TECHNICAL',
                status: 'OPEN',
              },
              error: null,
            });
          }
          return makeQueryChain({
            data: { incident_id: 'inc-1', status: 'RESOLVED', refund_amount: 200000 },
            error: null,
          });
        }
        if (table === 'rental_agreements') {
          return makeQueryChain({
            data: {
              agreement_id: 'ag-1',
              customer_id: 'cust-1',
              pickup_branch_id: 'br-1',
              expected_pickup_at: thirtyHoursAgo,
              total_rental_amount: 600000,
              remaining_amount: 0,
              items: [
                {
                  item_id: 'item-1',
                  vehicle_id: 'veh-1',
                  daily_price: 200000,
                  rental_days: 3,
                  actual_pickup_at: thirtyHoursAgo,
                  status: 'CHECKED_OUT',
                },
              ],
            },
            error: null,
          });
        }
        if (table === 'payment_transactions') {
          return makeQueryChain(
            { data: [{ transaction_type: 'RENTAL_PAYMENT', amount: 600000, status: 'SUCCESS' }], error: null },
            paymentCalls,
          );
        }
        // Mỗi lệnh ghi còn lại khớp một dòng
        return makeQueryChain({ data: [{}], error: null });
      },
    });

    await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP' });

    expect(
      paymentCalls.some((c) => c[0] === 'insert' && c[1].transaction_type === 'REFUND' && c[1].amount === 200000),
    ).toBe(true);
  });

  it('resolve TERMINATE_TRIP for CUSTOMER fault creates damage debt', async () => {
    const debtCalls: any[] = [];
    const custCalls: any[] = [];
    let incCall = 0;
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'receivable_debts') {
          return makeQueryChain({ data: { debt_id: 'debt-1' }, error: null }, debtCalls);
        }
        if (table === 'customers') {
          return makeQueryChain({ data: null, error: null }, custCalls);
        }
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                fault_party: 'CUSTOMER',
                garage_quote_amount: 850000,
                status: 'OPEN',
              },
              error: null,
            });
          }
          return makeQueryChain({
            data: { incident_id: 'inc-1', status: 'RESOLVED', compensation_amount: 850000 },
            error: null,
          });
        }
        if (table === 'rental_agreements') {
          return makeQueryChain({
            data: {
              agreement_id: 'ag-1',
              customer_id: 'cust-1',
              pickup_branch_id: 'br-1',
              items: [{ item_id: 'item-1', vehicle_id: 'veh-1', status: 'CHECKED_OUT' }],
            },
            error: null,
          });
        }
        // Mỗi lệnh ghi còn lại khớp một dòng
        return makeQueryChain({ data: [{}], error: null });
      },
    });

    await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP' });

    expect(debtCalls.find((c) => c[0] === 'insert')?.[1]).toEqual(
      expect.objectContaining({
        customer_id: 'cust-1',
        agreement_id: 'ag-1',
        debt_type: 'DAMAGE_COMPENSATION',
        amount: 850000,
        // BE1-22: công nợ sự cố có hạn trả như công nợ lúc trả xe (7 ngày, theo ngày Việt Nam)
        due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      }),
    );
    // BE1-22: mọi khoản nợ sự cố đều khóa khách, không chỉ khi mất xe
    expect(custCalls.some((c) => c[0] === 'update' && c[1].is_restricted === true)).toBe(true);
  });

  it('BE1-22: paid amount for a technical-fault refund subtracts earlier refunds and reversals', async () => {
    const paymentCalls: any[] = [];
    const thirtyHoursAgo = new Date(Date.now() - 30 * 3_600_000).toISOString();
    let incCall = 0;
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: { incident_id: 'inc-1', agreement_id: 'ag-1', item_id: 'item-1', vehicle_id: 'veh-1', fault_party: 'VEHICLE_TECHNICAL', status: 'OPEN' },
              error: null,
            });
          }
          return makeQueryChain({ data: { incident_id: 'inc-1', status: 'RESOLVED' }, error: null });
        }
        if (table === 'rental_agreements') {
          return makeQueryChain({
            data: {
              agreement_id: 'ag-1', customer_id: 'cust-1', pickup_branch_id: 'br-1',
              expected_pickup_at: thirtyHoursAgo, total_rental_amount: 600000, remaining_amount: 0,
              items: [{ item_id: 'item-1', vehicle_id: 'veh-1', daily_price: 200000, rental_days: 3, actual_pickup_at: thirtyHoursAgo, status: 'CHECKED_OUT' }],
            },
            error: null,
          });
        }
        if (table === 'payment_transactions') {
          return makeQueryChain(
            {
              data: [
                { transaction_id: 't-dep', transaction_type: 'DEPOSIT', amount: 180000, status: 'SUCCESS' },
                { transaction_id: 't-rent', transaction_type: 'RENTAL_PAYMENT', amount: 420000, status: 'SUCCESS' },
                // 100.000 đã hoàn trước đó, và khoản thuê 420.000 có 20.000 bị đảo
                { transaction_id: 't-ref', transaction_type: 'REFUND', amount: 100000, status: 'SUCCESS' },
                { transaction_id: 't-rev', transaction_type: 'REVERSAL', amount: 20000, status: 'SUCCESS', related_transaction_id: 't-rent' },
              ],
              error: null,
            },
            paymentCalls,
          );
        }
        // Mỗi lệnh ghi còn lại khớp một dòng
        return makeQueryChain({ data: [{}], error: null });
      },
    });

    await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP' });
    // Đã trả thực 600.000 - 100.000 - 20.000 = 480.000; dùng 2 ngày = 400.000 -> hoàn 80.000
    const refundInsert = paymentCalls.find((c) => c[0] === 'insert' && c[1].transaction_type === 'REFUND');
    expect(refundInsert?.[1].amount).toBe(80000);
  });

  it('resolve VEHICLE_LOST marks vehicle LOST, restricts customer, and creates debt', async () => {
    const debtCalls: any[] = [];
    const orderLog: string[] = [];
    const custCalls: any[] = [];
    let incCall = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'receivable_debts') {
          return makeQueryChain({ data: { debt_id: 'debt-1' }, error: null }, debtCalls);
        }
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                item_id: 'item-1',
                vehicle_id: 'veh-1',
                fault_party: 'CUSTOMER',
                status: 'OPEN',
              },
              error: null,
            });
          }
          return makeQueryChain({
            data: { incident_id: 'inc-1', status: 'RESOLVED', resolution_type: 'VEHICLE_LOST' },
            error: null,
          });
        }
        if (table === 'rental_agreements') {
          const chain = makeQueryChain({
            data: {
              agreement_id: 'ag-1',
              customer_id: 'cust-1',
              status: 'INCIDENT_PROCESSING',
              items: [{ item_id: 'item-1', vehicle_id: 'veh-1', status: 'CHECKED_OUT' }],
            },
            error: null,
          });
          const origUpdate = chain.update;
          chain.update = jest.fn((p: any) => {
            if (p.status === 'COMPLETED') orderLog.push('AGREEMENT_COMPLETED');
            return origUpdate(p);
          });
          return chain;
        }
        if (table === 'vehicles') {
          const chain = makeQueryChain({ data: null, error: null });
          const origUpdate = chain.update;
          chain.update = jest.fn((p: any) => {
            if (p.status === 'LOST') orderLog.push('VEHICLE_LOST');
            return origUpdate(p);
          });
          return chain;
        }
        if (table === 'customers') {
          return makeQueryChain({ data: null, error: null }, custCalls);
        }
        // Mỗi lệnh ghi còn lại khớp một dòng
        return makeQueryChain({ data: [{}], error: null });
      },
    });

    await service.resolve('inc-1', {
      resolution_type: 'VEHICLE_LOST',
      compensation_amount: 25000000,
    });

    expect(orderLog).toEqual(['AGREEMENT_COMPLETED', 'VEHICLE_LOST']);
    expect(custCalls.some((c) => c[0] === 'update' && c[1].is_restricted === true)).toBe(true);
    expect(debtCalls.find((c) => c[0] === 'insert')?.[1]).toEqual(
      expect.objectContaining({
        customer_id: 'cust-1',
        debt_type: 'DAMAGE_COMPENSATION',
        amount: 25000000,
      }),
    );
  });

  it('remove reports an error instead of silently skipping when the agreement status cannot be restored (BE1-13)', async () => {
    let incCall = 0;
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                status: 'OPEN',
                agreement: { items: [{ item_id: 'item-1', status: 'CHECKED_OUT' }] },
              },
              error: null,
            });
          }
          if (incCall === 2) {
            return makeQueryChain({ data: null, error: null }); // delete ok
          }
          return makeQueryChain({ data: [], error: null }); // no other open incidents
        }
        // Restoring the agreement to CHECKED_OUT fails
        return makeQueryChain({ data: null, error: { message: 'db write failed' } });
      },
    });

    await expect(service.remove('inc-1', undefined)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('remove deletes OPEN incident and reverts agreement to CHECKED_OUT', async () => {
    const agCalls: any[] = [];
    let incCall = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'incident_reports') {
          incCall++;
          if (incCall === 1) {
            return makeQueryChain({
              data: {
                incident_id: 'inc-1',
                agreement_id: 'ag-1',
                status: 'OPEN',
                agreement: { items: [{ item_id: 'item-1', status: 'CHECKED_OUT' }] },
              },
              error: null,
            });
          }
          if (incCall === 2) {
            return makeQueryChain({ data: null, error: null });
          }
          return makeQueryChain({ data: [], error: null });
        }
        if (table === 'rental_agreements') {
          return makeQueryChain({ data: null, error: null }, agCalls);
        }
        return makeQueryChain({ data: null, error: null });
      },
    });

    const res = await service.remove('inc-1');
    expect(res.success).toBe(true);
    expect(agCalls.some((c) => c[0] === 'update' && c[1].status === 'CHECKED_OUT')).toBe(true);
  });
  describe('branch isolation for STAFF/MANAGER', () => {
    const staffA = { role: 'STAFF', branch_id: 'bA', profile: { id: 'staff-a' } };
    const foreignIncident = {
      incident_id: 'inc-b',
      agreement_id: 'ag-b',
      item_id: 'item-b',
      vehicle_id: 'veh-b',
      status: 'OPEN',
      agreement: { pickup_branch_id: 'bB', return_branch_id: 'bB' },
      vehicle: { current_branch_id: 'bB' },
    };

    it('findAll auto-scopes to own branch and rejects another branchId', async () => {
      const rows = [
        {
          incident_id: 'inc-a',
          agreement: { pickup_branch_id: 'bA', return_branch_id: 'bA' },
          vehicle: { current_branch_id: 'bA' },
        },
        foreignIncident,
      ];
      mockSupabaseService.getClient.mockReturnValue({
        from: () => makeQueryChain({ data: rows, error: null }),
      });

      const own = await service.findAll({}, staffA);
      expect(own.map((r) => r.incident_id)).toEqual(['inc-a']);
      await expect(service.findAll({ branchId: 'bB' }, staffA)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('findOne / update / resolve / remove reject another branch incident before any write', async () => {
      const writes: any[] = [];
      mockSupabaseService.getClient.mockReturnValue({
        from: () => makeQueryChain({ data: foreignIncident, error: null }, writes),
      });

      await expect(service.findOne('inc-b', staffA)).rejects.toThrow(ForbiddenException);
      await expect(service.update('inc-b', { description: 'x' }, staffA)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        service.resolve(
          'inc-b',
          { resolution_type: 'SWAP_VEHICLE', new_vehicle_id: 'veh-new' } as any,
          staffA,
        ),
      ).rejects.toThrow(ForbiddenException);
      await expect(service.remove('inc-b', staffA)).rejects.toThrow(ForbiddenException);

      expect(mockRentalService.prepareSwapVehicle).not.toHaveBeenCalled();
      expect(writes.some((c) => ['update', 'delete', 'insert'].includes(c[0]))).toBe(false);
    });

    it('create rejects reporting on another branch agreement', async () => {
      const writes: any[] = [];
      mockSupabaseService.getClient.mockReturnValue({
        from: () =>
          makeQueryChain(
            {
              data: {
                agreement_id: 'ag-b',
                status: 'CHECKED_OUT',
                pickup_branch_id: 'bB',
                return_branch_id: 'bB',
                items: [{ item_id: 'item-b', vehicle_id: 'veh-b', status: 'CHECKED_OUT' }],
              },
              error: null,
            },
            writes,
          ),
      });

      await expect(
        service.create(
          { agreement_id: 'ag-b', description: 'x', fault_party: 'CUSTOMER' } as any,
          staffA,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(writes.some((c) => c[0] === 'insert')).toBe(false);
    });

    it('resolve SWAP_VEHICLE passes the caller to the swap checks so its branch check applies', async () => {
      const ownIncident = {
        ...foreignIncident,
        incident_id: 'inc-a',
        agreement_id: 'ag-a',
        agreement: { pickup_branch_id: 'bA', return_branch_id: 'bA' },
        vehicle: { current_branch_id: 'bA' },
      };
      let incCall = 0;
      mockSupabaseService.getClient.mockReturnValue({
        from: (table: string) => {
          if (table === 'incident_reports') {
            incCall++;
            return makeQueryChain({
              data:
                incCall === 1
                  ? ownIncident
                  : { incident_id: 'inc-a', status: 'RESOLVED', resolution_type: 'SWAP_VEHICLE' },
              error: null,
            });
          }
          return makeQueryChain({
            data: {
              agreement_id: 'ag-a',
              customer_id: 'cust-1',
              pickup_branch_id: 'bA',
              return_branch_id: 'bA',
              items: [{ item_id: 'item-b', vehicle_id: 'veh-b', status: 'CHECKED_OUT' }],
            },
            error: null,
          });
        },
      });

      await service.resolve(
        'inc-a',
        { resolution_type: 'SWAP_VEHICLE', new_vehicle_id: 'veh-new' } as any,
        staffA,
      );
      expect(mockRentalService.prepareSwapVehicle).toHaveBeenCalledWith(
        'ag-a',
        expect.objectContaining({ new_vehicle_id: 'veh-new' }),
        staffA,
        { keepAgreementStatus: true },
      );
    });
  });
});
