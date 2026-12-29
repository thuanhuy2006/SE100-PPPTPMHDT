import { Logger } from '@nestjs/common';
import type { RealtimeSignal, RealtimeTopic } from '@shared/types';
import { Observable, Subject, filter, map } from 'rxjs';
import { BranchScopedUser, getRestrictedBranchId } from '../auth/branch-scope.helper';

/**
 * ============================================================================
 * REALTIME HUB
 * ============================================================================
 * Sau mỗi lần ghi CSDL, `publishChange` tìm chi nhánh và khách liên quan rồi báo cho các
 * kết nối GET /notifications/stream đang mở. Tín hiệu chỉ nói nhóm dữ liệu nào vừa đổi; web tự
 * gọi lại API cũ nên quyền xem dữ liệu không đổi.
 * Danh sách kết nối nằm trong bộ nhớ: chạy nhiều tiến trình backend thì tiến trình khác
 * không nhận được, web tự làm mới sau tối đa 60 giây.
 * ============================================================================
 */

/** Một bước ghi: đủ `table` cùng khóa trong `match` hoặc `values` là tìm được người nhận. */
export interface ChangedRow {
  table: string;
  match?: Record<string, any>;
  values?: Record<string, any>;
}

interface Change {
  topics: RealtimeTopic[];
  branchIds: Set<string>;
  customerIds: Set<string>;
}

const TOPIC_OF_TABLE: Record<string, RealtimeTopic> = {
  rental_agreements: 'rentals',
  rental_agreement_items: 'rentals',
  incident_reports: 'incidents',
  transfer_orders: 'transfers',
  transfer_order_items: 'transfers',
  customers: 'customers',
  receivable_debts: 'debts',
  payment_transactions: 'payments',
  vehicles: 'vehicles',
  maintenance_records: 'vehicles',
  vehicle_gps: 'gps',
  vehicle_models: 'models',
  branches: 'branches',
  promotions: 'promotions',
  surcharge_policies: 'surcharges',
  staffs: 'staffs',
  system_settings: 'settings',
  audit_logs: 'audit',
};

const CUSTOMER_TOPICS: RealtimeTopic[] = ['rentals', 'debts', 'payments', 'customers'];
/** Không thuộc chi nhánh nào, nhân viên nào cũng xem được. */
const SHARED_TOPICS: RealtimeTopic[] = ['customers', 'models', 'branches', 'promotions', 'surcharges'];
/** Trang chỉ ADMIN được vào. */
const ADMIN_TOPICS: RealtimeTopic[] = ['staffs', 'settings', 'audit'];

const BRANCH_KEYS = [
  'branch_id',
  'pickup_branch_id',
  'return_branch_id',
  'actual_return_branch_id',
  'from_branch_id',
  'to_branch_id',
  'current_branch_id',
];

const logger = new Logger('RealtimeHub');
const changes = new Subject<Change>();

/** Các giá trị chuỗi của những cột `keys`, kể cả điều kiện dạng { in: [...] }. */
function idsOf(rows: ChangedRow[], keys: string[]): string[] {
  const found = new Set<string>();
  for (const row of rows) {
    for (const source of [row.match, row.values]) {
      for (const key of keys) {
        const value = source?.[key];
        for (const id of Array.isArray(value?.in) ? value.in : [value]) {
          if (typeof id === 'string') found.add(id);
        }
      }
    }
  }
  return [...found];
}

async function lookup(client: any, table: string, key: string, rows: ChangedRow[], columns: string) {
  const ids = idsOf(rows, [key]);
  if (ids.length === 0) return;
  const { data, error } = await client.from(table).select(columns).in(key, ids);
  if (error) throw new Error(error.message);
  for (const values of data || []) rows.push({ table, values });
}

/** Báo cho các web đang mở. Không ném lỗi: dữ liệu đã ghi xong, web vẫn tự làm mới định kỳ. */
export async function publishChange(client: any, changed: ChangedRow[]): Promise<void> {
  if (!changes.observed) return;
  const topics = [...new Set(changed.map((row) => TOPIC_OF_TABLE[row.table]).filter(Boolean))];
  if (topics.length === 0) return;

  try {
    // Lần theo khóa ngoại: giao dịch -> công nợ -> hợp đồng -> khách và chi nhánh
    const rows = changed.map(({ table, match, values }) => ({ table, match, values }));
    await lookup(client, 'payment_transactions', 'transaction_id', rows, 'transaction_id, agreement_id, debt_id, branch_id');
    await lookup(client, 'receivable_debts', 'debt_id', rows, 'debt_id, customer_id, agreement_id, branch_id');
    await lookup(client, 'incident_reports', 'incident_id', rows, 'incident_id, agreement_id');
    await lookup(client, 'transfer_orders', 'transfer_order_id', rows, 'transfer_order_id, from_branch_id, to_branch_id');
    await lookup(
      client,
      'rental_agreements',
      'agreement_id',
      rows,
      'agreement_id, customer_id, pickup_branch_id, return_branch_id',
    );
    await lookup(client, 'vehicles', 'vehicle_id', rows, 'vehicle_id, current_branch_id');
    changes.next({
      topics,
      branchIds: new Set(idsOf(rows, BRANCH_KEYS)),
      customerIds: new Set(idsOf(rows, ['customer_id'])),
    });
  } catch (err: any) {
    logger.warn(`Không phát được tín hiệu realtime: ${err?.message || err}`);
  }
}

/** Tín hiệu mà một người dùng được nhận: khách theo mã khách, nhân viên theo chi nhánh, ADMIN nhận tất cả. */
export function signalsFor(user: BranchScopedUser): Observable<RealtimeSignal> {
  const branchId = getRestrictedBranchId(user);
  const topicsFor = (change: Change): RealtimeTopic[] => {
    if (user.role === 'CUSTOMER') {
      return change.customerIds.has(user.profile?.id ?? '')
        ? change.topics.filter((topic) => CUSTOMER_TOPICS.includes(topic))
        : [];
    }
    if (!branchId) return change.topics;
    const inBranch = change.branchIds.has(branchId);
    return change.topics.filter(
      (topic) => SHARED_TOPICS.includes(topic) || (inBranch && !ADMIN_TOPICS.includes(topic)),
    );
  };
  return changes.pipe(
    map((change) => ({ topics: topicsFor(change) })),
    filter((signal) => signal.topics.length > 0),
  );
}
