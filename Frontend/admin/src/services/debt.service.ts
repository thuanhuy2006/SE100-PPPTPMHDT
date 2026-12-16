import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb, saveDemoDb, makeDemoId } from './demo-store';
import type {
  ReceivableDebt,
  Customer,
  StandardActionResponse,
  CreateDebtDto,
  UpdateDebtDto,
  PaymentMethod,
  PaymentResponse,
  TrafficFineScanResult,
} from '@shared/types';

export interface HydratedDebt extends ReceivableDebt {
  customer?: Customer;
}

export async function fetchDebts(customerId?: string, status?: string): Promise<HydratedDebt[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    return db.debts
      .filter((d) => {
        if (customerId && d.customer_id !== customerId) return false;
        if (status && d.status !== status) return false;
        return true;
      })
      .map((d) => ({
        ...d,
        customer: db.customers.find((c) => c.customer_id === d.customer_id),
      }));
  }

  const params = new URLSearchParams();
  if (customerId) params.set('customerId', customerId);
  if (status) params.set('status', status);
  const qs = params.toString();
  return adminApiClient<HydratedDebt[]>(`/debts${qs ? `?${qs}` : ''}`);
}

export async function fetchDebtSummary(): Promise<{ total_unpaid_amount: number; count: number }> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const unpaid = db.debts.filter((d) => d.status === 'UNPAID');
    return {
      total_unpaid_amount: unpaid.reduce((sum, d) => sum + Number(d.amount || 0), 0),
      count: unpaid.length,
    };
  }
  return adminApiClient<{ total_unpaid_amount: number; count: number }>('/debts/summary');
}

// [FE-ADMIN-08] Thu no qua POST /payments (DEBT_PAYMENT); backend tu chuyen cong no sang PAID
export async function settleDebt(
  debtId: string,
  paymentMethod: PaymentMethod = 'CASH',
  amount?: number,
): Promise<StandardActionResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const debt = db.debts.find((d) => d.debt_id === debtId);
    if (!debt) throw new Error('Không tìm thấy khoản nợ');
    debt.status = 'PAID';

    db.transactions.unshift({
      transaction_id: makeDemoId('tx'),
      debt_id: debt.debt_id,
      agreement_id: debt.agreement_id,
      branch_id: db.branches[0]?.branch_id || null,
      transaction_type: 'DEBT_PAYMENT',
      payment_method: paymentMethod,
      amount: debt.amount,
      status: 'SUCCESS',
      created_at: new Date().toISOString(),
    });

    const remainingUnpaid = db.debts.filter(
      (d) => d.customer_id === debt.customer_id && d.status === 'UNPAID',
    ).length;
    if (remainingUnpaid === 0) {
      const cust = db.customers.find((c) => c.customer_id === debt.customer_id);
      if (cust) cust.is_restricted = false;
    }

    saveDemoDb(db);
    return { success: true, message: 'Đã gạch nợ thành công' };
  }

  let debtAmount = amount;
  if (debtAmount === undefined) {
    const debt = await adminApiClient<ReceivableDebt>(`/debts/${debtId}`);
    debtAmount = Number(debt.amount);
  }
  await adminApiClient<PaymentResponse>('/payments', {
    method: 'POST',
    body: JSON.stringify({
      debt_id: debtId,
      transaction_type: 'DEBT_PAYMENT',
      payment_method: paymentMethod,
      amount: debtAmount,
    }),
  });
  return { success: true, message: 'Đã gạch nợ thành công' };
}

export async function createDebt(dto: CreateDebtDto): Promise<ReceivableDebt> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const created: ReceivableDebt = {
      debt_id: makeDemoId('debt'),
      customer_id: dto.customer_id,
      agreement_id: dto.agreement_id || null,
      item_id: dto.item_id || null,
      debt_type: dto.debt_type,
      amount: Math.max(0, Number(dto.amount) || 0),
      due_date: dto.due_date || new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      description: dto.description?.trim() || null,
      evidence_url: dto.evidence_url || null,
      status: 'UNPAID',
      created_at: new Date().toISOString(),
    };
    db.debts.unshift(created);
    const cust = db.customers.find((c) => c.customer_id === dto.customer_id);
    if (cust) cust.is_restricted = true;
    saveDemoDb(db);
    return created;
  }
  return adminApiClient<ReceivableDebt>('/debts', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function updateDebt(debtId: string, dto: UpdateDebtDto): Promise<ReceivableDebt> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const idx = db.debts.findIndex((d) => d.debt_id === debtId);
    if (idx === -1) throw new Error('Không tìm thấy khoản nợ');
    db.debts[idx] = { ...db.debts[idx], ...dto };

    const customerId = db.debts[idx].customer_id;
    const remainingUnpaid = db.debts.filter(
      (d) => d.customer_id === customerId && d.status === 'UNPAID',
    ).length;
    const cust = db.customers.find((c) => c.customer_id === customerId);
    if (cust) cust.is_restricted = remainingUnpaid > 0;

    saveDemoDb(db);
    return db.debts[idx];
  }
  return adminApiClient<ReceivableDebt>(`/debts/${debtId}`, {
    method: 'PUT',
    body: JSON.stringify(dto),
  });
}

export async function deleteDebt(debtId: string): Promise<void> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const target = db.debts.find((d) => d.debt_id === debtId);
    if (!target) throw new Error('Không tìm thấy khoản nợ');
    db.debts = db.debts.filter((d) => d.debt_id !== debtId);
    const remainingUnpaid = db.debts.filter(
      (d) => d.customer_id === target.customer_id && d.status === 'UNPAID',
    ).length;
    const cust = db.customers.find((c) => c.customer_id === target.customer_id);
    if (cust && remainingUnpaid === 0) cust.is_restricted = false;
    saveDemoDb(db);
    return;
  }
  await adminApiClient(`/debts/${debtId}`, { method: 'DELETE' });
}

/**
 * Gia lap he thong TU DONG quet nguon du lieu phat nguoi CSGT theo bien so,
 * doi chieu khoang thoi gian thue cua hop dong va tu dong sinh cong no TRAFFIC_FINE.
 */
export async function runAutoTrafficFineScan(): Promise<{
  scannedVehicles: number;
  newViolations: number;
  scannedAt: string;
  summary: string;
}> {
  const db = loadDemoDb();
  const nowIso = new Date().toISOString();
  db.lastTrafficFineScanAt = nowIso;

  // Check if demo violation already exists to avoid spamming duplicates
  const alreadyFound = db.debts.some(
    (d) => d.debt_type === 'TRAFFIC_FINE' && d.agreement_id === 'ag000003-0000-0000-0000-000000000003',
  );

  if (alreadyFound) {
    saveDemoDb(db);
    return {
      scannedVehicles: db.vehicles.length,
      newViolations: 0,
      scannedAt: nowIso,
      summary: `Đã tự động quét ${db.vehicles.length} biển số qua API CSGT. Không phát hiện vi phạm phạt nguội mới.`,
    };
  }

  const targetAg =
    db.agreements.find((a) => a.agreement_id === 'ag000003-0000-0000-0000-000000000003') ||
    db.agreements[0];

  if (targetAg) {
    db.debts.unshift({
      debt_id: makeDemoId('fine'),
      customer_id: targetAg.customer_id,
      agreement_id: targetAg.agreement_id,
      item_id: targetAg.items?.[0]?.item_id || null,
      debt_type: 'TRAFFIC_FINE',
      amount: 350000,
      due_date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      description:
        '[Tự động quét CSGT] Vượt quá tốc độ quy định (58/50 km/h) tại Đèo Prenn, TP. Đà Lạt — Biển số 49-B1 666.66 (kèm ảnh camera phạt nguội).',
      evidence_url: undefined,
      status: 'UNPAID',
      created_at: nowIso,
    });
    const cust = db.customers.find((c) => c.customer_id === targetAg.customer_id);
    if (cust) cust.is_restricted = true;
  }

  saveDemoDb(db);
  return {
    scannedVehicles: db.vehicles.length,
    newViolations: 1,
    scannedAt: nowIso,
    summary: `Hệ thống đã tự động quét ${db.vehicles.length} biển số: phát hiện 01 vi phạm phạt nguội mới tại Đèo Prenn (49-B1 666.66) và tự động tạo công nợ 350.000 đ.`,
  };
}

// [FE-ADMIN-08] Quet phat nguoi tu dong: POST /debts/scan-traffic-fines (ADMIN/MANAGER)
export async function scanTrafficFines(licensePlate?: string): Promise<TrafficFineScanResult> {
  if (IS_DEMO_MODE) {
    const res = await runAutoTrafficFineScan();
    return {
      scannedVehicles: licensePlate ? 1 : res.scannedVehicles,
      violationsFound: res.newViolations,
      debtsCreated: res.newViolations,
    };
  }
  const plate = licensePlate?.trim();
  return adminApiClient<TrafficFineScanResult>('/debts/scan-traffic-fines', {
    method: 'POST',
    body: JSON.stringify(plate ? { license_plate: plate } : {}),
  });
}
