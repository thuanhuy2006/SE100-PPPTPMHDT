'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { fetchAuditLogs, fetchStaffs } from '@/services/settings.service';
import { fetchBranches } from '@/services/branch.service';
import { fetchVehicles } from '@/services/fleet.service';
import { AlertBanner } from '@/components/AlertBanner';
import { useToast } from '@/components/ToastProvider';
import {
  AGREEMENT_STATUS_META,
  DEBT_STATUS_META,
  DEBT_TYPE_META,
  PAYMENT_METHOD_LABELS,
  ROLE_META,
  TRANSACTION_STATUS_META,
  TRANSACTION_TYPE_META,
  VEHICLE_STATUS_META,
} from '@/lib/labels';
import type { AuditAction, AuditEntityType, AuditLog, AuditLogPage, Staff, UserRole } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

const PAGE_SIZE = 20;

const ACTION_LABELS: Record<AuditAction, string> = {
  HANDOVER_VEHICLE: 'Giao xe cho khách',
  RETURN_VEHICLE: 'Nhận trả xe',
  COLLECT_PAYMENT: 'Thu tiền',
  REFUND_PAYMENT: 'Hoàn tiền',
  REVERSE_PAYMENT: 'Đảo giao dịch',
  RECOVER_VEHICLE: 'Ghi nhận tìm thấy xe',
  CANCEL_DEBT: 'Hủy khoản nợ nhập sai',
  UPDATE_MODEL_PRICE: 'Đổi giá dòng xe',
  CREATE_SURCHARGE_POLICY: 'Thêm biểu phí',
  UPDATE_SURCHARGE_POLICY: 'Sửa biểu phí',
  DISABLE_SURCHARGE_POLICY: 'Ngưng biểu phí',
  UPDATE_SETTINGS: 'Đổi cấu hình hệ thống',
};

const ENTITY_LABELS: Record<AuditEntityType, string> = {
  RENTAL_AGREEMENT: 'Hợp đồng',
  RECEIVABLE_DEBT: 'Công nợ',
  PAYMENT_TRANSACTION: 'Giao dịch thanh toán',
  VEHICLE: 'Xe vật lý',
  VEHICLE_MODEL: 'Dòng xe',
  SURCHARGE_POLICY: 'Biểu phí',
  SYSTEM_SETTINGS: 'Cấu hình',
};

/** Nhãn từng trường, cũng là thứ tự hiển thị. */
const FIELD_LABELS: Record<string, string> = {
  status: 'Trạng thái',
  transaction_type: 'Loại giao dịch',
  payment_method: 'Phương thức',
  agreement_id: 'Hợp đồng',
  debt_id: 'Khoản công nợ',
  related_transaction_id: 'Giao dịch gốc',
  provider_transaction_id: 'Mã giao dịch cổng/ngân hàng',
  provider_message: 'Phản hồi VNPAY',
  vnpay_checked: 'Đã kiểm tra VNPAY',
  reason: 'Lý do',
  remaining_amount: 'Tiền thuê còn thiếu',
  rent_collected: 'Tiền thuê thu tại quầy',
  late_hours: 'Số giờ trễ',
  originals_verified_at: 'Đối chiếu giấy tờ gốc lúc',
  items: 'Xe trong giao dịch',
  vehicle_id: 'Xe',
  checkout_odometer: 'ODO lúc giao',
  checkin_odometer: 'ODO lúc nhận',
  odometer: 'Số ODO',
  incident_id: 'Biên bản sự cố',
  cancelled_compensation: 'Bồi thường đã hủy',
  refund_amount: 'Tiền hoàn',
  late_fee: 'Phí trễ',
  charges: 'Phụ thu',
  heavy_damage: 'Hư hỏng nặng',
  debts: 'Công nợ phát sinh',
  debt_type: 'Loại nợ',
  amount: 'Số tiền',
  violation_code: 'Mã vi phạm',
  cancel_reason: 'Lý do hủy',
  model_name: 'Dòng xe',
  daily_rent_price: 'Giá thuê ngày',
  policy_code: 'Mã biểu phí',
  policy_name: 'Tên khoản phụ thu',
  category: 'Loại biểu phí',
  charge_type: 'Cách tính',
  branch_id: 'Áp dụng tại',
  is_active: 'Đang áp dụng',
  description: 'Mô tả',
  deposit_rate_percent: 'Tỷ lệ cọc (%)',
  booking_hold_minutes: 'Thời gian giữ chỗ (phút)',
  buffer_days: 'Số ngày đệm',
  late_grace_hours: 'Ân hạn trả trễ (giờ)',
  overdue_incident_hours: 'Mở hồ sơ sự cố khi quá hạn (giờ)',
  debt_due_days: 'Hạn trả công nợ (ngày)',
  traffic_fine_processing_fee: 'Phí xử lý phạt nguội',
};

const MONEY_FIELDS = new Set([
  'remaining_amount',
  'rent_collected',
  'late_fee',
  'daily_rent_price',
  'traffic_fine_processing_fee',
  'cancelled_compensation',
  'refund_amount',
]);

const VALUE_LABELS: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries({
      ...AGREEMENT_STATUS_META,
      ...DEBT_STATUS_META,
      ...DEBT_TYPE_META,
      ...VEHICLE_STATUS_META,
      ...TRANSACTION_TYPE_META,
      ...TRANSACTION_STATUS_META,
    }).map(([k, v]) => [k, v.label]),
  ),
  ...PAYMENT_METHOD_LABELS,
  ACCESSORY: 'Phụ kiện',
  CLEANING: 'Vệ sinh',
  DAMAGE: 'Hư hỏng',
  FIXED_AMOUNT: 'Số tiền cố định',
  PERCENT_DAILY_PRICE: 'Phần trăm giá thuê ngày',
};

type Data = Record<string, unknown>;
/** Tên chi nhánh và biển số theo ID, vì nhật ký chỉ lưu ID. */
type Names = Record<string, string>;

const shortId = (id: unknown) => `#${String(id).slice(0, 8).toUpperCase()}`;
const vnd = (value: unknown) => `${Number(value).toLocaleString('vi-VN')} đ`;

/** Bỏ mã nội bộ của hạng mục; trường lạ xếp cuối. */
function orderedKeys(data: Data): string[] {
  const order = Object.keys(FIELD_LABELS);
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return Object.keys(data)
    .filter((key) => key !== 'item_id')
    .sort((a, b) => rank(a) - rank(b));
}

/** `parent` là bản ghi chứa trường này: đơn vị của "Số tiền" trong biểu phí tùy cách tính. */
function formatValue(key: string, value: unknown, parent: Data, names: Names): string {
  if (key === 'branch_id' && !value) return 'Mọi trạm';
  if (value === null || value === undefined || value === '') return 'Không có';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (Array.isArray(value)) {
    if (value.length === 0) return 'Không có';
    return value
      .map((v) => (typeof v === 'object' && v !== null ? describe(v as Data, names) : String(v)))
      .join('\n');
  }
  if (typeof value === 'object') return describe(value as Data, names);
  if (key === 'amount') return parent.charge_type === 'PERCENT_DAILY_PRICE' ? `${value}%` : vnd(value);
  if (MONEY_FIELDS.has(key)) return vnd(value);
  if (key.endsWith('_id')) return names[String(value)] || shortId(value);
  if (typeof value === 'number') return value.toLocaleString('vi-VN');
  return VALUE_LABELS[String(value)] || String(value);
}

function describe(data: Data, names: Names): string {
  return orderedKeys(data)
    .map((key) => `${FIELD_LABELS[key] || key}: ${formatValue(key, data[key], data, names)}`)
    .join(' · ');
}

/** Dòng xe và biểu phí có tên trong nhật ký; đối tượng khác chỉ có mã. */
function entityName(log: AuditLog): string {
  const data = log.after_data || log.before_data || {};
  const name = data.model_name || data.policy_code;
  return name ? String(name) : log.entity_id ? shortId(log.entity_id) : '';
}

function ChangeTable({ before, after, names }: { before: Data | null; after: Data | null; names: Names }) {
  const keys = orderedKeys({ ...before, ...after });
  const cell = (data: Data | null, key: string) =>
    data && key in data ? formatValue(key, data[key], data, names) : '';
  return (
    <table className="w-full table-fixed text-left text-xs bg-canvas border border-hairline">
      <thead className="text-muted border-b border-hairline">
        <tr>
          <th className="px-3 py-2 font-medium w-[28%]">Mục</th>
          <th className="px-3 py-2 font-medium w-[28%]">Trước</th>
          <th className="px-3 py-2 font-medium">Sau</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-hairline align-top">
        {keys.map((key) => {
          const [from, to] = [cell(before, key), cell(after, key)];
          return (
            <tr key={key}>
              <td className="px-3 py-2 text-muted">{FIELD_LABELS[key] || key}</td>
              <td className="px-3 py-2 text-body whitespace-pre-line break-words">{from}</td>
              <td className={`px-3 py-2 whitespace-pre-line break-words ${from !== to ? 'text-ink font-medium' : 'text-body'}`}>
                {to}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const filterCls = 'h-9 px-2 border border-hairline rounded-sm text-xs text-ink bg-canvas';

export default function AuditLogsPage() {
  const toast = useToast();
  const [action, setAction] = useState<AuditAction | ''>('');
  const [actorId, setActorId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const [result, setResult] = useState<AuditLogPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [staffs, setStaffs] = useState<Staff[]>([]);
  const [names, setNames] = useState<Names>({});

  useEffect(() => {
    Promise.all([fetchStaffs(), fetchBranches(), fetchVehicles()])
      .then(([staffList, branches, vehicles]) => {
        setStaffs(staffList);
        setNames({
          ...Object.fromEntries(branches.map((b) => [b.branch_id, b.branch_name])),
          ...Object.fromEntries(vehicles.map((v) => [v.vehicle_id, v.license_plate])),
        });
      })
      .catch((err: any) => toast.error('Không tải được tên nhân viên, chi nhánh và xe', err.message));
  }, []);

  const query = {
    action: action || undefined,
    actor_id: actorId || undefined,
    from: from || undefined,
    to: to || undefined,
    page,
    limit: PAGE_SIZE,
  };
  const currentQuery = useRef('');
  currentQuery.current = JSON.stringify(query);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setLoadError(null);
    fetchAuditLogs(query)
      .then((res) => !stale && setResult(res))
      .catch((err: any) => {
        if (stale) return;
        setResult(null);
        setLoadError(err.message || 'Lỗi không xác định');
      })
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [action, actorId, from, to, page, reloadKey]);

  useLiveRefresh(
    ['audit'],
    async () => {
      const asked = JSON.stringify(query);
      const res = await fetchAuditLogs(query);
      if (asked === currentQuery.current) setResult(res);
    },
    loading,
  );

  /** Đổi bộ lọc thì về trang đầu, nếu không có thể rơi vào trang không còn dòng nào. */
  const filterBy = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setPage(1);
  };

  const total = result?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilter = !!(action || actorId || from || to);

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">Nhật ký thao tác</h1>
          <p className="text-sm text-muted mt-0.5">
            Người làm, thời điểm, giá trị trước và sau của các thao tác quan trọng
          </p>
        </div>
        <button
          onClick={() => setReloadKey((k) => k + 1)}
          className="h-10 px-3 shrink-0 whitespace-nowrap rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      <div className="flex flex-wrap items-end gap-3 text-xs">
        <label className="flex flex-col gap-1 text-muted">
          Thao tác
          <select
            value={action}
            onChange={(e) => filterBy(setAction)(e.target.value as AuditAction | '')}
            className={filterCls}
          >
            <option value="">Tất cả</option>
            {(Object.keys(ACTION_LABELS) as AuditAction[]).map((key) => (
              <option key={key} value={key}>
                {ACTION_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-muted">
          Người làm
          <select value={actorId} onChange={(e) => filterBy(setActorId)(e.target.value)} className={filterCls}>
            <option value="">Tất cả</option>
            {staffs.map((s) => (
              <option key={s.staff_id} value={s.staff_id}>
                {s.full_name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-muted">
          Từ ngày
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => filterBy(setFrom)(e.target.value)}
            className={filterCls}
          />
        </label>
        <label className="flex flex-col gap-1 text-muted">
          Đến ngày
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => filterBy(setTo)(e.target.value)}
            className={filterCls}
          />
        </label>
        {hasFilter && (
          <button
            onClick={() => {
              setAction('');
              setActorId('');
              setFrom('');
              filterBy(setTo)('');
            }}
            className="h-9 px-3 text-ink hover:underline"
          >
            Bỏ lọc
          </button>
        )}
      </div>

      {loadError && (
        <AlertBanner variant="danger" title="Không tải được nhật ký">
          {loadError}
        </AlertBanner>
      )}

      {result && (
        <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
                <tr>
                  <th className="px-3 py-3 whitespace-nowrap">Thời điểm</th>
                  <th className="px-3 py-3 whitespace-nowrap">Người làm</th>
                  <th className="px-3 py-3 whitespace-nowrap">Thao tác</th>
                  <th className="px-3 py-3 whitespace-nowrap">Đối tượng</th>
                  <th className="px-3 py-3 whitespace-nowrap text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-hairline text-xs ${loading ? 'opacity-60' : ''}`}>
                {result.items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-muted">
                      {hasFilter ? 'Không có thao tác nào khớp bộ lọc' : 'Chưa có thao tác nào được ghi'}
                    </td>
                  </tr>
                )}
                {result.items.map((log) => {
                  const open = openId === log.log_id;
                  return (
                    <React.Fragment key={log.log_id}>
                      <tr className="hover:bg-surface-soft/60 transition-colors">
                        <td className="px-3 py-3 whitespace-nowrap tabular-nums text-ink">
                          {new Date(log.created_at).toLocaleString('vi-VN')}
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-medium text-ink">{log.actor_name}</div>
                          {log.actor_role && (
                            <div className="text-[11px] text-subtle">
                              {ROLE_META[log.actor_role as UserRole]?.label || log.actor_role}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-ink">{ACTION_LABELS[log.action] || log.action}</td>
                        <td className="px-3 py-3 text-ink">
                          {ENTITY_LABELS[log.entity_type] || log.entity_type}{' '}
                          <span className="text-muted">{entityName(log)}</span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            onClick={() => setOpenId(open ? null : log.log_id)}
                            aria-expanded={open}
                            className="h-8 px-2.5 rounded-sm border border-hairline text-ink inline-flex items-center gap-1 hover:bg-surface-soft"
                          >
                            {open ? 'Thu gọn' : 'Xem'}
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={5} className="px-3 pb-4 pt-1 bg-surface-soft/60">
                            <ChangeTable before={log.before_data} after={log.after_data} names={names} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-3 px-3 py-3 border-t border-hairline text-xs text-muted">
            <span>{total.toLocaleString('vi-VN')} thao tác</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => p - 1)}
                disabled={page <= 1 || loading}
                aria-label="Trang trước"
                className="w-8 h-8 rounded-sm border border-hairline inline-flex items-center justify-center text-ink disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="tabular-nums">
                Trang {page}/{totalPages}
              </span>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={page >= totalPages || loading}
                aria-label="Trang sau"
                className="w-8 h-8 rounded-sm border border-hairline inline-flex items-center justify-center text-ink disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
