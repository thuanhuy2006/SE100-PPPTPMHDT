'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, X } from 'lucide-react';
import Modal from '@/components/Modal';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import { getLockedBranchId } from '@/services/api-client';
import { fetchBranches } from '@/services/branch.service';
import { fetchCustomers, verifyCustomerOriginal } from '@/services/customer.service';
import { fetchVehicleModels, fetchVehicles } from '@/services/fleet.service';
import { validatePromotion } from '@/services/promotion.service';
import { createWalkInBooking, recordAgreementPayment } from '@/services/rental.service';
import { fetchPublicSettings } from '@/services/settings.service';
import type {
  Branch,
  Customer,
  PaymentMethod,
  PromotionCalculationResponse,
  PublicSettings,
  Vehicle,
  VehicleModel,
} from '@shared/types';

const money = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} đ`;
const inputClass = 'w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas';

/** Một dòng là một xe trong đơn; `vehicleId` rỗng nghĩa là gán biển số sau. */
interface VehicleRow {
  key: number;
  modelId: string;
  vehicleId: string;
}

/** Tự chọn biển số còn trống cho từng dòng, giữ lựa chọn cũ nếu xe đó vẫn sẵn sàng. */
function fillPlates(rows: VehicleRow[], vehicles: Vehicle[]): VehicleRow[] {
  const used = new Set<string>();
  return rows.map((row) => {
    const free = vehicles.filter((v) => v.model_id === row.modelId && !used.has(v.vehicle_id));
    const vehicleId = (free.find((v) => v.vehicle_id === row.vehicleId) ?? free[0])?.vehicle_id ?? '';
    if (vehicleId) used.add(vehicleId);
    return { ...row, vehicleId };
  });
}

interface Props {
  /** Khách vừa thêm ở trang Khách hàng thì chọn sẵn. */
  initialCustomerId?: string;
  onClose: () => void;
  onCreated: () => void;
}

/** [FE-ADMIN-02] [FE-ADMIN-21] Tạo hợp đồng tại quầy: một hoặc nhiều xe, có mã khuyến mãi. */
export default function WalkInBookingModal({ initialCustomerId, onClose, onCreated }: Props) {
  const toast = useToast();
  const lockedBranchId = getLockedBranchId();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [returnBranchId, setReturnBranchId] = useState('');
  const [days, setDays] = useState(2);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehiclesFailed, setVehiclesFailed] = useState(false);
  const [rows, setRows] = useState<VehicleRow[]>([]);
  const [promoCode, setPromoCode] = useState('');
  const [promo, setPromo] = useState<PromotionCalculationResponse | null>(null);
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [immediate, setImmediate] = useState(true);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('CASH');
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [verifyingKyc, setVerifyingKyc] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      fetchCustomers(),
      fetchBranches(),
      fetchVehicleModels(),
      fetchPublicSettings().catch(() => null),
    ])
      .then(([customerList, branchList, modelList, publicSettings]) => {
        const eligible = customerList.filter((c) => !c.is_restricted);
        const active = modelList.filter((m) => m.status === 'ACTIVE');
        const branch = lockedBranchId || branchList[0]?.branch_id || '';
        setCustomers(eligible);
        setBranches(branchList);
        setModels(active);
        setSettings(publicSettings);
        setCustomerId((eligible.find((c) => c.customer_id === initialCustomerId) ?? eligible[0])?.customer_id ?? '');
        setBranchId(branch);
        setReturnBranchId(branch);
        if (active.length) setRows([{ key: 0, modelId: active[0].model_id, vehicleId: '' }]);
      })
      .catch((err: any) => {
        toast.error('Không mở được form tạo đơn', err.message);
        onClose();
      });
    // Chỉ tải một lần khi mở form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!branchId) return;
    let cancelled = false;
    const apply = (list: Vehicle[], failed: boolean) => {
      if (cancelled) return;
      setVehiclesFailed(failed);
      setVehicles(list);
      setRows((prev) => fillPlates(prev, list));
    };
    fetchVehicles({ status: 'AVAILABLE', branchId })
      .then((list) => apply(list, false))
      .catch(() => apply([], true));
    return () => {
      cancelled = true;
    };
  }, [branchId]);

  // Đổi xe, số ngày hay trạm thì mức giảm đã tính không còn đúng
  const modelKey = rows.map((r) => r.modelId).join(',');
  useEffect(() => setPromo(null), [modelKey, days, branchId, promoCode]);

  const rentalDays = Math.max(1, Number(days) || 1);
  const customer = customers.find((c) => c.customer_id === customerId);
  const verified = customer?.kyc_status === 'ORIGINAL_VERIFIED';
  const priceOf = (modelId: string) => Number(models.find((m) => m.model_id === modelId)?.daily_rent_price) || 0;
  const total = rows.reduce((sum, r) => sum + priceOf(r.modelId), 0) * rentalDays;
  const net = total - (promo?.discount_amount ?? 0);
  const depositLabel = settings ? `${settings.deposit_rate_percent}%` : '…';
  const amountDue = immediate ? net : settings ? (net * settings.deposit_rate_percent) / 100 : null;

  const changeModel = (key: number, modelId: string) =>
    setRows((prev) => fillPlates(prev.map((r) => (r.key === key ? { ...r, modelId, vehicleId: '' } : r)), vehicles));
  const addRow = () =>
    setRows((prev) => {
      const last = prev[prev.length - 1];
      return fillPlates([...prev, { key: last.key + 1, modelId: last.modelId, vehicleId: '' }], vehicles);
    });

  const handleVerifyCustomer = async () => {
    if (!customer) return;
    setVerifyingKyc(true);
    try {
      const updated = await verifyCustomerOriginal(customer.customer_id);
      setCustomers((prev) => prev.map((c) => (c.customer_id === updated.customer_id ? { ...c, ...updated } : c)));
      toast.success('Đã xác nhận đối chiếu bản gốc', customer.full_name);
    } catch (err: any) {
      toast.error('Không thể xác nhận đối chiếu bản gốc', err.message);
    } finally {
      setVerifyingKyc(false);
    }
  };

  const handleApplyPromo = async () => {
    setCheckingPromo(true);
    try {
      setPromo(
        await validatePromotion({
          code: promoCode.trim(),
          total_rental_amount: total,
          rental_days: rentalDays,
          branch_id: branchId,
          model_ids: rows.map((r) => r.modelId),
        }),
      );
    } catch (err: any) {
      setPromo(null);
      toast.error('Không áp dụng được mã khuyến mãi', err.message);
    } finally {
      setCheckingPromo(false);
    }
  };

  // POST /rental-agreements/booking (WALK_IN) rồi thu tiền qua POST /payments
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || !branchId || rows.length === 0) return;
    if (promoCode.trim() && !promo) {
      toast.warning('Bấm "Áp dụng" để kiểm tra mã khuyến mãi, hoặc xóa mã');
      return;
    }
    setSaving(true);
    let createdId: string | null = null;
    try {
      const pickupAt = new Date();
      const returnAt = new Date(pickupAt.getTime() + rentalDays * 86_400_000);
      const booking = await createWalkInBooking({
        customer_id: customerId,
        pickup_branch_id: branchId,
        return_branch_id: returnBranchId || branchId,
        expected_pickup_at: pickupAt.toISOString(),
        expected_return_at: returnAt.toISOString(),
        rental_channel: 'WALK_IN',
        immediate_checkout: immediate,
        promotion_code: promo?.code,
        items: rows.map((r) => ({ model_id: r.modelId, vehicle_id: r.vehicleId || undefined })),
      });
      createdId = booking.agreement_id;
      const amount = Number(immediate ? booking.remaining_amount : booking.deposit_amount);
      const payment = await recordAgreementPayment({
        agreement_id: booking.agreement_id,
        transaction_type: immediate ? 'RENTAL_PAYMENT' : 'DEPOSIT',
        payment_method: payMethod,
        amount,
      });
      onCreated();
      if (payment.paymentUrl) {
        setPaymentUrl(payment.paymentUrl);
        toast.info('Đã tạo hợp đồng, chờ khách thanh toán VNPAY', money(amount));
        return;
      }
      toast.success(
        'Tạo hợp đồng tại quầy thành công',
        immediate ? `Đã thu đủ ${money(amount)}, có thể bàn giao xe ngay.` : `Đã thu cọc (${money(amount)}).`,
      );
      onClose();
    } catch (err: any) {
      if (createdId) {
        toast.error(
          `Đã tạo hợp đồng #${createdId.slice(0, 8).toUpperCase()} nhưng chưa ghi nhận được thanh toán`,
          err.message,
        );
        onCreated();
        onClose();
      } else {
        toast.error('Không thể tạo hợp đồng tại quầy', err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const branchOptions = branches.map((b) => (
    <option key={b.branch_id} value={b.branch_id}>
      {b.branch_name}
    </option>
  ));

  return (
    <Modal open onClose={onClose} maxWidthClass="max-w-lg">
      <form
        onSubmit={handleSubmit}
        className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 border-b border-hairline">
          <h3 className="text-base font-medium text-ink">Tạo hợp đồng thuê tại quầy (Walk-in)</h3>
          <button type="button" onClick={onClose} aria-label="Đóng" className="text-subtle hover:text-ink">
            <X className="w-5 h-5" />
          </button>
        </div>
        <fieldset disabled={!!paymentUrl} className="space-y-3 text-xs">
          <div>
            <label htmlFor="walkin-customer" className="block font-medium text-muted mb-1">
              Khách hàng hợp lệ (không bị khóa nợ)
            </label>
            <select
              id="walkin-customer"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className={inputClass}
            >
              {customers.map((c) => (
                <option key={c.customer_id} value={c.customer_id}>
                  {c.full_name} ({c.phone}){c.kyc_status === 'ORIGINAL_VERIFIED' ? '' : ' · chưa đối chiếu bản gốc'}
                </option>
              ))}
            </select>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
              {customer && !verified && (
                <>
                  <span className="text-warning">Khách chưa được đối chiếu CCCD/GPLX bản gốc.</span>
                  <button
                    type="button"
                    onClick={handleVerifyCustomer}
                    disabled={verifyingKyc}
                    className="text-link hover:underline disabled:opacity-50"
                  >
                    {verifyingKyc ? 'Đang xác nhận...' : 'Xác nhận đã đối chiếu bản gốc'}
                  </button>
                </>
              )}
              {verified && <span className="text-success">Đã đối chiếu bản gốc giấy tờ</span>}
              <Link href="/customers?new=walkin" className="text-link hover:underline ml-auto">
                Khách mới? Thêm hồ sơ (có quét OCR)
              </Link>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="walkin-pickup" className="block font-medium text-muted mb-1">Chi nhánh nhận xe</label>
              <select
                id="walkin-pickup"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                disabled={!!lockedBranchId}
                className={inputClass}
              >
                {branchOptions}
              </select>
            </div>
            <div>
              <label htmlFor="walkin-return" className="block font-medium text-muted mb-1">Chi nhánh trả xe</label>
              <select
                id="walkin-return"
                value={returnBranchId}
                onChange={(e) => setReturnBranchId(e.target.value)}
                className={inputClass}
              >
                {branchOptions}
              </select>
            </div>
            <div>
              <label htmlFor="walkin-days" className="block font-medium text-muted mb-1">Số ngày</label>
              <NumberInput
                id="walkin-days"
                min={1}
                max={30}
                value={days}
                onChange={(v) => setDays(v ?? 0)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          <div className="space-y-2">
            <div className="font-medium text-muted">Xe thuê ({rows.length} xe)</div>
            {rows.map((row, idx) => {
              const taken = new Set(rows.filter((r) => r.key !== row.key).map((r) => r.vehicleId));
              const options = vehicles.filter((v) => v.model_id === row.modelId && !taken.has(v.vehicle_id));
              return (
                <div key={row.key}>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Dòng xe ${idx + 1}`}
                      value={row.modelId}
                      onChange={(e) => changeModel(row.key, e.target.value)}
                      className={inputClass}
                    >
                      {models.map((m) => (
                        <option key={m.model_id} value={m.model_id}>
                          {m.model_name} ({money(Number(m.daily_rent_price))})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={`Biển số xe ${idx + 1}`}
                      value={row.vehicleId}
                      onChange={(e) =>
                        setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, vehicleId: e.target.value } : r)))
                      }
                      className={`${inputClass} font-mono`}
                    >
                      <option value="">Gán biển số sau</option>
                      {options.map((v) => (
                        <option key={v.vehicle_id} value={v.vehicle_id}>
                          {v.license_plate} · ODO {v.odometer.toLocaleString('vi-VN')} km
                        </option>
                      ))}
                    </select>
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
                  {options.length === 0 && (
                    <p className="mt-1 text-[11px] text-warning">
                      {vehiclesFailed
                        ? 'Không tải được danh sách xe. Đóng form rồi mở lại để thử lại.'
                        : 'Chi nhánh không còn xe sẵn sàng nào khác của dòng này.'}
                    </p>
                  )}
                </div>
              );
            })}
            <button type="button" onClick={addRow} className="text-link hover:underline inline-flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Thêm xe
            </button>
          </div>
          <div>
            <label htmlFor="walkin-promo" className="block font-medium text-muted mb-1">Mã khuyến mãi (nếu có)</label>
            <div className="flex gap-2">
              <input
                id="walkin-promo"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                className={`${inputClass} font-mono`}
              />
              <button
                type="button"
                onClick={handleApplyPromo}
                disabled={!promoCode.trim() || checkingPromo}
                className="h-9 px-3 rounded-md border border-hairline font-medium text-ink shrink-0 disabled:opacity-50"
              >
                {checkingPromo ? 'Đang kiểm tra...' : 'Áp dụng'}
              </button>
            </div>
            {promo && <p className="mt-1 text-[11px] text-success">Giảm {money(promo.discount_amount)}</p>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: true, title: 'Nhận xe ngay', note: 'Thu 100% tiền thuê' },
              { value: false, title: 'Giữ chỗ', note: `Thu cọc ${depositLabel}` },
            ].map((opt) => (
              <label
                key={opt.title}
                className={`p-2 rounded-sm border cursor-pointer ${
                  immediate === opt.value ? 'border-ink bg-surface-soft' : 'border-hairline'
                }`}
              >
                <input
                  type="radio"
                  name="walkin-mode"
                  className="mr-1.5"
                  checked={immediate === opt.value}
                  onChange={() => setImmediate(opt.value)}
                />
                <span className="font-medium text-ink">{opt.title}</span>
                <span className="block text-subtle mt-0.5">{opt.note}</span>
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 items-end">
            <div>
              <label htmlFor="walkin-pay" className="block font-medium text-muted mb-1">Phương thức thu</label>
              <select
                id="walkin-pay"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                className={inputClass}
              >
                <option value="CASH">Tiền mặt</option>
                <option value="BANK_TRANSFER">Chuyển khoản</option>
                <option value="VNPAY">VNPAY</option>
              </select>
            </div>
            <div className="text-right">
              <div className="text-subtle">Cần thu (tạm tính)</div>
              <div className="font-mono font-semibold text-ink">{amountDue === null ? '…' : money(amountDue)}</div>
            </div>
          </div>
        </fieldset>
        {paymentUrl && (
          <div className="p-2 rounded-sm bg-info-bg/50 border border-info-border text-[11px] space-y-1">
            <div className="text-ink">Hợp đồng đã tạo. Mở trang VNPAY để khách thanh toán:</div>
            <a href={paymentUrl} target="_blank" rel="noreferrer" className="text-link hover:underline break-all">
              Mở cổng thanh toán VNPAY
            </a>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
          >
            {paymentUrl ? 'Đóng' : 'Hủy'}
          </button>
          {!paymentUrl && (
            <button
              type="submit"
              disabled={saving || !verified || rows.length === 0}
              className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-50"
            >
              {saving
                ? 'Đang tạo...'
                : immediate
                  ? 'Tạo hợp đồng & thu 100%'
                  : `Tạo hợp đồng & thu cọc ${depositLabel}`}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
