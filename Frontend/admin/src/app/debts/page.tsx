'use client';

import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  Search,
  CheckCircle,
  Radar,
  DollarSign,
  ShieldAlert,
  Plus,
  Pencil,
  Trash2,
  X,
  ExternalLink,
} from 'lucide-react';
import {
  fetchDebts,
  fetchDebtSummary,
  settleDebt,
  createDebt,
  updateDebt,
  deleteDebt,
  scanTrafficFines,
  type HydratedDebt,
} from '@/services/debt.service';
import { fetchCustomers } from '@/services/customer.service';
import { DEBT_TYPE_META, StatusBadge } from '@/lib/labels';
import ConfirmModal from '@/components/ConfirmModal';
import Modal from '@/components/Modal';
import RowActionMenu from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import { getAdminUser } from '@/services/api-client';
import type { Customer, DebtType, PaymentMethod, TrafficFineScanResult, UserRole } from '@shared/types';

export default function DebtsAdminPage() {
  const toast = useToast();
  const [debts, setDebts] = useState<HydratedDebt[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [summary, setSummary] = useState<{ total_unpaid_amount: number; count: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNPAID' | 'PAID'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [scanningFines, setScanningFines] = useState(false);
  const [scanPlate, setScanPlate] = useState('');
  const [scanResult, setScanResult] = useState<(TrafficFineScanResult & { at: string; plate?: string }) | null>(null);
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('CASH');
  const [settling, setSettling] = useState(false);
  const [role, setRole] = useState<UserRole>('STAFF');
  const isManagerUp = role === 'ADMIN' || role === 'MANAGER';

  useEffect(() => {
    setRole((getAdminUser()?.role as UserRole) || 'STAFF');
  }, []);

  const [settleTarget, setSettleTarget] = useState<HydratedDebt | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HydratedDebt | null>(null);

  // Create / Edit Debt Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<HydratedDebt | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [debtType, setDebtType] = useState<DebtType>('DAMAGE_COMPENSATION');
  const [amount, setAmount] = useState(200000);
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [debtList, debtSummary, custList] = await Promise.all([
        fetchDebts(undefined, statusFilter === 'ALL' ? undefined : statusFilter),
        fetchDebtSummary(),
        fetchCustomers(),
      ]);
      setDebts(debtList || []);
      setSummary(debtSummary);
      setCustomers(custList || []);
    } catch (err: any) {
      toast.error('Lỗi tải danh sách công nợ', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [statusFilter]);

  const openCreateModal = () => {
    setEditing(null);
    setCustomerId(customers[0]?.customer_id || '');
    setDebtType('DAMAGE_COMPENSATION');
    setAmount(200000);
    setDueDate(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
    setDescription('');
    setModalOpen(true);
  };

  const openEditModal = (d: HydratedDebt) => {
    setEditing(d);
    setCustomerId(d.customer_id);
    setDebtType(d.debt_type);
    setAmount(Number(d.amount));
    setDueDate(d.due_date ? d.due_date.slice(0, 10) : '');
    setDescription(d.description || '');
    setModalOpen(true);
  };

  const handleSaveDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || amount <= 0) return;
    setSaving(true);
    try {
      if (editing) {
        await updateDebt(editing.debt_id, {
          debt_type: debtType,
          amount: Number(amount),
          due_date: dueDate || undefined,
          description: description.trim() || undefined,
        });
        toast.success('Đã cập nhật khoản công nợ');
      } else {
        await createDebt({
          customer_id: customerId,
          debt_type: debtType,
          amount: Number(amount),
          due_date: dueDate || undefined,
          description: description.trim() || undefined,
        });
        toast.success('Đã ghi nhận khoản công nợ mới', 'Khách hàng sẽ tự động bị tạm khóa đến khi tất toán.');
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu công nợ', err.message);
    } finally {
      setSaving(false);
    }
  };

  // [FE-ADMIN-08] POST /debts/scan-traffic-fines (co the loc 1 bien so)
  const handleAutoScanFines = async () => {
    setScanningFines(true);
    try {
      const plate = scanPlate.trim() || undefined;
      const res = await scanTrafficFines(plate);
      setScanResult({ ...res, at: new Date().toISOString(), plate });
      const summaryText = `Đã quét ${res.scannedVehicles} xe, phát hiện ${res.violationsFound} vi phạm, tạo ${res.debtsCreated} công nợ mới.`;
      if (res.debtsCreated > 0) {
        toast.warning('Phát hiện vi phạm phạt nguội mới', summaryText);
      } else {
        toast.info('Hoàn tất quét phạt nguội', summaryText);
      }
      loadData();
    } catch (err: any) {
      toast.error('Lỗi quét phạt nguội', err.message);
    } finally {
      setScanningFines(false);
    }
  };

  const handleConfirmSettle = async () => {
    if (!settleTarget) return;
    try {
      const custName = settleTarget.customer?.full_name || '';
      const formatted = Number(settleTarget.amount).toLocaleString('vi-VN');
      setSettling(true);
      await settleDebt(settleTarget.debt_id, settleMethod, Number(settleTarget.amount));
      setSettleTarget(null);
      toast.success(
        'Đã thu nợ và gạch nợ',
        `Đã thu ${formatted} đ từ ${custName}. Quyền thuê xe được mở lại khi khách hết nợ.`,
      );
      loadData();
    } catch (err: any) {
      toast.error('Không thể gạch nợ', err.message);
    } finally {
      setSettling(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDebt(deleteTarget.debt_id);
      toast.success('Đã xóa khoản công nợ');
      setDeleteTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không thể xóa công nợ', err.message);
      setDeleteTarget(null);
    }
  };

  const filteredDebts = debts.filter((d) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      d.customer_id?.toLowerCase().includes(q) ||
      d.customer?.full_name?.toLowerCase().includes(q) ||
      d.customer?.phone?.includes(q) ||
      d.description?.toLowerCase().includes(q) ||
      d.agreement_id?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink tracking-tight">
            Quản lý công nợ bồi thường &amp; Phạt nguội
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Theo dõi bồi thường hư hại, phụ kiện mất mát, phạt nguội CSGT và mở khóa khách khi tất toán
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isManagerUp && (
            <>
              <button
                onClick={openCreateModal}
                className="h-10 px-3.5 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Ghi nhận nợ</span>
              </button>
              <input
                value={scanPlate}
                onChange={(e) => setScanPlate(e.target.value)}
                placeholder="Biển số (bỏ trống = tất cả)"
                className="h-10 w-48 px-3 rounded-md bg-canvas border border-hairline text-xs text-ink font-mono"
              />
              <button
                onClick={handleAutoScanFines}
                disabled={scanningFines}
                className="h-10 px-3.5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <Radar className={`w-4 h-4 ${scanningFines ? 'animate-spin' : ''}`} />
                <span>{scanningFines ? 'Đang quét...' : 'Quét phạt nguội tự động'}</span>
              </button>
            </>
          )}
          <button
            onClick={loadData}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {scanResult && (
        <div className="p-3 rounded-sm bg-surface-soft border border-hairline text-xs flex flex-wrap items-center gap-x-5 gap-y-1">
          <span className="font-medium text-ink inline-flex items-center gap-1.5">
            <Radar className="w-4 h-4 text-info" />
            Kết quả quét phạt nguội {scanResult.plate ? `(${scanResult.plate})` : '(toàn đội xe)'} lúc{' '}
            {new Date(scanResult.at).toLocaleTimeString('vi-VN')}
          </span>
          <span>Xe đã quét: <b className="font-mono">{scanResult.scannedVehicles}</b></span>
          <span>Vi phạm phát hiện: <b className="font-mono">{scanResult.violationsFound}</b></span>
          <span className={scanResult.debtsCreated > 0 ? 'text-danger' : ''}>
            Công nợ mới: <b className="font-mono">{scanResult.debtsCreated}</b>
          </span>
          <button onClick={() => setScanResult(null)} className="ml-auto text-subtle hover:text-ink" aria-label="Đóng">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3 rounded-sm bg-success-bg border border-success-border text-success text-sm flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-canvas border border-hairline border-t-2 border-t-danger rounded-md p-5 shadow-subtle flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Tổng nợ tồn đọng chưa thu</span>
            <div className="w-8 h-8 rounded-md bg-danger-bg text-danger flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <span className="text-3xl font-semibold text-danger tabular-nums font-mono">
            {Number(summary?.total_unpaid_amount ?? 0).toLocaleString('vi-VN')}&nbsp;đ
          </span>
          <span className="text-xs text-subtle">
            Tài khoản khách có nợ quá hạn sẽ tự động bị tạm khóa quyền đặt xe
          </span>
        </div>

        <div className="bg-canvas border border-hairline border-t-2 border-t-warning-border rounded-md p-5 shadow-subtle flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Số khoản công nợ chờ xử lý</span>
            <div className="w-8 h-8 rounded-md bg-warning-bg text-warning flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold text-ink tabular-nums">
              {summary?.count ?? 0}
            </span>
            <span className="text-xs text-subtle">bản ghi chưa tất toán</span>
          </div>
          <span className="text-xs text-subtle">
            Bao gồm bồi thường hư hại, mất phụ kiện, trả trễ và phạt nguội CSGT
          </span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          {(
            [
              { key: 'ALL', label: 'Tất cả' },
              { key: 'UNPAID', label: 'Chưa thu' },
              { key: 'PAID', label: 'Đã thanh toán' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors ${
                statusFilter === tab.key
                  ? 'bg-ink text-white'
                  : 'text-muted hover:text-ink hover:bg-surface-soft'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên khách, SĐT, mô tả..."
            className="w-full h-9 pl-9 pr-3 text-xs bg-canvas border border-hairline rounded-sm text-ink placeholder:text-subtle focus:border-info-border"
          />
        </div>
      </div>

      {/* Debts Table */}
      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Khách hàng</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Hợp đồng</th>
                <th className="px-3 py-3 text-left">Loại vi phạm &amp; Mô tả</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Số tiền nợ</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                    <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
                    <span>Đang tải danh sách công nợ...</span>
                  </td>
                </tr>
              ) : filteredDebts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-xs text-subtle">
                    Hiện không có khoản nợ nào trong danh mục này.
                  </td>
                </tr>
              ) : (
                filteredDebts.map((d) => (
                  <tr key={d.debt_id} className="hover:bg-surface-soft/60 transition-colors">
                    <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                      <div className="font-medium text-ink">
                        {d.customer?.full_name || `Khách #${d.customer_id.slice(0, 6)}`}
                      </div>
                      <div className="text-[11px] text-subtle font-mono tabular-nums mt-0.5">
                        {d.customer?.phone || '--'}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                      {d.agreement_id ? (
                        <span className="inline-block font-mono text-link font-semibold text-xs bg-info-bg/60 border border-info-border/40 px-1.5 py-0.5 rounded-xs">
                          #{d.agreement_id.slice(0, 8).toUpperCase()}
                        </span>
                      ) : (
                        <span className="text-subtle">--</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-left text-xs text-body space-y-1">
                      <div>
                        <StatusBadge meta={DEBT_TYPE_META[d.debt_type]} fallback={d.debt_type} />
                      </div>
                      <div className="text-[11px] text-subtle leading-relaxed">
                        {d.description || 'Chưa có mô tả chi tiết'}
                      </div>
                      {(d.violated_at || d.evidence_url) && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          {d.violated_at && (
                            <span className="text-subtle">
                              Vi phạm lúc {new Date(d.violated_at).toLocaleString('vi-VN')}
                            </span>
                          )}
                          {d.evidence_url && (
                            <a
                              href={d.evidence_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-link hover:underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Ảnh bằng chứng
                            </a>
                          )}
                        </div>
                      )}
                    </td>
                    <td
                      className={`px-3 py-3 text-xs text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        d.status === 'UNPAID' ? 'text-danger' : 'text-muted line-through'
                      }`}
                    >
                      {Number(d.amount).toLocaleString('vi-VN')}&nbsp;đ
                    </td>
                    <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                      {d.status === 'UNPAID' ? (
                        <StatusBadge
                          meta={{
                            label: 'Chưa thu',
                            className: 'bg-danger-bg text-danger border-danger-border',
                            dotClass: 'bg-danger',
                          }}
                        />
                      ) : (
                        <StatusBadge
                          meta={{
                            label: 'Đã tất toán',
                            className: 'bg-success-bg text-success border-success-border',
                            dotClass: 'bg-success-border',
                          }}
                        />
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                      {d.status === 'UNPAID' ? (
                        <RowActionMenu
                          header={d.customer?.full_name || `#${d.debt_id.slice(0, 8)}`}
                          ariaLabel="Thao tác khoản công nợ"
                          items={[
                            {
                              key: 'settle',
                              label: 'Thu nợ & Gạch nợ',
                              icon: <CheckCircle className="w-3.5 h-3.5 shrink-0" />,
                              variant: 'success',
                              onClick: () => {
                                setSettleMethod('CASH');
                                setSettleTarget(d);
                              },
                            },
                            ...(isManagerUp
                              ? [
                                  {
                                    key: 'edit',
                                    label: 'Sửa khoản nợ',
                                    icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                                    onClick: () => openEditModal(d),
                                  },
                                  {
                                    key: 'delete',
                                    label: 'Xóa khoản nợ',
                                    icon: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
                                    variant: 'danger' as const,
                                    dividerBefore: true,
                                    onClick: () => setDeleteTarget(d),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      ) : (
                        <span className="text-subtle text-xs px-2">--</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Debt Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} closeDisabled={saving} maxWidthClass="max-w-md">
        <form
          onSubmit={handleSaveDebt}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editing ? 'Chỉnh sửa khoản công nợ' : 'Ghi nhận công nợ mới'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-muted mb-1">Khách hàng *</label>
              <select
                required
                disabled={!!editing}
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas disabled:opacity-60"
              >
                {customers.map((c) => (
                  <option key={c.customer_id} value={c.customer_id}>
                    {c.full_name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Loại công nợ</label>
                <select
                  value={debtType}
                  onChange={(e) => setDebtType(e.target.value as DebtType)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  <option value="DAMAGE_COMPENSATION">Bồi thường hư hại</option>
                  <option value="LOST_ACCESSORY">Mất phụ kiện</option>
                  <option value="LATE_RETURN">Trả xe trễ hạn</option>
                  <option value="TRAFFIC_FINE">Phạt nguội giao thông</option>
                  <option value="OTHER">Khác</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Số tiền (VNĐ) *</label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  required
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Hạn thanh toán</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Mô tả chi tiết *</label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="VD: Vỡ gương chiếu hậu bên trái, biên bản phạt nguội..."
                className="w-full p-2.5 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Ghi nhận nợ'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!settleTarget}
        onClose={() => setSettleTarget(null)}
        closeDisabled={settling}
        maxWidthClass="max-w-md"
      >
        {settleTarget && (
          <div className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay text-sm">
            <h3 className="text-base font-medium text-ink">Thu nợ và gạch nợ tại quầy</h3>
            <p className="text-body text-xs leading-relaxed">
              Thu <b>{Number(settleTarget.amount).toLocaleString('vi-VN')} đ</b> từ{' '}
              {settleTarget.customer?.full_name || 'khách hàng'}. Hệ thống ghi một giao dịch thanh toán công nợ và
              tự mở khóa quyền thuê khi khách hết nợ.
            </p>
            <div className="space-y-1 text-xs">
              <label className="block font-medium text-muted">Phương thức thu</label>
              <select
                value={settleMethod}
                onChange={(e) => setSettleMethod(e.target.value as PaymentMethod)}
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              >
                <option value="CASH">Tiền mặt</option>
                <option value="BANK_TRANSFER">Chuyển khoản</option>
              </select>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                disabled={settling}
                className="h-9 px-3 rounded-md border border-hairline text-ink text-xs"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmSettle}
                disabled={settling}
                className="h-9 px-3 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-60"
              >
                {settling ? 'Đang ghi nhận...' : 'Xác nhận đã thu'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title="Xóa khoản công nợ này?"
        description="Nếu khách không còn khoản nợ chưa thu nào khác, quyền thuê xe của khách sẽ được tự động mở khóa lại."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
