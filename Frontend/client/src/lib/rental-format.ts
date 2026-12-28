import { useEffect, useState } from 'react';
import type {
  AgreementRefund,
  AgreementStatus,
  CancelBookingResponse,
  CancelReason,
  DebtType,
  PaymentStatus,
  RentalAgreement,
  RentalAgreementItem,
} from '@shared/types';

import type { Dictionary } from '@/i18n/vi';

const STATUS_BADGE_CLASS: Record<AgreementStatus, string> = {
  PENDING_DEPOSIT: 'bg-amber-100 text-amber-800',
  CONFIRMED: 'bg-indigo-100 text-indigo-800',
  CHECKED_OUT: 'bg-blue-100 text-blue-800',
  INCIDENT_PROCESSING: 'bg-rose-100 text-rose-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-slate-100 text-slate-700',
};

/** Label (current language) + Tailwind class for an agreement status. */
export const statusBadge = (status: AgreementStatus, t: Dictionary) => ({
  label: t.common.agreementStatus[status] ?? status,
  className: STATUS_BADGE_CLASS[status],
});

export function formatCancelReason(reason: string | null | undefined, t: Dictionary): string {
  if (!reason) return '';
  const key = reason.trim().toUpperCase() as CancelReason;
  return t.common.cancelReason[key] || reason;
}

export function formatDebtType(type: string | null | undefined, t: Dictionary): string {
  if (!type) return t.common.debtType.OTHER;
  const key = type.trim().toUpperCase() as DebtType;
  return t.common.debtType[key] || type;
}

export const paymentStatusLabel = (status: PaymentStatus, t: Dictionary): string =>
  t.common.paymentStatus[status] ?? status;

export const formatMoney = (n: number): string => n.toLocaleString('vi-VN') + 'đ';

/** [NV-03] Câu cho khách biết khoản hoàn đang ở đâu. */
export function refundText(refund: AgreementRefund, t: Dictionary): string {
  const tr = t.account.refund;
  const money = formatMoney(refund.amount);
  const done = refund.status === 'SUCCESS';
  if (refund.payment_method === 'VNPAY') return done ? tr.vnpayDone(money) : tr.vnpayPending(money);
  return done ? tr.counterDone(money) : tr.counterPending(money);
}

/** Điều khách cần biết trước khi hủy đơn. Đã cọc mà qua giờ hẹn nhận xe thì mất cọc (BE1-18). */
export function cancelNotice(ag: RentalAgreement, t: Dictionary): string {
  const tr = t.account.refund;
  if (ag.status === 'PENDING_DEPOSIT') return tr.cancelUnpaid;
  if (new Date(ag.expected_pickup_at).getTime() <= Date.now()) return tr.cancelLate(formatMoney(ag.deposit_amount));
  return tr.cancelOnTime;
}

/** Số tiền được hoàn hoặc bị mất sau khi hủy, theo kết quả backend trả về. */
export function cancelResultText(result: CancelBookingResponse, t: Dictionary): string {
  const tr = t.account.refund;
  return [
    result.forfeited_amount ? tr.forfeited(formatMoney(result.forfeited_amount)) : '',
    result.refund_amount ? tr.willRefund(formatMoney(result.refund_amount)) : '',
  ]
    .filter(Boolean)
    .join(' ');
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** dd/MM HH:mm */
export const formatDateTime = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** dd/MM/yyyy HH:mm */
export const formatFullDateTime = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const shortCode = (agreementId: string): string => agreementId.slice(0, 8).toUpperCase();

/** Seconds left until `expiresAt` (ticks every second); null when there is no deadline. */
export function useCountdown(expiresAt?: string | null): number | null {
  const calc = () =>
    expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)) : null;
  const [left, setLeft] = useState<number | null>(calc);
  useEffect(() => {
    setLeft(calc());
    if (!expiresAt) return;
    const t = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt]);
  return left;
}

export const formatMmSs = (sec: number): string =>
  `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

/** Các xe còn trong đơn. Xe đã bỏ khỏi đơn thì không tính; đơn bị hủy thì vẫn trả các xe đã đặt. */
export function currentItems(ag: RentalAgreement): RentalAgreementItem[] {
  return (ag.items ?? []).filter((i) => ag.status === 'CANCELLED' || i.status !== 'CANCELLED');
}
