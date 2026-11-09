'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import { useAuth } from '@/context/auth-context';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get('redirect') || '/';

  const { login, quickLogin, isAuthenticated, user } = useAuth();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!identifier.trim() || !password) {
      setError('Vui lòng nhập đầy đủ Email/Số điện thoại và Mật khẩu.');
      return;
    }

    try {
      setIsSubmitting(true);
      await login(identifier, password);
      router.push(redirectUrl);
    } catch (err: any) {
      setError(err?.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickLogin = async (roleKey: 'CUSTOMER_A1' | 'CUSTOMER_A' | 'STAFF' | 'ADMIN') => {
    setError('');
    try {
      setIsSubmitting(true);
      await quickLogin(roleKey);
      router.push(redirectUrl);
    } catch (err: any) {
      setError(err?.message || 'Đăng nhập nhanh thất bại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <Navbar />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-12 flex flex-col items-center justify-center">
        {isAuthenticated && user && (
          <div className="w-full max-w-md mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center justify-between">
            <div>
              <p className="font-semibold">Bạn đang đăng nhập là:</p>
              <p className="text-xs text-emerald-700">{user.fullName} ({user.phone}) - {user.role}</p>
            </div>
            <button
              onClick={() => router.push(redirectUrl)}
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-medium px-3 py-1.5 rounded-lg transition"
            >
              Tiếp tục &rarr;
            </button>
          </div>
        )}

        <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-8 bg-white rounded-2xl shadow-xl border border-slate-100 overflow-hidden">
          {/* Traditional Login Form */}
          <div className="p-8 flex flex-col justify-between">
            <div>
              <div className="mb-6">
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                  Tài khoản MOTO-GO
                </span>
                <h1 className="text-2xl font-black text-slate-900 mt-1">Đăng Nhập</h1>
                <p className="text-xs text-slate-500 mt-1">
                  Đăng nhập để thuê xe, quản lý lịch sử hợp đồng và hồ sơ bằng lái.
                </p>
              </div>

              {error && (
                <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email hoặc Số điện thoại
                  </label>
                  <input
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="VD: 0987654321 hoặc thuan.nguyen@example.com"
                    className="w-full text-sm px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                    required
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Mật khẩu
                    </label>
                    <span className="text-[11px] text-indigo-600 hover:underline cursor-pointer">
                      Quên mật khẩu?
                    </span>
                  </div>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu (demo: 123456)"
                    className="w-full text-sm px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-xl shadow-md transition disabled:opacity-50"
                >
                  {isSubmitting ? 'Đang xử lý...' : 'Đăng nhập'}
                </button>
              </form>
            </div>

            <div className="mt-6 pt-6 border-t border-slate-100 text-center text-xs text-slate-500">
              Chưa có tài khoản khách hàng?{' '}
              <Link href={`/register?redirect=${encodeURIComponent(redirectUrl)}`} className="text-indigo-600 font-bold hover:underline">
                Đăng ký ngay
              </Link>
            </div>
          </div>

          {/* Quick Demo Login Cards */}
          <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse"></span>
                <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider">
                  Dành Cho Giảng Viên & Chấm Demo
                </span>
              </div>
              <h2 className="text-xl font-black text-white">
                ⚡ Đăng Nhập Nhanh 1-Click
              </h2>
              <p className="text-xs text-slate-300 mt-1 mb-6 leading-relaxed">
                Tài khoản mô phỏng các vai trò nghiệp vụ thực tế trong đề tài SE100 để kiểm thử logic và phân quyền:
              </p>

              <div className="space-y-3">
                {/* Customer A1 */}
                <button
                  type="button"
                  onClick={() => handleQuickLogin('CUSTOMER_A1')}
                  disabled={isSubmitting}
                  className="w-full text-left p-3.5 rounded-xl bg-slate-800/90 hover:bg-indigo-900/60 border border-slate-700 hover:border-indigo-400/80 transition group shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white group-hover:text-indigo-300 transition">
                      Khách hàng: Nguyễn Văn Thuận
                    </span>
                    <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded font-mono font-semibold border border-emerald-400/30">
                      Bằng A1 (&le;125cc)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex justify-between">
                    <span>SĐT: 0987654321</span>
                    <span className="text-cyan-400 font-medium">Bấm đăng nhập &rarr;</span>
                  </div>
                </button>

                {/* Customer A */}
                <button
                  type="button"
                  onClick={() => handleQuickLogin('CUSTOMER_A')}
                  disabled={isSubmitting}
                  className="w-full text-left p-3.5 rounded-xl bg-slate-800/90 hover:bg-indigo-900/60 border border-slate-700 hover:border-indigo-400/80 transition group shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white group-hover:text-indigo-300 transition">
                      Khách hàng: Lê Văn Trạng
                    </span>
                    <span className="text-[10px] bg-indigo-500/30 text-indigo-200 px-2 py-0.5 rounded font-mono font-semibold border border-indigo-400/40">
                      Bằng A (Tất cả xe)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex justify-between">
                    <span>SĐT: 0912345678</span>
                    <span className="text-cyan-400 font-medium">Bấm đăng nhập &rarr;</span>
                  </div>
                </button>

                {/* Staff Q1 */}
                <button
                  type="button"
                  onClick={() => handleQuickLogin('STAFF')}
                  disabled={isSubmitting}
                  className="w-full text-left p-3.5 rounded-xl bg-slate-800/90 hover:bg-amber-950/60 border border-slate-700 hover:border-amber-400/80 transition group shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white group-hover:text-amber-300 transition">
                      Nhân viên: Trần Đình Sang
                    </span>
                    <span className="text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded font-mono font-semibold border border-amber-400/30">
                      Staff Trạm Q1
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex justify-between">
                    <span>SĐT: 0933445566</span>
                    <span className="text-amber-400 font-medium">Bấm đăng nhập &rarr;</span>
                  </div>
                </button>

                {/* Admin */}
                <button
                  type="button"
                  onClick={() => handleQuickLogin('ADMIN')}
                  disabled={isSubmitting}
                  className="w-full text-left p-3.5 rounded-xl bg-slate-800/90 hover:bg-red-950/60 border border-slate-700 hover:border-red-400/80 transition group shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white group-hover:text-red-300 transition">
                      Quản trị viên (Admin)
                    </span>
                    <span className="text-[10px] bg-red-500/20 text-red-300 px-2 py-0.5 rounded font-mono font-semibold border border-red-400/30">
                      Hệ thống Quản lý
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex justify-between">
                    <span>admin@motogo.vn</span>
                    <span className="text-red-400 font-medium">Bấm đăng nhập &rarr;</span>
                  </div>
                </button>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-800 text-[11px] text-slate-400 text-center">
              💡 Phù hợp để trình chiếu và kiểm tra chức năng ngay cả khi không có kết nối Supabase Cloud.
            </div>
          </div>
        </div>
      </main>

      <footer className="py-6 text-center text-xs text-slate-400">
        © 2026 MOTO-GO Platform • Đồ Án SE100 & SE113
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500">Đang tải...</div>}>
      <LoginForm />
    </Suspense>
  );
}
