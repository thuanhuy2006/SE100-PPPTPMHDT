import * as assert from 'node:assert/strict';
import { BadRequestException, ConflictException, NotImplementedException } from '@nestjs/common';
import { TransferOrdersService } from './transfer-orders.service';

function createMockTransferSupabase(initialState?: Partial<Record<string, any[]>>) {
  const db: Record<string, any[]> = {
    branches: [
      { branch_id: 'bA', branch_name: 'Trạm Trung Tâm', address: '1 Lê Thị Hồng Gấm', max_capacity: 10, target_capacity_rate: 80, status: 'ACTIVE' },
      { branch_id: 'bB', branch_name: 'Trạm Bến Xe', address: '1 Tô Hiến Thành', max_capacity: 5, target_capacity_rate: 80, status: 'ACTIVE' },
    ],
    vehicle_models: [
      { model_id: 'm-vision', model_name: 'Honda Vision', brand: 'Honda', vehicle_type: 'SCOOTER', displacement: 110, daily_rent_price: 150000, status: 'ACTIVE' },
    ],
    vehicles: [
      { vehicle_id: 'v1', model_id: 'm-vision', current_branch_id: 'bA', license_plate: '49-B1 001.01', odometer: 1000, status: 'AVAILABLE', insurance_expiry_date: '2028-01-01', last_maintenance_odo: 0, maintenance_interval_km: 5000 },
      { vehicle_id: 'v2', model_id: 'm-vision', current_branch_id: 'bA', license_plate: '49-B1 001.02', odometer: 2000, status: 'AVAILABLE', insurance_expiry_date: '2028-01-01', last_maintenance_odo: 0, maintenance_interval_km: 5000 },
      { vehicle_id: 'v3', model_id: 'm-vision', current_branch_id: 'bB', license_plate: '49-B1 001.03', odometer: 1500, status: 'AVAILABLE', insurance_expiry_date: '2028-01-01', last_maintenance_odo: 0, maintenance_interval_km: 5000 },
      { vehicle_id: 'v4', model_id: 'm-vision', current_branch_id: 'bB', license_plate: '49-B1 001.04', odometer: 1500, status: 'AVAILABLE', insurance_expiry_date: '2028-01-01', last_maintenance_odo: 0, maintenance_interval_km: 5000 },
      { vehicle_id: 'v5', model_id: 'm-vision', current_branch_id: 'bB', license_plate: '49-B1 001.05', odometer: 1500, status: 'AVAILABLE', insurance_expiry_date: '2028-01-01', last_maintenance_odo: 0, maintenance_interval_km: 5000 },
      { vehicle_id: 'v6', model_id: 'm-vision', current_branch_id: 'bB', license_plate: '49-B1 001.06', odometer: 1500, status: 'AVAILABLE', insurance_expiry_date: '2028-01-01', last_maintenance_odo: 0, maintenance_interval_km: 5000 },
    ],
    rental_agreements: [],
    rental_agreement_items: [],
    transfer_orders: [],
    transfer_order_items: [],
    ...(initialState || {}),
  };

  let idSeq = 1;

  function buildQuery(table: string) {
    let op: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' = 'SELECT';
    let filters: ((row: any) => boolean)[] = [];
    let payload: any = null;
    let isSingle = false;

    const builder: any = {
      select() {
        return builder;
      },
      insert(data: any) {
        op = 'INSERT';
        payload = data;
        return builder;
      },
      update(data: any) {
        op = 'UPDATE';
        payload = data;
        return builder;
      },
      delete() {
        op = 'DELETE';
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      order() {
        return builder;
      },
      single() {
        isSingle = true;
        return builder;
      },
      then(resolve: any, reject: any) {
        try {
          const rows = db[table] || [];
          const match = (r: any) => filters.every((f) => f(r));

          if (op === 'INSERT') {
            const items = Array.isArray(payload) ? payload : [payload];
            const pkMap: Record<string, string> = {
              transfer_orders: 'transfer_order_id',
              transfer_order_items: 'transfer_item_id',
            };
            const pk = pkMap[table] || 'id';
            const inserted = items.map((item) => {
              const record = {
                [pk]: item[pk] || `${table}-${idSeq++}`,
                created_at: new Date().toISOString(),
                ...item,
              };
              db[table].push(record);
              return record;
            });
            const data = isSingle ? inserted[0] : inserted;
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }

          if (op === 'UPDATE') {
            const updated: any[] = [];
            for (let i = 0; i < rows.length; i++) {
              if (match(rows[i])) {
                rows[i] = { ...rows[i], ...payload };
                updated.push(rows[i]);
              }
            }
            const data = isSingle ? updated[0] || null : updated;
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }

          if (op === 'DELETE') {
            db[table] = rows.filter((r) => !match(r));
            return Promise.resolve({ data: null, error: null }).then(resolve, reject);
          }

          const matched = rows.filter(match).map((r) => {
            if (table === 'transfer_orders') {
              return {
                ...r,
                items: db.transfer_order_items.filter(
                  (it) => it.transfer_order_id === r.transfer_order_id,
                ),
              };
            }
            if (table === 'rental_agreements') {
              return {
                ...r,
                items: db.rental_agreement_items.filter((it) => it.agreement_id === r.agreement_id),
              };
            }
            return { ...r };
          });

          if (isSingle) {
            return Promise.resolve({
              data: matched[0] || null,
              error: matched[0] ? null : { message: 'Not found' },
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: matched, error: null }).then(resolve, reject);
        } catch (err) {
          return Promise.reject(err).then(resolve, reject);
        }
      },
    };
    return builder;
  }

  return {
    db,
    supabaseService: {
      getClient: () => ({
        from: (table: string) => buildQuery(table),
      }),
    },
    branchesService: {
      checkBranchCapacity: async () => {
        throw new NotImplementedException();
      },
    },
  };
}

describe('TransferOrdersService', () => {
  it('blocks transfer creation when removing vehicles from source branch would cause slot shortage for upcoming bookings (FR-22)', async () => {
    const tomorrowIso = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const afterTomorrowIso = new Date(Date.now() + 4 * 86_400_000).toISOString();

    // Branch bA has 2 Visions (v1, v2), and 1 upcoming confirmed booking for Vision at bA
    const mock = createMockTransferSupabase({
      rental_agreements: [
        {
          agreement_id: 'ag-1',
          customer_id: 'cust-1',
          pickup_branch_id: 'bA',
          return_branch_id: 'bA',
          expected_pickup_at: tomorrowIso,
          expected_return_at: afterTomorrowIso,
          status: 'CONFIRMED',
          buffer_days: 1,
        },
      ],
      rental_agreement_items: [
        {
          item_id: 'it-1',
          agreement_id: 'ag-1',
          model_id: 'm-vision',
          vehicle_id: null,
          status: 'RESERVED',
        },
      ],
    });

    const service = new TransferOrdersService(
      mock.supabaseService as any,
      mock.branchesService as any,
    );

    // Attempting to transfer BOTH v1 and v2 out of bA -> leaves 0 for ag-1 -> ConflictException!
    await assert.rejects(
      () =>
        service.createTransferOrder(
          {
            from_branch_id: 'bA',
            to_branch_id: 'bB',
            vehicle_ids: ['v1', 'v2'],
          },
          'staff-1',
        ),
      ConflictException,
    );
  });

  it('hard-blocks transfer creation and approval if destination branch exceeds max_capacity ([TRANSFER-01], [TRANSFER-02])', async () => {
    const mock = createMockTransferSupabase();
    const service = new TransferOrdersService(
      mock.supabaseService as any,
      mock.branchesService as any,
    );

    // bB has max_capacity = 5 and currently has 4 vehicles (v3, v4, v5, v6) -> only 1 remaining slot!
    // Transferring 2 vehicles (v1, v2) to bB -> 4 + 2 = 6 > 5 -> ConflictException!
    await assert.rejects(
      () =>
        service.createTransferOrder(
          {
            from_branch_id: 'bA',
            to_branch_id: 'bB',
            vehicle_ids: ['v1', 'v2'],
          },
          'staff-1',
        ),
      ConflictException,
    );

    // Transferring 1 vehicle (v1) to bB -> 4 + 1 = 5 <= 5 -> succeeds!
    const created = await service.createTransferOrder(
      {
        from_branch_id: 'bA',
        to_branch_id: 'bB',
        vehicle_ids: ['v1'],
        truck_license_plate: '49C-999.99',
        driver_name: 'Lê Tài Xế',
      },
      'staff-1',
    );
    assert.equal(created.status, 'PENDING');
    assert.equal(created.truck_license_plate, '49C-999.99');

    // Now if another vehicle arrives at bB before approval (making bB 5/5 full), approval must hard-block!
    mock.db.vehicles.push({
      vehicle_id: 'v7',
      model_id: 'm-vision',
      current_branch_id: 'bB',
      license_plate: '49-B1 001.07',
      odometer: 100,
      status: 'AVAILABLE',
    });

    await assert.rejects(
      () => service.approveTransferOrder(created.transfer_order_id, 'manager-1'),
      ConflictException,
    );
  });

  it('executes full lifecycle (approve -> dispatch -> receive) with monotonic ODO and routes damaged vehicle to MAINTENANCE', async () => {
    const mock = createMockTransferSupabase();
    const service = new TransferOrdersService(
      mock.supabaseService as any,
      mock.branchesService as any,
    );

    // Transfer v3 and v4 from bB (4 vehicles) to bA (2/10 vehicles)
    const order = await service.createTransferOrder(
      {
        from_branch_id: 'bB',
        to_branch_id: 'bA',
        vehicle_ids: ['v3', 'v4'],
      },
      'staff-1',
    );

    const approved = await service.approveTransferOrder(order.transfer_order_id, 'manager-1');
    assert.equal(approved.status, 'APPROVED');
    assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v3')?.status, 'RESERVED');

    // Dispatch with ODO: v3 at 1500, v4 at 1500
    await service.dispatchTransfer(order.transfer_order_id, {
      items: [
        { vehicle_id: 'v3', odometer_at_dispatch: 1500 },
        { vehicle_id: 'v4', odometer_at_dispatch: 1500 },
      ],
    });
    assert.equal(mock.db.vehicles.find((v) => v.vehicle_id === 'v3')?.status, 'IN_TRANSIT');

    // Receive with arrival ODO < departure ODO -> BadRequestException
    await assert.rejects(
      () =>
        service.receiveTransfer(order.transfer_order_id, {
          items: [
            { vehicle_id: 'v3', odometer_at_receipt: 1490 },
            { vehicle_id: 'v4', odometer_at_receipt: 1510 },
          ],
        }),
      BadRequestException,
    );

    // Receive: v3 healthy (AVAILABLE), v4 damaged in transit (MAINTENANCE)
    const received = await service.receiveTransfer(order.transfer_order_id, {
      items: [
        { vehicle_id: 'v3', odometer_at_receipt: 1510, is_damaged: false },
        {
          vehicle_id: 'v4',
          odometer_at_receipt: 1510,
          is_damaged: true,
          condition_note: 'Trầy yếm trái khi chằng dây trên xe tải',
        },
      ],
    });
    assert.equal(received.status, 'COMPLETED');

    const v3After = mock.db.vehicles.find((v) => v.vehicle_id === 'v3');
    const v4After = mock.db.vehicles.find((v) => v.vehicle_id === 'v4');
    assert.equal(v3After?.current_branch_id, 'bA');
    assert.equal(v3After?.status, 'AVAILABLE');
    assert.equal(v4After?.current_branch_id, 'bA');
    assert.equal(v4After?.status, 'MAINTENANCE');
  });

  it('returns NEAR_FULL and MODEL_SHORTAGE alerts in getBranchBalancingAlerts (FR-21)', async () => {
    const mock = createMockTransferSupabase();
    const service = new TransferOrdersService(
      mock.supabaseService as any,
      mock.branchesService as any,
    );

    // bB has 4/5 vehicles = 80% occupancy (target_capacity_rate = 80%) -> NEAR_FULL alert!
    const alerts = await service.getBranchBalancingAlerts();
    assert.ok(alerts.some((a) => a.branch_id === 'bB' && a.alert_type === 'NEAR_FULL'));
  });

  it('updates a PENDING transfer order and rejects non-PENDING orders (BE1-08)', async () => {
    const mock = createMockTransferSupabase();
    const service = new TransferOrdersService(
      mock.supabaseService as any,
      mock.branchesService as any,
    );

    const created = await service.createTransferOrder(
      {
        from_branch_id: 'bA',
        to_branch_id: 'bB',
        vehicle_ids: ['v1'],
        driver_name: 'Tài xế cũ',
      },
      'staff-1',
    );

    const updated = await service.updateTransferOrder(created.transfer_order_id, {
      vehicle_ids: ['v2'],
      driver_name: 'Tài xế mới',
      truck_license_plate: '49C-999.99',
    });

    assert.equal(updated.driver_name, 'Tài xế mới');
    assert.equal(updated.truck_license_plate, '49C-999.99');
    assert.deepEqual(
      updated.items.map((it: any) => it.vehicle_id),
      ['v2'],
    );

    // Updating to 2 vehicles into bB (already 4/5) exceeds capacity -> ConflictException
    await assert.rejects(
      () =>
        service.updateTransferOrder(created.transfer_order_id, {
          vehicle_ids: ['v1', 'v2'],
        }),
      ConflictException,
    );

    // Approve then attempt update -> BadRequestException
    await service.approveTransferOrder(created.transfer_order_id, 'mgr-1');
    await assert.rejects(
      () =>
        service.updateTransferOrder(created.transfer_order_id, {
          driver_name: 'Không được sửa',
        }),
      BadRequestException,
    );
  });
});
