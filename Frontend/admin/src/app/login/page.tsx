'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Eye,
  EyeOff,
  ArrowRight,
  User,
  AlertCircle,
  Bike,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { loginAdmin, quickLoginAdmin } from '@/services/auth.service';
import { IS_DEMO_MODE } from '@/services/demo-store';
import { useToast } from '@/components/ToastProvider';

export default function LoginPage() {
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('expired')) {
      setErrorMessage('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }
  }, []);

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
      await loginAdmin(trimmedEmail, trimmedPassword, rememberMe);
      router.replace('/');
    } catch (err: any) {
      setErrorMessage(
        err.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLogin = async (role: 'ADMIN' | 'MANAGER' | 'STAFF') => {
    setErrorMessage(null);
    setLoading(true);
    try {
      await quickLoginAdmin(role, rememberMe);
      router.replace('/');
    } catch (err: any) {
      setErrorMessage(err.message || 'Không thể đăng nhập nhanh.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex font-sans bg-surface-soft">
      {/* Left Brand Panel */}
      <aside className="hidden lg:flex lg:w-[46%] xl:w-[44%] bg-surface-dark text-on-dark flex-col justify-between p-12 relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.06] pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, #ffffff 1px, transparent 1px), radial-gradient(circle at 80% 80%, #ffffff 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />

        {/* Brand Logo */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-sm bg-white text-ink flex items-center justify-center font-semibold text-base">
            M
          </div>
          <div>
            <span className="font-semibold text-white text-lg tracking-tight block leading-none">
              MotoRental
            </span>
            <span className="text-[11px] text-on-dark-muted tracking-wider uppercase block mt-1">
              Đà Lạt Operations
            </span>
          </div>
        </div>

        {/* Center Brand Message */}
        <div className="relative z-10 space-y-6 max-w-md">
          <h2 className="text-3xl font-semibold text-white tracking-tight leading-snug">
            Cổng quản trị &amp; vận hành hệ thống thuê xe máy
          </h2>

          <div className="space-y-3.5 pt-2">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-sm bg-white/10 text-white flex items-center justify-center shrink-0">
                <Bike className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-white">Quản lý đội xe &amp; bàn giao</p>
                <p className="text-xs text-on-dark-muted mt-0.5">
                  Theo dõi hợp đồng, Check-out, Check-in và tình trạng xe theo thời gian thực.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-sm bg-white/10 text-white flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-white">Điều phối liên trạm Đà Lạt</p>
                <p className="text-xs text-on-dark-muted mt-0.5">
                  Cân bằng sức chứa bãi đỗ và giám sát định vị GPS toàn đội xe.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-sm bg-white/10 text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-white">Phân quyền chặt chẽ</p>
                <p className="text-xs text-on-dark-muted mt-0.5">
                  Kiểm soát quyền truy cập riêng biệt cho Admin, Quản lý trạm và Nhân viên.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-on-dark-muted">
          &copy; 2026 MotoRental
        </div>
      </aside>

      {/* Right Login Panel */}
      <main className="flex-1 flex flex-col justify-center items-center px-6 py-10 sm:px-10 bg-canvas">
        <div className="w-full max-w-[380px] space-y-7">
          {/* Mobile Brand Header */}
          <div className="flex lg:hidden items-center gap-2.5">
            <div className="w-8 h-8 rounded-sm bg-primary text-on-primary flex items-center justify-center font-semibold text-sm">
              M
            </div>
            <span className="font-semibold text-ink text-base tracking-tight">MotoRental</span>
          </div>

          {/* Heading */}
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold text-ink tracking-tight">Đăng nhập</h1>
            <p className="text-sm text-muted">Nhập tài khoản nội bộ để bắt đầu ca trực</p>
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div className="p-3 rounded-sm bg-danger-bg border border-danger-border text-danger text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-xs font-medium text-muted">
                Email hoặc Số điện thoại <span className="text-danger">*</span>
              </label>
              <div className="relative">
                <input
                  id="email"
                  type="text"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@motorental.vn"
                  className="w-full h-10 pl-3 pr-9 rounded-sm border border-hairline text-ink bg-canvas text-sm placeholder:text-subtle focus:border-info-border transition-colors"
                />
                <User className="w-4 h-4 text-subtle absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <label htmlFor="password" className="block text-xs font-medium text-muted">
                  Mật khẩu <span className="text-danger">*</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    toast.info(
                      'Hỗ trợ đặt lại mật khẩu',
                      'Vui lòng liên hệ Quản lý chi nhánh hoặc Quản trị viên để cấp lại mật khẩu nội bộ.',
                    )
                  }
                  className="text-xs text-link hover:text-link-active transition-colors"
                >
                  Quên mật khẩu?
                </button>
              </div>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu"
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

            <div className="flex items-center pt-0.5">
              <input
                id="remember"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded-xs border-hairline text-primary focus:ring-0 focus:ring-offset-0 cursor-pointer"
              />
              <label htmlFor="remember" className="ml-2 text-xs text-body cursor-pointer select-none">
                Ghi nhớ đăng nhập
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-70 disabled:cursor-not-allowed shadow-sm"
            >
              {loading ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Đang đăng nhập...
                </span>
              ) : (
                <>
                  <span>Đăng nhập</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Compact Demo Quick Login */}
          {IS_DEMO_MODE && (
            <div className="pt-5 border-t border-hairline space-y-2.5">
              <div className="text-xs text-muted text-center">Đăng nhập nhanh</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { role: 'ADMIN', label: 'Admin' },
                    { role: 'MANAGER', label: 'Quản lý trạm' },
                    { role: 'STAFF', label: 'Nhân viên' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.role}
                    type="button"
                    disabled={loading}
                    onClick={() => handleQuickLogin(item.role)}
                    className="h-9 px-2 rounded-sm border border-hairline bg-surface-soft hover:bg-surface-strong text-xs font-medium text-ink transition-colors disabled:opacity-60"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
