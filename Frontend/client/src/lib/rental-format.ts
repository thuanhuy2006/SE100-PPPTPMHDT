import { useEffect, useState } from 'react';
import type { AgreementStatus } from '@shared/types';

export const STATUS_BADGE: Record<AgreementStatus, { label: string; className: string }> = {
  PENDING_DEPOSIT: { label: 'Chờ cọc', className: 'bg-amber-100 text-amber-800' },
  CONFIRMED: { label: 'Đã cọc – chờ nhận xe', className: 'bg-indigo-100 text-indigo-800' },
  CHECKED_OUT: { label: 'Đang thuê', className: 'bg-blue-100 text-blue-800' },
  INCIDENT_PROCESSING: { label: 'Đang xử lý sự cố', className: 'bg-rose-100 text-rose-800' },
  COMPLETED: { label: 'Hoàn tất', className: 'bg-emerald-100 text-emerald-800' },
  CANCELLED: { label: 'Đã hủy', className: 'bg-slate-100 text-slate-700' },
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
