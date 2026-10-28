'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import { useAuth } from '@/context/auth-context';
import {
  fetchBranches,
  fetchVehicleModels,
  createBooking,
  Branch,
  VehicleModel,
} from '@/services/api';

const FALLBACK_BRANCHES: Branch[] = [
  {
    branch_id: 'b0000000-0000-0000-0000-000000000001',
    branch_name: 'Chi nhánh Bến Thành - Quận 1 (TP.HCM)',
    address: '120 Lê Lợi, Bến Thành, Quận 1',
    max_capacity: 30,
    status: 'ACTIVE',
  },
  {
    branch_id: 'b0000000-0000-0000-0000-000000000002',
    branch_name: 'Chi nhánh Cầu Giấy (Hà Nội)',
    address: '86 Xuân Thủy, Cầu Giấy',
    max_capacity: 25,
    status: 'ACTIVE',
  },
  {
    branch_id: 'b0000000-0000-0000-0000-000000000003',
    branch_name: 'Chi nhánh Hải Châu (Đà Nẵng)',
    address: '45 Nguyễn Văn Linh, Hải Châu',
    max_capacity: 20,
    status: 'ACTIVE',
  },
];

function formatForInput(val: string | null, fallbackDate: Date): string {
  if (!val) {
    const d = new Date(fallbackDate.getTime() - fallbackDate.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
  }
  if (val.includes('T') && val.length === 16 && !val.includes('Z')) {
    return val;
  }
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) {
      const fb = new Date(fallbackDate.getTime() - fallbackDate.getTimezoneOffset() * 60000);
      return fb.toISOString().slice(0, 16);
    }
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  } catch {
    const fb = new Date(fallbackDate.getTime() - fallbackDate.getTimezoneOffset() * 60000);
    return fb.toISOString().slice(0, 16);
  }
}

function BookingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated } = useAuth();

  const initialModelId = searchParams.get('modelId') || 'm0000000-0000-0000-0000-000000000001';
  const initialPickupBranch = searchParams.get('pickupBranch') || 'b0000000-0000-0000-0000-000000000001';
  const initialReturnBranch = searchParams.get('returnBranch') || initialPickupBranch;

  // Dates
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);

  const threeDaysLater = new Date(tomorrow);
  threeDaysLater.setDate(threeDaysLater.getDate() + 3);
  threeDaysLater.setHours(18, 0, 0, 0);

  const initialPickupAt = formatForInput(searchParams.get('pickupAt'), tomorrow);
  const initialReturnAt = formatForInput(searchParams.get('returnAt'), threeDaysLater);

  // State (Initialized with fallback to guarantee options are ready immediately)
  const [branches, setBranches] = useState<Branch[]>(FALLBACK_BRANCHES);
  const [model, setModel] = useState<VehicleModel | null>(null);

  const [pickupBranchId, setPickupBranchId] = useState<string>(initialPickupBranch);
  const [returnBranchId, setReturnBranchId] = useState<string>(initialReturnBranch);
  const [pickupAt, setPickupAt] = useState<string>(initialPickupAt);
  const [returnAt, setReturnAt] = useState<string>(initialReturnAt);

  const minPickupDate = new Date(Date.now() + 60 * 60 * 1000);
  const minPickup = new Date(minPickupDate.getTime() - minPickupDate.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  // Customer Info
  const [fullName, setFullName] = useState<string>('Nguyễn Văn Thuận');
  const [phone, setPhone] = useState<string>('0987654321');
  const [idNumber, setIdNumber] = useState<string>('079201000123');
  const [driverLicense, setDriverLicense] = useState<string>('A1');

  // Auto-fill customer info if logged in
  useEffect(() => {
    if (user) {
      if (user.fullName) setFullName(user.fullName);
      if (user.phone) setPhone(user.phone);
      if (user.idNumber) setIdNumber(user.idNumber);
      if (user.licenseClass) setDriverLicense(user.licenseClass);
    }
  }, [user]);

  // Accessories
  const [helmetQty, setHelmetQty] = useState<number>(2);
  const [raincoat, setRaincoat] = useState<boolean>(true);
  const [phoneHolder, setPhoneHolder] = useState<boolean>(true);

  // Voucher
  const [voucherCode, setVoucherCode] = useState<string>('CHAOHANHTRINH');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [voucherStatus, setVoucherStatus] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    fetchBranches()
      .then((data) => {
        if (data && data.length > 0) {
          setBranches(data);
          if (!pickupBranchId || !data.some((b) => b.branch_id === pickupBranchId)) {
            setPickupBranchId(data[0].branch_id);
          }
          if (!returnBranchId || !data.some((b) => b.branch_id === returnBranchId)) {
            setReturnBranchId(data[0].branch_id);
          }
        }
      })
      .catch(() => {
        setBranches(FALLBACK_BRANCHES);
      });

    fetchVehicleModels()
      .then((models) => {
        const found = models.find((m) => m.model_id === initialModelId) || models[0];
        if (found) setModel(found);
      })
      .catch(() => {
        setModel({
          model_id: 'm0000000-0000-0000-0000-000000000001',
          model_name: 'Honda Vision 2024 Smartkey',
          brand: 'Honda',
          vehicle_type: 'SCOOTER',
          displacement: 110,
          daily_rent_price: 150000,
          thumbnail_url: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=500&auto=format&fit=crop&q=60',
          status: 'ACTIVE',
        });
      });
  }, [initialModelId]);

  // Pricing Calculation
  const pDate = new Date(pickupAt);
  const rDate = new Date(returnAt);
  const diffHours = Math.max(1, (rDate.getTime() - pDate.getTime()) / (1000 * 60 * 60));
  const rentalDays = Math.max(1, Math.ceil(diffHours / 24));

  const dailyPrice = model?.daily_rent_price || 150000;
  const totalRentalAmount = dailyPrice * rentalDays;

  // Recalculate voucher discount when total or code changes
  useEffect(() => {
    if (voucherCode.trim().toUpperCase() === 'CHAOHANHTRINH') {
      const discount = Math.min(50000, Math.round(totalRentalAmount * 0.1));
      setDiscountAmount(discount);
      setVoucherStatus('Áp dụng mã CHAOHANHTRINH: Giảm 10% (tối đa 50.000đ)');
    } else if (voucherCode.trim().toUpperCase() === 'SE100DEMO') {
      setDiscountAmount(30000);
      setVoucherStatus('Áp dụng mã SE100DEMO: Giảm trực tiếp 30.000đ');
    } else if (!voucherCode.trim()) {
      setDiscountAmount(0);
      setVoucherStatus('');
    } else {
      setDiscountAmount(0);
      setVoucherStatus('Mã không hợp lệ hoặc đã hết hạn');
    }
  }, [voucherCode, totalRentalAmount]);

  const netAmount = Math.max(0, totalRentalAmount - discountAmount);
  const depositAmount = Math.round(netAmount * 0.3);
  const remainingAmount = netAmount - depositAmount;

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMsg('');

    const pDate = new Date(pickupAt);
    const rDate = new Date(returnAt);
    const now = new Date();

    if (pDate.getTime() < now.getTime()) {
      setErrorMsg('Thời gian nhận xe không thể ở trong quá khứ.');
      setIsSubmitting(false);
      return;
    }

    if (pDate.getTime() < now.getTime() + 55 * 60 * 1000) {
      setErrorMsg('Đặt xe trực tuyến cần đặt trước tối thiểu 1 tiếng để trạm chuẩn bị và kiểm tra xe.');
      setIsSubmitting(false);
      return;
    }

    if (rDate.getTime() <= pDate.getTime()) {
      setErrorMsg('Thời gian trả xe dự kiến phải sau thời gian nhận xe.');
      setIsSubmitting(false);
      return;
    }

    const payload = {
      customer_id: user?.id || 'c0000000-0000-0000-0000-000000000001',
      pickup_branch_id: pickupBranchId,
      return_branch_id: returnBranchId,
      expected_pickup_at: new Date(pickupAt).toISOString(),
      expected_return_at: new Date(returnAt).toISOString(),
      promotion_code: voucherCode.trim() ? voucherCode.trim().toUpperCase() : undefined,
      items: [
        {
          model_id: model?.model_id || initialModelId,
          accessories: [
            { name: 'Mũ bảo hiểm nửa đầu', quantity: helmetQty },
            ...(raincoat ? [{ name: 'Áo mưa', quantity: 1 }] : []),
            ...(phoneHolder ? [{ name: 'Giá đỡ điện thoại', quantity: 1 }] : []),
          ],
        },
      ],
      note: `Khách hàng: ${fullName} - SĐT: ${phone} - CCCD: ${idNumber} - GPLX: ${driverLicense}`,
    };

    const paymentQueryParams = new URLSearchParams({
      deposit: String(depositAmount),
      total: String(totalRentalAmount),
      pickupBranchId: pickupBranchId,
      returnBranchId: returnBranchId,
      pickupAt: pickupAt,
      returnAt: returnAt,
      modelName: model?.model_name || 'Xe máy chất lượng cao',
    });

    try {
      const response = await createBooking(payload);
      const agId = (response && response.agreement_id) ? response.agreement_id : `agr-${Date.now().toString(36)}`;
      router.push(`/booking/${agId}/payment?${paymentQueryParams.toString()}`);
    } catch (err: any) {
      console.warn('Backend booking error fallback:', err);
      const mockAgreementId = `agr-${Date.now().toString(36)}`;
      router.push(`/booking/${mockAgreementId}/payment?mock=true&${paymentQueryParams.toString()}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <Navbar />

      <main className="max-w-5xl mx-auto py-12 px-4 space-y-8">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full">
            Bước 1: Xác nhận đơn đặt xe
          </span>
          <h1 className="text-3xl font-black text-slate-900 mt-2">Điền thông tin và thanh toán giữ chỗ 15 phút</h1>
          <p className="text-slate-500 text-sm">
            Hệ thống áp dụng chính sách đặt cọc 30% trực tuyến để giữ xe vật lý ngay tại chi nhánh nhận.
          </p>
        </div>

        {errorMsg && (
          <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-sm font-semibold">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmitBooking} className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Info Columns */}
          <div className="lg:col-span-2 space-y-6">
            {/* Selected Vehicle Card */}
            {model && (
              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex items-center gap-6">
                <img
                  src={model.thumbnail_url}
                  alt={model.model_name}
                  className="w-28 h-20 object-cover rounded-2xl bg-slate-100"
                />
                <div>
                  <span className="text-[11px] font-bold text-indigo-600 uppercase tracking-wider">
                    {model.brand} • {model.vehicle_type}
                  </span>
                  <h3 className="text-lg font-black text-slate-900">{model.model_name}</h3>
                  <p className="text-sm font-semibold text-slate-600 mt-0.5">
                    Đơn giá: {Number(model.daily_rent_price).toLocaleString('vi-VN')}đ / ngày
                  </p>
                </div>
              </div>
            )}

            {/* Itinerary Section */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-600"></span>
                1. Thông tin trạm và thời gian thuê
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Chi nhánh nhận xe</label>
                  <select
                    value={pickupBranchId}
                    onChange={(e) => setPickupBranchId(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {branches.map((b) => (
                      <option key={b.branch_id} value={b.branch_id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Chi nhánh trả xe</label>
                  <select
                    value={returnBranchId}
                    onChange={(e) => setReturnBranchId(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {branches.map((b) => (
                      <option key={b.branch_id} value={b.branch_id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Thời gian nhận xe</label>
                  <input
                    type="datetime-local"
                    required
                    min={minPickup}
                    value={pickupAt}
                    onChange={(e) => setPickupAt(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <span className="text-[11px] text-slate-400 mt-1 block">Yêu cầu đặt trước tối thiểu 1 tiếng</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Thời gian trả xe dự kiến</label>
                  <input
                    type="datetime-local"
                    required
                    min={pickupAt}
                    value={returnAt}
                    onChange={(e) => setReturnAt(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* Customer Details */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-indigo-600"></span>
                  2. Thông tin khách thuê xe (KYC)
                </h2>
                {isAuthenticated && user ? (
                  <span className="text-xs bg-emerald-50 text-emerald-700 font-semibold px-2.5 py-1 rounded-lg border border-emerald-200">
                    ✓ Đã liên kết tài khoản: {user.fullName}
                  </span>
                ) : (
                  <Link
                    href={`/login?redirect=${encodeURIComponent('/booking')}`}
                    className="text-xs text-indigo-600 font-bold hover:underline"
                  >
                    Đăng nhập để tự động điền &rarr;
                  </Link>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Họ và tên người lái</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Số điện thoại liên hệ</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Số CCCD / Hộ chiếu</label>
                  <input
                    type="text"
                    required
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm font-medium bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* Included Accessories */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-600"></span>
                3. Phụ kiện bàn giao đi kèm (Miễn phí 100%)
              </h2>

              <div className="space-y-3 text-sm">
                <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 hover:bg-slate-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={helmetQty > 0}
                    onChange={(e) => setHelmetQty(e.target.checked ? 2 : 0)}
                    className="w-5 h-5 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <div className="flex-1">
                    <span className="font-semibold text-slate-800">Mũ bảo hiểm đạt chuẩn ({helmetQty} chiếc)</span>
                    <p className="text-xs text-slate-500">Mũ nửa đầu có kính chắn gió, được khử khuẩn trước khi giao</p>
                  </div>
                </label>

                <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 hover:bg-slate-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={raincoat}
                    onChange={(e) => setRaincoat(e.target.checked)}
                    className="w-5 h-5 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <div className="flex-1">
                    <span className="font-semibold text-slate-800">Bộ áo mưa cánh dơi MOTO-GO</span>
                    <p className="text-xs text-slate-500">Áo mưa chất liệu cao cấp dẻo dai</p>
                  </div>
                </label>

                <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 hover:bg-slate-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={phoneHolder}
                    onChange={(e) => setPhoneHolder(e.target.checked)}
                    className="w-5 h-5 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <div className="flex-1">
                    <span className="font-semibold text-slate-800">Giá đỡ điện thoại chống rung</span>
                    <p className="text-xs text-slate-500">Gắn trực tiếp chân gương, tiện tra cứu bản đồ</p>
                  </div>
                </label>
              </div>
            </div>
          </div>

          {/* Pricing & Invoice Sidebar */}
          <div className="space-y-6">
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-6">
              <h3 className="text-lg font-black text-slate-900 border-b border-slate-100 pb-4">
                Chi tiết thanh toán
              </h3>

              {/* Itinerary Summary in Sidebar */}
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2 text-xs">
                <div className="flex justify-between items-start">
                  <span className="text-slate-500">Nhận:</span>
                  <span className="font-semibold text-slate-800 text-right max-w-[180px]">
                    {branches.find((b) => b.branch_id === pickupBranchId)?.branch_name || 'Chi nhánh nhận'}
                  </span>
                </div>
                <div className="flex justify-between items-start">
                  <span className="text-slate-500">Trả:</span>
                  <span className="font-semibold text-slate-800 text-right max-w-[180px]">
                    {branches.find((b) => b.branch_id === returnBranchId)?.branch_name || 'Chi nhánh trả'}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-slate-200/60">
                  <span className="text-slate-500">Lịch trình:</span>
                  <span className="font-mono text-indigo-600 font-bold">
                    {pickupAt ? pickupAt.replace('T', ' ') : 'N/A'} &rarr; {returnAt ? returnAt.replace('T', ' ') : 'N/A'}
                  </span>
                </div>
              </div>

              <div className="space-y-3 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Số ngày thuê tính:</span>
                  <span className="font-bold text-slate-900">{rentalDays} ngày ({diffHours.toFixed(1)}h)</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Tiền thuê niêm yết:</span>
                  <span className="font-semibold">{totalRentalAmount.toLocaleString('vi-VN')}đ</span>
                </div>

                {/* Voucher input */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <label className="block text-xs font-semibold text-slate-500">Mã giảm giá ưu đãi</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={voucherCode}
                      onChange={(e) => setVoucherCode(e.target.value)}
                      placeholder="Nhập mã voucher"
                      className="w-full p-2.5 rounded-xl border border-slate-200 text-xs font-semibold uppercase bg-slate-50 focus:bg-white focus:outline-none"
                    />
                  </div>
                  {voucherStatus && (
                    <p className={`text-[11px] font-semibold ${discountAmount > 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {voucherStatus}
                    </p>
                  )}
                </div>

                {discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-600 font-semibold">
                    <span>Khuyến mãi giảm trừ:</span>
                    <span>-{discountAmount.toLocaleString('vi-VN')}đ</span>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex justify-between font-black text-base text-slate-900">
                  <span>Tổng thanh toán:</span>
                  <span>{netAmount.toLocaleString('vi-VN')}đ</span>
                </div>

                {/* Deposit Callout */}
                <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-2xl space-y-1">
                  <div className="flex justify-between text-indigo-950 font-bold">
                    <span>Tiền cọc giữ xe (30%):</span>
                    <span className="text-indigo-600 font-black">{depositAmount.toLocaleString('vi-VN')}đ</span>
                  </div>
                  <p className="text-[11px] text-indigo-700 font-medium">
                    Thanh toán online trong vòng 15 phút để bảo lưu xe. 70% còn lại ({remainingAmount.toLocaleString('vi-VN')}đ) thanh toán khi nhận xe tại trạm.
                  </p>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-black rounded-2xl shadow-lg shadow-indigo-600/30 transition text-center"
              >
                {isSubmitting ? 'Đang tạo đơn đặt xe...' : 'Tiến hành đặt cọc 30% &rarr;'}
              </button>
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}

export default function BookingPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-400">Đang tải biểu mẫu...</div>}>
      <BookingContent />
    </Suspense>
  );
}
