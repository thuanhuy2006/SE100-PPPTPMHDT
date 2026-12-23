import type { Metadata } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/context/auth-context';
import { ToastProvider } from '@/components/ToastProvider';
import { LanguageProvider } from '@/i18n/LanguageContext';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-gilroy-fallback',
  display: 'swap',
});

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
    <html lang="vi" className={plusJakarta.variable}>
      <head>
        <link
          rel="stylesheet"
          href="https://motogo.vn/wp-content/themes/mtg/fonts/gilroy/stylesheet.css"
        />
      </head>
      <body className="min-h-screen bg-white text-[#141419] antialiased selection:bg-[#ffc709] selection:text-[#141419]">
        <LanguageProvider>
          <ToastProvider>
            <AuthProvider>{children}</AuthProvider>
          </ToastProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
