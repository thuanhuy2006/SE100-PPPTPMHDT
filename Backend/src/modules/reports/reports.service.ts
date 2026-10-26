import { Injectable, NotImplementedException } from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';

/**
 * ============================================================================
 * REPORTS SERVICE
 * ============================================================================
 * Assigned to: SANG
 * Domain: Admin Dashboard KPIs & Revenue Analytics
 * ============================================================================
 */
@Injectable()
export class ReportsService {
  constructor(private supabaseService: SupabaseService) {}

  /**
   * TODO [REPORT-01] Get high-level KPI dashboard metrics
   * Assigned to: SANG
   *
   * Objective:
   * Provide overview metrics for the Admin Dashboard.
   *
   * Steps:
   * 1. Query `vehicles` table to get:
   *    - `total_vehicles`
   *    - `rented_vehicles` (status = 'RENTED')
   *    - `available_vehicles` (status = 'AVAILABLE')
   *    - `maintenance_vehicles` (status = 'MAINTENANCE')
   * 2. Query `rental_agreements` table to get active agreements count (status IN ('CONFIRMED', 'CHECKED_OUT')).
   * 3. Compute `utilization_rate = (rented_vehicles / total_vehicles) * 100`.
   * 4. Return summary payload.
   */
  async getDashboardSummary(): Promise<any> {
    throw new NotImplementedException('TODO [REPORT-01]: Implement getDashboardSummary');
  }

  /**
   * TODO [REPORT-02] Revenue aggregation grouped by branch
   * Assigned to: SANG
   *
   * Objective:
   * Aggregate successful payments across rental branches within an optional date range.
   *
   * Steps:
   * 1. Query table `payment_transactions` with `status = 'SUCCESS'` and `transaction_type != 'REFUND'`.
   * 2. Filter by `startDate` and `endDate` if provided.
   * 3. Group and sum `amount` by `branch_id`.
   * 4. Join `branches` to display `branch_name`.
   * 5. Return breakdown array.
   */
  async getRevenueByBranch(startDate?: string, endDate?: string): Promise<any> {
    throw new NotImplementedException('TODO [REPORT-02]: Implement getRevenueByBranch');
  }
}
