/**
 * ============================================================================
 * CLIENT DEMO STORE (STATEFUL IN-BROWSER MOCK DATABASE)
 * ============================================================================
 * Chi bat khi NEXT_PUBLIC_DEMO_MODE === 'true' (mac dinh goi Backend that) de Client
 * chay duoc khi Backend chua khoi dong. Du lieu khoi tao tu Frontend/mock-data.ts (dung
 * chung voi Admin) va luu trong localStorage de giu trang thai giua cac trang.
 * ============================================================================
 */
import type {
  Branch,
  Customer,
  ReceivableDebt,
  RentalAgreement,
  Vehicle,
  VehicleModel,
} from '@shared/types';
import {
  MOCK_BRANCHES,
  MOCK_CUSTOMERS,
  MOCK_DEBTS,
  MOCK_RENTAL_AGREEMENTS,
  MOCK_VEHICLES,
  MOCK_VEHICLE_MODELS,
} from '../../../mock-data';

export const IS_DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
const STORAGE_KEY = 'motorental_client_demo_db_v2';

export interface ClientDemoDb {
  branches: Branch[];
  vehicleModels: VehicleModel[];
  vehicles: Vehicle[];
  customers: Customer[];
  agreements: RentalAgreement[];
  debts: ReceivableDebt[];
}

function createInitialDb(): ClientDemoDb {
  return JSON.parse(
    JSON.stringify({
      branches: MOCK_BRANCHES,
      vehicleModels: MOCK_VEHICLE_MODELS,
      vehicles: MOCK_VEHICLES,
      customers: MOCK_CUSTOMERS,
      agreements: MOCK_RENTAL_AGREEMENTS,
      debts: MOCK_DEBTS,
    }),
  );
}

/**
 * [CRON-01] Tu dong huy cac don PENDING_DEPOSIT da qua han giu cho 15 phut.
 */
function expireOverduePendingAgreements(db: ClientDemoDb): boolean {
  const now = Date.now();
  let changed = false;
  for (const ag of db.agreements) {
    if (
      ag.status === 'PENDING_DEPOSIT' &&
      ag.booking_expires_at &&
      new Date(ag.booking_expires_at).getTime() <= now
    ) {
      ag.status = 'CANCELLED';
      ag.cancel_reason = 'PAYMENT_FAILED';
      ag.booking_expires_at = null;
      for (const item of ag.items || []) {
        item.status = 'CANCELLED';
      }
      changed = true;
    }
  }
  return changed;
}

export function loadDemoDb(): ClientDemoDb {
  if (typeof window === 'undefined') return createInitialDb();
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<ClientDemoDb>;
      const db: ClientDemoDb = {
        branches: parsed.branches ?? JSON.parse(JSON.stringify(MOCK_BRANCHES)),
        vehicleModels: parsed.vehicleModels ?? JSON.parse(JSON.stringify(MOCK_VEHICLE_MODELS)),
        vehicles: parsed.vehicles ?? JSON.parse(JSON.stringify(MOCK_VEHICLES)),
        customers: parsed.customers ?? JSON.parse(JSON.stringify(MOCK_CUSTOMERS)),
        agreements: parsed.agreements ?? JSON.parse(JSON.stringify(MOCK_RENTAL_AGREEMENTS)),
        debts: parsed.debts ?? JSON.parse(JSON.stringify(MOCK_DEBTS)),
      };
      if (expireOverduePendingAgreements(db) || !parsed.debts) {
        saveDemoDb(db);
      }
      return db;
    } catch {
      /* du lieu hong -> khoi tao lai */
    }
  }
  const initial = createInitialDb();
  saveDemoDb(initial);
  return initial;
}

export function saveDemoDb(db: ClientDemoDb): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export function makeDemoId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function hydrateAgreement(db: ClientDemoDb, ag: RentalAgreement): RentalAgreement {
  return {
    ...ag,
    customer: db.customers.find((c) => c.customer_id === ag.customer_id),
    pickup_branch: db.branches.find((b) => b.branch_id === ag.pickup_branch_id),
    return_branch: db.branches.find((b) => b.branch_id === ag.return_branch_id),
    items: (ag.items || []).map((item) => ({
      ...item,
      model: db.vehicleModels.find((m) => m.model_id === item.model_id),
      vehicle: item.vehicle_id ? db.vehicles.find((v) => v.vehicle_id === item.vehicle_id) : undefined,
    })),
  };
}
