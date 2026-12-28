'use client';

import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import Modal from '@/components/Modal';
import { useToast } from '@/components/ToastProvider';
import { getLockedBranchId } from '@/services/api-client';
import { fetchBranches } from '@/services/branch.service';
import { fetchVehicleModels } from '@/services/fleet.service';
import { modifyBooking } from '@/services/rental.service';
import type { Branch, ModifyBookingDto, ModifyBookingResponse, RentalAgreement, VehicleModel } from '@shared/types';

const money = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} đ`;
const inputClass = 'w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas';

/** ISO -> "YYYY-MM-DDTHH:mm" theo giờ máy, cho ô datetime-local */
const toLocal = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const toIso = (local: string) => (local ? new Date(local).toISOString() : undefined);

/** Một dòng là một xe; có `itemId` là xe đã có trong đơn. */
interface ItemRow {
  key: string;
  itemId?: string;
  modelId: string;
  plate?: string;
}

interface Props {
  agreement: RentalAgreement;
  onClose: () => void;
  onSaved: () => void;
}

/** [FE-ADMIN-21] Sửa đơn chưa giao xe: trạm, giờ hẹn, dòng xe và số xe. Xem trước số tiền rồi mới lưu. */
export default function ModifyBookingModal({ agreement, onClose, onSaved }: Props) {
  const toast = useToast();
  const initialRows: ItemRow[] = (agreement.items ?? [])
    .filter((it) => it.status !== 'CANCELLED')
    .map((it) => ({
      key: it.item_id,
      itemId: it.item_id,
      modelId: it.model_id,
      plate: it.vehicle?.license_plate,
    }));
  const [branches, setBranches] = useState<Branch[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [pickupBranch, setPickupBranch] = useState(agreement.pickup_branch_id);
  const [returnBranch, setReturnBranch] = useState(agreement.return_branch_id);
  const [pickupAt, setPickupAt] = useState(toLocal(agreement.expected_pickup_at));
  const [returnAt, setReturnAt] = useState(toLocal(agreement.expected_return_at));
  const [rows, setRows] = useState(initialRows);
  const [preview, setPreview] = useState<ModifyBookingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([fetchBranches(), fetchVehicleModels()])
      .then(([branchList, modelList]) => {
        setBranches(branchList);
        setModels(modelList);
      })
      .catch((err: any) => setError(err.message));
  }, []);

  // Đổi bất cứ gì thì số tiền xem trước không còn đúng
  useEffect(() => setPreview(null), [pickupBranch, returnBranch, pickupAt, returnAt, rows]);

  const modelsOf = (list: ItemRow[]) => list.map((r) => `${r.itemId}:${r.modelId}`).join();
  const dto: ModifyBookingDto = {
    ...(pickupBranch !== agreement.pickup_branch_id ? { pickup_branch_id: pickupBranch } : {}),
    ...(returnBranch !== agreement.return_branch_id ? { return_branch_id: returnBranch } : {}),
    // Ô chọn giờ bỏ phần giây, nên chỉ gửi giờ khi thật sự đổi
    ...(pickupAt !== toLocal(agreement.expected_pickup_at)
      ? { expected_pickup_at: toIso(pickupAt) }
      : {}),
    ...(returnAt !== toLocal(agreement.expected_return_at)
      ? { expected_return_at: toIso(returnAt) }
      : {}),
    ...(modelsOf(rows) !== modelsOf(initialRows)
      ? { items: rows.map((r) => ({ item_id: r.itemId, model_id: r.modelId })) }
      : {}),
  };
  const invalidRange = !pickupAt || !returnAt || new Date(returnAt) <= new Date(pickupAt);
  const unchanged = Object.keys(dto).length === 0;

  /** Bấm lần đầu để xem số tiền, bấm lần hai mới lưu. */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await modifyBooking(agreement.agreement_id, dto, { preview: !preview });
      if (!preview) {
        setPreview(res);
        return;
      }
      const refund = res.refund_amount ?? 0;
      toast.success(
        'Đã sửa đơn',
        refund > 0
          ? `Cần hoàn khách ${money(refund)}, xem ở trang Nhật ký giao dịch.`
          : `Khách còn phải trả ${money(res.remaining_amount)}.`,
      );
      onSaved();
      onClose();
    } catch (err: any) {
      setPreview(null);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const branchOptions = branches.map((b) => (
    <option key={b.branch_id} value={b.branch_id}>
      {b.branch_name}
    </option>
  ));

  return (
    <Modal open onClose={onClose} closeDisabled={busy} maxWidthClass="max-w-lg">
      <form
        onSubmit={handleSubmit}
        className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 border-b border-hairline">
          <h3 className="text-base font-medium text-ink">
            Sửa đơn #{agreement.agreement_id.slice(0, 8).toUpperCase()}
          </h3>
          <button type="button" onClick={onClose} aria-label="Đóng" className="text-subtle hover:text-ink">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="modify-pickup-branch" className="block font-medium text-muted mb-1">Trạm nhận xe</label>
              <select
                id="modify-pickup-branch"
                value={pickupBranch}
                onChange={(e) => setPickupBranch(e.target.value)}
                disabled={!!getLockedBranchId()}
                className={inputClass}
              >
                {branchOptions}
              </select>
            </div>
            <div>
              <label htmlFor="modify-return-branch" className="block font-medium text-muted mb-1">Trạm trả xe</label>
              <select
                id="modify-return-branch"
                value={returnBranch}
                onChange={(e) => setReturnBranch(e.target.value)}
                className={inputClass}
              >
                {branchOptions}
              </select>
            </div>
            <div>
              <label htmlFor="modify-pickup-at" className="block font-medium text-muted mb-1">Giờ hẹn nhận</label>
              <input
                id="modify-pickup-at"
                type="datetime-local"
                value={pickupAt}
                onChange={(e) => setPickupAt(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="modify-return-at" className="block font-medium text-muted mb-1">Giờ hẹn trả</label>
              <input
                id="modify-return-at"
                type="datetime-local"
                value={returnAt}
                onChange={(e) => setReturnAt(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          {invalidRange && <p className="text-[11px] text-warning">Giờ trả phải sau giờ nhận.</p>}
          <div className="space-y-2">
            <div className="font-medium text-muted">Xe thuê ({rows.length} xe)</div>
            {rows.map((row, idx) => (
              <div key={row.key} className="flex items-center gap-2">
                <select
                  aria-label={`Dòng xe ${idx + 1}`}
                  value={row.modelId}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r) => (r.key === row.key ? { ...r, modelId: e.target.value } : r)),
                    )
                  }
                  className={inputClass}
                >
                  {models
                    .filter((m) => m.status === 'ACTIVE' || m.model_id === row.modelId)
                    .map((m) => (
                      <option key={m.model_id} value={m.model_id}>
                        {m.model_name} ({money(Number(m.daily_rent_price))})
                      </option>
                    ))}
                </select>
                <span className="w-28 shrink-0 font-mono text-subtle">{row.plate ?? 'Chưa gán xe'}</span>
                <button
                  type="button"
                  onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                  disabled={rows.length === 1}
                  aria-label={`Bỏ xe ${idx + 1}`}
                  className="text-subtle hover:text-danger disabled:opacity-30"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setRows((prev) => [...prev, { key: `new-${Date.now()}`, modelId: prev[prev.length - 1].modelId }])
              }
              className="text-link hover:underline inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Thêm xe
            </button>
            <p className="text-[11px] text-subtle">Đổi dòng xe thì biển số đã gán bị gỡ, cần gán lại trước khi giao.</p>
          </div>
          {error && <p className="p-2 rounded-sm bg-danger-bg text-danger">{error}</p>}
          {preview && (
            <dl className="p-3 bg-surface-soft rounded-sm border border-hairline space-y-1">
              {[
                ['Tiền thuê sau giảm giá', preview.total_rental_amount - preview.discount_amount],
                ['Chênh lệch so với đơn cũ', preview.price_difference],
                ['Khách còn phải trả', preview.remaining_amount],
                ...(preview.refund_amount ? [['Cần hoàn khách', preview.refund_amount] as [string, number]] : []),
              ].map(([label, value]) => (
                <div key={label as string} className="flex justify-between">
                  <dt className="text-muted">{label}</dt>
                  <dd className="font-mono font-semibold text-ink">{money(value as number)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
          >
            Đóng
          </button>
          <button
            type="submit"
            disabled={busy || unchanged || invalidRange}
            className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-50"
          >
            {busy ? 'Đang xử lý...' : preview ? 'Lưu thay đổi' : 'Xem trước số tiền'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
