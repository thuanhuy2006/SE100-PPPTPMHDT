import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { toVietnamDateKey } from '../../core/time/vietnam-date';
import type {
  BranchOccupancyItem,
  CashflowByMethodItem,
  DashboardSummaryResponse,
  FinanceReportResponse,
  ModelUtilizationItem,
  OperationsReportResponse,
  RevenueByBranchResponse,
  RevenueByDayItem,
} from '@shared/types';
import {
  BranchScopedUser,
  getRestrictedBranchId,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';

const PAYMENT_METHODS: Array<'CASH' | 'BANK_TRANSFER' | 'VNPAY'> = [
  'CASH',
  'BANK_TRANSFER',
  'VNPAY',
];
const INFLOW_TYPES = new Set(['DEPOSIT', 'RENTAL_PAYMENT', 'SURCHARGE', 'DEBT_PAYMENT']);
const NON_SURCHARGE_DEBT_TYPES = new Set(['TRAFFIC_FINE', 'UNPAID_RENTAL']);
const PARKED_VEHICLE_STATUSES = new Set(['AVAILABLE', 'RESERVED', 'MAINTENANCE', 'CLEANING']);

const REVENUE_AGREEMENT_STATUSES = [
  'CONFIRMED',
  'CHECKED_OUT',
  'INCIDENT_PROCESSING',
  'COMPLETED',
];

interface RevenueTotals {
  agreements_count: number;
  gross_revenue: number;
  discount_amount: number;
  net_revenue: number;
  refund_amount: number;
  collected_amount: number;
}

const emptyTotals = (): RevenueTotals => ({
  agreements_count: 0,
  gross_revenue: 0,
  discount_amount: 0,
  net_revenue: 0,
  refund_amount: 0,
  collected_amount: 0,
});

function roundTotals(t: RevenueTotals): RevenueTotals {
  return {
    agreements_count: t.agreements_count,
    gross_revenue: Math.round(t.gross_revenue),
    discount_amount: Math.round(t.discount_amount),
    net_revenue: Math.round(t.net_revenue),
    refund_amount: Math.round(t.refund_amount),
    collected_amount: Math.round(t.collected_amount),
  };
}

function normalizeStartBound(startDate?: string): string | undefined {
  if (!startDate) return undefined;
  return startDate.includes('T') ? startDate : `${startDate}T00:00:00+07:00`;
}

function normalizeEndBound(endDate?: string): string | undefined {
  if (!endDate) return undefined;
  return endDate.includes('T') ? endDate : `${endDate}T23:59:59.999+07:00`;
}

function isWithinRange(iso?: string | null, startDate?: string, endDate?: string): boolean {
  if (!iso) return !startDate && !endDate;
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return false;
  const startBound = normalizeStartBound(startDate);
  if (startBound && ts < new Date(startBound).getTime()) return false;
  const endBound = normalizeEndBound(endDate);
  if (endBound && ts > new Date(endBound).getTime()) return false;
  return true;
}

/**
 * ============================================================================
 * REPORTS SERVICE (DASHBOARD KPIS & REVENUE ANALYTICS)
 * ============================================================================
 * Assigned to: SANG
 * ============================================================================
 */
@Injectable()
export class ReportsService {
  constructor(private supabaseService: SupabaseService) { }

  /**
   * [REPORT-01] Get high-level KPI dashboard metrics directly from Supabase
   */
  async getDashboardSummary(user?: BranchScopedUser): Promise<DashboardSummaryResponse> {
    const scopedBranchId = getRestrictedBranchId(user);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    // 1. Query live vehicles count and statuses
    let vehicleQuery = client.from('vehicles').select('status');
    if (scopedBranchId) {
      vehicleQuery = vehicleQuery.eq('current_branch_id', scopedBranchId);
    }
    const { data: vehicles, error: vError } = await vehicleQuery;
    if (vError) {
      throw new InternalServerErrorException(
        `Không thể truy vấn thống kê đội xe: ${vError.message}`,
      );
    }

    // 2. Query active agreements count
    let agQuery = client
      .from('rental_agreements')
      .select('*', { count: 'exact', head: true })
      .in('status', ['CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING']);
    if (scopedBranchId) {
      agQuery = agQuery.eq('pickup_branch_id', scopedBranchId);
    }
    const { count: activeAgreementsCount, error: agError } = await agQuery;
    if (agError) {
      throw new InternalServerErrorException(
        `Không thể truy vấn hợp đồng đang hoạt động: ${agError.message}`,
      );
    }

    const total = vehicles ? vehicles.length : 0;
    const rented = vehicles
      ? vehicles.filter((v: any) => v.status === 'RENTED').length
      : 0;
    const activeAgreements = activeAgreementsCount ?? 0;
    const utilizationRate = total > 0 ? Math.round((rented / total) * 100) : 0;

    return {
      total_vehicles: total,
      rented_vehicles: rented,
      active_agreements: activeAgreements,
      utilization_rate: utilizationRate,
    };
  }

  /**
   * [BE3-27] Nguồn số liệu chung của báo cáo doanh thu theo chi nhánh và theo ngày, nên hai báo cáo luôn khớp nhau.
   * - gross / discount / net: theo hợp đồng, tính vào ngày tạo và chi nhánh nhận xe.
   * - refund / collected (thực thu): theo giao dịch SUCCESS, tính vào ngày và chi nhánh của giao dịch,
   *   cùng cách tính với cashflow.net_collected của báo cáo tài chính. Khoản hoàn PENDING chưa bị trừ.
   * Không trừ hoàn tiền vào net_revenue: khi chấm dứt chuyến do lỗi xe, total_rental_amount đã được giảm sẵn.
   */
  private async aggregateRevenue(
    filters: { branchId?: string | null; startDate?: string; endDate?: string },
    keyOf: (branchId: string, createdAt: string) => string,
  ): Promise<Map<string, RevenueTotals>> {
    const startBound = normalizeStartBound(filters.startDate);
    const endBound = normalizeEndBound(filters.endDate);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let agReq = client
      .from('rental_agreements')
      .select('pickup_branch_id, total_rental_amount, discount_amount, status, created_at')
      .in('status', REVENUE_AGREEMENT_STATUSES);
    if (filters.branchId) agReq = agReq.eq('pickup_branch_id', filters.branchId);
    if (startBound) agReq = agReq.gte('created_at', startBound);
    if (endBound) agReq = agReq.lte('created_at', endBound);

    let txReq = client
      .from('payment_transactions')
      .select('transaction_id, branch_id, transaction_type, amount, related_transaction_id, created_at')
      .eq('status', 'SUCCESS');
    if (filters.branchId) txReq = txReq.eq('branch_id', filters.branchId);
    if (startBound) txReq = txReq.gte('created_at', startBound);
    if (endBound) txReq = txReq.lte('created_at', endBound);

    const [agRes, txRes] = await Promise.all([agReq, txReq]);
    const error = agRes.error || txRes.error;
    if (error) {
      throw new InternalServerErrorException(`Không thể truy vấn doanh thu: ${error.message}`);
    }

    const totals = new Map<string, RevenueTotals>();
    const bucketOf = (branchId: string, createdAt: string): RevenueTotals => {
      const key = keyOf(branchId, createdAt);
      if (!totals.has(key)) totals.set(key, emptyTotals());
      return totals.get(key)!;
    };

    for (const ag of agRes.data || []) {
      const bucket = bucketOf(ag.pickup_branch_id, ag.created_at);
      const gross = Number(ag.total_rental_amount) || 0;
      const discount = Number(ag.discount_amount) || 0;
      bucket.agreements_count += 1;
      bucket.gross_revenue += gross;
      bucket.discount_amount += discount;
      bucket.net_revenue += Math.max(0, gross - discount);
    }

    const transactions: any[] = txRes.data || [];
    const txById = await this.loadOriginalTransactions(client, transactions);
    for (const tx of transactions) {
      // Giao dịch không gắn chi nhánh chỉ có trong báo cáo tài chính toàn hệ thống
      if (!tx.branch_id) continue;
      const amount = Number(tx.amount) || 0;
      let refund = 0;
      let collected = 0;
      if (INFLOW_TYPES.has(tx.transaction_type)) {
        collected = amount;
      } else if (tx.transaction_type === 'REFUND') {
        refund = amount;
        collected = -amount;
      } else if (tx.transaction_type === 'REVERSAL') {
        const reversesRefund =
          txById.get(tx.related_transaction_id)?.transaction_type === 'REFUND';
        refund = reversesRefund ? -amount : 0;
        collected = reversesRefund ? amount : -amount;
      } else {
        continue;
      }
      const bucket = bucketOf(tx.branch_id, tx.created_at);
      bucket.refund_amount += refund;
      bucket.collected_amount += collected;
    }

    return totals;
  }

  /**
   * Tra giao dịch gốc của các REVERSAL và REFUND, kể cả khi nằm ngoài khoảng ngày đang lọc.
   * Tra tiếp tới tận gốc, vì khoản đảo có thể đảo một khoản hoàn.
   */
  private async loadOriginalTransactions(client: any, transactions: any[]): Promise<Map<string, any>> {
    const txById = new Map<string, any>();
    for (const tx of transactions) {
      if (tx.transaction_id) txById.set(tx.transaction_id, tx);
    }

    let pending = transactions;
    for (;;) {
      const missingIds = Array.from(
        new Set(
          pending
            .filter(
              (tx) =>
                (tx.transaction_type === 'REVERSAL' || tx.transaction_type === 'REFUND') &&
                tx.related_transaction_id &&
                !txById.has(tx.related_transaction_id),
            )
            .map((tx) => tx.related_transaction_id as string),
        ),
      );
      if (missingIds.length === 0) return txById;

      const { data, error } = await client
        .from('payment_transactions')
        .select('transaction_id, transaction_type, related_transaction_id')
        .in('transaction_id', missingIds);
      if (error) {
        throw new InternalServerErrorException(`Không thể tra giao dịch gốc: ${error.message}`);
      }
      pending = data || [];
      for (const tx of pending) txById.set(tx.transaction_id, tx);
    }
  }

  /**
   * [NV-06] Phần của một giao dịch trong doanh thu phụ thu: dương khi thu, âm khi đảo hoặc hoàn,
   * 0 khi giao dịch không thuộc phụ thu. Tiền thuê còn thiếu đã nằm trong doanh thu thuê, còn tiền
   * phạt nguội là thu hộ, nên hai loại nợ này không tính.
   */
  private surchargeAmount(tx: any, txById: Map<string, any>): number {
    const original = txById.get(tx.related_transaction_id);
    if (tx.debt_id) {
      if (!tx.debt || NON_SURCHARGE_DEBT_TYPES.has(tx.debt.debt_type)) return 0;
    } else {
      let root = tx;
      while ((root.transaction_type === 'REVERSAL' || root.transaction_type === 'REFUND') && root.related_transaction_id) {
        const next = txById.get(root.related_transaction_id);
        if (!next) break;
        root = next;
      }
      if (root.transaction_type !== 'SURCHARGE') return 0;
    }

    const amount = Number(tx.amount) || 0;
    if (tx.transaction_type === 'REFUND') return -amount;
    if (tx.transaction_type === 'REVERSAL') return original?.transaction_type === 'REFUND' ? amount : -amount;
    return amount;
  }

  /**
   * [REPORT-02] Revenue aggregation grouped by branch from Supabase
   */
  async getRevenueByBranch(
    startDate?: string,
    endDate?: string,
    user?: BranchScopedUser,
  ): Promise<RevenueByBranchResponse[]> {
    const scopedBranchId = getRestrictedBranchId(user);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let branchQuery = client.from('branches').select('branch_id, branch_name');
    if (scopedBranchId) {
      branchQuery = branchQuery.eq('branch_id', scopedBranchId);
    }
    const { data: branches, error: bError } = await branchQuery;
    if (bError) {
      throw new InternalServerErrorException(
        `Không thể truy vấn danh sách chi nhánh cho báo cáo doanh thu: ${bError.message}`,
      );
    }

    if (!branches || branches.length === 0) {
      return [];
    }

    const totals = await this.aggregateRevenue(
      { branchId: scopedBranchId, startDate, endDate },
      (branchId) => branchId,
    );

    return branches.map((b: any) => {
      const t = roundTotals(totals.get(b.branch_id) ?? emptyTotals());
      return {
        branch_id: b.branch_id,
        branch_name: b.branch_name,
        // Giữ tên cũ cho trang Báo cáo hiện tại; bằng net_revenue như báo cáo theo ngày
        total_revenue: t.net_revenue,
        ...t,
      };
    });
  }

  /**
   * [BE3-17] Daily revenue aggregation (grouped by YYYY-MM-DD in Vietnam time GMT+7)
   */
  async getRevenueByDay(
    filters: { branchId?: string; startDate?: string; endDate?: string } = {},
    user?: BranchScopedUser,
  ): Promise<RevenueByDayItem[]> {
    const totals = await this.aggregateRevenue(
      { ...filters, branchId: resolveScopedBranchId(user, filters.branchId) },
      (_branchId, createdAt) => toVietnamDateKey(createdAt),
    );

    return Array.from(totals, ([date, t]) => ({ date, ...roundTotals(t) })).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
  }

  /**
   * [BE3-08 / REPORT-03] Full Operations Report
   * - Branch occupancy vs max_capacity
   * - Model utilization split by ONLINE vs WALK_IN
   * - Inter-branch transfer trips & total vehicles transferred
   * - External garage maintenance total cost (COMPLETED maintenance_records within date range)
   */
  async getOperationsReport(
    filters: { branchId?: string; startDate?: string; endDate?: string } = {},
    user?: BranchScopedUser,
  ): Promise<OperationsReportResponse> {
    const effectiveBranchId = resolveScopedBranchId(user, filters.branchId);
    const startDate = filters.startDate || undefined;
    const endDate = filters.endDate || undefined;
    const startBound = normalizeStartBound(startDate);
    const endBound = normalizeEndBound(endDate);

    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let branchReq = client.from('branches').select('branch_id, branch_name, max_capacity');
    if (effectiveBranchId) branchReq = branchReq.eq('branch_id', effectiveBranchId);

    let vehicleReq = client.from('vehicles').select('vehicle_id, current_branch_id, status');
    if (effectiveBranchId) vehicleReq = vehicleReq.eq('current_branch_id', effectiveBranchId);

    const modelReq = client.from('vehicle_models').select('model_id, model_name, brand');

    let agReq = client
      .from('rental_agreements')
      .select(
        'agreement_id, pickup_branch_id, rental_channel, status, created_at, items:rental_agreement_items(model_id, rental_days, status)',
      )
      .in('status', ['CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING', 'COMPLETED']);
    if (effectiveBranchId) agReq = agReq.eq('pickup_branch_id', effectiveBranchId);
    if (startBound) agReq = agReq.gte('created_at', startBound);
    if (endBound) agReq = agReq.lte('created_at', endBound);

    let transferReq = client
      .from('transfer_orders')
      .select(
        'transfer_order_id, from_branch_id, to_branch_id, status, created_at, completed_at, items:transfer_order_items(vehicle_id, status)',
      );
    if (startBound) transferReq = transferReq.gte('created_at', startBound);
    if (endBound) transferReq = transferReq.lte('created_at', endBound);

    let maintenanceReq = client
      .from('maintenance_records')
      .select('record_id, branch_id, cost, status, started_at, completed_at');
    if (effectiveBranchId) maintenanceReq = maintenanceReq.eq('branch_id', effectiveBranchId);

    const [branchesRes, vehiclesRes, modelsRes, agRes, transfersRes, mntRes] = await Promise.all([
      branchReq,
      vehicleReq,
      modelReq,
      agReq,
      transferReq,
      maintenanceReq,
    ]);

    const opsErr =
      branchesRes.error ||
      vehiclesRes.error ||
      modelsRes.error ||
      agRes.error ||
      transfersRes.error ||
      mntRes.error;
    if (opsErr) {
      throw new InternalServerErrorException(
        `Không thể truy vấn báo cáo vận hành: ${opsErr.message}`,
      );
    }

    const branches: any[] = branchesRes.data || [];
    const vehicles: any[] = vehiclesRes.data || [];
    const models: any[] = modelsRes.data || [];
    const agreements: any[] = agRes.data || [];
    const transfers: any[] = (transfersRes.data || []).filter((t: any) =>
      effectiveBranchId
        ? t.from_branch_id === effectiveBranchId || t.to_branch_id === effectiveBranchId
        : true,
    );
    const maintenanceRecords: any[] = mntRes.data || [];

    // 1. Branch occupancy vs max_capacity
    const branchOccupancy: BranchOccupancyItem[] = branches.map((b) => {
      const branchVehicles = vehicles.filter((v) => v.current_branch_id === b.branch_id);
      const actualVehicles = branchVehicles.filter((v) =>
        PARKED_VEHICLE_STATUSES.has(v.status),
      ).length;
      const rentedVehicles = branchVehicles.filter((v) => v.status === 'RENTED').length;
      const maxCap = Number(b.max_capacity || 0);
      const occupancyRate =
        maxCap > 0 ? Math.round((actualVehicles / maxCap) * 10000) / 100 : 0;

      return {
        branch_id: b.branch_id,
        branch_name: b.branch_name,
        actual_vehicles: actualVehicles,
        rented_vehicles: rentedVehicles,
        max_capacity: maxCap,
        occupancy_rate: occupancyRate,
      };
    });

    // 2. Model utilization split by ONLINE vs WALK_IN
    const modelMeta = new Map<string, { model_name: string; brand: string }>();
    for (const m of models) {
      modelMeta.set(m.model_id, { model_name: m.model_name, brand: m.brand || '' });
    }

    const utilMap = new Map<string, ModelUtilizationItem>();
    for (const ag of agreements) {
      const isWalkIn = ag.rental_channel === 'WALK_IN';
      for (const item of ag.items || []) {
        if (item.status === 'CANCELLED' || !item.model_id) continue;
        const meta = modelMeta.get(item.model_id) || { model_name: item.model_id, brand: '' };
        const entry = utilMap.get(item.model_id) || {
          model_id: item.model_id,
          model_name: meta.model_name,
          brand: meta.brand,
          total_rentals: 0,
          online_rentals: 0,
          walk_in_rentals: 0,
          total_rental_days: 0,
        };
        entry.total_rentals += 1;
        if (isWalkIn) {
          entry.walk_in_rentals += 1;
        } else {
          entry.online_rentals += 1;
        }
        entry.total_rental_days += Number(item.rental_days || 0);
        utilMap.set(item.model_id, entry);
      }
    }
    const modelUtilization = Array.from(utilMap.values()).sort(
      (a, b) => b.total_rentals - a.total_rentals,
    );

    // 3. Inter-branch transfers summary
    const nonCancelledTransfers = transfers.filter((t) => t.status !== 'CANCELLED');
    const completedTransfers = transfers.filter((t) => t.status === 'COMPLETED');
    const totalVehiclesTransferred = completedTransfers.reduce(
      (sum, t) =>
        sum + (t.items || []).filter((it: any) => it.status !== 'CANCELLED').length,
      0,
    );

    // 4. External garage maintenance cost (COMPLETED records within date filter)
    const completedMaintenance = maintenanceRecords.filter(
      (r) =>
        r.status === 'COMPLETED' &&
        isWithinRange(r.completed_at || r.started_at, startDate, endDate),
    );
    const inProgressMaintenance = maintenanceRecords.filter((r) => r.status === 'IN_PROGRESS');
    const totalMaintenanceCost = completedMaintenance.reduce(
      (sum, r) => sum + (Number(r.cost) || 0),
      0,
    );

    return {
      branch_id: effectiveBranchId ?? null,
      start_date: startDate ?? null,
      end_date: endDate ?? null,
      branch_occupancy: branchOccupancy,
      model_utilization: modelUtilization,
      transfer_summary: {
        total_trips: nonCancelledTransfers.length,
        completed_trips: completedTransfers.length,
        total_vehicles_transferred: totalVehiclesTransferred,
      },
      maintenance_summary: {
        completed_records_count: completedMaintenance.length,
        in_progress_records_count: inProgressMaintenance.length,
        total_maintenance_cost: Math.round(totalMaintenanceCost),
      },
    };
  }

  /**
   * [BE3-08 / REPORT-04] Full Finance Report
   * - Net rental revenue, surcharge revenue, total promotions applied
   * - Unapplied deposits on CONFIRMED agreements
   * - Receivable debts (UNPAID/PAID, separating TRAFFIC_FINE)
   * - Cashflow reconciliation by payment method (CASH, BANK_TRANSFER, VNPAY) strictly net of REVERSAL
   */
  async getFinanceReport(
    filters: { branchId?: string; startDate?: string; endDate?: string } = {},
    user?: BranchScopedUser,
  ): Promise<FinanceReportResponse> {
    const effectiveBranchId = resolveScopedBranchId(user, filters.branchId);
    const startDate = filters.startDate || undefined;
    const endDate = filters.endDate || undefined;
    const startBound = normalizeStartBound(startDate);
    const endBound = normalizeEndBound(endDate);

    const emptyByMethod = (): CashflowByMethodItem[] =>
      PAYMENT_METHODS.map((payment_method) => ({
        payment_method,
        gross_inflow: 0,
        refund_amount: 0,
        reversal_amount: 0,
        net_amount: 0,
        transaction_count: 0,
      }));

    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let agReq = client
      .from('rental_agreements')
      .select(
        'agreement_id, pickup_branch_id, total_rental_amount, discount_amount, deposit_amount, status, created_at',
      )
      .in('status', ['CONFIRMED', 'CHECKED_OUT', 'INCIDENT_PROCESSING', 'COMPLETED']);
    if (effectiveBranchId) agReq = agReq.eq('pickup_branch_id', effectiveBranchId);
    if (startBound) agReq = agReq.gte('created_at', startBound);
    if (endBound) agReq = agReq.lte('created_at', endBound);

    let confirmedReq = client
      .from('rental_agreements')
      .select('agreement_id, pickup_branch_id, deposit_amount, status')
      .eq('status', 'CONFIRMED');
    if (effectiveBranchId) confirmedReq = confirmedReq.eq('pickup_branch_id', effectiveBranchId);

    let debtReq = client
      .from('receivable_debts')
      .select(
        'debt_id, debt_type, amount, status, branch_id, created_at, agreement:rental_agreements(pickup_branch_id, return_branch_id)',
      );
    if (startBound) debtReq = debtReq.gte('created_at', startBound);
    if (endBound) debtReq = debtReq.lte('created_at', endBound);

    let txReq = client
      .from('payment_transactions')
      .select(
        'transaction_id, branch_id, transaction_type, payment_method, amount, status, related_transaction_id, created_at',
      )
      .eq('status', 'SUCCESS');
    if (effectiveBranchId) txReq = txReq.eq('branch_id', effectiveBranchId);
    if (startBound) txReq = txReq.gte('created_at', startBound);
    if (endBound) txReq = txReq.lte('created_at', endBound);

    // [NV-06] Phụ thu ghi cho trạm phát sinh, có thể khác trạm thu tiền, nên không lọc theo trạm ở đây
    let surchargeReq = client
      .from('payment_transactions')
      .select(
        'transaction_id, debt_id, branch_id, transaction_type, amount, related_transaction_id, debt:receivable_debts(debt_type, branch_id, agreement:rental_agreements(return_branch_id))',
      )
      .eq('status', 'SUCCESS')
      .in('transaction_type', ['SURCHARGE', 'DEBT_PAYMENT', 'REFUND', 'REVERSAL']);
    if (startBound) surchargeReq = surchargeReq.gte('created_at', startBound);
    if (endBound) surchargeReq = surchargeReq.lte('created_at', endBound);

    const [agRes, confirmedRes, debtsRes, txRes, surchargeRes] = await Promise.all([
      agReq,
      confirmedReq,
      debtReq,
      txReq,
      surchargeReq,
    ]);

    const finErr =
      agRes.error || confirmedRes.error || debtsRes.error || txRes.error || surchargeRes.error;
    if (finErr) {
      throw new InternalServerErrorException(
        `Không thể truy vấn báo cáo tài chính: ${finErr.message}`,
      );
    }

    const agreements: any[] = agRes.data || [];
    const confirmedAgreements: any[] = confirmedRes.data || [];
    const debts: any[] = (debtsRes.data || []).filter((d: any) =>
      effectiveBranchId
        ? d.branch_id === effectiveBranchId ||
          d.agreement?.pickup_branch_id === effectiveBranchId ||
          d.agreement?.return_branch_id === effectiveBranchId
        : true,
    );
    const transactions: any[] = txRes.data || [];
    const surchargeTxs: any[] = surchargeRes.data || [];

    // 1. Rental & Discount Revenue
    let grossRentalRevenue = 0;
    let totalDiscountAmount = 0;
    for (const ag of agreements) {
      grossRentalRevenue += Number(ag.total_rental_amount) || 0;
      totalDiscountAmount += Number(ag.discount_amount) || 0;
    }
    const netRentalRevenue = Math.max(0, grossRentalRevenue - totalDiscountAmount);

    // 2. Cashflow reconciliation by payment method & surcharge revenue (net of REVERSAL)
    const txById = await this.loadOriginalTransactions(client, [...transactions, ...surchargeTxs]);

    let surchargeRevenue = 0;
    for (const tx of surchargeTxs) {
      const originBranchId =
        tx.debt?.branch_id ?? tx.debt?.agreement?.return_branch_id ?? tx.branch_id;
      if (effectiveBranchId && originBranchId !== effectiveBranchId) continue;
      surchargeRevenue += this.surchargeAmount(tx, txById);
    }
    // Có thể âm khi kỳ này chỉ đảo hoặc hoàn khoản thu của kỳ trước; ép về 0 thì cộng các kỳ bị lệch
    surchargeRevenue = Math.round(surchargeRevenue);

    const methodMap = new Map<string, CashflowByMethodItem>();
    for (const item of emptyByMethod()) {
      methodMap.set(item.payment_method, item);
    }

    let totalGrossInflow = 0;
    let totalRefunds = 0;
    let totalReversals = 0;
    let totalNetCollected = 0;

    for (const tx of transactions) {
      const amount = Number(tx.amount) || 0;
      const methodKey = PAYMENT_METHODS.includes(tx.payment_method)
        ? tx.payment_method
        : 'CASH';
      const bucket = methodMap.get(methodKey)!;
      bucket.transaction_count += 1;

      if (INFLOW_TYPES.has(tx.transaction_type)) {
        bucket.gross_inflow += amount;
        bucket.net_amount += amount;
        totalGrossInflow += amount;
        totalNetCollected += amount;
      } else if (tx.transaction_type === 'REFUND') {
        bucket.refund_amount += amount;
        bucket.net_amount -= amount;
        totalRefunds += amount;
        totalNetCollected -= amount;
      } else if (tx.transaction_type === 'REVERSAL') {
        const original = tx.related_transaction_id
          ? txById.get(tx.related_transaction_id)
          : null;
        bucket.reversal_amount += amount;
        totalReversals += amount;

        if (original?.transaction_type === 'REFUND') {
          bucket.net_amount += amount;
          totalNetCollected += amount;
        } else {
          bucket.net_amount -= amount;
          totalNetCollected -= amount;
        }
      }
    }

    // 3. Unapplied Deposits (CONFIRMED agreements not yet checked out/completed)
    const totalUnappliedDeposits = confirmedAgreements.reduce(
      (sum, ag) => sum + (Number(ag.deposit_amount) || 0),
      0,
    );

    // 4. Receivable Debts (UNPAID/OVERDUE vs PAID, separated TRAFFIC_FINE)
    let unpaidTotal = 0;
    let paidTotal = 0;
    let trafficFineUnpaid = 0;
    let trafficFinePaid = 0;

    for (const d of debts) {
      const amt = Number(d.amount) || 0;
      const isTrafficFine = d.debt_type === 'TRAFFIC_FINE';
      if (d.status === 'UNPAID' || d.status === 'OVERDUE') {
        unpaidTotal += amt;
        if (isTrafficFine) trafficFineUnpaid += amt;
      } else if (d.status === 'PAID') {
        paidTotal += amt;
        if (isTrafficFine) trafficFinePaid += amt;
      }
    }

    return {
      branch_id: effectiveBranchId ?? null,
      start_date: startDate ?? null,
      end_date: endDate ?? null,
      revenue: {
        gross_rental_revenue: Math.round(grossRentalRevenue),
        total_discount_amount: Math.round(totalDiscountAmount),
        net_rental_revenue: Math.round(netRentalRevenue),
        surcharge_revenue: surchargeRevenue,
        total_net_revenue: Math.round(netRentalRevenue + surchargeRevenue),
      },
      unapplied_deposits: {
        confirmed_agreements_count: confirmedAgreements.length,
        total_deposit_amount: Math.round(totalUnappliedDeposits),
      },
      debts: {
        unpaid_total: Math.round(unpaidTotal),
        paid_total: Math.round(paidTotal),
        traffic_fine_unpaid: Math.round(trafficFineUnpaid),
        traffic_fine_paid: Math.round(trafficFinePaid),
        other_debts_unpaid: Math.round(unpaidTotal - trafficFineUnpaid),
        other_debts_paid: Math.round(paidTotal - trafficFinePaid),
      },
      cashflow: {
        gross_inflow: Math.round(totalGrossInflow),
        total_refunds: Math.round(totalRefunds),
        total_reversals: Math.round(totalReversals),
        net_collected: Math.round(totalNetCollected),
        by_method: Array.from(methodMap.values()).map((m) => ({
          ...m,
          gross_inflow: Math.round(m.gross_inflow),
          refund_amount: Math.round(m.refund_amount),
          reversal_amount: Math.round(m.reversal_amount),
          net_amount: Math.round(m.net_amount),
        })),
      },
    };
  }
}
