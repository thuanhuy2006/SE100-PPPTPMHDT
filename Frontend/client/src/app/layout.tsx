import type { Metadata } from 'next';
import '@fontsource-variable/plus-jakarta-sans';
import './globals.css';
import { AuthProvider } from '@/context/auth-context';
import { UnpaidDebtsProvider } from '@/context/debts-context';
import { ToastProvider } from '@/components/ToastProvider';
import { LanguageProvider } from '@/i18n/LanguageContext';

export const metadata: Metadata = {
  title: 'MotoRental - Dịch vụ cho thuê xe máy chuyên nghiệp',
  description:
    'Thuê xe máy đời mới trực tuyến, bảng giá niêm yết minh bạch, nhận trả xe linh hoạt đa trạm tại Việt Nam.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-white text-[#141419] antialiased selection:bg-[#ffc709] selection:text-[#141419]">
        <LanguageProvider>
          <ToastProvider>
            <AuthProvider>
              <UnpaidDebtsProvider>{children}</UnpaidDebtsProvider>
            </AuthProvider>
          </ToastProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
