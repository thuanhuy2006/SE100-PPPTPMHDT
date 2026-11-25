'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Lock,
  QrCode,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';
import { formatFullDateTime, shortCode } from '@/lib/rental-format';
import { getAgreementDetails, confirmBookingDeposit } from '@/services/api';

type PaymentMethod = 'BANK_QR' | 'VNPAY';

export default function BookingPaymentPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isMock = searchParams.get('mock') === 'true';
  const { isAuthenticated, isLoading } = useAuth();
  const toast = useToast();

  const [agreement, setAgreement] = useState<any>(null);
  const [timeLeft, setTimeLeft] = useState<number>(15 * 60);
  const [method, setMethod] = useState<PaymentMethod>('BANK_QR');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isPaid, setIsPaid] = useState<boolean>(false);
  const [paymentError, setPaymentError] = useState<string>('');

  useEffect(() => {
    getAgreementDetails(params.id)
      .then((data) => {
        if (data) {
          setAgreement(data);
          if (data.booking_expires_at) {
            const expiry = new Date(data.booking_expires_at).getTime();
            const diffSec = Math.max(0, Math.floor((expiry - Date.now()) / 1000));
            setTimeLeft(diffSec);
          }
        }
      })
      .catch(() => {
        const deposit = searchParams.get('deposit') ? Number(searchParams.get('deposit')) : 135000;
        const total = searchParams.get('total') ? Number(searchParams.get('total')) : 450000;
        setAgreement({
          agreement_id: params.id,
          deposit_amount: deposit,
          total_rental_amount: total,
          remaining_amount: total - deposit,
          status: 'PENDING_DEPOSIT',
          booking_expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        });
      });
  }, [params.id, searchParams]);

  useEffect(() => {
    if (timeLeft <= 0 || isPaid) return;
    const interval = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [timeLeft, isPaid]);

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const handleConfirmPayment = async () => {
    setIsProcessing(true);
    setPaymentError('');
    try {
      if (!isMock) {
        await confirmBookingDeposit(
          params.id,
          method === 'VNPAY' ? 'VNPAY' : 'BANK_TRANSFER',
        );
      }
      setIsPaid(true);
      toast.success('Đặt cọc 30% thành công', `Đơn ${orderCode} đã được xác nhận giữ xe.`);
      setTimeout(() => {
        router.push(`/my-rentals/${params.id}`);
      }, 1400);
    } catch (err: any) {
      const msg =
        err?.message || 'Không thể xác nhận giao dịch đặt cọc. Vui lòng thử lại hoặc liên hệ trạm.';
      setPaymentError(msg);
      toast.error('Thanh toán cọc thất bại', msg);
    } finally {
      setIsProcessing(false);
    }
  };

  const totalValue = agreement?.total_rental_amount
    ? Number(agreement.total_rental_amount)
    : searchParams.get('total')
      ? Number(searchParams.get('total'))
      : 450000;
  const discountValue = agreement?.discount_amount
    ? Number(agreement.discount_amount)
    : searchParams.get('discount')
      ? Number(searchParams.get('discount'))
      : 0;
  const netValue = Math.max(0, totalValue - discountValue);
  const depositValue = agreement?.deposit_amount
    ? Number(agreement.deposit_amount)
    : searchParams.get('deposit')
      ? Number(searchParams.get('deposit'))
      : Math.round(netValue * 0.3);
  const remainingValue = Math.max(0, netValue - depositValue);
  const orderCode = shortCode(params.id);
  const modelName = (() => {
    const items = agreement?.items;
    if (Array.isArray(items) && items.length > 0) {
      const grouped = new Map<string, number>();
      items.forEach((it: any) => {
        const name = it?.model?.model_name || 'Xe máy';
        grouped.set(name, (grouped.get(name) || 0) + 1);
      });
      return Array.from(grouped.entries())
        .map(([name, qty]) => (qty > 1 ? `${name} ×${qty}` : name))
        .join(', ');
    }
    return searchParams.get('modelName') || 'Xe máy MotoRental';
  })();
  const pickupDisplay = agreement?.expected_pickup_at
    ? formatFullDateTime(agreement.expected_pickup_at)
    : searchParams.get('pickupAt')
      ? formatFullDateTime(searchParams.get('pickupAt'))
      : '—';
  const returnDisplay = agreement?.expected_return_at
    ? formatFullDateTime(agreement.expected_return_at)
    : searchParams.get('returnAt')
      ? formatFullDateTime(searchParams.get('returnAt'))
      : '—';

  if (!isLoading && !isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-[540px] w-full mx-auto py-16 px-4 flex items-center">
          <div className="w-full bg-white border border-[#ebebef] rounded-3xl p-8 text-center space-y-4 shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-[#ffc709]/20 text-[#141419] flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold">Vui lòng đăng nhập để thanh toán cọc</h1>
            <p className="text-sm text-[#6a6a74]">
              Đăng nhập tài khoản đã tạo đơn để xác nhận cọc giữ xe.
            </p>
            <Link
              href={`/login?redirect=${encodeURIComponent(`/booking/${params.id}/payment`)}`}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm transition"
            >
              Đăng nhập ngay
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-[1040px] w-full mx-auto py-10 px-4 space-y-7">
        {/* 3-Step Progress Stepper */}
        <div className="bg-white border border-[#ebebef] rounded-2xl p-4 sm:p-5">
          <ol className="grid grid-cols-3 gap-2 sm:gap-4 text-xs sm:text-sm">
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#12a05c] text-white flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[2.5]" />
              </span>
              <span className="font-bold text-[#141419] truncate">Chọn dòng xe</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#12a05c] text-white flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[2.5]" />
              </span>
              <span className="font-bold text-[#141419] truncate">Thông tin đặt xe</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-full bg-[#ffc709] text-[#141419] font-extrabold flex items-center justify-center shrink-0">
                3
              </span>
              <span className="font-bold text-[#141419] truncate">Đặt cọc 30%</span>
            </li>
          </ol>
        </div>

        {/* Countdown Strip */}
        <div
          className={`rounded-2xl border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            timeLeft > 300
              ? 'bg-[#ffc709]/15 border-[#ffc709]'
              : timeLeft > 0
                ? 'bg-rose-50 border-rose-300'
                : 'bg-zinc-100 border-[#ced4da]'
          }`}
        >
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#141419] text-[#ffc709] flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-[#141419]">
                {timeLeft > 0 ? 'Đang giữ suất xe cho bạn' : 'Hết thời gian giữ chỗ'}
              </p>
              <p className="text-xs text-[#6a6a74]">
                {timeLeft > 0
                  ? 'Hoàn tất cọc trước khi đồng hồ kết thúc để giữ chắc xe tại trạm.'
                  : 'Đơn đặt xe đã quá hạn 15 phút. Vui lòng tạo đơn mới.'}
              </p>
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold font-mono tracking-tight text-[#141419] shrink-0">
            {formattedTime}
          </div>
        </div>

        {/* Main 2-Column Payment Area */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
          {/* Left: Payment Methods */}
          <div className="lg:col-span-7 bg-white border border-[#ebebef] rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
            <div className="space-y-1">
              <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
                Thanh toán cọc trực tuyến
              </span>
              <h1 className="text-2xl font-bold text-[#141419]">Chọn phương thức đặt cọc</h1>
            </div>

            {isPaid ? (
              <div className="p-8 bg-[#12a05c]/10 border border-[#12a05c]/30 rounded-2xl text-center space-y-3">
                <span className="w-12 h-12 rounded-full bg-[#12a05c] text-white flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </span>
                <h2 className="text-lg font-bold text-[#0F884E]">Đặt cọc thành công!</h2>
                <p className="text-sm text-[#141419]/80">
                  Đơn thuê <strong>{orderCode}</strong> đã được xác nhận. Đang chuyển tới chi tiết đơn thuê...
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setMethod('BANK_QR')}
                    className={`p-4 rounded-2xl border-2 text-left transition flex items-start gap-3 ${
                      method === 'BANK_QR'
                        ? 'border-[#ffc709] bg-[#ffc709]/10'
                        : 'border-[#ebebef] hover:border-[#ced4da]'
                    }`}
                  >
                    <QrCode className="w-5 h-5 text-[#141419] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-[#141419]">Chuyển khoản QR</p>
                      <p className="text-xs text-[#6a6a74] mt-0.5">Quét mã VietQR 24/7</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMethod('VNPAY')}
                    className={`p-4 rounded-2xl border-2 text-left transition flex items-start gap-3 ${
                      method === 'VNPAY'
                        ? 'border-[#ffc709] bg-[#ffc709]/10'
                        : 'border-[#ebebef] hover:border-[#ced4da]'
                    }`}
                  >
                    <CreditCard className="w-5 h-5 text-[#141419] shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-[#141419]">Cổng VNPAY</p>
                      <p className="text-xs text-[#6a6a74] mt-0.5">Thẻ ATM / Visa / Mastercard</p>
                    </div>
                  </button>
                </div>

                {method === 'BANK_QR' ? (
                  <div className="p-5 rounded-2xl bg-[#fafafa] border border-[#ebebef] space-y-3 text-sm">
                    <div className="flex items-center gap-2 font-bold text-[#141419]">
                      <Building2 className="w-4 h-4 text-[#ff8800]" />
                      Thông tin chuyển khoản nhanh
                    </div>
                    <dl className="space-y-2 text-xs sm:text-sm">
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#6a6a74]">Ngân hàng</dt>
                        <dd className="font-bold text-[#141419]">Vietcombank</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#6a6a74]">Số tài khoản</dt>
                        <dd className="font-mono font-bold text-[#141419]">1028 6688 9999</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#6a6a74]">Chủ tài khoản</dt>
                        <dd className="font-bold text-[#141419]">CONG TY MOTORENTAL VN</dd>
                      </div>
                      <div className="flex justify-between gap-2 pt-2 border-t border-[#ebebef]">
                        <dt className="text-[#6a6a74]">Nội dung chuyển khoản</dt>
                        <dd className="font-mono font-bold text-[#ff8800]">
                          MOTORENTAL {orderCode.replace('#', '')}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : (
                  <div className="p-5 rounded-2xl bg-[#fafafa] border border-[#ebebef] text-sm text-[#6a6a74] leading-relaxed">
                    Bạn sẽ được chuyển sang cổng thanh toán VNPAY để thanh toán bằng thẻ nội địa ATM, thẻ quốc tế Visa/Mastercard hoặc ứng dụng ngân hàng.
                  </div>
                )}

                {paymentError && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                    {paymentError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleConfirmPayment}
                  disabled={isProcessing || timeLeft <= 0}
                  className="w-full h-13 py-3.5 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] disabled:bg-zinc-200 disabled:text-zinc-500 text-[#141419] font-bold text-sm uppercase tracking-wide shadow-sm transition inline-flex items-center justify-center gap-2"
                >
                  <span>
                    {isProcessing
                      ? 'Đang xác nhận giao dịch...'
                      : method === 'BANK_QR'
                        ? 'Tôi đã chuyển khoản cọc'
                        : 'Thanh toán ngay qua VNPAY'}
                  </span>
                  {!isProcessing && <ArrowRight className="w-4 h-4" />}
                </button>
              </>
            )}
          </div>

          {/* Right: Order Summary */}
          <aside className="lg:col-span-5 bg-white border border-[#ebebef] rounded-3xl p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-[#ebebef]">
              <h2 className="text-base font-bold text-[#141419]">Tóm tắt đơn đặt xe</h2>
              <span className="text-xs font-mono font-bold bg-[#fafafa] border border-[#ebebef] px-2.5 py-1 rounded-lg text-[#141419]">
                {orderCode}
              </span>
            </div>

            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-[#6a6a74]">Dòng xe</dt>
                <dd className="font-bold text-[#141419] text-right">{modelName}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#6a6a74]">Nhận xe</dt>
                <dd className="font-semibold text-[#141419] text-right">{pickupDisplay}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#6a6a74]">Trả xe</dt>
                <dd className="font-semibold text-[#141419] text-right">{returnDisplay}</dd>
              </div>
            </dl>

            <div className="pt-4 border-t border-[#ebebef] space-y-2.5 text-sm">
              <div className="flex justify-between text-[#6a6a74]">
                <span>Tiền thuê niêm yết</span>
                <span className="font-semibold text-[#141419]">
                  {totalValue.toLocaleString('vi-VN')}đ
                </span>
              </div>
              {discountValue > 0 && (
                <div className="flex justify-between text-[#0F884E] font-bold">
                  <span>Giảm giá ưu đãi</span>
                  <span>-{discountValue.toLocaleString('vi-VN')}đ</span>
                </div>
              )}
              <div className="flex justify-between text-[#6a6a74]">
                <span>Thanh toán khi nhận xe (70%)</span>
                <span className="font-semibold text-[#141419]">
                  {remainingValue.toLocaleString('vi-VN')}đ
                </span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#141419] text-white flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-white/70">Cần đặt cọc ngay (30%)</p>
                <p className="text-[11px] text-[#ffc709] font-semibold">Giữ xe ngay tại trạm</p>
              </div>
              <span className="text-2xl font-bold text-[#ffc709]">
                {depositValue.toLocaleString('vi-VN')}đ
              </span>
            </div>

            <div className="text-center pt-1">
              <Link
                href="/my-rentals"
                className="text-xs font-bold text-[#6a6a74] hover:text-[#141419] transition"
              >
                &larr; Xem danh sách đơn thuê của tôi
              </Link>
            </div>
          </aside>
        </div>
      </main>

      <Footer />
    </div>
  );
}
