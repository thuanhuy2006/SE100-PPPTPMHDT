import { useEffect, useState } from 'react';
import type { AgreementStatus, CancelReason, DebtType, PaymentStatus } from '@shared/types';

export const STATUS_BADGE: Record<AgreementStatus, { label: string; className: string }> = {
  PENDING_DEPOSIT: { label: 'Chờ cọc', className: 'bg-amber-100 text-amber-800' },
  CONFIRMED: { label: 'Đã cọc – chờ nhận xe', className: 'bg-indigo-100 text-indigo-800' },
  CHECKED_OUT: { label: 'Đang thuê', className: 'bg-blue-100 text-blue-800' },
  INCIDENT_PROCESSING: { label: 'Đang xử lý sự cố', className: 'bg-rose-100 text-rose-800' },
  COMPLETED: { label: 'Hoàn tất', className: 'bg-emerald-100 text-emerald-800' },
  CANCELLED: { label: 'Đã hủy', className: 'bg-slate-100 text-slate-700' },
};

export const CANCEL_REASON_LABEL: Record<CancelReason, string> = {
  PAYMENT_FAILED: 'Quá hạn thanh toán đặt cọc (15 phút)',
  CUSTOMER_CANCELLED: 'Khách hàng chủ động hủy đơn',
  NO_SHOW: 'Khách không đến nhận xe theo lịch hẹn',
  CUSTOMER_FAULT: 'Hủy do chưa đủ điều kiện nhận xe',
  COMPANY_FAULT: 'Hủy do sự cố vận hành từ trạm',
};

export function formatCancelReason(reason?: string | null): string {
  if (!reason) return '';
  const key = reason.trim().toUpperCase() as CancelReason;
  return CANCEL_REASON_LABEL[key] || reason;
}

export const DEBT_TYPE_LABEL: Record<DebtType, string> = {
  DAMAGE_COMPENSATION: 'Bồi thường hư hại',
  LOST_ACCESSORY: 'Mất phụ kiện',
  LATE_RETURN: 'Trả xe trễ hạn',
  TRAFFIC_FINE: 'Phạt nguội CSGT',
  OTHER: 'Phát sinh khác',
};

export function formatDebtType(type?: string | null): string {
  if (!type) return 'Phát sinh khác';
  const key = type.trim().toUpperCase() as DebtType;
  return DEBT_TYPE_LABEL[key] || type;
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  UNPAID: 'Chưa thanh toán',
  DEPOSITED: 'Đã đặt cọc 30%',
  FULLY_PAID: 'Đã thanh toán đủ',
};

export const formatMoney = (n: number): string => n.toLocaleString('vi-VN') + 'đ';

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
