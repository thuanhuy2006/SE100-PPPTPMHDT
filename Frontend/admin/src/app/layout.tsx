import './globals.css';
import Link from 'next/link';

export const metadata = {
  title: 'Admin & Operations Portal - Thuê Xe Máy',
  description: 'Hệ thống Quản lý Vận hành Dịch vụ Thuê Xe Máy (SE100)',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="bg-slate-100 text-slate-900 font-sans antialiased flex min-h-screen">
        {/* Dark Slate Navigation Sidebar */}
        <aside className="w-64 bg-slate-950 text-slate-300 flex flex-col justify-between shrink-0 p-4 border-r border-slate-800">
          <div className="space-y-6">
            <div className="px-3 py-2">
              <span className="text-xs font-bold text-indigo-400 uppercase tracking-widest block">
                SE100 VẬN HÀNH
              </span>
              <span className="text-lg font-black text-white">MotoRental Admin</span>
            </div>

            <nav className="space-y-1 text-sm font-medium">
              <Link href="/" className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-indigo-600/20 text-indigo-300 font-semibold border border-indigo-500/30">
                Dashboard KPI
              </Link>
              <div className="pt-4 pb-1 px-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                Vận hành thực địa
              </div>
              <Link href="/operations/checkout" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-900 hover:text-white transition">
                Bàn giao xe (Check-out)
              </Link>
              <Link href="/operations/checkin" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-900 hover:text-white transition">
                Tiếp nhận xe (Check-in)
              </Link>
              <Link href="/rentals" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-900 hover:text-white transition">
                Hợp đồng thuê xe
              </Link>

              <div className="pt-4 pb-1 px-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                Đội xe & Chi nhánh
              </div>
              <Link href="/fleet/vehicles" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-900 hover:text-white transition">
                Quản lý đội xe vật lý
              </Link>
              <Link href="/fleet/branches" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-900 hover:text-white transition">
                Chi nhánh & Sức chứa
              </Link>
              <Link href="/transfers" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-900 hover:text-white transition">
                Lệnh điều chuyển xe
              </Link>

              <div className="pt-4 pb-1 px-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                Tài chính & Khuyến mãi
              </div>
              <Link href="/debts" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-900 hover:text-white transition">
                Công nợ bồi thường
              </Link>
              <Link href="/promotions" className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-slate-900 hover:text-white transition">
                Mã giảm giá (Voucher)
              </Link>
            </nav>
          </div>

          <div className="p-3 bg-slate-900 rounded-xl text-xs space-y-1 text-slate-400">
            <span className="font-bold text-white block">Nhân viên trực quầy</span>
            <span>Chi nhánh Quận 1 (Trạm A)</span>
          </div>
        </aside>

        {/* Main Workspace Canvas */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 bg-white border-b border-slate-200 px-8 flex items-center justify-between shrink-0">
            <div className="text-sm text-slate-500">
              Hệ thống quản lý dịch vụ thuê xe máy v1.0
            </div>
            <div className="flex items-center gap-4">
              <span className="text-xs bg-emerald-100 text-emerald-800 font-semibold px-2.5 py-1 rounded-full">
                Hệ thống trực tuyến
              </span>
            </div>
          </header>
          <main className="p-8 flex-1 overflow-y-auto">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
