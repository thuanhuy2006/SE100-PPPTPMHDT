import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import { publishChange } from '../realtime/realtime-hub';

/**
 * ============================================================================
 * ATOMIC WRITE PLAN
 * ============================================================================
 * Các nghiệp vụ nhiều bước (huỷ hợp đồng, nhận xe trả, xử lý sự cố) tính sẵn một
 * "kế hoạch ghi" rồi gửi một lần cho RPC `fn_apply_write_plan` (migration 011),
 * chạy trong MỘT transaction Postgres: một bước lỗi thì rollback toàn bộ.
 *
 * Nếu DB chưa áp migration 011 (RPC chưa tồn tại) thì chạy tuần tự như trước,
 * vẫn giữ các điều kiện chặn `min_rows` nhưng KHÔNG rollback được khi lỗi giữa chừng.
 * Vì vậy bước "chặn" (vd. giành quyền nhận xe của item) luôn đặt đầu kế hoạch.
 * ============================================================================
 */

export type WritePlanTable =
  | 'rental_agreements'
  | 'rental_agreement_items'
  | 'vehicles'
  | 'receivable_debts'
  | 'payment_transactions'
  | 'customers'
  | 'incident_reports'
  | 'maintenance_records'
  /** Cần migration 013 (BE1-12). */
  | 'transfer_orders'
  | 'transfer_order_items'
  /** Cần migration 019 (BE1-24). Bảng phụ: DB chưa có thì bước ghi bảng này được bỏ qua. */
  | 'rental_item_vehicle_history'
  /** Cần migration 021 (NV-06). */
  | 'vehicle_models'
  | 'surcharge_policies'
  | 'system_settings'
  | 'audit_logs';

/**
 * [BE1-24] Bảng chỉ lưu lịch sử phụ. Nếu DB chưa áp migration tạo bảng (hoặc chưa cho phép
 * fn_apply_write_plan ghi bảng), kế hoạch được chạy lại không có các bước ghi bảng này thay vì
 * làm hỏng cả nghiệp vụ chính (ví dụ đổi xe).
 */
export const OPTIONAL_WRITE_PLAN_TABLES: ReadonlyArray<WritePlanTable> = ['rental_item_vehicle_history'];
const warnedOptionalTables = new Set<string>();

function missingOptionalTable(message: string): string | null {
  for (const table of OPTIONAL_WRITE_PLAN_TABLES) {
    if (
      message.includes(`table ${table} is not allowed`) ||
      message.includes(`relation "${table}" does not exist`) ||
      message.includes(`relation "public.${table}" does not exist`) ||
      (message.includes(table) && message.includes('schema cache'))
    ) {
      return table;
    }
  }
  return null;
}

function warnOptionalTable(table: string): void {
  if (warnedOptionalTables.has(table)) return;
  warnedOptionalTables.add(table);
  logger.warn(`Bảng ${table} chưa có trên DB (chưa áp migration 019) -> bỏ qua bước ghi lịch sử`);
}

export type WritePlanFilter =
  | string
  | number
  | boolean
  | null
  | { in: Array<string | number> }
  | { neq: string | number };

export type WritePlanOp =
  | {
      op: 'update';
      table: WritePlanTable;
      match: Record<string, WritePlanFilter>;
      values: Record<string, any>;
      /** Khớp ít dòng hơn số này thì huỷ cả kế hoạch (409 Conflict). */
      min_rows?: number;
      label?: string;
    }
  | {
      op: 'insert';
      table: WritePlanTable;
      values: Record<string, any>;
    };

export const WRITE_PLAN_RPC = 'fn_apply_write_plan';

const logger = new Logger('WritePlan');
let warnedMissingRpc = false;

function isMissingRpc(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const message = String(error.message || '');
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    message.includes('Could not find the function') ||
    message.includes(`function public.${WRITE_PLAN_RPC}`)
  );
}

function toHttpError(message: string): Error {
  if (message.includes('WRITE_PLAN_GUARD')) {
    return new ConflictException(
      'Dữ liệu đã thay đổi trong lúc xử lý (có thể thao tác này vừa được thực hiện), không có gì được ghi thêm',
    );
  }
  return new BadRequestException(`Không ghi được dữ liệu: ${message}`);
}

function stripUndefined(values: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
}

/**
 * Chạy kế hoạch ghi trong một transaction (qua RPC). Trả về kết quả từng bước:
 * insert -> bản ghi vừa tạo, update -> { rows }.
 */
export async function applyWritePlan(client: any, ops: WritePlanOp[]): Promise<any[]> {
  const cleaned = ops.map((op) => ({ ...op, values: stripUndefined(op.values) })) as WritePlanOp[];
  if (cleaned.length === 0) return [];

  if (typeof client?.rpc === 'function') {
    const { data, error } = await client.rpc(WRITE_PLAN_RPC, { p_ops: cleaned });
    if (!error) {
      void publishChange(client, cleaned);
      return Array.isArray(data) ? data : [];
    }
    const optionalTable = missingOptionalTable(String(error.message || error));
    if (optionalTable && cleaned.some((op) => op.table === optionalTable)) {
      // Transaction trước đã rollback toàn bộ: chạy lại kế hoạch không có bảng phụ
      warnOptionalTable(optionalTable);
      return applyWritePlan(
        client,
        cleaned.filter((op) => op.table !== optionalTable),
      );
    }
    if (!isMissingRpc(error)) {
      throw toHttpError(String(error.message || error));
    }
    if (!warnedMissingRpc) {
      warnedMissingRpc = true;
      logger.warn(
        `RPC ${WRITE_PLAN_RPC} chưa có trên DB (chưa áp migration 011) -> ghi tuần tự, không có rollback`,
      );
    }
  }

  const results = await applySequentially(client, cleaned);
  void publishChange(client, cleaned);
  return results;
}

async function applySequentially(client: any, ops: WritePlanOp[]): Promise<any[]> {
  const results: any[] = [];

  for (const op of ops) {
    if (op.op === 'insert') {
      const { data, error } = await client.from(op.table).insert(op.values).select().single();
      if (error && OPTIONAL_WRITE_PLAN_TABLES.includes(op.table) && missingOptionalTable(String(error.message || error))) {
        warnOptionalTable(op.table);
        results.push(null);
        continue;
      }
      if (error) throw toHttpError(String(error.message || error));
      results.push(data);
      continue;
    }

    let query = client.from(op.table).update(op.values);
    for (const [column, filter] of Object.entries(op.match)) {
      if (filter === null) {
        query = query.is(column, null);
      } else if (typeof filter === 'object' && 'in' in filter) {
        query = query.in(column, filter.in);
      } else if (typeof filter === 'object' && 'neq' in filter) {
        query = query.neq(column, filter.neq);
      } else {
        query = query.eq(column, filter);
      }
    }

    if (op.min_rows && op.min_rows > 0) {
      const { data, error } = await query.select();
      if (error) throw toHttpError(String(error.message || error));
      const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
      if (rows < op.min_rows) {
        throw toHttpError(`WRITE_PLAN_GUARD: ${op.label || 'update'} on ${op.table}`);
      }
      results.push({ rows });
    } else {
      const { error } = await query;
      if (error) throw toHttpError(String(error.message || error));
      results.push({ rows: null });
    }
  }

  return results;
}

/** Chỉ dùng trong test. */
export function __resetWritePlanWarning(): void {
  warnedMissingRpc = false;
  warnedOptionalTables.clear();
}
