import { adminApiClient } from './api-client';
import type {
  DashboardSummaryResponse,
  FinanceReportResponse,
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


export async function fetchDashboardSummary(): Promise<DashboardSummaryResponse> {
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

  // Gửi mốc giờ đầy đủ để không lệch ngày giữa giờ UTC của database và giờ Việt Nam
  const params = new URLSearchParams({
    startDate: new Date(`${dates[0]}T00:00:00+07:00`).toISOString(),
    endDate: new Date(now).toISOString(),
  });
  const rows = await adminApiClient<{ date: string; net_revenue: number }[]>(
    `/reports/revenue-by-day?${params}`,
  );
  for (const row of rows) byDate.set(row.date, Number(row.net_revenue) || 0);

  return dates.map((date) => ({ date, amount: byDate.get(date) || 0 }));
}

/**
 * [FE-ADMIN-09] GET /reports/operations — lấp đầy bãi, khai thác theo dòng xe, điều chuyển, bảo dưỡng gara ngoài.
 */
export async function fetchOperationsReport(
  filters: ReportFilters = {},
): Promise<OperationsReportResponse> {
  return adminApiClient<OperationsReportResponse>(`/reports/operations${reportQuery(filters)}`);
}

/**
 * [FE-ADMIN-09] GET /reports/finance — doanh thu thuần, phụ thu, khuyến mãi, cọc chưa cấn trừ,
 * công nợ (tách phạt nguội), dòng tiền theo phương thức đã trừ REVERSAL.
 */
export async function fetchFinanceReport(filters: ReportFilters = {}): Promise<FinanceReportResponse> {
  return adminApiClient<FinanceReportResponse>(`/reports/finance${reportQuery(filters)}`);
}
