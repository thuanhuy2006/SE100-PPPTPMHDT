'use client';

import { useEffect, useState } from 'react';
import type {
  Branch,
  ExtendRentalResponse,
  ModifyBookingDto,
  ModifyBookingResponse,
  RentalAgreement,
  RentalAgreementItem,
  VehicleModel,
} from '@shared/types';
import DateTimeField from '@/components/DateTimeField';
import {
  checkAvailability,
  extendRental,
  fetchBranches,
  fetchVehicleModels,
  modifyBooking,
} from '@/services/api';
import { formatMoney } from '@/lib/rental-format';
import { useLanguage } from '@/i18n/LanguageContext';
import { localized } from '@/lib/localized';
import { MAX_BIKES_PER_MODEL } from '@/lib/input-rules';

const pad = (n: number) => String(n).padStart(2, '0');
/** ISO -> "YYYY-MM-DDTHH:mm" (local) for DateTimeField */
const toLocal = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const toIso = (local: string) => new Date(local).toISOString();

const field =
  'w-full text-sm px-3 py-2.5 rounded-xl border border-[#ced4da] bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30';
const primary =
  'h-11 px-5 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition disabled:opacity-50';
const ghost =
  'h-11 px-5 rounded-xl border border-[#ced4da] bg-white text-sm font-bold text-[#6a6a74] hover:text-[#141419]';

const step =
  'w-10 h-10 shrink-0 rounded-xl border border-[#ced4da] bg-white text-lg font-bold hover:border-[#ffc709] disabled:opacity-40';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t.account.modals.close} className="text-[#6a6a74] hover:text-[#141419] text-xl leading-none">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-[#6a6a74]">{label}</dt>
    <dd className="font-bold">{value}</dd>
  </div>
);

interface Props {
  ag: RentalAgreement;
  onClose: () => void;
  onChanged: () => void;
}

/** Các xe cùng dòng gộp thành một hàng có số lượng. Bớt xe thì bỏ từ cuối `itemIds`. */
interface VehicleLine {
  key: string;
  model_id: string;
  quantity: number;
  itemIds: string[];
}

function groupByModel(items: RentalAgreementItem[]): VehicleLine[] {
  const lines = new Map<string, VehicleLine>();
  // Xe đã gán biển số đứng trước, để khi bớt thì bỏ xe chưa gán trước
  for (const it of [...items].sort((a, b) => Number(!!b.vehicle_id) - Number(!!a.vehicle_id))) {
    const line = lines.get(it.model_id) ?? { key: it.model_id, model_id: it.model_id, quantity: 0, itemIds: [] };
    line.quantity += 1;
    line.itemIds.push(it.item_id);
    lines.set(it.model_id, line);
  }
  return Array.from(lines.values());
}

export function ModifyBookingModal({ ag, onClose, onChanged }: Props) {
  const { t, lang } = useLanguage();
  const tm = t.account.modals;
  const items = (ag.items ?? []).filter((it) => it.status !== 'CANCELLED');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [pickupAt, setPickupAt] = useState(toLocal(ag.expected_pickup_at));
  const [returnAt, setReturnAt] = useState(toLocal(ag.expected_return_at));
  const [pickupBranch, setPickupBranch] = useState(ag.pickup_branch_id);
  const [returnBranch, setReturnBranch] = useState(ag.return_branch_id);
  const [lines, setLines] = useState(() => groupByModel(items));
  const [avail, setAvail] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ModifyBookingResponse | null>(null);
  const [result, setResult] = useState<ModifyBookingResponse | null>(null);

  // Đổi bất cứ gì thì số tiền xem trước và kết quả kiểm tra chỗ không còn đúng
  useEffect(() => {
    setPreview(null);
    setAvail([]);
  }, [pickupAt, returnAt, pickupBranch, returnBranch, lines]);

  useEffect(() => {
    fetchBranches().then(setBranches).catch(() => {});
    fetchVehicleModels().then(setModels).catch(() => {});
  }, []);

  const deposited = ag.payment_status !== 'UNPAID';
  const invalidRange = new Date(returnAt) <= new Date(pickupAt);
  const vehicleCount = lines.reduce((sum, l) => sum + l.quantity, 0);
  const itemsChanged = JSON.stringify(lines) !== JSON.stringify(groupByModel(items));
  const updateLine = (idx: number, change: Partial<VehicleLine>) =>
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...change } : l)));

  const buildDto = (): ModifyBookingDto => ({
    pickup_branch_id: pickupBranch,
    return_branch_id: returnBranch,
    // Ô chọn giờ bỏ phần giây, nên chỉ gửi giờ khi khách thật sự đổi
    ...(pickupAt !== toLocal(ag.expected_pickup_at) ? { expected_pickup_at: toIso(pickupAt) } : {}),
    ...(returnAt !== toLocal(ag.expected_return_at) ? { expected_return_at: toIso(returnAt) } : {}),
    ...(itemsChanged
      ? {
          items: lines.flatMap((l) =>
            Array.from({ length: l.quantity }, (_, i) => ({ item_id: l.itemIds[i], model_id: l.model_id })),
          ),
        }
      : {}),
  });

  const handleAvailability = async () => {
    setAvail([]);
    const text = await Promise.all(
      Array.from(new Set(lines.filter((l) => l.quantity > 0).map((l) => l.model_id))).map(async (id) => {
        const quantity = lines.filter((l) => l.model_id === id).reduce((sum, l) => sum + l.quantity, 0);
        const status = await checkAvailability(
          pickupBranch,
          id,
          toIso(pickupAt),
          toIso(returnAt),
          quantity,
          ag.agreement_id,
        ).then(
          (r) => (r.available ? tm.availYes(r.remainingSlots) : tm.availNo),
          (e) => (e instanceof Error ? e.message : tm.availFailed),
        );
        return `${models.find((m) => m.model_id === id)?.model_name ?? tm.model}: ${status}`;
      }),
    );
    setAvail(text);
  };

  /** Bấm lần đầu để xem số tiền, bấm lần hai mới lưu. */
  const handleSubmit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (preview) {
        setResult(await modifyBooking(ag.agreement_id, buildDto()));
        onChanged();
      } else {
        setPreview(await modifyBooking(ag.agreement_id, buildDto(), { preview: true }));
      }
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : tm.modifyFailed);
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    const refund = result.refund_amount ?? 0;
    const net = result.total_rental_amount - result.discount_amount;
    return (
      <Modal title={tm.updatedTitle} onClose={onClose}>
        <dl className="space-y-2 text-sm">
          <Row label={tm.newTotal} value={formatMoney(result.total_rental_amount)} />
          {result.discount_amount > 0 && <Row label={tm.discount} value={`−${formatMoney(result.discount_amount)}`} />}
          {deposited ? (
            // Backend trả còn lại = giá mới − đã trả; phần đã trả vượt giá mới nằm trong refund_amount.
            <Row label={tm.paid} value={formatMoney(net - result.remaining_amount + refund)} />
          ) : (
            <Row label={tm.deposit30} value={formatMoney(result.deposit_amount)} />
          )}
          {result.remaining_amount > 0 && (
            <Row label={tm.remainingAtPickup} value={formatMoney(result.remaining_amount)} />
          )}
          {refund > 0 && <Row label={tm.refundPending} value={formatMoney(refund)} />}
        </dl>
        {refund > 0 && (
          <p className="rounded-xl bg-[#ffc709]/15 border border-[#ffc709] p-4 text-sm">{tm.refundNote}</p>
        )}
        <button type="button" onClick={onClose} className={ghost}>
          {tm.close}
        </button>
      </Modal>
    );
  }

  return (
    <Modal title={tm.modifyTitle} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div>
          <label className="block text-xs font-bold mb-1">{tm.pickup}</label>
          <DateTimeField label={tm.pickup} value={pickupAt} onChange={setPickupAt} min={toLocal(new Date().toISOString())} controlClassName={field} />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">{tm.return}</label>
          <DateTimeField label={tm.return} value={returnAt} onChange={setReturnAt} min={pickupAt} controlClassName={field} />
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">{tm.pickupBranch}</label>
          <select value={pickupBranch} onChange={(e) => setPickupBranch(e.target.value)} className={field}>
            {branches.map((b) => (
              <option key={b.branch_id} value={b.branch_id}>{localized(b, 'branch_name', lang)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold mb-1">{tm.returnBranch}</label>
          <select value={returnBranch} onChange={(e) => setReturnBranch(e.target.value)} className={field}>
            {branches.map((b) => (
              <option key={b.branch_id} value={b.branch_id}>{localized(b, 'branch_name', lang)}</option>
            ))}
          </select>
        </div>
        {lines.map((line, i) => (
          <div key={line.key}>
            <label htmlFor={`line-${line.key}`} className="block text-xs font-bold mb-1">
              {lines.length > 1 ? tm.modelOf(i + 1) : tm.model}
            </label>
            <div className="flex items-center gap-2">
              <select
                id={`line-${line.key}`}
                value={line.model_id}
                onChange={(e) => updateLine(i, { model_id: e.target.value })}
                className={field}
              >
                {models.map((m) => (
                  <option key={m.model_id} value={m.model_id}>
                    {m.model_name} – {formatMoney(m.daily_rent_price)}{tm.perDay}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label={tm.oneLess}
                disabled={line.quantity === 0 || vehicleCount <= 1}
                onClick={() => updateLine(i, { quantity: line.quantity - 1 })}
                className={step}
              >
                −
              </button>
              <span aria-live="polite" className="w-6 text-center font-bold tabular-nums">{line.quantity}</span>
              <button
                type="button"
                aria-label={tm.oneMore}
                disabled={line.quantity >= MAX_BIKES_PER_MODEL}
                onClick={() => updateLine(i, { quantity: line.quantity + 1 })}
                className={step}
              >
                +
              </button>
            </div>
          </div>
        ))}
        <div className="flex items-start gap-3">
          <button type="button" onClick={handleAvailability} disabled={invalidRange} className={`${ghost} shrink-0`}>
            {tm.checkAvail}
          </button>
          {avail.length > 0 && (
            <div className="text-xs space-y-1">
              {avail.map((line) => (
                <p key={line} className="font-bold">{line}</p>
              ))}
            </div>
          )}
        </div>
        {deposited && <p className="text-xs text-[#6a6a74]">{tm.priceChangeNote}</p>}
        {preview && (
          <dl className="space-y-2 rounded-xl bg-[#fafafa] border border-[#ebebef] p-4">
            <Row label={tm.newTotal} value={formatMoney(preview.total_rental_amount - preview.discount_amount)} />
            <Row
              label={tm.difference}
              value={`${preview.price_difference < 0 ? '−' : '+'}${formatMoney(Math.abs(preview.price_difference))}`}
            />
            {!deposited && <Row label={tm.deposit30} value={formatMoney(preview.deposit_amount)} />}
            <Row label={tm.remainingAtPickup} value={formatMoney(preview.remaining_amount)} />
            {(preview.refund_amount ?? 0) > 0 && (
              <Row label={tm.refundPending} value={formatMoney(preview.refund_amount ?? 0)} />
            )}
          </dl>
        )}
        {invalidRange && <p className="text-xs text-rose-700 font-bold">{tm.returnAfterPickup}</p>}
        {error && <p className="text-xs text-rose-700 font-bold bg-rose-50 border border-rose-200 rounded-xl p-3">{error}</p>}
      </div>
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onClose} className={ghost}>{tm.cancel}</button>
        <button type="button" onClick={handleSubmit} disabled={busy || invalidRange} className={primary}>
          {busy ? (preview ? tm.saving : tm.calculating) : preview ? tm.save : tm.seePrice}
        </button>
      </div>
    </Modal>
  );
}

export function ExtendRentalModal({
  ag,
  onClose,
  onChanged,
  onPay,
}: Props & { onPay: (amount: number) => Promise<void> }) {
  const { t } = useLanguage();
  const tm = t.account.modals;
  const current = toLocal(ag.expected_return_at);
  const [newReturn, setNewReturn] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExtendRentalResponse | null>(null);

  const invalid = new Date(newReturn) <= new Date(current);

  const handleSubmit = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await extendRental(ag.agreement_id, { new_expected_return_at: toIso(newReturn) }));
      onChanged();
    } catch (e) {
      // 409: insurance (TNDS) expiry or 2,000 km maintenance threshold
      setError(e instanceof Error ? e.message : tm.extendFailed);
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <Modal title={tm.extendedTitle} onClose={onClose}>
        <dl className="space-y-2 text-sm">
          <Row label={tm.extraDays} value={tm.daysUnit(result.extra_days)} />
          <Row label={tm.extendFee} value={formatMoney(result.additional_rental_amount)} />
          <Row label={tm.newTotal} value={formatMoney(result.total_rental_amount)} />
          <Row label={tm.remaining} value={formatMoney(result.remaining_amount)} />
        </dl>
        {result.shortageWarning && (
          <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
            {tm.shortage}
          </p>
        )}
        {result.additional_rental_amount > 0 && (
          <PayButton
            onPay={() => onPay(result.additional_rental_amount)}
            label={tm.payExtra}
          />
        )}
        <div>
          <button type="button" onClick={onClose} className={ghost}>{tm.close}</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={tm.extendTitle} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-[#6a6a74]">{tm.currentReturn} <strong>{current.replace('T', ' ')}</strong></p>
        <div>
          <label className="block text-xs font-bold mb-1">{tm.newReturn}</label>
          <DateTimeField label={tm.newReturn} value={newReturn} onChange={setNewReturn} min={current} controlClassName={field} />
        </div>
        {invalid && <p className="text-xs text-rose-700 font-bold">{tm.newAfterCurrent}</p>}
        {error && <p className="text-xs text-rose-700 font-bold bg-rose-50 border border-rose-200 rounded-xl p-3">{error}</p>}
      </div>
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onClose} className={ghost}>{tm.cancel}</button>
        <button type="button" onClick={handleSubmit} disabled={busy || invalid} className={primary}>
          {busy ? tm.extending : tm.extend}
        </button>
      </div>
    </Modal>
  );
}

function PayButton({ onPay, label }: { onPay: () => Promise<void>; label: string }) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={busy}
        className={primary}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await onPay();
          } catch (e) {
            setError(e instanceof Error ? e.message : t.account.modals.payInitFailed);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? t.account.modals.processing : label}
      </button>
      {error && <p className="text-xs text-rose-700 font-bold">{error}</p>}
    </div>
  );
}
