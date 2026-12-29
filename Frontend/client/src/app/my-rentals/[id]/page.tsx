'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, PhoneCall, User as UserIcon } from 'lucide-react';
import type { AgreementInspection, RentalAgreement, RentalAgreementItem } from '@shared/types';
import Highlight from '@/components/Highlight';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { useLanguage } from '@/i18n/LanguageContext';
import { cancelBooking, getAgreementDetails, getInspection, startVnPayPayment } from '@/services/api';
import { ExtendRentalModal, ModifyBookingModal } from '@/components/RentalChangeModals';
import {
  cancelNotice,
  cancelResultText,
  currentItems,
  statusBadge,
  formatCancelReason,
  formatFullDateTime,
  formatDateTime,
  formatMmSs,
  formatMoney,
  refundText,
  shortCode,
  useCountdown,
} from '@/lib/rental-format';
import { localized } from '@/lib/localized';
import { useLiveRefresh } from '@/lib/realtime';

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

function PhotoGrid({ photos, loading }: { photos?: string[]; loading: boolean }) {
  const { t } = useLanguage();
  const td = t.account.rentalDetail;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {td.photoLabels.map((label, i) => (
        <figure key={label} className="space-y-1.5">
          <div className="aspect-[4/3] rounded-xl bg-[#fafafa] border border-[#ebebef] overflow-hidden flex items-center justify-center">
            {photos?.[i] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photos[i]} alt={label} className="w-full h-full object-cover" />
            ) : loading ? (
              <div className="w-full h-full bg-zinc-200 animate-pulse" />
            ) : (
              <span className="text-xs text-[#8a8a94]">{td.noPhoto}</span>
            )}
          </div>
          <figcaption className="text-xs text-[#6a6a74] text-center">{label}</figcaption>
        </figure>
      ))}
    </div>
  );
}

type InspectionItem = AgreementInspection['items'][number];

function ItemSection({
  item,
  record,
  recordLoading,
}: {
  item: RentalAgreementItem;
  record?: InspectionItem;
  recordLoading: boolean;
}) {
  const { t } = useLanguage();
  const td = t.account.rentalDetail;
  const handedOver = item.status === 'CHECKED_OUT' || item.status === 'CHECKED_IN';
  const odo = (n?: number | null) => (n == null ? '—' : `${n.toLocaleString('vi-VN')} km`);
  // Ưu tiên biên bản từ GET /operations/inspections; thiếu thì dùng dữ liệu item của hợp đồng.
  // Riêng ảnh chỉ lấy từ biên bản: item chỉ có đường dẫn trong kho ảnh riêng tư, trình duyệt không mở được.
  const out = record?.checkout;
  const back = record?.checkin;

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
            <span className="text-xs text-[#8a8a94]">{td.noPhoto}</span>
          )}
        </div>

        <div className="flex-1 basis-60 space-y-1.5">
          <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
            {td.rentedVehicle}
          </span>
          <div className="text-xl font-bold text-[#141419]">
            {item.model?.model_name ?? td.rentedVehicle}
          </div>
          {item.vehicle ? (
            <span className="inline-block font-mono text-sm font-bold px-2.5 py-1 border-2 border-[#141419] rounded-lg">
              {item.vehicle.license_plate}
            </span>
          ) : (
            <span className="inline-block text-sm text-[#6a6a74]">{td.plateTbd}</span>
          )}
        </div>

        <dl className="flex gap-6 text-sm">
          <div>
            <dt className="text-[#8a8a94] text-xs">{td.odoPickup}</dt>
            <dd className="font-bold text-base">{odo(out?.odometer ?? item.checkout_odometer)}</dd>
          </div>
          <div>
            <dt className="text-[#8a8a94] text-xs">{td.odoReturn}</dt>
            <dd className="font-bold text-base">{odo(back?.odometer ?? item.checkin_odometer)}</dd>
          </div>
        </dl>

        {!!item.accessories?.length && (
          <div className="w-full pt-3 border-t border-[#ebebef] flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#6a6a74]">{td.accessories}</span>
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
          <h2 className="text-lg font-bold">{td.handoverReport}</h2>
          <PhotoGrid photos={out?.photos} loading={recordLoading} />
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
          {(out?.condition ?? item.checkout_condition) && (
            <p className="text-sm text-[#141419] bg-[#fafafa] border border-[#ebebef] rounded-xl px-4 py-3">
              <strong>{td.condition}</strong> {out?.condition ?? item.checkout_condition}
            </p>
          )}
          {out?.staff_name && (
            <p className="text-xs text-[#6a6a74]">
              {td.handledBy} <strong className="text-[#141419]">{out.staff_name}</strong>
              {out.at ? ` · ${formatDateTime(out.at)}` : ''}
            </p>
          )}
        </div>
      )}

      {item.status === 'CHECKED_IN' && (
        <div className={`${card} space-y-4`}>
          <h2 className="text-lg font-bold">{td.returnReport}</h2>
          <PhotoGrid photos={back?.photos} loading={recordLoading} />
          {(back?.condition ?? item.checkin_condition) && (
            <p className="text-sm text-[#141419] bg-[#fafafa] border border-[#ebebef] rounded-xl px-4 py-3">
              <strong>{td.condition}</strong> {back?.condition ?? item.checkin_condition}
            </p>
          )}
          {back?.staff_name && (
            <p className="text-xs text-[#6a6a74]">
              {td.handledBy} <strong className="text-[#141419]">{back.staff_name}</strong>
              {back.at ? ` · ${formatDateTime(back.at)}` : ''}
            </p>
          )}
          {item.penalty_amount > 0 && (
            <p className="text-sm font-bold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
              {td.extraFee} {formatMoney(item.penalty_amount)}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function Progress({ ag }: { ag: RentalAgreement }) {
  const { t } = useLanguage();
  const td = t.account.rentalDetail;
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
    { label: td.stepBooked, done: true, sub: formatDateTime(ag.created_at) },
    { label: td.stepDeposit, done: deposited, sub: formatMoney(ag.deposit_amount) },
    {
      label: td.stepPickup,
      done: pickedUp,
      sub: pickedAt ? formatDateTime(pickedAt) : td.expected(formatDateTime(ag.expected_pickup_at)),
    },
    {
      label: td.stepReturn,
      done: returned,
      sub: returnedAt
        ? formatDateTime(returnedAt)
        : td.expected(formatDateTime(ag.expected_return_at)),
    },
  ];

  return (
    <ol aria-label={td.progressAria} className={`${card} grid grid-cols-2 sm:grid-cols-4 gap-4 list-none`}>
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
  const { t } = useLanguage();
  const td = t.account.rentalDetail;
  const left = useCountdown(ag.booking_expires_at);
  const expired = left !== null && left <= 0;
  return (
    <div className="bg-[#ffc709]/15 border border-[#ffc709] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm font-bold text-[#141419]">
        <Highlight className="font-bold text-rose-700">
          {expired
            ? td.overdueAutoCancel
            : td.holdingNotice(left === null ? '—' : formatMmSs(left), formatMoney(ag.deposit_amount))}
        </Highlight>
      </p>
      {!expired && (
        <Link href={`/booking/${ag.agreement_id}/payment`} className={btn}>
          {td.payDeposit}
        </Link>
      )}
    </div>
  );
}

export default function RentalDetailPage({ params }: { params: { id: string } }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const toast = useToast();
  const { t, lang } = useLanguage();
  const td = t.account.rentalDetail;
  const [ag, setAg] = useState<RentalAgreement | null>(null);
  // undefined: đang tải; null: không tải được
  const [inspection, setInspection] = useState<AgreementInspection | null>();
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [modal, setModal] = useState<'modify' | 'extend' | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace(`/login?next=/my-rentals/${params.id}`);
  }, [isLoading, isAuthenticated, router, params.id]);

  const isCustomer = user?.type === 'CUSTOMER';
  const userId = user?.id;

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
      setNotFound(false);
    }
    await getAgreementDetails(params.id)
      .then((data) => {
        if (!data || (userId && data.customer_id !== userId)) setNotFound(true);
        else {
          setAg(data);
          // Biên bản không bắt buộc để xem đơn: lỗi thì vẫn hiển thị dữ liệu hợp đồng.
          getInspection(data.agreement_id).then(setInspection, () => setInspection(null));
        }
      })
      .catch((e: unknown) => {
        if (silent) return;
        const msg = e instanceof Error ? e.message : td.loadFailed;
        if (/không tìm thấy|not found|404/i.test(msg)) setNotFound(true);
        else setError(msg);
      })
      .finally(() => setLoading(false));
  }, [params.id, userId]);

  useEffect(() => {
    if (isAuthenticated && isCustomer) load();
  }, [isAuthenticated, isCustomer, load]);

  // Đang mở form đổi đơn, gia hạn hoặc hủy thì đợi khách làm xong mới tải lại
  useLiveRefresh(['rentals', 'payments'], () => load(true), !ag || modal !== null || confirmingCancel || cancelling);

  if (isLoading || (isAuthenticated && isCustomer && loading && !ag)) {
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
          title={td.notLoggedInTitle}
          text={td.notLoggedInDesc}
          action={
            <Link href={`/login?next=/my-rentals/${params.id}`} className={btn}>
              {td.login}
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
          title={td.customerOnlyTitle}
          text={td.staffNoView}
        />
      </Shell>
    );
  }
  if (error) {
    return (
      <Shell>
        <MessageCard
          title={td.loadErrorTitle}
          text={error}
          action={
            <button type="button" onClick={() => load()} className={btn}>
              {td.retry}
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
          title={td.notFoundTitle}
          text={td.notFoundDesc}
          action={
            <Link href="/my-rentals" className={btn}>
              {td.backToList}
            </Link>
          }
        />
      </Shell>
    );
  }

  const badge = statusBadge(ag.status, t);
  const items = currentItems(ag);
  const penalties = items.reduce((s, i) => s + (i.penalty_amount || 0), 0);
  const depositPaid = ag.payment_status === 'DEPOSITED' || ag.payment_status === 'FULLY_PAID';
  const phone = ag.pickup_branch?.phone;
  const returnPhone = ag.return_branch?.phone;
  const beforePickup = ag.status === 'PENDING_DEPOSIT' || ag.status === 'CONFIRMED';
  const canCancel = beforePickup;
  const row = 'flex justify-between gap-4';

  const canModify =
    beforePickup &&
    new Date(ag.expected_pickup_at) > new Date();
  const canExtend = ag.status === 'CHECKED_OUT';

  const handlePay = async (amount: number) => {
    const res = await startVnPayPayment({
      transaction_type: 'RENTAL_PAYMENT',
      amount,
      agreement_id: ag.agreement_id,
    });
    if (res.paymentUrl) {
      sessionStorage.setItem('vnpay_agreement_id', ag.agreement_id);
      window.location.href = res.paymentUrl;
    } else {
      setModal(null);
      load();
    }
  };

  const handleCancelOrder = async () => {
    setCancelling(true);
    try {
      const result = await cancelBooking(ag.agreement_id);
      setConfirmingCancel(false);
      toast.warning(
        td.cancelledToast,
        `${td.cancelledDesc(shortCode(ag.agreement_id))} ${cancelResultText(result, t)}`.trim(),
      );
      load();
    } catch (err: any) {
      toast.error(td.cancelFailed, err?.message || td.retryLater);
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
        {td.myRentals}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight">{td.orderTitle(shortCode(ag.agreement_id))}</h1>
            <span className={`text-xs font-bold px-3 py-1 rounded-full ${badge.className}`}>
              {badge.label}
            </span>
          </div>
          <p className="text-sm text-[#6a6a74]">{td.bookedAt(formatFullDateTime(ag.created_at))}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
        {canModify && (
          <button type="button" onClick={() => setModal('modify')} className="h-10 px-4 rounded-xl border border-[#ced4da] bg-white hover:bg-[#fafafa] text-xs font-bold">
            {td.modify}
          </button>
        )}
        {canExtend && (
          <button type="button" onClick={() => setModal('extend')} className="h-10 px-4 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-xs font-bold">
            {td.extend}
          </button>
        )}
        {canCancel && (
          confirmingCancel ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancelOrder}
                className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
              >
                {cancelling ? td.cancelling : td.confirmCancel}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingCancel(false)}
                className="h-10 px-4 rounded-xl border border-[#ced4da] bg-white text-xs font-bold text-[#6a6a74] hover:text-[#141419]"
              >
                {td.keep}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              className="h-10 px-4 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition"
            >
              {td.cancelOrder}
            </button>
          )
        )}
        </div>
      </div>

      {canCancel && confirmingCancel && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-sm text-rose-900">
          <strong>{td.policyTitle}</strong> <Highlight className="font-bold text-rose-700">{cancelNotice(ag, t)}</Highlight>
        </div>
      )}

      {modal === 'modify' && (
        <ModifyBookingModal ag={ag} onClose={() => setModal(null)} onChanged={load} />
      )}
      {modal === 'extend' && (
        <ExtendRentalModal ag={ag} onClose={() => setModal(null)} onChanged={load} onPay={handlePay} />
      )}

      {ag.status === 'CANCELLED' ? (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 text-sm text-rose-900">
          <strong>{td.cancelledBanner}</strong>{' '}
          {ag.cancel_reason ? td.reason(formatCancelReason(ag.cancel_reason, t)) : ''}
        </div>
      ) : (
        <Progress ag={ag} />
      )}
      {ag.status === 'PENDING_DEPOSIT' && <PendingNotice ag={ag} />}

      {!!ag.refunds?.length && (
        <section className={`${card} space-y-2`}>
          <h2 className="font-bold text-base">{t.account.refund.title}</h2>
          <ul className="space-y-1.5 text-sm">
            {ag.refunds.map((refund) => (
              <li key={refund.transaction_id} className="flex items-start gap-2.5">
                <span
                  aria-hidden
                  className={`mt-1.5 w-2 h-2 rounded-full flex-none ${
                    refund.status === 'SUCCESS' ? 'bg-[#12a05c]' : 'bg-[#ffc709]'
                  }`}
                />
                <Highlight>{refundText(refund, t)}</Highlight>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-6 items-start">
        <section className="flex-[999_1_560px] min-w-0 space-y-5">
          {items.map((it) => (
            <ItemSection
              key={it.item_id}
              item={it}
              record={inspection?.items.find((r) => r.item_id === it.item_id)}
              recordLoading={inspection === undefined}
            />
          ))}
        </section>

        <aside className="flex-1 basis-80 min-w-0 space-y-5">
          {/* Renter Info */}
          <div className={`${card} space-y-3`}>
            <h2 className="font-bold text-base flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-[#ff8800]" />
              {td.renterInfo}
            </h2>
            <dl className="space-y-2 text-sm">
              <div className={row}>
                <dt className="text-[#6a6a74]">{td.fullName}</dt>
                <dd className="font-bold text-[#141419] text-right">
                  {ag.customer?.full_name || user?.fullName || '—'}
                </dd>
              </div>
              <div className={row}>
                <dt className="text-[#6a6a74]">{td.phone}</dt>
                <dd className="font-semibold text-[#141419] text-right">
                  {ag.customer?.phone || user?.phone || '—'}
                </dd>
              </div>
              <div className={row}>
                <dt className="text-[#6a6a74]">{td.idNumber}</dt>
                <dd className="font-semibold text-[#141419] text-right">
                  {ag.customer?.id_number || user?.idNumber || '—'}
                </dd>
              </div>
              <div className={row}>
                <dt className="text-[#6a6a74]">{td.licenseClass}</dt>
                <dd className="font-bold text-[#141419] text-right">
                  {ag.customer?.license_class || user?.licenseClass || '—'}
                </dd>
              </div>
            </dl>
          </div>

          <div className={`${card} space-y-4`}>
            <h2 className="font-bold text-base">{td.scheduleTitle}</h2>
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase text-[#ff8800]">
                {td.pickupAt(formatDateTime(ag.expected_pickup_at))}
              </span>
              <div className="text-sm font-bold text-[#141419]">
                {localized(ag.pickup_branch, 'branch_name', lang) ?? '—'}
              </div>
              <div className="text-xs text-[#6a6a74]">{localized(ag.pickup_branch, 'address', lang)}</div>
              {phone && (
                <a href={`tel:${phone.replace(/\s/g, '')}`} className="inline-block text-xs font-bold text-[#141419] hover:text-[#ff8800] pt-0.5">
                  {td.pickupPhone} {phone}
                </a>
              )}
            </div>
            <div className="space-y-1 pt-4 border-t border-[#ebebef]">
              <span className="text-xs font-bold uppercase text-[#ff8800]">
                {td.returnAt(formatDateTime(ag.expected_return_at))}
              </span>
              <div className="text-sm font-bold text-[#141419]">
                {localized(ag.return_branch, 'branch_name', lang) ?? '—'}
              </div>
              <div className="text-xs text-[#6a6a74]">{localized(ag.return_branch, 'address', lang)}</div>
              {returnPhone && (
                <a href={`tel:${returnPhone.replace(/\s/g, '')}`} className="inline-block text-xs font-bold text-[#141419] hover:text-[#ff8800] pt-0.5">
                  {td.returnPhone} {returnPhone}
                </a>
              )}
            </div>
          </div>

          <div className={`${card} space-y-3`}>
            <h2 className="font-bold text-base">{td.paymentTitle}</h2>
            <dl className="space-y-2.5 text-sm">
              {items.map((it) => (
                <div key={it.item_id} className={row}>
                  <dt className="text-[#6a6a74]">
                    {it.model?.model_name ?? td.defaultModel} ({td.daysTimes(it.rental_days, formatMoney(it.daily_price))})
                  </dt>
                  <dd className="font-bold whitespace-nowrap">
                    {formatMoney(it.rental_days * it.daily_price)}
                  </dd>
                </div>
              ))}
              {ag.discount_amount > 0 && (
                <div className={row}>
                  <dt className="text-[#6a6a74]">{td.discount}</dt>
                  <dd className="font-bold text-[#12a05c]">−{formatMoney(ag.discount_amount)}</dd>
                </div>
              )}
              {depositPaid && (
                <div className={row}>
                  <dt className="text-[#6a6a74]">{td.depositPaid}</dt>
                  <dd className="font-bold text-[#12a05c]">−{formatMoney(ag.deposit_amount)}</dd>
                </div>
              )}
              {penalties > 0 && (
                <div className={row}>
                  <dt className="text-[#6a6a74]">{td.extraFees}</dt>
                  <dd className="font-bold text-rose-700">{formatMoney(penalties)}</dd>
                </div>
              )}
              <div className={`${row} pt-3 border-t border-dashed border-[#ced4da] text-base`}>
                {ag.status === 'CANCELLED' ? (
                  <dt className="font-bold text-rose-700">{td.cancelledNoPay}</dt>
                ) : ag.payment_status === 'FULLY_PAID' ? (
                  <dt className="font-bold text-[#12a05c]">{td.fullyPaid}</dt>
                ) : (
                  <>
                    <dt className="font-bold">{beforePickup ? td.remainingAtPickup : td.remaining}</dt>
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
              {td.supportTitle}
            </span>
            {phone ? (
              <a
                href={`tel:${phone.replace(/\s/g, '')}`}
                className="inline-flex items-center gap-2 text-sm font-bold text-white hover:text-[#ffc709] transition"
              >
                <PhoneCall className="w-4 h-4 text-[#ffc709]" />
                {td.callStation} {phone}
              </a>
            ) : (
              <span className="text-xs text-white/75">{td.contactStation}</span>
            )}
          </div>
        </aside>
      </div>
    </Shell>
  );
}
