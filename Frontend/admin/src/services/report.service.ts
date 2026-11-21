/**
 * ============================================================================
 * REPORT & ANALYTICS SERVICE
 * ============================================================================
 * Connects to NestJS Reports Controller (/api/v1/reports).
 * Supplies real-time operational KPIs and revenue analytics for dashboards.
 * ============================================================================
 */

import { adminApiClient } from './api-client';
import type { DashboardSummaryResponse, RevenueByBranchResponse } from '@shared/types';

/**
 * Lấy các chỉ số KPI vận hành tổng quan cho Bảng điều khiển
 */
export async function fetchDashboardSummary(): Promise<DashboardSummaryResponse> {
  return adminApiClient<DashboardSummaryResponse>('/reports/dashboard');
}

/**
 * Lấy báo cáo phân bổ doanh thu theo từng chi nhánh trạm
 */
export async function fetchRevenueByBranch(
  startDate?: string,
  endDate?: string,
): Promise<RevenueByBranchResponse[]> {
  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const qs = params.toString();
  return adminApiClient<RevenueByBranchResponse[]>(`/reports/revenue-by-branch${qs ? `?${qs}` : ''}`);
}

