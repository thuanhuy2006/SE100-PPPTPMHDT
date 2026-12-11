import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import type { DashboardSummaryResponse, RevenueByBranchResponse } from '@shared/types';
import { BranchScopedUser, getRestrictedBranchId } from '../../core/auth/branch-scope.helper';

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
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        // 1. Query live vehicles count and statuses
        let vehicleQuery = client.from('vehicles').select('status');
        if (scopedBranchId) {
          vehicleQuery = vehicleQuery.eq('current_branch_id', scopedBranchId);
        }
        const { data: vehicles, error: vError } = await vehicleQuery;

        // 2. Query active agreements count
        let agQuery = client
          .from('rental_agreements')
          .select('*', { count: 'exact', head: true })
          .in('status', ['CONFIRMED', 'CHECKED_OUT']);
        if (scopedBranchId) {
          agQuery = agQuery.eq('pickup_branch_id', scopedBranchId);
        }
        const { count: activeAgreementsCount, error: agError } = await agQuery;

        const total = !vError && vehicles ? vehicles.length : 0;
        const rented =
          !vError && vehicles
            ? vehicles.filter((v: any) => v.status === 'RENTED').length
            : 0;
        const activeAgreements =
          !agError && activeAgreementsCount !== null ? activeAgreementsCount : 0;
        const utilizationRate =
          total > 0 ? Math.round((rented / total) * 100) : 0;

        return {
          total_vehicles: total,
          rented_vehicles: rented,
          active_agreements: activeAgreements,
          utilization_rate: utilizationRate,
        };
      }
    } catch (e: any) {
      console.warn('⚠️ [ReportsService.getDashboardSummary] Exception:', e.message);
    }

    return {
      total_vehicles: 0,
      rented_vehicles: 0,
      active_agreements: 0,
      utilization_rate: 0,
    };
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
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        let branchQuery = client.from('branches').select('branch_id, branch_name');
        if (scopedBranchId) {
          branchQuery = branchQuery.eq('branch_id', scopedBranchId);
        }
        const { data: branches, error: bError } = await branchQuery;

        if (!bError && branches && branches.length > 0) {
          let query = client
            .from('rental_agreements')
            .select('pickup_branch_id, total_rental_amount, status, created_at')
            .in('status', ['CONFIRMED', 'CHECKED_OUT', 'COMPLETED']);

          if (scopedBranchId) query = query.eq('pickup_branch_id', scopedBranchId);
          if (startDate) query = query.gte('created_at', startDate);
          if (endDate) query = query.lte('created_at', endDate);

          const { data: agreements, error: agError } = await query;
          const revenueMap = new Map<string, number>();
          if (!agError && agreements) {
            for (const item of agreements) {
              const bId = item.pickup_branch_id;
              const amount = Number(item.total_rental_amount) || 0;
              revenueMap.set(bId, (revenueMap.get(bId) || 0) + amount);
            }
          }

          return branches.map((b: any) => ({
            branch_id: b.branch_id,
            branch_name: b.branch_name,
            total_revenue: revenueMap.get(b.branch_id) || 0,
          }));
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [ReportsService.getRevenueByBranch] Exception:', e.message);
    }

    return [];
  }
}
