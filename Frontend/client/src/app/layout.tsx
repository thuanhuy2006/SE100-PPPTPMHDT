import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Client Web App',
  description: 'Customer-facing frontend application',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
