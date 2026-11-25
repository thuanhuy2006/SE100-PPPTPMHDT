'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { AgreementStatus, RentalAgreement } from '@shared/types';
import Navbar from '@/components/Navbar';
import { useAuth } from '@/context/auth-context';
import { fetchMyAgreements } from '@/services/api';
import {
  STATUS_BADGE,
  formatDateTime,
  formatMmSs,
  formatMoney,
  shortCode,
  useCountdown,
} from '@/lib/rental-format';

type TabKey = 'ALL' | 'PENDING_DEPOSIT' | 'CONFIRMED' | 'CHECKED_OUT' | 'COMPLETED' | 'CANCELLED';

const TABS: { key: TabKey; label: string; statuses: AgreementStatus[] }[] = [
  { key: 'ALL', label: 'Tất cả', statuses: [] },
  { key: 'PENDING_DEPOSIT', label: 'Chờ cọc', statuses: ['PENDING_DEPOSIT'] },
  { key: 'CONFIRMED', label: 'Sắp nhận', statuses: ['CONFIRMED'] },
  { key: 'CHECKED_OUT', label: 'Đang thuê', statuses: ['CHECKED_OUT', 'INCIDENT_PROCESSING'] },
  { key: 'COMPLETED', label: 'Hoàn tất', statuses: ['COMPLETED'] },
  { key: 'CANCELLED', label: 'Đã hủy', statuses: ['CANCELLED'] },
];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar />
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-6">{children}</main>
    </div>
  );
}

function MessageCard({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {text && <p className="text-sm text-slate-600">{text}</p>}
      {action}
    </div>
  );
}

function RentalCard({ ag }: { ag: RentalAgreement }) {
  const left = useCountdown(ag.status === 'PENDING_DEPOSIT' ? ag.booking_expires_at : null);
  const badge = STATUS_BADGE[ag.status];
  const items = ag.items ?? [];
  const first = items[0];
  const days = first?.rental_days ?? 1;
  const pending = ag.status === 'PENDING_DEPOSIT';
  const expired = pending && left !== null && left <= 0;

  let amountLabel = 'Tổng tiền';
  let amount = ag.total_rental_amount;
  if (pending) {
    amountLabel = 'Cần cọc 30%';
    amount = ag.deposit_amount;
  } else if (ag.status === 'CONFIRMED' || ag.status === 'CHECKED_OUT') {
    amountLabel = 'Còn lại';
    amount = ag.remaining_amount;
  }

  return (
    <article className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center gap-5">
      <div className="w-full sm:w-28 h-40 sm:h-20 rounded-2xl bg-slate-100 overflow-hidden flex-none">
        {first?.model?.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={first.model.thumbnail_url} alt={first.model.model_name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">Chưa có ảnh</div>
        )}
      </div>

      <div className="flex-1 min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold">
            {first?.model?.model_name ?? 'Xe thuê'}
            {items.length > 1 ? ` +${items.length - 1} xe` : ''}
          </h2>
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badge.className}`}>{badge.label}</span>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
          <span>
            {formatDateTime(ag.expected_pickup_at)} → {formatDateTime(ag.expected_return_at)} · {days} ngày
          </span>
          <span>
            {ag.pickup_branch?.branch_name ?? '—'} → {ag.return_branch?.branch_name ?? '—'}
          </span>
        </div>
        <div className="text-xs text-slate-500">
          Mã đơn {shortCode(ag.agreement_id)} · Biển số {first?.vehicle?.license_plate ?? 'Chưa gán xe'}
        </div>
      </div>

      <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-3 sm:w-56 sm:text-right">
        <div>
          <div className="text-xs text-slate-500">{amountLabel}</div>
          <div className="text-lg font-extrabold">{formatMoney(amount)}</div>
        </div>
        {pending ? (
          <div className="flex flex-col items-end gap-2">
            {left !== null &&
              (expired ? (
                <span className="text-xs font-semibold bg-rose-100 text-rose-800 px-2.5 py-1 rounded-full">
                  Đã quá hạn cọc
                </span>
              ) : (
                <span className="text-xs font-semibold bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">
                  Còn {formatMmSs(left)} để cọc
                </span>
              ))}
            {!expired && (
              <Link
                href={`/booking/${ag.agreement_id}/payment`}
                className="inline-flex items-center min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm"
              >
                Thanh toán cọc
              </Link>
            )}
          </div>
        ) : (
          <Link
            href={`/my-rentals/${ag.agreement_id}`}
            className="inline-flex items-center min-h-[44px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 font-semibold text-sm"
          >
            Xem chi tiết
          </Link>
        )}
      </div>
    </article>
  );
}

export default function MyRentalsPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [agreements, setAgreements] = useState<RentalAgreement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('ALL');

  const customerId = user?.type === 'CUSTOMER' ? user.id : null;

  const load = useCallback(() => {
    if (!customerId) return;
    setError(null);
    setAgreements(null);
    fetchMyAgreements(customerId)
      .then(setAgreements)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không thể tải danh sách đơn thuê'));
  }, [customerId]);

  useEffect(load, [load]);

  const counts = useMemo(() => {
    const c = {} as Record<TabKey, number>;
    TABS.forEach((t) => {
      c[t.key] = (agreements ?? []).filter((a) => t.key === 'ALL' || t.statuses.includes(a.status)).length;
    });
    return c;
  }, [agreements]);

  const rows = useMemo(() => {
    const def = TABS.find((t) => t.key === tab)!;
    return (agreements ?? []).filter((a) => tab === 'ALL' || def.statuses.includes(a.status));
  }, [agreements, tab]);

  if (isLoading) {
    return (
      <Shell>
        <div className="space-y-4 animate-pulse">
          <div className="h-9 w-64 bg-slate-200 rounded-xl" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 bg-slate-200 rounded-2xl" />
          ))}
        </div>
      </Shell>
    );
  }
  if (!isAuthenticated) {
    return (
      <Shell>
        <MessageCard
          title="Bạn chưa đăng nhập"
          text="Đăng nhập để xem các đơn thuê xe của bạn."
          action={
            <Link href="/login" className="inline-flex items-center min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm">
              Đăng nhập
            </Link>
          }
        />
      </Shell>
    );
  }
  if (!customerId) {
    return (
      <Shell>
        <MessageCard title="Trang dành cho khách hàng" text="Tài khoản nhân viên không có danh sách đơn thuê cá nhân." />
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-3xl font-extrabold tracking-tight">Đơn thuê của tôi</h1>
          <p className="text-slate-500">Theo dõi tiền cọc, lịch nhận xe và biên bản bàn giao.</p>
        </div>
        <Link href="/vehicles" className="inline-flex items-center min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm">
          + Đặt xe mới
        </Link>
      </div>

      <div role="tablist" aria-label="Lọc theo trạng thái" className="flex flex-wrap gap-1 p-1 bg-white border border-slate-200 rounded-2xl self-start w-fit max-w-full">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`min-h-[44px] px-3.5 rounded-xl text-sm font-semibold ${
              tab === t.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
            <span className="ml-1.5 text-xs opacity-75">{counts[t.key]}</span>
          </button>
        ))}
      </div>

      {error ? (
        <MessageCard
          title="Không tải được đơn thuê"
          text={error}
          action={
            <button type="button" onClick={load} className="inline-flex items-center min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm">
              Thử lại
            </button>
          }
        />
      ) : agreements === null ? (
        <div className="space-y-4 animate-pulse">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 bg-slate-200 rounded-2xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl py-12 px-6 text-center space-y-3">
          <p className="font-bold">Chưa có đơn nào ở trạng thái này</p>
          <Link href="/vehicles" className="text-sm font-semibold text-indigo-600 hover:text-indigo-700">
            Khám phá dòng xe →
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((ag) => (
            <RentalCard key={ag.agreement_id} ag={ag} />
          ))}
        </div>
      )}
    </Shell>
  );
}
