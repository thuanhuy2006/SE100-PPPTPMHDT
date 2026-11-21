'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  KeyRound,
  ClipboardCheck,
  FileText,
  Bike,
  Building2,
  Truck,
  Tags,
  Users,
  AlertCircle,
  Receipt,
  Percent,
  BarChart3,
  Sliders,
  ShieldCheck,
  Search,
  Bell,
  LogOut,
  ChevronDown,
  Menu,
  X,
} from 'lucide-react';
import { getAdminUser, clearAdminAuth } from '@/services/api-client';
import { fetchBranches } from '@/services/branch.service';
import type { Branch } from '@shared/types';

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  adminOnly?: boolean;
}

interface NavGroup {
  groupName: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    groupName: 'Tổng quan',
    items: [
      { label: 'Bảng điều khiển', href: '/', icon: LayoutDashboard },
    ],
  },
  {
    groupName: 'Vận hành thực địa',
    items: [
      { label: 'Bàn giao xe (Check-out)', href: '/operations/checkout', icon: KeyRound },
      { label: 'Tiếp nhận xe (Check-in)', href: '/operations/checkin', icon: ClipboardCheck },
      { label: 'Hợp đồng thuê xe', href: '/rentals', icon: FileText },
    ],
  },
  {
    groupName: 'Đội xe & Chi nhánh',
    items: [
      { label: 'Quản lý đội xe vật lý', href: '/fleet/vehicles', icon: Bike },
      { label: 'Chi nhánh & Sức chứa', href: '/fleet/branches', icon: Building2 },
      { label: 'Lệnh điều chuyển xe', href: '/transfers', icon: Truck },
      { label: 'Dòng xe & Giá thuê', href: '/fleet/models', icon: Tags, adminOnly: true },
    ],
  },
  {
    groupName: 'Tài chính & Khách hàng',
    items: [
      { label: 'Khách hàng & KYC', href: '/customers', icon: Users },
      { label: 'Công nợ bồi thường', href: '/debts', icon: AlertCircle },
      { label: 'Nhật ký giao dịch', href: '/finance/transactions', icon: Receipt },
      { label: 'Mã khuyến mãi', href: '/promotions', icon: Percent, adminOnly: true },
    ],
  },
  {
    groupName: 'Hệ thống & Cấu hình',
    items: [
      { label: 'Báo cáo & Thống kê', href: '/reports', icon: BarChart3 },
      { label: 'Biểu phí phụ thu', href: '/settings/surcharges', icon: Sliders },
      { label: 'Tài khoản & Phân quyền', href: '/settings/staffs', icon: ShieldCheck, adminOnly: true },
    ],
  },
];

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranchName, setSelectedBranchName] = useState<string>('Toàn hệ thống');
  const [currentUser, setCurrentUser] = useState<any | null>(null);

  useEffect(() => {
    // 1. Load active user profile from storage
    const user = getAdminUser();
    if (user) {
      setCurrentUser(user);
    }

    // 2. Load branches from Backend API
    fetchBranches()
      .then((branchList) => {
        setBranches(branchList || []);
        if (branchList && branchList.length > 0) {
          // If user has a branchId, find matching branch
          if (user?.branchId) {
            const match = branchList.find((b) => b.branch_id === user.branchId);
            setSelectedBranchName(match ? match.branch_name : branchList[0].branch_name);
          } else {
            setSelectedBranchName(branchList[0].branch_name);
          }
        } else {
          setSelectedBranchName('Toàn hệ thống');
        }
      })
      .catch(() => {
        setSelectedBranchName('Toàn hệ thống');
      });
  }, [pathname]);

  // Bypass shell layout on login page
  if (pathname === '/login') {
    return <>{children}</>;
  }

  // Find active navigation item title for Top Bar
  let currentTitle = 'Trang quản trị';
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (item.href === '/' && pathname === '/') {
        currentTitle = item.label;
        break;
      }
      if (item.href !== '/' && pathname.startsWith(item.href)) {
        currentTitle = item.label;
        break;
      }
    }
  }

  const handleLogout = () => {
    clearAdminAuth();
    router.push('/login');
  };

  const displayName = currentUser?.fullName || currentUser?.email || 'Quản trị viên';
  const displayRole = currentUser?.role || 'ADMIN';
  const userInitials = displayName
    .split(' ')
    .filter(Boolean)
    .map((w: string) => w[0])
    .slice(-2)
    .join('')
    .toUpperCase() || 'NV';

  return (
    <div className="flex h-screen overflow-hidden bg-surface-soft text-body font-sans">
      {/* =========================================================================
          SIDEBAR (240px fixed, surface-dark #181d26)
         ========================================================================= */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-40 w-60 bg-surface-dark text-on-dark-muted flex flex-col justify-between shrink-0 border-r border-hairline/10 transition-transform duration-200 ease-in-out
          lg:static lg:translate-x-0
          ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Top: Brand & Menu items */}
        <div className="flex-1 overflow-y-auto py-5 px-3 space-y-6">
          {/* Brand Header */}
          <div className="flex items-center justify-between px-3">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-sm bg-white text-ink flex items-center justify-center font-medium text-sm">
                M
              </div>
              <div>
                <span className="font-medium text-white text-base tracking-tight block">
                  MotoRental
                </span>
                <span className="text-[10px] text-on-dark-muted tracking-wider uppercase block font-medium">
                  Cổng vận hành
                </span>
              </div>
            </Link>
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-on-dark-muted hover:text-white p-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Groups */}
          <nav className="space-y-5 text-sm">
            {NAV_GROUPS.map((group) => (
              <div key={group.groupName} className="space-y-1">
                <div className="px-3 pb-1.5 text-xs font-medium text-on-dark-muted/70 tracking-normal">
                  {group.groupName}
                </div>
                {group.items.map((item) => {
                  const isActive =
                    item.href === '/'
                      ? pathname === '/'
                      : pathname.startsWith(item.href);
                  const Icon = item.icon;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`
                        relative flex items-center gap-3 px-3 py-2 rounded-sm text-sm font-medium transition-colors duration-150
                        ${
                          isActive
                            ? 'bg-surface-dark-elevated text-on-dark'
                            : 'text-on-dark-muted hover:bg-surface-dark-elevated/50 hover:text-white'
                        }
                      `}
                    >
                      {/* Active Left Indicator Bar (2px info-border #458fff) */}
                      {isActive && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-info-border rounded-full" />
                      )}
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-on-dark-muted'}`} />
                      <span className="truncate">{item.label}</span>
                      {item.adminOnly && (
                        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded-xs bg-white/10 text-white/80 font-mono">
                          Admin
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Bottom: Dynamic User Profile & Logout */}
        <div className="p-3 border-t border-hairline/10 bg-surface-dark shrink-0">
          <div className="p-2.5 rounded-sm bg-surface-dark-elevated/60 flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center text-xs font-medium shrink-0">
                {userInitials}
              </div>
              <div className="min-w-0">
                <span className="text-xs font-medium text-white block truncate">
                  {displayName}
                </span>
                <span className="text-[11px] text-on-dark-muted block truncate">
                  {selectedBranchName.split(' - ')[0]} &middot; {displayRole}
                </span>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="text-on-dark-muted hover:text-danger p-1.5 rounded-sm hover:bg-white/5 transition-colors shrink-0"
              title="Đăng xuất ca trực"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Backdrop for mobile sidebar */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-ink/50 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* =========================================================================
          MAIN WORKSPACE CANVAS
         ========================================================================= */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar (Height 64px, Canvas #ffffff, Hairline #dddddd border-b) */}
        <header className="h-16 bg-canvas border-b border-hairline px-6 flex items-center justify-between shrink-0 z-10">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-muted hover:text-ink rounded-sm"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-baseline gap-2">
              <h2 className="text-base font-medium text-ink">
                {currentTitle}
              </h2>
            </div>
          </div>

          {/* Global Search */}
          <div className="hidden md:flex items-center w-80 lg:w-96 relative">
            <Search className="w-4 h-4 text-subtle absolute left-3 pointer-events-none" />
            <input
              type="text"
              placeholder="Tìm mã đơn (#AG-), biển số xe, SĐT... (F2)"
              className="w-full h-9 pl-9 pr-8 text-xs bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border transition-colors"
            />
            <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-subtle font-mono border border-hairline bg-canvas px-1.5 py-0.5 rounded-xs">
              /
            </kbd>
          </div>

          {/* Right Utilities */}
          <div className="flex items-center gap-3">
            {/* Live Branch Chip */}
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-hairline bg-surface-soft text-xs text-body font-medium">
              <Building2 className="w-3.5 h-3.5 text-muted" />
              <span className="max-w-[180px] truncate">{selectedBranchName}</span>
            </div>

            {/* Notification Bell */}
            <button
              className="relative p-2 text-muted hover:text-ink hover:bg-surface-soft rounded-sm transition-colors"
              title="Thông báo ca trực"
            >
              <Bell className="w-4 h-4" />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-attention border-2 border-canvas" />
            </button>

            {/* Avatar Pill */}
            <div className="flex items-center gap-2 pl-2 border-l border-hairline">
              <div className="w-7 h-7 rounded-full bg-surface-dark text-on-dark flex items-center justify-center text-xs font-medium">
                {userInitials}
              </div>
              <span className="hidden md:block text-xs font-medium text-ink truncate max-w-[120px]">
                {displayName}
              </span>
            </div>
          </div>
        </header>

        {/* Scrollable Content Viewport */}
        <main className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="max-w-7xl mx-auto">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
