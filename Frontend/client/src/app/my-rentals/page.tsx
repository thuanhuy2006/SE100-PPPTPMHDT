'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, CalendarDays, Clock, MapPin, Plus } from 'lucide-react';
import type { AgreementStatus, ReceivableDebt, RentalAgreement } from '@shared/types';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { cancelBooking, fetchMyAgreements, fetchMyDebts } from '@/services/api';
import {
  STATUS_BADGE,
  formatDateTime,
  formatDebtType,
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
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-[1000px] w-full mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-6">
        {children}
      </main>
      <Footer />
    </div>
  );
}

function MessageCard({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-[#ebebef] rounded-3xl p-10 text-center space-y-3 shadow-sm">
      <h2 className="text-xl font-bold text-[#141419]">{title}</h2>
      {text && <p className="text-sm text-[#6a6a74] max-w-md mx-auto">{text}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

function RentalCard({ ag, onCancelled }: { ag: RentalAgreement; onCancelled: () => void }) {
  const toast = useToast();
  const left = useCountdown(ag.status === 'PENDING_DEPOSIT' ? ag.booking_expires_at : null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const badge = STATUS_BADGE[ag.status];
  const items = ag.items ?? [];
  const first = items[0];
  const days = first?.rental_days ?? 1;
  const pending = ag.status === 'PENDING_DEPOSIT';
  const canCancel = ag.status === 'PENDING_DEPOSIT' || ag.status === 'CONFIRMED';
  const expired = pending && left !== null && left <= 0;

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await cancelBooking(ag.agreement_id);
      setConfirmingCancel(false);
      toast.warning('Đã hủy đơn thuê xe', `Đơn ${shortCode(ag.agreement_id)} đã được hủy.`);
      onCancelled();
    } catch (err: any) {
      toast.error('Không thể hủy đơn thuê', err?.message || 'Vui lòng thử lại sau.');
    } finally {
      setCancelling(false);
    }
  };

  let amountLabel = 'Tổng tiền thuê';
  let amount = ag.total_rental_amount;
  if (pending) {
    amountLabel = 'Cần cọc 30%';
    amount = ag.deposit_amount;
  } else if (ag.status === 'CONFIRMED' || ag.status === 'CHECKED_OUT') {
    amountLabel = 'Còn lại khi nhận';
    amount = ag.remaining_amount;
  }

  return (
    <article className="bg-white border border-[#ebebef] hover:border-[#ffc709] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center gap-5 shadow-sm hover:shadow-md transition">
      <div className="w-full sm:w-32 h-36 sm:h-24 rounded-2xl bg-[#fafafa] border border-[#ebebef] p-2 overflow-hidden flex-none flex items-center justify-center">
        {first?.model?.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={first.model.thumbnail_url}
            alt={first.model.model_name}
            className="w-full h-full object-contain"
          />
        ) : (
          <span className="text-xs text-[#8a8a94]">Chưa có ảnh</span>
        )}
      </div>

      <div className="flex-1 min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base sm:text-lg font-bold text-[#141419]">
            {first?.model?.model_name ?? 'Xe thuê'}
            {items.length > 1 ? ` +${items.length - 1} xe` : ''}
          </h2>
          <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${badge.className}`}>
            {badge.label}
          </span>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs sm:text-sm text-[#6a6a74]">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-[#ff8800] shrink-0" />
            {formatDateTime(ag.expected_pickup_at)} → {formatDateTime(ag.expected_return_at)} ({days} ngày)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#ff8800] shrink-0" />
            {ag.pickup_branch?.branch_name ?? '—'} → {ag.return_branch?.branch_name ?? '—'}
          </span>
        </div>

        <div className="text-xs text-[#8a8a94] flex flex-wrap gap-x-3 gap-y-1">
          <span>
            Mã đơn: <strong className="text-[#141419]">{shortCode(ag.agreement_id)}</strong>
          </span>
          <span>·</span>
          <span>
            Biển số:{' '}
            <strong className="text-[#141419]">
              {first?.vehicle?.license_plate ?? 'Sẽ gán trước giờ nhận'}
            </strong>
          </span>
        </div>
      </div>

      <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-3 sm:w-52 sm:text-right pt-3 sm:pt-0 border-t sm:border-t-0 border-[#ebebef]">
        <div>
          <div className="text-xs text-[#8a8a94]">{amountLabel}</div>
          <div className="text-xl font-bold text-[#141419]">{formatMoney(amount)}</div>
        </div>

        {pending ? (
          <div className="flex flex-col items-end gap-2">
            {left !== null &&
              (expired ? (
                <span className="text-xs font-bold bg-rose-100 text-rose-800 px-2.5 py-1 rounded-full">
                  Đã quá hạn cọc
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-bold bg-[#ffc709]/20 text-[#7A5100] px-2.5 py-1 rounded-full">
                  <Clock className="w-3 h-3" />
                  Còn {formatMmSs(left)}
                </span>
              ))}
            {!expired && (
              <Link
                href={`/booking/${ag.agreement_id}/payment`}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-xs uppercase tracking-wide transition"
              >
                Thanh toán cọc
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        ) : (
          <Link
            href={`/my-rentals/${ag.agreement_id}`}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-[#ced4da] hover:border-[#141419] text-[#141419] font-bold text-xs transition"
          >
            Xem chi tiết
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}

        {canCancel && (
          confirmingCancel ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancel}
                className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition"
              >
                {cancelling ? 'Đang hủy...' : 'Xác nhận hủy'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingCancel(false)}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[#ced4da] text-[#6a6a74] hover:text-[#141419]"
              >
                Giữ lại
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              className="text-xs font-semibold text-rose-600 hover:underline"
            >
              Hủy đơn
            </button>
          )
        )}
      </div>
    </article>
  );
}

export default function MyRentalsPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [agreements, setAgreements] = useState<RentalAgreement[] | null>(null);
  const [unpaidDebts, setUnpaidDebts] = useState<ReceivableDebt[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('ALL');

  const customerId = user?.type === 'CUSTOMER' ? user.id : null;

  const load = useCallback(() => {
    if (!customerId) return;
    setError(null);
    setAgreements(null);
    Promise.all([
      fetchMyAgreements(customerId),
      fetchMyDebts(customerId).catch(() => [] as ReceivableDebt[]),
    ])
      .then(([agList, debtList]) => {
        setAgreements(agList);
        setUnpaidDebts((debtList || []).filter((d) => d.status === 'UNPAID'));
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'Không thể tải danh sách đơn thuê'),
      );
  }, [customerId]);

  useEffect(load, [load]);

  const counts = useMemo(() => {
    const c = {} as Record<TabKey, number>;
    TABS.forEach((t) => {
      c[t.key] = (agreements ?? []).filter(
        (a) => t.key === 'ALL' || t.statuses.includes(a.status),
      ).length;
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
          <div className="h-9 w-64 bg-zinc-200 rounded-xl" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 bg-zinc-200 rounded-2xl" />
          ))}
        </div>
      </Shell>
    );
  }

  if (!isAuthenticated) {
    return (
      <Shell>
        <MessageCard
          title="Đăng nhập để xem đơn thuê"
          text="Theo dõi lịch trình nhận trả xe, tiền cọc và biên bản bàn giao ngay trên tài khoản của bạn."
          action={
            <Link
              href="/login?redirect=/my-rentals"
              className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition"
            >
              Đăng nhập ngay
              <ArrowRight className="w-4 h-4" />
            </Link>
          }
        />
      </Shell>
    );
  }

  if (!customerId) {
    return (
      <Shell>
        <MessageCard
          title="Khu vực dành cho khách hàng"
          text="Tài khoản quản trị hoặc nhân viên không có danh sách đơn thuê cá nhân."
        />
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
            Lịch sử thuê xe
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-[#141419]">Đơn thuê của tôi</h1>
        </div>
        <Link
          href="/vehicles"
          className="inline-flex items-center gap-1.5 h-11 px-5 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition shadow-sm"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          Đặt xe mới
        </Link>
      </div>

      {/* Unpaid Debts Banner (synced with Admin /debts) */}
      {unpaidDebts.length > 0 && (
        <section className="bg-rose-50 border border-rose-200 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-rose-800">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-sm sm:text-base font-bold">
                Bạn có {unpaidDebts.length} khoản công nợ chưa thanh toán
              </h2>
            </div>
            <span className="text-base font-extrabold text-rose-700">
              Tổng: {formatMoney(unpaidDebts.reduce((s, d) => s + Number(d.amount || 0), 0))}
            </span>
          </div>
          <div className="space-y-2">
            {unpaidDebts.map((d) => (
              <div
                key={d.debt_id}
                className="bg-white border border-rose-200/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <span className="inline-block font-bold text-rose-700">
                    {formatDebtType(d.debt_type)}
                  </span>
                  {d.description && <p className="text-[#6a6a74]">{d.description}</p>}
                </div>
                <div className="text-right">
                  <div className="font-bold text-rose-700 text-sm">{formatMoney(d.amount)}</div>
                  {d.due_date && (
                    <div className="text-[11px] text-[#8a8a94]">
                      Hạn: {new Date(d.due_date).toLocaleDateString('vi-VN')}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-rose-800/85">
            Tài khoản tạm thời không thể đặt xe mới cho đến khi tất toán công nợ tại trạm MotoRental gần nhất.
          </p>
        </section>
      )}

      {/* Filter Tabs */}
      <div
        role="tablist"
        aria-label="Lọc theo trạng thái"
        className="flex flex-wrap gap-1.5 p-1.5 bg-white border border-[#ebebef] rounded-2xl w-fit max-w-full"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`h-10 px-4 rounded-xl text-xs sm:text-sm font-bold transition ${
              tab === t.key
                ? 'bg-[#141419] text-[#ffc709]'
                : 'text-[#6a6a74] hover:bg-[#fafafa] hover:text-[#141419]'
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
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center h-11 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm"
            >
              Thử lại
            </button>
          }
        />
      ) : agreements === null ? (
        <div className="space-y-4 animate-pulse">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 bg-zinc-200 rounded-2xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-white border border-dashed border-[#ced4da] rounded-2xl py-14 px-6 text-center space-y-3">
          <p className="font-bold text-[#141419]">Chưa có đơn thuê nào ở trạng thái này</p>
          <Link
            href="/vehicles"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#141419] border-b-2 border-[#ffc709] pb-0.5 hover:text-[#f2ac00] transition"
          >
            Khám phá các dòng xe
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((ag) => (
            <RentalCard key={ag.agreement_id} ag={ag} onCancelled={load} />
          ))}
        </div>
      )}
    </Shell>
  );
}
