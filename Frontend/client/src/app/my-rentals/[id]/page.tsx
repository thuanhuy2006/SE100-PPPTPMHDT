'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { getAgreementDetails } from '@/services/api';

export default function RentalDetailPage({ params }: { params: { id: string } }) {
  const [agreement, setAgreement] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    getAgreementDetails(params.id)
      .then((data) => {
        if (data) setAgreement(data);
      })
      .catch((err) => {
        console.warn('Agreement details fallback:', err);
        setAgreement({
          agreement_id: params.id,
          status: 'CONFIRMED',
          payment_status: 'DEPOSITED',
          expected_pickup_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
          expected_return_at: new Date(Date.now() + 96 * 3600 * 1000).toISOString(),
          total_rental_amount: 450000,
          discount_amount: 45000,
          deposit_amount: 121500,
          remaining_amount: 283500,
          customer: {
            full_name: 'Nguyễn Văn Thuận',
            phone: '0987654321',
            id_number: '079201000123',
          },
          pickup_branch: {
            branch_name: 'Chi nhánh Bến Thành - Quận 1 (TP.HCM)',
            address: '120 Lê Lợi, Phường Bến Thành, Quận 1',
            phone: '02838221122',
          },
          return_branch: {
            branch_name: 'Chi nhánh Bến Thành - Quận 1 (TP.HCM)',
            address: '120 Lê Lợi, Phường Bến Thành, Quận 1',
          },
          items: [
            {
              item_id: 'item-demo-01',
              daily_price: 150000,
              rental_days: 3,
              model: {
                model_name: 'Honda Vision 2024 Smartkey',
                brand: 'Honda',
                vehicle_type: 'SCOOTER',
              },
              vehicle: {
                license_plate: '59-B1 111.11',
                odometer: 1200,
              },
            },
          ],
        });
      })
      .finally(() => setLoading(false));
  }, [params.id]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="bg-slate-900 border-b border-slate-800 text-white sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="text-2xl font-black bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent">
            MOTO-GO
          </Link>
          <nav className="flex items-center gap-6 text-sm font-medium text-slate-300">
            <Link href="/" className="hover:text-white transition">Trang chủ</Link>
            <Link href="/vehicles" className="hover:text-white transition">Dòng xe</Link>
            <Link href="/my-rentals" className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-lg transition font-semibold">
              Đơn thuê của tôi
            </Link>
          </nav>
        </div>
      </header>

      <main className="max-w-4xl mx-auto py-12 px-4 space-y-6">
        <div className="flex justify-between items-center">
          <Link href="/vehicles" className="text-xs font-semibold text-indigo-600 hover:underline">
            &larr; Tiếp tục tìm xe khác
          </Link>
          <span className="text-xs text-slate-400">Đồ án SE100 • Xác nhận đặt xe điện tử</span>
        </div>

        {/* Contract Card */}
        <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-xl space-y-8">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-6 border-b border-slate-100">
            <div>
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block font-mono">
                MÃ HỢP ĐỒNG: {params.id}
              </span>
              <h1 className="text-2xl font-black text-slate-900 mt-1">Phiếu Xác Nhận Đặt Thuê Xe Máy</h1>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-3.5 py-1.5 bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-black rounded-full shadow-sm">
                ✓ ĐÃ XÁC NHẬN CỌC (CONFIRMED)
              </span>
            </div>
          </div>

          {/* Customer & Branch Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 bg-slate-50 rounded-2xl space-y-2 border border-slate-100">
              <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider block">
                Thông tin khách thuê (Người ký HĐ)
              </span>
              <div className="text-sm font-bold text-slate-900">
                {agreement?.customer?.full_name || 'Nguyễn Văn Thuận'}
              </div>
              <div className="text-xs text-slate-600 space-y-1">
                <p>Số điện thoại: <strong>{agreement?.customer?.phone || '0987654321'}</strong></p>
                <p>Số CCCD / Hộ chiếu: <strong>{agreement?.customer?.id_number || '079201000123'}</strong></p>
              </div>
            </div>

            <div className="p-5 bg-slate-50 rounded-2xl space-y-2 border border-slate-100">
              <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider block">
                Địa điểm bàn giao & Thu hồi xe
              </span>
              <div className="text-sm font-bold text-slate-900">
                {agreement?.pickup_branch?.branch_name || 'Chi nhánh Bến Thành - Quận 1 (TP.HCM)'}
              </div>
              <div className="text-xs text-slate-600 space-y-1">
                <p>Địa chỉ trạm: {agreement?.pickup_branch?.address || '120 Lê Lợi, Quận 1, TP.HCM'}</p>
                <p>Hotline trạm nhận: <strong>{agreement?.pickup_branch?.phone || '028 3822 1122'}</strong></p>
              </div>
            </div>
          </div>

          {/* Vehicle & Reservation Dates */}
          <div className="p-6 bg-indigo-50/60 border border-indigo-100 rounded-2xl space-y-4">
            <h3 className="text-sm font-black text-indigo-950 uppercase tracking-wider">
              Chi tiết dòng xe & Lịch trình
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="bg-white p-3.5 rounded-xl border border-indigo-100">
                <span className="text-slate-400 block mb-0.5">Dòng xe đã đặt:</span>
                <span className="text-sm font-black text-slate-900">
                  {agreement?.items?.[0]?.model?.model_name || 'Honda Vision 2024 Smartkey'}
                </span>
                <span className="block text-[11px] text-slate-500 mt-1">
                  Biển số dự kiến: <strong className="text-indigo-600 font-mono">{agreement?.items?.[0]?.vehicle?.license_plate || '59-B1 111.11'}</strong>
                </span>
              </div>

              <div className="bg-white p-3.5 rounded-xl border border-indigo-100">
                <span className="text-slate-400 block mb-0.5">Thời gian nhận xe:</span>
                <span className="text-sm font-bold text-slate-900">
                  {agreement?.expected_pickup_at
                    ? new Date(agreement.expected_pickup_at).toLocaleString('vi-VN')
                    : '10:00 - 28/10/2026'}
                </span>
                <span className="block text-[11px] text-emerald-600 mt-1 font-semibold">Trạm đã sẵn sàng xe</span>
              </div>

              <div className="bg-white p-3.5 rounded-xl border border-indigo-100">
                <span className="text-slate-400 block mb-0.5">Thời gian hoàn trả:</span>
                <span className="text-sm font-bold text-slate-900">
                  {agreement?.expected_return_at
                    ? new Date(agreement.expected_return_at).toLocaleString('vi-VN')
                    : '18:00 - 31/10/2026'}
                </span>
                <span className="block text-[11px] text-slate-500 mt-1">Tổng thời gian: 3 ngày</span>
              </div>
            </div>
          </div>

          {/* Financial Breakdown */}
          <div className="space-y-3 pt-2">
            <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
              Bảng kê khai tài chính & Thanh toán cọc
            </h3>

            <div className="border border-slate-200 rounded-2xl overflow-hidden text-sm">
              <div className="flex justify-between p-3.5 bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                <span>Tổng tiền thuê dự kiến:</span>
                <span className="font-bold text-slate-900">
                  {Number(agreement?.total_rental_amount || 450000).toLocaleString('vi-VN')}đ
                </span>
              </div>

              {agreement?.discount_amount > 0 && (
                <div className="flex justify-between p-3.5 border-b border-slate-100 text-emerald-600 font-semibold">
                  <span>Giảm giá (Voucher):</span>
                  <span>-{Number(agreement.discount_amount).toLocaleString('vi-VN')}đ</span>
                </div>
              )}

              <div className="flex justify-between p-3.5 border-b border-slate-100 bg-emerald-50/50 text-emerald-800 font-bold">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                  Tiền cọc giữ xe đã nhận (30% Online):
                </span>
                <span className="font-black">
                  {Number(agreement?.deposit_amount || 135000).toLocaleString('vi-VN')}đ
                </span>
              </div>

              <div className="flex justify-between p-3.5 bg-indigo-50/40 text-indigo-950 font-black">
                <span>Số tiền còn lại thanh toán tại quầy khi nhận xe (70%):</span>
                <span className="text-base text-indigo-600">
                  {Number(agreement?.remaining_amount || 315000).toLocaleString('vi-VN')}đ
                </span>
              </div>
            </div>
          </div>

          {/* Check-in note for customer */}
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 space-y-1">
            <p className="font-bold">Lưu ý khi đến nhận xe tại chi nhánh:</p>
            <p>1. Vui lòng xuất trình bản gốc CCCD/Hộ chiếu và Giấy phép lái xe (GPLX) hạng A1/A2 hợp lệ.</p>
            <p>2. Nhân viên trạm sẽ tiến hành đối chiếu ODO và chụp ảnh kiểm tra 4 góc xe cùng bạn trước khi bàn giao chìa khóa.</p>
          </div>
        </div>
      </main>
    </div>
  );
}
