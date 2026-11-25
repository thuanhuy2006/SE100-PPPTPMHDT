'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, ShieldCheck, ArrowRight, User, AlertCircle } from 'lucide-react';
import { loginAdmin, quickLoginAdmin } from '@/services/auth.service';
import { IS_DEMO_MODE } from '@/services/demo-store';

/**
 * ============================================================================
 * LOGIN SCREEN - MOTOR RENTAL ADMIN & OPERATIONS PORTAL
 * ============================================================================
 * Design System: DESIGN.md (Airtable-inspired editorial workflow interface)
 * - Canvas: surface-soft (#f8fafc)
 * - Card: white (#ffffff) with hairline border (#dddddd), rounded-md (10px)
 * - Primary action: button-primary near-black (#181d26)
 * - Typography: Inter, max weight 500 (font-medium)
 * - Authentication: 100% live Supabase Auth via NestJS Backend (Port 5000)
 * ============================================================================
 */
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();

    if (!trimmedEmail || !trimmedPassword) {
      setErrorMessage('Vui lòng nhập đầy đủ tài khoản và mật khẩu.');
      return;
    }

    setLoading(true);

    try {
      // Authenticate strictly with Backend NestJS -> Supabase Cloud Auth
      await loginAdmin(trimmedEmail, trimmedPassword);
      router.push('/');
    } catch (err: any) {
      console.warn('Backend login notice:', err.message);
      setErrorMessage(
        err.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại tài khoản hoặc mật khẩu.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-soft flex flex-col justify-between py-10 px-4 sm:px-6 lg:px-8 font-sans">
      {/* Top Branding Bar */}
      <div className="w-full max-w-md mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-sm bg-primary text-on-primary flex items-center justify-center font-medium text-sm">
            M
          </div>
          <span className="font-medium text-ink text-base tracking-tight">MotoRental</span>
        </div>
        <span className="text-xs text-subtle font-mono">Backend API Port 5000</span>
      </div>

      {/* Main Login Card */}
      <div className="w-full max-w-md mx-auto my-auto">
        <div className="bg-canvas border border-hairline rounded-md p-8 sm:p-9 shadow-subtle">
          {/* Header */}
          <div className="space-y-1.5 pb-6 border-b border-hairline">
            <h1 className="text-xl font-medium text-ink">Đăng nhập hệ thống</h1>
            <p className="text-sm text-muted">
              Cổng vận hành & quản trị trạm cho nhân sự nội bộ
            </p>
          </div>

          {/* Error Banner if any */}
          {errorMessage && (
            <div className="mt-5 p-3 rounded-sm bg-danger-bg border border-danger-border text-danger text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-danger" />
              <div>
                <span className="font-medium block">Thông báo đăng nhập:</span>
                <span className="text-xs text-danger/90">{errorMessage}</span>
              </div>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {/* Username / Email */}
            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-sm font-medium text-muted">
                Tài khoản nhân viên <span className="text-danger">*</span>
              </label>
              <div className="relative">
                <input
                  id="email"
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@motorental.vn hoặc email Supabase"
                  className="w-full h-10 pl-3 pr-9 rounded-sm border border-hairline text-ink bg-canvas text-sm placeholder:text-subtle focus:border-info-border transition-colors"
                />
                <User className="w-4 h-4 text-subtle absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <label htmlFor="password" className="block text-sm font-medium text-muted">
                  Mật khẩu <span className="text-danger">*</span>
                </label>
                <Link
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    alert('Vui lòng liên hệ Quản lý chi nhánh hoặc IT Admin để đặt lại mật khẩu nội bộ.');
                  }}
                  className="text-xs text-link hover:text-link-active transition-colors font-normal"
                >
                  Quên mật khẩu?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu..."
                  className="w-full h-10 pl-3 pr-10 rounded-sm border border-hairline text-ink bg-canvas text-sm placeholder:text-subtle focus:border-info-border transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-subtle hover:text-ink focus:outline-none"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me */}
            <div className="flex items-center pt-1">
              <input
                id="remember"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded-xs border-hairline text-primary focus:ring-0 focus:ring-offset-0 cursor-pointer"
              />
              <label htmlFor="remember" className="ml-2 text-sm text-body cursor-pointer select-none">
                Ghi nhớ đăng nhập trên thiết bị này
              </label>
            </div>

            {/* Submit Primary Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 px-4 rounded-md bg-primary hover:bg-primary-active active:bg-primary-active text-on-primary text-sm font-medium flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-70 disabled:cursor-not-allowed shadow-sm"
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Đang kết nối Supabase...
                  </span>
                ) : (
                  <>
                    <span>Đăng nhập ca trực</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Demo Quick Login */}
          {IS_DEMO_MODE && (
            <div className="mt-6 pt-5 border-t border-hairline space-y-2.5">
              <div className="text-xs font-medium text-muted text-center">
                Đăng nhập nhanh (Chế độ Demo Frontend)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { role: 'ADMIN', label: 'Admin' },
                    { role: 'MANAGER', label: 'Quản lý Q1' },
                    { role: 'STAFF', label: 'Nhân viên' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.role}
                    type="button"
                    onClick={async () => {
                      await quickLoginAdmin(item.role);
                      router.push('/');
                    }}
                    className="h-9 px-2 rounded-sm border border-hairline bg-surface-soft hover:bg-surface-strong text-xs font-medium text-ink transition-colors"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Authentication System Info */}
          <div className="mt-5 pt-4 border-t border-hairline text-center">
            <p className="text-xs text-muted leading-relaxed">
              {IS_DEMO_MODE
                ? 'Đang chạy chế độ Demo Mock Local — mọi tài khoản đều đăng nhập trực tiếp không cần Backend.'
                : 'Xác thực trực tiếp qua tài khoản Quản trị viên (Admin) hoặc Nhân viên (Staff) trên Supabase Auth.'}
            </p>
          </div>
        </div>

        {/* Security Notice */}
        <div className="mt-5 text-center text-xs text-subtle space-y-1">
          <p className="flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-muted inline" />
            <span>Kết nối xác thực RESTful API qua cổng 5000 (Supabase PostgreSQL).</span>
          </p>
        </div>
      </div>

      {/* Footer */}
      <footer className="w-full max-w-md mx-auto text-center text-xs text-subtle pt-6">
        &copy; 2026 MotoRental System &middot; Đồ án SE100 Thiết Kế Phần Mềm Hướng Đối Tượng
      </footer>
    </div>
  );
}
