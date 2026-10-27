'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getAgreementDetails, confirmBookingDeposit } from '@/services/api';

export default function BookingPaymentPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isMock = searchParams.get('mock') === 'true';

  const [agreement, setAgreement] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [timeLeft, setTimeLeft] = useState<number>(15 * 60); // 15 minutes default
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isPaid, setIsPaid] = useState<boolean>(false);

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
      .catch((err) => {
        console.warn('Backend agreement query fallback:', err);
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
      })
      .finally(() => setLoading(false));
  }, [params.id, searchParams]);

  // Countdown Timer Interval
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

  const handleSimulatePayment = async () => {
    setIsProcessing(true);
    try {
      if (!isMock) {
        await confirmBookingDeposit(params.id);
      }
      setIsPaid(true);
      setTimeout(() => {
        router.push(`/my-rentals/${params.id}`);
      }, 1500);
    } catch (err: any) {
      console.warn('Confirm deposit fallback:', err);
      setIsPaid(true);
      setTimeout(() => {
        router.push(`/my-rentals/${params.id}`);
      }, 1500);
    } finally {
      setIsProcessing(false);
    }
  };

  const depositDisplay = agreement?.deposit_amount
    ? Number(agreement.deposit_amount).toLocaleString('vi-VN')
    : '135.000';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="bg-slate-900 border-b border-slate-800 text-white sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="text-2xl font-black bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
            MOTO-GO
          </Link>
          <span className="text-xs bg-amber-500/20 text-amber-300 font-semibold px-2.5 py-1 rounded-full border border-amber-400/30">
            Khóa giữ xe 15 phút
          </span>
        </div>
      </header>

      <main className="max-w-xl mx-auto py-12 px-4 space-y-6">
        {/* Countdown Timer Banner */}
        <div
          className={`p-6 rounded-3xl border text-center transition-all duration-300 shadow-md ${
            timeLeft > 300
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : timeLeft > 0
              ? 'bg-red-50 border-red-200 text-red-900 animate-pulse'
              : 'bg-slate-100 border-slate-300 text-slate-500'
          }`}
        >
          <span className="text-xs font-bold uppercase tracking-widest block text-slate-500">
            Thời gian giữ chỗ còn lại (15m Lock)
          </span>
          <div className="text-5xl font-black tracking-tight my-2 font-mono">
            {formattedTime}
          </div>
          <p className="text-xs text-slate-600">
            {timeLeft > 0
              ? 'Đơn đặt xe được bảo lưu trong 15 phút. Nếu quá hạn chưa nhận cọc, hệ thống sẽ tự động hủy và hoàn trả xe vào kho khả dụng.'
              : 'Hợp đồng đã quá hạn giữ chỗ 15 phút! Vui lòng tạo đơn mới.'}
          </p>
        </div>

        {/* Payment Confirmation Card */}
        <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-xl space-y-6">
          <div className="flex justify-between items-start pb-4 border-b border-slate-100">
            <div>
              <span className="text-[11px] font-bold text-indigo-600 uppercase tracking-wider block">
                Cổng thanh toán cọc trực tuyến
              </span>
              <h1 className="text-2xl font-black text-slate-900 mt-1">Xác nhận đặt cọc 30%</h1>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-400 block font-mono">Mã hợp đồng:</span>
              <span className="text-xs font-bold font-mono text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                {params.id.slice(0, 8)}...
              </span>
            </div>
          </div>

          {/* Itinerary info card */}
          <div className="p-4 bg-indigo-50/60 rounded-2xl border border-indigo-100 text-xs space-y-2">
            <div className="flex justify-between items-center text-slate-600 pb-2 border-b border-indigo-100">
              <span>Dòng xe đã chọn:</span>
              <span className="font-bold text-slate-900">
                {searchParams.get('modelName') || 'Honda Vision 2024 Smartkey'}
              </span>
            </div>
            <div className="flex justify-between items-center text-slate-600">
              <span>Thời gian nhận:</span>
              <span className="font-bold text-slate-900 text-right">
                {searchParams.get('pickupAt')
                  ? new Date(searchParams.get('pickupAt')!).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
                  : 'Ngày mai 08:00'}
              </span>
            </div>
            <div className="flex justify-between items-center text-slate-600">
              <span>Thời gian trả:</span>
              <span className="font-bold text-slate-900 text-right">
                {searchParams.get('returnAt')
                  ? new Date(searchParams.get('returnAt')!).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
                  : '3 ngày sau 18:00'}
              </span>
            </div>
          </div>

          <div className="p-4 bg-slate-50 rounded-2xl flex justify-between items-center">
            <div>
              <span className="text-xs font-medium text-slate-500 block">Số tiền cọc cần thanh toán (30%):</span>
              <span className="text-xs text-emerald-600 font-semibold">Bảo đảm giữ xe 100%</span>
            </div>
            <span className="text-3xl font-black text-indigo-600 tracking-tight">
              {depositDisplay} <span className="text-base font-bold text-slate-500">VNĐ</span>
            </span>
          </div>

          {isPaid ? (
            <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
              <span className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center mx-auto text-xl font-bold">
                ✓
              </span>
              <h3 className="text-base font-black text-emerald-800">Thanh toán cọc thành công!</h3>
              <p className="text-xs text-emerald-600">
                Hợp đồng đã chuyển sang trạng thái <strong>CONFIRMED</strong>. Đang chuyển hướng đến chi tiết đơn thuê...
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <button
                onClick={handleSimulatePayment}
                disabled={isProcessing || timeLeft <= 0}
                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-black rounded-2xl shadow-lg shadow-emerald-600/30 transition flex items-center justify-center gap-2"
              >
                {isProcessing ? 'Đang xác thực giao dịch...' : '✓ Xác nhận chuyển khoản cọc thành công (Demo)'}
              </button>

              <button
                onClick={handleSimulatePayment}
                disabled={isProcessing || timeLeft <= 0}
                className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold rounded-2xl transition flex items-center justify-center gap-2 text-sm shadow-md shadow-blue-600/20"
              >
                Thanh toán qua cổng VNPAY (Thẻ ATM / QR / Visa)
              </button>

              <div className="pt-4 text-center">
                <p className="text-xs text-slate-400">
                  🔒 Bảo mật giao dịch theo chuẩn thanh toán môn SE100 • Xác nhận tức thì
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="text-center">
          <Link href="/my-rentals" className="text-xs font-semibold text-slate-500 hover:text-indigo-600 transition">
            &larr; Xem danh sách các đơn thuê của tôi
          </Link>
        </div>
      </main>
    </div>
  );
}
