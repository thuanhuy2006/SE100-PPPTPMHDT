import './globals.css';
import AdminShell from '@/components/AdminShell';
import { ToastProvider } from '@/components/ToastProvider';

export const metadata = {
  title: 'MotoRental Admin - Hệ thống Quản lý Vận hành & Cho Thuê Xe Máy',
  description: 'Cổng vận hành thực địa và quản trị hệ thống cho thuê xe máy du lịch & đô thị (SE100)',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="bg-surface-soft text-body antialiased selection:bg-info-bg selection:text-info">
        <ToastProvider>
          <AdminShell>{children}</AdminShell>
        </ToastProvider>
      </body>
    </html>
  );
}
