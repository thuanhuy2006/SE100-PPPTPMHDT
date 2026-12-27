import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb } from './demo-store';
import type {
  CashflowByMethodItem,
  DashboardSummaryResponse,
  FinanceReportResponse,
  ModelUtilizationItem,
  OperationsReportResponse,
  RevenueByBranchResponse,
  SchedulerAlertsSummary,
} from '@shared/types';

/** [FE-ADMIN-09] Bộ lọc chung của báo cáo vận hành & tài chính */
export interface ReportFilters {
  branchId?: string;
  /** YYYY-MM-DD */
  startDate?: string;
  /** YYYY-MM-DD */
  endDate?: string;
}

function reportQuery(filters: ReportFilters): string {
  const params = new URLSearchParams();
  if (filters.branchId) params.set('branchId', filters.branchId);
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function inRange(iso: string | null | undefined, filters: ReportFilters): boolean {
  if (!iso) return false;
  const day = iso.slice(0, 10);
  if (filters.startDate && day < filters.startDate) return false;
  if (filters.endDate && day > filters.endDate) return false;
  return true;
}

export async function fetchDashboardSummary(): Promise<DashboardSummaryResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const total = db.vehicles.length;
    const rented = db.vehicles.filter((v) => v.status === 'RENTED').length;
    const activeAgreements = db.agreements.filter((a) =>
      ['CONFIRMED', 'CHECKED_OUT'].includes(a.status),
    ).length;
    const utilizationRate = total > 0 ? Math.round((rented / total) * 100) : 0;
    return {
      total_vehicles: total,
      rented_vehicles: rented,
      active_agreements: activeAgreements,
      utilization_rate: utilizationRate,
    };
  }
  return adminApiClient<DashboardSummaryResponse>('/reports/dashboard');
}

/** [FE-ADMIN-18] Cảnh báo tự động. Chỉ ADMIN và MANAGER gọi được; MANAGER chỉ nhận dữ liệu chi nhánh mình. */
export async function fetchSchedulerAlerts(): Promise<SchedulerAlertsSummary> {
  return adminApiClient<SchedulerAlertsSummary>('/scheduler/alerts');
}

export async function fetchRevenueByBranch(
  startDate?: string,
  endDate?: string,
): Promise<RevenueByBranchResponse[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    return db.branches.map((b) => {
      const agreements = db.agreements.filter(
        (ag) =>
          ag.pickup_branch_id === b.branch_id &&
          ['CONFIRMED', 'CHECKED_OUT', 'COMPLETED'].includes(ag.status) &&
          (!startDate || ag.created_at >= startDate) &&
          (!endDate || ag.created_at <= endDate),
      );
      const gross = agreements.reduce((s, ag) => s + Number(ag.total_rental_amount), 0);
      const discount = agreements.reduce((s, ag) => s + Number(ag.discount_amount || 0), 0);
      const net = agreements.reduce(
        (s, ag) => s + Math.max(0, Number(ag.total_rental_amount) - Number(ag.discount_amount || 0)),
        0,
      );
      return {
        branch_id: b.branch_id,
        branch_name: b.branch_name,
        total_revenue: net,
        agreements_count: agreements.length,
        gross_revenue: gross,
        discount_amount: discount,
        net_revenue: net,
        // Bản demo không mô phỏng hoàn tiền
        refund_amount: 0,
        collected_amount: net,
      };
    });
  }

  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const qs = params.toString();
  return adminApiClient<RevenueByBranchResponse[]>(`/reports/revenue-by-branch${qs ? `?${qs}` : ''}`);
}

/** Ngày YYYY-MM-DD theo giờ Việt Nam, cùng cách backend gộp doanh thu theo ngày */
function vietnamDay(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
}

/**
 * [BE3-17] GET /reports/revenue-by-day: doanh thu thuần của `days` ngày gần nhất, đủ cả ngày
 * không có đơn. Kiểu trả về khai báo tạm tại Admin vì RevenueByDayItem chưa có trong
 * @shared/types của dev (nằm ở PR backend BE3-09 → 19).
 */
export async function fetchRecentDailyRevenue(days = 7): Promise<{ date: string; amount: number }[]> {
  const now = Date.now();
  const dates = Array.from({ length: days }, (_, i) =>
    vietnamDay(new Date(now - (days - 1 - i) * 86_400_000)),
  );
  const byDate = new Map<string, number>();

  if (IS_DEMO_MODE) {
    for (const ag of loadDemoDb().agreements) {
      if (!['CONFIRMED', 'CHECKED_OUT', 'COMPLETED', 'INCIDENT_PROCESSING'].includes(ag.status)) continue;
      const date = vietnamDay(new Date(ag.created_at));
      const amount = Math.max(0, Number(ag.total_rental_amount) - Number(ag.discount_amount || 0));
      byDate.set(date, (byDate.get(date) || 0) + amount);
    }
  } else {
    // Gửi mốc giờ đầy đủ để không lệch ngày giữa giờ UTC của database và giờ Việt Nam
    const params = new URLSearchParams({
      startDate: new Date(`${dates[0]}T00:00:00+07:00`).toISOString(),
      endDate: new Date(now).toISOString(),
    });
    const rows = await adminApiClient<{ date: string; net_revenue: number }[]>(
      `/reports/revenue-by-day?${params}`,
    );
    for (const row of rows) byDate.set(row.date, Number(row.net_revenue) || 0);
  }

  return dates.map((date) => ({ date, amount: byDate.get(date) || 0 }));
}

/**
 * [FE-ADMIN-09] GET /reports/operations — lấp đầy bãi, khai thác theo dòng xe, điều chuyển, bảo dưỡng gara ngoài.
 */
export async function fetchOperationsReport(
  filters: ReportFilters = {},
): Promise<OperationsReportResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const branches = db.branches.filter((b) => !filters.branchId || b.branch_id === filters.branchId);
    const branch_occupancy = branches.map((b) => {
      const atBranch = db.vehicles.filter(
        (v) => v.current_branch_id === b.branch_id && !['DECOMMISSIONED', 'LOST'].includes(v.status),
      );
      const rented = atBranch.filter((v) => v.status === 'RENTED').length;
      const actual = atBranch.length - rented;
      const maxCap = Number(b.max_capacity) || 0;
      return {
        branch_id: b.branch_id,
        branch_name: b.branch_name,
        actual_vehicles: actual,
        rented_vehicles: rented,
        max_capacity: maxCap,
        occupancy_rate: maxCap > 0 ? Math.round((actual / maxCap) * 1000) / 10 : 0,
      };
    });

    const modelMap = new Map<string, ModelUtilizationItem>();
    for (const ag of db.agreements) {
      if (filters.branchId && ag.pickup_branch_id !== filters.branchId) continue;
      if (!inRange(ag.created_at, filters)) continue;
      if (['CANCELLED', 'PENDING_DEPOSIT'].includes(ag.status)) continue;
      for (const item of ag.items || []) {
        const model = db.vehicleModels.find((m) => m.model_id === item.model_id);
        const row = modelMap.get(item.model_id) || {
          model_id: item.model_id,
          model_name: model?.model_name || item.model_id,
          brand: model?.brand || '',
          total_rentals: 0,
          online_rentals: 0,
          walk_in_rentals: 0,
          total_rental_days: 0,
        };
        row.total_rentals += 1;
        if (ag.rental_channel === 'WALK_IN') row.walk_in_rentals += 1;
        else row.online_rentals += 1;
        row.total_rental_days += Number(item.rental_days) || 0;
        modelMap.set(item.model_id, row);
      }
    }

    const transfers = db.transfers.filter(
      (t) =>
        t.status !== 'CANCELLED' &&
        inRange(t.created_at, filters) &&
        (!filters.branchId ||
          t.from_branch_id === filters.branchId ||
          t.to_branch_id === filters.branchId),
    );
    const completedTransfers = transfers.filter((t) => t.status === 'COMPLETED');
    const maintenance = db.maintenanceLogs.filter((m) => {
      if (!inRange(m.created_at, filters)) return false;
      if (!filters.branchId) return true;
      const v = db.vehicles.find((veh) => veh.vehicle_id === m.vehicle_id);
      return v?.current_branch_id === filters.branchId;
    });
    const completedMaintenance = maintenance.filter((m) => !!m.completed_at);

    return {
      branch_id: filters.branchId ?? null,
      start_date: filters.startDate ?? null,
      end_date: filters.endDate ?? null,
      branch_occupancy,
      model_utilization: Array.from(modelMap.values()).sort((a, b) => b.total_rentals - a.total_rentals),
      transfer_summary: {
        total_trips: transfers.length,
        completed_trips: completedTransfers.length,
        total_vehicles_transferred: completedTransfers.reduce(
          (sum, t) => sum + (t.items || []).filter((i) => i.status !== 'CANCELLED').length,
          0,
        ),
      },
      maintenance_summary: {
        completed_records_count: completedMaintenance.length,
        in_progress_records_count: maintenance.filter((m) => !m.completed_at).length,
        total_maintenance_cost: completedMaintenance.reduce((sum, m) => sum + (Number(m.cost) || 0), 0),
      },
    };
  }

  return adminApiClient<OperationsReportResponse>(`/reports/operations${reportQuery(filters)}`);
}

/**
 * [FE-ADMIN-09] GET /reports/finance — doanh thu thuần, phụ thu, khuyến mãi, cọc chưa cấn trừ,
 * công nợ (tách phạt nguội), dòng tiền theo phương thức đã trừ REVERSAL.
 */
export async function fetchFinanceReport(filters: ReportFilters = {}): Promise<FinanceReportResponse> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const agreements = db.agreements.filter(
      (ag) =>
        ['CONFIRMED', 'CHECKED_OUT', 'COMPLETED', 'INCIDENT_PROCESSING'].includes(ag.status) &&
        (!filters.branchId || ag.pickup_branch_id === filters.branchId) &&
        inRange(ag.created_at, filters),
    );
    const gross = agreements.reduce((sum, ag) => sum + Number(ag.total_rental_amount || 0), 0);
    const discount = agreements.reduce((sum, ag) => sum + Number(ag.discount_amount || 0), 0);

    const txs = db.transactions.filter(
      (tx) =>
        tx.status === 'SUCCESS' &&
        (!filters.branchId || tx.branch_id === filters.branchId) &&
        inRange(tx.created_at, filters),
    );
    const methods: CashflowByMethodItem['payment_method'][] = ['CASH', 'BANK_TRANSFER', 'VNPAY'];
    const inflowTypes = ['DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT'];
    const surchargeRevenue = txs
      .filter((tx) => tx.transaction_type === 'SURCHARGE')
      .reduce((sum, tx) => sum + Number(tx.amount), 0);
    const by_method = methods.map((method) => {
      const own = txs.filter((tx) => tx.payment_method === method);
      const gross_inflow = own
        .filter((tx) => inflowTypes.includes(tx.transaction_type))
        .reduce((sum, tx) => sum + Number(tx.amount), 0);
      const refund_amount = own
        .filter((tx) => tx.transaction_type === 'REFUND')
        .reduce((sum, tx) => sum + Number(tx.amount), 0);
      const reversal_amount = own
        .filter((tx) => tx.transaction_type === 'REVERSAL')
        .reduce((sum, tx) => sum + Number(tx.amount), 0);
      return {
        payment_method: method,
        gross_inflow,
        refund_amount,
        reversal_amount,
        net_amount: gross_inflow - refund_amount - reversal_amount,
        transaction_count: own.length,
      };
    });

    const debts = db.debts.filter(
      (d) =>
        inRange(d.created_at, filters) &&
        (!filters.branchId ||
          db.agreements.find((ag) => ag.agreement_id === d.agreement_id)?.pickup_branch_id ===
            filters.branchId),
    );
    const sumDebts = (status: string, fine: boolean) =>
      debts
        .filter((d) => d.status === status && (d.debt_type === 'TRAFFIC_FINE') === fine)
        .reduce((sum, d) => sum + Number(d.amount), 0);
    const confirmed = agreements.filter((ag) => ag.status === 'CONFIRMED');

    return {
      branch_id: filters.branchId ?? null,
      start_date: filters.startDate ?? null,
      end_date: filters.endDate ?? null,
      revenue: {
        gross_rental_revenue: gross,
        total_discount_amount: discount,
        net_rental_revenue: gross - discount,
        surcharge_revenue: surchargeRevenue,
        total_net_revenue: gross - discount + surchargeRevenue,
      },
      unapplied_deposits: {
        confirmed_agreements_count: confirmed.length,
        total_deposit_amount: confirmed.reduce((sum, ag) => sum + Number(ag.deposit_amount || 0), 0),
      },
      debts: {
        unpaid_total: sumDebts('UNPAID', true) + sumDebts('UNPAID', false),
        paid_total: sumDebts('PAID', true) + sumDebts('PAID', false),
        traffic_fine_unpaid: sumDebts('UNPAID', true),
        traffic_fine_paid: sumDebts('PAID', true),
        other_debts_unpaid: sumDebts('UNPAID', false),
        other_debts_paid: sumDebts('PAID', false),
      },
      cashflow: {
        gross_inflow: by_method.reduce((sum, m) => sum + m.gross_inflow, 0),
        total_refunds: by_method.reduce((sum, m) => sum + m.refund_amount, 0),
        total_reversals: by_method.reduce((sum, m) => sum + m.reversal_amount, 0),
        net_collected: by_method.reduce((sum, m) => sum + m.net_amount, 0),
        by_method,
      },
    };
  }

  return adminApiClient<FinanceReportResponse>(`/reports/finance${reportQuery(filters)}`);
}
