'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Truck,
  Pencil,
} from 'lucide-react';
import {
  fetchTransferOrderById,
  approveTransferOrder,
  dispatchTransferOrder,
  receiveTransferOrder,
  cancelTransferOrder,
  updateTransferOrder,
} from '@/services/transfer.service';
import Modal from '@/components/Modal';
import { getAdminUser } from '@/services/api-client';
import {
  TRANSFER_STATUS_META,
  TRANSFER_ITEM_STATUS_META,
  StatusBadge,
} from '@/lib/labels';
import ConfirmModal from '@/components/ConfirmModal';
import { useToast } from '@/components/ToastProvider';
import { ValidationMessage } from '@/components/AlertBanner';
import NumberInput from '@/components/NumberInput';
import {
  MAX_ODOMETER,
  NAME_PATTERN,
  NAME_TITLE,
  normalizePhone,
  odometerError,
  PHONE_PATTERN,
  PHONE_TITLE,
  phoneChars,
  PLATE_PATTERN,
  PLATE_TITLE,
  plateChars,
} from '@/lib/input-rules';
import type { TransferOrder, UpdateTransferOrderDto } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

/** ISO -> giá trị cho input datetime-local (giờ máy người dùng) */
function toLocalInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function TransferDetailPage({ params }: { params: { id: string } }) {
  const toast = useToast();
  const [order, setOrder] = useState<TransferOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [canApprove, setCanApprove] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'APPROVE' | 'DISPATCH' | 'RECEIVE' | 'CANCEL' | null>(null);

  useEffect(() => {
    const role = getAdminUser()?.role;
    setCanApprove(role === 'ADMIN' || role === 'MANAGER');
  }, []);

  // [FE-ADMIN-04] Sửa thông tin xe tải / tài xế khi lệnh còn PENDING
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    truck_license_plate: '',
    driver_name: '',
    driver_phone: '',
    expected_departure_at: '',
    expected_arrival_at: '',
    note: '',
  });

  // Per-vehicle ODO inputs for dispatch & receipt
  const [odoInputs, setOdoInputs] = useState<Record<string, number>>({});
  const [damagedMap, setDamagedMap] = useState<Record<string, boolean>>({});
  // [BE1-12] Xe đã xuất bến nhưng không đến trạm đích
  const [missingMap, setMissingMap] = useState<Record<string, boolean>>({});
  const [missingNote, setMissingNote] = useState('');

  const loadOrder = async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setErrorMsg(null);
    }
    try {
      const data = await fetchTransferOrderById(params.id);
      setOrder(data);
      const initialOdos: Record<string, number> = {};
      for (const item of data.items || []) {
        initialOdos[item.vehicle_id] =
          item.odometer_at_dispatch ?? item.vehicle?.odometer ?? 1000;
      }
      // Lệnh chưa sang bước khác thì giữ số ODO đang nhập dở
      const sameStep = silent && data.status === order?.status;
      setOdoInputs((prev) => (sameStep ? { ...initialOdos, ...prev } : initialOdos));
    } catch (err: any) {
      if (!silent) setErrorMsg(err.message || 'Không thể tải thông tin lệnh điều chuyển.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrder();
  }, [params.id]);

  useLiveRefresh(['transfers'], () => loadOrder(true), processing || !order);

  const showSuccess = (msg: string) => {
    setActionSuccess(msg);
    setTimeout(() => setActionSuccess(null), 4000);
    loadOrder();
  };

  const handleApprove = async () => {
    if (!order) return;
    setProcessing(true);
    try {
      await approveTransferOrder(order.transfer_order_id);
      showSuccess('Lệnh điều chuyển đã được phê duyệt thành công!');
    } catch (err: any) {
      toast.error('Lỗi phê duyệt lệnh', err.message);
    } finally {
      setProcessing(false);
    }
  };

  const handleDispatch = async () => {
    if (!order) return;
    setProcessing(true);
    try {
      await dispatchTransferOrder(order.transfer_order_id, {
        items: (order.items || []).map((item) => ({
          vehicle_id: item.vehicle_id,
          odometer_at_dispatch: Number(odoInputs[item.vehicle_id] ?? item.vehicle?.odometer ?? 0),
        })),
      });
      showSuccess('Đã ghi nhận ODO xuất bến! Xe đã chuyển sang trạng thái Đang chuyển trạm.');
    } catch (err: any) {
      toast.error('Lỗi xuất bến', err.message);
    } finally {
      setProcessing(false);
    }
  };

  // Backend yêu cầu khai đủ mọi xe đã xuất bến: nhận được hoặc thiếu
  const dispatchedItems = (order?.items || []).filter((item) => item.status === 'DISPATCHED');
  const missingItems = dispatchedItems.filter((item) => missingMap[item.vehicle_id]);

  // Xe đang nhập ODO ở bước hiện tại: xuất bến thì so với ODO của xe, nhập bến thì so với ODO xuất bến
  const odoItems =
    order?.status === 'APPROVED'
      ? order.items || []
      : dispatchedItems.filter((item) => !missingMap[item.vehicle_id]);
  const minOdoOf = (item: (typeof odoItems)[number]) =>
    Number(item.odometer_at_dispatch ?? item.vehicle?.odometer ?? 0);
  const odoErrors = odoItems.flatMap((item) => {
    const error = odometerError(odoInputs[item.vehicle_id], minOdoOf(item));
    return error ? [`${item.vehicle?.license_plate || 'Xe'}: ${error}`] : [];
  });
  const odoSummary = odoItems
    .map(
      (item) =>
        `${item.vehicle?.license_plate || 'Xe'} ${(odoInputs[item.vehicle_id] ?? 0).toLocaleString('vi-VN')} km`,
    )
    .join(', ');

  const handleReceive = async () => {
    if (!order) return;
    setProcessing(true);
    try {
      await receiveTransferOrder(order.transfer_order_id, {
        missing_vehicle_ids: missingItems.map((item) => item.vehicle_id),
        missing_note: missingItems.length > 0 ? missingNote.trim() : undefined,
        items: dispatchedItems.filter((item) => !missingMap[item.vehicle_id]).map((item) => ({
          vehicle_id: item.vehicle_id,
          odometer_at_receipt: Number(
            odoInputs[item.vehicle_id] ?? item.odometer_at_dispatch ?? item.vehicle?.odometer ?? 0,
          ),
          is_damaged: !!damagedMap[item.vehicle_id],
          condition_note: damagedMap[item.vehicle_id]
            ? 'Phát sinh trầy xước khi vận chuyển, chuyển bảo dưỡng'
            : 'Xe nguyên vẹn khi nhập trạm đích',
        })),
      });
      showSuccess(
        missingItems.length > 0
          ? `Đã nhập bến. ${missingItems.length} xe không đến được ghi nhận là thiếu.`
          : 'Đã nhập bến thành công! Xe đã cập nhật về trạm đích.',
      );
    } catch (err: any) {
      toast.error('Lỗi nhập bến', err.message);
    } finally {
      setProcessing(false);
    }
  };

  const openEdit = () => {
    if (!order) return;
    setEditForm({
      truck_license_plate: order.truck_license_plate || '',
      driver_name: order.driver_name || '',
      driver_phone: order.driver_phone || '',
      expected_departure_at: toLocalInput(order.expected_departure_at),
      expected_arrival_at: toLocalInput(order.expected_arrival_at),
      note: order.note || '',
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    if (
      editForm.expected_departure_at &&
      editForm.expected_arrival_at &&
      new Date(editForm.expected_arrival_at) <= new Date(editForm.expected_departure_at)
    ) {
      toast.warning('Thời gian chưa hợp lệ', 'Giờ đến dự kiến phải sau giờ xuất phát.');
      return;
    }
    const dto: UpdateTransferOrderDto = {
      truck_license_plate: editForm.truck_license_plate.trim(),
      driver_name: editForm.driver_name.trim(),
      driver_phone: normalizePhone(editForm.driver_phone),
      expected_departure_at: editForm.expected_departure_at
        ? new Date(editForm.expected_departure_at).toISOString()
        : null,
      expected_arrival_at: editForm.expected_arrival_at
        ? new Date(editForm.expected_arrival_at).toISOString()
        : null,
      note: editForm.note.trim(),
    };
    setProcessing(true);
    try {
      await updateTransferOrder(order.transfer_order_id, dto);
      setEditOpen(false);
      showSuccess('Đã cập nhật thông tin lệnh điều chuyển.');
    } catch (err: any) {
      toast.error('Không thể cập nhật lệnh', err.message);
    } finally {
      setProcessing(false);
    }
  };

  const handleCancel = async () => {
    if (!order) return;
    setProcessing(true);
    try {
      await cancelTransferOrder(order.transfer_order_id);
      showSuccess('Đã hủy lệnh điều chuyển.');
    } catch (err: any) {
      toast.error('Lỗi hủy lệnh', err.message);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 font-sans">
      <Link href="/transfers" className="text-xs font-medium text-link hover:text-link-active inline-flex items-center gap-1">
        &larr; Quay lại danh sách điều chuyển
      </Link>

      {actionSuccess && (
        <div className="p-3 bg-success-bg border border-success-border text-success text-xs rounded-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-xs text-subtle bg-canvas border border-hairline rounded-md">
          <RefreshCw className="w-5 h-5 text-muted animate-spin mx-auto mb-2" />
          <span>Đang tải chi tiết lệnh điều chuyển...</span>
        </div>
      ) : errorMsg || !order ? (
        <div className="p-8 text-center text-xs text-danger bg-danger-bg border border-danger-border rounded-md">
          {errorMsg || 'Không tìm thấy lệnh điều chuyển.'}
        </div>
      ) : (
        <div className="bg-canvas p-6 sm:p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-hairline">
            <div>
              <span className="text-xs font-mono text-subtle">Mã điều chuyển:</span>
              <h1 className="text-xl font-medium text-ink font-mono">
                #{order.transfer_order_id.slice(0, 8).toUpperCase()}
              </h1>
              <p className="text-xs text-subtle mt-0.5">
                Khởi tạo ngày: {new Date(order.created_at).toLocaleString('vi-VN')}
              </p>
            </div>
            <div>
              <StatusBadge meta={TRANSFER_STATUS_META[order.status]} fallback={order.status} />
            </div>
          </div>

          {/* Journey Information */}
          <div className="p-4 bg-surface-soft border border-hairline rounded-sm space-y-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-muted block text-[11px]">Trạm xuất phát:</span>
                <span className="font-medium text-ink text-sm">
                  {order.from_branch?.branch_name || order.from_branch_id.slice(0, 8)}
                </span>
              </div>
              <ArrowRight className="hidden sm:block w-4 h-4 text-subtle" />
              <div>
                <span className="text-muted block text-[11px]">Trạm đích tiếp nhận:</span>
                <span className="font-medium text-ink text-sm">
                  {order.to_branch?.branch_name || order.to_branch_id.slice(0, 8)}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-hairline grid grid-cols-1 sm:grid-cols-3 gap-2 text-subtle">
              <div>Xe tải: <strong>{order.truck_license_plate || 'Chưa gán'}</strong></div>
              <div>Tài xế: <strong>{order.driver_name || 'Nội bộ'}</strong></div>
              <div>SĐT: <strong>{order.driver_phone || '--'}</strong></div>
              <div>
                Xuất phát dự kiến:{' '}
                <strong>
                  {order.expected_departure_at
                    ? new Date(order.expected_departure_at).toLocaleString('vi-VN')
                    : '--'}
                </strong>
              </div>
              <div>
                Đến dự kiến:{' '}
                <strong>
                  {order.expected_arrival_at
                    ? new Date(order.expected_arrival_at).toLocaleString('vi-VN')
                    : '--'}
                </strong>
              </div>
              {order.note && (
                <div className="sm:col-span-3">
                  Ghi chú: <strong>{order.note}</strong>
                </div>
              )}
            </div>
          </div>

          {/* Vehicle Items Table */}
          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted uppercase">
              Danh sách xe trong lệnh vận chuyển ({order.items?.length || 0} xe)
            </h3>

            <div className="border border-hairline rounded-sm overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-soft border-b border-hairline text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left whitespace-nowrap">Biển số</th>
                    <th className="px-3 py-2 text-left whitespace-nowrap">Dòng xe</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">ODO xuất bến</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">ODO nhập bến</th>
                    <th className="px-3 py-2 text-center whitespace-nowrap">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {order.items?.map((item) => (
                    <tr key={item.transfer_item_id} className="hover:bg-surface-soft/60">
                      <td className="px-3 py-2.5 text-left whitespace-nowrap">
                        <span className="inline-block font-mono font-semibold text-ink px-2 py-0.5 rounded-xs bg-surface-soft border border-border-strong">
                          {item.vehicle?.license_plate || item.vehicle_id.slice(0, 8)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-left text-body">
                        {item.vehicle?.model?.model_name || 'Xe máy'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-subtle">
                        {order.status === 'APPROVED' ? (
                          <NumberInput
                            min={minOdoOf(item)}
                            max={MAX_ODOMETER}
                            value={odoInputs[item.vehicle_id] ?? 0}
                            onChange={(v) =>
                              setOdoInputs((prev) => ({
                                ...prev,
                                [item.vehicle_id]: v ?? 0,
                              }))
                            }
                            className="w-24 h-7 px-2 border border-hairline rounded-xs text-right text-ink bg-canvas"
                          />
                        ) : item.odometer_at_dispatch ? (
                          `${Number(item.odometer_at_dispatch).toLocaleString('vi-VN')} km`
                        ) : (
                          '--'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-subtle">
                        {order.status === 'IN_TRANSIT' && item.status === 'DISPATCHED' ? (
                          <div className="inline-flex items-center gap-2">
                            <NumberInput
                              min={minOdoOf(item)}
                              max={MAX_ODOMETER}
                              disabled={!!missingMap[item.vehicle_id]}
                              value={odoInputs[item.vehicle_id] ?? 0}
                              onChange={(v) =>
                                setOdoInputs((prev) => ({
                                  ...prev,
                                  [item.vehicle_id]: v ?? 0,
                                }))
                              }
                              className="w-24 h-7 px-2 border border-hairline rounded-xs text-right text-ink bg-canvas disabled:opacity-40"
                            />
                            <div className="flex flex-col items-start gap-1 whitespace-nowrap">
                              <label className="inline-flex items-center gap-1 text-[11px] text-danger cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={!!missingMap[item.vehicle_id]}
                                  checked={!!damagedMap[item.vehicle_id]}
                                  onChange={(e) =>
                                    setDamagedMap((prev) => ({
                                      ...prev,
                                      [item.vehicle_id]: e.target.checked,
                                    }))
                                  }
                                />
                                Hư hỏng
                              </label>
                              <label className="inline-flex items-center gap-1 text-[11px] text-danger cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!!missingMap[item.vehicle_id]}
                                  onChange={(e) => {
                                    const missing = e.target.checked;
                                    setMissingMap((prev) => ({ ...prev, [item.vehicle_id]: missing }));
                                    if (missing) {
                                      setDamagedMap((prev) => ({ ...prev, [item.vehicle_id]: false }));
                                    }
                                  }}
                                />
                                Không đến
                              </label>
                            </div>
                          </div>
                        ) : item.odometer_at_receipt ? (
                          `${Number(item.odometer_at_receipt).toLocaleString('vi-VN')} km`
                        ) : (
                          '--'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <StatusBadge
                          meta={TRANSFER_ITEM_STATUS_META[item.status]}
                          fallback={item.status}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {odoErrors.map((error) => (
              <ValidationMessage key={error} message={error} />
            ))}
          </div>

          {/* Workflow Action Bars */}
          {order.status === 'PENDING' && (
            <div className="p-4 bg-surface-soft border border-hairline rounded-sm flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-muted">
                {canApprove
                  ? 'Lệnh đang chờ Quản lý chi nhánh hoặc Admin phê duyệt sức chứa bãi xe.'
                  : 'Lệnh đang chờ Quản lý chi nhánh hoặc Admin phê duyệt (Nhân viên không có quyền duyệt).'}
              </div>
              {canApprove && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={openEdit}
                    disabled={processing}
                    className="h-9 px-3 rounded-md border border-hairline text-ink hover:bg-canvas text-xs font-medium inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Sửa thông tin
                  </button>
                  <button
                    onClick={() => setConfirmAction('CANCEL')}
                    disabled={processing}
                    className="h-9 px-3 rounded-md border border-danger-border text-danger hover:bg-danger-bg text-xs font-medium inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Hủy lệnh
                  </button>
                  <button
                    onClick={() => setConfirmAction('APPROVE')}
                    disabled={processing}
                    className="h-9 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50 transition-colors"
                  >
                    {processing ? 'Đang duyệt...' : 'Phê duyệt lệnh'}
                  </button>
                </div>
              )}
            </div>
          )}

          {order.status === 'APPROVED' && (
            <div className="p-4 bg-info-bg/50 border border-info-border rounded-sm flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-info">
                Nhập ODO xuất bến ở bảng trên và xác nhận cho xe tải rời trạm nguồn.
              </div>
              <div className="flex items-center gap-2">
                {canApprove && (
                  <button
                    onClick={() => setConfirmAction('CANCEL')}
                    disabled={processing}
                    className="h-9 px-3 rounded-md border border-danger-border text-danger bg-canvas hover:bg-danger-bg text-xs font-medium"
                  >
                    Hủy lệnh
                  </button>
                )}
                <button
                  onClick={() => setConfirmAction('DISPATCH')}
                  disabled={processing || odoErrors.length > 0}
                  className="h-9 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>{processing ? 'Đang xử lý...' : 'Xác nhận Xuất bến'}</span>
                </button>
              </div>
            </div>
          )}

          {order.status === 'IN_TRANSIT' && (
            <div className="p-4 bg-success-bg/50 border border-success-border rounded-sm flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-success">
                Khi xe đến trạm đích, kiểm tra ODO nhập bến và xác nhận hoàn tất điều chuyển.
              </div>
              {missingItems.length > 0 && (
                <label className="basis-full space-y-1">
                  <span className="block text-xs font-medium text-danger">
                    Lý do {missingItems.length} xe không đến *
                  </span>
                  <input
                    type="text"
                    value={missingNote}
                    onChange={(e) => setMissingNote(e.target.value)}
                    placeholder="VD: Xe tải gặp sự cố, xe được giữ lại dọc đường"
                    className="w-full h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
                  />
                </label>
              )}
              <button
                onClick={() => setConfirmAction('RECEIVE')}
                disabled={processing || odoErrors.length > 0 || (missingItems.length > 0 && !missingNote.trim())}
                className="h-9 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{processing ? 'Đang xử lý...' : 'Xác nhận Nhập bến & Hoàn tất'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <Modal open={editOpen} onClose={() => setEditOpen(false)} closeDisabled={processing}>
        <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
          <h2 className="text-base font-medium text-ink">Sửa thông tin lệnh điều chuyển</h2>
          <p className="text-xs text-subtle">Chỉ sửa được khi lệnh đang chờ duyệt.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-xs font-medium text-muted">Biển số xe tải</span>
                <input
                  type="text"
                  maxLength={30}
                  pattern={PLATE_PATTERN}
                  title={PLATE_TITLE}
                  value={editForm.truck_license_plate}
                  placeholder="VD: 51C-123.45"
                  onChange={(e) => setEditForm((prev) => ({ ...prev, truck_license_plate: plateChars(e.target.value) }))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-medium text-muted">Tên tài xế</span>
                <input
                  type="text"
                  maxLength={150}
                  pattern={NAME_PATTERN}
                  title={NAME_TITLE}
                  value={editForm.driver_name}
                  placeholder=""
                  onChange={(e) => setEditForm((prev) => ({ ...prev, driver_name: e.target.value }))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-medium text-muted">SĐT tài xế</span>
                <input
                  type="tel"
                  maxLength={20}
                  pattern={PHONE_PATTERN}
                  title={PHONE_TITLE}
                  value={editForm.driver_phone}
                  placeholder="VD: 0901234567"
                  onChange={(e) => setEditForm((prev) => ({ ...prev, driver_phone: phoneChars(e.target.value) }))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
                />
              </label>
              <div />
              <label className="space-y-1 block">
                <span className="text-xs font-medium text-muted">Xuất phát dự kiến</span>
                <input
                  type="datetime-local"
                  value={editForm.expected_departure_at}
                  placeholder=""
                  onChange={(e) => setEditForm((prev) => ({ ...prev, expected_departure_at: e.target.value }))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-medium text-muted">Đến dự kiến</span>
                <input
                  type="datetime-local"
                  value={editForm.expected_arrival_at}
                  placeholder=""
                  onChange={(e) => setEditForm((prev) => ({ ...prev, expected_arrival_at: e.target.value }))}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
                />
              </label>
          </div>
          <label className="space-y-1 block">
            <span className="text-xs font-medium text-muted">Ghi chú</span>
            <textarea
              value={editForm.note}
              rows={2}
              onChange={(e) => setEditForm((prev) => ({ ...prev, note: e.target.value }))}
              className="w-full p-3 border border-hairline rounded-sm text-xs text-ink bg-canvas"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-hairline">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              disabled={processing}
              className="h-9 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={processing}
              className="h-9 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium disabled:opacity-50"
            >
              {processing ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!confirmAction}
        variant={
          confirmAction === 'CANCEL' || (confirmAction === 'RECEIVE' && missingItems.length > 0)
            ? 'danger'
            : 'primary'
        }
        loading={processing}
        title={
          confirmAction === 'APPROVE'
            ? 'Phê duyệt lệnh điều chuyển?'
            : confirmAction === 'DISPATCH'
              ? 'Xác nhận xe tải xuất bến?'
              : confirmAction === 'RECEIVE'
                ? 'Xác nhận nhập bến tại trạm đích?'
                : 'Hủy lệnh điều chuyển này?'
        }
        description={
          confirmAction === 'APPROVE'
            ? 'Lệnh sẽ chuyển sang trạng thái Đã duyệt để nhân viên trạm nguồn tiến hành bốc xe lên xe tải.'
            : confirmAction === 'DISPATCH'
              ? `Trạng thái các xe trong lệnh sẽ chuyển sang Đang chuyển trạm. ODO xuất bến: ${odoSummary}.`
              : confirmAction === 'RECEIVE'
                ? `Các xe nguyên vẹn sẽ cập nhật vị trí sang trạm đích ở trạng thái Sẵn sàng; xe đánh dấu hư hỏng sẽ chuyển Bảo dưỡng.${
                    missingItems.length > 0
                      ? ` ${missingItems.length} xe không đến (${missingItems
                          .map((i) => i.vehicle?.license_plate || i.vehicle_id.slice(0, 8))
                          .join(', ')}) sẽ bị ghi nhận là Thất lạc.`
                      : ''
                  }${odoSummary ? ` ODO nhập bến: ${odoSummary}.` : ''}`
                : 'Lệnh điều chuyển sẽ bị hủy và giải phóng toàn bộ xe đang giữ trong lệnh.'
        }
        confirmLabel={confirmAction === 'CANCEL' ? 'Hủy lệnh' : 'Xác nhận'}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          const act = confirmAction;
          setConfirmAction(null);
          if (act === 'APPROVE') await handleApprove();
          else if (act === 'DISPATCH') await handleDispatch();
          else if (act === 'RECEIVE') await handleReceive();
          else if (act === 'CANCEL') await handleCancel();
        }}
      />
    </div>
  );
}
