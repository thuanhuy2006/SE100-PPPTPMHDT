/**
 * ============================================================================
 * LOCAL DEMO STORE (STATEFUL IN-BROWSER MOCK DATABASE FOR ADMIN PORTAL)
 * ============================================================================
 * Khoi tao tu Frontend/mock-data.ts (3 tram Da Lat + GPS + Bao duong ben thu 3).
 * Bump STORAGE_KEY len v2 de trinh duyet tu nhan du lieu Da Lat moi.
 * ============================================================================
 */

import type {
  Branch,
  VehicleModel,
  Vehicle,
  Customer,
  Staff,
  Promotion,
  RentalAgreement,
  PaymentTransaction,
  ReceivableDebt,
  TransferOrder,
  SurchargePolicy,
} from '@shared/types';
import {
  MOCK_BRANCHES,
  MOCK_VEHICLE_MODELS,
  MOCK_VEHICLES,
  MOCK_VEHICLE_GPS,
  MOCK_MAINTENANCE_LOGS,
  MOCK_CUSTOMERS,
  MOCK_STAFFS,
  MOCK_PROMOTIONS,
  MOCK_RENTAL_AGREEMENTS,
  MOCK_DEBTS,
  MOCK_PAYMENT_TRANSACTIONS,
  MOCK_TRANSFER_ORDERS,
  MOCK_SURCHARGE_POLICIES,
  type VehicleGpsTelemetry,
  type MaintenanceRecord,
} from '../../../mock-data';

export const IS_DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE !== 'false';
const STORAGE_KEY = 'motorental_admin_demo_db_v2_dalat';

export interface DemoDatabase {
  branches: Branch[];
  vehicleModels: VehicleModel[];
  vehicles: Vehicle[];
  gpsList: VehicleGpsTelemetry[];
  maintenanceLogs: MaintenanceRecord[];
  customers: Customer[];
  staffs: Staff[];
  promotions: Promotion[];
  agreements: RentalAgreement[];
  debts: ReceivableDebt[];
  transactions: PaymentTransaction[];
  transfers: TransferOrder[];
  surchargePolicies: SurchargePolicy[];
  lastTrafficFineScanAt?: string | null;
}

function clone<T>(data: T): T {
  return JSON.parse(JSON.stringify(data));
}

function createInitialDb(): DemoDatabase {
  return {
    branches: clone(MOCK_BRANCHES),
    vehicleModels: clone(MOCK_VEHICLE_MODELS),
    vehicles: clone(MOCK_VEHICLES),
    gpsList: clone(MOCK_VEHICLE_GPS),
    maintenanceLogs: clone(MOCK_MAINTENANCE_LOGS),
    customers: clone(MOCK_CUSTOMERS),
    staffs: clone(MOCK_STAFFS),
    promotions: clone(MOCK_PROMOTIONS),
    agreements: clone(MOCK_RENTAL_AGREEMENTS),
    debts: clone(MOCK_DEBTS),
    transactions: clone(MOCK_PAYMENT_TRANSACTIONS),
    transfers: clone(MOCK_TRANSFER_ORDERS),
    surchargePolicies: clone(MOCK_SURCHARGE_POLICIES),
    lastTrafficFineScanAt: null,
  };
}

export function loadDemoDb(): DemoDatabase {
  if (typeof window === 'undefined') {
    return createInitialDb();
  }
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const initial = createInitialDb();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    return initial;
  }
  try {
    return JSON.parse(raw) as DemoDatabase;
  } catch {
    const initial = createInitialDb();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    return initial;
  }
}

export function saveDemoDb(db: DemoDatabase): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export function resetDemoDb(): DemoDatabase {
  const initial = createInitialDb();
  saveDemoDb(initial);
  return initial;
}

export function makeDemoId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function hydrateVehicle(db: DemoDatabase, v: Vehicle): Vehicle {
  return {
    ...v,
    model: db.vehicleModels.find((m) => m.model_id === v.model_id),
    branch: db.branches.find((b) => b.branch_id === v.current_branch_id),
  };
}

export function hydrateAgreement(db: DemoDatabase, ag: RentalAgreement): RentalAgreement {
  return {
    ...ag,
    customer: db.customers.find((c) => c.customer_id === ag.customer_id),
    pickup_branch: db.branches.find((b) => b.branch_id === ag.pickup_branch_id),
    return_branch: db.branches.find((b) => b.branch_id === ag.return_branch_id),
    items: (ag.items || []).map((item) => ({
      ...item,
      model: db.vehicleModels.find((m) => m.model_id === item.model_id),
      vehicle: item.vehicle_id
        ? db.vehicles.find((v) => v.vehicle_id === item.vehicle_id)
        : undefined,
    })),
  };
}

export function hydrateTransfer(db: DemoDatabase, tr: TransferOrder): TransferOrder {
  return {
    ...tr,
    from_branch: db.branches.find((b) => b.branch_id === tr.from_branch_id),
    to_branch: db.branches.find((b) => b.branch_id === tr.to_branch_id),
    items: (tr.items || []).map((item) => {
      const v = db.vehicles.find((veh) => veh.vehicle_id === item.vehicle_id);
      return {
        ...item,
        vehicle: v ? hydrateVehicle(db, v) : undefined,
      };
    }),
  };
}
