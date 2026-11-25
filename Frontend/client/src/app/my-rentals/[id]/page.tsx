'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, PhoneCall, User as UserIcon } from 'lucide-react';
import type { RentalAgreement, RentalAgreementItem } from '@shared/types';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { cancelBooking, getAgreementDetails } from '@/services/api';
import {
  STATUS_BADGE,
  formatCancelReason,
  formatFullDateTime,
  formatDateTime,
  formatMmSs,
  formatMoney,
  shortCode,
  useCountdown,
} from '@/lib/rental-format';

const PHOTO_LABELS = ['Đầu xe', 'Đuôi xe', 'Bên trái', 'Bên phải'];
const card = 'bg-white border border-[#ebebef] rounded-2xl p-6 shadow-sm';
const btn =
  'inline-flex items-center justify-center h-11 px-5 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition';

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-[1100px] w-full mx-auto px-4 sm:px-6 py-10 space-y-6">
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
      <h2 className="text-xl font-bold">{title}</h2>
      {text && <p className="text-sm text-[#6a6a74]">{text}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

function PhotoGrid({ photos }: { photos?: string[] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {PHOTO_LABELS.map((label, i) => (
        <figure key={label} className="space-y-1.5">
          <div className="aspect-[4/3] rounded-xl bg-[#fafafa] border border-[#ebebef] overflow-hidden flex items-center justify-center">
            {photos?.[i] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photos[i]} alt={label} className="w-full h-full object-cover" />
            ) : (
              <span className="text-xs text-[#8a8a94]">Chưa có ảnh</span>
            )}
          </div>
          <figcaption className="text-xs text-[#6a6a74] text-center">{label}</figcaption>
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
        <div className="w-36 h-24 rounded-2xl bg-[#fafafa] border border-[#ebebef] p-2 overflow-hidden flex-none flex items-center justify-center">
          {item.model?.thumbnail_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.model.thumbnail_url}
              alt={item.model.model_name}
              className="w-full h-full object-contain"
            />
          ) : (
            <span className="text-xs text-[#8a8a94]">Chưa có ảnh</span>
          )}
        </div>

        <div className="flex-1 basis-60 space-y-1.5">
          <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
            Xe thuê
          </span>
          <div className="text-xl font-bold text-[#141419]">
            {item.model?.model_name ?? 'Xe thuê'}
          </div>
          {item.vehicle ? (
            <span className="inline-block font-mono text-sm font-bold px-2.5 py-1 border-2 border-[#141419] rounded-lg">
              {item.vehicle.license_plate}
            </span>
          ) : (
            <span className="inline-block text-sm text-[#6a6a74]">Sẽ gán biển số trước giờ nhận</span>
          )}
        </div>

        <dl className="flex gap-6 text-sm">
          <div>
            <dt className="text-[#8a8a94] text-xs">ODO lúc nhận</dt>
            <dd className="font-bold text-base">{odo(item.checkout_odometer)}</dd>
          </div>
          <div>
            <dt className="text-[#8a8a94] text-xs">ODO lúc trả</dt>
            <dd className="font-bold text-base">{odo(item.checkin_odometer)}</dd>
          </div>
        </dl>

        {!!item.accessories?.length && (
          <div className="w-full pt-3 border-t border-[#ebebef] flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#6a6a74]">Phụ kiện đi kèm:</span>
            {item.accessories.map((a) => (
              <span
                key={a.name}
                className="text-xs font-bold bg-[#12a05c]/10 text-[#0F884E] px-2.5 py-1 rounded-lg"
              >
                {a.quantity} × {a.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {handedOver && (
        <div className={`${card} space-y-4`}>
          <h2 className="text-lg font-bold">Biên bản bàn giao xe</h2>
          <PhotoGrid photos={item.checkout_photos} />
          {!!item.accessories?.length && (
            <div className="flex flex-wrap gap-2">
              {item.accessories.map((a) => (
                <span
                  key={a.name}
                  className="text-xs font-bold bg-[#12a05c]/10 text-[#0F884E] px-3 py-1.5 rounded-xl"
                >
                  {a.quantity} × {a.name}
                </span>
              ))}
            </div>
          )}
          {item.checkout_condition && (
            <p className="text-sm text-[#141419] bg-[#fafafa] border border-[#ebebef] rounded-xl px-4 py-3">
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
            <p className="text-sm text-[#141419] bg-[#fafafa] border border-[#ebebef] rounded-xl px-4 py-3">
              <strong>Tình trạng:</strong> {item.checkin_condition}
            </p>
          )}
          {item.penalty_amount > 0 && (
            <p className="text-sm font-bold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
              Phí phát sinh: {formatMoney(item.penalty_amount)}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function Progress({ ag }: { ag: RentalAgreement }) {
  const items = ag.items ?? [];
  const pickedAt = items
    .map((i) => i.actual_pickup_at)
    .filter((x): x is string => !!x)
    .sort()[0];
  const returnedAt = items
    .map((i) => i.actual_return_at)
    .filter((x): x is string => !!x)
    .sort()
    .reverse()[0];
  const deposited = ag.payment_status !== 'UNPAID';
  const pickedUp =
    !!pickedAt || ['CHECKED_OUT', 'INCIDENT_PROCESSING', 'COMPLETED'].includes(ag.status);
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
      sub: returnedAt
        ? formatDateTime(returnedAt)
        : `Dự kiến ${formatDateTime(ag.expected_return_at)}`,
    },
  ];

  return (
    <ol aria-label="Tiến trình đơn" className={`${card} grid grid-cols-2 sm:grid-cols-4 gap-4 list-none`}>
      {steps.map((s) => (
        <li key={s.label} className="space-y-2">
          <span
            className={`block h-1.5 rounded-full ${s.done ? 'bg-[#ffc709]' : 'bg-[#ebebef]'}`}
          />
          <span className={`block text-[13px] font-bold ${s.done ? 'text-[#141419]' : 'text-[#8a8a94]'}`}>
            {s.label}
          </span>
          <span className="block text-xs text-[#6a6a74]">{s.sub}</span>
        </li>
      ))}
    </ol>
  );
}

function PendingNotice({ ag }: { ag: RentalAgreement }) {
  const left = useCountdown(ag.booking_expires_at);
  const expired = left !== null && left <= 0;
  return (
    <div className="bg-[#ffc709]/15 border border-[#ffc709] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm font-bold text-[#141419]">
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
  const toast = useToast();
  const [ag, setAg] = useState<RentalAgreement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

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
          <div className="h-9 w-72 bg-zinc-200 rounded-xl" />
          <div className="h-24 bg-zinc-200 rounded-2xl" />
          <div className="h-64 bg-zinc-200 rounded-2xl" />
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
          action={
            <Link href="/login" className={btn}>
              Đăng nhập
            </Link>
          }
        />
      </Shell>
    );
  }
  if (!isCustomer) {
    return (
      <Shell>
        <MessageCard
          title="Khu vực dành cho khách hàng"
          text="Tài khoản nhân viên không xem được đơn thuê cá nhân tại đây."
        />
      </Shell>
    );
  }
  if (error) {
    return (
      <Shell>
        <MessageCard
          title="Không tải được đơn thuê"
          text={error}
          action={
            <button type="button" onClick={load} className={btn}>
              Thử lại
            </button>
          }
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
          action={
            <Link href="/my-rentals" className={btn}>
              Về danh sách đơn
            </Link>
          }
        />
      </Shell>
    );
  }

  const badge = STATUS_BADGE[ag.status];
  const items = ag.items ?? [];
  const penalties = items.reduce((s, i) => s + (i.penalty_amount || 0), 0);
  const depositPaid = ag.payment_status === 'DEPOSITED' || ag.payment_status === 'FULLY_PAID';
  const phone = ag.pickup_branch?.phone;
  const returnPhone = ag.return_branch?.phone;
  const canCancel = ag.status === 'PENDING_DEPOSIT' || ag.status === 'CONFIRMED';
  const row = 'flex justify-between gap-4';

  const handleCancelOrder = async () => {
    setCancelling(true);
    try {
      await cancelBooking(ag.agreement_id);
      setConfirmingCancel(false);
      toast.warning('Đã hủy đơn thuê xe', `Đơn ${shortCode(ag.agreement_id)} đã được hủy.`);
      load();
    } catch (err: any) {
      toast.error('Không thể hủy đơn thuê', err?.message || 'Vui lòng thử lại sau.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Shell>
      <Link
        href="/my-rentals"
        className="inline-flex items-center gap-1.5 text-sm font-bold text-[#141419] hover:text-[#f2ac00] transition"
      >
        <ArrowLeft className="w-4 h-4" />
        Đơn thuê của tôi
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight">Đơn {shortCode(ag.agreement_id)}</h1>
            <span className={`text-xs font-bold px-3 py-1 rounded-full ${badge.className}`}>
              {badge.label}
            </span>
          </div>
          <p className="text-sm text-[#6a6a74]">Đặt lúc {formatFullDateTime(ag.created_at)}</p>
        </div>

        {canCancel && (
          confirmingCancel ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancelOrder}
                className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
              >
                {cancelling ? 'Đang hủy...' : 'Xác nhận hủy đơn'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingCancel(false)}
                className="h-10 px-4 rounded-xl border border-[#ced4da] bg-white text-xs font-bold text-[#6a6a74] hover:text-[#141419]"
              >
                Giữ lại
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              className="h-10 px-4 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition"
            >
              Hủy đơn thuê
            </button>
          )
        )}
      </div>

      {ag.status === 'CANCELLED' ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 text-sm text-rose-900">
          <strong>Đơn đã bị hủy.</strong>{' '}
          {ag.cancel_reason ? `Lý do: ${formatCancelReason(ag.cancel_reason)}` : ''}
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
          {/* Renter Info */}
          <div className={`${card} space-y-3`}>
            <h2 className="font-bold text-base flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-[#ff8800]" />
              Thông tin người thuê
            </h2>
            <dl className="space-y-2 text-sm">
              <div className={row}>
                <dt className="text-[#6a6a74]">Họ tên</dt>
                <dd className="font-bold text-[#141419] text-right">
                  {ag.customer?.full_name || user?.fullName || '—'}
                </dd>
              </div>
              <div className={row}>
                <dt className="text-[#6a6a74]">Số điện thoại</dt>
                <dd className="font-semibold text-[#141419] text-right">
                  {ag.customer?.phone || user?.phone || '—'}
                </dd>
              </div>
              <div className={row}>
                <dt className="text-[#6a6a74]">CCCD / Hộ chiếu</dt>
                <dd className="font-semibold text-[#141419] text-right">
                  {ag.customer?.id_number || user?.idNumber || '—'}
                </dd>
              </div>
              <div className={row}>
                <dt className="text-[#6a6a74]">Hạng GPLX</dt>
                <dd className="font-bold text-[#141419] text-right">
                  {ag.customer?.license_class || user?.licenseClass || '—'}
                </dd>
              </div>
            </dl>
          </div>

          <div className={`${card} space-y-4`}>
            <h2 className="font-bold text-base">Lịch trình</h2>
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase text-[#ff8800]">
                Nhận xe · {formatDateTime(ag.expected_pickup_at)}
              </span>
              <div className="text-sm font-bold text-[#141419]">
                {ag.pickup_branch?.branch_name ?? '—'}
              </div>
              <div className="text-xs text-[#6a6a74]">{ag.pickup_branch?.address}</div>
              {phone && (
                <a href={`tel:${phone.replace(/\s/g, '')}`} className="inline-block text-xs font-bold text-[#141419] hover:text-[#ff8800] pt-0.5">
                  SĐT trạm nhận: {phone}
                </a>
              )}
            </div>
            <div className="space-y-1 pt-4 border-t border-[#ebebef]">
              <span className="text-xs font-bold uppercase text-[#ff8800]">
                Trả xe · {formatDateTime(ag.expected_return_at)}
              </span>
              <div className="text-sm font-bold text-[#141419]">
                {ag.return_branch?.branch_name ?? '—'}
              </div>
              <div className="text-xs text-[#6a6a74]">{ag.return_branch?.address}</div>
              {returnPhone && (
                <a href={`tel:${returnPhone.replace(/\s/g, '')}`} className="inline-block text-xs font-bold text-[#141419] hover:text-[#ff8800] pt-0.5">
                  SĐT trạm trả: {returnPhone}
                </a>
              )}
            </div>
          </div>

          <div className={`${card} space-y-3`}>
            <h2 className="font-bold text-base">Thanh toán</h2>
            <dl className="space-y-2.5 text-sm">
              {items.map((it) => (
                <div key={it.item_id} className={row}>
                  <dt className="text-[#6a6a74]">
                    {it.model?.model_name ?? 'Xe'} ({it.rental_days} ngày × {formatMoney(it.daily_price)})
                  </dt>
                  <dd className="font-bold whitespace-nowrap">
                    {formatMoney(it.rental_days * it.daily_price)}
                  </dd>
                </div>
              ))}
              {ag.discount_amount > 0 && (
                <div className={row}>
                  <dt className="text-[#6a6a74]">Giảm giá</dt>
                  <dd className="font-bold text-[#12a05c]">−{formatMoney(ag.discount_amount)}</dd>
                </div>
              )}
              {depositPaid && (
                <div className={row}>
                  <dt className="text-[#6a6a74]">Đã cọc</dt>
                  <dd className="font-bold text-[#12a05c]">−{formatMoney(ag.deposit_amount)}</dd>
                </div>
              )}
              {penalties > 0 && (
                <div className={row}>
                  <dt className="text-[#6a6a74]">Phí phát sinh</dt>
                  <dd className="font-bold text-rose-700">{formatMoney(penalties)}</dd>
                </div>
              )}
              <div className={`${row} pt-3 border-t border-dashed border-[#ced4da] text-base`}>
                {ag.status === 'CANCELLED' ? (
                  <dt className="font-bold text-rose-700">Đơn đã hủy — Không cần thanh toán</dt>
                ) : ag.payment_status === 'FULLY_PAID' ? (
                  <dt className="font-bold text-[#12a05c]">Đã thanh toán đủ</dt>
                ) : (
                  <>
                    <dt className="font-bold">Còn lại</dt>
                    <dd className="font-bold text-[#141419]">
                      {formatMoney(ag.remaining_amount + penalties)}
                    </dd>
                  </>
                )}
              </div>
            </dl>
          </div>

          <div className="bg-[#141419] text-white rounded-2xl p-5 space-y-2">
            <span className="block text-sm font-bold text-[#ffc709]">
              Cần gia hạn hoặc hỗ trợ khẩn cấp?
            </span>
            {phone ? (
              <a
                href={`tel:${phone.replace(/\s/g, '')}`}
                className="inline-flex items-center gap-2 text-sm font-bold text-white hover:text-[#ffc709] transition"
              >
                <PhoneCall className="w-4 h-4 text-[#ffc709]" />
                Gọi trạm: {phone}
              </a>
            ) : (
              <span className="text-xs text-white/75">Vui lòng liên hệ trạm nhận xe.</span>
            )}
          </div>
        </aside>
      </div>
    </Shell>
  );
}
