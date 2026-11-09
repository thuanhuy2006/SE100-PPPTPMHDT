'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/auth-context';

export default function Navbar() {
  const { user, isAuthenticated, logout } = useAuth();
  const router = useRouter();

  const handleLogout = () => {
    logout();
    router.push('/');
  };

  const getRoleBadge = () => {
    if (!user) return null;
    if (user.role === 'ADMIN') {
      return (
        <span className="text-xs bg-red-500/20 text-red-300 font-medium px-2 py-0.5 rounded border border-red-500/30">
          Admin
        </span>
      );
    }
    if (user.role === 'STAFF') {
      return (
        <span className="text-xs bg-amber-500/20 text-amber-300 font-medium px-2 py-0.5 rounded border border-amber-500/30">
          Staff Q1
        </span>
      );
    }
    return (
      <span className="text-xs bg-emerald-500/20 text-emerald-300 font-medium px-2 py-0.5 rounded border border-emerald-500/30">
        Bằng {user.licenseClass || 'A1'}
      </span>
    );
  };

  return (
    <header className="bg-slate-900 border-b border-slate-800 text-white sticky top-0 z-50 shadow-md">
      <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
        {/* Brand / Logo */}
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2 group">
            <span className="text-2xl font-black bg-gradient-to-r from-indigo-400 to-cyan-400 bg-clip-text text-transparent group-hover:opacity-90 transition">
              MOTO-GO
            </span>
          </Link>
          <span className="hidden sm:inline-block text-[11px] bg-indigo-500/20 text-indigo-300 font-semibold px-2 py-0.5 rounded border border-indigo-400/30">
            SE100 Giữa Kỳ
          </span>
        </div>

        {/* Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
          <Link href="/" className="hover:text-white transition">
            Trang chủ
          </Link>
          <Link href="/vehicles" className="hover:text-white transition">
            Dòng xe
          </Link>
          <Link href="/blog" className="hover:text-white transition">
            Cẩm nang
          </Link>
          <Link
            href="/my-rentals"
            className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3 py-1.5 rounded-lg transition"
          >
            Đơn thuê của tôi
          </Link>
        </nav>

        {/* Auth status & User Profile */}
        <div className="flex items-center gap-3">
          {isAuthenticated && user ? (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 bg-slate-800/80 border border-slate-700/80 px-3 py-1.5 rounded-xl">
                <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-indigo-500 to-cyan-400 flex items-center justify-center text-xs font-bold text-white shadow-sm">
                  {user.fullName ? user.fullName.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="flex flex-col text-left">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-100 max-w-[120px] truncate">
                      {user.fullName}
                    </span>
                    {getRoleBadge()}
                  </div>
                  <span className="text-[10px] text-slate-400 truncate">
                    {user.phone}
                  </span>
                </div>
              </div>

              <Link
                href="/profile/kyc"
                className="hidden sm:inline-block text-xs text-slate-300 hover:text-white border border-slate-700 hover:border-slate-500 px-2.5 py-1.5 rounded-lg transition"
                title="Hồ sơ giấy phép lái xe"
              >
                Hồ sơ
              </Link>

              <button
                onClick={handleLogout}
                className="text-xs text-rose-300 hover:text-white hover:bg-rose-600/30 border border-rose-500/30 px-2.5 py-1.5 rounded-lg transition"
              >
                Đăng xuất
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="text-xs text-slate-200 hover:text-white font-medium px-3 py-1.5 rounded-lg hover:bg-slate-800 transition"
              >
                Đăng nhập
              </Link>
              <Link
                href="/register"
                className="text-xs font-semibold bg-gradient-to-r from-indigo-500 to-cyan-500 hover:from-indigo-600 hover:to-cyan-600 text-white px-3.5 py-1.5 rounded-lg shadow-sm transition"
              >
                Đăng ký
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
