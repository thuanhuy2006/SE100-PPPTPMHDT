'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  Search,
  CheckCircle,
  Radar,
  DollarSign,
  ShieldAlert,
  Plus,
  Pencil,
  Ban,
  X,
  Camera,
  ExternalLink,
} from 'lucide-react';
import {
  fetchDebts,
  fetchDebtSummary,
  settleDebt,
  createDebt,
  fetchTrafficFineFee,
  updateDebt,
  cancelDebt,
  scanTrafficFines,
  type HydratedDebt,
} from '@/services/debt.service';
import { fetchCustomers } from '@/services/customer.service';
import { fetchRentalAgreements } from '@/services/rental.service';
import { compressImageToDataUrl } from '@/lib/image-upload';
import { AGREEMENT_STATUS_META, DEBT_STATUS_META, DEBT_TYPE_META, StatusBadge } from '@/lib/labels';
import Modal from '@/components/Modal';
import RowActionMenu from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import { MAX_MONEY, todayInput, toLocalInput } from '@/lib/input-rules';
import { getAdminUser } from '@/services/api-client';
import type {
  Customer,
  EnteredDebtType,
  PaymentMethod,
  RentalAgreement,
  TrafficFineScanResult,
  UserRole,
} from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('vi-VN');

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
  const [cancelTarget, setCancelTarget] = useState<HydratedDebt | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Create / Edit Debt Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<HydratedDebt | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [debtType, setDebtType] = useState<EnteredDebtType>('DAMAGE_COMPENSATION');
  const [amount, setAmount] = useState(200000);
  // [NV-06] null: chưa đọc được phí xử lý phạt nguội
  const [fineFee, setFineFee] = useState<number | null>(null);
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [violationId, setViolationId] = useState('');
  const [violatedAt, setViolatedAt] = useState('');
  const [saving, setSaving] = useState(false);
  // [FE-ADMIN-19] Hợp đồng liên quan, xe trong hợp đồng và ảnh bằng chứng của khoản nhập tay
  const [agreements, setAgreements] = useState<RentalAgreement[]>([]);
  const [agreementId, setAgreementId] = useState('');
  const [itemId, setItemId] = useState('');
  const [evidence, setEvidence] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);

  useEffect(() => {
    setAgreements([]);
    setAgreementId('');
    setItemId('');
    setEvidence('');
    if (!modalOpen || editing || !customerId) return;
    let stale = false;
    fetchRentalAgreements({ customerId })
      .then((list) => {
        if (!stale) setAgreements(list || []);
      })
      .catch((err: any) => {
        if (!stale) toast.error('Không tải được hợp đồng của khách', err.message);
      });
    return () => {
      stale = true;
    };
  }, [modalOpen, editing, customerId]);

  const isNewFine = modalOpen && !editing && debtType === 'TRAFFIC_FINE';
  useEffect(() => {
    if (!isNewFine) return;
    let stale = false;
    setFineFee(null);
    fetchTrafficFineFee()
      .then((fee) => !stale && setFineFee(fee))
      .catch((err: any) => !stale && toast.error('Không đọc được phí xử lý phạt nguội', err.message));
    return () => {
      stale = true;
    };
  }, [isNewFine]);

  const handlePickEvidence = async (file?: File) => {
    if (!file) return;
    setPhotoBusy(true);
    try {
      setEvidence(await compressImageToDataUrl(file));
    } catch (err: any) {
      toast.error('Không thêm được ảnh', err.message);
    } finally {
      setPhotoBusy(false);
    }
  };

  /** Lần tải mới nhất; kết quả của lần tải cũ hơn (vd. bộ lọc trước) bị bỏ. */
  const latestLoad = useRef(0);
  const loadData = async (silent = false) => {
    const load = ++latestLoad.current;
    if (!silent) setLoading(true);
    try {
      const [debtList, debtSummary, custList] = await Promise.all([
        fetchDebts(undefined, statusFilter === 'ALL' ? undefined : statusFilter),
        fetchDebtSummary(),
        fetchCustomers(),
      ]);
      if (load !== latestLoad.current) return;
      const custById = new Map((custList || []).map((c) => [c.customer_id, c]));
      setDebts(
        (debtList || []).map((d) => ({
          ...d,
          customer: d.customer || custById.get(d.customer_id),
        })),
      );
      setSummary(debtSummary);
      setCustomers(custList || []);
    } catch (err: any) {
      if (!silent) toast.error('Lỗi tải danh sách công nợ', err.message);
    } finally {
      if (load === latestLoad.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [statusFilter]);

  useLiveRefresh(['debts'], () => loadData(true));

  const openCreateModal = () => {
    setEditing(null);
    setCustomerId('');
    setItemId('');
    setDebtType('DAMAGE_COMPENSATION');
    setAmount(200000);
    setDueDate('');
    setDescription('');
    setViolationId('');
    setViolatedAt('');
    setModalOpen(true);
  };

  const openEditModal = (d: HydratedDebt) => {
    setEditing(d);
    setDescription(d.description || '');
    setModalOpen(true);
  };

  const handleSaveDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing && (!customerId || amount <= 0)) return;
    setSaving(true);
    try {
      if (editing) {
        await updateDebt(editing.debt_id, { description: description.trim() });
        toast.success('Đã sửa mô tả khoản công nợ');
      } else {
        const created = await createDebt({
          customer_id: customerId,
          agreement_id: agreementId || undefined,
          item_id: itemId || undefined,
          evidence_url: evidence || undefined,
          debt_type: debtType,
          amount: Number(amount),
          due_date: dueDate || undefined,
          description: description.trim() || undefined,
          provider_violation_id: debtType === 'TRAFFIC_FINE' ? violationId.trim() || undefined : undefined,
          violated_at:
            debtType === 'TRAFFIC_FINE' && violatedAt ? new Date(violatedAt).toISOString() : undefined,
        });
        toast.success(
          `Đã ghi nhận khoản nợ ${Number(created.amount).toLocaleString('vi-VN')} đ`,
          'Khách hàng sẽ tự động bị tạm khóa đến khi tất toán.',
        );
      }
      setModalOpen(false);
      // Khoản mới tạo luôn ở trạng thái UNPAID: đang lọc "Đã thanh toán" thì chuyển sang "Tất cả" để thấy ngay
      if (!editing && statusFilter === 'PAID') {
        setStatusFilter('ALL');
      } else {
        loadData();
      }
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
      if (res.configured === false) {
        setScanResult(null);
        toast.warning('Chưa quét được phạt nguội', res.message);
        return;
      }
      setScanResult({ ...res, at: new Date().toISOString(), plate });
      const summaryText = `Đã quét ${res.scannedVehicles} xe, phát hiện ${res.violationsFound} vi phạm, tạo ${res.debtsCreated} công nợ mới.`;
      if (res.missingAmount) toast.warning('Có vi phạm cần nhập công nợ bằng tay', res.message);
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
      const custName = settleTarget.customer?.full_name || 'khách hàng';
      const formatted = Number(settleTarget.amount).toLocaleString('vi-VN');
      setSettling(true);
      await settleDebt(settleTarget.debt_id, settleMethod, Number(settleTarget.amount));
      setSettleTarget(null);
      toast.success(
        'Đã thu nợ và gạch nợ',
        `Đã thu ${formatted} đ từ **${custName}**. Quyền thuê xe được mở lại khi khách hết nợ.`,
      );
      loadData();
    } catch (err: any) {
      toast.error('Không thể gạch nợ', err.message);
    } finally {
      setSettling(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || cancelReason.trim().length < 5) return;
    setCancelling(true);
    try {
      await cancelDebt(cancelTarget.debt_id, { reason: cancelReason.trim() });
      toast.success('Đã hủy khoản nhập sai', 'Quyền thuê xe được mở lại khi khách hết nợ.');
      setCancelTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không thể hủy khoản nợ', err.message);
    } finally {
      setCancelling(false);
    }
  };

  const selectedAgreement = agreements.find((ag) => ag.agreement_id === agreementId);
  const selectedAgreementItems = selectedAgreement?.items || [];
  const needFineTimestamp = isNewFine && !violationId.trim();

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
            onClick={() => loadData()}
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
          {!!scanResult.missingAmount && <span className="text-warning">{scanResult.message}</span>}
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
                      {d.source === 'RULE' && (
                        <div className="text-[11px] text-subtle">Hệ thống tính theo quy định</div>
                      )}
                      {d.status === 'CANCELLED' && d.cancel_reason && (
                        <div className="text-[11px] text-muted">Lý do hủy: {d.cancel_reason}</div>
                      )}
                      {(d.violated_at || d.evidence_url) && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          {d.violated_at && (
                            <span className="text-subtle">
                              Vi phạm lúc {new Date(d.violated_at).toLocaleString('vi-VN')}
                            </span>
                          )}
                          {d.evidence_url && !d.evidence_view_url && (
                            <span className="text-subtle">Không mở được ảnh bằng chứng</span>
                          )}
                          {d.evidence_view_url && (
                            <a
                              href={d.evidence_view_url}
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
                      <StatusBadge meta={DEBT_STATUS_META[d.status]} fallback={d.status} />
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
                                    label: 'Sửa mô tả',
                                    icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                                    onClick: () => openEditModal(d),
                                  },
                                ]
                              : []),
                            ...(role === 'ADMIN' && d.source === 'ENTERED'
                              ? [
                                  {
                                    key: 'cancel',
                                    label: 'Hủy khoản nhập sai',
                                    icon: <Ban className="w-3.5 h-3.5 shrink-0" />,
                                    variant: 'danger' as const,
                                    dividerBefore: true,
                                    onClick: () => {
                                      setCancelReason('');
                                      setCancelTarget(d);
                                    },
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
          className="bg-canvas border border-hairline rounded-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editing ? 'Sửa mô tả khoản công nợ' : 'Ghi nhận công nợ mới'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            {editing ? (
              <p className="text-muted leading-relaxed">
                {DEBT_TYPE_META[editing.debt_type].label},{' '}
                <b className="font-mono">{Number(editing.amount).toLocaleString('vi-VN')} đ</b>. Số tiền, loại và hạn
                không sửa được. Nhập sai thì quản trị viên hủy khoản này rồi ghi nhận khoản mới.
              </p>
            ) : (
              <>
                <div>
                  <label className="block font-medium text-muted mb-1">Khách hàng *</label>
                  <select
                    required
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                  >
                    <option value="">Chọn khách hàng</option>
                    {customers.map((c) => (
                      <option key={c.customer_id} value={c.customer_id}>
                        {c.full_name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="debt-agreement" className="block font-medium text-muted mb-1">
                    Hợp đồng liên quan{role !== 'ADMIN' || needFineTimestamp ? ' *' : ''}
                  </label>
                  <select
                    id="debt-agreement"
                    required={role !== 'ADMIN' || needFineTimestamp}
                    disabled={!customerId}
                    value={agreementId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setAgreementId(nextId);
                      const nextAg = agreements.find((ag) => ag.agreement_id === nextId);
                      const items = nextAg?.items || [];
                      setItemId(items.length === 1 ? items[0].item_id : '');
                      if (!nextId) setEvidence('');
                    }}
                    className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas disabled:opacity-60"
                  >
                    <option value="">
                      {role === 'ADMIN' && !needFineTimestamp ? 'Không gắn hợp đồng' : 'Chọn hợp đồng'}
                    </option>
                    {agreements.map((ag) => (
                      <option key={ag.agreement_id} value={ag.agreement_id}>
                        #{ag.agreement_id.slice(0, 8).toUpperCase()} · {shortDate(ag.expected_pickup_at)} đến{' '}
                        {shortDate(ag.expected_return_at)} · {AGREEMENT_STATUS_META[ag.status]?.label || ag.status}
                      </option>
                    ))}
                  </select>
                </div>
                {agreementId && selectedAgreementItems.length > 0 && (
                  <div>
                    <label htmlFor="debt-item" className="block font-medium text-muted mb-1">
                      Xe trong hợp đồng{needFineTimestamp && selectedAgreementItems.length > 1 ? ' *' : ''}
                    </label>
                    <select
                      id="debt-item"
                      required={needFineTimestamp && selectedAgreementItems.length > 1}
                      value={itemId}
                      onChange={(e) => setItemId(e.target.value)}
                      className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                    >
                      <option value="">
                        {selectedAgreementItems.length > 1 ? 'Chọn xe liên quan' : 'Tự gắn xe duy nhất'}
                      </option>
                      {selectedAgreementItems.map((it) => (
                        <option key={it.item_id} value={it.item_id}>
                          {it.vehicle?.license_plate || 'Chưa gán biển số'} ·{' '}
                          {it.model?.model_name || it.item_id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-muted mb-1">Loại công nợ</label>
                    <select
                      value={debtType}
                      onChange={(e) => setDebtType(e.target.value as EnteredDebtType)}
                      className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                    >
                      <option value="DAMAGE_COMPENSATION">Bồi thường hư hại</option>
                      <option value="TRAFFIC_FINE">Phạt nguội giao thông</option>
                      <option value="OTHER">Khác</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="debt-amount" className="block font-medium text-muted mb-1">
                      {isNewFine ? 'Tiền phạt (VNĐ) *' : 'Số tiền (VNĐ) *'}
                    </label>
                    <NumberInput
                      id="debt-amount"
                      min={1000}
                      max={MAX_MONEY}
                      step={1000}
                      required
                      value={amount}
                      onChange={(v) => setAmount(v ?? 0)}
                      className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                    />
                  </div>
                </div>
                {isNewFine && (
                  <dl className="p-3 rounded-sm bg-surface-soft border border-hairline space-y-1">
                    <div className="flex justify-between text-muted">
                      <dt>Phí xử lý</dt>
                      <dd className="font-mono tabular-nums">
                        {fineFee === null ? 'Chưa có' : `${fineFee.toLocaleString('vi-VN')} đ`}
                      </dd>
                    </div>
                    <div className="flex justify-between font-medium text-ink">
                      <dt>Khách phải trả</dt>
                      <dd className="font-mono tabular-nums">
                        {fineFee === null ? 'Chưa tính được' : `${(amount + fineFee).toLocaleString('vi-VN')} đ`}
                      </dd>
                    </div>
                  </dl>
                )}
                {isNewFine && (
                  <>
                    <div>
                      <label htmlFor="debt-violation-id" className="block font-medium text-muted mb-1">
                        Mã vi phạm
                      </label>
                      <input
                        id="debt-violation-id"
                        maxLength={150}
                        value={violationId}
                        onChange={(e) => setViolationId(e.target.value)}
                        className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                      />
                      <p className="mt-1 text-[11px] text-subtle">
                        Nhập mã trong thông báo quét để hệ thống không ghi nợ vi phạm này lần nữa.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="debt-violated-at" className="block font-medium text-muted mb-1">
                        Thời điểm vi phạm{needFineTimestamp ? ' *' : ''}
                      </label>
                      <input
                        id="debt-violated-at"
                        type="datetime-local"
                        required={needFineTimestamp}
                        max={toLocalInput(new Date())}
                        value={violatedAt}
                        onChange={(e) => setViolatedAt(e.target.value)}
                        className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                      />
                      <p className="mt-1 text-[11px] text-subtle">
                        Bắt buộc khi không có mã vi phạm để hệ thống đối chiếu trùng theo xe và thời điểm.
                      </p>
                    </div>
                  </>
                )}
                <div>
                  <label htmlFor="debt-due-date" className="block font-medium text-muted mb-1">
                    Hạn thanh toán
                  </label>
                  <input
                    id="debt-due-date"
                    type="date"
                    min={todayInput()}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                  />
                  <p className="mt-1 text-[11px] text-subtle">Để trống thì lấy hạn theo cấu hình hệ thống.</p>
                </div>
              </>
            )}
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
            {!editing && (
              <div>
                <span className="block font-medium text-muted mb-1">Ảnh bằng chứng</span>
                {evidence ? (
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={evidence}
                      alt="Ảnh bằng chứng"
                      className="w-16 h-16 object-cover rounded-xs border border-hairline"
                    />
                    <button type="button" onClick={() => setEvidence('')} className="text-danger hover:underline">
                      Bỏ ảnh
                    </button>
                  </div>
                ) : agreementId ? (
                  <label
                    className={`h-9 px-3 rounded-sm border border-dashed border-hairline inline-flex items-center gap-1.5 text-muted cursor-pointer hover:bg-surface-soft ${
                      photoBusy ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <Camera className="w-4 h-4" />
                    {photoBusy ? 'Đang nén' : 'Thêm ảnh'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        handlePickEvidence(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                ) : (
                  <p className="text-subtle">Chọn hợp đồng trước để đính kèm ảnh.</p>
                )}
              </div>
            )}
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
              disabled={saving || photoBusy || (isNewFine && fineFee === null)}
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
              <b>{settleTarget.customer?.full_name || 'khách hàng'}</b>. Hệ thống ghi một giao dịch thanh toán công nợ và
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

      <Modal
        open={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        closeDisabled={cancelling}
        maxWidthClass="max-w-md"
      >
        {cancelTarget && (
          <form
            onSubmit={handleConfirmCancel}
            className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay text-sm"
          >
            <h3 className="text-base font-medium text-ink">Hủy khoản nhập sai</h3>
            <p className="text-body text-xs leading-relaxed">
              {DEBT_TYPE_META[cancelTarget.debt_type].label},{' '}
              <b>{Number(cancelTarget.amount).toLocaleString('vi-VN')} đ</b>. Khoản nợ vẫn được lưu với trạng thái
              Đã hủy và lý do bên dưới. Khách hết nợ thì được thuê xe trở lại.
            </p>
            <div className="space-y-1 text-xs">
              <label htmlFor="cancel-reason" className="block font-medium text-muted">
                Lý do hủy * (ít nhất 5 ký tự)
              </label>
              <textarea
                id="cancel-reason"
                required
                minLength={5}
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="VD: Nhập nhầm khách, đã ghi lại khoản đúng"
                className="w-full p-2.5 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={cancelling}
                className="h-9 px-3 rounded-md border border-hairline text-ink text-xs"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={cancelling || cancelReason.trim().length < 5}
                className="h-9 px-3 rounded-md bg-danger text-white text-xs font-medium disabled:opacity-60"
              >
                {cancelling ? 'Đang hủy...' : 'Hủy khoản nợ'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
