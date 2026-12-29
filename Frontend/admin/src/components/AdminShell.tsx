'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  KeyRound,
  ClipboardCheck,
  AlertOctagon,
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
  Settings,
  History,
  Search,
  LogOut,
  Menu,
  X,
  Lock,
  Navigation,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { getAdminUser, clearAdminAuth } from '@/services/api-client';
import { fetchBranches } from '@/services/branch.service';
import { fetchTransferAlerts } from '@/services/transfer.service';
import { fetchRentalAgreements } from '@/services/rental.service';
import { fetchDebtSummary } from '@/services/debt.service';
import { fetchFleetGps } from '@/services/fleet.service';
import { ROLE_META } from '@/lib/labels';
import NotificationCenter, { type NotificationEntry } from '@/components/NotificationCenter';
import { useLiveRefresh } from '@/lib/realtime';
import { useStaffNotifications } from '@/lib/staff-notifications';
import type { Branch, UserRole } from '@shared/types';

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  allowedRoles: UserRole[];
}

interface NavGroup {
  groupName: string;
  items: NavItem[];
}

const ALL_INTERNAL: UserRole[] = ['ADMIN', 'MANAGER', 'STAFF'];
const MANAGER_UP: UserRole[] = ['ADMIN', 'MANAGER'];
const ADMIN_ONLY: UserRole[] = ['ADMIN'];

const NAV_GROUPS: NavGroup[] = [
  {
    groupName: 'Tổng quan',
    items: [
      { label: 'Bảng điều khiển', href: '/', icon: LayoutDashboard, allowedRoles: ALL_INTERNAL },
      { label: 'Báo cáo & Thống kê', href: '/reports', icon: BarChart3, allowedRoles: MANAGER_UP },
    ],
  },
  {
    groupName: 'Vận hành thực địa',
    items: [
      { label: 'Hợp đồng thuê xe', href: '/rentals', icon: FileText, allowedRoles: ALL_INTERNAL },
      { label: 'Bàn giao xe (Check-out)', href: '/operations/checkout', icon: KeyRound, allowedRoles: ALL_INTERNAL },
      { label: 'Tiếp nhận xe (Check-in)', href: '/operations/checkin', icon: ClipboardCheck, allowedRoles: ALL_INTERNAL },
      { label: 'Biên bản sự cố', href: '/operations/incidents', icon: AlertOctagon, allowedRoles: ALL_INTERNAL },
    ],
  },
  {
    groupName: 'Đội xe & Điều phối',
    items: [
      { label: 'Quản lý đội xe vật lý', href: '/fleet/vehicles', icon: Bike, allowedRoles: ALL_INTERNAL },
      { label: 'Dòng xe & Giá thuê', href: '/fleet/models', icon: Tags, allowedRoles: ADMIN_ONLY },
      { label: 'Định vị GPS đội xe', href: '/fleet/gps', icon: Navigation, allowedRoles: ALL_INTERNAL },
      { label: 'Lệnh điều chuyển xe', href: '/transfers', icon: Truck, allowedRoles: ALL_INTERNAL },
      { label: 'Chi nhánh & Sức chứa', href: '/fleet/branches', icon: Building2, allowedRoles: MANAGER_UP },
    ],
  },
  {
    groupName: 'Khách hàng & Tài chính',
    items: [
      { label: 'Khách hàng & KYC', href: '/customers', icon: Users, allowedRoles: ALL_INTERNAL },
      { label: 'Công nợ bồi thường', href: '/debts', icon: AlertCircle, allowedRoles: ALL_INTERNAL },
      { label: 'Nhật ký giao dịch', href: '/finance/transactions', icon: Receipt, allowedRoles: MANAGER_UP },
      { label: 'Mã khuyến mãi', href: '/promotions', icon: Percent, allowedRoles: ADMIN_ONLY },
    ],
  },
  {
    groupName: 'Hệ thống & Cấu hình',
    items: [
      { label: 'Biểu phí phụ thu', href: '/settings/surcharges', icon: Sliders, allowedRoles: MANAGER_UP },
      { label: 'Tài khoản & Phân quyền', href: '/settings/staffs', icon: ShieldCheck, allowedRoles: ADMIN_ONLY },
      { label: 'Cấu hình hệ thống', href: '/settings/system', icon: Settings, allowedRoles: ADMIN_ONLY },
      { label: 'Nhật ký thao tác', href: '/settings/audit-logs', icon: History, allowedRoles: ADMIN_ONLY },
    ],
  },
];

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedBranchName, setSelectedBranchName] = useState<string>('Toàn hệ thống');
  const [currentUser, setCurrentUser] = useState<any | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setSidebarCollapsed(localStorage.getItem('motorental_sidebar_collapsed') === '1');
    }
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('motorental_sidebar_collapsed', next ? '1' : '0');
      }
      return next;
    });
  };

  // Topbar interactive states
  const [globalSearch, setGlobalSearch] = useState('');
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const alertsLoadedAt = useRef(0);
  const signedInId: string | null = pathname === '/login' ? null : currentUser?.id ?? null;
  const { badges, newBookings } = useStaffNotifications(signedInId, pathname);
  useLiveRefresh(['rentals', 'debts', 'transfers', 'gps'], () => loadAlerts(), !signedInId);

  useEffect(() => {
    if (pathname === '/login') {
      alertsLoadedAt.current = 0;
      setAuthChecked(true);
      return;
    }

    const user = getAdminUser();
    if (!user) {
      setCurrentUser(null);
      setAuthChecked(true);
      router.replace('/login');
      const timer = window.setTimeout(() => {
        if (window.location.pathname !== '/login') {
          window.location.replace('/login');
        }
      }, 250);
      return () => window.clearTimeout(timer);
    }

    setCurrentUser(user);
    setAuthChecked(true);

    // [FE-ADMIN-22] Chuyển trang trong vòng 1 phút thì dùng lại thông báo đã tải
    if (Date.now() - alertsLoadedAt.current < 60_000) return;
    alertsLoadedAt.current = Date.now();

    fetchBranches()
      .then((branchList: Branch[]) => {
        if (branchList && branchList.length > 0) {
          if (user.branchId) {
            const match = branchList.find((b) => b.branch_id === user.branchId);
            setSelectedBranchName(match ? match.branch_name : branchList[0].branch_name);
          } else {
            setSelectedBranchName('Toàn hệ thống');
          }
        }
      })
      .catch(() => setSelectedBranchName('Toàn hệ thống'));

    loadAlerts();
  }, [pathname, router]);

  const loadAlerts = () =>
    Promise.all([
      fetchTransferAlerts().catch(() => []),
      fetchRentalAgreements({ status: 'CONFIRMED' }).catch(() => []),
      fetchDebtSummary().catch(() => ({ total_unpaid_amount: 0, count: 0 })),
      fetchFleetGps().catch(() => []),
    ]).then(([alertList, confirmedList, debtSummary, gpsList]) => {
      const entries: NotificationEntry[] = [];

      // 1. Khẩn cấp: Mất tín hiệu GPS / Ra khỏi địa bàn
      for (const g of gpsList || []) {
        if (g.gps_status !== 'ONLINE') {
          entries.push({
            id: `gps-${g.vehicle_id}`,
            category: 'ALERT',
            severity: 'danger',
            title: `Cảnh báo GPS xe ${g.vehicle?.license_plate || ''}`,
            message:
              g.gps_status === 'SIGNAL_LOST'
                ? 'Thiết bị định vị 4G vừa mất tín hiệu, cần liên hệ kiểm tra ngay.'
                : g.location_label || 'Xe đã ra khỏi địa bàn cho phép.',
            timeLabel: 'Vừa xong',
            href: '/fleet/gps',
            actionLabel: 'Mở bản đồ GPS',
          });
        }
      }

      // 2. Cảnh báo công nợ chưa thu
      if (debtSummary && debtSummary.count > 0) {
        entries.push({
          id: `debt-summary-${debtSummary.count}`,
          category: 'ALERT',
          severity: 'danger',
          title: `Có ${debtSummary.count} khoản công nợ chưa tất toán`,
          message: `Tổng giá trị ${Number(debtSummary.total_unpaid_amount).toLocaleString('vi-VN')} đ (bồi thường / phạt nguội).`,
          timeLabel: 'Hôm nay',
          href: '/debts',
          actionLabel: 'Kiểm tra công nợ',
        });
      }

      // 3. Vận hành: Đơn đã cọc chờ bàn giao
      if ((confirmedList || []).length > 0) {
        entries.push({
          id: `checkout-${confirmedList.length}`,
          category: 'OPERATIONS',
          severity: 'info',
          title: `Có ${confirmedList.length} đơn đã cọc chờ bàn giao`,
          message: 'Khách hàng đã hoàn tất đặt cọc, sẵn sàng đối chiếu giấy tờ và giao xe tại quầy.',
          timeLabel: 'Ca trực hiện tại',
          href: '/operations/checkout',
          actionLabel: 'Đi tới bàn giao (Check-out)',
        });
      }

      // 4. Điều phối trạm: Thiếu xe / Sắp đầy bãi
      (alertList || []).forEach((al, idx) => {
        entries.push({
          id: `branch-alert-${al.branch_id}-${idx}`,
          category: 'FLEET',
          severity: 'warning',
          title: al.branch_name,
          message: al.message,
          timeLabel: 'Cảnh báo trạm',
          href: '/transfers/create',
          actionLabel: 'Lập lệnh điều chuyển',
        });
      });

      setNotifications(entries);
    });

  if (pathname === '/login') {
    return <>{children}</>;
  }

  if (!authChecked || !currentUser) {
    return (
      <div className="min-h-screen bg-surface-soft flex items-center justify-center text-xs text-muted">
        Đang kiểm tra phiên đăng nhập...
      </div>
    );
  }

  const userRole: UserRole = currentUser.role || 'STAFF';

  // Filter sidebar items by role
  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => item.allowedRoles.includes(userRole)),
  })).filter((g) => g.items.length > 0);

  // Check if current route is permitted for current role
  let currentTitle = 'Trang quản trị';
  let isRouteAllowed = true;
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      const matched =
        item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
      if (matched) {
        currentTitle = item.label;
        isRouteAllowed = item.allowedRoles.includes(userRole);
        break;
      }
    }
  }

  const handleLogout = () => {
    clearAdminAuth();
    router.push('/login');
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalSearch.trim();
    if (!q) return;
    router.push(`/rentals?q=${encodeURIComponent(q)}`);
  };

  const displayName = currentUser.fullName || currentUser.email || 'Nhân sự';
  const userInitials =
    displayName
      .split(' ')
      .filter(Boolean)
      .map((w: string) => w[0])
      .slice(-2)
      .join('')
      .toUpperCase() || 'NV';

  return (
    <div className="flex h-screen overflow-hidden bg-surface-soft text-body font-sans">
      {/* SIDEBAR */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-40 bg-surface-dark text-on-dark-muted flex flex-col justify-between shrink-0 border-r border-hairline/10 transition-all duration-200 ease-in-out
          lg:relative lg:translate-x-0
          ${sidebarCollapsed ? 'w-[72px]' : 'w-60'}
          ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Nút thu gọn / mở rộng thanh điều hướng ở giữa rìa phải */}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-expanded={!sidebarCollapsed}
          aria-label={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
          title={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
          className="hidden lg:flex items-center justify-center w-6 h-6 rounded-full bg-canvas border border-hairline text-muted hover:text-ink hover:border-ink/30 shadow-sm absolute top-1/2 -right-3 -translate-y-1/2 z-50 transition-colors"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" />
          )}
        </button>

        <div className="flex-1 overflow-y-auto py-5 px-2.5 space-y-5">
          <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between px-2'}`}>
            <Link href="/" className="flex items-center gap-2.5 min-w-0" title="MotoRental — Bảng điều khiển">
              <div className="w-8 h-8 rounded-sm bg-white text-ink flex items-center justify-center font-semibold text-sm shrink-0">
                M
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <span className="font-semibold text-white text-base tracking-tight block truncate">
                    MotoRental
                  </span>
                  <span className="text-[10px] text-on-dark-muted tracking-wider uppercase block font-medium">
                    Đà Lạt Ops
                  </span>
                </div>
              )}
            </Link>
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-on-dark-muted hover:text-white p-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="space-y-4 text-sm">
            {visibleGroups.map((group) => (
              <div key={group.groupName} className="space-y-1">
                {!sidebarCollapsed && (
                  <div className="px-3 pb-1 text-[11px] font-medium text-on-dark-muted/70 uppercase tracking-wider">
                    {group.groupName}
                  </div>
                )}
                {group.items.map((item) => {
                  const isActive =
                    item.href === '/'
                      ? pathname === '/'
                      : pathname.startsWith(item.href);
                  const Icon = item.icon;
                  const badge = badges[item.href] ?? 0;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={item.label}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`
                        relative flex items-center ${sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3'} py-2 rounded-sm text-sm font-medium transition-colors duration-150
                        ${
                          isActive
                            ? 'bg-surface-dark-elevated text-on-dark'
                            : 'text-on-dark-muted hover:bg-surface-dark-elevated/50 hover:text-white'
                        }
                      `}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-info-border rounded-full" />
                      )}
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-on-dark-muted'}`} />
                      {!sidebarCollapsed && (
                        <span className="truncate">{item.label}</span>
                      )}
                      {badge > 0 && (
                        <span
                          aria-label={`${badge} mục mới`}
                          className={`min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-semibold flex items-center justify-center leading-none shrink-0 ${
                            sidebarCollapsed ? 'absolute top-0 right-1' : 'ml-auto'
                          }`}
                        >
                          {badge > 99 ? '99+' : badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* User Profile & Logout */}
        <div className="p-2.5 border-t border-hairline/10 bg-surface-dark shrink-0">
          <div className={`p-2 rounded-sm bg-surface-dark-elevated/60 flex items-center ${sidebarCollapsed ? 'flex-col gap-2' : 'justify-between'}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center text-xs font-medium shrink-0" title={`${displayName} (${ROLE_META[userRole]?.label || userRole})`}>
                {userInitials}
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <span className="text-xs font-medium text-white block truncate">
                    {displayName}
                  </span>
                  <span className="text-[11px] text-on-dark-muted block truncate">
                    {ROLE_META[userRole]?.label || userRole}
                  </span>
                </div>
              )}
            </div>
            <button
              onClick={handleLogout}
              className="text-on-dark-muted hover:text-danger p-1.5 rounded-sm hover:bg-white/5 transition-colors shrink-0"
              title="Đăng xuất / Đổi vai trò"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-ink/50 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* MAIN WORKSPACE */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-16 bg-canvas border-b border-hairline px-6 flex items-center justify-between gap-4 shrink-0 z-10">
          <div className="flex items-center gap-4 min-w-0 md:shrink-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở thanh điều hướng"
              className="lg:hidden p-1.5 text-muted hover:text-ink rounded-sm"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="text-base font-medium text-ink truncate">{currentTitle}</h2>
          </div>

          {/* Functional Global Search */}
          <form onSubmit={handleGlobalSearch} className="hidden md:flex items-center w-80 lg:w-96 min-w-0 relative">
            <Search className="w-4 h-4 text-subtle absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Tìm mã đơn, tên khách, SĐT rồi nhấn Enter..."
              className="w-full h-9 pl-9 pr-12 text-xs bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border transition-colors"
            />
            <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-subtle font-mono border border-hairline bg-canvas px-1.5 py-0.5 rounded-xs">
              Enter
            </kbd>
          </form>

          {/* Right Utilities */}
          <div className="flex items-center gap-3 relative shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-hairline bg-surface-soft text-xs text-body font-medium">
              <Building2 className="w-3.5 h-3.5 text-muted" />
              <span className="max-w-[180px] truncate">{selectedBranchName}</span>
            </div>

            {/* Standardized Notification Center */}
            <NotificationCenter items={[...newBookings, ...notifications]} />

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

        <main className="flex-1 overflow-y-auto p-6 md:p-8">
          <div key={pathname} className="max-w-7xl mx-auto animate-page-enter">
            {isRouteAllowed ? (
              children
            ) : (
              <div className="bg-canvas border border-hairline rounded-md p-10 text-center space-y-4 max-w-lg mx-auto mt-10 shadow-subtle">
                <div className="w-12 h-12 rounded-full bg-danger-bg text-danger border border-danger-border flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5" />
                </div>
                <h2 className="text-lg font-medium text-ink">
                  Không đủ thẩm quyền truy cập (RBAC)
                </h2>
                <p className="text-xs text-muted">
                  Vai trò hiện tại của bạn (<strong>{userRole}</strong>) không có quyền truy cập chức năng <strong>{currentTitle}</strong>. Vui lòng đăng nhập bằng tài khoản Quản lý hoặc Admin.
                </p>
                <div className="flex justify-center gap-2 pt-2">
                  <Link
                    href="/"
                    className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium inline-flex items-center"
                  >
                    Về Bảng điều khiển
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="h-9 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
                  >
                    Đổi tài khoản
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
