import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { MaintenanceRecordsService } from './maintenance-records.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

function makeQueryChain(result: any, calls: any[] = []) {
  const chain: any = {};
  ['select', 'insert', 'update', 'delete', 'eq', 'gte', 'lte', 'order'].forEach((m) => {
    chain[m] = jest.fn((...args: any[]) => {
      calls.push([m, ...args]);
      return chain;
    });
  });
  chain.single = jest.fn(() => Promise.resolve(result));
  chain.then = (ok: any, fail: any) => Promise.resolve(result).then(ok, fail);
  return chain;
}

describe('MaintenanceRecordsService (BE3-05)', () => {
  let service: MaintenanceRecordsService;
  let mockSupabaseService: { getClient: jest.Mock };

  beforeEach(async () => {
    mockSupabaseService = { getClient: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MaintenanceRecordsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
      ],
    }).compile();

    service = module.get<MaintenanceRecordsService>(MaintenanceRecordsService);
  });

  it('findAll applies vehicleId, branchId, status, startDate, and inclusive endDate filters', async () => {
    const calls: any[] = [];
    mockSupabaseService.getClient.mockReturnValue({
      from: () => makeQueryChain({ data: [{ record_id: 'mnt-1' }], error: null }, calls),
    });

    const result = await service.findAll({
      vehicleId: 'veh-1',
      branchId: 'br-1',
      status: 'IN_PROGRESS',
      startDate: '2026-12-01',
      endDate: '2026-12-11',
    });

    expect(result).toHaveLength(1);
    expect(calls).toContainEqual(['eq', 'vehicle_id', 'veh-1']);
    expect(calls).toContainEqual(['eq', 'branch_id', 'br-1']);
    expect(calls).toContainEqual(['eq', 'status', 'IN_PROGRESS']);
    expect(calls).toContainEqual(['gte', 'started_at', '2026-12-01']);
    expect(calls).toContainEqual(['lte', 'started_at', '2026-12-11T23:59:59.999Z']);
  });

  it('findOne throws NotFoundException when record does not exist', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: () => makeQueryChain({ data: null, error: { message: 'Not found' } }),
    });

    await expect(service.findOne('mnt-missing')).rejects.toThrow(NotFoundException);
  });

  it('create creates IN_PROGRESS record with 2000km next_maintenance_odo and locks vehicle to MAINTENANCE', async () => {
    const mntCalls: any[] = [];
    const vehCalls: any[] = [];
    let mntQueryCount = 0;
    let vehQueryCount = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'vehicles') {
          vehQueryCount++;
          if (vehQueryCount === 1) {
            return makeQueryChain(
              {
                data: {
                  vehicle_id: 'veh-1',
                  current_branch_id: 'br-1',
                  odometer: 12000,
                  maintenance_interval_km: 2000,
                  status: 'AVAILABLE',
                },
                error: null,
              },
              vehCalls,
            );
          }
          return makeQueryChain({ data: null, error: null }, vehCalls);
        }
        mntQueryCount++;
        if (mntQueryCount === 1) {
          return makeQueryChain({ data: [], error: null }, mntCalls);
        }
        return makeQueryChain(
          {
            data: {
              record_id: 'mnt-new',
              vehicle_id: 'veh-1',
              branch_id: 'br-1',
              garage_name: 'Gara Thanh Tùng',
              work_summary: 'Thay nhớt & má phanh',
              cost: 350000,
              odo_at_maintenance: 12000,
              next_maintenance_odo: 14000,
              status: 'IN_PROGRESS',
            },
            error: null,
          },
          mntCalls,
        );
      },
    });

    const created = await service.create(
      {
        vehicle_id: 'veh-1',
        garage_name: 'Gara Thanh Tùng',
        work_summary: 'Thay nhớt & má phanh',
        cost: 350000,
      },
      { profile: { id: 'staff-1' } },
    );

    expect(created.record_id).toBe('mnt-new');
    expect(created.next_maintenance_odo).toBe(14000);
    expect(
      mntCalls.some(
        (c) =>
          c[0] === 'insert' &&
          c[1].branch_id === 'br-1' &&
          c[1].odo_at_maintenance === 12000 &&
          c[1].next_maintenance_odo === 14000 &&
          c[1].created_by === 'staff-1' &&
          c[1].status === 'IN_PROGRESS',
      ),
    ).toBe(true);
    expect(vehCalls.some((c) => c[0] === 'update' && c[1].status === 'MAINTENANCE')).toBe(true);
  });

  it('create rejects vehicle currently RENTED with ConflictException', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: () =>
        makeQueryChain({
          data: {
            vehicle_id: 'veh-1',
            current_branch_id: 'br-1',
            odometer: 5000,
            maintenance_interval_km: 2000,
            status: 'RENTED',
          },
          error: null,
        }),
    });

    await expect(
      service.create({
        vehicle_id: 'veh-1',
        garage_name: 'Gara A',
        work_summary: 'Thay dầu',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('create rejects when vehicle already has an IN_PROGRESS maintenance record', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'vehicles') {
          return makeQueryChain({
            data: {
              vehicle_id: 'veh-1',
              current_branch_id: 'br-1',
              odometer: 5000,
              maintenance_interval_km: 2000,
              status: 'MAINTENANCE',
            },
            error: null,
          });
        }
        return makeQueryChain({ data: [{ record_id: 'mnt-active' }], error: null });
      },
    });

    await expect(
      service.create({
        vehicle_id: 'veh-1',
        garage_name: 'Gara A',
        work_summary: 'Sửa phanh',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('update modifies IN_PROGRESS record and rejects COMPLETED record', async () => {
    let callIdx = 0;
    mockSupabaseService.getClient.mockReturnValue({
      from: () => {
        callIdx++;
        if (callIdx === 1) {
          return makeQueryChain({
            data: { record_id: 'mnt-1', status: 'IN_PROGRESS', cost: 200000 },
            error: null,
          });
        }
        return makeQueryChain({
          data: {
            record_id: 'mnt-1',
            garage_name: 'Gara Mới',
            work_summary: 'Thay lọc gió',
            cost: 420000,
            status: 'IN_PROGRESS',
          },
          error: null,
        });
      },
    });

    const updated = await service.update('mnt-1', {
      garage_name: 'Gara Mới',
      work_summary: 'Thay lọc gió',
      cost: 420000,
    });
    expect(updated.cost).toBe(420000);

    mockSupabaseService.getClient.mockReturnValue({
      from: () =>
        makeQueryChain({
          data: { record_id: 'mnt-done', status: 'COMPLETED' },
          error: null,
        }),
    });

    await expect(service.update('mnt-done', { cost: 100000 })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('complete updates actual cost, sets COMPLETED, updates last_maintenance_odo and restores vehicle to AVAILABLE', async () => {
    const mntCalls: any[] = [];
    const vehCalls: any[] = [];
    let mntCall = 0;
    let vehCall = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'maintenance_records') {
          mntCall++;
          if (mntCall === 1) {
            return makeQueryChain(
              {
                data: {
                  record_id: 'mnt-1',
                  vehicle_id: 'veh-1',
                  work_summary: 'Thay nhớt định kỳ',
                  cost: 200000,
                  status: 'IN_PROGRESS',
                },
                error: null,
              },
              mntCalls,
            );
          }
          return makeQueryChain(
            {
              data: {
                record_id: 'mnt-1',
                vehicle_id: 'veh-1',
                cost: 480000,
                odo_at_maintenance: 14500,
                next_maintenance_odo: 16500,
                status: 'COMPLETED',
                completed_at: '2026-12-11T15:00:00.000Z',
              },
              error: null,
            },
            mntCalls,
          );
        }
        vehCall++;
        if (vehCall === 1) {
          return makeQueryChain(
            {
              data: {
                vehicle_id: 'veh-1',
                odometer: 14500,
                maintenance_interval_km: 2000,
                status: 'MAINTENANCE',
              },
              error: null,
            },
            vehCalls,
          );
        }
        return makeQueryChain({ data: null, error: null }, vehCalls);
      },
    });

    const completed = await service.complete('mnt-1', {
      cost: 480000,
      completed_at: '2026-12-11T15:00:00.000Z',
    });

    expect(completed.status).toBe('COMPLETED');
    expect(completed.cost).toBe(480000);
    expect(
      mntCalls.some(
        (c) =>
          c[0] === 'update' &&
          c[1].status === 'COMPLETED' &&
          c[1].cost === 480000 &&
          c[1].odo_at_maintenance === 14500 &&
          c[1].next_maintenance_odo === 16500,
      ),
    ).toBe(true);
    expect(
      vehCalls.some(
        (c) =>
          c[0] === 'update' &&
          c[1].status === 'AVAILABLE' &&
          c[1].last_maintenance_odo === 14500 &&
          c[1].odometer === 14500,
      ),
    ).toBe(true);
  });

  it('complete rejects odo_at_maintenance lower than current vehicle odometer', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'maintenance_records') {
          return makeQueryChain({
            data: { record_id: 'mnt-1', vehicle_id: 'veh-1', status: 'IN_PROGRESS', cost: 100000 },
            error: null,
          });
        }
        return makeQueryChain({
          data: { vehicle_id: 'veh-1', odometer: 14500, maintenance_interval_km: 2000 },
          error: null,
        });
      },
    });

    await expect(service.complete('mnt-1', { odo_at_maintenance: 14000 })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('cancel sets IN_PROGRESS record to CANCELLED and restores vehicle to AVAILABLE', async () => {
    const vehCalls: any[] = [];
    let mntCall = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'maintenance_records') {
          mntCall++;
          if (mntCall === 1) {
            return makeQueryChain({
              data: { record_id: 'mnt-1', vehicle_id: 'veh-1', status: 'IN_PROGRESS' },
              error: null,
            });
          }
          return makeQueryChain({
            data: { record_id: 'mnt-1', vehicle_id: 'veh-1', status: 'CANCELLED' },
            error: null,
          });
        }
        return makeQueryChain({ data: null, error: null }, vehCalls);
      },
    });

    const cancelled = await service.cancel('mnt-1');
    expect(cancelled.status).toBe('CANCELLED');
    expect(vehCalls.some((c) => c[0] === 'update' && c[1].status === 'AVAILABLE')).toBe(true);
  });

  it('cancel rejects COMPLETED maintenance record', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: () =>
        makeQueryChain({
          data: { record_id: 'mnt-1', vehicle_id: 'veh-1', status: 'COMPLETED' },
          error: null,
        }),
    });

    await expect(service.cancel('mnt-1')).rejects.toThrow(BadRequestException);
  });

  it('complete rolls back maintenance record to IN_PROGRESS when vehicle status update fails', async () => {
    const mntCalls: any[] = [];
    let mntCall = 0;
    let vehCall = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'maintenance_records') {
          mntCall++;
          if (mntCall === 1) {
            return makeQueryChain(
              {
                data: {
                  record_id: 'mnt-1',
                  vehicle_id: 'veh-1',
                  work_summary: 'Thay nhớt',
                  cost: 200000,
                  odo_at_maintenance: 12000,
                  next_maintenance_odo: 14000,
                  status: 'IN_PROGRESS',
                },
                error: null,
              },
              mntCalls,
            );
          }
          if (mntCall === 2) {
            return makeQueryChain(
              { data: { record_id: 'mnt-1', status: 'COMPLETED' }, error: null },
              mntCalls,
            );
          }
          // 3rd call: rollback update
          return makeQueryChain({ data: null, error: null }, mntCalls);
        }
        vehCall++;
        if (vehCall === 1) {
          return makeQueryChain({
            data: { vehicle_id: 'veh-1', odometer: 12000, maintenance_interval_km: 2000, status: 'MAINTENANCE' },
            error: null,
          });
        }
        return makeQueryChain({ data: null, error: { message: 'vehicle lock timeout' } });
      },
    });

    await expect(service.complete('mnt-1', { cost: 350000 })).rejects.toThrow(BadRequestException);
    expect(
      mntCalls.some(
        (c) =>
          c[0] === 'update' &&
          c[1].status === 'IN_PROGRESS' &&
          c[1].cost === 200000 &&
          c[1].completed_at === null,
      ),
    ).toBe(true);
  });

  it('cancel checks vehicle update error and rolls back maintenance record to IN_PROGRESS', async () => {
    const mntCalls: any[] = [];
    let mntCall = 0;

    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'maintenance_records') {
          mntCall++;
          if (mntCall === 1) {
            return makeQueryChain(
              { data: { record_id: 'mnt-1', vehicle_id: 'veh-1', status: 'IN_PROGRESS' }, error: null },
              mntCalls,
            );
          }
          if (mntCall === 2) {
            return makeQueryChain(
              { data: { record_id: 'mnt-1', vehicle_id: 'veh-1', status: 'CANCELLED' }, error: null },
              mntCalls,
            );
          }
          return makeQueryChain({ data: null, error: null }, mntCalls);
        }
        return makeQueryChain({ data: null, error: { message: 'vehicle update failed' } });
      },
    });

    await expect(service.cancel('mnt-1')).rejects.toThrow(BadRequestException);
    expect(mntCalls.some((c) => c[0] === 'update' && c[1].status === 'IN_PROGRESS')).toBe(true);
  });
});
