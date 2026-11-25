import { adminApiClient } from './api-client';
import { IS_DEMO_MODE, loadDemoDb } from './demo-store';
import type { DashboardSummaryResponse, RevenueByBranchResponse } from '@shared/types';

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

export async function fetchRevenueByBranch(
  startDate?: string,
  endDate?: string,
): Promise<RevenueByBranchResponse[]> {
  if (IS_DEMO_MODE) {
    const db = loadDemoDb();
    const revenueMap = new Map<string, number>();
    for (const ag of db.agreements) {
      if (!['CONFIRMED', 'CHECKED_OUT', 'COMPLETED'].includes(ag.status)) continue;
      if (startDate && ag.created_at < startDate) continue;
      if (endDate && ag.created_at > endDate) continue;
      const amount = Number(ag.total_rental_amount) - Number(ag.discount_amount || 0);
      revenueMap.set(
        ag.pickup_branch_id,
        (revenueMap.get(ag.pickup_branch_id) || 0) + Math.max(0, amount),
      );
    }
    return db.branches.map((b) => ({
      branch_id: b.branch_id,
      branch_name: b.branch_name,
      total_revenue: revenueMap.get(b.branch_id) || 0,
    }));
  }

  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const qs = params.toString();
  return adminApiClient<RevenueByBranchResponse[]>(`/reports/revenue-by-branch${qs ? `?${qs}` : ''}`);
}
