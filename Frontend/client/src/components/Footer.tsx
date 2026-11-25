import Link from 'next/link';
import { Clock, Mail, MapPin, PhoneCall } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import { MOCK_BRANCHES } from '../../../mock-data';

export default function Footer() {
  return (
    <footer className="bg-[#262626] text-white">
      <div className="max-w-[1200px] mx-auto px-4 py-14 grid grid-cols-1 md:grid-cols-12 gap-10 text-sm">
        {/* Col 1: Brand & Contact */}
        <div className="md:col-span-4 space-y-4">
          <Link href="/" className="inline-block">
            <BrandLogo variant="light" />
          </Link>
          <p className="text-white/75 leading-relaxed">
            MotoRental là dịch vụ cho thuê xe máy tự lái chuyên nghiệp với 100% xe đời mới, bảo dưỡng định kỳ, giao nhận linh hoạt đa trạm và giá niêm yết minh bạch.
          </p>
          <ul className="space-y-2.5 text-white/85">
            <li className="flex items-center gap-2.5">
              <PhoneCall className="w-4 h-4 text-[#ffc709] shrink-0" aria-hidden="true" />
              <span>
                Hotline 24/7:{' '}
                <a href="tel:02633821122" className="font-bold text-[#ffc709] hover:underline">
                  0263 382 1122
                </a>
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              <Mail className="w-4 h-4 text-[#ffc709] shrink-0" aria-hidden="true" />
              <a href="mailto:support@motorental.vn" className="hover:text-[#ffc709] transition">
                support@motorental.vn
              </a>
            </li>
            <li className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[#ffc709] shrink-0" aria-hidden="true" />
              <span>Giờ mở cửa: 06:30 – 21:30 hàng ngày</span>
            </li>
          </ul>
        </div>

        {/* Col 2: Quick Links */}
        <div className="md:col-span-3 space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-[#ffc709]">
            Về MotoRental
          </h3>
          <ul className="space-y-2.5 text-white/80">
            <li>
              <Link href="/vehicles" className="hover:text-[#ffc709] transition">
                Danh mục xe &amp; Bảng giá
              </Link>
            </li>
            <li>
              <Link href="/booking" className="hover:text-[#ffc709] transition">
                Đặt xe trực tuyến
              </Link>
            </li>
            <li>
              <Link href="/my-rentals" className="hover:text-[#ffc709] transition">
                Đơn thuê của tôi
              </Link>
            </li>
            <li>
              <Link href="/profile/kyc" className="hover:text-[#ffc709] transition">
                Xác minh giấy tờ (KYC)
              </Link>
            </li>
            <li>
              <Link href="/blog" className="hover:text-[#ffc709] transition">
                Cẩm nang du lịch
              </Link>
            </li>
          </ul>
        </div>

        {/* Col 3: Locations */}
        <div className="md:col-span-5 space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-[#ffc709]">
            Hệ thống trạm xe
          </h3>
          <ul className="space-y-3 text-white/80">
            {MOCK_BRANCHES.map((branch, idx) => (
              <li key={branch.branch_id} className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#ff8800] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-bold text-white">Cơ sở {idx + 1}: </span>
                  <span>
                    {branch.branch_name} — {branch.address}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Bottom Black Copyright Bar */}
      <div className="bg-black text-white/60 text-xs">
        <div className="max-w-[1200px] mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <p>© {new Date().getFullYear()} MotoRental. Bảo lưu mọi quyền.</p>
          <p>Dịch vụ cho thuê xe máy chuyên nghiệp • Hỗ trợ cứu hộ 24/7</p>
        </div>
      </div>
    </footer>
  );
}
