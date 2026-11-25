'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { RentalAgreement, RentalAgreementItem } from '@shared/types';
import Navbar from '@/components/Navbar';
import { useAuth } from '@/context/auth-context';
import { getAgreementDetails } from '@/services/api';
import {
  STATUS_BADGE,
  formatFullDateTime,
  formatDateTime,
  formatMmSs,
  formatMoney,
  shortCode,
  useCountdown,
} from '@/lib/rental-format';

const PHOTO_LABELS = ['Đầu xe', 'Đuôi xe', 'Bên trái', 'Bên phải'];
const card = 'bg-white border border-slate-200 rounded-2xl p-6';

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">{children}</main>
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

const btn =
  'inline-flex items-center min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm';

function PhotoGrid({ photos }: { photos?: string[] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {PHOTO_LABELS.map((label, i) => (
        <figure key={label} className="space-y-1.5">
          <div className="aspect-[4/3] rounded-xl bg-slate-100 overflow-hidden flex items-center justify-center">
            {photos?.[i] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photos[i]} alt={label} className="w-full h-full object-cover" />
            ) : (
              <span className="text-xs text-slate-400">Chưa có ảnh</span>
            )}
          </div>
          <figcaption className="text-xs text-slate-500 text-center">{label}</figcaption>
        </figure>
      ))}
    </div>
  );
}

function ItemSection({ item }: { item: RentalAgreementItem }) {
  const handedOver = item.status === 'CHECKED_OUT' || item.status === 'CHECKED_IN';
  const odo = (n?: number | null) => (n == null ? '—' : `${n.toLocaleString('vi-VN')} km`);
  return (
    <>
      <div className={`${card} flex flex-wrap items-center gap-5`}>
        <div className="w-36 h-24 rounded-2xl bg-slate-100 overflow-hidden flex-none">
          {item.model?.thumbnail_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.model.thumbnail_url} alt={item.model.model_name} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">Chưa có ảnh</div>
          )}
        </div>
        <div className="flex-1 basis-60 space-y-1.5">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Xe được gán</span>
          <div className="text-xl font-extrabold">{item.model?.model_name ?? 'Xe thuê'}</div>
          {item.vehicle ? (
            <span className="inline-block font-mono text-[15px] font-bold px-2.5 py-1 border-2 border-slate-900 rounded-lg">
              {item.vehicle.license_plate}
            </span>
          ) : (
            <span className="inline-block text-sm text-slate-500">Chưa gán xe</span>
          )}
        </div>
        <dl className="flex gap-6 text-sm">
          <div>
            <dt className="text-slate-500">ODO lúc nhận</dt>
            <dd className="font-bold text-base">{odo(item.checkout_odometer)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">ODO lúc trả</dt>
            <dd className="font-bold text-base">{odo(item.checkin_odometer)}</dd>
          </div>
        </dl>
      </div>

      {handedOver && (
        <div className={`${card} space-y-4`}>
          <h2 className="text-lg font-bold">Biên bản bàn giao xe</h2>
          <PhotoGrid photos={item.checkout_photos} />
          {!!item.accessories?.length && (
            <div className="flex flex-wrap gap-2">
              {item.accessories.map((a) => (
                <span key={a.name} className="text-sm font-semibold bg-emerald-100 text-emerald-800 px-3 py-1.5 rounded-xl">
                  {a.quantity} × {a.name}
                </span>
              ))}
            </div>
          )}
          {item.checkout_condition && (
            <p className="text-sm text-slate-700 bg-slate-50 rounded-xl px-4 py-3">
              <strong>Tình trạng:</strong> {item.checkout_condition}
            </p>
          )}
        </div>
      )}

      {item.status === 'CHECKED_IN' && (
        <div className={`${card} space-y-4`}>
          <h2 className="text-lg font-bold">Biên bản nhận lại xe</h2>
          <PhotoGrid photos={item.checkin_photos} />
          {item.checkin_condition && (
            <p className="text-sm text-slate-700 bg-slate-50 rounded-xl px-4 py-3">
              <strong>Tình trạng:</strong> {item.checkin_condition}
            </p>
          )}
          {item.penalty_amount > 0 && (
            <p className="text-sm font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
              Phí phạt: {formatMoney(item.penalty_amount)}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function Progress({ ag }: { ag: RentalAgreement }) {
  const items = ag.items ?? [];
  const pickedAt = items.map((i) => i.actual_pickup_at).filter((x): x is string => !!x).sort()[0];
  const returnedAt = items.map((i) => i.actual_return_at).filter((x): x is string => !!x).sort().reverse()[0];
  const deposited = ag.payment_status !== 'UNPAID';
  const pickedUp = !!pickedAt || ['CHECKED_OUT', 'INCIDENT_PROCESSING', 'COMPLETED'].includes(ag.status);
  const returned = ag.status === 'COMPLETED';
  const steps = [
    { label: 'Đặt xe', done: true, sub: formatDateTime(ag.created_at) },
    { label: 'Đã cọc 30%', done: deposited, sub: formatMoney(ag.deposit_amount) },
    {
      label: 'Nhận xe',
      done: pickedUp,
      sub: pickedAt ? formatDateTime(pickedAt) : `Dự kiến ${formatDateTime(ag.expected_pickup_at)}`,
    },
    {
      label: 'Trả xe',
      done: returned,
      sub: returnedAt ? formatDateTime(returnedAt) : `Dự kiến ${formatDateTime(ag.expected_return_at)}`,
    },
  ];
  return (
    <ol aria-label="Tiến trình đơn" className={`${card} grid grid-cols-2 sm:grid-cols-4 gap-4 list-none`}>
      {steps.map((s) => (
        <li key={s.label} className="space-y-2">
          <span className={`block h-1.5 rounded-full ${s.done ? 'bg-indigo-600' : 'bg-slate-200'}`} />
          <span className={`block text-[13px] font-bold ${s.done ? '' : 'text-slate-500'}`}>{s.label}</span>
          <span className="block text-xs text-slate-500">{s.sub}</span>
        </li>
      ))}
    </ol>
  );
}

function PendingNotice({ ag }: { ag: RentalAgreement }) {
  const left = useCountdown(ag.booking_expires_at);
  const expired = left !== null && left <= 0;
  return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm font-semibold text-amber-900">
        {expired
          ? 'Đã quá hạn cọc. Đơn sẽ được hủy tự động.'
          : `Đơn đang giữ chỗ. Còn ${left === null ? '—' : formatMmSs(left)} để thanh toán cọc ${formatMoney(ag.deposit_amount)}.`}
      </p>
      {!expired && (
        <Link href={`/booking/${ag.agreement_id}/payment`} className={btn}>
          Thanh toán cọc
        </Link>
      )}
    </div>
  );
}

export default function RentalDetailPage({ params }: { params: { id: string } }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [ag, setAg] = useState<RentalAgreement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);

  const isCustomer = user?.type === 'CUSTOMER';
  const userId = user?.id;

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    setNotFound(false);
    getAgreementDetails(params.id)
      .then((data) => {
        if (!data || (userId && data.customer_id !== userId)) setNotFound(true);
        else setAg(data);
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : 'Không thể tải đơn thuê';
        if (/không tìm thấy|not found|404/i.test(msg)) setNotFound(true);
        else setError(msg);
      })
      .finally(() => setLoading(false));
  }, [params.id, userId]);

  useEffect(() => {
    if (isAuthenticated && isCustomer) load();
  }, [isAuthenticated, isCustomer, load]);

  if (isLoading || (isAuthenticated && isCustomer && loading)) {
    return (
      <Shell>
        <div className="space-y-4 animate-pulse">
          <div className="h-9 w-72 bg-slate-200 rounded-xl" />
          <div className="h-24 bg-slate-200 rounded-2xl" />
          <div className="h-64 bg-slate-200 rounded-2xl" />
        </div>
      </Shell>
    );
  }
  if (!isAuthenticated) {
    return (
      <Shell>
        <MessageCard
          title="Bạn chưa đăng nhập"
          text="Đăng nhập để xem chi tiết đơn thuê."
          action={<Link href="/login" className={btn}>Đăng nhập</Link>}
        />
      </Shell>
    );
  }
  if (!isCustomer) {
    return (
      <Shell>
        <MessageCard title="Trang dành cho khách hàng" text="Tài khoản nhân viên không xem được đơn thuê cá nhân tại đây." />
      </Shell>
    );
  }
  if (error) {
    return (
      <Shell>
        <MessageCard
          title="Không tải được đơn thuê"
          text={error}
          action={<button type="button" onClick={load} className={btn}>Thử lại</button>}
        />
      </Shell>
    );
  }
  if (notFound || !ag) {
    return (
      <Shell>
        <MessageCard
          title="Không tìm thấy đơn thuê"
          text="Đơn không tồn tại hoặc không thuộc tài khoản của bạn."
          action={<Link href="/my-rentals" className={btn}>Về danh sách đơn</Link>}
        />
      </Shell>
    );
  }

  const badge = STATUS_BADGE[ag.status];
  const items = ag.items ?? [];
  const penalties = items.reduce((s, i) => s + (i.penalty_amount || 0), 0);
  const depositPaid = ag.payment_status === 'DEPOSITED' || ag.payment_status === 'FULLY_PAID';
  const phone = ag.pickup_branch?.phone;
  const row = 'flex justify-between gap-4';

  return (
    <Shell>
      <Link href="/my-rentals" className="inline-block text-sm font-semibold text-indigo-600 hover:text-indigo-700">
        ← Đơn thuê của tôi
      </Link>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-extrabold tracking-tight">Đơn {shortCode(ag.agreement_id)}</h1>
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badge.className}`}>{badge.label}</span>
        </div>
        <p className="text-sm text-slate-500">Đặt lúc {formatFullDateTime(ag.created_at)}</p>
      </div>

      {ag.status === 'CANCELLED' ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 text-sm text-rose-900">
          <strong>Đơn đã bị hủy.</strong> {ag.cancel_reason ? `Lý do: ${ag.cancel_reason}` : ''}
        </div>
      ) : (
        <Progress ag={ag} />
      )}
      {ag.status === 'PENDING_DEPOSIT' && <PendingNotice ag={ag} />}

      <div className="flex flex-wrap gap-6 items-start">
        <section className="flex-[999_1_560px] min-w-0 space-y-5">
          {items.map((it) => (
            <ItemSection key={it.item_id} item={it} />
          ))}
        </section>

        <aside className="flex-1 basis-80 min-w-0 space-y-5">
          <div className={`${card} space-y-4`}>
            <h2 className="font-bold">Lịch trình</h2>
            <div className="space-y-1">
              <span className="text-xs font-semibold text-slate-500">
                NHẬN XE · {formatDateTime(ag.expected_pickup_at)}
              </span>
              <div className="text-sm font-semibold">{ag.pickup_branch?.branch_name ?? '—'}</div>
              <div className="text-[13px] text-slate-500">{ag.pickup_branch?.address}</div>
            </div>
            <div className="space-y-1 pt-4 border-t border-slate-100">
              <span className="text-xs font-semibold text-slate-500">
                TRẢ XE · {formatDateTime(ag.expected_return_at)}
              </span>
              <div className="text-sm font-semibold">{ag.return_branch?.branch_name ?? '—'}</div>
              <div className="text-[13px] text-slate-500">{ag.return_branch?.address}</div>
            </div>
          </div>

          <div className={`${card} space-y-3`}>
            <h2 className="font-bold">Thanh toán</h2>
            <dl className="space-y-2.5 text-sm">
              {items.map((it) => (
                <div key={it.item_id} className={row}>
                  <dt className="text-slate-500">
                    {it.model?.model_name ?? 'Xe'} ({it.rental_days} ngày × {formatMoney(it.daily_price)})
                  </dt>
                  <dd className="font-semibold whitespace-nowrap">{formatMoney(it.rental_days * it.daily_price)}</dd>
                </div>
              ))}
              <div className={row}>
                <dt className="text-slate-500">Giảm giá</dt>
                <dd className="font-semibold">{formatMoney(ag.discount_amount)}</dd>
              </div>
              {depositPaid && (
                <div className={row}>
                  <dt className="text-slate-500">Đã cọc</dt>
                  <dd className="font-semibold text-emerald-800">−{formatMoney(ag.deposit_amount)}</dd>
                </div>
              )}
              {penalties > 0 && (
                <div className={row}>
                  <dt className="text-slate-500">Phí phạt</dt>
                  <dd className="font-semibold text-rose-700">{formatMoney(penalties)}</dd>
                </div>
              )}
              <div className={`${row} pt-3 border-t border-dashed border-slate-200 text-base`}>
                {ag.payment_status === 'FULLY_PAID' ? (
                  <dt className="font-bold text-emerald-800">Đã thanh toán đủ</dt>
                ) : (
                  <>
                    <dt className="font-bold">Còn lại</dt>
                    <dd className="font-extrabold">{formatMoney(ag.remaining_amount + penalties)}</dd>
                  </>
                )}
              </div>
            </dl>
          </div>

          <div className="bg-indigo-50 rounded-2xl p-5 space-y-1.5">
            <span className="block text-sm font-bold text-indigo-900">Cần gia hạn hoặc gặp sự cố?</span>
            {phone ? (
              <a href={`tel:${phone.replace(/\s/g, '')}`} className="inline-flex items-center min-h-[44px] text-sm font-semibold text-indigo-700">
                Gọi trạm: {phone}
              </a>
            ) : (
              <span className="text-sm text-indigo-700">Vui lòng liên hệ trạm nhận xe.</span>
            )}
          </div>
        </aside>
      </div>
    </Shell>
  );
}
