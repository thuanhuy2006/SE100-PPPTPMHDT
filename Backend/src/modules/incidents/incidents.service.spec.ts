import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { IncidentsService } from './incidents.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { RentalAgreementsService } from '../rental-agreements/rental-agreements.service';
import { DebtsService } from '../debts/debts.service';

function makeQueryChain(result: any, calls: any[] = []) {
  const chain: any = {};
  ['select', 'insert', 'update', 'delete', 'eq', 'neq', 'in', 'order'].forEach((m) => {
    chain[m] = jest.fn((...args: any[]) => {
      calls.push([m, ...args]);
      return chain;
    });
  });
  chain.single = jest.fn(() => Promise.resolve(result));
  chain.then = (ok: any, fail: any) => Promise.resolve(result).then(ok, fail);
  return chain;
}

describe('IncidentsService (BE1-06)', () => {
  let service: IncidentsService;
  let mockSupabaseService: { getClient: jest.Mock };
  let mockRentalService: { swapVehicle: jest.Mock };
  let mockDebtsService: { create: jest.Mock };

  beforeEach(async () => {
    mockSupabaseService = { getClient: jest.fn() };
    mockRentalService = {
      swapVehicle: jest.fn().mockResolvedValue({ success: true }),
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
                  items: [{ item_id: 'item-1', vehicle_id: 'veh-1' }],
                },
                error: null,
              },
              agCalls,
            );
          }
          return makeQueryChain({ data: null, error: null }, agCalls);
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
                items: [{ item_id: 'item-1', vehicle_id: 'veh-1' }],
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

  it('resolve SWAP_VEHICLE delegates to RentalAgreementsService.swapVehicle', async () => {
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
            items: [{ item_id: 'item-1', vehicle_id: 'veh-old' }],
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
    expect(mockRentalService.swapVehicle).toHaveBeenCalledWith('ag-1', {
      item_id: 'item-1',
      new_vehicle_id: 'veh-new',
      reason: 'Hỏng bugi',
      mark_old_vehicle_maintenance: true,
    });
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
        return makeQueryChain({ data: null, error: null });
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
      paymentCalls.some((c) => c[0] === 'insert' && c[1].transaction_type === 'REFUND' && c[1].amount === 600000),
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
        return makeQueryChain({ data: null, error: null });
      },
    });

    await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP' });

    expect(
      paymentCalls.some((c) => c[0] === 'insert' && c[1].transaction_type === 'REFUND' && c[1].amount === 200000),
    ).toBe(true);
  });

  it('resolve TERMINATE_TRIP for CUSTOMER fault creates damage debt', async () => {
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
        return makeQueryChain({ data: null, error: null });
      },
    });

    await service.resolve('inc-1', { resolution_type: 'TERMINATE_TRIP' });

    expect(mockDebtsService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer_id: 'cust-1',
        agreement_id: 'ag-1',
        debt_type: 'DAMAGE_COMPENSATION',
        amount: 850000,
      }),
    );
  });

  it('resolve VEHICLE_LOST marks vehicle LOST, restricts customer, and creates debt', async () => {
    const orderLog: string[] = [];
    const custCalls: any[] = [];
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
              items: [{ item_id: 'item-1', vehicle_id: 'veh-1' }],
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
        return makeQueryChain({ data: null, error: null });
      },
    });

    await service.resolve('inc-1', {
      resolution_type: 'VEHICLE_LOST',
      compensation_amount: 25000000,
    });

    expect(orderLog).toEqual(['AGREEMENT_COMPLETED', 'VEHICLE_LOST']);
    expect(custCalls.some((c) => c[0] === 'update' && c[1].is_restricted === true)).toBe(true);
    expect(mockDebtsService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer_id: 'cust-1',
        debt_type: 'DAMAGE_COMPENSATION',
        amount: 25000000,
      }),
    );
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
              data: { incident_id: 'inc-1', agreement_id: 'ag-1', status: 'OPEN' },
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
});
