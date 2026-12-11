'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import BrandLogo from '@/components/BrandLogo';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/components/ToastProvider';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get('redirect') || '/';

  const { register } = useAuth();
  const toast = useToast();

  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    idNumber: '',
    address: '',
  });

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!formData.fullName.trim()) {
      setError('Vui lòng nhập Họ và tên.');
      return;
    }
    if (!formData.phone.trim() || formData.phone.length < 9) {
      setError('Số điện thoại không hợp lệ (tối thiểu 9 chữ số).');
      return;
    }
    if (!formData.email.trim() || !formData.email.includes('@')) {
      setError('Địa chỉ Email không hợp lệ.');
      return;
    }
    if (!formData.password || formData.password.length < 6) {
      setError('Mật khẩu phải có tối thiểu 6 ký tự.');
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    try {
      setIsSubmitting(true);
      await register({
        fullName: formData.fullName,
        phone: formData.phone,
        email: formData.email,
        password: formData.password,
        idNumber: formData.idNumber || undefined,
        address: formData.address || undefined,
      });

      setSuccess('Đăng ký tài khoản thành công! Đang chuyển hướng...');
      toast.success('Đăng ký tài khoản thành công', 'Chào mừng bạn đến với MotoRental.');
      setTimeout(() => {
        router.push(redirectUrl);
      }, 1000);
    } catch (err: any) {
      const msg = err?.message || 'Đăng ký không thành công. Vui lòng kiểm tra lại thông tin.';
      setError(msg);
      toast.error('Đăng ký thất bại', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass =
    'w-full text-sm px-3.5 py-2.5 rounded-xl border border-[#ced4da] bg-[#fafafa] focus:bg-white focus:outline-none focus:border-[#ffc709] focus:ring-2 focus:ring-[#ffc709]/30 transition';

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#141419] flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-[1000px] w-full mx-auto px-4 py-12 md:py-14 flex items-center justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 bg-white rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.08)] border border-[#ebebef] overflow-hidden">
          {/* Left Brand Panel */}
          <div className="lg:col-span-4 relative bg-[#141419] text-white p-8 flex flex-col justify-between overflow-hidden">
            <div
              className="absolute inset-0 bg-cover bg-center opacity-30"
              style={{ backgroundImage: "url('/images/cta-vietnam.jpg')" }}
              aria-hidden="true"
            />
            <div
              className="absolute inset-0 bg-gradient-to-b from-[#141419]/85 via-[#141419]/80 to-[#141419]/95"
              aria-hidden="true"
            />

            <div className="relative z-10 space-y-5">
              <BrandLogo variant="light" />
              <h2 className="text-xl font-bold leading-snug">
                Trở thành thành viên MotoRental
              </h2>
              <p className="text-xs text-white/75 leading-relaxed">
                Tạo tài khoản một lần để đặt xe nhanh chóng, lưu hồ sơ bằng lái và theo dõi hành trình thuận tiện.
              </p>
              <ul className="space-y-3 pt-2 text-xs text-white/90">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#ffc709] shrink-0 mt-0.5" />
                  <span>Giữ xe trực tuyến 15 phút, cọc chỉ 30%</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#ffc709] shrink-0 mt-0.5" />
                  <span>Xác minh giấy tờ trước để nhận xe nhanh tại trạm</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#ffc709] shrink-0 mt-0.5" />
                  <span>Tặng kèm 2 mũ bảo hiểm, áo mưa và giá đỡ điện thoại</span>
                </li>
              </ul>
            </div>

            <div className="relative z-10 mt-8 pt-5 border-t border-white/15 text-xs text-white/70">
              Đã có tài khoản?{' '}
              <Link
                href={`/login?redirect=${encodeURIComponent(redirectUrl)}`}
                className="text-[#ffc709] font-bold hover:underline"
              >
                Đăng nhập ngay
              </Link>
            </div>
          </div>

          {/* Right Form */}
          <div className="lg:col-span-8 p-7 sm:p-10">
            <div className="mb-6 space-y-1">
              <span className="text-xs font-bold uppercase tracking-wider text-[#ff8800]">
                Đăng ký thành viên
              </span>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#141419]">
                Tạo tài khoản mới
              </h1>
              <p className="text-sm text-[#6a6a74]">
                Điền thông tin cá nhân để bắt đầu thuê xe cùng MotoRental.
              </p>
            </div>

            {error && (
              <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {error}
              </div>
            )}

            {success && (
              <div className="mb-4 p-3.5 rounded-xl bg-[#12a05c]/10 border border-[#12a05c]/30 text-[#0F884E] text-xs font-bold">
                {success}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    Họ và tên <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleChange}
                    placeholder="Nhập họ và tên"
                    className={inputClass}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    Số điện thoại <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    name="phone"
                    value={formData.phone}
                    onChange={handleChange}
                    placeholder="VD: 0912 345 678"
                    className={inputClass}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    Email <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleChange}
                    placeholder="VD: email@domain.com"
                    className={inputClass}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#141419] mb-1.5">
                    Số CCCD / Hộ chiếu
                  </label>
                  <input
                    type="text"
                    name="idNumber"
                    value={formData.idNumber}
                    onChange={handleChange}
                    placeholder="Nhập số CCCD hoặc Hộ chiếu"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141419] mb-1.5">
                  Nhập mật khẩu <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="Tối thiểu 6 ký tự"
                  className={inputClass}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141419] mb-1.5">
                  Nhập lại mật khẩu <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  name="confirmPassword"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  placeholder="Nhập lại mật khẩu để xác nhận"
                  className={inputClass}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#141419] mb-1.5">
                  Địa chỉ liên hệ
                </label>
                <input
                  type="text"
                  name="address"
                  value={formData.address}
                  onChange={handleChange}
                  placeholder="Nhập tỉnh/thành phố hoặc địa chỉ hiện tại"
                  className={inputClass}
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 bg-[#ffc709] hover:bg-[#f2ac00] text-[#141419] font-bold text-sm rounded-xl shadow-sm transition disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  <span>{isSubmitting ? 'Đang tạo tài khoản...' : 'Hoàn tất đăng ký'}</span>
                  {!isSubmitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </div>
            </form>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#fafafa] flex items-center justify-center text-[#6a6a74]">
          Đang tải...
        </div>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
