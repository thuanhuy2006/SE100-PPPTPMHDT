import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  VehicleGpsService,
  calculateHaversineDistanceKm,
} from './vehicle-gps.service';
import { SupabaseService } from '../../core/supabase/supabase.service';

function makeQueryChain(result: any, calls: any[] = []) {
  const chain: any = {};
  ['select', 'insert', 'update', 'upsert', 'eq', 'neq', 'lte', 'in', 'order'].forEach((m) => {
    chain[m] = jest.fn((...args: any[]) => {
      calls.push([m, ...args]);
      return chain;
    });
  });
  chain.single = jest.fn(() => Promise.resolve(result));
  chain.then = (ok: any, fail: any) => Promise.resolve(result).then(ok, fail);
  return chain;
}

describe('VehicleGpsService (BE1-07)', () => {
  let service: VehicleGpsService;
  let mockSupabaseService: { getClient: jest.Mock };

  beforeEach(async () => {
    mockSupabaseService = { getClient: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VehicleGpsService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              if (key === 'GPS_GEOFENCE_CENTER_LAT') return '11.922';
              if (key === 'GPS_GEOFENCE_CENTER_LNG') return '108.455';
              if (key === 'GPS_GEOFENCE_RADIUS_KM') return '18';
              if (key === 'GPS_SIGNAL_LOST_TIMEOUT_MINUTES') return '30';
              return undefined;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<VehicleGpsService>(VehicleGpsService);
  });

  it('calculateHaversineDistanceKm accurately computes distances around Da Lat', () => {
    const insideKm = calculateHaversineDistanceKm(11.922, 108.455, 11.9404, 108.4583);
    const outsideKm = calculateHaversineDistanceKm(11.922, 108.455, 11.734, 108.374); // Duc Trong

    expect(insideKm).toBeLessThan(3);
    expect(outsideKm).toBeGreaterThan(18);
  });

  it('recordPing marks ONLINE when coordinates are within 18 km radius and exposes battery_percent', async () => {
    const gpsCalls: any[] = [];
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'vehicles') {
          return makeQueryChain({ data: { vehicle_id: 'v-1' }, error: null });
        }
        return makeQueryChain(
          {
            data: {
              vehicle_id: 'v-1',
              lat: 11.9404,
              lng: 108.4583,
              speed_kmh: 25,
              battery_pct: 82,
              gps_status: 'ONLINE',
              last_ping_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            error: null,
          },
          gpsCalls,
        );
      },
    });

    const result = await service.recordPing('v-1', {
      lat: 11.9404,
      lng: 108.4583,
      speed_kmh: 25,
      battery_pct: 82,
      location_label: 'Chợ Đà Lạt',
    });

    expect(result.gps_status).toBe('ONLINE');
    expect(result.battery_pct).toBe(82);
    expect(result.battery_percent).toBe(82);
    expect(result.distance_from_center_km).toBeLessThan(18);
    expect(gpsCalls.some((c) => c[0] === 'upsert' && c[1].gps_status === 'ONLINE')).toBe(true);
  });

  it('recordPing marks OUT_OF_ZONE when coordinates exceed 18 km radius', async () => {
    const gpsCalls: any[] = [];
    mockSupabaseService.getClient.mockReturnValue({
      from: (table: string) => {
        if (table === 'vehicles') {
          return makeQueryChain({ data: { vehicle_id: 'v-2' }, error: null });
        }
        return makeQueryChain(
          {
            data: {
              vehicle_id: 'v-2',
              lat: 11.734,
              lng: 108.374,
              speed_kmh: 58,
              battery_pct: 60,
              gps_status: 'OUT_OF_ZONE',
              last_ping_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            error: null,
          },
          gpsCalls,
        );
      },
    });

    const result = await service.recordPing('v-2', {
      lat: 11.734,
      lng: 108.374,
      speed_kmh: 58,
      battery_pct: 60,
    });

    expect(result.gps_status).toBe('OUT_OF_ZONE');
    expect(result.distance_from_center_km).toBeGreaterThan(18);
    expect(gpsCalls.some((c) => c[0] === 'upsert' && c[1].gps_status === 'OUT_OF_ZONE')).toBe(true);
  });

  it('recordPing throws NotFoundException if vehicle does not exist', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: () => makeQueryChain({ data: null, error: { message: 'Not found' } }),
    });

    await expect(service.recordPing('v-missing', { lat: 11.922, lng: 108.455 })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('findAll filters by branchId and normalizes battery_percent', async () => {
    mockSupabaseService.getClient.mockReturnValue({
      from: () =>
        makeQueryChain({
          data: [
            {
              vehicle_id: 'v-1',
              lat: 11.94,
              lng: 108.45,
              speed_kmh: 0,
              battery_pct: 90,
              gps_status: 'ONLINE',
              vehicle: { current_branch_id: 'b-1' },
            },
            {
              vehicle_id: 'v-2',
              lat: 11.95,
              lng: 108.46,
              speed_kmh: 12,
              battery_pct: 40,
              gps_status: 'ONLINE',
              vehicle: { current_branch_id: 'b-2' },
            },
          ],
          error: null,
        }),
    });

    const list = await service.findAll({ branchId: 'b-1' });
    expect(list).toHaveLength(1);
    expect(list[0].vehicle_id).toBe('v-1');
    expect(list[0].battery_percent).toBe(90);
  });

  it('evaluateSignalLostVehicles marks stale ONLINE/OUT_OF_ZONE vehicles as SIGNAL_LOST', async () => {
    const calls: any[] = [];
    let queryCount = 0;
    mockSupabaseService.getClient.mockReturnValue({
      from: () => {
        queryCount++;
        if (queryCount === 1) {
          return makeQueryChain(
            {
              data: [
                { vehicle_id: 'v-stale-1', gps_status: 'ONLINE' },
                { vehicle_id: 'v-stale-2', gps_status: 'OUT_OF_ZONE' },
              ],
              error: null,
            },
            calls,
          );
        }
        return makeQueryChain({ error: null }, calls);
      },
    });

    const marked = await service.evaluateSignalLostVehicles(30);
    expect(marked).toEqual(['v-stale-1', 'v-stale-2']);
    expect(
      calls.some((c) => c[0] === 'update' && c[1].gps_status === 'SIGNAL_LOST' && c[1].speed_kmh === 0),
    ).toBe(true);
  });
  it('scopes GPS reads and writes to the STAFF/MANAGER branch (branch isolation)', async () => {
    const staffA = { role: 'STAFF', branch_id: 'bA', profile: { id: 'staff-a' } };
    const rows = [
      { vehicle_id: 'veh-a', lat: 11.92, lng: 108.45, vehicle: { current_branch_id: 'bA' } },
      { vehicle_id: 'veh-b', lat: 11.93, lng: 108.46, vehicle: { current_branch_id: 'bB' } },
    ];

    // List auto-scopes to own branch; asking for another branch -> 403
    mockSupabaseService.getClient.mockReturnValue({
      from: () => makeQueryChain({ data: rows, error: null }),
    });
    const list = await service.findAll({}, staffA);
    expect(list.map((g) => g.vehicle_id)).toEqual(['veh-a']);
    await expect(service.findAll({ branchId: 'bB' }, staffA)).rejects.toThrow(ForbiddenException);

    // Single read / status update of another branch's vehicle -> 403
    mockSupabaseService.getClient.mockReturnValue({
      from: () => makeQueryChain({ data: rows[1], error: null }),
    });
    await expect(service.findOne('veh-b', staffA)).rejects.toThrow(ForbiddenException);
    await expect(
      service.updateStatus('veh-b', { gps_status: 'ONLINE' } as any, staffA),
    ).rejects.toThrow(ForbiddenException);

    // Ping for another branch's vehicle -> 403 before any upsert
    const calls: any[] = [];
    mockSupabaseService.getClient.mockReturnValue({
      from: () =>
        makeQueryChain({ data: { vehicle_id: 'veh-b', current_branch_id: 'bB' }, error: null }, calls),
    });
    await expect(
      service.recordPing('veh-b', { lat: 11.92, lng: 108.45 } as any, staffA),
    ).rejects.toThrow(ForbiddenException);
    expect(calls.some((c) => c[0] === 'upsert')).toBe(false);

    // ADMIN sees every branch
    mockSupabaseService.getClient.mockReturnValue({
      from: () => makeQueryChain({ data: rows, error: null }),
    });
    const all = await service.findAll({}, { role: 'ADMIN', profile: { id: 'admin-1' } });
    expect(all).toHaveLength(2);
  });
});
